import React, { useEffect, useMemo, useState } from "react";
import {
  Wallet,
  Printer,
  MessageCircle,
  CheckCircle2,
  Download,
  ReceiptIndianRupee,
  Users,
  Tags,
  XCircle,
} from "lucide-react";
import { sb } from "../lib/supabase";
import { useAppData } from "../lib/appContext";
import { useI18n } from "../lib/i18n";
import { invalidateCache } from "../lib/cache";
import { logActivity } from "../lib/activity";
import {
  ACADEMY_INFO,
  downloadFile,
  formatDate,
  formatINR,
  formatMonthLabel,
  makeReceiptNo,
  monthISO,
  todayISO,
  toCSV,
  whatsappUrl,
} from "../lib/utils";
import type {
  Batch,
  FeeHead,
  FeePayment,
  Student,
  StudentGap,
} from "../lib/types";
import {
  capOwedForGap,
  paymentExtraOf,
  gapFeeForMonth,
  gapsByStudent,
  loadAllGaps,
} from "../lib/gapFees";

// families table (schema_portal_family_payment.sql)
interface Family {
  id: string;
  name?: string | null;
  parent_name?: string | null;
  mobile?: string | null;
  email?: string | null;
  note?: string | null;
  deleted_at?: string | null;
  created_at?: string;
}

type FeeHeadRow = FeeHead & { deleted_at?: string | null };

interface OnlineRequest {
  id: string;
  student_id?: string | null;
  family_id?: string | null;
  month?: string;
  amount?: number;
  allocations?: Array<{
    student_id?: string;
    student_name?: string;
    month?: string;
    amount_due?: number;
    amount_paid?: number;
  }> | null;
  utr?: string | null;
  payer_name?: string | null;
  payer_mobile?: string | null;
  status?: string;
  reject_reason?: string | null;
  created_at?: string;
}

