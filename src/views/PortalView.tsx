import React, { useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";
import {
  ShieldCheck,
  Phone,
  AlertCircle,
  Printer,
  CalendarCheck,
  Wallet,
  Award,
  BookOpen,
  Megaphone,
  Clock,
  FileText,
  NotebookPen,
  Library,
  IndianRupee,
  CheckCircle2,
  XCircle,
  MinusCircle,
  Globe,
  Copy,
} from "lucide-react";
import { sb } from "../lib/supabase";
import { ACADEMY_INFO, formatDate, formatINR, formatMonthLabel, todayISO } from "../lib/utils";
import { Button, Card, EmptyState, Field, Input, SegmentedTabs, StatusText, TableSkeleton } from "../components/ui/Primitives";

/* ---------- Portal RPC Types ---------- */
interface PortalPayment {
  month: string;
  amount_due?: number;
  amount_paid?: number;
  amount?: number;
  late_fee?: number;
  paid_on: string;
  method?: string | null;
  receipt_no?: string | null;
}

interface PortalBook {
  title: string;
  author?: string | null;
  issue_date: string;
  due_date: string;
}

interface PortalNotice {
  title: string;
  body?: string | null;
  event_date?: string | null;
}

interface PortalTest {
  title: string;
  test_date: string;
  subjects?: Array<{ name: string; max: number }>;
  marks?: Record<string, number | string>;
  total?: number;
  percentage?: number;
  absent?: boolean;
  max?: number;
}

interface PortalMerit {
  title: string;
  test_date: string;
  batch?: string | null;
  max: number;
  rows: Array<{ rank: number; name: string; total: number; me: boolean }>;
  absent?: string[];
}

interface PortalExamSheet {
  title: string;
  rows?: Array<{ date?: string; subject?: string; time?: string; syllabus?: string }>;
  note?: string | null;
}

interface PortalTimetable {
  day_of_week: number;
  start_time: string;
  end_time?: string | null;
  subject: string;
  note?: string | null;
  teacher?: string | null;
}

interface PortalStudent {
  id: string;
  name: string;
  batch?: string | null;
  class_name?: string | null;
  admission_no?: string | null;
  admission_date?: string | null;
  active?: boolean;
  monthly_fee: number;
  total_balance?: number | null;
  upcoming_tests?: Array<{ title?: string; test_date?: string }>;
  month: string;
  month_due: number;
  month_paid: number;
  payments: PortalPayment[];
  exam_sheets: PortalExamSheet[];
  behaviour_notes: Array<{ note_date: string; kind: string; note: string }>;
  merit: PortalMerit | null;
  attendance_all: {
    present: number;
    absent: number;
    leave: number;
    today?: string | null;
    yesterday?: string | null;
  };
  attendance: { month: string; present: number; absent: number; leave: number };
  tests: PortalTest[];
  notices: PortalNotice[];
  timetable: PortalTimetable[];
  library: {
    name: string;
    seat_no?: number | null;
    fee_amount: number;
    month: string;
    month_paid: number;
    payments: PortalPayment[];
    books: PortalBook[];
  } | null;
}

interface PortalMember {
  id: string;
  name: string;
  seat_no?: number | null;
  fee_amount: number;
  start_date?: string | null;
  active?: boolean;
  month: string;
  month_paid: number;
  fine_due: number;
  payments: PortalPayment[];
  books: PortalBook[];
  attendance: {
    present: number;
    absent: number;
    leave: number;
    month_present: number;
    month_absent: number;
    today?: string | null;
    yesterday?: string | null;
  };
  fees_months: Array<{ month: string; expected: number; paid: number }>;
  notices: PortalNotice[];
}

interface ParentPortalResponse {
  ok: boolean;
  error?: string;
  month?: string;
  expires_at?: string;
  students?: PortalStudent[];
  library_member?: PortalMember | null;
}

interface EmployeePayment {
  month: string;
  type: string;
  amount: number;
  base_amount?: number;
  bonus?: number;
  deduction?: number;
  absent_deduction?: number;
  advance_recovery?: number;
  heads?: Array<{ head: string; amount: number; kind?: string }> | Record<string, number> | null;
  paid_on: string;
  method?: string | null;
  receipt_no?: string | null;
  note?: string | null;
}

interface EmployeePortalResponse {
  ok: boolean;
  error?: string;
  expires_at?: string;
  employee?: {
    kind: "teacher" | "staff";
    name: string;
    label: string;
    monthly_salary: number;
    month: string;
    month_paid: number;
    month_baki: number;
    advance_balance: number;
    payments: EmployeePayment[];
  };
}

const DAY_NAMES_EN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DAY_NAMES_HI = ["रवि", "सोम", "मंगल", "बुध", "गुरु", "शुक्र", "शनि"];

type Lang = "en" | "hi";

// Payment method: known values translated, anything else shown as stored.
const methodLabel = (method: string | null | undefined, lang: Lang): string => {
  if (!method) return "";
  const m = method.trim().toLowerCase();
  if (m === "upi") return "UPI";
  if (m === "cash") return lang === "hi" ? "नकद" : "Cash";
  if (m === "bank" || m === "bank transfer" || m === "neft" || m === "imps")
    return lang === "hi" ? "बैंक" : "Bank";
  if (m === "cheque" || m === "check") return lang === "hi" ? "चेक" : "Cheque";
  if (m === "online") return lang === "hi" ? "ऑनलाइन" : "Online";
  if (m === "other") return lang === "hi" ? "अन्य" : "Other";
  return method.toUpperCase();
};

// Exam date-sheet rows may hold an ISO date or free text.
const maybeDate = (v: string | undefined, lang: Lang): string =>
  v && /^\d{4}-\d{2}-\d{2}/.test(v) ? formatDate(v, lang) : v || "—";

// Behaviour kind values stored in English; display translated.
const kindLabel = (kind: string, lang: Lang): string => {
  const k = (kind || "").trim().toLowerCase();
  if (k === "good" || k === "positive" || k === "praise")
    return lang === "hi" ? "अच्छा" : "Good";
  if (k === "concern" || k === "warning" || k === "negative")
    return lang === "hi" ? "ध्यान दें" : "Concern";
  if (k === "info" || k === "note" || k === "general")
    return lang === "hi" ? "जानकारी" : "Note";
  return kind;
};

// Subject mark lookup; marks is normally a record keyed by subject name.
const subjectMark = (tst: PortalTest, name: string): string | number => {
  const marks = tst.marks as unknown;
  if (Array.isArray(marks)) {
    const row = marks.find(
      (r) => r && typeof r === "object" && (r as Record<string, unknown>).name === name
    ) as Record<string, unknown> | undefined;
    const v = row?.marks ?? row?.obtained ?? row?.score;
    return v == null ? "—" : (v as string | number);
  }
  return tst.marks?.[name] ?? "—";
};

const AttBadge: React.FC<{ status?: string | null; lang: "en" | "hi" }> = ({ status, lang }) => {
  if (!status) {
    return (
      <span className="text-slate-400 text-xs inline-flex items-center gap-1">
        <MinusCircle size={12} /> {lang === "hi" ? "दर्ज नहीं" : "Not marked"}
      </span>
    );
  }
  if (status === "present") {
    return (
      <span className="text-emerald-700 dark:text-emerald-400 font-semibold text-xs inline-flex items-center gap-1">
        <CheckCircle2 size={12} /> {lang === "hi" ? "उपस्थित" : "Present"}
      </span>
    );
  }
  if (status === "absent") {
    return (
      <span className="text-rose-700 dark:text-rose-400 font-semibold text-xs inline-flex items-center gap-1">
        <XCircle size={12} /> {lang === "hi" ? "अनुपस्थित" : "Absent"}
      </span>
    );
  }
  return (
    <span className="text-amber-700 dark:text-amber-400 font-semibold text-xs inline-flex items-center gap-1">
      <Clock size={12} /> {lang === "hi" ? "अवकाश" : "Leave"}
    </span>
  );
};

/* ---------- Online UPI fee payment (management portal) ---------- */
// portal_payment_info RPC ka aakaar (schema_family_upi_advance.sql)
interface PayStudent {
  id: string;
  name?: string;
  batch?: string | null;
  monthly_fee?: number;
  month_due?: number;
  month_paid?: number;
}
interface PayRequest {
  id: string;
  month?: string;
  amount?: number;
  utr?: string | null;
  status?: string;
  reject_reason?: string | null;
  created_at?: string;
  allocations?: Array<{ student_name?: string; amount_paid?: number }>;
}
interface PayInfo {
  ok: boolean;
  month?: string;
  family_id?: string | null;
  students?: PayStudent[];
  total_due?: number;
  upi?: { upi_id?: string | null; upi_name?: string | null; upi_mobile?: string | null };
  requests?: PayRequest[];
}

// Online UPI fees: family ke sab bachcho ka ek saath ya alag-alag
// hissa chun kar QR/UPI se bhugtan, phir UTR bharna. Paisa Admin
// ki pushti ke baad hi fees me judta hai — auto-confirm nahi hai.
const UpiPaymentSection: React.FC<{
  token: string;
  info: PayInfo;
  lang: Lang;
  onSubmitted: () => void;
}> = ({ token, info, lang, onSubmitted }) => {
  const hi = lang === "hi";
  const students = useMemo(() => info.students || [], [info.students]);
  const upiId = (info.upi?.upi_id || "").trim();
  const upiName = (info.upi?.upi_name || "").trim() || ACADEMY_INFO.nameEn;
  const upiMobile = (info.upi?.upi_mobile || "").trim();
  const month = info.month || todayISO().slice(0, 7);
  const monthLabel = formatMonthLabel(month, lang);

  const balanceOf = (s: PayStudent) =>
    Math.max(0, Number(s.month_due || 0) - Number(s.month_paid || 0));

  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [shares, setShares] = useState<Record<string, string>>({});
  const [utr, setUtr] = useState("");
  const [payerName, setPayerName] = useState("");
  const [payerMobile, setPayerMobile] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [qrSrc, setQrSrc] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Pehli baar baki wale sab student chune hue, hissa = poora baki.
  useEffect(() => {
    setSelected((prev) => {
      const next = { ...prev };
      students.forEach((s) => {
        if (next[s.id] === undefined) next[s.id] = balanceOf(s) > 0;
      });
      return next;
    });
    setShares((prev) => {
      const next = { ...prev };
      students.forEach((s) => {
        if (next[s.id] === undefined) next[s.id] = String(balanceOf(s));
      });
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [students]);

  const total = students
    .filter((s) => selected[s.id])
    .reduce((sum, s) => sum + Math.max(0, Number(shares[s.id] || 0)), 0);

  const upiUrl = upiId
    ? `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(upiName)}${
        total > 0 ? `&am=${total.toFixed(2)}` : ""
      }&cu=INR&tn=${encodeURIComponent(hi ? `फीस ${month}` : `Fees ${month}`)}`
    : "";

  useEffect(() => {
    let alive = true;
    if (!upiUrl) {
      setQrSrc(null);
      return;
    }
    QRCode.toDataURL(upiUrl, { width: 240, margin: 1 })
      .then((src) => {
        if (alive) setQrSrc(src);
      })
      .catch(() => {
        if (alive) setQrSrc(null);
      });
    return () => {
      alive = false;
    };
  }, [upiUrl]);

  const submit = async () => {
    const cleanUtr = utr.trim();
    if (total <= 0) {
      return setMessage({
        ok: false,
        text: hi
          ? "कृपया कम से कम एक विद्यार्थी का हिस्सा चुनिए।"
          : "Please select a share for at least one student.",
      });
    }
    if (!/^[A-Za-z0-9]{6,30}$/.test(cleanUtr)) {
      return setMessage({
        ok: false,
        text: hi
          ? "कृपया UPI ऐप में दिखा सही UTR नंबर भरिए।"
          : "Please enter the correct UTR number shown in the UPI app.",
      });
    }
    const mobile = payerMobile.replace(/\D/g, "").slice(-10);
    if (payerMobile.trim() && mobile.length !== 10) {
      return setMessage({
        ok: false,
        text: hi ? "कृपया 10 अंकों का मोबाइल नंबर भरिए।" : "Please enter a 10-digit mobile number.",
      });
    }
    setBusy(true);
    setMessage(null);
    try {
      const allocations = students
        .filter((s) => selected[s.id] && Number(shares[s.id] || 0) > 0)
        .map((s) => ({
          student_id: s.id,
          student_name: s.name || "",
          month,
          amount_due: Number(s.month_due || 0),
          amount_paid: Number(shares[s.id] || 0),
          late_fee: 0,
          previous_balance: 0,
        }));
      const { data, error } = await sb.rpc("submit_online_payment", {
        p_token: token,
        p_month: month,
        p_allocations: allocations,
        p_utr: cleanUtr,
        p_payer_name: payerName.trim() || null,
        p_payer_mobile: mobile || null,
        p_note: null,
      });
      if (error) throw error;
      if (!(data as { ok?: boolean })?.ok)
        throw new Error(
          hi ? "अनुरोध नहीं भेजा जा सका।" : "The request could not be sent."
        );
      setUtr("");
      setMessage({
        ok: true,
        text: hi
          ? "आपका भुगतान अनुरोध मिल गया है। अकादमी की पुष्टि के बाद फीस जमा मानी जाएगी और रसीद बनेगी।"
          : "Your payment request has been received. The fee will be counted and a receipt issued after the academy confirms it.",
      });
      onSubmitted();
    } catch (err) {
      setMessage({
        ok: false,
        text:
          err instanceof Error && /[\u0900-\u097F]/.test(err.message) === hi
            ? err.message
            : hi
              ? "अनुरोध नहीं भेजा जा सका। कृपया अकादमी से संपर्क कीजिए।"
              : "The request could not be sent. Please contact the academy.",
      });
    } finally {
      setBusy(false);
    }
  };

  const statusLabel = (r: PayRequest) =>
    r.status === "confirmed"
      ? hi
        ? "पुष्टि हो गई"
        : "Confirmed"
      : r.status === "rejected"
        ? `${hi ? "स्वीकार नहीं हुआ" : "Not accepted"}${r.reject_reason ? ` — ${r.reject_reason}` : ""}`
        : hi
          ? "पुष्टि बाकी है"
          : "Confirmation pending";

  return (
    <div className="space-y-3">
      <div className="text-sm font-semibold text-slate-900 dark:text-white">
        {hi ? "ऑनलाइन UPI से फीस जमा कीजिए" : "Pay Fees Online via UPI"}
      </div>
      <p className="text-xs text-slate-500 leading-relaxed tabular-nums">
        {students.length > 1
          ? hi
            ? `परिवार का ${monthLabel} का कुल बाकी ${formatINR(info.total_due)} है। सब बच्चों की फीस एक साथ या अलग-अलग जमा कर सकते हैं — हर बच्चे का हिस्सा अलग दर्ज होगा।`
            : `The family's total balance for ${monthLabel} is ${formatINR(info.total_due)}. You can pay for all children together or separately — each child's share will be recorded separately.`
          : hi
            ? `${monthLabel} का कुल बाकी ${formatINR(info.total_due)} है।`
            : `The total balance for ${monthLabel} is ${formatINR(info.total_due)}.`}
      </p>

      {!upiId ? (
        <p className="text-xs text-slate-500">
          {hi
            ? `ऑनलाइन भुगतान अभी चालू नहीं है। कृपया अकादमी से संपर्क कीजिए: ${ACADEMY_INFO.phone}`
            : `Online payment is not active yet. Please contact the academy: ${ACADEMY_INFO.phone}`}
        </p>
      ) : (
        <>
          <div className="space-y-2">
            {students.map((s) => {
              const balance = balanceOf(s);
              return (
                <div
                  key={s.id}
                  className="flex items-center gap-2.5 rounded-xl border border-slate-200 dark:border-[#1F2F47] px-3 py-2.5"
                >
                  <input
                    type="checkbox"
                    checked={!!selected[s.id]}
                    disabled={balance <= 0}
                    onChange={(e) =>
                      setSelected((prev) => ({ ...prev, [s.id]: e.target.checked }))
                    }
                    className="shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-slate-900 dark:text-white truncate">
                      {s.name}
                    </div>
                    <div className="text-[11px] text-slate-500 tabular-nums">
                      {s.batch ? `${s.batch} · ` : ""}
                      {balance > 0
                        ? `${hi ? "बाकी" : "Balance"} ${formatINR(balance)}`
                        : hi
                          ? "पूरी जमा"
                          : "Fully paid"}
                    </div>
                  </div>
                  <Input
                    type="number"
                    min="0"
                    disabled={!selected[s.id] || balance <= 0}
                    value={shares[s.id] ?? ""}
                    onChange={(e) =>
                      setShares((prev) => ({ ...prev, [s.id]: e.target.value }))
                    }
                    className="w-24 font-mono tabular-nums text-right"
                    aria-label={hi ? `${s.name} का हिस्सा` : `${s.name}'s share`}
                  />
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-between text-sm">
            <span className="text-slate-500">{hi ? "कुल जमा रकम" : "Total Amount"}</span>
            <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-white">
              {formatINR(total)}
            </span>
          </div>

          <div className="flex flex-col items-center gap-2 py-1">
            {qrSrc && (
              <img
                src={qrSrc}
                alt={hi ? "UPI QR कोड" : "UPI QR code"}
                className="w-44 h-44 rounded-xl border border-slate-200 bg-white p-1.5"
              />
            )}
            <div className="text-xs text-slate-500 text-center leading-relaxed">
              {hi
                ? "QR स्कैन कीजिए या UPI ID पर भुगतान कीजिए"
                : "Scan the QR code or pay to the UPI ID"}
              <br />
              <span className="font-mono font-semibold text-slate-900 dark:text-white">
                {upiId}
              </span>{" "}
              · {upiName}
              {upiMobile ? (
                <>
                  <br />
                  {hi ? "मोबाइल" : "Mobile"}:{" "}
                  <span className="font-mono tabular-nums">{upiMobile}</span>
                </>
              ) : null}
            </div>
            <div className="flex gap-2 flex-wrap justify-center">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(upiId);
                    setCopied(true);
                  } catch {
                    setCopied(false);
                  }
                }}
              >
                <Copy size={13} />{" "}
                {copied
                  ? hi
                    ? "UPI ID कॉपी हो गई"
                    : "UPI ID copied"
                  : hi
                    ? "UPI ID कॉपी कीजिए"
                    : "Copy UPI ID"}
              </Button>
              {total > 0 && (
                <a
                  href={upiUrl}
                  className="min-h-[36px] px-3 rounded-lg bg-navy-900 text-white text-xs font-medium inline-flex items-center"
                >
                  {hi ? "UPI ऐप से भुगतान कीजिए" : "Pay with UPI App"}
                </a>
              )}
            </div>
          </div>

          <div className="space-y-3">
            <Field
              label={hi ? "भुगतान के बाद UTR नंबर भरिए" : "Enter the UTR number after payment"}
              required
            >
              <Input
                value={utr}
                onChange={(e) => setUtr(e.target.value)}
                placeholder={hi ? "जैसे 412345678901" : "e.g. 412345678901"}
                autoCapitalize="none"
                autoCorrect="off"
                className="font-mono tabular-nums"
              />
            </Field>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label={hi ? "भुगतान करने वाले का नाम" : "Payer's Name"}>
                <Input value={payerName} onChange={(e) => setPayerName(e.target.value)} />
              </Field>
              <Field label={hi ? "मोबाइल नंबर" : "Mobile Number"}>
                <Input
                  value={payerMobile}
                  onChange={(e) => setPayerMobile(e.target.value)}
                  inputMode="numeric"
                  className="font-mono tabular-nums"
                />
              </Field>
            </div>
            {message && (
              <p
                className={`text-xs leading-relaxed flex items-start gap-1.5 ${
                  message.ok
                    ? "text-emerald-700 dark:text-emerald-400"
                    : "text-rose-700 dark:text-rose-400"
                }`}
              >
                {message.ok && <CheckCircle2 size={14} className="shrink-0 mt-0.5" />}
                {message.text}
              </p>
            )}
            <Button
              type="button"
              size="lg"
              disabled={busy || total <= 0}
              onClick={submit}
              className="w-full sm:w-auto"
            >
              {busy
                ? hi
                  ? "भेजा जा रहा है…"
                  : "Sending…"
                : hi
                  ? "UTR भेजिए"
                  : "Submit UTR"}
            </Button>
            <p className="text-[11px] text-slate-500 leading-relaxed">
              {hi
                ? "UTR भेजने से फीस तुरंत जमा नहीं मानी जाएगी। अकादमी भुगतान देखकर पुष्टि करेगी, तभी रसीद बनेगी।"
                : "Submitting the UTR does not count the fee immediately. The academy will verify the payment and confirm it; only then will a receipt be issued."}
            </p>
          </div>
        </>
      )}

      {(info.requests || []).length > 0 && (
        <div>
          <div className="text-sm font-semibold text-slate-900 dark:text-white mb-1">
            {hi ? "भेजे गए भुगतान अनुरोध" : "Submitted Payment Requests"}
          </div>
          <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
            {(info.requests || []).map((r) => (
              <div key={r.id} className="py-2 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm text-slate-900 dark:text-white tabular-nums">
                    {r.month ? formatMonthLabel(r.month, lang) : ""} · {formatINR(r.amount)}
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono tabular-nums truncate">
                    UTR {r.utr || "—"}
                    {(r.allocations || []).length > 1
                      ? ` · ${(r.allocations || [])
                          .map((a) => `${a.student_name || ""} ${formatINR(a.amount_paid)}`)
                          .join(", ")}`
                      : ""}
                  </div>
                </div>
                <span
                  className={`text-xs font-medium shrink-0 ${
                    r.status === "confirmed"
                      ? "text-emerald-700 dark:text-emerald-400"
                      : r.status === "rejected"
                        ? "text-rose-700 dark:text-rose-400"
                        : "text-amber-700 dark:text-amber-400"
                  }`}
                >
                  {statusLabel(r)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export const PortalView: React.FC<{ token: string }> = ({ token }) => {
  const [lang, setLang] = useState<"en" | "hi">("hi");
  const [parentData, setParentData] = useState<ParentPortalResponse | null>(null);
  const [employeeData, setEmployeeData] = useState<EmployeePortalResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [studentIdx, setStudentIdx] = useState(0);
  const [tab, setTab] = useState("overview");
  const [libTab, setLibTab] = useState("overview");
  // Online UPI hisaab (portal_payment_info). Migration na chala ho
  // to ye khali rahega aur portal pehle jaisa chalega.
  const [payInfo, setPayInfo] = useState<PayInfo | null>(null);

  const loadPayInfo = async () => {
    try {
      const res = await sb.rpc("portal_payment_info", { p_token: token });
      const info = res.data as PayInfo | null;
      if (!res.error && info?.ok) setPayInfo(info);
    } catch {
      // UPI hissa na mile to bhi statement dikhta rahe
    }
  };

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const pRes = await sb.rpc("parent_view", { p_token: token });
        const pPayload = pRes.data as ParentPortalResponse | null;
        if (pPayload && !pRes.error) {
          if (pPayload.ok) {
            const hasStudents = Array.isArray(pPayload.students) && pPayload.students.length > 0;
            const hasMember = !!pPayload.library_member;
            if (hasStudents || hasMember) {
              if (alive) setParentData(pPayload);
              loadPayInfo();
              return;
            }
          } else {
            // Try employee_view in case this is a salary link
            const eTry = await sb.rpc("employee_view", { p_token: token });
            const eTryPayload = eTry.data as EmployeePortalResponse | null;
            if (eTryPayload && !eTry.error && eTryPayload.ok && eTryPayload.employee) {
              if (alive) setEmployeeData(eTryPayload);
              return;
            }
            throw new Error("invalid-link");
          }
        }

        const eRes = await sb.rpc("employee_view", { p_token: token });
        const ePayload = eRes.data as EmployeePortalResponse | null;
        if (ePayload && !eRes.error) {
          if (ePayload.ok && ePayload.employee) {
            if (alive) setEmployeeData(ePayload);
            return;
          }
          throw new Error("invalid-link");
        }

        throw new Error("invalid-link");
      } catch (err) {
        if (alive) setError(err instanceof Error && err.message === "invalid-link" ? "invalid-link" : "load-failed");
      } finally {
        if (alive) setLoading(false);
      }
    };
    load();
    return () => {
      alive = false;
    };
  }, [token]);

  const students = parentData?.students || [];
  const student = students[studentIdx] || null;
  const member = parentData?.library_member || null;
  const employee = employeeData?.employee || null;

  const groupedTimetable = useMemo(() => {
    if (!student?.timetable?.length) return [];
    const map = new Map<number, PortalTimetable[]>();
    student.timetable.forEach((row) => {
      const list = map.get(row.day_of_week) || [];
      list.push(row);
      map.set(row.day_of_week, list);
    });
    return Array.from(map.entries()).sort((a, b) => a[0] - b[0]);
  }, [student]);

  const portalSubtitle = employee
    ? lang === "hi"
      ? "कर्मचारी वेतन पोर्टल"
      : "Employee Salary Portal"
    : member && !student
      ? lang === "hi"
        ? "लाइब्रेरी सदस्य पोर्टल"
        : "Library Member Portal"
      : lang === "hi"
        ? "अभिभावक एवं विद्यार्थी पोर्टल"
        : "Parent & Student Portal";

  const expiresAt = parentData?.expires_at || employeeData?.expires_at;
  const todayStr = todayISO();

  return (
    <div className="min-h-dvh bg-[#F4F6FA] dark:bg-[#09111E] py-6 px-3 sm:px-5">
      <div className="max-w-3xl mx-auto space-y-4">
        {/* Header Brand Bar */}
        <div className="bg-navy-900 text-white rounded-2xl p-4 sm:p-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src={ACADEMY_INFO.defaultLogo}
              alt="Logo"
              referrerPolicy="no-referrer"
              className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl object-cover ring-2 ring-gold-500/50 bg-white shrink-0"
            />
            <div className="min-w-0">
              <div className="font-display text-base sm:text-lg font-bold truncate">
                {lang === "hi" ? ACADEMY_INFO.nameHi : ACADEMY_INFO.nameEn}
              </div>
              <div className="text-xs text-gold-300 truncate">{portalSubtitle}</div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0 print:hidden">
            <button
              type="button"
              onClick={() => setLang((l) => (l === "en" ? "hi" : "en"))}
              className="min-h-[40px] sm:min-h-[36px] px-2.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Globe size={13} /> {lang === "en" ? "हिंदी" : "EN"}
            </button>
            {!loading && !error && (
              <button
                type="button"
                onClick={() => window.print()}
                aria-label={lang === "hi" ? "प्रिंट" : "Print"}
                className="min-h-[40px] min-w-[40px] sm:min-h-[36px] sm:min-w-[36px] px-2.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Printer size={13} />
              </button>
            )}
          </div>
        </div>

        {/* Loading / Error */}
        {loading && (
          <Card>
            <TableSkeleton rows={6} />
          </Card>
        )}

        {!loading && error && (
          <Card>
            <div className="flex items-start gap-3 text-sm text-rose-700 dark:text-rose-400 py-6">
              <AlertCircle size={20} className="shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold">
                  {error === "invalid-link"
                    ? lang === "hi"
                      ? "यह लिंक सही नहीं है या इसका समय पूरा हो गया है। कृपया अकादमी से नया लिंक माँग लीजिए।"
                      : "This link is invalid or has expired. Please ask the academy for a new link."
                    : lang === "hi"
                      ? "जानकारी नहीं खुल सकी। कृपया कुछ देर बाद फिर प्रयास कीजिए।"
                      : "Could not load the details. Please try again after some time."}
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  {lang === "hi" ? "अकादमी से संपर्क करें:" : "Please contact the academy:"}{" "}
                  <a href={`tel:${ACADEMY_INFO.phone.replace(/\s+/g, "")}`} className="underline font-medium">
                    {ACADEMY_INFO.phone}
                  </a>
                </p>
              </div>
            </div>
          </Card>
        )}

        {/* ==================== 1. PARENT / STUDENT / FAMILY MODE ==================== */}
        {!loading && !error && student && (
          <div className="space-y-4">
            {/* Sibling Switcher */}
            {students.length > 1 && (
              <div className="flex items-center gap-2 overflow-x-auto pb-1 print:hidden">
                {students.map((st, idx) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => {
                      setStudentIdx(idx);
                      setTab("overview");
                    }}
                    className={`min-h-[38px] px-4 rounded-xl text-xs font-semibold whitespace-nowrap border cursor-pointer transition-colors ${
                      idx === studentIdx
                        ? "bg-navy-900 text-white border-navy-900 dark:bg-gold-500 dark:text-navy-950 dark:border-gold-500"
                        : "bg-white dark:bg-[#101B2E] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-[#1F2F47]"
                    }`}
                  >
                    {st.name}
                    {st.batch ? ` · ${st.batch}` : ""}
                  </button>
                ))}
              </div>
            )}

            {/* Student Hero */}
            <Card>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h1 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                      {student.name}
                    </h1>
                    <StatusText tone={student.active === false ? "danger" : "success"}>
                      {student.active === false
                        ? lang === "hi"
                          ? "निष्क्रिय"
                          : "Inactive"
                        : lang === "hi"
                          ? "सक्रिय"
                          : "Active"}
                    </StatusText>
                  </div>
                  <div className="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
                    {[
                      student.batch,
                      student.class_name,
                      student.admission_no
                        ? `${lang === "hi" ? "प्रवेश संख्या" : "Admission No."} ${student.admission_no}`
                        : null,
                      student.admission_date
                        ? `${lang === "hi" ? "प्रवेश तिथि" : "Joined"} ${formatDate(student.admission_date, lang)}`
                        : null,
                      student.monthly_fee
                        ? `${lang === "hi" ? "मासिक शुल्क" : "Monthly fee"} ${formatINR(student.monthly_fee)}`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 text-[11px] text-emerald-700 dark:text-emerald-400 font-medium shrink-0">
                  <ShieldCheck size={14} />
                  {lang === "hi" ? "सत्यापित पोर्टल" : "Verified read-only"}
                </div>
              </div>
            </Card>

            {/* KPI Strip */}
            {(() => {
              const allTotal =
                Number(student.attendance_all?.present || 0) +
                Number(student.attendance_all?.absent || 0) +
                Number(student.attendance_all?.leave || 0);
              const attPct =
                allTotal > 0 ? Math.round((Number(student.attendance_all?.present || 0) / allTotal) * 100) : 0;
              const feeDue = Math.max(0, Number(student.month_due || 0) - Number(student.month_paid || 0));
              const validTests = (student.tests || []).filter((t) => !t.absent && t.percentage != null);
              const avgPct =
                validTests.length > 0
                  ? Math.round(
                      validTests.reduce((sum, t) => sum + Number(t.percentage || 0), 0) / validTests.length
                    )
                  : null;
              return (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <Card className="!p-3.5">
                    <div className="text-[11px] text-slate-500 flex items-center gap-1">
                      <CalendarCheck size={12} /> {lang === "hi" ? "उपस्थिति" : "Attendance"}
                    </div>
                    <div className="font-mono text-2xl font-bold text-navy-900 dark:text-white mt-1 tabular-nums">
                      {allTotal > 0 ? `${attPct}%` : "—"}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                      {student.attendance?.present || 0}P · {student.attendance?.absent || 0}A (
                      {formatMonthLabel(student.month, lang)})
                    </div>
                  </Card>
                  <Card className="!p-3.5">
                    <div className="text-[11px] text-slate-500 flex items-center gap-1">
                      <Wallet size={12} /> {formatMonthLabel(student.month, lang)}
                    </div>
                    <div
                      className={`font-mono text-2xl font-bold mt-1 tabular-nums ${
                        feeDue > 0 ? "text-rose-700 dark:text-rose-400" : "text-emerald-700 dark:text-emerald-400"
                      }`}
                    >
                      {feeDue > 0 ? formatINR(feeDue) : lang === "hi" ? "चुकता" : "Paid"}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                      {lang === "hi" ? "जमा" : "Paid"}: {formatINR(student.month_paid)}
                    </div>
                  </Card>
                  <Card className="!p-3.5">
                    <div className="text-[11px] text-slate-500 flex items-center gap-1">
                      <Award size={12} /> {lang === "hi" ? "टेस्ट औसत" : "Test Avg"}
                    </div>
                    <div className="font-mono text-2xl font-bold text-navy-900 dark:text-white mt-1 tabular-nums">
                      {avgPct != null ? `${avgPct}%` : "—"}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                      {student.tests?.length || 0} {lang === "hi" ? "टेस्ट" : "tests"}
                    </div>
                  </Card>
                  <Card className="!p-3.5">
                    <div className="text-[11px] text-slate-500 flex items-center gap-1">
                      <BookOpen size={12} /> {lang === "hi" ? "लाइब्रेरी" : "Library"}
                    </div>
                    <div className="font-mono text-2xl font-bold text-navy-900 dark:text-white mt-1 tabular-nums">
                      {student.library?.books?.length || 0}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                      {student.library?.seat_no
                        ? `${lang === "hi" ? "सीट" : "Seat"} ${student.library.seat_no}`
                        : lang === "hi"
                          ? "जारी किताबें"
                          : "Issued books"}
                    </div>
                  </Card>
                </div>
              );
            })()}

            {/* Total balance + upcoming tests (management portal extras) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Card className="!p-3.5">
                <div className="text-[11px] text-slate-500">
                  {lang === "hi" ? "कुल बकाया फीस" : "Total Fee Balance"}
                </div>
                {(() => {
                  const monthBaki = Math.max(
                    0,
                    Number(student.month_due || 0) - Number(student.month_paid || 0)
                  );
                  const totalBaki =
                    student.total_balance != null
                      ? Math.max(0, Number(student.total_balance))
                      : monthBaki;
                  return (
                    <>
                      <div
                        className={`font-mono text-2xl font-bold mt-1 tabular-nums ${
                          totalBaki > 0
                            ? "text-rose-700 dark:text-rose-400"
                            : "text-emerald-700 dark:text-emerald-400"
                        }`}
                      >
                        {totalBaki > 0
                          ? formatINR(totalBaki)
                          : lang === "hi"
                            ? "कोई बकाया नहीं"
                            : "No balance due"}
                      </div>
                      {totalBaki > 0 && (
                        <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                          {lang === "hi"
                            ? `${formatMonthLabel(student.month, lang)} का बाकी ${formatINR(monthBaki)} समेत`
                            : `Including ${formatMonthLabel(student.month, lang)} balance of ${formatINR(monthBaki)}`}
                        </div>
                      )}
                    </>
                  );
                })()}
              </Card>
              <Card className="!p-3.5">
                <div className="text-[11px] text-slate-500">
                  {lang === "hi" ? "आने वाला टेस्ट" : "Upcoming Tests"}
                </div>
                {(student.upcoming_tests || []).length > 0 ? (
                  <div className="mt-1 space-y-1">
                    {(student.upcoming_tests || []).map((t, i) => (
                      <div key={i} className="text-sm font-medium text-slate-900 dark:text-white">
                        {t.title}
                        <span className="block text-[11px] font-normal text-slate-500 tabular-nums">
                          {formatDate(t.test_date, lang)}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-sm text-slate-700 dark:text-slate-200 mt-1">
                    {lang === "hi" ? "कोई आने वाला टेस्ट नहीं है" : "No upcoming tests"}
                  </div>
                )}
              </Card>
            </div>

            {/* Section Tabs */}
            <div className="print:hidden">
            <SegmentedTabs
              active={tab}
              onChange={setTab}
              tabs={[
                { id: "overview", label: lang === "hi" ? "सारांश" : "Overview" },
                { id: "fees", label: lang === "hi" ? "फीस" : "Fees", count: student.payments?.length || 0 },
                { id: "academics", label: lang === "hi" ? "पढ़ाई" : "Academics", count: student.tests?.length || 0 },
                ...(student.library
                  ? [{ id: "library", label: lang === "hi" ? "लाइब्रेरी" : "Library", count: student.library.books?.length || 0 }]
                  : []),
              ]}
            />
            </div>

            {/* Overview Tab */}
            {tab === "overview" && (
              <div className="space-y-4">
                <Card>
                  <div className="text-sm font-semibold text-slate-900 dark:text-white mb-3 flex items-center gap-1.5">
                    <CalendarCheck size={15} className="text-gold-600" />{" "}
                    {lang === "hi" ? "आज एवं कुल उपस्थिति" : "Today & Overall Attendance"}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs tabular-nums">
                    <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#0D1626]">
                      <div className="text-slate-500 mb-1">{lang === "hi" ? "आज" : "Today"}</div>
                      <AttBadge status={student.attendance_all?.today} lang={lang} />
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#0D1626]">
                      <div className="text-slate-500 mb-1">{lang === "hi" ? "कल" : "Yesterday"}</div>
                      <AttBadge status={student.attendance_all?.yesterday} lang={lang} />
                    </div>
                    <div className="p-2.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30">
                      <div className="text-emerald-700/80 dark:text-emerald-400">{lang === "hi" ? "कुल उपस्थित" : "Total Present"}</div>
                      <div className="font-mono text-lg font-bold text-emerald-800 dark:text-emerald-300 mt-0.5">
                        {student.attendance_all?.present || 0}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-rose-50/70 dark:bg-rose-950/30">
                      <div className="text-rose-700/80 dark:text-rose-400">{lang === "hi" ? "कुल अनुपस्थित" : "Total Absent"}</div>
                      <div className="font-mono text-lg font-bold text-rose-800 dark:text-rose-300 mt-0.5">
                        {student.attendance_all?.absent || 0}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/30">
                      <div className="text-amber-700/80 dark:text-amber-400">{lang === "hi" ? "कुल अवकाश" : "Total Leave"}</div>
                      <div className="font-mono text-lg font-bold text-amber-800 dark:text-amber-300 mt-0.5">
                        {student.attendance_all?.leave || 0}
                      </div>
                    </div>
                  </div>
                </Card>

                {/* Latest Merit List */}
                {student.merit && (
                  <Card>
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 mb-3">
                      <div className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                        <Award size={15} className="text-gold-600" />{" "}
                        {lang === "hi" ? "ताज़ा मेरिट सूची" : "Latest Merit List"}: {student.merit.title}
                      </div>
                      <div className="text-xs text-slate-500 tabular-nums">
                        {formatDate(student.merit.test_date, lang)} · {lang === "hi" ? "पूर्णांक" : "Max"} {student.merit.max}
                      </div>
                    </div>
                    <div className="divide-y divide-slate-100 dark:divide-[#1A2940] text-xs tabular-nums">
                      {student.merit.rows.map((r) => (
                        <div
                          key={`${r.rank}-${r.name}`}
                          className={`py-2 px-2 rounded-lg flex items-center justify-between ${
                            r.me
                              ? "bg-gold-50 dark:bg-gold-950/30 font-bold text-navy-900 dark:text-gold-300"
                              : ""
                          }`}
                        >
                          <div className="flex items-center gap-3">
                            <span className="font-mono w-7">#{r.rank}</span>
                            <span>
                              {r.name}
                              {r.me ? (lang === "hi" ? " (आप)" : " (You)") : ""}
                            </span>
                          </div>
                          <span className="font-mono">
                            {r.total} / {student.merit!.max}
                          </span>
                        </div>
                      ))}
                    </div>
                    {!!student.merit.absent?.length && (
                      <div className="text-[11px] text-slate-500 mt-2">
                        {lang === "hi" ? "अनुपस्थित:" : "Absent:"} {student.merit.absent.join(", ")}
                      </div>
                    )}
                  </Card>
                )}

                {/* Behaviour Notes */}
                {!!student.behaviour_notes?.length && (
                  <Card>
                    <div className="text-sm font-semibold text-slate-900 dark:text-white mb-3 flex items-center gap-1.5">
                      <NotebookPen size={15} className="text-gold-600" />{" "}
                      {lang === "hi" ? "शिक्षक की टिप्पणी" : "Teacher Notes"}
                    </div>
                    <div className="divide-y divide-slate-100 dark:divide-[#1A2940] text-xs">
                      {student.behaviour_notes.map((n, i) => (
                        <div key={i} className="py-2.5 first:pt-0 last:pb-0">
                          <div className="flex items-center gap-2 mb-0.5">
                            <StatusText tone={n.kind === "good" ? "success" : n.kind === "concern" ? "danger" : "neutral"}>
                              {kindLabel(n.kind, lang)}
                            </StatusText>
                            <span className="text-slate-500 tabular-nums">{formatDate(n.note_date, lang)}</span>
                          </div>
                          <p className="text-slate-700 dark:text-slate-200">{n.note}</p>
                        </div>
                      ))}
                    </div>
                  </Card>
                )}

                {/* Notices */}
                <Card>
                  <div className="text-sm font-semibold text-slate-900 dark:text-white mb-3 flex items-center gap-1.5">
                    <Megaphone size={15} className="text-gold-600" />{" "}
                    {lang === "hi" ? "सूचनाएँ" : "Academy Notices"}
                  </div>
                  {!student.notices?.length ? (
                    <EmptyState icon={<Megaphone size={18} />} title={lang === "hi" ? "कोई नई सूचना नहीं" : "No active notices"} />
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-[#1A2940] text-xs">
                      {student.notices.map((n, i) => (
                        <div key={i} className="py-2.5 first:pt-0 last:pb-0">
                          <div className="font-semibold text-slate-900 dark:text-white">{n.title}</div>
                          {n.event_date && (
                            <div className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                              {formatDate(n.event_date, lang)}
                            </div>
                          )}
                          {n.body && <p className="text-slate-600 dark:text-slate-300 mt-1 whitespace-pre-wrap">{n.body}</p>}
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              </div>
            )}

            {/* Fees Tab */}
            {tab === "fees" && (
              <Card>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 mb-3 border-b border-slate-100 dark:border-[#1A2940]">
                  <div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">
                      {lang === "hi" ? "फीस रसीद इतिहास" : "Fee Payment History"}
                    </div>
                    <div className="text-xs text-slate-500 tabular-nums">
                      {lang === "hi" ? "मासिक शुल्क" : "Monthly fee"}: {formatINR(student.monthly_fee)} ·{" "}
                      {formatMonthLabel(student.month, lang)}: {formatINR(student.month_paid)} /{" "}
                      {formatINR(student.month_due)}
                    </div>
                  </div>
                </div>
                {!student.payments?.length ? (
                  <EmptyState icon={<Wallet size={20} />} title={lang === "hi" ? "अभी कोई भुगतान दर्ज नहीं" : "No fee payments recorded"} />
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-[#1A2940] text-xs tabular-nums">
                    {student.payments.map((p, i) => (
                      <div key={i} className="py-3 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 dark:text-white">
                            {formatMonthLabel(p.month, lang)}
                            {p.receipt_no ? ` · ${lang === "hi" ? "रसीद" : "Receipt"} ${p.receipt_no}` : ""}
                          </div>
                          <div className="text-slate-500 mt-0.5">
                            {formatDate(p.paid_on, lang)}
                            {p.method ? ` · ${methodLabel(p.method, lang)}` : ""}
                            {Number(p.late_fee || 0) > 0
                              ? ` · ${lang === "hi" ? "विलंब शुल्क" : "Late fee"} ${formatINR(p.late_fee)}`
                              : ""}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-mono font-bold text-emerald-700 dark:text-emerald-400 text-sm">
                            {formatINR(p.amount_paid ?? p.amount ?? 0)}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            )}

            {/* Academics Tab */}
            {tab === "academics" && (
              <div className="space-y-4">
                <Card>
                  <div className="text-sm font-semibold text-slate-900 dark:text-white mb-3 flex items-center gap-1.5">
                    <Award size={15} className="text-gold-600" />{" "}
                    {lang === "hi" ? "टेस्ट परिणाम" : "Test Results"}
                  </div>
                  {!student.tests?.length ? (
                    <EmptyState icon={<Award size={18} />} title={lang === "hi" ? "अभी कोई टेस्ट परिणाम नहीं" : "No test results yet"} />
                  ) : (
                    <div className="space-y-3">
                      {student.tests.map((tst, i) => (
                        <div
                          key={i}
                          className="p-3 rounded-xl border border-slate-100 dark:border-[#1F2F47] bg-slate-50/70 dark:bg-[#0D1626]"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div>
                              <div className="text-sm font-semibold text-slate-900 dark:text-white">{tst.title}</div>
                              <div className="text-[11px] text-slate-500 tabular-nums">{formatDate(tst.test_date, lang)}</div>
                            </div>
                            {tst.absent ? (
                              <StatusText tone="danger">{lang === "hi" ? "अनुपस्थित" : "Absent"}</StatusText>
                            ) : (
                              <div className="text-right tabular-nums">
                                <div className="font-mono text-sm font-bold text-navy-900 dark:text-white">
                                  {tst.total ?? 0} / {tst.max ?? 0}
                                </div>
                                <div className="text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold">
                                  {tst.percentage ?? 0}%
                                </div>
                              </div>
                            )}
                          </div>
                          {!tst.absent && !!tst.subjects?.length && (
                            <div className="mt-2 pt-2 border-t border-slate-200/70 dark:border-[#1F2F47] flex flex-wrap gap-x-4 gap-y-1 text-[11px] tabular-nums">
                              {tst.subjects.map((sub) => (
                                <span key={sub.name} className="text-slate-600 dark:text-slate-300">
                                  {sub.name}: <b className="font-mono">{subjectMark(tst, sub.name)}</b>/{sub.max}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </Card>

                {/* Exam Date Sheets */}
                {!!student.exam_sheets?.length && (
                  <Card>
                    <div className="text-sm font-semibold text-slate-900 dark:text-white mb-3 flex items-center gap-1.5">
                      <FileText size={15} className="text-gold-600" />{" "}
                      {lang === "hi" ? "परीक्षा तिथि-पत्रक" : "Exam Date Sheets"}
                    </div>
                    <div className="space-y-4">
                      {student.exam_sheets.map((es, idx) => (
                        <div key={idx} className="space-y-2">
                          <div className="text-xs font-bold text-navy-900 dark:text-gold-300">{es.title}</div>
                          <div className="overflow-x-auto">
                            <table className="w-full text-xs">
                              <tbody className="divide-y divide-slate-100 dark:divide-[#1A2940]">
                                {(es.rows || []).map((r, ri) => (
                                  <tr key={ri}>
                                    <td className="py-1.5 pr-3 tabular-nums whitespace-nowrap font-medium">{maybeDate(r.date, lang)}</td>
                                    <td className="py-1.5 pr-3 font-semibold">{r.subject || "—"}</td>
                                    <td className="py-1.5 pr-3 text-slate-500 whitespace-nowrap">{r.time || ""}</td>
                                    <td className="py-1.5 text-slate-500">{r.syllabus || ""}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                          {es.note && <div className="text-[11px] text-slate-500 italic">{es.note}</div>}
                        </div>
                      ))}
                    </div>
                  </Card>
                )}

                {/* Timetable */}
                {!!groupedTimetable.length && (
                  <Card>
                    <div className="text-sm font-semibold text-slate-900 dark:text-white mb-3 flex items-center gap-1.5">
                      <Clock size={15} className="text-gold-600" />{" "}
                      {lang === "hi" ? "समय-सारिणी" : "Weekly Timetable"}
                    </div>
                    <div className="divide-y divide-slate-100 dark:divide-[#1A2940] text-xs">
                      {groupedTimetable.map(([day, slots]) => (
                        <div key={day} className="py-2.5 flex flex-col sm:flex-row gap-2">
                          <div className="w-16 font-bold text-navy-900 dark:text-gold-400 shrink-0">
                            {(lang === "hi" ? DAY_NAMES_HI : DAY_NAMES_EN)[day] || `Day ${day}`}
                          </div>
                          <div className="flex-1 space-y-1">
                            {slots.map((sl, si) => (
                              <div key={si} className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-medium text-slate-900 dark:text-white">{sl.subject}</span>
                                <span className="text-slate-500 tabular-nums">
                                  {sl.start_time.slice(0, 5)}
                                  {sl.end_time ? `–${sl.end_time.slice(0, 5)}` : ""}
                                  {sl.teacher ? ` · ${sl.teacher}` : ""}
                                  {sl.note ? ` · ${sl.note}` : ""}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </Card>
                )}
              </div>
            )}

            {/* Student Linked Library Tab */}
            {tab === "library" && student.library && (
              <div className="space-y-4">
                <Card>
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <div className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <Library size={15} className="text-gold-600" />{" "}
                      {student.library.seat_no
                        ? `${lang === "hi" ? "सीट" : "Seat"} ${student.library.seat_no}`
                        : lang === "hi"
                          ? "लाइब्रेरी सदस्य"
                          : "Library Member"}
                    </div>
                    <div className="text-xs text-slate-500 tabular-nums">
                      {formatMonthLabel(student.library.month, lang)}: {formatINR(student.library.month_paid)} /{" "}
                      {formatINR(student.library.fee_amount)}
                    </div>
                  </div>
                  <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                    {lang === "hi" ? "जारी किताबें" : "Issued Books"}
                  </div>
                  {!student.library.books?.length ? (
                    <EmptyState icon={<BookOpen size={18} />} title={lang === "hi" ? "कोई किताब जारी नहीं" : "No books currently issued"} />
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-[#1A2940] text-xs">
                      {student.library.books.map((bk, i) => {
                        const overdue = bk.due_date < todayStr;
                        return (
                          <div key={i} className="py-2.5 flex items-center justify-between gap-2">
                            <div>
                              <div className="font-semibold">{bk.title}</div>
                              {bk.author && <div className="text-slate-500">{bk.author}</div>}
                              {bk.issue_date && (
                                <div className="text-slate-500 tabular-nums">
                                  {lang === "hi" ? "जारी" : "Issued"} {formatDate(bk.issue_date, lang)}
                                </div>
                              )}
                            </div>
                            <div className={`text-right tabular-nums ${overdue ? "text-rose-700 font-semibold" : "text-slate-500"}`}>
                              {lang === "hi" ? "वापस करने की तारीख़" : "Due"} {formatDate(bk.due_date, lang)}
                              {overdue ? (lang === "hi" ? " · तारीख़ निकल गई है" : " · Overdue") : ""}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </Card>

                {(
                  <Card>
                    <div className="text-sm font-semibold text-slate-900 dark:text-white mb-2">
                      {lang === "hi" ? "लाइब्रेरी भुगतान" : "Library Payments"}
                    </div>
                    {!student.library.payments?.length ? (
                      <EmptyState icon={<Wallet size={18} />} title={lang === "hi" ? "कोई भुगतान दर्ज नहीं" : "No payments recorded"} />
                    ) : (
                    <div className="divide-y divide-slate-100 dark:divide-[#1A2940] text-xs tabular-nums">
                      {student.library.payments.map((p, i) => (
                        <div key={i} className="py-2.5 flex items-center justify-between">
                          <div>
                            <div className="font-medium">{formatMonthLabel(p.month, lang)}</div>
                            <div className="text-slate-500">
                              {formatDate(p.paid_on, lang)}
                              {p.method ? ` · ${methodLabel(p.method, lang)}` : ""}
                              {p.receipt_no ? ` · ${lang === "hi" ? "रसीद" : "Receipt"} ${p.receipt_no}` : ""}
                            </div>
                          </div>
                          <div className="font-mono font-bold text-emerald-700">{formatINR(p.amount ?? p.amount_paid ?? 0)}</div>
                        </div>
                      ))}
                    </div>
                    )}
                  </Card>
                )}
              </div>
            )}
          </div>
        )}

        {/* Online UPI fee payment (management portal; family level) */}
        {!loading && !error && student && payInfo && (payInfo.students || []).length > 0 && (
          <Card className="print:hidden">
            <UpiPaymentSection token={token} info={payInfo} lang={lang} onSubmitted={loadPayInfo} />
          </Card>
        )}

        {/* ==================== 2. STANDALONE LIBRARY MEMBER MODE ==================== */}
        {!loading && !error && member && (
          <div className="space-y-4">
            <Card>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h1 className="font-display text-xl font-bold text-slate-900 dark:text-white">{member.name}</h1>
                    <StatusText tone={member.active === false ? "danger" : "success"}>
                      {member.active === false
                        ? lang === "hi"
                          ? "निष्क्रिय"
                          : "Inactive"
                        : lang === "hi"
                          ? "सक्रिय"
                          : "Active"}
                    </StatusText>
                  </div>
                  <div className="text-xs text-slate-500 mt-1 tabular-nums">
                    {[
                      member.seat_no ? `${lang === "hi" ? "सीट" : "Seat"} ${member.seat_no}` : null,
                      `${formatINR(member.fee_amount)}/${lang === "hi" ? "माह" : "mo"}`,
                      member.start_date
                        ? `${lang === "hi" ? "शुरू" : "Joined"} ${formatDate(member.start_date, lang)}`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 text-[11px] text-emerald-700 font-medium">
                  <ShieldCheck size={14} /> {lang === "hi" ? "सत्यापित पोर्टल" : "Verified read-only"}
                </div>
              </div>
            </Card>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <Card className="!p-3.5">
                <div className="text-[11px] text-slate-500">{lang === "hi" ? "इस माह उपस्थित" : "Month Present"}</div>
                <div className="font-mono text-2xl font-bold text-navy-900 dark:text-white mt-1 tabular-nums">
                  {member.attendance?.month_present || 0}
                </div>
                <div className="text-[11px] text-slate-500 tabular-nums">
                  {member.attendance?.month_absent || 0} {lang === "hi" ? "अनुपस्थित" : "absent"}
                </div>
              </Card>
              <Card className="!p-3.5">
                <div className="text-[11px] text-slate-500">{formatMonthLabel(member.month, lang)}</div>
                <div
                  className={`font-mono text-2xl font-bold mt-1 tabular-nums ${
                    Number(member.month_paid) >= Number(member.fee_amount)
                      ? "text-emerald-700"
                      : "text-rose-700"
                  }`}
                >
                  {formatINR(member.month_paid)}
                </div>
                <div className="text-[11px] text-slate-500 tabular-nums">{lang === "hi" ? "कुल" : "of"} {formatINR(member.fee_amount)}</div>
              </Card>
              <Card className="!p-3.5">
                <div className="text-[11px] text-slate-500">{lang === "hi" ? "बाकी जुर्माना" : "Fine Due"}</div>
                <div
                  className={`font-mono text-2xl font-bold mt-1 tabular-nums ${
                    Number(member.fine_due || 0) > 0 ? "text-rose-700" : "text-emerald-700"
                  }`}
                >
                  {formatINR(member.fine_due || 0)}
                </div>
              </Card>
              <Card className="!p-3.5">
                <div className="text-[11px] text-slate-500">{lang === "hi" ? "जारी किताबें" : "Issued Books"}</div>
                <div className="font-mono text-2xl font-bold text-navy-900 dark:text-white mt-1 tabular-nums">
                  {member.books?.length || 0}
                </div>
              </Card>
            </div>

            <div className="print:hidden">
            <SegmentedTabs
              active={libTab}
              onChange={setLibTab}
              tabs={[
                { id: "overview", label: lang === "hi" ? "सारांश एवं किताबें" : "Overview & Books" },
                { id: "fees", label: lang === "hi" ? "फीस एवं रसीद" : "Fees & Receipts" },
              ]}
            />
            </div>

            {libTab === "overview" && (
              <div className="space-y-4">
                <Card>
                  <div className="text-sm font-semibold mb-3 flex items-center gap-1.5">
                    <CalendarCheck size={15} className="text-gold-600" /> {lang === "hi" ? "उपस्थिति" : "Attendance"}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs tabular-nums">
                    <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#0D1626]">
                      <div className="text-slate-500 mb-1">{lang === "hi" ? "आज" : "Today"}</div>
                      <AttBadge status={member.attendance?.today} lang={lang} />
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#0D1626]">
                      <div className="text-slate-500 mb-1">{lang === "hi" ? "कल" : "Yesterday"}</div>
                      <AttBadge status={member.attendance?.yesterday} lang={lang} />
                    </div>
                    <div className="p-2.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30">
                      <div className="text-emerald-700/80">{lang === "hi" ? "कुल उपस्थित" : "Total P"}</div>
                      <div className="font-mono text-lg font-bold text-emerald-800">{member.attendance?.present || 0}</div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-rose-50/70 dark:bg-rose-950/30">
                      <div className="text-rose-700/80">{lang === "hi" ? "कुल अनुपस्थित" : "Total A"}</div>
                      <div className="font-mono text-lg font-bold text-rose-800">{member.attendance?.absent || 0}</div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/30">
                      <div className="text-amber-700/80">{lang === "hi" ? "कुल अवकाश" : "Total L"}</div>
                      <div className="font-mono text-lg font-bold text-amber-800">{member.attendance?.leave || 0}</div>
                    </div>
                  </div>
                </Card>

                <Card>
                  <div className="text-sm font-semibold mb-3 flex items-center gap-1.5">
                    <BookOpen size={15} className="text-gold-600" /> {lang === "hi" ? "जारी किताबें" : "Issued Books"}
                  </div>
                  {!member.books?.length ? (
                    <EmptyState icon={<BookOpen size={18} />} title={lang === "hi" ? "कोई किताब जारी नहीं" : "No books currently issued"} />
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-[#1A2940] text-xs">
                      {member.books.map((bk, i) => {
                        const overdue = bk.due_date < todayStr;
                        return (
                          <div key={i} className="py-2.5 flex items-center justify-between gap-2">
                            <div>
                              <div className="font-semibold">{bk.title}</div>
                              {bk.author && <div className="text-slate-500">{bk.author}</div>}
                              {bk.issue_date && (
                                <div className="text-slate-500 tabular-nums">
                                  {lang === "hi" ? "जारी" : "Issued"} {formatDate(bk.issue_date, lang)}
                                </div>
                              )}
                            </div>
                            <div className={`text-right tabular-nums ${overdue ? "text-rose-700 font-semibold" : "text-slate-500"}`}>
                              {lang === "hi" ? "वापस करने की तारीख़" : "Due"} {formatDate(bk.due_date, lang)}
                              {overdue ? (lang === "hi" ? " · तारीख़ निकल गई है" : " · Overdue") : ""}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </Card>

                <Card>
                  <div className="text-sm font-semibold mb-3 flex items-center gap-1.5">
                    <Megaphone size={15} className="text-gold-600" /> {lang === "hi" ? "सूचनाएँ" : "Notices"}
                  </div>
                  {!member.notices?.length ? (
                    <EmptyState icon={<Megaphone size={18} />} title={lang === "hi" ? "कोई नई सूचना नहीं" : "No active notices"} />
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-[#1A2940] text-xs">
                      {member.notices.map((n, i) => (
                        <div key={i} className="py-2.5 first:pt-0 last:pb-0">
                          <div className="font-semibold">{n.title}</div>
                          {n.event_date && (
                            <div className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                              {formatDate(n.event_date, lang)}
                            </div>
                          )}
                          {n.body && <p className="text-slate-600 dark:text-slate-300 mt-0.5 whitespace-pre-wrap">{n.body}</p>}
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              </div>
            )}

            {libTab === "fees" && (
              <div className="space-y-4">
                <Card>
                    <div className="text-sm font-semibold mb-2">{lang === "hi" ? "मासिक शुल्क स्थिति" : "Month-by-Month Ledger"}</div>
                    {!member.fees_months?.length ? (
                      <EmptyState icon={<Wallet size={18} />} title={lang === "hi" ? "कोई मासिक विवरण नहीं" : "No monthly ledger yet"} />
                    ) : (
                    <div className="divide-y divide-slate-100 dark:divide-[#1A2940] text-xs tabular-nums">
                      {member.fees_months.map((fm) => {
                        const due = Math.max(0, Number(fm.expected || 0) - Number(fm.paid || 0));
                        return (
                          <div key={fm.month} className="py-2.5 flex items-center justify-between">
                            <span className="font-medium">{formatMonthLabel(fm.month, lang)}</span>
                            <div className="flex items-center gap-3">
                              <span className="text-slate-500">
                                {formatINR(fm.paid)} / {formatINR(fm.expected)}
                              </span>
                              <StatusText tone={due > 0 ? "danger" : "success"}>
                                {due > 0
                                  ? `${lang === "hi" ? "बाकी" : "Due"} ${formatINR(due)}`
                                  : lang === "hi"
                                    ? "चुकता"
                                    : "Paid"}
                              </StatusText>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    )}
                </Card>

                <Card>
                  <div className="text-sm font-semibold mb-2">{lang === "hi" ? "भुगतान रसीदें" : "Payment Receipts"}</div>
                  {!member.payments?.length ? (
                    <EmptyState icon={<Wallet size={18} />} title={lang === "hi" ? "कोई भुगतान दर्ज नहीं" : "No payments recorded"} />
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-[#1A2940] text-xs tabular-nums">
                      {member.payments.map((p, i) => (
                        <div key={i} className="py-2.5 flex items-center justify-between">
                          <div>
                            <div className="font-semibold">
                              {formatMonthLabel(p.month, lang)}
                              {p.receipt_no ? ` · ${lang === "hi" ? "रसीद" : "Receipt"} ${p.receipt_no}` : ""}
                            </div>
                            <div className="text-slate-500">
                              {formatDate(p.paid_on, lang)}
                              {p.method ? ` · ${methodLabel(p.method, lang)}` : ""}
                            </div>
                          </div>
                          <div className="font-mono font-bold text-emerald-700">{formatINR(p.amount ?? p.amount_paid ?? 0)}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              </div>
            )}
          </div>
        )}

        {/* ==================== 3. EMPLOYEE SALARY STATEMENT MODE ==================== */}
        {!loading && !error && employee && (
          <div className="space-y-4">
            <Card>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h1 className="font-display text-xl font-bold text-slate-900 dark:text-white">{employee.name}</h1>
                  <div className="text-xs text-slate-500 mt-0.5">
                    {(employee.kind === "teacher"
                        ? lang === "hi"
                          ? "शिक्षक"
                          : "Teaching Staff"
                        : lang === "hi"
                          ? "कर्मचारी"
                          : "Non-Teaching Staff") +
                        (employee.label.includes("·")
                          ? ` · ${employee.label.split("·").slice(1).join("·").trim()}`
                          : "")}{" "}
                      · {formatMonthLabel(employee.month, lang)}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 text-[11px] text-emerald-700 font-medium">
                  <ShieldCheck size={14} /> {lang === "hi" ? "निजी वेतन विवरण" : "Private salary statement"}
                </div>
              </div>
            </Card>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <Card className="!p-3.5">
                <div className="text-[11px] text-slate-500">{lang === "hi" ? "मासिक वेतन" : "Monthly Salary"}</div>
                <div className="font-mono text-xl font-bold text-navy-900 dark:text-white mt-1 tabular-nums">
                  {formatINR(employee.monthly_salary)}
                </div>
              </Card>
              <Card className="!p-3.5">
                <div className="text-[11px] text-slate-500">{lang === "hi" ? "इस माह प्राप्त" : "Paid This Month"}</div>
                <div className="font-mono text-xl font-bold text-emerald-700 mt-1 tabular-nums">
                  {formatINR(employee.month_paid)}
                </div>
              </Card>
              <Card className="!p-3.5">
                <div className="text-[11px] text-slate-500">{lang === "hi" ? "बाकी वेतन" : "Balance Due"}</div>
                <div
                  className={`font-mono text-xl font-bold mt-1 tabular-nums ${
                    Number(employee.month_baki || 0) > 0 ? "text-rose-700" : "text-emerald-700"
                  }`}
                >
                  {formatINR(employee.month_baki)}
                </div>
              </Card>
              <Card className="!p-3.5">
                <div className="text-[11px] text-slate-500">{lang === "hi" ? "अग्रिम शेष" : "Advance Balance"}</div>
                <div className="font-mono text-xl font-bold text-amber-700 mt-1 tabular-nums">
                  {formatINR(employee.advance_balance)}
                </div>
              </Card>
            </div>

            <Card>
              <div className="text-sm font-semibold text-slate-900 dark:text-white mb-3 flex items-center gap-1.5">
                <IndianRupee size={15} className="text-gold-600" />{" "}
                {lang === "hi" ? "वेतन एवं अग्रिम पर्चियाँ" : "Salary & Advance Slips"}
              </div>
              {!employee.payments?.length ? (
                <EmptyState icon={<Wallet size={18} />} title={lang === "hi" ? "कोई भुगतान रिकॉर्ड नहीं" : "No payments recorded yet"} />
              ) : (
                <div className="space-y-3">
                  {employee.payments.map((p, i) => {
                    // heads ka kul bonus/deduction me juda rehta hai
                    // (StaffView slip hisab) — shudh bonus/katauti alag.
                    const headRows = Array.isArray(p.heads)
                      ? p.heads
                      : p.heads
                        ? Object.entries(p.heads).map(([head, amount]) => ({
                            head,
                            amount: Number(amount || 0),
                            kind: Number(amount || 0) >= 0 ? "allowance" : "deduction",
                          }))
                        : [];
                    const allowances = headRows.filter((h) => h.kind !== "deduction");
                    const deductions = headRows.filter((h) => h.kind === "deduction");
                    const allowanceSum = allowances.reduce((sum, h) => sum + Math.abs(Number(h.amount || 0)), 0);
                    const deductionSum = deductions.reduce((sum, h) => sum + Math.abs(Number(h.amount || 0)), 0);
                    const pureBonus = Math.max(0, Number(p.bonus || 0) - allowanceSum);
                    const pureDeduction = Math.max(0, Number(p.deduction || 0) - deductionSum);
                    const hasBreakdown =
                      Number(p.base_amount || 0) > 0 ||
                      headRows.length > 0 ||
                      pureBonus > 0 ||
                      pureDeduction > 0 ||
                      Number(p.absent_deduction || 0) > 0 ||
                      Number(p.advance_recovery || 0) > 0;
                    return (
                    <div
                      key={i}
                      className="p-3.5 rounded-xl border border-slate-100 dark:border-[#1F2F47] bg-slate-50/70 dark:bg-[#0D1626] text-xs tabular-nums"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="font-semibold text-sm text-slate-900 dark:text-white">
                            {p.type === "advance"
                              ? lang === "hi"
                                ? "अग्रिम"
                                : "Advance"
                              : p.type === "salary"
                                ? lang === "hi"
                                  ? "वेतन"
                                  : "Salary"
                                : p.type}{" "}
                            · {formatMonthLabel(p.month, lang)}
                          </div>
                          <div className="text-slate-500 mt-0.5">
                            {formatDate(p.paid_on, lang)}
                            {p.method ? ` · ${methodLabel(p.method, lang)}` : ""}
                            {p.receipt_no ? ` · ${lang === "hi" ? "रसीद" : "Receipt"} ${p.receipt_no}` : ""}
                          </div>
                        </div>
                        <div className="font-mono text-base font-bold text-emerald-700 dark:text-emerald-400">
                          {formatINR(p.amount)}
                        </div>
                      </div>
                      {hasBreakdown && (
                      <div className="mt-2 pt-2 border-t border-slate-200/60 dark:border-[#1F2F47] flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                        {Number(p.base_amount || 0) > 0 && (
                          <span>{lang === "hi" ? "मूल वेतन" : "Base"}: {formatINR(p.base_amount)}</span>
                        )}
                        {allowances.map((h, hi2) => (
                          <span key={`a-${hi2}`} className="text-emerald-700 dark:text-emerald-400">
                            + {h.head}: {formatINR(Math.abs(Number(h.amount || 0)))}
                          </span>
                        ))}
                        {pureBonus > 0 && (
                          <span className="text-emerald-700 dark:text-emerald-400">
                            + {lang === "hi" ? "बोनस" : "Bonus"}: {formatINR(pureBonus)}
                          </span>
                        )}
                        {deductions.map((h, hi2) => (
                          <span key={`d-${hi2}`} className="text-rose-700 dark:text-rose-400">
                            - {h.head}: {formatINR(Math.abs(Number(h.amount || 0)))}
                          </span>
                        ))}
                        {pureDeduction > 0 && (
                          <span className="text-rose-700 dark:text-rose-400">
                            - {lang === "hi" ? "कटौती" : "Deduction"}: {formatINR(pureDeduction)}
                          </span>
                        )}
                        {Number(p.absent_deduction || 0) > 0 && (
                          <span className="text-rose-700 dark:text-rose-400">
                            - {lang === "hi" ? "अनुपस्थिति कटौती" : "Absent deduction"}: {formatINR(p.absent_deduction)}
                          </span>
                        )}
                        {Number(p.advance_recovery || 0) > 0 && (
                          <span className="text-amber-700 dark:text-amber-400">
                            - {lang === "hi" ? "अग्रिम वसूली" : "Advance recovery"}: {formatINR(p.advance_recovery)}
                          </span>
                        )}
                      </div>
                      )}
                      {p.note && <div className="text-[11px] text-slate-500 mt-1">{p.note}</div>}
                    </div>
                    );
                  })}
                </div>
              )}
            </Card>
          </div>
        )}

        {/* Footer */}
        <div className="text-center text-xs text-slate-500 space-y-1 pt-2">
          {expiresAt && !error && (
            <div className="tabular-nums">
              {lang === "hi" ? "लिंक वैधता:" : "Link valid until:"} {formatDate(expiresAt, lang)}
            </div>
          )}
          <div className="flex items-center justify-center gap-2 flex-wrap">
            <Phone size={12} /> {lang === "hi" ? "हेल्पलाइन:" : "Helpline:"} {ACADEMY_INFO.phone} ·{" "}
            {ACADEMY_INFO.website}
          </div>
        </div>
      </div>
    </div>
  );
};
export default PortalView;
