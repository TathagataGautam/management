import React, { useEffect, useMemo, useRef, useState } from "react";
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
  LogOut,
  ImageDown,
  Share2,
  ReceiptText,
  UserRound,
} from "lucide-react";
import { sb } from "../lib/supabase";
import { ACADEMY_INFO, formatDate, formatINR, formatMonthLabel, todayISO } from "../lib/utils";
import { Button, Card, EmptyState, Field, Input, SegmentedTabs, Sheet, StatusText, TableSkeleton } from "../components/ui/Primitives";
import { Avatar } from "../components/PhotoCrop";
import { downloadElementImage, shareElementImage } from "../lib/docImage";
import type { Batch, FeePayment, Profile, Student } from "../lib/types";
import { previousBalanceLedger, studentTotalDue } from "../lib/gapFees";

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
  photo_url?: string | null;
  father_name?: string | null;
  mother_name?: string | null;
  parent_name?: string | null;
  mobile?: string | null;
  address?: string | null;
  dob?: string | null;
  gender?: string | null;
  attendance_rows?: Array<{ date: string; status: string }>;
  fees_months?: Array<{ month: string; expected?: number; due?: number; paid: number }>;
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
                className="w-44 h-44 aspect-square object-contain shrink-0 rounded-xl border border-slate-200 bg-white p-1.5"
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


