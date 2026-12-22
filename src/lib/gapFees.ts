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
import type {
  Batch,
  FeePayment,
  GapFeeMode,
  Student,
  StudentBatchChange,
  StudentGap,
} from "./types";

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

/* ------------------------------------------------------------------ */
/* Mahine ki asal fees (feeDueForMonth) + purana bakaya khata        */
/* (previousBalanceLedger) — purane manage system ke niyam, ek jagah */
/* taaki collect, bakayadar, report aur profile sab ek jaise ginein.*/
/* ------------------------------------------------------------------ */

export interface FeeDueOptions {
  batches?: Batch[];
  gaps?: StudentGap[];
  batchChanges?: StudentBatchChange[];
  /** Manager ki haath se tay rakam (due override); din-hisab isi par lagega. */
  rawDue?: number | null;
}

export interface FeeDueResult {
  /** Is mahine ki asal dey fees (din-hisab ke baad). */
  due: number;
  /** Din-hisab se pehle ki poori tay fees (chhoot ghata kar). */
  baseDue: number;
  base: number;
  discount: number;
  batchId: string | null;
  ownFee: boolean;
  factor: number;
  daysInMonth: number;
  enrolledDays: number;
  gapDays: number;
  chargeableDays: number;
  present: boolean;
  joinedMid: boolean;
  leftMid: boolean;
  beforeAdmission: boolean;
  afterLeft: boolean;
  /** Band hai par band hone ki tithi darj nahi hai. */
  unknownLeft: boolean;
  fullGap: boolean;
  mode: GapFeeMode | null;
  admissionDate: string | null;
  leftDate: string | null;
}

const isISODate = (v?: string | null): v is string =>
  !!v && /^\d{4}-\d{2}-\d{2}/.test(v);