// 'YYYY-MM' me mahine jodna (advance fees ke liye)
const addMonths = (ym: string, n: number): string => {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(y, (m || 1) - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

const expectedFeeOf = (s: Student, batch?: Batch): number =>
  Math.max(
    0,
    Number(s.fee_amount ?? batch?.monthly_fee ?? batch?.fee_amount ?? 0) -
      Number(s.discount || 0)
  );

const mobileOf = (s: Student): string =>
  s.father_mobile || s.mother_mobile || s.mobile || "";

// Bhugtan ka tareeka, dono bhashaon me (raseed par hamesha Hindi)
const methodLabel = (method: string, hi: boolean): string => {
  const labels: Record<string, [string, string]> = {
    cash: ["Cash", "नकद"],
    upi: ["UPI", "UPI"],
    bank: ["Bank transfer", "बैंक से"],
    other: ["Other", "अन्य"],
  };
  const entry = labels[(method || "").toLowerCase()];
  return entry ? (hi ? entry[1] : entry[0]) : method;
};

import {
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  SearchSelect,
  SectionHeader,
  SegmentedTabs,
  Select,
  Sheet,
  StatusText,
  TableSkeleton,
  useToast,
} from "../components/ui/Primitives";
import {
  renderSmsTemplate,
  renderTemplate,
  smsAmount,
  smsDate,
  smsFirstName,
  smsMobile,
  smsMonth,
} from "../lib/templates";
import { queueTemplateSms } from "../lib/smsBridge";
import {
  FamilyEditButton,
  FeeCollectionReportPanel,
  GlobalInstallmentsPanel,
} from "../components/port/FeesExtras";

export const FeesView: React.FC<{ initialSub?: string }> = ({ initialSub }) => {
  const {
    students,
    batches,
    profile,
    logoSrc,
    isAdmin,
    isManager,
    canCollectTotal,
    refreshCore,
    settings,
  } = useAppData();
  const { lang, t } = useI18n();
  const hi = lang === "hi";
  const { toast } = useToast();

  const [tab, setTab] = useState(
    initialSub === "reports"
      ? "report"
      : initialSub &&
      ["defaulters", "online", "family", "heads", "history", "installments", "report"].includes(
        initialSub === "reports" ? "report" : initialSub
      )
      ? initialSub
      : "collect"
  );
  const [month, setMonth] = useState(monthISO(0));
  const [payments, setPayments] = useState<FeePayment[]>([]);
  const [onlineReqs, setOnlineReqs] = useState<OnlineRequest[]>([]);
  const [onlineHistory, setOnlineHistory] = useState<OnlineRequest[]>([]);
  const [families, setFamilies] = useState<Family[]>([]);
  const [familyError, setFamilyError] = useState<string | null>(null);
  const [feeHeads, setFeeHeads] = useState<FeeHeadRow[]>([]);
  const [feeHeadError, setFeeHeadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // Gap (antaral) record — fees ginati me lagte hain
  const [gaps, setGaps] = useState<StudentGap[]>([]);
  const gapsMap = useMemo(() => gapsByStudent(gaps), [gaps]);

  // Collect form
  const [studentId, setStudentId] = useState("");
  const [amountPaid, setAmountPaid] = useState("");
  const [lateFee, setLateFee] = useState("0");
  const [waiveLate, setWaiveLate] = useState(false);
  const [method, setMethod] = useState<"cash" | "upi" | "bank" | "other">("cash");
  const [paidOn, setPaidOn] = useState(todayISO());
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [receipt, setReceipt] = useState<FeePayment | null>(null);
  // Advance fees: 1 = aam mahina, 2-12 = aage ke mahine ek saath
  const [advanceMonths, setAdvanceMonths] = useState(1);
  const [advanceDiscount, setAdvanceDiscount] = useState("0");
  // Chune hue fee heads: head id -> rakam (badli ja sakti hai)
  const [selectedHeads, setSelectedHeads] = useState<Record<string, string>>({});

  // Family / sibling
  const [selectedFamilyId, setSelectedFamilyId] = useState("");
  const [famName, setFamName] = useState("");
  const [famParent, setFamParent] = useState("");
  const [famMobile, setFamMobile] = useState("");
  const [savingFamily, setSavingFamily] = useState(false);
  const [linkStudentId, setLinkStudentId] = useState("");
  const [famShares, setFamShares] = useState<Record<string, string>>({});
  const [famMethod, setFamMethod] = useState<"cash" | "upi" | "bank" | "other">("cash");
  const [famPaidOn, setFamPaidOn] = useState(todayISO());
  const [savingFamPay, setSavingFamPay] = useState(false);

  // Fee heads CRUD form
  const [headName, setHeadName] = useState("");
  const [headAmount, setHeadAmount] = useState("");
  const [headBatchId, setHeadBatchId] = useState("");
  const [headEdits, setHeadEdits] = useState<Record<string, string>>({});
  const [savingHead, setSavingHead] = useState(false);

  // Defaulters + online
  const [defaulterBatch, setDefaulterBatch] = useState("");
  const [smsBusy, setSmsBusy] = useState(false);
  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({});
  const [onlineBusyId, setOnlineBusyId] = useState<string | null>(null);

  // Selected student's full payment history (for previous balance)
  // and fee installments (fee_installments).
  const [studentPayments, setStudentPayments] = useState<FeePayment[]>([]);
  const [installments, setInstallments] = useState<
    Array<{
      id: string;
      amount: number;
      due_date: string;
      note?: string | null;
      paid_amount?: number | null;
      paid_on?: string | null;
      receipt_no?: string | null;
      status?: string | null;
    }>
  >([]);
  const [installmentError, setInstallmentError] = useState<string | null>(null);
  const [instAmount, setInstAmount] = useState("");
  const [instDueDate, setInstDueDate] = useState(todayISO());
  const [instNote, setInstNote] = useState("");
  const [savingInst, setSavingInst] = useState(false);

  const batchMap = useMemo(() => {
    const m = new Map<string, (typeof batches)[number]>();
    batches.forEach((b) => m.set(b.id, b));
    return m;
  }, [batches]);

  const studentMap = useMemo(() => {
    const m = new Map<string, Student>();
    students.forEach((s) => m.set(s.id, s));
    return m;
  }, [students]);

  // Fees jama ka SMS (poora / aanshik) Settings ke template se.
  // Kataar me na jaye to bhi fees jama ka kaam nahi rukega.
  const queueFeesSms = async (input: {
    student: Student;
    amount: number;
    balance: number;
    month: string;
    receiptNo?: string;
    mobile?: string | null;
    dedupeKey: string;
  }) => {
    const partial = input.balance > 0.01;
    await queueTemplateSms(
      settings,
      partial ? "fees_partial_sms" : "fees_paid_sms",
      {
        kind: partial ? "fees_partial" : "fees_paid",
        mobile: input.mobile || mobileOf(input.student),
        studentId: input.student.id,
        familyId: input.student.family_id || null,
        month: input.month,
        dedupeKey: input.dedupeKey,
        createdBy: profile?.id || null,
        values: {
          name: smsFirstName(input.student.name),
          naam: input.student.name,
          amount: smsAmount(input.amount),
          balance: smsAmount(input.balance),
          month: smsMonth(input.month),
          receipt_no: input.receiptNo || "",
          date: smsDate(todayISO()),
          batch: input.student.batch_id
            ? batchMap.get(input.student.batch_id)?.name || ""
            : "",
          class_name: input.student.class_name || "",
        },
      }
    );
  };

  const loadPayments = async () => {
    setLoading(true);
    try {
      const [payRes, monthRes, reqRes, histRes, famRes, headRes, gapRows] =
        await Promise.all([
          sb
            .from("fees_payments")
            .select("*")
            .is("deleted_at", null)
            .order("created_at", { ascending: false })
            .limit(300),
          // Chune mahine ki saari entry alag se — purana mahina
          // chune par bhi defaulter/family hisaab poora rahe.
          sb
            .from("fees_payments")
            .select("*")
            .eq("month", month)
            .is("deleted_at", null),
          sb
            .from("online_payment_requests")
            .select("*")
            .eq("status", "pending")
            .is("deleted_at", null)
            .order("created_at", { ascending: false }),
          sb
            .from("online_payment_requests")
            .select("*")
            .neq("status", "pending")
            .is("deleted_at", null)
            .order("created_at", { ascending: false })
            .limit(20),
          sb
            .from("families")
            .select("*")
            .is("deleted_at", null)
            .order("created_at", { ascending: false }),
          sb
            .from("fee_heads")
            .select("*")
            .is("deleted_at", null)
            .order("head"),
          loadAllGaps(),
        ]);
      setGaps(gapRows);
      const merged = new Map<string, FeePayment>();
      ((payRes.data as FeePayment[]) || []).forEach((p) => merged.set(p.id, p));
      ((monthRes.data as FeePayment[]) || []).forEach((p) => merged.set(p.id, p));
      setPayments([...merged.values()]);
      setOnlineReqs((reqRes.data as OnlineRequest[]) || []);
      setOnlineHistory((histRes.data as OnlineRequest[]) || []);
      if (famRes.error) {
        setFamilies([]);
        setFamilyError(famRes.error.message);
      } else {
        setFamilyError(null);
        setFamilies((famRes.data as Family[]) || []);
      }
      if (headRes.error) {
        setFeeHeads([]);
        setFeeHeadError(headRes.error.message);
      } else {
        setFeeHeadError(null);
        setFeeHeads((headRes.data as FeeHeadRow[]) || []);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPayments();
    // Mahina badle to parivaar ke hisse naye bakaya se bharen
    setFamShares({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month]);

  const selectedStudent = studentMap.get(studentId);
  const selectedBatch = selectedStudent?.batch_id
    ? batchMap.get(selectedStudent.batch_id)
    : undefined;
  const baseFee = Number(
    selectedStudent?.fee_amount ?? selectedBatch?.monthly_fee ?? selectedBatch?.fee_amount ?? 0
  );
  const discount = Number(selectedStudent?.discount || 0);
  const fullNetTuition = Math.max(0, baseFee - discount);
  // Chune mahine ki fees gap ke hisab se: poora mahina band = 0,
  // aadha mahina fee_mode ke hisab se (din / maaf / poori).
  const monthGap = useMemo(
    () =>
      gapFeeForMonth(
        fullNetTuition,
        month,
        selectedStudent ? gapsMap.get(selectedStudent.id) || [] : []
      ),
    [fullNetTuition, month, selectedStudent, gapsMap]
  );
  const netTuition = monthGap.fee;
  const alreadyPaidForMonth = useMemo(() => {
    if (!studentId) return 0;
    return payments
      .filter((p) => p.student_id === studentId && (p.month || "").slice(0, 7) === month)
      .reduce((s, p) => s + Number(p.amount_paid || 0), 0);
  }, [payments, studentId, month]);

  // Load the selected student's payments and installments.
  useEffect(() => {
    let alive = true;
    if (!studentId) {
      setStudentPayments([]);
      setInstallments([]);
      setInstallmentError(null);
      return;
    }
    (async () => {
      const [payRes, instRes] = await Promise.all([
        sb
          .from("fees_payments")
          .select("*")
          .eq("student_id", studentId)
          .is("deleted_at", null)
          .order("month", { ascending: true }),
        sb
          .from("fee_installments")
          .select("id,amount,due_date,note,paid_amount,paid_on,receipt_no,status")
          .eq("student_id", studentId)
          .is("deleted_at", null)
          .order("due_date", { ascending: true }),
      ]);
      if (!alive) return;
      if (payRes.error) {
        toast(
          hi
            ? `विद्यार्थी की फीस जानकारी लोड नहीं हो सकी: ${payRes.error.message}`
            : `Could not load the student's fee history: ${payRes.error.message}`,
          { tone: "error" }
        );
      }
      setStudentPayments((payRes.data as FeePayment[]) || []);
      if (instRes.error) {
        setInstallments([]);
        setInstallmentError(
          hi
            ? `किस्तों की सूची लोड नहीं हो सकी: ${instRes.error.message}`
            : `Could not load installments: ${instRes.error.message}`
        );
      } else {
        setInstallmentError(null);
        setInstallments(instRes.data || []);
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studentId]);

  // Previous balance: unpaid amount of earlier months
  // (amount_due - amount_paid, grouped month-wise so partial entries
  // of one month are not counted twice; a carried-forward balance
  // recorded in previous_balance is not counted again).
  const previousBalance = useMemo(() => {
    if (!studentId) return 0;
    const byMonth = new Map<
      string,
      { due: number; carried: number; paid: number; extra: number; advDisc: number }
    >();
    studentPayments.forEach((p) => {
      const m = (p.month || "").slice(0, 7);
      if (!m || m >= month) return;
      const row = byMonth.get(m) || { due: 0, carried: 0, paid: 0, extra: 0, advDisc: 0 };
      row.due = Math.max(row.due, Number(p.amount_due || 0));
      row.carried = Math.max(row.carried, Number(p.previous_balance || 0));
      row.extra = Math.max(row.extra, paymentExtraOf(p));
      row.advDisc = Math.max(row.advDisc, Number(p.advance_discount || 0));
      row.paid += Number(p.amount_paid || 0);
      byMonth.set(m, row);
    });
    let owed = 0;
    let paid = 0;
    const studentGaps = gapsMap.get(studentId) || [];
    byMonth.forEach((r, m) => {
      // Gap wala mahina: poora band = fees 0, aadha mahina mode ke
      // hisab se; vilamb shulk/heads alag rahenge.
      owed += Math.max(0, capOwedForGap(
        Math.max(0, r.due - r.carried),
        fullNetTuition,
        m,
        studentGaps,
        r.extra
      ) - r.advDisc);
      paid += r.paid;
    });
    return Math.max(0, owed - paid);
  }, [studentPayments, studentId, month, gapsMap, fullNetTuition]);

  // ---- Fee heads (collect me lagane ke liye) ----
  const applicableHeads = useMemo(
    () =>
      feeHeads.filter(
        (h) =>
          h.active &&
          (!h.batch_id || h.batch_id === selectedStudent?.batch_id)
      ),
    [feeHeads, selectedStudent]
  );
  const headsSnapshot = useMemo(
    () =>
      applicableHeads
        .filter((h) => selectedHeads[h.id] !== undefined)
        .map((h) => ({
          head: h.head,
          amount: Math.max(0, Number(selectedHeads[h.id] || 0)),
        }))
        .filter((h) => h.amount > 0),
    [applicableHeads, selectedHeads]
  );
  const headsTotal = headsSnapshot.reduce((s, h) => s + h.amount, 0);

  // Student badle to chune heads saaf ho jayen
  useEffect(() => {
    setSelectedHeads({});
  }, [studentId]);

  // ---- Advance fees ka hisaab ----
  // Har mahine ki alag entry banti hai, advance_group se judi hui.
  // Pehle mahine me purana bakaya + late fee + fee heads judte hain.
  const advanceRows = useMemo(() => {
    const totalDiscount =
      advanceMonths > 1 ? Math.max(0, Number(advanceDiscount || 0)) : 0;
    const perShare =
      advanceMonths > 0
        ? Math.round((totalDiscount / advanceMonths) * 100) / 100
        : 0;
    return Array.from({ length: advanceMonths }, (_, i) => {
      const m = addMonths(month, i);
      const monthRows = studentPayments.filter(
        (p) => (p.month || "").slice(0, 7) === m
      );
      const paidAlready = monthRows.reduce(
        (sum, p) => sum + Number(p.amount_paid || 0),
        0
      );
      const recordedDue = Math.max(
        0,
        ...monthRows.map(
          (p) =>
            Number(p.amount_due || 0) -
            (i === 0 ? Number(p.previous_balance || 0) : 0)
        )
      );
      const recordedDisc = Math.max(
        0,
        ...monthRows.map((p) => Number(p.advance_discount || 0))
      );
      const discountShare =
        i === 0
          ? Math.round((totalDiscount - perShare * (advanceMonths - 1)) * 100) / 100
          : perShare;
      // Har mahine ki fees us mahine ke gap ke hisab se
      const tuition = gapFeeForMonth(
        fullNetTuition,
        m,
        studentId ? gapsMap.get(studentId) || [] : []
      ).fee;
      const freshDue =
        tuition +
        (i === 0
          ? previousBalance + (waiveLate ? 0 : Number(lateFee || 0)) + headsTotal
          : 0);
      const due = Math.max(freshDue, recordedDue + (i === 0 ? previousBalance : 0));
      const payable = Math.max(
        0,
        due - paidAlready - discountShare - recordedDisc
      );
      return { month: m, due, tuition, paidAlready, discountShare, payable };
    });
  }, [
    advanceMonths,
    advanceDiscount,
    month,
    studentPayments,
    fullNetTuition,
    studentId,
    gapsMap,
    previousBalance,
    waiveLate,
    lateFee,
    headsTotal,
  ]);
  const totalPayable = advanceRows.reduce((s, r) => s + r.payable, 0);

  const addInstallment = async () => {
    if (!studentId || savingInst) return;
    const amt = Number(instAmount || 0);
    if (amt <= 0 || !instDueDate) {
      toast(
        hi
          ? "कृपया किस्त की सही रकम और तिथि भरिए।"
          : "Please enter a valid installment amount and date.",
        { tone: "error" }
      );
      return;
    }
    setSavingInst(true);
    try {
      const { data, error } = await sb
        .from("fee_installments")
        .insert({
          student_id: studentId,
          amount: amt,
          due_date: instDueDate,
          note: instNote.trim() || null,
        })
        .select("id,amount,due_date,note,paid_amount,paid_on,receipt_no,status")
        .single();
      if (error) throw error;
      setInstallments((list) =>
        [...list, data].sort((a, b) => a.due_date.localeCompare(b.due_date))
      );
      setInstallmentError(null);
      setInstAmount("");
      setInstNote("");
      toast(
        hi ? "किस्त जोड़ दी गई है।" : "Installment added.",
        { tone: "success" }
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setInstallmentError(
        hi ? `किस्त सहेजी नहीं जा सकी: ${msg}` : `Could not save the installment: ${msg}`
      );
      toast(
        hi ? `किस्त सहेजी नहीं जा सकी: ${msg}` : `Could not save the installment: ${msg}`,
        { tone: "error" }
      );
    } finally {
      setSavingInst(false);
    }
  };

  // Late fee: 7 tarikh ke baad jama ho aur us mahine ka bakaya
  // bacha ho to 100. Poora gap mahina (fees 0), 7 ke baad pravesh
  // lene wale, ya pehle se late fee darj ho to nahi lagega.
  useEffect(() => {
    if (!studentId) return;
    const dueDate = `${month}-07`;
    const admittedAfterDue =
      !!selectedStudent?.admission_date &&
      selectedStudent.admission_date.slice(0, 7) === month &&
      selectedStudent.admission_date > dueDate;
    const lateAlreadyRecorded = studentPayments.some(
      (p) =>
        (p.month || "").slice(0, 7) === month && Number(p.late_fee || 0) > 0
    );
    const lf =
      paidOn > dueDate &&
      netTuition > 0 &&
      alreadyPaidForMonth < netTuition &&
      !admittedAfterDue &&
      !lateAlreadyRecorded
        ? 100
        : 0;
    setLateFee(String(lf));
    setWaiveLate(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studentId, month, paidOn, alreadyPaidForMonth, netTuition]);

  // Amount pre-fill: kul dey (purana bakaya + late fee + heads +
  // advance mahine − advance discount − pehle se jama)
  useEffect(() => {
    if (!studentId) return;
    setAmountPaid(String(Math.round(totalPayable)));
  }, [studentId, totalPayable]);

  const handleCollect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isManager) return;
    if (!studentId)
      return toast(hi ? "कृपया पहले विद्यार्थी चुनिए।" : "Please select a student first", {
        tone: "error",
      });
    const paid = Number(amountPaid || 0);
    if (paid <= 0)
      return toast(hi ? "कृपया सही रकम भरिए।" : "Enter a valid payment amount", {
        tone: "error",
      });
    if (
      advanceMonths > 1 &&
      Number(advanceDiscount || 0) >
        advanceRows.reduce((sum, r) => sum + r.tuition, 0)
    ) {
      return toast(
        hi
          ? "अग्रिम छूट कुल फीस से अधिक है। कृपया छूट ठीक कीजिए।"
          : "Advance discount is more than the total fees. Please correct it.",
        { tone: "error" }
      );
    }
    if (paid > totalPayable + 0.01) {
      return toast(
        hi
          ? `रकम कुल देय ${formatINR(totalPayable)} से अधिक है। अग्रिम महीनों की संख्या बढ़ाइए या रकम ठीक कीजिए।`
          : `Amount is more than the total payable ${formatINR(totalPayable)}. Increase advance months or correct the amount.`,
        { tone: "error" }
      );
    }
    setSaving(true);
    try {
      const lf = waiveLate ? 0 : Number(lateFee || 0);
      const isAdvance = advanceMonths > 1;
      const group = isAdvance ? crypto.randomUUID() : null;
      const baseReceipt = makeReceiptNo("TPA");
      // Jama rakam pehle mahine se kram se bharti hai; har mahine
      // ki alag entry, advance_group se judi hui.
      let remaining = paid;
      const rows = advanceRows
        .map((r, i) => {
          const share = Math.min(remaining, r.payable);
          remaining -= share;
          return { r, i, share };
        })
        .filter(({ share }) => share > 0)
        .map(({ r, i, share }) => ({
          student_id: studentId,
          month: r.month,
          amount_due: r.due,
          previous_balance: i === 0 ? previousBalance : 0,
          amount_paid: share,
          late_fee: i === 0 ? lf : 0,
          late_fee_waived: i === 0 ? waiveLate : false,
          heads: i === 0 ? headsSnapshot : [],
          advance_group: group,
          advance_months: isAdvance ? advanceMonths : null,
          advance_discount: isAdvance ? r.discountShare : 0,
          paid_on: paidOn,
          method,
          receipt_no: isAdvance ? `${baseReceipt}-${i + 1}` : baseReceipt,
          note:
            [
              note.trim(),
              isAdvance
                ? hi
                  ? `अग्रिम फीस ${advanceMonths} महीने (${i + 1}/${advanceMonths})`
                  : `Advance fees ${advanceMonths} months (${i + 1}/${advanceMonths})`
                : "",
            ]
              .filter(Boolean)
              .join(" · ") || null,
          collected_by: profile?.id || null,
        }));
      const { data, error } = await sb
        .from("fees_payments")
        .insert(rows)
        .select()
        .order("month", { ascending: true });
      if (error) throw error;
      // Jama rakam pending kiston me sabse purani pehle ghatayein,
      // warna kist hamesha baki dikhti rahegi.
      let instLeft = paid;
      for (const inst of installments) {
        if (instLeft <= 0) break;
        if (inst.status === "waived") continue;
        const instDue = Number(inst.amount || 0) - Number(inst.paid_amount || 0);
        if (instDue <= 0) continue;
        const apply = Math.min(instLeft, instDue);
        instLeft -= apply;
        await sb
          .from("fee_installments")
          .update({
            paid_amount: Number(inst.paid_amount || 0) + apply,
            paid_on: paidOn,
            receipt_no: baseReceipt,
          })
          .eq("id", inst.id);
      }
      if (selectedStudent) {
        await queueFeesSms({
          student: selectedStudent,
          amount: paid,
          balance: Math.max(0, totalPayable - paid),
          month,
          receiptNo: baseReceipt,
          dedupeKey: `fees:${baseReceipt}`,
        });
      }
      invalidateCache("dash:");
      await logActivity({
        actor: profile,
        action: "payment",
        tableName: "fees_payments",
        recordId: data?.[0]?.id,
        description: `Collected ${formatINR(paid)} from ${selectedStudent?.name} (${month}${
          isAdvance ? `, advance ${advanceMonths} months` : ""
        })`,
      });
      toast(
        hi
          ? `फीस दर्ज हो गई — ${baseReceipt}${isAdvance ? ` (${rows.length} महीने की प्रविष्टि)` : ""}`
          : `Fee recorded — ${baseReceipt}${isAdvance ? ` (${rows.length} monthly entries)` : ""}`,
        { tone: "success" }
      );
      setReceipt((data?.[0] as FeePayment) || null);
      setNote("");
      setSelectedHeads({});
      await loadPayments();
      // Student ki poori history bhi taaza ho (advance bakaya sahi dikhe)
      const { data: hist } = await sb
        .from("fees_payments")
        .select("*")
        .eq("student_id", studentId)
        .is("deleted_at", null)
        .order("month", { ascending: true });
      setStudentPayments((hist as FeePayment[]) || []);
    } catch (err) {
      toast(
        err instanceof Error
          ? err.message
          : hi
            ? "फीस दर्ज नहीं हो सकी।"
            : "Could not record fee",
        { tone: "error" }
      );
    } finally {
      setSaving(false);
    }
  };

  // Online pushti / asweekar sirf Admin (RPC bhi yahi jaanchta hai)
  const confirmOnlineRequest = async (id: string) => {
    if (!isAdmin || onlineBusyId) return;
    setOnlineBusyId(id);
    try {
      const req = onlineReqs.find((r) => r.id === id);
      const { error } = await sb.rpc("confirm_online_payment", { p_request: id });
      if (error) throw error;
      // Pushti ke baad har bachche ke hisse ka fees SMS.
      for (const alloc of req?.allocations || []) {
        const stu = alloc.student_id ? studentMap.get(alloc.student_id) : undefined;
        if (!stu) continue;
        await queueFeesSms({
          student: stu,
          amount: Number(alloc.amount_paid || 0),
          balance: Math.max(
            0,
            Number(alloc.amount_due || 0) - Number(alloc.amount_paid || 0)
          ),
          month: (alloc.month || req?.month || month).slice(0, 7),
          mobile: req?.payer_mobile || mobileOf(stu),
          dedupeKey: `online-fees:${id}:${stu.id}`,
        });
      }
      invalidateCache("dash:");
      toast(
        hi ? "ऑनलाइन भुगतान की पुष्टि हो गई है।" : "Online payment confirmed.",
        { tone: "success" }
      );
      await loadPayments();
    } catch (err) {
      toast(
        err instanceof Error
          ? err.message
          : hi
            ? "पुष्टि नहीं हो सकी।"
            : "Could not confirm request",
        { tone: "error" }
      );
    } finally {
      setOnlineBusyId(null);
    }
  };

  const rejectOnlineRequest = async (id: string) => {
    if (!isAdmin || onlineBusyId) return;
    setOnlineBusyId(id);
    try {
      const { error } = await sb.rpc("reject_online_payment", {
        p_request: id,
        p_reason: (rejectReasons[id] || "").trim() || null,
      });
      if (error) throw error;
      toast(
        hi ? "ऑनलाइन अनुरोध अस्वीकार कर दिया गया है।" : "Online request rejected.",
        { tone: "success" }
      );
      await loadPayments();
    } catch (err) {
      toast(
        err instanceof Error
          ? err.message
          : hi
            ? "अस्वीकार नहीं हो सका।"
            : "Could not reject request",
        { tone: "error" }
      );
    } finally {
      setOnlineBusyId(null);
    }
  };

  // ---- Family / sibling ----
  const familyMembers = useMemo(() => {
    const map = new Map<string, Student[]>();
    students
      .filter((s) => s.active && s.family_id)
      .forEach((s) => {
        const list = map.get(s.family_id as string) || [];
        list.push(s);
        map.set(s.family_id as string, list);
      });
    return map;
  }, [students]);

  const memberDue = (s: Student) => {
    const fullExpected = expectedFeeOf(
      s,
      s.batch_id ? batchMap.get(s.batch_id) : undefined
    );
    const gap = gapFeeForMonth(fullExpected, month, gapsMap.get(s.id) || []);
    const expected = gap.fee;
    const rows = payments.filter(
      (p) => p.student_id === s.id && (p.month || "").slice(0, 7) === month
    );
    const paid = rows.reduce((sum, p) => sum + Number(p.amount_paid || 0), 0);
    let dueBase = Math.max(
      expected,
      ...rows.map((p) => Number(p.amount_due || 0)),
      0
    );
    if (gap.gapDays > 0) {
      // Gap se pehle likhi poori fees ab nahi lagegi; purana bakaya,
      // vilamb shulk aur heads waise hi rahenge.
      const carried = Math.max(
        0,
        ...rows.map((p) => Number(p.previous_balance || 0))
      );
      const extra = Math.max(0, ...rows.map((p) => paymentExtraOf(p)));
      dueBase = Math.min(dueBase, expected + carried + extra);
    }
    const advDisc = Math.max(
      0,
      ...rows.map((p) => Number(p.advance_discount || 0))
    );
    return {
      expected,
      paid,
      due: Math.max(0, dueBase - advDisc - paid),
      gap,
    };
  };

  const createFamily = async () => {
    if (!isManager || savingFamily) return;
    if (!famName.trim() && !famParent.trim()) {
      return toast(
        hi
          ? "कृपया परिवार का नाम या अभिभावक का नाम भरिए।"
          : "Please enter a family name or parent name.",
        { tone: "error" }
      );
    }
    setSavingFamily(true);
    try {
      const { data, error } = await sb
        .from("families")
        .insert({
          name: famName.trim() || null,
          parent_name: famParent.trim() || null,
          mobile: famMobile.replace(/\D/g, "").slice(-10) || null,
        })
        .select()
        .single();
      if (error) throw error;
      setFamilies((list) => [data as Family, ...list]);
      setSelectedFamilyId((data as Family).id);
      setFamName("");
      setFamParent("");
      setFamMobile("");
      toast(hi ? "परिवार जोड़ दिया गया है।" : "Family added.", { tone: "success" });
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), { tone: "error" });
    } finally {
      setSavingFamily(false);
    }
  };

  const linkStudentToFamily = async (studentIdToLink: string, familyId: string | null) => {
    if (!isManager || !studentIdToLink) return;
    try {
      const { error } = await sb
        .from("students")
        .update({ family_id: familyId })
        .eq("id", studentIdToLink);
      if (error) throw error;
      await refreshCore(true);
      toast(
        familyId
          ? hi
            ? "विद्यार्थी परिवार से जोड़ दिया गया है।"
            : "Student linked to the family."
          : hi
            ? "विद्यार्थी परिवार से हटा दिया गया है।"
            : "Student removed from the family.",
        { tone: "success" }
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), { tone: "error" });
    }
  };

  const deleteFamily = async (fam: Family) => {
    if (!isAdmin) return;
    if ((familyMembers.get(fam.id) || []).length > 0) {
      return toast(
        hi
          ? "पहले परिवार के सभी विद्यार्थी हटाइए, तब परिवार हटेगा।"
          : "Remove all students from the family first.",
        { tone: "error" }
      );
    }
    try {
      const { error } = await sb
        .from("families")
        .update({ deleted_at: new Date().toISOString() })
        .eq("id", fam.id);
      if (error) throw error;
      setFamilies((list) => list.filter((f) => f.id !== fam.id));
      if (selectedFamilyId === fam.id) setSelectedFamilyId("");
      toast(hi ? "परिवार हटा दिया गया है।" : "Family removed.", { tone: "success" });
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), { tone: "error" });
    }
  };

  // Parivaar ki ek saath fees: har bachche ke hisse ki alag entry,
  // family_group se judi hui — personal profile me apna hissa dikhega.
  const collectFamily = async (fam: Family) => {
    if (!isManager || savingFamPay) return;
    const members = familyMembers.get(fam.id) || [];
    const shares = members
      .map((s) => {
        const d = memberDue(s);
        const raw = famShares[s.id];
        const share = raw === undefined ? d.due : Math.max(0, Number(raw || 0));
        return { s, ...d, share };
      })
      .filter((x) => x.share > 0);
    if (shares.length === 0) {
      return toast(
        hi ? "कृपया कम से कम एक हिस्से की रकम भरिए।" : "Enter at least one share amount.",
        { tone: "error" }
      );
    }
    const over = shares.find((x) => x.share > x.due + 0.01);
    if (over) {
      return toast(
        hi
          ? `${over.s.name} का हिस्सा बाकी ${formatINR(over.due)} से अधिक है।`
          : `${over.s.name}'s share is more than the balance ${formatINR(over.due)}.`,
        { tone: "error" }
      );
    }
    setSavingFamPay(true);
    try {
      const group = shares.length > 1 ? crypto.randomUUID() : null;
      const baseReceipt = makeReceiptNo("TPA");
      const rows = shares.map((x, i) => ({
        student_id: x.s.id,
        month,
        amount_due: Math.max(x.expected, x.paid + x.due),
        previous_balance: 0,
        amount_paid: x.share,
        late_fee: 0,
        late_fee_waived: false,
        heads: [],
        family_group: group,
        paid_on: famPaidOn,
        method: famMethod,
        receipt_no: shares.length > 1 ? `${baseReceipt}-${i + 1}` : baseReceipt,
        note: hi
          ? `परिवार की एक साथ फीस (${i + 1}/${shares.length})`
          : `Family combined fees (${i + 1}/${shares.length})`,
        collected_by: profile?.id || null,
      }));
      const { data, error } = await sb
        .from("fees_payments")
        .insert(rows)
        .select()
        .order("created_at", { ascending: true });
      if (error) throw error;
      for (const [i, x] of shares.entries()) {
        await queueFeesSms({
          student: x.s,
          amount: x.share,
          balance: Math.max(0, x.due - x.share),
          month,
          receiptNo:
            shares.length > 1 ? `${baseReceipt}-${i + 1}` : baseReceipt,
          mobile: fam.mobile || mobileOf(x.s),
          dedupeKey: `fees:${shares.length > 1 ? `${baseReceipt}-${i + 1}` : baseReceipt}`,
        });
      }
      invalidateCache("dash:");
      const total = shares.reduce((sum, x) => sum + x.share, 0);
      await logActivity({
        actor: profile,
        action: "payment",
        tableName: "fees_payments",
        recordId: data?.[0]?.id,
        description: `Family combined fees ${formatINR(total)} (${shares.length} students, ${month})`,
      });
      toast(
        hi
          ? `परिवार की फीस दर्ज हो गई — ${formatINR(total)} (${shares.length} हिस्से, रसीद ${baseReceipt})`
          : `Family fees recorded — ${formatINR(total)} (${shares.length} shares, receipt ${baseReceipt})`,
        { tone: "success" }
      );
      setFamShares({});
      setReceipt((data?.[0] as FeePayment) || null);
      await loadPayments();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), { tone: "error" });
    } finally {
      setSavingFamPay(false);
    }
  };

  // ---- Fee heads CRUD ----
  const addFeeHead = async () => {
    if (!isManager || savingHead) return;
    const name = headName.trim();
    const amt = Number(headAmount || 0);
    if (!name || amt < 0) {
      return toast(
        hi ? "कृपया मद का नाम और सही रकम भरिए।" : "Enter a head name and valid amount.",
        { tone: "error" }
      );
    }
    setSavingHead(true);
    try {
      const { data, error } = await sb
        .from("fee_heads")
        .insert({ head: name, amount: amt, batch_id: headBatchId || null, active: true })
        .select()
        .single();
      if (error) throw error;
      setFeeHeads((list) =>
        [...list, data as FeeHeadRow].sort((a, b) => a.head.localeCompare(b.head))
      );
      setHeadName("");
      setHeadAmount("");
      setHeadBatchId("");
      toast(hi ? "फीस मद जोड़ दी गई है।" : "Fee head added.", { tone: "success" });
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), { tone: "error" });
    } finally {
      setSavingHead(false);
    }
  };

  const updateFeeHead = async (head: FeeHeadRow, patch: Partial<FeeHeadRow>) => {
    if (!isManager) return;
    try {
      const { error } = await sb.from("fee_heads").update(patch).eq("id", head.id);
      if (error) throw error;
      setFeeHeads((list) =>
        list.map((h) => (h.id === head.id ? { ...h, ...patch } : h))
      );
      toast(hi ? "फीस मद सहेज दी गई है।" : "Fee head saved.", { tone: "success" });
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), { tone: "error" });
    }
  };

  const deleteFeeHead = async (head: FeeHeadRow) => {
    if (!isAdmin) return;
    try {
      const { error } = await sb
        .from("fee_heads")
        .update({ deleted_at: new Date().toISOString(), active: false })
        .eq("id", head.id);
      if (error) throw error;
      setFeeHeads((list) => list.filter((h) => h.id !== head.id));
      toast(hi ? "फीस मद हटा दी गई है।" : "Fee head removed.", { tone: "success" });
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), { tone: "error" });
    }
  };

  // Mahina-vaar bakayadar: expected fees ya entry me likha kul dey
  // (heads/late fee/purana bakaya sahit), jo zyada ho, minus jama.
  const defaulters = useMemo(() => {
    const byStudent = new Map<
      string,
      { paid: number; dueBase: number; carried: number; extra: number; advDisc: number }
    >();
    payments
      .filter((p) => (p.month || "").slice(0, 7) === month)
      .forEach((p) => {
        const row = byStudent.get(p.student_id) || {
          paid: 0,
          dueBase: 0,
          carried: 0,
          extra: 0,
          advDisc: 0,
        };
        row.paid += Number(p.amount_paid || 0);
        row.dueBase = Math.max(row.dueBase, Number(p.amount_due || 0));
        row.carried = Math.max(row.carried, Number(p.previous_balance || 0));
        row.extra = Math.max(row.extra, paymentExtraOf(p));
        row.advDisc = Math.max(row.advDisc, Number(p.advance_discount || 0));
        byStudent.set(p.student_id, row);
      });
    return students
      .filter((s) => s.active)
      .filter((s) => !defaulterBatch || s.batch_id === defaulterBatch)
      .map((s) => {
        const b = s.batch_id ? batchMap.get(s.batch_id) : undefined;
        // Gap: poora mahina band = fees 0 (suchi me nahi aayega),
        // aadha mahina fee_mode ke hisab se.
        const gap = gapFeeForMonth(
          expectedFeeOf(s, b),
          month,
          gapsMap.get(s.id) || []
        );
        const agg = byStudent.get(s.id) || {
          paid: 0,
          dueBase: 0,
          carried: 0,
          extra: 0,
          advDisc: 0,
        };
        let dueBase = Math.max(gap.fee, agg.dueBase);
        if (gap.gapDays > 0) {
          dueBase = Math.min(dueBase, gap.fee + agg.carried + agg.extra);
        }
        const due = Math.max(0, dueBase - agg.advDisc - agg.paid);
        return {
          student: s,
          batchName: b?.name || "—",
          expected: dueBase,
          paid: agg.paid,
          due,
          gap,
        };
      })
      .filter((r) => r.due > 0)
      .sort((a, b) => b.due - a.due);
  }, [students, payments, month, batchMap, defaulterBatch, gapsMap]);

  const defaultersTotalDue = defaulters.reduce((s, d) => s + d.due, 0);

  // Fees smaran SMS: ek chhota shisht Devanagari SMS (70 akshar),
  // sms_queue me dedupe_key ke saath — ek mahine me ek hi baar.
  const queueFeeReminder = async (d: (typeof defaulters)[number]): Promise<boolean> => {
    const mobile = smsMobile(mobileOf(d.student));
    if (!mobile) return false;
    const { error } = await sb.from("sms_queue").insert({
      kind: "fees_reminder",
      student_id: d.student.id,
      family_id: d.student.family_id || null,
      mobile,
      message: renderSmsTemplate(settings, "fees_reminder_sms", {
        name: smsFirstName(d.student.name),
        naam: d.student.name,
        due: smsAmount(d.due),
        amount: smsAmount(d.due),
        month: smsMonth(month),
        batch: d.batchName,
        class_name: d.student.class_name || "",
      }),
      month,
      dedupe_key: `fees-reminder-${d.student.id}-${month}`,
      created_by: profile?.id || null,
    });
    // Duplicate dedupe_key = is mahine ka smaran pehle ja chuka hai
    if (error && !/duplicate|unique/i.test(error.message)) throw error;
    return !error;
  };

  const remindOneSms = async (d: (typeof defaulters)[number]) => {
    if (smsBusy) return;
    if (mobileOf(d.student).replace(/\D/g, "").length < 10) {
      return toast(
        hi ? "इस विद्यार्थी का मोबाइल नंबर नहीं है।" : "No mobile number for this student.",
        { tone: "error" }
      );
    }
    setSmsBusy(true);
    try {
      const queued = await queueFeeReminder(d);
      toast(
        queued
          ? hi
            ? "फीस स्मरण SMS भेजने की सूची में डाल दिया गया है।"
            : "Fee reminder SMS queued."
          : hi
            ? "इस महीने का स्मरण पहले ही भेजा जा चुका है।"
            : "This month's reminder was already sent.",
        { tone: queued ? "success" : "info" }
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), { tone: "error" });
    } finally {
      setSmsBusy(false);
    }
  };

  const remindAllSms = async () => {
    if (smsBusy || defaulters.length === 0) return;
    setSmsBusy(true);
    try {
      let queued = 0;
      let skipped = 0;
      for (const d of defaulters) {
        if (await queueFeeReminder(d)) queued += 1;
        else skipped += 1;
      }
      toast(
        hi
          ? `${queued} स्मरण SMS सूची में डाले गए${skipped ? `, ${skipped} छोड़े गए (नंबर नहीं / पहले भेजा गया)` : ""}।`
          : `${queued} reminder SMS queued${skipped ? `, ${skipped} skipped (no number / already sent)` : ""}.`,
        { tone: "success" }
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), { tone: "error" });
    } finally {
      setSmsBusy(false);
    }
  };

  const monthReceipts = useMemo(
    () => payments.filter((p) => (p.month || "").slice(0, 7) === month),
    [payments, month]
  );

  // Receipt balance: total due minus everything paid for that month
  // (so a partial payment does not show the full amount as balance).
  const receiptBalance = useMemo(() => {
    if (!receipt) return 0;
    const due = Number(receipt.amount_due ?? receipt.amount_paid);
    const paidForMonth = payments
      .filter(
        (p) =>
          p.student_id === receipt.student_id &&
          (p.month || "").slice(0, 7) === (receipt.month || "").slice(0, 7)
      )
      .reduce((s, p) => s + Number(p.amount_paid || 0), 0);
    return Math.max(
      0,
      due -
        Number(receipt.advance_discount || 0) -
        Math.max(paidForMonth, Number(receipt.amount_paid || 0))
    );
  }, [receipt, payments]);

  const exportFeesCSV = () => {
    downloadFile(
      `fees-${month}.csv`,
      toCSV(
        monthReceipts.map((p) => ({
          receipt_no: p.receipt_no || "",
          student: studentMap.get(p.student_id)?.name || p.student_id,
          month: p.month,
          amount_due: p.amount_due ?? 0,
          amount_paid: p.amount_paid,
          late_fee: p.late_fee ?? 0,
          method: p.method,
          paid_on: p.paid_on,
          note: p.note || "",
        }))
      )
    );
  };

  if (!isManager) {
    return (
      <EmptyState
        icon={<ReceiptIndianRupee size={20} />}
        title={
          hi
            ? "फीस केवल Admin और Principal देख सकते हैं।"
            : "Fees can be seen only by Admin and Principal."
        }
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <SegmentedTabs
          active={tab}
          onChange={setTab}
          tabs={[
            { id: "collect", label: hi ? "फीस जमा" : "Collect Fee" },
            {
              id: "family",
              label: hi ? "परिवार" : "Family",
              count: families.length || undefined,
            },
            { id: "heads", label: hi ? "फीस मद" : "Fee Heads" },
            {
              id: "defaulters",
              label: hi ? "बकायादार" : "Defaulters",
              count: defaulters.length,
            },
            { id: "history", label: hi ? "रसीदें" : "Receipts", count: monthReceipts.length },
            {
              id: "online",
              label: hi ? "ऑनलाइन अनुरोध" : "Online Requests",
              count: onlineReqs.length,
            },
            { id: "installments", label: hi ? "किस्तें" : "Instalments" },
            // Sangrah report = kul sangrah, sirf Admin
            ...(isAdmin
              ? [{ id: "report", label: hi ? "संग्रह रिपोर्ट" : "Collection Report" }]
              : []),
          ]}
        />
        {tab !== "installments" && tab !== "report" && (
        <div className="flex items-center gap-2">
          <Input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="w-auto tabular-nums"
          />
          {/* Mahine ki saari rasidon ki CSV = kul sangrah, sirf Admin */}
          {canCollectTotal && (
            <Button variant="secondary" size="sm" onClick={exportFeesCSV}>
              <Download size={14} /> CSV
            </Button>
          )}
        </div>
        )}
      </div>

      {tab === "installments" && <GlobalInstallmentsPanel />}
      {tab === "report" && isAdmin && <FeeCollectionReportPanel />}

      {tab === "collect" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <Card className="lg:col-span-7">
            <SectionHeader
              title={hi ? "फीस जमा कीजिए" : "Record Fee Payment"}
              subtitle={
                hi
                  ? `माह: ${formatMonthLabel(month, lang)}`
                  : `Billing cycle: ${formatMonthLabel(month, lang)}`
              }
            />
            <form onSubmit={handleCollect} className="space-y-4">
              <Field label={hi ? "विद्यार्थी चुनिए" : "Select Student"} required>
                <SearchSelect
                  value={studentId}
                  onChange={setStudentId}
                  placeholder={hi ? "विद्यार्थी का नाम, प्रवेश क्रमांक या मोबाइल लिखिए…" : "Type student name, admission no., or phone..."}
                  options={students
                    .filter((s) => s.active)
                    .map((s) => ({
                      id: s.id,
                      label: s.name,
                      sub: [batchMap.get(s.batch_id || "")?.name, s.admission_no, s.mobile]
                        .filter(Boolean)
                        .join(" · "),
                    }))}
                />
              </Field>

              {selectedStudent && (
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#0D1626] border border-slate-200 dark:border-[#1F2F47] grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs tabular-nums">
                  <div>
                    <div className="text-slate-500">{hi ? "मूल फीस" : "Base Tuition"}</div>
                    <div className="font-mono font-semibold text-slate-900 dark:text-white mt-0.5">
                      {formatINR(baseFee)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">{hi ? "छूट" : "Discount"}</div>
                    <div className="font-mono font-semibold text-slate-900 dark:text-white mt-0.5">
                      {formatINR(discount)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">{hi ? "पहले जमा" : "Already Paid"}</div>
                    <div className="font-mono font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5">
                      {formatINR(alreadyPaidForMonth)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">{hi ? "इस माह बाकी" : "Balance Due"}</div>
                    <div className="font-mono font-semibold text-rose-700 dark:text-rose-400 mt-0.5">
                      {formatINR(Math.max(0, netTuition - alreadyPaidForMonth))}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">
                      {hi ? "पुराना बकाया" : "Previous Balance"}
                    </div>
                    <div className="font-mono font-semibold text-rose-700 dark:text-rose-400 mt-0.5">
                      {formatINR(previousBalance)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">
                      {hi ? "कुल देय" : "Total Payable"}
                    </div>
                    <div className="font-mono font-bold text-slate-900 dark:text-white mt-0.5">
                      {formatINR(totalPayable)}
                    </div>
                  </div>
                </div>
              )}

              {selectedStudent && monthGap.gapDays > 0 && (
                <p className="text-xs text-amber-700 dark:text-amber-400">
                  {monthGap.fullMonthGap
                    ? hi
                      ? "इस महीने विद्यार्थी पूरे समय अंतराल में रहे, इसलिए इस महीने की फीस ₹0 है।"
                      : "The student was on a gap for this whole month, so this month's fee is ₹0."
                    : monthGap.mode === "waived"
                      ? hi
                        ? `इस महीने ${monthGap.gapDays} दिन अंतराल रहा और आधे महीने की फीस भी माफ़ है, इसलिए फीस ₹0 है।`
                        : `Gap of ${monthGap.gapDays} days this month and the partial-month fee is waived, so the fee is ₹0.`
                      : monthGap.mode === "full"
                        ? hi
                          ? `इस महीने ${monthGap.gapDays} दिन अंतराल रहा, पर आधे महीने की भी पूरी फीस लगेगी।`
                          : `Gap of ${monthGap.gapDays} days this month, but the full fee applies for the partial month.`
                        : hi
                          ? `इस महीने ${monthGap.gapDays} दिन अंतराल रहा, इसलिए ${monthGap.activeDays} दिन की फीस ${formatINR(monthGap.fee)} लगी है।`
                          : `Gap of ${monthGap.gapDays} days this month, so the fee for ${monthGap.activeDays} days is ${formatINR(monthGap.fee)}.`}
                </p>
              )}

              {/* Parivaar se juda student: bhai-behen aur kul baki */}
              {selectedStudent?.family_id &&
                (familyMembers.get(selectedStudent.family_id) || []).length > 1 && (
                  <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#0D1626] border border-slate-200 dark:border-[#1F2F47] text-xs space-y-1.5">
                    <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-white">
                      <Users size={14} />
                      {hi ? "परिवार के विद्यार्थी" : "Family students"}
                      <span className="font-normal text-slate-500">
                        · {formatMonthLabel(month, lang)}
                      </span>
                    </div>
                    {(familyMembers.get(selectedStudent.family_id) || []).map((s) => {
                      const d = memberDue(s);
                      return (
                        <div key={s.id} className="flex justify-between tabular-nums">
                          <span className="text-slate-600 dark:text-slate-300">{s.name}</span>
                          <span className="font-mono">
                            {d.due > 0
                              ? `${hi ? "बाकी" : "Due"} ${formatINR(d.due)}`
                              : hi
                                ? "पूरी जमा ✓"
                                : "Paid in full"}
                          </span>
                        </div>
                      );
                    })}
                    <div className="flex items-center justify-between pt-1 border-t border-slate-200 dark:border-[#1F2F47]">
                      <span className="font-semibold text-slate-900 dark:text-white tabular-nums">
                        {hi ? "परिवार का कुल बाकी" : "Family total due"}:{" "}
                        {formatINR(
                          (familyMembers.get(selectedStudent.family_id) || []).reduce(
                            (sum, s) => sum + memberDue(s).due,
                            0
                          )
                        )}
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setSelectedFamilyId(selectedStudent.family_id as string);
                          setTab("family");
                        }}
                      >
                        {hi ? "एक साथ जमा कीजिए" : "Collect together"}
                      </Button>
                    </div>
                  </div>
                )}

              {/* Advance fees + fee heads */}
              {selectedStudent && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Field label={hi ? "अग्रिम महीने (1–12)" : "Advance months (1–12)"}>
                    <Select
                      value={advanceMonths}
                      onChange={(e) => setAdvanceMonths(Number(e.target.value))}
                    >
                      {Array.from({ length: 12 }, (_, i) => i + 1).map((n) => (
                        <option key={n} value={n}>
                          {n === 1
                            ? hi
                              ? "1 महीना (सामान्य)"
                              : "1 month (normal)"
                            : hi
                              ? `${n} महीने (${formatMonthLabel(month, lang)} – ${formatMonthLabel(addMonths(month, n - 1), lang)})`
                              : `${n} months (${formatMonthLabel(month, lang)} – ${formatMonthLabel(addMonths(month, n - 1), lang)})`}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field
                    label={
                      hi ? "अग्रिम छूट — कुल (₹)" : "Advance discount — total (₹)"
                    }
                  >
                    <Input
                      type="number"
                      min="0"
                      disabled={advanceMonths <= 1}
                      value={advanceMonths <= 1 ? "0" : advanceDiscount}
                      onChange={(e) => setAdvanceDiscount(e.target.value)}
                      className="font-mono tabular-nums"
                    />
                  </Field>
                </div>
              )}
              {selectedStudent && advanceMonths > 1 && (
                <div className="text-xs text-slate-500 space-y-1 tabular-nums">
                  {advanceRows.map((r) => (
                    <div key={r.month} className="flex justify-between">
                      <span>{formatMonthLabel(r.month, lang)}</span>
                      <span className="font-mono">
                        {hi ? "देय" : "Due"} {formatINR(r.due)}
                        {r.paidAlready > 0
                          ? ` · ${hi ? "जमा" : "Paid"} ${formatINR(r.paidAlready)}`
                          : ""}
                        {r.discountShare > 0
                          ? ` · ${hi ? "छूट" : "Discount"} ${formatINR(r.discountShare)}`
                          : ""}
                        {" · "}
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {formatINR(r.payable)}
                        </span>
                      </span>
                    </div>
                  ))}
                  <p>
                    {hi
                      ? "हर महीने की अलग प्रविष्टि बनेगी और सब एक साथ जुड़ी रहेंगी।"
                      : "Each month gets its own entry, linked together."}
                  </p>
                </div>
              )}

              {selectedStudent && applicableHeads.length > 0 && (
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 mb-2">
                    <Tags size={14} />
                    {hi ? "फीस मद जोड़िए" : "Add fee heads"}
                    {headsTotal > 0 && (
                      <span className="font-mono tabular-nums text-slate-500">
                        · {formatINR(headsTotal)}
                      </span>
                    )}
                  </div>
                  <div className="space-y-2">
                    {applicableHeads.map((h) => {
                      const checked = selectedHeads[h.id] !== undefined;
                      return (
                        <div key={h.id} className="flex items-center gap-2.5">
                          <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200 flex-1 min-w-0 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) =>
                                setSelectedHeads((prev) => {
                                  const next = { ...prev };
                                  if (e.target.checked) next[h.id] = String(h.amount);
                                  else delete next[h.id];
                                  return next;
                                })
                              }
                            />
                            <span className="truncate">
                              {h.head}
                              {h.batch_id
                                ? ` · ${batchMap.get(h.batch_id)?.name || ""}`
                                : ""}
                            </span>
                          </label>
                          <Input
                            type="number"
                            min="0"
                            disabled={!checked}
                            value={checked ? selectedHeads[h.id] : String(h.amount)}
                            onChange={(e) =>
                              setSelectedHeads((prev) => ({
                                ...prev,
                                [h.id]: e.target.value,
                              }))
                            }
                            className="w-24 font-mono tabular-nums text-right"
                            aria-label={hi ? `${h.head} की रकम` : `${h.head} amount`}
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label={hi ? "प्राप्त रकम (₹)" : "Amount Received (₹)"} required>
                  <Input
                    type="number"
                    required
                    min="1"
                    value={amountPaid}
                    onChange={(e) => setAmountPaid(e.target.value)}
                    className="font-mono tabular-nums"
                  />
                </Field>
                <Field label={hi ? "विलंब शुल्क (₹)" : "Late Fee (₹)"}>
                  <div className="flex items-center gap-2">
                    <Input
                      type="number"
                      min="0"
                      disabled={waiveLate}
                      value={waiveLate ? "0" : lateFee}
                      onChange={(e) => setLateFee(e.target.value)}
                      className="font-mono tabular-nums"
                    />
                    <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 shrink-0 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={waiveLate}
                        onChange={(e) => setWaiveLate(e.target.checked)}
                      />
                      {hi ? "माफ़ कीजिए" : "Waive"}
                    </label>
                  </div>
                </Field>
                <Field label={hi ? "भुगतान तिथि" : "Payment Date"}>
                  <Input type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
                </Field>
                <Field label={hi ? "भुगतान का तरीका" : "Payment Method"}>
                  <Select
                    value={method}
                    onChange={(e) => setMethod(e.target.value as typeof method)}
                  >
                    <option value="cash">{hi ? "नकद" : "Cash"}</option>
                    <option value="upi">UPI</option>
                    <option value="bank">{hi ? "बैंक से" : "Bank Transfer"}</option>
                    <option value="other">{hi ? "अन्य" : "Other"}</option>
                  </Select>
                </Field>
              </div>

              <Field label={hi ? "टिप्पणी (वैकल्पिक)" : "Note (optional)"}>
                <Input
                  placeholder={hi ? "संदर्भ क्रमांक, किस्त की टिप्पणी…" : "Reference number, installment note..."}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </Field>

              <Button type="submit" size="lg" disabled={saving} className="w-full sm:w-auto">
                <Wallet size={16} />
                {saving ? t("saving") : hi ? "सहेजिए और रसीद बनाइए" : "Save & Generate Receipt"}
              </Button>
            </form>

            {/* Fee installments for the selected student */}
            {selectedStudent && (
              <div className="mt-5 pt-4 border-t border-slate-100 dark:border-[#1A2940]">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  {hi ? "फीस की किस्तें" : "Fee Installments"}
                  <span className="text-slate-500 font-normal"> · {selectedStudent.name}</span>
                </h3>
                {installmentError && (
                  <p className="text-xs text-rose-700 dark:text-rose-400 mt-1.5">
                    {installmentError}
                  </p>
                )}
                {installments.length === 0 ? (
                  <p className="text-xs text-slate-500 mt-1.5">
                    {hi
                      ? "इस विद्यार्थी की कोई किस्त नहीं है। नीचे से नई किस्त जोड़िए।"
                      : "No installments for this student yet. Add one below."}
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-[#1A2940] mt-1">
                    {installments.map((inst) => {
                      const paidAmt = Number(inst.paid_amount || 0);
                      const bal = Math.max(0, Number(inst.amount || 0) - paidAmt);
                      const waived = inst.status === "waived";
                      const overdue =
                        !waived && bal > 0 && inst.due_date < todayISO();
                      return (
                        <div
                          key={inst.id}
                          className="py-2.5 flex items-center justify-between gap-3 text-sm"
                        >
                          <div className="min-w-0">
                            <div className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                              {formatINR(inst.amount)}
                              <span className="text-xs font-normal text-slate-500">
                                {" · "}
                                {hi ? "जमा" : "Paid"} {formatINR(paidAmt)}
                                {" · "}
                                {hi ? "बाकी" : "Balance"} {formatINR(bal)}
                              </span>
                            </div>
                            <div
                              className={`text-xs tabular-nums ${overdue ? "text-rose-700 dark:text-rose-400 font-semibold" : "text-slate-500"}`}
                            >
                              {hi ? "तिथि" : "Due"}: {formatDate(inst.due_date, lang)}
                              {inst.note ? ` · ${inst.note}` : ""}
                              {inst.receipt_no ? ` · ${inst.receipt_no}` : ""}
                            </div>
                          </div>
                          <StatusText
                            tone={waived ? "neutral" : bal <= 0 ? "success" : overdue ? "danger" : "warning"}
                          >
                            {waived
                              ? hi
                                ? "माफ़"
                                : "Waived"
                              : bal <= 0
                                ? hi
                                  ? "पूरी जमा"
                                  : "Paid in full"
                                : overdue
                                  ? hi
                                    ? "तिथि बीत गई"
                                    : "Overdue"
                                  : hi
                                    ? "बाकी"
                                    : "Pending"}
                          </StatusText>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-3">
                  <Field label={hi ? "नई किस्त की रकम (₹)" : "New installment amount (₹)"}>
                    <Input
                      type="number"
                      min="1"
                      value={instAmount}
                      onChange={(e) => setInstAmount(e.target.value)}
                      className="font-mono tabular-nums"
                    />
                  </Field>
                  <Field label={hi ? "किस्त की तिथि" : "Installment date"}>
                    <Input
                      type="date"
                      value={instDueDate}
                      onChange={(e) => setInstDueDate(e.target.value)}
                    />
                  </Field>
                  <Field label={hi ? "टिप्पणी (वैकल्पिक)" : "Note (optional)"}>
                    <Input value={instNote} onChange={(e) => setInstNote(e.target.value)} />
                  </Field>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={savingInst}
                  onClick={addInstallment}
                  className="mt-3"
                >
                  {savingInst
                    ? t("saving")
                    : hi
                      ? "नई किस्त जोड़िए"
                      : "Add installment"}
                </Button>
              </div>
            )}
          </Card>

          <Card className="lg:col-span-5">
            <SectionHeader title={hi ? "हाल की जमा फीस" : "Latest Collections"} subtitle={formatMonthLabel(month, lang)} />
            {loading ? (
              <TableSkeleton rows={5} />
            ) : monthReceipts.length === 0 ? (
              <EmptyState icon={<ReceiptIndianRupee size={20} />} title={hi ? "इस महीने कोई जमा नहीं है" : "No payments for this month"} />
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
                {monthReceipts.slice(0, 8).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setReceipt(p)}
                    className="w-full py-2.5 flex items-center justify-between gap-2 text-left hover:opacity-80 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 dark:text-white truncate">
                        {studentMap.get(p.student_id)?.name || (hi ? "विद्यार्थी" : "Student")}
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                        {p.receipt_no || (hi ? "रसीद" : "Receipt")} · {formatDate(p.paid_on, lang)} · {methodLabel(p.method, hi)}
                      </div>
                    </div>
                    <span className="font-mono text-sm font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums shrink-0">
                      {formatINR(p.amount_paid)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {tab === "family" && (
        <div className="space-y-4">
          <Card>
            <SectionHeader
              title={hi ? "परिवार / भाई-बहन" : "Family / Siblings"}
              subtitle={
                hi
                  ? "भाई-बहन को एक परिवार से जोड़िए; फिर सबकी फीस एक साथ जमा होगी और हर बच्चे का हिस्सा अलग दर्ज होगा।"
                  : "Link siblings into one family; collect together with each child's share recorded separately."
              }
            />
            {familyError && (
              <p className="text-xs text-rose-700 dark:text-rose-400 mb-3">
                {hi
                  ? `परिवार सूची लोड नहीं हो सकी: ${familyError}`
                  : `Could not load families: ${familyError}`}
              </p>
            )}
            {isManager ? (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <Field label={hi ? "परिवार का नाम" : "Family name"}>
                    <Input
                      value={famName}
                      onChange={(e) => setFamName(e.target.value)}
                      placeholder={hi ? "जैसे कश्यप परिवार" : "e.g. Kashyap family"}
                    />
                  </Field>
                  <Field label={hi ? "अभिभावक का नाम" : "Parent name"}>
                    <Input value={famParent} onChange={(e) => setFamParent(e.target.value)} />
                  </Field>
                  <Field label={hi ? "मोबाइल नंबर" : "Mobile number"}>
                    <Input
                      value={famMobile}
                      onChange={(e) => setFamMobile(e.target.value)}
                      inputMode="numeric"
                      className="font-mono tabular-nums"
                    />
                  </Field>
                </div>
                <Button type="button" disabled={savingFamily} onClick={createFamily}>
                  <Users size={14} />
                  {savingFamily
                    ? t("saving")
                    : hi
                      ? "नया परिवार जोड़िए"
                      : "Add family"}
                </Button>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <Field label={hi ? "विद्यार्थी चुनिए" : "Select student"}>
                    <SearchSelect
                      value={linkStudentId}
                      onChange={setLinkStudentId}
                      placeholder={hi ? "विद्यार्थी का नाम लिखिए…" : "Type student name..."}
                      options={students
                        .filter((s) => s.active)
                        .map((s) => ({
                          id: s.id,
                          label: s.name,
                          sub: [
                            batchMap.get(s.batch_id || "")?.name,
                            s.family_id
                              ? families.find((f) => f.id === s.family_id)?.name ||
                                (hi ? "परिवार से जुड़ा है" : "In a family")
                              : hi
                                ? "परिवार से नहीं जुड़ा"
                                : "Not in a family",
                          ]
                            .filter(Boolean)
                            .join(" · "),
                        }))}
                    />
                  </Field>
                  <Field label={hi ? "परिवार चुनिए" : "Select family"}>
                    <Select
                      value={selectedFamilyId}
                      onChange={(e) => setSelectedFamilyId(e.target.value)}
                    >
                      <option value="">{hi ? "— परिवार चुनिए —" : "— Select family —"}</option>
                      {families.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name || f.parent_name || f.id.slice(0, 8)}
                          {` (${(familyMembers.get(f.id) || []).length})`}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={!linkStudentId || !selectedFamilyId}
                  onClick={async () => {
                    await linkStudentToFamily(linkStudentId, selectedFamilyId);
                    setLinkStudentId("");
                  }}
                >
                  {hi ? "विद्यार्थी को परिवार से जोड़िए" : "Link student to family"}
                </Button>
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                {hi
                  ? "परिवार जोड़ना और फीस जमा करना Admin/Principal का काम है।"
                  : "Family linking and collection are for Admin/Principal."}
              </p>
            )}
          </Card>

          {families.length === 0 ? (
            <Card>
              <EmptyState
                icon={<Users size={20} />}
                title={hi ? "अभी कोई परिवार नहीं है" : "No families yet"}
                description={
                  hi
                    ? "ऊपर से परिवार जोड़कर भाई-बहन को उससे जोड़िए।"
                    : "Add a family above and link siblings to it."
                }
              />
            </Card>
          ) : (
            families.map((fam) => {
              const members = familyMembers.get(fam.id) || [];
              const dues = members.map((s) => ({ s, ...memberDue(s) }));
              const familyTotalDue = dues.reduce((sum, d) => sum + d.due, 0);
              const sharesTotal = dues.reduce((sum, d) => {
                const raw = famShares[d.s.id];
                return sum + (raw === undefined ? d.due : Math.max(0, Number(raw || 0)));
              }, 0);
              const isSelected = selectedFamilyId === fam.id;
              return (
                <Card key={fam.id}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-slate-900 dark:text-white">
                        {fam.name || fam.parent_name || (hi ? "परिवार" : "Family")}
                      </div>
                      <div className="text-xs text-slate-500 tabular-nums">
                        {[
                          fam.parent_name && fam.name ? fam.parent_name : null,
                          fam.mobile,
                          hi
                            ? `${members.length} विद्यार्थी`
                            : `${members.length} students`,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-slate-500 tabular-nums">
                        {formatMonthLabel(month, lang)} ·{" "}
                        {hi ? "कुल बाकी" : "Total due"}{" "}
                        <span className="font-mono font-bold text-rose-700 dark:text-rose-400">
                          {formatINR(familyTotalDue)}
                        </span>
                      </span>
                      <FamilyEditButton family={fam} onSaved={loadPayments} />
                      <Button
                        type="button"
                        size="sm"
                        variant={isSelected ? "primary" : "secondary"}
                        onClick={() => setSelectedFamilyId(isSelected ? "" : fam.id)}
                      >
                        {hi ? "फीस जमा" : "Collect"}
                      </Button>
                      {isAdmin && members.length === 0 && (
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() => deleteFamily(fam)}
                        >
                          {hi ? "हटाइए" : "Remove"}
                        </Button>
                      )}
                    </div>
                  </div>

                  {members.length === 0 ? (
                    <p className="text-xs text-slate-500 mt-2">
                      {hi
                        ? "इस परिवार में अभी कोई विद्यार्थी नहीं जुड़ा है।"
                        : "No students linked to this family yet."}
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-[#1A2940] mt-1">
                      {dues.map((d) => (
                        <div
                          key={d.s.id}
                          className="py-2.5 flex flex-wrap items-center gap-2.5"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="text-sm font-medium text-slate-900 dark:text-white truncate">
                              {d.s.name}
                            </div>
                            <div className="text-[11px] text-slate-500 tabular-nums">
                              {batchMap.get(d.s.batch_id || "")?.name || "—"} ·{" "}
                              {hi ? "अपेक्षित" : "Expected"} {formatINR(d.expected)} ·{" "}
                              {hi ? "जमा" : "Paid"} {formatINR(d.paid)} ·{" "}
                              {hi ? "बाकी" : "Due"}{" "}
                              <span className="font-mono font-semibold text-rose-700 dark:text-rose-400">
                                {formatINR(d.due)}
                              </span>
                            </div>
                          </div>
                          {isSelected && isManager && (
                            <Input
                              type="number"
                              min="0"
                              value={famShares[d.s.id] ?? String(d.due)}
                              onChange={(e) =>
                                setFamShares((prev) => ({
                                  ...prev,
                                  [d.s.id]: e.target.value,
                                }))
                              }
                              className="w-24 font-mono tabular-nums text-right"
                              aria-label={`${d.s.name} share`}
                            />
                          )}
                          {isManager && (
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              onClick={() => linkStudentToFamily(d.s.id, null)}
                            >
                              {hi ? "हटाइए" : "Unlink"}
                            </Button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {isSelected && isManager && members.length > 0 && (
                    <div className="mt-3 pt-3 border-t border-slate-100 dark:border-[#1A2940] space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <Field label={hi ? "भुगतान तिथि" : "Payment date"}>
                          <Input
                            type="date"
                            value={famPaidOn}
                            onChange={(e) => setFamPaidOn(e.target.value)}
                          />
                        </Field>
                        <Field label={hi ? "भुगतान का तरीका" : "Payment method"}>
                          <Select
                            value={famMethod}
                            onChange={(e) => setFamMethod(e.target.value as typeof famMethod)}
                          >
                            <option value="cash">{hi ? "नकद" : "Cash"}</option>
                            <option value="upi">UPI</option>
                            <option value="bank">{hi ? "बैंक" : "Bank Transfer"}</option>
                            <option value="other">{hi ? "अन्य" : "Other"}</option>
                          </Select>
                        </Field>
                        <div className="flex items-end pb-1 text-sm tabular-nums">
                          <span className="text-slate-500 mr-2">
                            {hi ? "कुल जमा" : "Total"}
                          </span>
                          <span className="font-mono font-bold text-slate-900 dark:text-white">
                            {formatINR(sharesTotal)}
                          </span>
                        </div>
                      </div>
                      <Button
                        type="button"
                        size="lg"
                        disabled={savingFamPay || sharesTotal <= 0}
                        onClick={() => collectFamily(fam)}
                      >
                        <Wallet size={16} />
                        {savingFamPay
                          ? t("saving")
                          : hi
                            ? "परिवार की फीस एक साथ जमा कीजिए"
                            : "Collect family fees together"}
                      </Button>
                      <p className="text-[11px] text-slate-500">
                        {hi
                          ? "हर बच्चे के हिस्से की अलग प्रविष्टि और रसीद बनेगी; सब एक साथ जुड़ी रहेंगी।"
                          : "Each child's share gets its own entry and receipt, linked together."}
                      </p>
                    </div>
                  )}
                </Card>
              );
            })
          )}
        </div>
      )}

      {tab === "heads" && (
        <Card>
          <SectionHeader
            title={hi ? "फीस मद" : "Fee Heads"}
            subtitle={
              hi
                ? "प्रवेश, किताब, नोट्स जैसी मदें बनाइए; फीस जमा करते समय चुनकर जोड़िए। बैच चुनने पर मद केवल उसी बैच में दिखेगी।"
                : "Create heads like Admission, Books, Notes; apply them while collecting. A batch-specific head shows only for that batch."
            }
          />
          {feeHeadError && (
            <p className="text-xs text-rose-700 dark:text-rose-400 mb-3">
              {hi
                ? `फीस मद सूची लोड नहीं हो सकी: ${feeHeadError}`
                : `Could not load fee heads: ${feeHeadError}`}
            </p>
          )}
          {isManager && (
            <div className="space-y-3 mb-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Field label={hi ? "मद का नाम" : "Head name"}>
                  <Input
                    value={headName}
                    onChange={(e) => setHeadName(e.target.value)}
                    placeholder={hi ? "प्रवेश / पुस्तकें / टिप्पणी…" : "Admission / Books / Notes…"}
                    list="fee-head-names"
                  />
                  <datalist id="fee-head-names">
                    {["Admission", "Registration", "Books", "Notes", "Test Series", "Fine", "Other"].map(
                      (n) => (
                        <option key={n} value={n} />
                      )
                    )}
                  </datalist>
                </Field>
                <Field label={hi ? "रकम (₹)" : "Amount (₹)"}>
                  <Input
                    type="number"
                    min="0"
                    value={headAmount}
                    onChange={(e) => setHeadAmount(e.target.value)}
                    className="font-mono tabular-nums"
                  />
                </Field>
                <Field label={hi ? "बैच (वैकल्पिक)" : "Batch (optional)"}>
                  <Select value={headBatchId} onChange={(e) => setHeadBatchId(e.target.value)}>
                    <option value="">{hi ? "सभी बैच" : "All batches"}</option>
                    {batches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              <Button type="button" disabled={savingHead} onClick={addFeeHead}>
                <Tags size={14} />
                {savingHead ? t("saving") : hi ? "नई मद जोड़िए" : "Add fee head"}
              </Button>
            </div>
          )}

          {feeHeads.length === 0 ? (
            <EmptyState
              icon={<Tags size={20} />}
              title={hi ? "अभी कोई फीस मद नहीं है" : "No fee heads yet"}
            />
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
              {feeHeads.map((h) => (
                <div key={h.id} className="py-2.5 flex flex-wrap items-center gap-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-slate-900 dark:text-white truncate">
                      {h.head}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {h.batch_id
                        ? batchMap.get(h.batch_id)?.name || (hi ? "बैच" : "Batch")
                        : hi
                          ? "सभी बैच"
                          : "All batches"}
                      {" · "}
                      {h.active ? (hi ? "चालू" : "Active") : hi ? "बंद" : "Inactive"}
                    </div>
                  </div>
                  <Input
                    type="number"
                    min="0"
                    disabled={!isManager}
                    value={headEdits[h.id] ?? String(h.amount)}
                    onChange={(e) =>
                      setHeadEdits((prev) => ({ ...prev, [h.id]: e.target.value }))
                    }
                    className="w-24 font-mono tabular-nums text-right"
                    aria-label={hi ? `${h.head} की रकम` : `${h.head} amount`}
                  />
                  {isManager && (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() =>
                          updateFeeHead(h, {
                            amount: Math.max(0, Number(headEdits[h.id] ?? h.amount)),
                          })
                        }
                      >
                        {hi ? "सहेजिए" : "Save"}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => updateFeeHead(h, { active: !h.active })}
                      >
                        {h.active
                          ? hi
                            ? "बंद कीजिए"
                            : "Deactivate"
                          : hi
                            ? "चालू कीजिए"
                            : "Activate"}
                      </Button>
                    </>
                  )}
                  {isAdmin && (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => deleteFeeHead(h)}
                    >
                      {hi ? "हटाइए" : "Remove"}
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
          <p className="text-[11px] text-slate-500 mt-3">
            {hi
              ? "मद हटाना केवल Admin कर सकता है। बंद मद फीस जमा करते समय नहीं दिखेगी।"
              : "Only the Admin can remove a head. Inactive heads do not show while collecting."}
          </p>
        </Card>
      )}

      {tab === "defaulters" && (
        <Card>
          <SectionHeader
            title={
              hi
                ? `बकाया फीस — ${formatMonthLabel(month, lang)}`
                : `Pending Fees — ${formatMonthLabel(month, lang)}`
            }
            subtitle={
              hi
                ? `${defaulters.length} विद्यार्थियों की फीस बाकी है${
                    // Kul bakaya sirf Admin ko
                    canCollectTotal
                      ? ` · कुल बाकी ${formatINR(defaultersTotalDue)}`
                      : ""
                  }`
                : `${defaulters.length} students with remaining balance${
                    canCollectTotal
                      ? ` · Total due ${formatINR(defaultersTotalDue)}`
                      : ""
                  }`
            }
          />
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <Select
              value={defaulterBatch}
              onChange={(e) => setDefaulterBatch(e.target.value)}
              className="w-auto"
              aria-label={hi ? "बैच चुनिए" : "Select batch"}
            >
              <option value="">{hi ? "सभी बैच" : "All batches"}</option>
              {batches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
            {isManager && defaulters.length > 0 && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={smsBusy}
                onClick={remindAllSms}
              >
                <MessageCircle size={13} />
                {smsBusy
                  ? hi
                    ? "भेजा जा रहा है…"
                    : "Sending…"
                  : hi
                    ? "सभी को SMS स्मरण भेजिए"
                    : "SMS reminder to all"}
              </Button>
            )}
          </div>
          {defaulters.length === 0 ? (
            <EmptyState
              icon={<CheckCircle2 size={20} />}
              title={hi ? "इस महीने सबकी फीस जमा है" : "All clear for this month"}
              description={
                hi
                  ? "कोई बकाया नहीं बचा है।"
                  : "No pending tuition balances remain."
              }
            />
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
              {defaulters.map((d) => (
                <div
                  key={d.student.id}
                  className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-slate-900 dark:text-white truncate">
                        {d.student.name}
                      </span>
                      <StatusText tone={d.paid > 0 ? "warning" : "danger"}>
                        {d.paid > 0
                          ? hi
                            ? "आंशिक जमा"
                            : "Partial"
                          : hi
                            ? "जमा नहीं"
                            : "Unpaid"}
                      </StatusText>
                    </div>
                    <div className="text-xs text-slate-500 tabular-nums">
                      {d.batchName} · {hi ? "अपेक्षित" : "Expected"}{" "}
                      {formatINR(d.expected)} · {hi ? "जमा" : "Paid"}{" "}
                      {formatINR(d.paid)}
                      {d.gap.gapDays > 0 &&
                        (hi
                          ? ` · अंतराल ${d.gap.gapDays} दिन, ${d.gap.activeDays} दिन की फीस`
                          : ` · Gap ${d.gap.gapDays} days, fee for ${d.gap.activeDays} days`)}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <span className="font-mono text-sm font-bold text-rose-700 dark:text-rose-400 tabular-nums mr-1">
                      {formatINR(d.due)}
                    </span>
                    <Button
                      size="sm"
                      onClick={() => {
                        setStudentId(d.student.id);
                        setTab("collect");
                      }}
                    >
                      {hi ? "जमा कीजिए" : "Collect"}
                    </Button>
                    {isManager && mobileOf(d.student) && (
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={smsBusy}
                        onClick={() => remindOneSms(d)}
                      >
                        SMS
                      </Button>
                    )}
                    {mobileOf(d.student) && (
                      <a
                        href={whatsappUrl(
                          mobileOf(d.student),
                          renderTemplate(
                            settings,
                            hi
                              ? "fees_reminder_whatsapp_hi"
                              : "fees_reminder_whatsapp_en",
                            {
                              name: d.student.name,
                              due: formatINR(d.due),
                              amount: formatINR(d.due),
                              month: formatMonthLabel(month, lang),
                              batch: d.batchName,
                            }
                          )
                        )}
                        target="_blank"
                        rel="noreferrer"
                        className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400"
                      >
                        <MessageCircle size={13} /> WhatsApp
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {tab === "history" && (
        <Card>
          <SectionHeader title={hi ? `रसीदें — ${formatMonthLabel(month, lang)}` : `Receipts — ${formatMonthLabel(month, lang)}`} />
          {monthReceipts.length === 0 ? (
            <EmptyState icon={<ReceiptIndianRupee size={20} />} title={hi ? "कोई रसीद दर्ज नहीं है" : "No receipts recorded"} />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-[#1F2F47] text-left text-xs font-medium text-slate-500">
                    <th className="py-2 pr-3">{hi ? "रसीद" : "Receipt"}</th>
                    <th className="py-2 px-3">{hi ? "विद्यार्थी" : "Student"}</th>
                    <th className="py-2 px-3">{hi ? "तिथि" : "Date"}</th>
                    <th className="py-2 px-3">{hi ? "तरीका" : "Method"}</th>
                    <th className="py-2 px-3 text-right">{hi ? "राशि" : "Amount"}</th>
                    <th className="py-2 pl-3 text-right">{hi ? "कार्रवाई" : "Action"}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#1A2940]">
                  {monthReceipts.map((p) => (
                    <tr key={p.id}>
                      <td className="py-2.5 pr-3 font-mono text-xs tabular-nums">
                        {p.receipt_no || "—"}
                      </td>
                      <td className="py-2.5 px-3 font-medium">
                        {studentMap.get(p.student_id)?.name || (hi ? "विद्यार्थी" : "Student")}
                      </td>
                      <td className="py-2.5 px-3 text-xs text-slate-500 tabular-nums">
                        {formatDate(p.paid_on, lang)}
                      </td>
                      <td className="py-2.5 px-3 text-xs text-slate-500">{methodLabel(p.method, hi)}</td>
                      <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums">
                        {formatINR(p.amount_paid)}
                      </td>
                      <td className="py-2.5 pl-3 text-right">
                        <Button size="sm" variant="secondary" onClick={() => setReceipt(p)}>
                          <Printer size={13} /> {hi ? "देखिए" : "View"}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {tab === "online" && (
        <div className="space-y-4">
          <Card>
            <SectionHeader
              title={hi ? "ऑनलाइन UPI अनुरोध" : "Online Payment Requests"}
              subtitle={
                hi
                  ? `पुष्टि बाकी अनुरोध${
                      // Kul rakam sirf Admin ko
                      canCollectTotal && onlineReqs.length > 0
                        ? ` · कुल ${formatINR(onlineReqs.reduce((s, r) => s + Number(r.amount || 0), 0))}`
                        : ""
                    } — बैंक/UPI में पैसा देखकर ही पुष्टि कीजिए। पुष्टि केवल Admin करेगा।`
                  : `Pending UPI submissions${
                      canCollectTotal && onlineReqs.length > 0
                        ? ` · Total ${formatINR(onlineReqs.reduce((s, r) => s + Number(r.amount || 0), 0))}`
                        : ""
                    } — confirm only after seeing the money. Only the Admin confirms.`
              }
            />
            {onlineReqs.length === 0 ? (
              <EmptyState
                icon={<CheckCircle2 size={20} />}
                title={hi ? "कोई अनुरोध बाकी नहीं है" : "No pending requests"}
              />
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
                {onlineReqs.map((req) => (
                  <div key={req.id} className="py-3 space-y-2">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-slate-900 dark:text-white">
                          {req.payer_name ||
                            (hi ? "अभिभावक का अनुरोध" : "Parent submission")}
                          {req.payer_mobile ? (
                            <span className="text-xs font-normal text-slate-500 font-mono tabular-nums">
                              {" · "}
                              {req.payer_mobile}
                            </span>
                          ) : null}
                        </div>
                        <div className="text-xs text-slate-500 font-mono tabular-nums">
                          UTR: {req.utr || "—"} ·{" "}
                          {req.month ? formatMonthLabel(req.month, lang) : ""}
                          {req.created_at
                            ? ` · ${formatDate(req.created_at.slice(0, 10), lang)}`
                            : ""}
                        </div>
                        {(req.allocations || []).length > 0 && (
                          <div className="text-xs text-slate-600 dark:text-slate-300 tabular-nums mt-1 space-y-0.5">
                            {(req.allocations || []).map((a, i) => (
                              <div key={i} className="flex justify-between gap-4 max-w-xs">
                                <span className="truncate">
                                  {a.student_name ||
                                    studentMap.get(a.student_id || "")?.name ||
                                    (hi ? "विद्यार्थी" : "Student")}
                                </span>
                                <span className="font-mono">
                                  {formatINR(a.amount_paid)}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                      <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                        {formatINR(req.amount)}
                      </span>
                    </div>
                    {isAdmin ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          size="sm"
                          disabled={onlineBusyId === req.id}
                          onClick={() => confirmOnlineRequest(req.id)}
                        >
                          <CheckCircle2 size={13} />
                          {hi ? "पुष्टि कीजिए" : "Confirm"}
                        </Button>
                        <Input
                          value={rejectReasons[req.id] || ""}
                          onChange={(e) =>
                            setRejectReasons((prev) => ({
                              ...prev,
                              [req.id]: e.target.value,
                            }))
                          }
                          placeholder={
                            hi ? "अस्वीकार का कारण (वैकल्पिक)" : "Reject reason (optional)"
                          }
                          className="w-56"
                        />
                        <Button
                          size="sm"
                          variant="danger"
                          disabled={onlineBusyId === req.id}
                          onClick={() => rejectOnlineRequest(req.id)}
                        >
                          <XCircle size={13} />
                          {hi ? "अस्वीकार कीजिए" : "Reject"}
                        </Button>
                      </div>
                    ) : (
                      <p className="text-[11px] text-slate-500">
                        {hi
                          ? "पुष्टि या अस्वीकार केवल Admin करेगा।"
                          : "Only the Admin can confirm or reject."}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>

          {onlineHistory.length > 0 && (
            <Card>
              <SectionHeader
                title={hi ? "हाल के ऑनलाइन अनुरोध" : "Recent online requests"}
              />
              <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
                {onlineHistory.map((req) => (
                  <div
                    key={req.id}
                    className="py-2.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-sm text-slate-900 dark:text-white truncate">
                        {(req.allocations || [])
                          .map(
                            (a) =>
                              a.student_name ||
                              studentMap.get(a.student_id || "")?.name ||
                              ""
                          )
                          .filter(Boolean)
                          .join(", ") ||
                          req.payer_name ||
                          (hi ? "अभिभावक का अनुरोध" : "Parent submission")}
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                        UTR {req.utr || "—"} ·{" "}
                        {req.month ? formatMonthLabel(req.month, lang) : ""} ·{" "}
                        {formatINR(req.amount)}
                      </div>
                    </div>
                    <StatusText tone={req.status === "confirmed" ? "success" : "danger"}>
                      {req.status === "confirmed"
                        ? hi
                          ? "पुष्टि हो गई"
                          : "Confirmed"
                        : hi
                          ? `अस्वीकार${req.reject_reason ? ` — ${req.reject_reason}` : ""}`
                          : `Rejected${req.reject_reason ? ` — ${req.reject_reason}` : ""}`}
                    </StatusText>
                  </div>
                ))}
              </div>
            </Card>
          )}
        </div>
      )}

      {/* Printable Receipt Modal */}
      <Sheet
        open={!!receipt}
        onClose={() => setReceipt(null)}
        title={hi ? "फीस रसीद" : "Fee Receipt"}
        subtitle={receipt?.receipt_no || undefined}
        size="sm"
        footer={
          <>
            {receipt &&
              studentMap.get(receipt.student_id) &&
              mobileOf(studentMap.get(receipt.student_id) as Student) && (
              <a
                href={whatsappUrl(
                  mobileOf(studentMap.get(receipt.student_id) as Student),
                  `फीस रसीद (${receipt.receipt_no}) — ${ACADEMY_INFO.nameHi}\nनाम: ${studentMap.get(receipt.student_id)?.name}\nमाह: ${formatMonthLabel(receipt.month, "hi")}\nजमा: ${formatINR(receipt.amount_paid)}\nबाकी: ${formatINR(receiptBalance)}\nतिथि: ${formatDate(receipt.paid_on, "hi")}\n${renderTemplate(settings, "fees_receipt_footer_hi", {
                    name: studentMap.get(receipt.student_id)?.name || "",
                    amount: formatINR(receipt.amount_paid),
                    balance: formatINR(receiptBalance),
                    month: formatMonthLabel(receipt.month, "hi"),
                    receipt_no: receipt.receipt_no || "",
                    date: formatDate(receipt.paid_on, "hi"),
                  })}`
                )}
                target="_blank"
                rel="noreferrer"
                className="min-h-[40px] px-4 rounded-lg bg-emerald-700 text-white text-xs font-medium inline-flex items-center gap-1.5"
              >
                <MessageCircle size={14} /> WhatsApp
              </a>
            )}
            <Button onClick={() => window.print()}>
              <Printer size={14} /> {t("print")}
            </Button>
          </>
        }
      >
        {receipt && (
          <div className="print-card border border-slate-300 rounded-xl p-5 bg-white text-slate-900 space-y-3">
            <div className="flex items-center gap-3 pb-3 border-b border-slate-200">
              <img src={logoSrc} alt={hi ? "अकादमी का चिह्न" : "Academy logo"} className="w-10 h-10 rounded-lg object-cover" />
              <div>
                <div className="font-display font-bold text-navy-900">{ACADEMY_INFO.nameHi}</div>
                <div className="text-[11px] text-slate-600 tabular-nums">
                  {ACADEMY_INFO.phone} · {ACADEMY_INFO.website}
                </div>
              </div>
            </div>
            <div className="space-y-1.5 text-xs tabular-nums">
              <div className="flex justify-between"><span className="text-slate-500">रसीद क्रमांक</span><span className="font-mono font-semibold">{receipt.receipt_no}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">नाम</span><span className="font-semibold">{studentMap.get(receipt.student_id)?.name}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">माह</span><span>{formatMonthLabel(receipt.month, "hi")}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">जमा तिथि</span><span>{formatDate(receipt.paid_on, "hi")}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">भुगतान का तरीका</span><span>{methodLabel(receipt.method, true)}</span></div>
              {Number(receipt.late_fee || 0) > 0 && (
                <div className="flex justify-between"><span className="text-slate-500">विलंब शुल्क</span><span className="font-mono">{formatINR(receipt.late_fee)}</span></div>
              )}
              {(Array.isArray(receipt.heads)
                ? (receipt.heads as unknown as Array<{ head?: string; amount?: number }>)
                : []
              ).map((h, i) => (
                <div key={i} className="flex justify-between">
                  <span className="text-slate-500">{h.head}</span>
                  <span className="font-mono">{formatINR(h.amount)}</span>
                </div>
              ))}
              {Number(receipt.advance_months || 0) > 1 && (
                <div className="flex justify-between">
                  <span className="text-slate-500">
                    अग्रिम फीस
                  </span>
                  <span>
                    {receipt.advance_months} महीने
                    {Number(receipt.advance_discount || 0) > 0
                      ? ` · छूट ${formatINR(receipt.advance_discount)}`
                      : ""}
                  </span>
                </div>
              )}
              {receipt.family_group && (
                <div className="flex justify-between">
                  <span className="text-slate-500">
                    परिवार की एक साथ फीस
                  </span>
                  <span>यह हिस्सा</span>
                </div>
              )}
              {Number(receipt.previous_balance || 0) > 0 && (
                <div className="flex justify-between">
                  <span className="text-slate-500">पुराना बकाया</span>
                  <span className="font-mono">{formatINR(receipt.previous_balance)}</span>
                </div>
              )}
              <div className="flex justify-between pt-2 border-t border-slate-200">
                <span className="text-slate-500">कुल देय</span>
                <span className="font-mono font-semibold">
                  {formatINR(receipt.amount_due ?? receipt.amount_paid)}
                </span>
              </div>
              <div className="flex justify-between text-sm font-bold text-navy-900">
                <span>जमा रकम</span>
                <span className="font-mono">{formatINR(receipt.amount_paid)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">बाकी</span>
                <span className="font-mono font-semibold text-rose-700">
                  {formatINR(receiptBalance)}
                </span>
              </div>
            </div>
            <div className="pt-2.5 border-t border-slate-200 text-[11px] text-slate-600 whitespace-pre-line">
              {renderTemplate(settings, "fees_receipt_footer_hi", {
                name: studentMap.get(receipt.student_id)?.name || "",
                amount: formatINR(receipt.amount_paid),
                balance: formatINR(receiptBalance),
                month: formatMonthLabel(receipt.month, "hi"),
                receipt_no: receipt.receipt_no || "",
                date: formatDate(receipt.paid_on, "hi"),
              })}
            </div>
          </div>
        )}
      </Sheet>
    </div>
  );
};
export default FeesView;