/* ---------- Login wala portal (role = student) ---------- */
// Profile se jude student + usi family/portal_email ke bhai-behen.
// RLS (my_student_ids) sirf apna data deta hai; jo table na mile
// woh hissa khali rahega, portal phir bhi khulega.
async function loadLoggedInPortal(
  profile: Profile
): Promise<ParentPortalResponse> {
  const month = todayISO().slice(0, 7);
  const today = todayISO();
  const yesterday = new Date(Date.now() - 86400000).toLocaleDateString("en-CA");
  const email = (profile.email || "").trim().toLowerCase();

  let { data: mine } = await sb
    .from("students")
    .select("*")
    .eq("profile_id", profile.id)
    .is("deleted_at", null)
    .order("name");
  if ((!mine || mine.length === 0) && email) {
    const byEmail = await sb
      .from("students")
      .select("*")
      .ilike("portal_email", email)
      .is("deleted_at", null)
      .order("name");
    if (!byEmail.error && byEmail.data?.length) mine = byEmail.data;
  }
  const base = (mine || []) as Array<Record<string, unknown>>;
  if (base.length === 0) return { ok: false, error: "no-student", students: [] };

  // Bhai-behen: ek hi family_id ya ek hi portal_email.
  const familyIds = Array.from(
    new Set(base.map((x) => x.family_id).filter(Boolean) as string[])
  );
  const byId = new Map(base.map((x) => [String(x.id), x]));
  if (familyIds.length > 0) {
    const sib = await sb
      .from("students")
      .select("*")
      .in("family_id", familyIds)
      .is("deleted_at", null)
      .order("name");
    for (const row of (sib.data || []) as Array<Record<string, unknown>>)
      byId.set(String(row.id), row);
  }
  if (email) {
    const sib = await sb
      .from("students")
      .select("*")
      .ilike("portal_email", email)
      .is("deleted_at", null)
      .order("name");
    if (!sib.error)
      for (const row of (sib.data || []) as Array<Record<string, unknown>>)
        byId.set(String(row.id), row);
  }
  const rows = Array.from(byId.values()).sort((a, b) =>
    String(a.name).localeCompare(String(b.name))
  );
  const ids = rows.map((x) => String(x.id));
  const batchIds = Array.from(
    new Set(rows.map((x) => x.batch_id).filter(Boolean) as string[])
  );

  const safe = async <T,>(q: PromiseLike<{ data: T | null; error: unknown }>) => {
    try {
      const r = await q;
      return r.error ? null : r.data;
    } catch {
      return null;
    }
  };
  const [batches, fees, att, marks, notices, timetable, sheets, notes, members] =
    await Promise.all([
      batchIds.length
        ? safe(sb.from("batches").select("id,name,monthly_fee,fee_amount").in("id", batchIds))
        : Promise.resolve(null),
      safe(
        sb.from("fees_payments").select("*").in("student_id", ids)
          .is("deleted_at", null).order("paid_on", { ascending: false }).limit(200)
      ),
      safe(
        sb.from("attendance").select("student_id,date,status").in("student_id", ids)
          .is("deleted_at", null).order("date", { ascending: false }).limit(1000)
      ),
      safe(
        sb.from("test_marks").select("*").in("student_id", ids)
          .is("deleted_at", null).order("created_at", { ascending: false }).limit(100)
      ),
      safe(
        sb.from("notices").select("title,body,event_date").is("deleted_at", null)
          .eq("active", true).in("audience", ["all", "students"])
          .order("created_at", { ascending: false }).limit(10)
      ),
      batchIds.length
        ? safe(
            sb.from("timetable").select("*").in("batch_id", batchIds)
              .is("deleted_at", null).eq("active", true).order("start_time")
          )
        : Promise.resolve(null),
      batchIds.length
        ? safe(
            sb.from("exam_sheets").select("*").in("batch_id", batchIds)
              .is("deleted_at", null).order("created_at", { ascending: false }).limit(10)
          )
        : Promise.resolve(null),
      safe(
        sb.from("student_behaviour_notes").select("*").in("student_id", ids)
          .eq("show_to_parent", true).is("deleted_at", null)
          .order("note_date", { ascending: false }).limit(40)
      ),
      safe(
        sb.from("library_members").select("*").in("student_id", ids)
          .is("deleted_at", null)
      ),
    ]);
  const testIds = Array.from(
    new Set(((marks || []) as Array<Record<string, unknown>>).map((m) => String(m.test_id)))
  );
  const tests = testIds.length
    ? await safe(sb.from("tests").select("*").in("id", testIds).is("deleted_at", null))
    : null;
  const memberRows = (members || []) as Array<Record<string, unknown>>;
  const memberIds = memberRows.map((m) => String(m.id));
  const [libPays, bookIssues] = await Promise.all([
    memberIds.length
      ? safe(
          sb.from("library_payments").select("*").in("member_id", memberIds)
            .is("deleted_at", null).order("paid_on", { ascending: false }).limit(100)
        )
      : Promise.resolve(null),
    memberIds.length
      ? safe(
          sb.from("book_issues").select("*").in("member_id", memberIds)
            .eq("status", "issued").is("deleted_at", null)
        )
      : Promise.resolve(null),
  ]);
  const bookIds = Array.from(
    new Set(((bookIssues || []) as Array<Record<string, unknown>>).map((x) => String(x.book_id)))
  );
  const books = bookIds.length
    ? await safe(sb.from("books").select("id,title,author").in("id", bookIds))
    : null;
  const teacherIds = Array.from(
    new Set(
      ((timetable || []) as Array<Record<string, unknown>>)
        .map((x) => x.teacher_id)
        .filter(Boolean) as string[]
    )
  );
  const teacherRows = teacherIds.length
    ? await safe(sb.from("teachers").select("id,name").in("id", teacherIds))
    : null;

  const batchOf = new Map(
    ((batches || []) as Array<Record<string, unknown>>).map((b) => [String(b.id), b])
  );
  const testOf = new Map(
    ((tests || []) as Array<Record<string, unknown>>).map((t) => [String(t.id), t])
  );
  const bookOf = new Map(
    ((books || []) as Array<Record<string, unknown>>).map((b) => [String(b.id), b])
  );
  const teacherOf = new Map(
    ((teacherRows || []) as Array<Record<string, unknown>>).map((t) => [
      String(t.id),
      String(t.name || ""),
    ])
  );
  const num = (v: unknown) => Number(v || 0);

  const students: PortalStudent[] = rows.map((st) => {
    const sid = String(st.id);
    const batch = st.batch_id ? batchOf.get(String(st.batch_id)) : undefined;
    const monthlyFee = Math.max(
      0,
      num(st.fee_amount ?? batch?.monthly_fee ?? batch?.fee_amount) -
        num(st.discount)
    );
    const myFees = ((fees || []) as Array<Record<string, unknown>>).filter(
      (f) => String(f.student_id) === sid
    );
    // Kul bakaya — ek hi hisaab har jagah (studentTotalDue):
    // khata pehle entry mahine se, band student ka sirf entry
    // wala bakaya, vilamb shulk sirf chaloo mahine.
    const dueCalc = studentTotalDue(
      st as unknown as Student,
      month,
      myFees as unknown as FeePayment[],
      {
        batches: ((batches || []) as Array<Record<string, unknown>>).map(
          (b) => b as unknown as Batch
        ),
        today: todayISO(),
      }
    );
    const monthPaid = dueCalc.paid;
    const monthDue = dueCalc.expectedOwn + dueCalc.late;
    // Mahina-vaar fees: khate ke mahine (pehle entry se) + chaloo
    // mahina. Pravesh se pehle / entry se pehle ke mahine nahi.
    const ledger = previousBalanceLedger(
      st as unknown as Student,
      month,
      myFees as unknown as FeePayment[],
      {
        batches: ((batches || []) as Array<Record<string, unknown>>).map(
          (b) => b as unknown as Batch
        ),
      }
    );
    const feesMonths: PortalStudent["fees_months"] = [
      ...ledger.rows.slice(-11).map((r) => ({
        month: r.month,
        expected: r.expected,
        paid: r.paid,
      })),
      { month, expected: monthDue, paid: monthPaid },
    ];
    const myAtt = ((att || []) as Array<Record<string, unknown>>).filter(
      (a) => String(a.student_id) === sid
    );
    const count = (list: Array<Record<string, unknown>>, status: string) =>
      list.filter((a) => a.status === status).length;
    const monthAtt = myAtt.filter((a) => String(a.date).slice(0, 7) === month);
    const myMarks = ((marks || []) as Array<Record<string, unknown>>).filter(
      (m) => String(m.student_id) === sid
    );
    const member = memberRows.find((m) => String(m.student_id) === sid);
    return {
      id: sid,
      name: String(st.name || ""),
      photo_url: (st.photo_url as string) || null,
      father_name: (st.father_name as string) || null,
      mother_name: (st.mother_name as string) || null,
      parent_name: (st.parent_name as string) || null,
      mobile:
        (st.father_mobile as string) ||
        (st.mother_mobile as string) ||
        (st.mobile as string) ||
        null,
      address: (st.address as string) || null,
      dob: (st.dob as string) || null,
      gender: (st.gender as string) || null,
      batch: batch ? String(batch.name) : null,
      class_name: (st.class_name as string) || null,
      admission_no: (st.admission_no as string) || null,
      admission_date: (st.admission_date as string) || null,
      active: st.active !== false,
      monthly_fee: monthlyFee,
      month,
      month_due: monthDue,
      month_paid: monthPaid,
      total_balance: dueCalc.due,
      payments: myFees.slice(0, 24).map((f) => ({
        month: String(f.month),
        amount_due: num(f.amount_due),
        amount_paid: num(f.amount_paid),
        late_fee: num(f.late_fee),
        paid_on: String(f.paid_on),
        method: (f.method as string) || null,
        receipt_no: (f.receipt_no as string) || null,
      })),
      fees_months: feesMonths,
      exam_sheets: ((sheets || []) as Array<Record<string, unknown>>)
        .filter((x) => String(x.batch_id) === String(st.batch_id))
        .slice(0, 3)
        .map((x) => ({
          title: String(x.title || ""),
          rows: (Array.isArray(x.rows) ? x.rows : []) as PortalExamSheet["rows"],
          note: (x.note as string) || null,
        })),
      behaviour_notes: ((notes || []) as Array<Record<string, unknown>>)
        .filter((n) => String(n.student_id) === sid)
        .slice(0, 20)
        .map((n) => ({
          note_date: String(n.note_date),
          kind: String(n.kind),
          note: String(n.note),
        })),
      merit: null,
      attendance_all: {
        present: count(myAtt, "present"),
        absent: count(myAtt, "absent"),
        leave: count(myAtt, "leave"),
        today:
          (myAtt.find((a) => String(a.date).slice(0, 10) === today)
            ?.status as string) || null,
        yesterday:
          (myAtt.find((a) => String(a.date).slice(0, 10) === yesterday)
            ?.status as string) || null,
      },
      attendance_rows: myAtt.slice(0, 60).map((a) => ({
        date: String(a.date).slice(0, 10),
        status: String(a.status),
      })),
      attendance: {
        month,
        present: count(monthAtt, "present"),
        absent: count(monthAtt, "absent"),
        leave: count(monthAtt, "leave"),
      },
      tests: myMarks
        .map((m) => {
          const t = testOf.get(String(m.test_id));
          if (!t) return null;
          const subjects = (Array.isArray(t.subjects) ? t.subjects : []) as Array<{
            name: string;
            max: number;
          }>;
          return {
            title: String(t.title || ""),
            test_date: String(t.test_date || ""),
            subjects,
            marks: (m.marks as Record<string, number>) || {},
            total: num(m.total),
            percentage: num(m.percentage),
            absent: m.absent === true,
            max: subjects.reduce((sum, x) => sum + num(x.max), 0),
          } as PortalTest;
        })
        .filter(Boolean) as PortalTest[],
      notices: ((notices || []) as Array<Record<string, unknown>>).map((n) => ({
        title: String(n.title || ""),
        body: (n.body as string) || null,
        event_date: (n.event_date as string) || null,
      })),
      timetable: ((timetable || []) as Array<Record<string, unknown>>)
        .filter((x) => String(x.batch_id) === String(st.batch_id))
        .map((x) => ({
          day_of_week: Number(x.day_of_week),
          start_time: String(x.start_time || ""),
          end_time: (x.end_time as string) || null,
          subject: String(x.subject || ""),
          note: (x.note as string) || null,
          teacher: x.teacher_id ? teacherOf.get(String(x.teacher_id)) || null : null,
        })),
      library: member
        ? {
            name: String(member.name || st.name || ""),
            seat_no: (member.seat_no as number) || null,
            fee_amount: num(member.fee_amount),
            month,
            month_paid: ((libPays || []) as Array<Record<string, unknown>>)
              .filter(
                (x) =>
                  String(x.member_id) === String(member.id) &&
                  String(x.month).slice(0, 7) === month
              )
              .reduce((sum, x) => sum + num(x.amount), 0),
            payments: ((libPays || []) as Array<Record<string, unknown>>)
              .filter((x) => String(x.member_id) === String(member.id))
              .slice(0, 24)
              .map((x) => ({
                month: String(x.month),
                amount: num(x.amount),
                paid_on: String(x.paid_on),
                method: (x.method as string) || null,
                receipt_no: (x.receipt_no as string) || null,
              })),
            books: ((bookIssues || []) as Array<Record<string, unknown>>)
              .filter((x) => String(x.member_id) === String(member.id))
              .map((x) => ({
                title: String(bookOf.get(String(x.book_id))?.title || ""),
                author: (bookOf.get(String(x.book_id))?.author as string) || null,
                issue_date: String(x.issue_date || ""),
                due_date: String(x.due_date || ""),
              })),
          }
        : null,
    };
  });
  return { ok: true, month, students, library_member: null };
}

