import React, { useEffect, useState } from "react";
import { ShieldCheck, Phone, AlertCircle } from "lucide-react";
import { sb } from "../lib/supabase";
import { ACADEMY_INFO, formatDate, formatINR, formatMonthLabel, todayISO } from "../lib/utils";
import { Card, TableSkeleton } from "../components/ui/Primitives";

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

export const PortalView: React.FC<{ token: string }> = ({ token }) => {
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [kind, setKind] = useState<"parent" | "employee" | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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
            "This portal link is invalid or has expired."
        );
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : "Could not load portal.");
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
  const hasStudents = Array.isArray(data?.students) && (data.students as unknown[]).length > 0;

  return (
    <div className="min-h-dvh bg-[#F4F6FA] dark:bg-[#09111E] py-8 px-4">
      <div className="max-w-lg mx-auto space-y-4">
        <div className="bg-navy-900 text-white rounded-2xl p-5 flex items-center gap-3.5">
          <img src={ACADEMY_INFO.defaultLogo} alt="Logo" className="w-12 h-12 rounded-xl object-cover ring-2 ring-gold-500/50 bg-white" />
          <div>
            <div className="font-display text-lg font-bold">{ACADEMY_INFO.nameEn}</div>
            <div className="text-xs text-gold-300">
              {kind === "employee"
                ? "Employee Statement Portal"
                : libraryMember && !hasStudents
                  ? "तथागत लाइब्रेरी"
                  : "Parent & Student Portal"}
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
                <p className="text-xs text-slate-500 mt-1">Please contact the academy: {ACADEMY_INFO.phone}</p>
              </div>
            </div>
          ) : (
            <div className="space-y-3 text-sm">
              <div className="flex items-center gap-1.5 text-xs text-emerald-700 font-medium">
                <ShieldCheck size={14} /> Verified read-only statement
              </div>
              {libraryMember && <LibraryDashboard m={libraryMember} />}
              {!libraryMember &&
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
          <Phone size={12} /> Helpline: {ACADEMY_INFO.phone} · {ACADEMY_INFO.website}
        </div>
      </div>
    </div>
  );
};
export default PortalView;
