// Backup Excel ki padhne layak Hindi sheets.
// Ye sirf padhne ke liye hain — restore inhe chhod deta hai,
// asal restore peeche wali table sheets se hota hai.
import type { XlsxSheet, XlsxCell } from "./xlsx";
import { studentTotalDue } from "./gapFees";
import type { Batch, FeePayment, Student, StudentBatchChange, StudentGap } from "./types";

type Row = Record<string, unknown>;
type Tables = Record<string, Row[]>;

const s = (v: unknown): string => (v === null || v === undefined ? "" : String(v));
const n = (v: unknown): number => Number(v || 0) || 0;
const alive = (r: Row) => !r.deleted_at;
const dateHi = (v: unknown): string => {
  const d = s(v).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return s(v);
  const [y, m, day] = d.split("-");
  return `${day}-${m}-${y}`;
};
const monthHi = (v: unknown): string => {
  const names = ["जनवरी","फ़रवरी","मार्च","अप्रैल","मई","जून","जुलाई","अगस्त","सितंबर","अक्टूबर","नवंबर","दिसंबर"];
  const m = s(v).slice(0, 7);
  const mm = Number(m.slice(5, 7));
  return mm >= 1 && mm <= 12 ? `${names[mm - 1]} ${m.slice(0, 4)}` : s(v);
};
const methodHi = (v: unknown): string => {
  const m = s(v).toLowerCase();
  if (m.includes("upi") || m.includes("online")) return "UPI / ऑनलाइन";
  if (m.includes("bank") || m.includes("transfer")) return "बैंक";
  if (m.includes("cash")) return "नकद";
  return s(v);
};

export interface PhotoEntry {
  kind: "students" | "teachers" | "staff";
  kindHi: string;
  id: string;
  name: string;
  batch: string;
  path: string; // storage path (photo_url)
  fileName: string; // zip ke andar naam ke saath
}

