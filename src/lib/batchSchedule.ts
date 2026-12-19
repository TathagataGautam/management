// Batch ka samay/din — purane system jaisa hi text database me rehta hai
// (timing = "4:00–6:00 PM", days = "सोम–शनि"), taaki dono site par
// ek jaisa dikhe. Form me time-picker (AM/PM) + din tick hote hain,
// purana likha text parse karke picker me bhar jata hai.

export const BATCH_DAYS_HI = ["सोम", "मंगल", "बुध", "गुरु", "शुक्र", "शनि", "रवि"]; // 0=Mon .. 6=Sun
export const BATCH_DAYS_EN = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const fmtTime12 = (hhmm: string): string => {
  if (!hhmm) return "";
  const [h0, m] = hhmm.split(":").map(Number);
  const ap = h0 >= 12 ? "PM" : "AM";
  const h = h0 % 12 || 12;
  return `${h}:${String(m || 0).padStart(2, "0")} ${ap}`;
};

/** "16:00","18:00" -> "4:00–6:00 PM" (alag AM/PM ho to dono saaf) */
export const batchTimingText = (start: string, end: string): string | null => {
  const st = fmtTime12(start);
  const en = fmtTime12(end);
  if (!st && !en) return null;
  if (!st || !en) return st || en;
  return st.slice(-2) === en.slice(-2) ? `${st.slice(0, -3)}–${en}` : `${st}–${en}`;
};

/** Tick hue din -> "सोम–शनि" / "हर दिन" / "सोम, बुध, शुक्र" */
export const batchDaysText = (selIn: number[], hi = true): string | null => {
  const sel = [...new Set(selIn)].sort((a, b) => a - b);
  if (!sel.length) return null;
  const names = hi ? BATCH_DAYS_HI : BATCH_DAYS_EN;
  if (sel.length === 7) return hi ? "हर दिन" : "Every day";
  const contiguous = sel.every((d, i) => i === 0 || d === sel[i - 1] + 1);
  if (contiguous && sel.length > 1)
    return `${names[sel[0]]}–${names[sel[sel.length - 1]]}`;
  return sel.map((d) => names[d]).join(", ");
};

/** Purana timing text -> [start, end] "HH:MM" (picker ke liye) */
export const parseBatchTiming = (txt?: string | null): [string, string] => {
  const s = String(txt || "");
  const re = /(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?/gi;
  const found: Array<{ h: number; min: number; ap: string | null }> = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(s)) && found.length < 2) {
    const h = Number(m[1]);
    const min = Number(m[2] || 0);
    if (h > 24 || min > 59) continue;
    const around = s.slice(Math.max(0, m.index - 12), m.index + m[0].length + 12);
    let ap = m[3] ? m[3].toLowerCase().replace(/\./g, "") : null;
    if (!ap) {
      if (/सुबह|morning/i.test(around)) ap = "am";
      else if (/दोपहर|शाम|afternoon|evening/i.test(around)) ap = "pm";
      else if (/रात|night/i.test(around)) ap = h >= 12 || h <= 4 ? "am" : "pm";
    }
    found.push({ h, min, ap });
  }
  if (!found.length) return ["", ""];
  const to24 = (t: { h: number; ap: string | null }): number => {
    let h = t.h;
    if (t.ap === "pm" && h < 12) h += 12;
    if (t.ap === "am" && h === 12) h = 0;
    return h;
  };
  let [a, b] = found;
  if (b && !a.ap && b.ap && a.h <= 12) {
    // sirf khatm par AM/PM hai: "11:00–1:00 PM" me shuru AM, "4:00–6:00 PM" me PM
    a = { ...a, ap: b.ap };
    if (to24(a) >= to24(b)) a.ap = a.ap === "pm" ? "am" : "pm";
  }
  const hhmm = (t: { h: number; min: number; ap: string | null }): string =>
    `${String(to24(t)).padStart(2, "0")}:${String(t.min).padStart(2, "0")}`;
  return [hhmm(a), b ? hhmm(b) : ""];
};

/** Purana days text -> tick hue din [0=Mon .. 6=Sun] */
export const parseBatchDays = (txt?: string | null): number[] => {
  const s = String(txt || "").trim();
  if (!s) return [];
  if (/हर\s*दिन|रोज़|रोज|daily|every\s*day|all\s*days/i.test(s))
    return [0, 1, 2, 3, 4, 5, 6];
  const names: string[][] = [
    ["सोमवार", "सोम", "monday", "mon"],
    ["मंगलवार", "मंगल", "tuesday", "tues", "tue"],
    ["बुधवार", "बुध", "wednesday", "wed"],
    ["गुरुवार", "गुरु", "thursday", "thurs", "thur", "thu"],
    ["शुक्रवार", "शुक्र", "friday", "fri"],
    ["शनिवार", "शनि", "saturday", "sat"],
    ["रविवार", "रवि", "sunday", "sun"],
  ];
  const hits: Array<{ day: number; idx: number }> = [];
  names.forEach((aliases, day) => {
    for (const a of aliases) {
      const idx = /[a-z]/i.test(a)
        ? s.search(new RegExp(`\\b${a}\\b`, "i"))
        : s.indexOf(a);
      if (idx >= 0) {
        hits.push({ day, idx });
        break;
      }
    }
  });
  if (!hits.length) return [];
  hits.sort((x, y) => x.idx - y.idx);
  const isRange =
    hits.length === 2 && /[–—-]|\bto\b|से/.test(s.slice(hits[0].idx, hits[1].idx));
  if (isRange) {
    const out: number[] = [];
    let d = hits[0].day;
    for (let i = 0; i < 7; i++) {
      out.push(d);
      if (d === hits[1].day) break;
      d = (d + 1) % 7;
    }
    return out.sort((a, b) => a - b);
  }
  return [...new Set(hits.map((h) => h.day))].sort((a, b) => a - b);
};

/** Batch suchi ke liye samay · din, bhasha ke hisab se */
export const batchScheduleLabel = (
  timing?: string | null,
  days?: string | null,
  hi = true
): string => {
  const [st, en] = parseBatchTiming(timing);
  const time = batchTimingText(st, en) || (timing || "").trim() || null;
  const sel = parseBatchDays(days);
  const dayText = sel.length
    ? batchDaysText(sel, hi)
    : (days || "").trim() || null;
  return [time, dayText].filter(Boolean).join(" · ");
};
