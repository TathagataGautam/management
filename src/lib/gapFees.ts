// Gap (antaral) ke dinon ki fees ginati — schema_student_gap.sql ke
// niyam ke hisab se, ek hi jagah, taaki defaulter suchi, purana
// bakaya (previous balance), collect screen aur student profile
// sab me ek jaisa hisaab lage.
//
// Niyam:
// * from_date = kis date se band (us din se fees nahi),
//   to_date = kis date se phir shuru (us din se fees). to_date
//   khali = abhi band hai, to gap aaj ke baad bhi chalta mana
//   jayega (aane wale mahine bhi poore gap wale honge).
// * Jis mahine poora band raha, us mahine fees hamesha 0 —
//   fee_mode kuchh bhi ho.
// * Aadha mahina band raha to fee_mode (wapas Active karte samay
//   chuna gaya) lagta hai:
//     'days'   = din ke hisab se (jitne din aaya, utni fees,
//                nazdeeki rupaye tak gol)
//     'waived' = aadha mahina bhi poora maaf (fees 0)
//     'full'   = aadhe mahine ki bhi poori fees
// * Ek mahine me ek se adhik gap hon to din jod kar gine jate
//   hain (dohra din ek hi baar). Mode me sabse adhik chhoot wala
//   lagta hai: waived > days > full.
import { sb } from "./supabase";
import type { FeePayment, GapFeeMode, StudentGap } from "./types";

export interface GapFeeResult {
  /** Is mahine ki gap ke baad wali fees. */
  fee: number;
  /** Mahine me kul din. */
  daysInMonth: number;
  /** Mahine me gap ke din (dohra din ek baar). */
  gapDays: number;
  /** Mahine me aane wale din. */
  activeDays: number;
  /** Poora mahina gap me raha. */
  fullMonthGap: boolean;
  /** Aadhe mahine par laga mode; gap na ho ya poora mahina ho to null. */
  mode: GapFeeMode | null;
}

const DAY_MS = 86400000;

// 'YYYY-MM-DD' ko UTC din-sankhya me (timezone se din na khiske)
const dayNumber = (iso: string): number | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "");
  if (!m) return null;
  return Math.floor(
    Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / DAY_MS
  );
};

/**
 * Ek mahine ('YYYY-MM') ki fees gap ke hisab se.
 * gaps sirf usi student ke hon; hataye hue (deleted_at) yahan bhi
 * chhod diye jate hain.
 */
export const gapFeeForMonth = (
  fullFee: number,
  month: string,
  gaps: StudentGap[]
): GapFeeResult => {
  const [y, m] = (month || "").slice(0, 7).split("-").map(Number);
  const daysInMonth =
    y && m ? new Date(Date.UTC(y, m, 0)).getUTCDate() : 30;
  const base: GapFeeResult = {
    fee: Math.max(0, fullFee || 0),
    daysInMonth,
    gapDays: 0,
    activeDays: daysInMonth,
    fullMonthGap: false,
    mode: null,
  };
  if (!y || !m || !gaps || gaps.length === 0) return base;

  const monthStart = Math.floor(Date.UTC(y, m - 1, 1) / DAY_MS);
  const monthEnd = monthStart + daysInMonth; // agle mahine ki 1 taareekh

  // Mahine ke andar gap wale din (union) aur lage hue mode
  const gapDaySet = new Set<number>();
  const modes = new Set<GapFeeMode>();
  for (const g of gaps) {
    if (g.deleted_at) continue;
    const from = dayNumber(g.from_date);
    if (from === null) continue;
    // to_date khali = abhi band hai, aage bhi band mana jayega
    const to = g.to_date ? dayNumber(g.to_date) : null;
    const end = to === null ? monthEnd : to;
    const start = Math.max(from, monthStart);
    const stop = Math.min(end, monthEnd);
    if (stop <= start) continue;
    for (let d = start; d < stop; d++) gapDaySet.add(d);
    modes.add(g.fee_mode || "days");
  }

  const gapDays = gapDaySet.size;
  if (gapDays === 0) return base;
  const activeDays = daysInMonth - gapDays;

  if (activeDays <= 0) {
    return {
      fee: 0,
      daysInMonth,
      gapDays,
      activeDays: 0,
      fullMonthGap: true,
      mode: null,
    };
  }

  const mode: GapFeeMode = modes.has("waived")
    ? "waived"
    : modes.has("days")
      ? "days"
      : "full";
  const fee =
    mode === "waived"
      ? 0
      : mode === "full"
        ? base.fee
        : Math.round((base.fee * activeDays) / daysInMonth);
  return { fee, daysInMonth, gapDays, activeDays, fullMonthGap: false, mode };
};

/**
 * Pehle se likhi hui mahine ki dey rakam (amount_due - carried) ko
 * gap ke hisab se seemit karna — purana bakaya aur profile ke liye.
 * extra = us mahine ke alag shulk (vilamb shulk + fee heads), jo
 * gap se nahi katte. Poori fees maloom na ho (0) to rakam jaisi hai
 * waisi rehti hai; gap na ho to bhi koi badlav nahi.
 */
export const capOwedForGap = (
  owed: number,
  fullFee: number,
  month: string,
  gaps: StudentGap[],
  extra = 0
): number => {
  if (!gaps || gaps.length === 0 || !(fullFee > 0)) return owed;
  const r = gapFeeForMonth(fullFee, month, gaps);
  if (r.gapDays === 0) return owed;
  return Math.min(owed, r.fee + Math.max(0, extra));
};

/** Student ke hisab se gap samooh. */
export const gapsByStudent = (
  gaps: StudentGap[]
): Map<string, StudentGap[]> => {
  const map = new Map<string, StudentGap[]>();
  for (const g of gaps || []) {
    if (g.deleted_at) continue;
    const list = map.get(g.student_id) || [];
    list.push(g);
    map.set(g.student_id, list);
  }
  return map;
};

const isMissingTable = (
  error: { code?: string; message?: string } | null | undefined
): boolean =>
  !!error &&
  (error.code === "42P01" ||
    error.code === "PGRST205" ||
    /does not exist|schema cache|could not find the table/i.test(
      error.message || ""
    ));

/**
 * Saare gap ek saath (fees screen ke liye). Table na bani ho
 * (migration baki) to khali suchi — app tootta nahi, fees purane
 * tareeke se ginegi.
 */
export const loadAllGaps = async (): Promise<StudentGap[]> => {
  const { data, error } = await sb
    .from("student_gaps")
    .select("*")
    .is("deleted_at", null)
    .order("from_date", { ascending: true });
  if (error) {
    if (!isMissingTable(error)) {
      // Asli galti chhupai nahi jayegi, par fees screen rukegi nahi
      console.warn("student_gaps load nahi hue:", error.message);
    }
    return [];
  }
  return (data as StudentGap[]) || [];
};

/**
 * Ek fees entry ke alag shulk (vilamb shulk + fee heads) — gap se
 * nahi katte, isliye bakaya seemit karte samay ye alag jode jate
 * hain.
 */
export const paymentExtraOf = (p: FeePayment): number => {
  const late = p.late_fee_waived ? 0 : Number(p.late_fee || 0);
  const heads = p.heads as unknown;
  let headsTotal = 0;
  if (Array.isArray(heads)) {
    headsTotal = heads.reduce(
      (sum, h) => sum + Number((h as { amount?: number })?.amount || 0),
      0
    );
  } else if (heads && typeof heads === "object") {
    headsTotal = Object.values(heads as Record<string, number>).reduce(
      (sum, v) => sum + Number(v || 0),
      0
    );
  }
  return late + headsTotal;
};