const safeFile = (name: string): string =>
  name.replace(/[\\/:*?"<>|]/g, " ").replace(/\s+/g, " ").trim() || "photo";

export const collectPhotos = (tables: Tables): PhotoEntry[] => {
  const batchName = new Map((tables.batches || []).map((b) => [s(b.id), s(b.name)]));
  const out: PhotoEntry[] = [];
  const kinds: Array<[PhotoEntry["kind"], string, string]> = [
    ["students", "विद्यार्थी", "विद्यार्थी"],
    ["teachers", "शिक्षक", "शिक्षक"],
    ["staff", "कर्मचारी", "कर्मचारी"],
  ];
  for (const [kind, kindHi, folder] of kinds) {
    const used = new Set<string>();
    for (const r of (tables[kind] || []).filter(alive)) {
      const path = s(r.photo_url).trim();
      if (!path || /^(https?:|data:|blob:)/i.test(path)) continue;
      let fileName = `${safeFile(s(r.name))}.jpg`;
      if (used.has(fileName.toLowerCase()))
        fileName = `${safeFile(s(r.name))} (${s(r.admission_no) || s(r.id).slice(0, 6)}).jpg`;
      used.add(fileName.toLowerCase());
      out.push({
        kind, kindHi, id: s(r.id), name: s(r.name),
        batch: batchName.get(s(r.batch_id)) || "",
        path, fileName: `photo/${folder}/${fileName}`,
      });
    }
  }
  return out;
};

export const readableSheets = (
  tables: Tables,
  opts: { today: string; photoCount: number; photosInZip?: boolean }
): XlsxSheet[] => {
  const batches = (tables.batches || []).filter(alive);
  const batchName = new Map(batches.map((b) => [s(b.id), s(b.name)]));
  const students = (tables.students || []).filter(alive);
  const studentById = new Map(students.map((r) => [s(r.id), r]));
  const fees = (tables.fees_payments || []).filter(alive);
  const teachers = (tables.teachers || []).filter(alive);
  const staff = (tables.staff || []).filter(alive);
  const members = (tables.library_members || []).filter(alive);
  const activeStudents = students.filter((r) => r.active !== false);
  const totalFees = fees.reduce((sum, r) => sum + n(r.amount_paid), 0);
  const income = (tables.income_entries || []).filter(alive);
  const expenses = (tables.expenses || []).filter(alive);
  const salary = (tables.staff_payments || []).filter(alive);

  // Bakaya — wahi hisaab jo report/dashboard me hai
  const curMonth = opts.today.slice(0, 7);
  const dueOpts = {
    batches: batches as unknown as Batch[],
    gaps: (tables.student_gaps || []).filter(alive) as unknown as StudentGap[],
    batchChanges: (tables.student_batch_changes || []).filter(alive) as unknown as StudentBatchChange[],
    today: opts.today,
  };
  const dues = students
    .map((r) => {
      try {
        const d = studentTotalDue(r as unknown as Student, curMonth, fees as unknown as FeePayment[], dueOpts);
        return { r, due: Math.round(d.due) };
      } catch { return { r, due: 0 }; }
    })
    .filter((x) => x.due > 0)
    .sort((a, b) => b.due - a.due);
  const totalDue = dues.reduce((sum, x) => sum + x.due, 0);

  const summary: XlsxCell[][] = [
    ["तथागत PSC Academy — पूरी प्रति (पढ़ने के लिए)", null],
    ["प्रति की तारीख़", dateHi(opts.today)],
    ["चालू विद्यार्थी", activeStudents.length],
    ["कुल विद्यार्थी (बंद सहित)", students.length],
    ["बैच", batches.length],
    ["शिक्षक", teachers.length],
    ["कर्मचारी", staff.length],
    ["Library सदस्य", members.length],
    ["अब तक जमा फीस (कुल)", totalFees],
    [`बकाया (${monthHi(curMonth)} तक, ${dues.length} विद्यार्थी)`, totalDue],
    ["अन्य आय (कुल)", income.reduce((sum, r) => sum + n(r.amount), 0)],
    ["व्यय (कुल, वेतन छोड़कर)", expenses.reduce((sum, r) => sum + n(r.amount), 0)],
    ["वेतन दिया (कुल)", salary.reduce((sum, r) => sum + n(r.amount), 0)],
    ["फ़ोटो", opts.photoCount === 0
      ? "कोई फ़ोटो नहीं है"
      : opts.photosInZip
        ? `${opts.photoCount} फ़ोटो ZIP के photo folder में नाम के साथ हैं`
        : `${opts.photoCount} फ़ोटो हैं — वे इस Excel में नहीं, ZIP वाली प्रति में नाम के साथ आती हैं`],
    [null, null],
    ["आगे की sheets पढ़ने के लिए हैं। सबसे पीछे code-नाम वाली sheets पुनर्स्थापना (restore) के लिए हैं — उन्हें मत बदलिए।", null],
  ];

  const studentRows: XlsxCell[][] = [
    ["क्रम", "नाम", "प्रवेश संख्या", "बैच", "कक्षा", "मोबाइल", "पिता का नाम", "पिता का मोबाइल", "माता का नाम", "प्रवेश तारीख़", "मासिक फीस", "स्थिति"],
    ...students
      .slice()
      .sort((a, b) => s(a.name).localeCompare(s(b.name), "hi"))
      .map((r, i) => [
        i + 1, s(r.name), s(r.admission_no), batchName.get(s(r.batch_id)) || "",
        s(r.class_name), s(r.mobile) || s(r.father_mobile) || s(r.mother_mobile),
        s(r.father_name) || s(r.parent_name), s(r.father_mobile), s(r.mother_name),
        dateHi(r.admission_date), r.fee_amount == null ? null : n(r.fee_amount),
        r.active === false ? "बंद" : "चालू",
      ]),
  ];

  const feeRows: XlsxCell[][] = [
    ["तारीख़", "नाम", "बैच", "महीना", "राशि (₹)", "माध्यम", "रसीद संख्या", "टिप्पणी"],
    ...fees
      .slice()
      .sort((a, b) => s(b.paid_on).localeCompare(s(a.paid_on)))
      .map((r) => {
        const st = studentById.get(s(r.student_id));
        return [
          dateHi(r.paid_on), st ? s(st.name) : "(हटाया गया विद्यार्थी)",
          st ? batchName.get(s(st.batch_id)) || "" : "",
          monthHi(r.month), n(r.amount_paid), methodHi(r.method),
          s(r.receipt_no), s(r.note),
        ];
      }),
    ["कुल जमा", null, null, null, totalFees, null, null, null],
  ];

  const dueRows: XlsxCell[][] = [
    ["क्रम", "नाम", "बैच", "मोबाइल", "बकाया राशि (₹)", "स्थिति"],
    ...dues.map((x, i) => [
      i + 1, s(x.r.name), batchName.get(s(x.r.batch_id)) || "",
      s(x.r.mobile) || s(x.r.father_mobile) || s(x.r.mother_mobile),
      x.due, x.r.active === false ? "बंद" : "चालू",
    ]),
    ["कुल बकाया", null, null, null, totalDue, null],
  ];

  // Upasthiti saransh — batch wise, mahina wise ginti
  const att = (tables.attendance || []).filter(alive);
  const attMap = new Map<string, { p: number; a: number; l: number }>();
  for (const r of att) {
    const key = `${batchName.get(s(r.batch_id)) || "—"}|${s(r.date).slice(0, 7)}`;
    const cur = attMap.get(key) || { p: 0, a: 0, l: 0 };
    if (r.status === "present") cur.p++;
    else if (r.status === "absent") cur.a++;
    else if (r.status === "leave") cur.l++;
    attMap.set(key, cur);
  }
  const attRows: XlsxCell[][] = [
    ["बैच", "महीना", "उपस्थित", "अनुपस्थित", "छुट्टी", "उपस्थिति %"],
    ...[...attMap.entries()]
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([key, v]) => {
        const [batch, month] = key.split("|");
        const total = v.p + v.a + v.l;
        return [batch, monthHi(month), v.p, v.a, v.l, total ? Math.round((v.p / total) * 100) : null];
      }),
  ];

  const hisabRows: XlsxCell[][] = [
    ["तारीख़", "आय / व्यय", "मद", "राशि (₹)", "किसे दिया / टिप्पणी", "माध्यम"],
    ...[
      ...income.map((r) => ({ d: s(r.date), row: [dateHi(r.date), "आय", s(r.category), n(r.amount), s(r.note), methodHi(r.method)] as XlsxCell[] })),
      ...expenses.map((r) => ({ d: s(r.date), row: [dateHi(r.date), "व्यय", s(r.category), n(r.amount), [s(r.paid_to), s(r.note)].filter(Boolean).join(" — "), methodHi(r.method)] as XlsxCell[] })),
      ...salary.map((r) => {
        const person = [...teachers, ...staff].find((p) => s(p.id) === s(r.teacher_id) || s(p.id) === s(r.staff_id));
        return { d: s(r.paid_on), row: [dateHi(r.paid_on), "व्यय (वेतन)", person ? s(person.name) : "वेतन", n(r.amount), monthHi(r.month), methodHi(r.method)] as XlsxCell[] };
      }),
    ].sort((a, b) => b.d.localeCompare(a.d)).map((x) => x.row),
  ];

  const teacherPrivate = new Map((tables.teacher_private || []).map((r) => [s(r.teacher_id), r]));
  const staffPrivate = new Map((tables.staff_private || []).map((r) => [s(r.staff_id), r]));
  const empRows: XlsxCell[][] = [
    ["नाम", "पद", "मोबाइल", "जुड़ने की तारीख़", "मासिक वेतन (₹)", "स्थिति"],
    ...teachers.map((r) => [s(r.name), "शिक्षक", s(r.mobile), dateHi(r.joining_date),
      teacherPrivate.get(s(r.id))?.monthly_salary == null ? null : n(teacherPrivate.get(s(r.id))?.monthly_salary),
      r.active === false ? "बंद" : "चालू"] as XlsxCell[]),
    ...staff.map((r) => [s(r.name), s(r.post) || "कर्मचारी", s(r.mobile), dateHi(r.joining_date),
      staffPrivate.get(s(r.id))?.monthly_salary == null ? null : n(staffPrivate.get(s(r.id))?.monthly_salary),
      r.active === false ? "बंद" : "चालू"] as XlsxCell[]),
  ];

  const libPay = (tables.library_payments || []).filter(alive);
  const memberRows: XlsxCell[][] = [
    ["नाम", "Seat संख्या", "मोबाइल", "शुरू तारीख़", "मासिक फीस (₹)", "कुल जमा (₹)", "स्थिति"],
    ...members
      .slice()
      .sort((a, b) => n(a.seat_no) - n(b.seat_no))
      .map((r) => [
        s(r.name), r.seat_no == null ? null : n(r.seat_no), s(r.mobile),
        dateHi(r.start_date), r.fee_amount == null ? null : n(r.fee_amount),
        libPay.filter((p) => s(p.member_id) === s(r.id)).reduce((sum, p) => sum + n(p.amount), 0),
        r.active === false ? "बंद" : "चालू",
      ]),
  ];

  return [
    { name: "सारांश", rows: summary },
    { name: "विद्यार्थी", rows: studentRows },
    { name: "फीस जमा", rows: feeRows },
    { name: "बकाया", rows: dueRows },
    { name: "उपस्थिति सारांश", rows: attRows },
    { name: "हिसाब", rows: hisabRows },
    { name: "शिक्षक-कर्मचारी", rows: empRows },
    { name: "Library सदस्य", rows: memberRows },
  ];
};