export const PortalView: React.FC<{
  token?: string;
  profile?: Profile;
  onSignOut?: () => void;
}> = ({ token = "", profile, onSignOut }) => {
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
  const [receiptFor, setReceiptFor] = useState<PortalPayment | null>(null);
  const [resultFor, setResultFor] = useState<PortalTest | null>(null);
  const docCardRef = useRef<HTMLDivElement>(null);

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
        if (profile) {
          const data = await loadLoggedInPortal(profile);
          if (!alive) return;
          if (data.ok && (data.students?.length || 0) > 0) {
            setParentData(data);
          } else {
            setError("no-student");
          }
          return;
        }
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, profile?.id]);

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
    <div className="min-h-dvh bg-[#F4F6FA] dark:bg-[#09111E] py-4 sm:py-6 px-3 sm:px-5 overflow-x-clip">
      <div className="max-w-3xl mx-auto space-y-4">
        {/* Header Brand Bar */}
        <div className="bg-navy-900 text-white rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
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
          <div className="flex flex-wrap items-center gap-2 sm:shrink-0 print:hidden">
            <button
              type="button"
              onClick={() => setLang((l) => (l === "en" ? "hi" : "en"))}
              className="min-h-[40px] sm:min-h-[36px] px-2.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Globe size={13} /> {lang === "en" ? "हिंदी" : "EN"}
            </button>
            {onSignOut && (
              <button
                type="button"
                onClick={onSignOut}
                className="min-h-[40px] sm:min-h-[36px] px-2.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <LogOut size={13} /> {lang === "hi" ? "लॉग आउट" : "Log out"}
              </button>
            )}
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
                  {error === "no-student"
                    ? lang === "hi"
                      ? "आपके खाते से कोई विद्यार्थी जुड़ा नहीं है। कृपया अकादमी से अपना ईमेल विद्यार्थी के साथ जुड़वाइए।"
                      : "No student is linked to your account yet. Please ask the academy to link your email with the student."
                    : error === "invalid-link"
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
              <div className="flex flex-wrap items-stretch gap-2 print:hidden">
                {students.map((st, idx) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => {
                      setStudentIdx(idx);
                      setTab("overview");
                    }}
                    className={`min-h-[44px] px-3.5 rounded-xl text-xs font-semibold whitespace-normal leading-snug text-left border cursor-pointer transition-colors ${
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
                <div className="flex items-center gap-3.5 min-w-0">
                  <Avatar
                    name={student.name}
                    photoUrl={student.photo_url}
                    className="w-16 h-16 ring-2 ring-gold-500/50"
                    textClassName="text-xl"
                  />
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

                {/* Profile jaankari (jo field mile wahi) */}
                {(student.father_name || student.parent_name || student.mother_name ||
                  student.mobile || student.address || student.dob) && (
                  <Card>
                    <div className="text-sm font-semibold text-slate-900 dark:text-white mb-2 flex items-center gap-1.5">
                      <UserRound size={15} className="text-gold-600" />{" "}
                      {lang === "hi" ? "विद्यार्थी जानकारी" : "Student Profile"}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 text-xs">
                      {[
                        [lang === "hi" ? "पिता का नाम" : "Father's Name", student.father_name || student.parent_name],
                        [lang === "hi" ? "माता का नाम" : "Mother's Name", student.mother_name],
                        [lang === "hi" ? "मोबाइल" : "Mobile", student.mobile],
                        [lang === "hi" ? "जन्म तिथि" : "Date of Birth", student.dob ? formatDate(student.dob, lang) : null],
                        [lang === "hi" ? "पता" : "Address", student.address],
                        [lang === "hi" ? "बैच" : "Batch", student.batch],
                        [lang === "hi" ? "कक्षा" : "Class", student.class_name],
                        [lang === "hi" ? "प्रवेश क्रमांक" : "Admission No.", student.admission_no],
                      ]
                        .filter(([, v]) => !!v)
                        .map(([k, v]) => (
                          <div key={k as string} className="py-1.5 flex justify-between gap-3 border-b border-slate-50 dark:border-[#1A2940]">
                            <span className="text-slate-500">{k}</span>
                            <span className="font-medium text-slate-900 dark:text-white text-right">{v}</span>
                          </div>
                        ))}
                    </div>
                  </Card>
                )}

                {/* Pichhle 7 din + tariq-vaar upasthiti */}
                {!!student.attendance_rows?.length && (
                  <Card>
                    <div className="text-sm font-semibold text-slate-900 dark:text-white mb-3 flex items-center gap-1.5">
                      <CalendarCheck size={15} className="text-gold-600" />{" "}
                      {lang === "hi" ? "तारीख़-वार उपस्थिति" : "Date-wise Attendance"}
                    </div>
                    <div className="flex gap-1.5 mb-3">
                      {Array.from({ length: 7 }, (_, i) => {
                        const d = new Date(Date.now() - (6 - i) * 86400000);
                        const iso = d.toLocaleDateString("en-CA");
                        const row = student.attendance_rows?.find((r) => r.date === iso);
                        const cls =
                          row?.status === "present"
                            ? "bg-emerald-600 text-white"
                            : row?.status === "absent"
                              ? "bg-rose-600 text-white"
                              : row?.status === "leave"
                                ? "bg-amber-500 text-white"
                                : "bg-slate-100 dark:bg-[#0D1626] text-slate-400";
                        return (
                          <div key={iso} className={`flex-1 rounded-lg py-1.5 text-center text-[10px] font-semibold ${cls}`}>
                            {(lang === "hi" ? DAY_NAMES_HI : DAY_NAMES_EN)[d.getDay()]}
                            <span className="block text-xs tabular-nums">{d.getDate()}</span>
                          </div>
                        );
                      })}
                    </div>
                    <div className="divide-y divide-slate-100 dark:divide-[#1A2940] text-xs max-h-64 overflow-y-auto">
                      {student.attendance_rows.slice(0, 31).map((r) => (
                        <div key={r.date} className="py-1.5 flex items-center justify-between">
                          <span className="tabular-nums text-slate-600 dark:text-slate-300">
                            {formatDate(r.date, lang)}
                          </span>
                          <AttBadge status={r.status} lang={lang} />
                        </div>
                      ))}
                    </div>
                  </Card>
                )}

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
                {!!student.fees_months?.length && (
                  <div className="mb-4">
                    <div className="text-xs font-semibold text-slate-700 dark:text-slate-200 mb-2">
                      {lang === "hi" ? "महीना-वार फीस" : "Month-wise Fees"}
                    </div>
                    <div className="space-y-1.5">
                      {[...student.fees_months].reverse().map((fm) => {
                        const expected = Number(fm.expected ?? fm.due ?? student.monthly_fee ?? 0);
                        const paid = Number(fm.paid || 0);
                        const state =
                          expected > 0 && paid >= expected
                            ? "paid"
                            : paid > 0
                              ? "partial"
                              : "due";
                        return (
                          <div key={fm.month} className="flex items-center justify-between gap-3 text-xs tabular-nums">
                            <span className="text-slate-600 dark:text-slate-300">
                              {formatMonthLabel(fm.month, lang)}
                            </span>
                            <span className="text-slate-500">
                              {formatINR(paid)} / {formatINR(expected)}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-full font-semibold ${
                                state === "paid"
                                  ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
                                  : state === "partial"
                                    ? "bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300"
                                    : "bg-rose-100 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300"
                              }`}
                            >
                              {state === "paid"
                                ? lang === "hi" ? "जमा" : "Paid"
                                : state === "partial"
                                  ? `${lang === "hi" ? "आंशिक" : "Partial"} · ${formatINR(Math.max(0, expected - paid))} ${lang === "hi" ? "बाकी" : "due"}`
                                  : `${lang === "hi" ? "बाकी" : "Due"} ${formatINR(expected)}`}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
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
                          <button
                            type="button"
                            onClick={() => setReceiptFor(p)}
                            className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-navy-700 dark:text-gold-400 hover:underline cursor-pointer"
                          >
                            <ReceiptText size={12} />
                            {lang === "hi" ? "रसीद देखिए" : "View Receipt"}
                          </button>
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
                  {!!student.tests?.length && (() => {
                    const agg = new Map<string, { tests: number; got: number; max: number }>();
                    for (const tst of student.tests || []) {
                      if (tst.absent) continue;
                      for (const sub of tst.subjects || []) {
                        const v = Number(subjectMark(tst, sub.name));
                        if (!Number.isFinite(v)) continue;
                        const cur = agg.get(sub.name) || { tests: 0, got: 0, max: 0 };
                        cur.tests += 1;
                        cur.got += v;
                        cur.max += Number(sub.max || 0);
                        agg.set(sub.name, cur);
                      }
                    }
                    if (agg.size === 0) return null;
                    return (
                      <div className="mb-4">
                        <div className="text-xs font-semibold text-slate-700 dark:text-slate-200 mb-2">
                          {lang === "hi" ? "विषय-वार कुल परिणाम" : "Subject-wise Totals"}
                        </div>
                        <div className="space-y-2">
                          {Array.from(agg.entries()).map(([name, a]) => {
                            const pct = a.max > 0 ? Math.round((a.got / a.max) * 100) : 0;
                            return (
                              <div key={name} className="text-xs tabular-nums">
                                <div className="flex items-center justify-between gap-3">
                                  <span className="font-medium text-slate-800 dark:text-slate-100">
                                    {name}
                                    <span className="text-slate-500 font-normal">
                                      {" "}· {a.tests} {lang === "hi" ? "टेस्ट" : "tests"}
                                    </span>
                                  </span>
                                  <span className="text-slate-600 dark:text-slate-300">
                                    {a.got} / {a.max} · <b>{pct}%</b>
                                  </span>
                                </div>
                                <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 mt-1 overflow-hidden">
                                  <div className="h-full rounded-full bg-emerald-600" style={{ width: `${Math.min(100, pct)}%` }} />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}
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
                          <button
                            type="button"
                            onClick={() => setResultFor(tst)}
                            className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-navy-700 dark:text-gold-400 hover:underline cursor-pointer"
                          >
                            <Award size={12} />
                            {lang === "hi" ? "परिणाम पत्र देखिए" : "View Result Card"}
                          </button>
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
        {/* Raseed / parinaam patra */}
        <Sheet
          open={!!receiptFor || !!resultFor}
          onClose={() => {
            setReceiptFor(null);
            setResultFor(null);
          }}
          title={
            receiptFor
              ? lang === "hi" ? "फीस रसीद" : "Fee Receipt"
              : lang === "hi" ? "परिणाम पत्र" : "Result Card"
          }
          size="md"
          footer={
            <>
              <Button
                size="sm"
                variant="secondary"
                onClick={async () => {
                  if (!docCardRef.current) return;
                  const ok = await shareElementImage(
                    docCardRef.current,
                    receiptFor ? "fees-receipt.jpg" : "result-card.jpg",
                    receiptFor
                      ? lang === "hi" ? "फीस रसीद" : "Fee Receipt"
                      : lang === "hi" ? "परिणाम पत्र" : "Result Card"
                  ).catch(() => false);
                  if (!ok && docCardRef.current)
                    await downloadElementImage(
                      docCardRef.current,
                      receiptFor ? "fees-receipt.jpg" : "result-card.jpg"
                    ).catch(() => undefined);
                }}
              >
                <Share2 size={13} /> {lang === "hi" ? "छवि साझा कीजिए" : "Share Image"}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  docCardRef.current &&
                  downloadElementImage(
                    docCardRef.current,
                    receiptFor ? "fees-receipt.jpg" : "result-card.jpg"
                  ).catch(() => undefined)
                }
              >
                <ImageDown size={13} /> {lang === "hi" ? "छवि उतारिए" : "Download Image"}
              </Button>
              <Button size="sm" onClick={() => window.print()}>
                <Printer size={13} /> {lang === "hi" ? "छापिए" : "Print"}
              </Button>
            </>
          }
        >
          <div ref={docCardRef} className="bg-white text-[#1c2b1e] border border-[#d8e2d9] rounded-xl p-5">
            <div className="flex items-center gap-3 pb-2 border-b-[2.5px] border-[#c8a23a]">
              <img src={ACADEMY_INFO.defaultLogo} alt="" className="w-12 h-12 rounded-full object-cover border-2 border-[#c8a23a] shrink-0" />
              <div>
                <div className="text-lg font-extrabold text-[#14532d] leading-tight">
                  {lang === "hi" ? ACADEMY_INFO.nameHi : ACADEMY_INFO.nameEn}
                </div>
                <div className="text-xs text-[#5f7266]">
                  {lang === "hi" ? ACADEMY_INFO.addressHi : ACADEMY_INFO.addressEn} · {ACADEMY_INFO.phone}
                </div>
              </div>
            </div>
            {receiptFor && student && (
              <div className="text-sm mt-3 space-y-1.5 tabular-nums">
                <div className="font-bold text-base">
                  {lang === "hi" ? "फीस रसीद" : "Fee Receipt"}
                  {receiptFor.receipt_no ? ` · ${receiptFor.receipt_no}` : ""}
                </div>
                {[
                  [lang === "hi" ? "विद्यार्थी" : "Student", student.name],
                  [lang === "hi" ? "बैच" : "Batch", student.batch || "—"],
                  [lang === "hi" ? "महीना" : "Month", formatMonthLabel(receiptFor.month, lang)],
                  [lang === "hi" ? "जमा तारीख़" : "Paid on", formatDate(receiptFor.paid_on, lang)],
                  [lang === "hi" ? "माध्यम" : "Method", methodLabel(receiptFor.method, lang) || "—"],
                  ...(Number(receiptFor.late_fee || 0) > 0
                    ? [[lang === "hi" ? "विलंब शुल्क" : "Late fee", formatINR(receiptFor.late_fee)]]
                    : []),
                ].map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-3 border-b border-dotted border-[#cbd5c9] py-1">
                    <span className="text-[#5f7266]">{k}</span>
                    <b>{v}</b>
                  </div>
                ))}
                <div className="flex justify-between gap-3 pt-2 text-base">
                  <span>{lang === "hi" ? "जमा रकम" : "Amount Paid"}</span>
                  <b className="text-[#14532d]">
                    {formatINR(receiptFor.amount_paid ?? receiptFor.amount ?? 0)}
                  </b>
                </div>
              </div>
            )}
            {resultFor && student && (
              <div className="text-sm mt-3 tabular-nums">
                <div className="font-bold text-base">
                  {lang === "hi" ? "परिणाम पत्र" : "Result Card"} — {resultFor.title}
                </div>
                <div className="text-xs text-[#5f7266] mt-0.5">
                  {student.name}
                  {student.batch ? ` · ${student.batch}` : ""} ·{" "}
                  {formatDate(resultFor.test_date, lang)}
                </div>
                {resultFor.absent ? (
                  <p className="mt-3 font-semibold text-rose-700">
                    {lang === "hi" ? "इस टेस्ट में अनुपस्थित रहे।" : "Absent in this test."}
                  </p>
                ) : (
                  <>
                    <table className="w-full mt-3 text-sm">
                      <thead>
                        <tr className="border-b border-[#cbd5c9] text-left text-xs text-[#5f7266]">
                          <th className="py-1.5 pr-3">{lang === "hi" ? "विषय" : "Subject"}</th>
                          <th className="py-1.5 pr-3 text-right">{lang === "hi" ? "अंक" : "Marks"}</th>
                          <th className="py-1.5 text-right">{lang === "hi" ? "पूर्णांक" : "Max"}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(resultFor.subjects || []).map((sub) => (
                          <tr key={sub.name} className="border-b border-[#eef3ee]">
                            <td className="py-1.5 pr-3 font-medium">{sub.name}</td>
                            <td className="py-1.5 pr-3 text-right font-mono">{subjectMark(resultFor, sub.name)}</td>
                            <td className="py-1.5 text-right font-mono">{sub.max}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <div className="flex justify-between gap-3 pt-2.5 text-base font-bold">
                      <span>{lang === "hi" ? "कुल अंक" : "Total"}</span>
                      <span className="text-[#14532d]">
                        {resultFor.total ?? 0} / {resultFor.max ?? 0} · {resultFor.percentage ?? 0}%
                      </span>
                    </div>
                  </>
                )}
              </div>
            )}
            <div className="mt-4 pt-2 border-t border-[#c8a23a] text-xs text-[#5f7266] text-center">
              {lang === "hi" ? ACADEMY_INFO.nameHi : ACADEMY_INFO.nameEn} · {ACADEMY_INFO.phone}
            </div>
          </div>
        </Sheet>

      </div>
    </div>
  );
};
export default PortalView;
