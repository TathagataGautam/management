import React, { useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";
import { ShieldCheck, Phone, AlertCircle, Copy, CheckCircle2 } from "lucide-react";
import { sb } from "../lib/supabase";
import { ACADEMY_INFO, formatDate, formatINR, formatMonthLabel, todayISO } from "../lib/utils";
import { Button, Card, Field, Input, TableSkeleton } from "../components/ui/Primitives";

// parent_view RPC ke library_member hisse ka aakaar
// (schema_library_member_link.sql)
interface LibraryBook {
  title?: string;
  author?: string | null;
  issue_date?: string;
  due_date?: string;
}
interface LibraryPaymentRow {
  month?: string;
  amount?: number;
  paid_on?: string;
  method?: string;
  receipt_no?: string | null;
}
interface LibraryMemberView {
  name?: string;
  seat_no?: number | null;
  fee_amount?: number | null;
  start_date?: string | null;
  month?: string;
  month_paid?: number;
  payments?: LibraryPaymentRow[];
  books?: LibraryBook[];
  fine_due?: number;
  active?: boolean;
  attendance?: {
    present?: number;
    absent?: number;
    leave?: number;
    month_present?: number;
    month_absent?: number;
    today?: string | null;
    yesterday?: string | null;
  };
  fees_months?: { month: string; expected?: number; paid?: number }[];
  notices?: { title?: string; body?: string; event_date?: string | null }[];
}

const attLabel = (st?: string | null) =>
  st === "present"
    ? "हाज़िर ✓"
    : st === "absent"
      ? "अनुपस्थित"
      : st === "leave"
        ? "छुट्टी"
        : "उपस्थिति नहीं लगी";

const LibraryDashboard: React.FC<{ m: LibraryMemberView }> = ({ m }) => {
  const baki = Math.max(Number(m.fee_amount || 0) - Number(m.month_paid || 0), 0);
  const at = m.attendance || {};
  const attTotal = Number(at.present || 0) + Number(at.absent || 0) + Number(at.leave || 0);
  const attPct = attTotal ? Math.round((Number(at.present || 0) / attTotal) * 100) : null;
  const monthLabel = m.month ? formatMonthLabel(m.month, "hi") : "";
  const today = todayISO();
  const stats: [string, string][] = [
    [formatINR(m.month_paid), `${monthLabel} जमा`],
    [baki ? formatINR(baki) : "पूरी जमा ✓", `${monthLabel} बाकी`],
    [attPct === null ? "—" : `${attPct}%`, "उपस्थिति"],
    [Number(m.fine_due) ? formatINR(m.fine_due) : "नहीं", "जुर्माना बाकी"],
  ];
  return (
    <div className="space-y-4">
      <div>
        <div className="text-base font-semibold text-slate-900 dark:text-white">{m.name}</div>
        <div className="text-xs text-slate-500">
          तथागत लाइब्रेरी
          {m.seat_no ? ` · सीट ${m.seat_no}` : ""}
          {m.start_date ? ` · शुरू ${formatDate(m.start_date, "hi")}` : ""} ·{" "}
          {m.active === false ? "अभी बंद है" : "चालू है"}
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {stats.map(([value, label]) => (
          <div
            key={label}
            className="rounded-xl bg-slate-50 dark:bg-[#12233C] px-3 py-2.5 text-center"
          >
            <div className="font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-white">
              {value}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">{label}</div>
          </div>
        ))}
      </div>
      <p className="text-xs text-slate-500">महीने की फीस {formatINR(m.fee_amount)}</p>

      <div>
        <div className="text-sm font-semibold text-slate-900 dark:text-white mb-1">उपस्थिति</div>
        <p className="text-xs text-slate-500 leading-relaxed">
          आज: {attLabel(at.today)} · कल: {attLabel(at.yesterday)}
          <br />
          इस महीने हाज़िर {Number(at.month_present || 0)} दिन · अनुपस्थित{" "}
          {Number(at.month_absent || 0)} दिन
          <br />
          कुल हाज़िर {Number(at.present || 0)} · अनुपस्थित {Number(at.absent || 0)} · छुट्टी{" "}
          {Number(at.leave || 0)}
        </p>
      </div>

      {(m.fees_months || []).length > 0 && (
        <div>
          <div className="text-sm font-semibold text-slate-900 dark:text-white mb-1">
            महीने-वार फीस
          </div>
          <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
            {(m.fees_months || []).map((f) => {
              const fb = Math.max(Number(f.expected || 0) - Number(f.paid || 0), 0);
              return (
                <div key={f.month} className="py-2 flex items-center justify-between gap-3">
                  <span className="text-sm text-slate-900 dark:text-white">
                    {formatMonthLabel(f.month, "hi")}
                  </span>
                  <span className="text-xs text-slate-500 tabular-nums">
                    जमा {formatINR(f.paid)} · {fb ? `बाकी ${formatINR(fb)}` : "पूरी जमा ✓"}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div>
        <div className="text-sm font-semibold text-slate-900 dark:text-white mb-1">
          ली हुई किताबें
        </div>
        {(m.books || []).length ? (
          <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
            {(m.books || []).map((bk, i) => {
              const overdue = !!bk.due_date && bk.due_date < today;
              return (
                <div key={i} className="py-2">
                  <div className="text-sm font-medium text-slate-900 dark:text-white">
                    {bk.title}
                  </div>
                  <div className={`text-xs tabular-nums ${overdue ? "text-rose-600 font-medium" : "text-slate-500"}`}>
                    {bk.author ? `${bk.author} · ` : ""}वापस करने की तारीख़{" "}
                    {formatDate(bk.due_date, "hi")}
                    {overdue ? " · तारीख़ निकल गई है" : ""}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-xs text-slate-500">अभी कोई किताब ली हुई नहीं है।</p>
        )}
      </div>

      {(m.payments || []).length > 0 && (
        <div>
          <div className="text-sm font-semibold text-slate-900 dark:text-white mb-1">
            फीस रसीद (हाल की जमा)
          </div>
          <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
            {(m.payments || []).map((pay, i) => (
              <div key={i} className="py-2 flex items-center justify-between gap-3">
                <span className="text-sm text-slate-900 dark:text-white tabular-nums">
                  {pay.month ? formatMonthLabel(pay.month, "hi") : ""} · {formatINR(pay.amount)}
                </span>
                <span className="text-xs text-slate-500 tabular-nums">
                  {formatDate(pay.paid_on, "hi")}
                  {pay.receipt_no ? ` · रसीद ${pay.receipt_no}` : ""}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {(m.notices || []).length > 0 && (
        <div>
          <div className="text-sm font-semibold text-slate-900 dark:text-white mb-1">सूचना</div>
          <div className="space-y-2">
            {(m.notices || []).map((n, i) => (
              <div key={i} className="text-sm">
                <div className="font-medium text-slate-900 dark:text-white">{n.title}</div>
                <div className="text-xs text-slate-500">{n.body}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

// parent_view RPC ke students hisse ka aakaar (schema.sql)
interface PortalStudentPayment {
  month?: string;
  amount_due?: number;
  amount_paid?: number;
  late_fee?: number;
  paid_on?: string;
  method?: string;
  receipt_no?: string | null;
}
interface PortalStudent {
  id: string;
  name?: string;
  batch?: string | null;
  class_name?: string | null;
  admission_no?: string | null;
  month?: string;
  month_due?: number;
  month_paid?: number;
  total_balance?: number;
  upcoming_tests?: Array<{ title?: string; test_date?: string }>;
  payments?: PortalStudentPayment[];
  attendance?: { month?: string; present?: number; absent?: number; leave?: number };
  active?: boolean;
  admission_date?: string | null;
  monthly_fee?: number;
  attendance_all?: {
    present?: number;
    absent?: number;
    leave?: number;
    today?: string | null;
    yesterday?: string | null;
  };
  tests?: Array<{
    title?: string;
    test_date?: string;
    total?: number;
    max?: number;
    percentage?: number;
    absent?: boolean;
    marks?: Record<string, unknown> | Array<Record<string, unknown>>;
    subjects?: Array<Record<string, unknown>>;
  }>;
  notices?: Array<{ title?: string; body?: string; event_date?: string | null }>;
  timetable?: Array<{
    day_of_week?: number | string;
    start_time?: string;
    end_time?: string;
    subject?: string;
    teacher?: string | null;
    note?: string | null;
  }>;
  behaviour_notes?: Array<{ note_date?: string; kind?: string; note?: string }>;
  exam_sheets?: Array<{ title?: string; note?: string | null; rows?: unknown }>;
  merit?: {
    title?: string;
    test_date?: string;
    max?: number;
    rows?: Array<{ rank?: number; name?: string; total?: number; me?: boolean }>;
    absent?: string[];
  } | null;
  library?: {
    name?: string;
    seat_no?: number | null;
    fee_amount?: number;
    month?: string;
    month_paid?: number;
    books?: LibraryBook[];
    payments?: LibraryPaymentRow[];
  } | null;
}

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

const StudentDashboard: React.FC<{ s: PortalStudent }> = ({ s }) => {
  const due = Number(s.month_due || 0);
  const paid = Number(s.month_paid || 0);
  const balance = Math.max(0, due - paid);
  const totalBalance =
    s.total_balance != null ? Math.max(0, Number(s.total_balance)) : balance;
  const monthLabel = s.month ? formatMonthLabel(s.month, "hi") : "";
  return (
    <div className="rounded-xl border border-slate-200 dark:border-[#1F2F47] p-3.5 space-y-2">
      <div>
        <div className="text-base font-semibold text-slate-900 dark:text-white">{s.name}</div>
        <div className="text-xs text-slate-500">
          {[s.batch, s.class_name, s.admission_no ? `प्रवेश संख्या ${s.admission_no}` : null]
            .filter(Boolean)
            .join(" · ")}
          {s.active === false ? " · अभी बंद है" : ""}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div className={`rounded-xl px-3 py-2.5 ${totalBalance > 0 ? "bg-amber-50 dark:bg-amber-950/40" : "bg-emerald-50 dark:bg-emerald-950/40"}`}>
          <div className="text-[11px] text-slate-500">कुल बकाया फीस</div>
          <div className="font-mono text-base font-bold tabular-nums text-slate-900 dark:text-white">
            {totalBalance > 0 ? formatINR(totalBalance) : "कोई बकाया नहीं ✓"}
          </div>
          {totalBalance > 0 && (
            <div className="text-[11px] text-slate-500">
              {monthLabel} बाकी {formatINR(balance)} समेत
            </div>
          )}
        </div>
        <div className="rounded-xl bg-slate-50 dark:bg-[#12233C] px-3 py-2.5">
          <div className="text-[11px] text-slate-500">आने वाला टेस्ट</div>
          {(s.upcoming_tests || []).length > 0 ? (
            (s.upcoming_tests || []).slice(0, 3).map((t, i) => (
              <div key={i} className="text-sm font-medium text-slate-900 dark:text-white">
                {t.title}
                <span className="block text-[11px] font-normal text-slate-500">
                  {formatDate(t.test_date, "hi")}
                </span>
              </div>
            ))
          ) : (
            <div className="text-sm text-slate-700 dark:text-slate-200">
              कोई आने वाला टेस्ट नहीं है
            </div>
          )}
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2 text-center">
        {(
          [
            [formatINR(due), `${monthLabel} कुल देय`],
            [formatINR(paid), `${monthLabel} जमा`],
            [balance ? formatINR(balance) : "पूरी जमा ✓", `${monthLabel} बाकी`],
          ] as [string, string][]
        ).map(([value, label]) => (
          <div key={label} className="rounded-xl bg-slate-50 dark:bg-[#12233C] px-2 py-2.5">
            <div className="font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-white">
              {value}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">{label}</div>
          </div>
        ))}
      </div>
      {s.attendance && (
        <p className="text-xs text-slate-500">
          इस महीने उपस्थिति: हाज़िर {Number(s.attendance.present || 0)} दिन · अनुपस्थित{" "}
          {Number(s.attendance.absent || 0)} दिन
          {Number(s.attendance.leave || 0) ? ` · छुट्टी ${s.attendance.leave} दिन` : ""}
        </p>
      )}
      {s.attendance_all && (
        <div>
          <div className="text-sm font-semibold text-slate-900 dark:text-white mb-1">
            उपस्थिति (कुल)
          </div>
          <p className="text-xs text-slate-500 leading-relaxed">
            आज: {attLabel(s.attendance_all.today)} · कल:{" "}
            {attLabel(s.attendance_all.yesterday)}
            <br />
            कुल हाज़िर {Number(s.attendance_all.present || 0)} · अनुपस्थित{" "}
            {Number(s.attendance_all.absent || 0)} · छुट्टी{" "}
            {Number(s.attendance_all.leave || 0)}
            {(() => {
              const total =
                Number(s.attendance_all.present || 0) +
                Number(s.attendance_all.absent || 0) +
                Number(s.attendance_all.leave || 0);
              return total
                ? ` · ${Math.round((Number(s.attendance_all.present || 0) / total) * 100)}%`
                : "";
            })()}
          </p>
        </div>
      )}
      {(s.tests || []).length > 0 && (
        <div>
          <div className="text-sm font-semibold text-slate-900 dark:text-white mb-1">
            टेस्ट परिणाम
          </div>
          <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
            {(s.tests || []).slice(0, 10).map((t, i) => (
              <div key={i} className="py-2 flex items-center justify-between gap-3">
                <span className="text-sm text-slate-900 dark:text-white">
                  {t.title}
                  <span className="block text-[11px] text-slate-500">
                    {formatDate(t.test_date, "hi")}
                  </span>
                </span>
                <span className="text-xs text-slate-500 tabular-nums text-right">
                  {t.absent
                    ? "अनुपस्थित"
                    : `${Number(t.total || 0)}${t.max ? `/${Number(t.max)}` : ""}${
                        t.percentage != null ? ` · ${Number(t.percentage)}%` : ""
                      }`}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
      {s.merit && (s.merit.rows || []).length > 0 && (
        <div>
          <div className="text-sm font-semibold text-slate-900 dark:text-white mb-1">
            मेधा सूची{s.merit.title ? ` — ${s.merit.title}` : ""}
          </div>
          <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
            {(s.merit.rows || []).slice(0, 10).map((r, i) => (
              <div
                key={i}
                className={`py-1.5 flex items-center justify-between gap-3 text-sm ${
                  r.me
                    ? "font-semibold text-emerald-800 dark:text-emerald-300"
                    : "text-slate-700 dark:text-slate-200"
                }`}
              >
                <span>
                  {r.rank}. {r.name}
                  {r.me ? " (आपका बच्चा)" : ""}
                </span>
                <span className="tabular-nums">{Number(r.total || 0)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
      {(s.behaviour_notes || []).length > 0 && (
        <div>
          <div className="text-sm font-semibold text-slate-900 dark:text-white mb-1">
            शिक्षक की बात
          </div>
          <div className="space-y-2">
            {(s.behaviour_notes || []).slice(0, 10).map((n, i) => (
              <div key={i} className="text-sm">
                <span className="text-slate-900 dark:text-white">{n.note}</span>
                <span className="block text-[11px] text-slate-500">
                  {formatDate(n.note_date, "hi")}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
      {(s.timetable || []).length > 0 && (
        <div>
          <div className="text-sm font-semibold text-slate-900 dark:text-white mb-1">
            समय-सारणी
          </div>
          <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
            {(s.timetable || []).map((tt, i) => (
              <div key={i} className="py-1.5 flex items-center justify-between gap-3 text-sm">
                <span className="text-slate-900 dark:text-white">
                  {
                    ["रविवार", "सोमवार", "मंगलवार", "बुधवार", "गुरुवार", "शुक्रवार", "शनिवार"][
                      Number(tt.day_of_week) % 7
                    ]
                  }{" "}
                  · {tt.subject}
                  {tt.teacher ? ` · ${tt.teacher}` : ""}
                </span>
                <span className="text-xs text-slate-500 tabular-nums">
                  {tt.start_time}
                  {tt.end_time ? `–${tt.end_time}` : ""}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
      {(s.exam_sheets || []).length > 0 && (
        <div>
          <div className="text-sm font-semibold text-slate-900 dark:text-white mb-1">
            परीक्षा तिथि-पत्रक
          </div>
          {(s.exam_sheets || []).map((e, i) => (
            <p key={i} className="text-xs text-slate-500">
              {e.title}
              {e.note ? ` — ${e.note}` : ""}
            </p>
          ))}
        </div>
      )}
      {s.library && (
        <div>
          <div className="text-sm font-semibold text-slate-900 dark:text-white mb-1">
            लाइब्रेरी
          </div>
          <p className="text-xs text-slate-500 leading-relaxed">
            {s.library.seat_no ? `सीट ${s.library.seat_no} · ` : ""}
            इस महीने जमा {formatINR(s.library.month_paid)} /{" "}
            {formatINR(s.library.fee_amount)}
            {(s.library.books || []).length
              ? ` · ली हुई किताबें: ${(s.library.books || [])
                  .map(
                    (b) =>
                      `${b.title || ""} (वापस ${formatDate(b.due_date, "hi")})`
                  )
                  .join(", ")}`
              : ""}
          </p>
        </div>
      )}
      {(s.notices || []).length > 0 && (
        <div>
          <div className="text-sm font-semibold text-slate-900 dark:text-white mb-1">
            सूचना
          </div>
          <div className="space-y-2">
            {(s.notices || []).slice(0, 5).map((n, i) => (
              <div key={i} className="text-sm">
                <div className="font-medium text-slate-900 dark:text-white">
                  {n.title}
                </div>
                <div className="text-xs text-slate-500">{n.body}</div>
              </div>
            ))}
          </div>
        </div>
      )}
      {(s.payments || []).length > 0 && (
        <div>
          <div className="text-sm font-semibold text-slate-900 dark:text-white mb-1">
            फीस रसीद (हाल की जमा)
          </div>
          <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
            {(s.payments || []).slice(0, 6).map((pay, i) => (
              <div key={i} className="py-2 flex items-center justify-between gap-3">
                <span className="text-sm text-slate-900 dark:text-white tabular-nums">
                  {pay.month ? formatMonthLabel(pay.month, "hi") : ""} ·{" "}
                  {formatINR(pay.amount_paid)}
                </span>
                <span className="text-xs text-slate-500 tabular-nums">
                  {formatDate(pay.paid_on, "hi")}
                  {pay.receipt_no ? ` · रसीद ${pay.receipt_no}` : ""}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

// Online UPI fees: family ke sab bachcho ka ek saath ya alag-alag
// hissa chun kar QR/UPI se bhugtan, phir UTR bharna. Paisa Admin
// ki pushti ke baad hi fees me judta hai — auto-confirm nahi hai.
const UpiPaymentSection: React.FC<{
  token: string;
  info: PayInfo;
  onSubmitted: () => void;
}> = ({ token, info, onSubmitted }) => {
  const students = useMemo(() => info.students || [], [info.students]);
  const upiId = (info.upi?.upi_id || "").trim();
  const upiName = (info.upi?.upi_name || "").trim() || ACADEMY_INFO.nameEn;
  const upiMobile = (info.upi?.upi_mobile || "").trim();
  const month = info.month || todayISO().slice(0, 7);
  const monthLabel = formatMonthLabel(month, "hi");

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
      }&cu=INR&tn=${encodeURIComponent(`फीस ${month}`)}`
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
        text: "कृपया कम से कम एक विद्यार्थी का हिस्सा चुनिए।",
      });
    }
    if (!/^[A-Za-z0-9]{6,30}$/.test(cleanUtr)) {
      return setMessage({
        ok: false,
        text: "कृपया UPI ऐप में दिखा सही UTR नंबर भरिए।",
      });
    }
    const mobile = payerMobile.replace(/\D/g, "").slice(-10);
    if (payerMobile.trim() && mobile.length !== 10) {
      return setMessage({ ok: false, text: "कृपया 10 अंकों का मोबाइल नंबर भरिए।" });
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
      if (!(data as { ok?: boolean })?.ok) throw new Error("अनुरोध नहीं भेजा जा सका।");
      setUtr("");
      setMessage({
        ok: true,
        text: "आपका भुगतान अनुरोध मिल गया है। अकादमी की पुष्टि के बाद फीस जमा मानी जाएगी और रसीद बनेगी।",
      });
      onSubmitted();
    } catch (err) {
      setMessage({
        ok: false,
        text:
          err instanceof Error
            ? err.message
            : "अनुरोध नहीं भेजा जा सका। कृपया अकादमी से संपर्क कीजिए।",
      });
    } finally {
      setBusy(false);
    }
  };

  const statusLabel = (r: PayRequest) =>
    r.status === "confirmed"
      ? "पुष्टि हो गई ✓"
      : r.status === "rejected"
        ? `स्वीकार नहीं हुआ${r.reject_reason ? ` — ${r.reject_reason}` : ""}`
        : "पुष्टि बाकी है";

  return (
    <div className="space-y-3 pt-1">
      <div className="text-sm font-semibold text-slate-900 dark:text-white">
        ऑनलाइन UPI से फीस जमा कीजिए
      </div>
      <p className="text-xs text-slate-500 leading-relaxed">
        {students.length > 1
          ? `परिवार का ${monthLabel} का कुल बाकी ${formatINR(info.total_due)} है। सब बच्चों की फीस एक साथ या अलग-अलग जमा कर सकते हैं — हर बच्चे का हिस्सा अलग दर्ज होगा।`
          : `${monthLabel} का कुल बाकी ${formatINR(info.total_due)} है।`}
      </p>

      {!upiId ? (
        <p className="text-xs text-slate-500">
          ऑनलाइन भुगतान अभी चालू नहीं है। कृपया अकादमी से संपर्क कीजिए: {ACADEMY_INFO.phone}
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
                      {balance > 0 ? `बाकी ${formatINR(balance)}` : "पूरी जमा ✓"}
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
                    aria-label={`${s.name} का हिस्सा`}
                  />
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-between text-sm">
            <span className="text-slate-500">कुल जमा रकम</span>
            <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-white">
              {formatINR(total)}
            </span>
          </div>

          <div className="flex flex-col items-center gap-2 py-1">
            {qrSrc && (
              <img
                src={qrSrc}
                alt="UPI QR कोड"
                className="w-44 h-44 rounded-xl border border-slate-200 bg-white p-1.5"
              />
            )}
            <div className="text-xs text-slate-500 text-center leading-relaxed">
              QR स्कैन कीजिए या UPI ID पर भुगतान कीजिए
              <br />
              <span className="font-mono font-semibold text-slate-900 dark:text-white">
                {upiId}
              </span>{" "}
              · {upiName}
              {upiMobile ? (
                <>
                  <br />
                  मोबाइल: <span className="font-mono tabular-nums">{upiMobile}</span>
                </>
              ) : null}
            </div>
            <div className="flex gap-2">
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
                <Copy size={13} /> {copied ? "UPI ID कॉपी हो गई" : "UPI ID कॉपी कीजिए"}
              </Button>
              {total > 0 && (
                <a
                  href={upiUrl}
                  className="min-h-[36px] px-3 rounded-lg bg-navy-900 text-white text-xs font-medium inline-flex items-center"
                >
                  UPI ऐप से भुगतान कीजिए
                </a>
              )}
            </div>
          </div>

          <div className="space-y-3">
            <Field label="भुगतान के बाद UTR नंबर भरिए" required>
              <Input
                value={utr}
                onChange={(e) => setUtr(e.target.value)}
                placeholder="जैसे 412345678901"
                autoCapitalize="none"
                autoCorrect="off"
                className="font-mono tabular-nums"
              />
            </Field>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="भुगतान करने वाले का नाम">
                <Input value={payerName} onChange={(e) => setPayerName(e.target.value)} />
              </Field>
              <Field label="मोबाइल नंबर">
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
            <Button type="button" size="lg" disabled={busy || total <= 0} onClick={submit} className="w-full sm:w-auto">
              {busy ? "भेजा जा रहा है…" : "UTR भेजिए"}
            </Button>
            <p className="text-[11px] text-slate-500 leading-relaxed">
              UTR भेजने से फीस तुरंत जमा नहीं मानी जाएगी। अकादमी भुगतान देखकर पुष्टि करेगी, तभी
              रसीद बनेगी।
            </p>
          </div>
        </>
      )}

      {(info.requests || []).length > 0 && (
        <div>
          <div className="text-sm font-semibold text-slate-900 dark:text-white mb-1">
            भेजे गए भुगतान अनुरोध
          </div>
          <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
            {(info.requests || []).map((r) => (
              <div key={r.id} className="py-2 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm text-slate-900 dark:text-white tabular-nums">
                    {r.month ? formatMonthLabel(r.month, "hi") : ""} · {formatINR(r.amount)}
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
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [kind, setKind] = useState<"parent" | "employee" | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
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
        const pData = pRes.data as Record<string, unknown> | null;
        if (pData?.ok && !pRes.error) {
          if (alive) {
            setData(pData);
            setKind("parent");
          }
          loadPayInfo();
          return;
        }
        const eRes = await sb.rpc("employee_view", { p_token: token });
        const eData = eRes.data as Record<string, unknown> | null;
        if (eData?.ok && !eRes.error) {
          if (alive) {
            setData(eData);
            setKind("employee");
          }
          return;
        }
        throw new Error(
          (typeof pData?.error === "string" && pData.error) ||
            "यह लिंक सही नहीं है या इसका समय पूरा हो गया है। कृपया अकादमी से नया लिंक माँग लीजिए।"
        );
      } catch (err) {
        if (alive)
          setError(
            err instanceof Error && err.message.includes("लिंक")
              ? err.message
              : "जानकारी नहीं खुल सकी। कृपया कुछ देर बाद फिर प्रयास कीजिए।"
          );
      } finally {
        if (alive) setLoading(false);
      }
    };
    load();
    return () => {
      alive = false;
    };
  }, [token]);

  const libraryMember = (data?.library_member as LibraryMemberView | null) || null;
  const portalStudents = (
    Array.isArray(data?.students) ? (data.students as PortalStudent[]) : []
  ).filter((s) => s && s.id);
  const hasStudents = portalStudents.length > 0;

  return (
    <div className="min-h-dvh bg-[#F4F6FA] dark:bg-[#09111E] py-8 px-4">
      <div className="max-w-lg mx-auto space-y-4">
        <div className="bg-navy-900 text-white rounded-2xl p-5 flex items-center gap-3.5">
          <img src={ACADEMY_INFO.defaultLogo} alt="अकादमी का चिह्न" className="w-12 h-12 rounded-xl object-cover ring-2 ring-gold-500/50 bg-white" />
          <div>
            <div className="font-display text-lg font-bold">{ACADEMY_INFO.nameHi}</div>
            <div className="text-xs text-gold-300">
              {kind === "employee"
                ? "कर्मचारी विवरण"
                : libraryMember && !hasStudents
                  ? "तथागत लाइब्रेरी"
                  : "अभिभावक और विद्यार्थी जानकारी"}
            </div>
          </div>
        </div>

        <Card>
          {loading ? (
            <TableSkeleton rows={5} />
          ) : error ? (
            <div className="flex items-start gap-2.5 text-sm text-rose-700 py-4">
              <AlertCircle size={18} className="shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold">{error}</div>
                <p className="text-xs text-slate-500 mt-1">कृपया अकादमी से संपर्क कीजिए: {ACADEMY_INFO.phone}</p>
              </div>
            </div>
          ) : (
            <div className="space-y-3 text-sm">
              <div className="flex items-center gap-1.5 text-xs text-emerald-700 font-medium">
                <ShieldCheck size={14} />{" "}
                {kind === "employee"
                  ? "सत्यापित विवरण"
                  : "सत्यापित जानकारी"}
              </div>
              {portalStudents.map((s) => (
                <StudentDashboard key={s.id} s={s} />
              ))}
              {kind === "parent" && payInfo && (payInfo.students || []).length > 0 && (
                <UpiPaymentSection token={token} info={payInfo} onSubmitted={loadPayInfo} />
              )}
              {libraryMember && <LibraryDashboard m={libraryMember} />}
              {!libraryMember &&
                !hasStudents &&
                Object.entries(data || {}).slice(0, 12).map(([k, v]) => {
                if (v === null || v === undefined || typeof v === "object") return null;
                return (
                  <div key={k} className="flex justify-between py-2 border-b border-slate-100 dark:border-[#1A2940]">
                    <span className="text-slate-500 capitalize">{k.replace(/_/g, " ")}</span>
                    <span className="font-medium font-mono tabular-nums">
                      {k.includes("amount") || k.includes("fee") || k.includes("salary")
                        ? formatINR(Number(v))
                        : String(v)}
                    </span>
                  </div>
                );
                })}
            </div>
          )}
        </Card>

        <div className="text-center text-xs text-slate-500 flex items-center justify-center gap-2">
          <Phone size={12} /> सहायता: {ACADEMY_INFO.phone} · {ACADEMY_INFO.website}
        </div>
      </div>
    </div>
  );
};
export default PortalView;