/** 'YYYY-MM' me mahine jodna/ghatana. */
export const addMonthsYM = (ym: string, n: number): string => {
  const [y, m] = (ym || "").slice(0, 7).split("-").map(Number);
  const d = new Date(Date.UTC(y || 2000, (m || 1) - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};

/** Batch-change ke hisab se us mahine ki fees kis batch ki lagegi. */
export const batchIdForFeeMonth = (
  student: Student,
  month: string,
  batchChanges: StudentBatchChange[] = []
): string | null => {
  const changes = batchChanges
    .filter((c) => c.student_id === student.id && !c.deleted_at)
    .sort((a, b) =>
      (a.fee_from_month || "").localeCompare(b.fee_from_month || "")
    );
  let bid: string | null = changes.length
    ? changes[0].from_batch_id || student.batch_id || null
    : student.batch_id || null;
  for (const c of changes) {
    if ((c.fee_from_month || "") <= month) bid = c.to_batch_id || bid;
  }
  return bid;
};

/** Us mahine ki tay fees: apni tay fees ho to wahi, warna batch ki. */
export const studentFeeForMonth = (
  student: Student,
  month: string,
  batches: Batch[] = [],
  batchChanges: StudentBatchChange[] = []
): { base: number; discount: number; due: number; batchId: string | null; ownFee: boolean } => {
  const batchId = batchIdForFeeMonth(student, month, batchChanges);
  const batch = batches.find((b) => b.id === batchId);
  const ownFee = student.fee_amount != null && Number(student.fee_amount) > 0;
  const base = ownFee
    ? Number(student.fee_amount)
    : Number(batch?.monthly_fee ?? batch?.fee_amount ?? 0);
  const discount = Math.min(Math.max(Number(student.discount || 0), 0), Math.max(base, 0));
  return {
    base: Math.max(0, base),
    discount,
    due: Math.max(0, base - discount),
    batchId,
    ownFee,
  };
};

/**
 * Ek mahine ki asal fees:
 * * batch fee_from_month ke hisab se (batch badla ho to purane mahine
 *   purani fees, fee_from_month se nayi),
 * * beech mahine pravesh (admission_date) / chhodna (left_date) par
 *   din ke hisab se,
 * * gap ke din fee_mode ke hisab se (days/waived/full); poora
 *   enrolled samay band ho to fees 0,
 * * rawDue (manager ki tay rakam) diya ho to din-hisab usi par.
 */
export const feeDueForMonth = (
  student: Student,
  month: string,
  options: FeeDueOptions = {}
): FeeDueResult => {
  const ym = (month || "").slice(0, 7);
  const [y, m] = ym.split("-").map(Number);
  const daysInMonth = y && m ? new Date(Date.UTC(y, m, 0)).getUTCDate() : 30;
  const monthStart = Math.floor(Date.UTC(y || 2000, (m || 1) - 1, 1) / DAY_MS);
  const monthEnd = monthStart + daysInMonth;
  const gaps = (options.gaps || []).filter(
    (g) => g.student_id === student.id && !g.deleted_at
  );
  const calc = studentFeeForMonth(
    student,
    ym,
    options.batches || [],
    options.batchChanges || []
  );
  const baseDue =
    options.rawDue != null ? Math.max(0, Number(options.rawDue || 0)) : calc.due;

  const admissionDate = isISODate(student.admission_date)
    ? student.admission_date.slice(0, 10)
    : null;
  const openGap = gaps.find((g) => !g.to_date);
  const leftDate = !student.active
    ? isISODate(student.left_date)
      ? student.left_date.slice(0, 10)
      : openGap
        ? openGap.from_date.slice(0, 10)
        : null
    : null;
  const unknownLeft = !student.active && !leftDate;

  const admDay = admissionDate ? dayNumber(admissionDate) : null;
  const leftDay = leftDate ? dayNumber(leftDate) : null;
  const from = admDay !== null && admDay > monthStart ? admDay : monthStart;
  const to = leftDay !== null && leftDay < monthEnd ? leftDay : monthEnd;
  const enrolledDays = unknownLeft
    ? 0
    : Math.max(0, Math.min(daysInMonth, to - from));

  // Gap ke din sirf enrolled samay ke andar, dohra din ek baar.
  const gapDaySet = new Set<number>();
  const modes = new Set<GapFeeMode>();
  if (enrolledDays > 0) {
    for (const g of gaps) {
      const gFrom = dayNumber(g.from_date);
      if (gFrom === null) continue;
      const gTo = g.to_date ? dayNumber(g.to_date) : null;
      const start = Math.max(gFrom, from);
      const stop = Math.min(gTo === null ? to : gTo, to);
      if (stop <= start) continue;
      for (let d = start; d < stop; d++) gapDaySet.add(d);
      modes.add(g.fee_mode || "days");
    }
  }
  const gapDays = Math.min(gapDaySet.size, enrolledDays);
  const fullGap = enrolledDays > 0 && gapDays >= enrolledDays;
  const mode: GapFeeMode | null =
    gapDays === 0 || fullGap
      ? null
      : modes.has("waived")
        ? "waived"
        : modes.has("days")
          ? "days"
          : "full";
  const chargeableDays = fullGap
    ? 0
    : mode === "waived"
      ? 0
      : mode === "full"
        ? enrolledDays
        : enrolledDays - gapDays;
  const factor = daysInMonth ? chargeableDays / daysInMonth : 0;
  return {
    due: Math.round(baseDue * factor),
    baseDue,
    base: calc.base,
    discount: calc.discount,
    batchId: calc.batchId,
    ownFee: calc.ownFee,
    factor,
    daysInMonth,
    enrolledDays,
    gapDays,
    chargeableDays,
    present: enrolledDays > 0,
    joinedMid: admDay !== null && admDay > monthStart && admDay < monthEnd,
    leftMid: leftDay !== null && leftDay > monthStart && leftDay < monthEnd,
    beforeAdmission: admDay !== null && admDay >= monthEnd,
    afterLeft: leftDay !== null && leftDay <= monthStart,
    unknownLeft,
    fullGap,
    mode,
    admissionDate,
    leftDate,
  };
};

/**
 * Vilamb shulk (₹100): mahina beet gaya ho ya is mahine 7 taareekh
 * beet gayi ho aur bakaya bacha ho. Gap/maaf mahina (fees 0),
 * 7 ke baad pravesh, ya pehle se darj vilamb shulk par nahi lagega;
 * darj ho to jama rakam se ghata hua bacha hua hissa lagega.
 */
export const lateFeeForDue = (input: {
  month: string;
  today: string;
  due: number;
  previousBalance?: number;
  paid?: number;
  recordedLate?: number;
  admittedAfterSeventh?: boolean;
}): number => {
  const ym = (input.month || "").slice(0, 7);
  const paid = Number(input.paid || 0);
  const totalDue = Number(input.due || 0) + Math.max(0, Number(input.previousBalance || 0));
  const recorded = Math.max(0, Number(input.recordedLate || 0));
  if (recorded > 0) {
    return Math.max(0, recorded - Math.max(0, paid - totalDue));
  }
  const thisMonth = (input.today || "").slice(0, 7);
  const day = Number((input.today || "").slice(8, 10) || 0);
  const pastDue = ym < thisMonth || (ym === thisMonth && day > 7);
  if (!pastDue || input.due <= 0 || input.admittedAfterSeventh) return 0;
  return paid < totalDue ? 100 : 0;
};

export interface LedgerRow {
  month: string;
  /** Us mahine ki dey rakam (entry ho to entry se, na ho to din-hisab fees). */
  expected: number;
  paid: number;
  /** Mahine ke ant me kul bakaya (negative = aage ka credit). */
  balanceAfter: number;
  hasEntry: boolean;
}

export interface PreviousBalanceResult {
  /** Kul bakaya; negative ho to aage ke mahine me ghatega (credit). */
  balance: number;
  rows: LedgerRow[];
  startMonth: string | null;
}

/**
 * Purana bakaya mahina-dar-mahina khata (22 Dec 2026 sudhar):
 * khata sirf student ke PEHLE fees-entry mahine se shuru hota hai.
 * Usse pehle ke mahine (pravesh se pehle ho ya entry shuru hone se
 * pehle) kabhi nahi gine jate — system se pehle ka bakaya sirf
 * pehli entry ke 'purana bakaya' (previous_balance) field se aata
 * hai, wahi khate ka aarambhik bakaya (opening) hai.
 * Pehle entry mahine se aage, beforeMonth se pehle ke har mahine:
 * entry ho to uski apni dey rakam (amount_due me se juda purana
 * bakaya ghata kar, gap/left din-hisab se seemit, agrim chhoot
 * ghata kar); entry na ho to din-hisab wali fees — par sirf tab
 * jab student us mahine sakriya/enrolled tha (feeDueForMonth:
 * pravesh se pehle, chhodne ke baad, poora gap, ya band hai par
 * chhodne ki tithi darj nahi — in sab me fees 0, khud se poori
 * batch fees nahi judti). Zyada jama (credit) aage ghatta hai.
 * Koi purani entry hi na ho to purana bakaya 0 hai.
 * payments me sabhi विद्यार्थियों ki entry ho sakti hain;
 * deleted chhod di jati hain.
 */
export const previousBalanceLedger = (
  student: Student,
  beforeMonth: string,
  payments: FeePayment[],
  options: FeeDueOptions & { systemStartMonth?: string | null } = {}
): PreviousBalanceResult => {
  const ym = (beforeMonth || "").slice(0, 7);
  const prior = (payments || []).filter(
    (p) =>
      !p.deleted_at &&
      p.month &&
      p.student_id === student.id &&
      (p.month || "").slice(0, 7) < ym
  );
  if (!prior.length) {
    return { balance: 0, rows: [], startMonth: null };
  }
  const startMonth = prior
    .map((p) => (p.month || "").slice(0, 7))
    .sort()[0];
  const rows: LedgerRow[] = [];
  // System se pehle ka bakaya: sirf pehli entry ka 'purana bakaya'
  // field. Baad ki entry ka previous_balance dobara nahi judta,
  // kyunki woh khata yahin mahina-dar-mahina phir banta hai.
  let balance = Math.max(
    0,
    ...prior
      .filter((p) => (p.month || "").slice(0, 7) === startMonth)
      .map((p) => Number(p.previous_balance || 0))
  );
  for (let i = 0, mth = startMonth; i < 240 && mth < ym; i++, mth = addMonthsYM(mth, 1)) {
    const monthRows = prior.filter((p) => (p.month || "").slice(0, 7) === mth);
    let expected: number;
    let paid = 0;
    if (monthRows.length) {
      let ownDue = Math.max(
        0,
        ...monthRows.map(
          (p) => Number(p.amount_due || 0) - Number(p.previous_balance || 0)
        )
      );
      const info = feeDueForMonth(student, mth, options);
      // Din-hisab seema sirf tab jab student us mahine enrolled tha
      // (beech mahine pravesh/chhodna/gap). Pravesh se pehle ki
      // entry, chhodne ke baad ki entry, ya band student (tithi
      // darj nahi) ki entry apni rakam par khadi rahegi — entry
      // wala bakaya kabhi credit me nahi badlega.
      if (
        info.enrolledDays > 0 &&
        info.factor < 1 &&
        (info.gapDays > 0 || info.leftMid)
      ) {
        const extra = Math.max(0, ...monthRows.map((p) => paymentExtraOf(p)));
        ownDue = Math.min(ownDue, info.due + extra);
      }
      const advDisc = Math.max(
        0,
        ...monthRows.map((p) => Number(p.advance_discount || 0))
      );
      expected = Math.max(0, ownDue - advDisc);
      paid = monthRows.reduce((sum, p) => sum + Number(p.amount_paid || 0), 0);
    } else {
      expected = feeDueForMonth(student, mth, options).due;
    }
    balance += expected - paid;
    rows.push({
      month: mth,
      expected,
      paid,
      balanceAfter: balance,
      hasEntry: monthRows.length > 0,
    });
  }
  return { balance, rows, startMonth };
};

export interface StudentDueResult {
  fee: FeeDueResult;
  /** Is mahine se pehle ka bakaya (khata); negative = credit. */
  prev: number;
  /** Vilamb shulk — sirf chaloo mahine par, purane mahine par nahi. */
  late: number;
  /** Is mahine jama rakam. */
  paid: number;
  /** Is mahine ki apni dey rakam (entry ho to entry se). */
  expectedOwn: number;
  /** Kul dey: is mahina + purana bakaya + vilamb shulk. */
  expected: number;
  /** Kul baki (jama ghata kar, kam se kam 0). */
  due: number;
}

/**
 * Ek student ka kul bakaya — ek hi hisaab har jagah (report,
 * dashboard, bakayadar suchi, profile, parent link):
 * is mahine ki fees (sakriya student ki; band student ki sirf
 * entry wali rakam, chhodne ki tithi na ho to khud se fees nahi)
 * + purana bakaya khata (pehle entry mahine se) + vilamb shulk
 * (sirf chaloo mahine, 7 taareekh ke baad) − is mahine jama.
 */
export const studentTotalDue = (
  student: Student,
  month: string,
  payments: FeePayment[],
  options: FeeDueOptions & { today?: string } = {}
): StudentDueResult => {
  const ym = (month || "").slice(0, 7);
  const today = options.today || new Date().toLocaleDateString("en-CA");
  const fee = feeDueForMonth(student, ym, options);
  const prev = previousBalanceLedger(student, ym, payments, options).balance;
  const rows = (payments || []).filter(
    (p) =>
      !p.deleted_at &&
      p.student_id === student.id &&
      (p.month || "").slice(0, 7) === ym
  );
  const paid = rows.reduce((sum, p) => sum + Number(p.amount_paid || 0), 0);
  const recordedLate = Math.max(
    0,
    ...rows.map((p) => (p.late_fee_waived ? 0 : Number(p.late_fee || 0)))
  );
  const extra = Math.max(0, ...rows.map((p) => paymentExtraOf(p)));
  const ownRecorded = Math.max(
    0,
    ...rows.map(
      (p) => Number(p.amount_due || 0) - Number(p.previous_balance || 0)
    )
  );
  const advDisc = Math.max(
    0,
    ...rows.map((p) => Number(p.advance_discount || 0))
  );
  // Entry ki dey rakam me vilamb shulk/heads jude hote hain; entry
  // na ho to din-hisab wali fees (band student: 0).
  const expectedOwn = Math.max(
    fee.due + (recordedLate > 0 ? 0 : extra),
    ownRecorded
  );
  const late =
    recordedLate > 0 || ym !== today.slice(0, 7)
      ? 0
      : lateFeeForDue({
          month: ym,
          today,
          due: fee.due,
          previousBalance: prev,
          paid,
          admittedAfterSeventh: Boolean(
            student.admission_date &&
              student.admission_date.slice(0, 7) === ym &&
              student.admission_date > `${ym}-07`
          ),
        });
  const expected = expectedOwn + Math.max(0, prev) + late - advDisc;
  return {
    fee,
    prev,
    late,
    paid,
    expectedOwn,
    expected,
    due: Math.max(0, expectedOwn + prev + late - advDisc - paid),
  };
};

/** Saare batch-change ek saath; table na bani ho to khali suchi. */
export const loadAllBatchChanges = async (): Promise<StudentBatchChange[]> => {
  const { data, error } = await sb
    .from("student_batch_changes")
    .select("*")
    .is("deleted_at", null)
    .order("change_date", { ascending: true })
    .limit(5000);
  if (error) {
    if (!isMissingTable(error)) {
      console.warn("student_batch_changes load nahi hue:", error.message);
    }
    return [];
  }
  return (data as StudentBatchChange[]) || [];
};
