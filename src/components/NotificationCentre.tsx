import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Bell,
  BookX,
  Cake,
  CalendarClock,
  Library,
  MessageSquareText,
  Smartphone,
  UserRoundSearch,
  X,
} from "lucide-react";
import { sb } from "../lib/supabase";
import { useAppData } from "../lib/appContext";
import { useI18n } from "../lib/i18n";
import { formatINR, monthISO, todayISO } from "../lib/utils";
import type { AppRoute } from "../lib/types";

// ------------------------------------------------------------------
// Notification centre (ghanti): jin kaamon par dhyaan chahiye, woh
// ek jagah — kisat (due/overdue), online payment pushti, library
// overdue (pustak + fees), khuli poochhtaachh, janmadin (aaj/kal),
// pending SMS. Har pankti par tap karne se wahi screen khulti hai.
// Bhoomika ke hisab se: fees wale item Manager/Teacher ko, SMS
// Manager ko, library unhe jinhe library adhikar hai.
// ------------------------------------------------------------------

interface NoticeItem {
  key: string;
  icon: React.FC<{ size?: number; className?: string }>;
  tone: string;
  label: string;
  detail?: string;
  count: number;
  route: AppRoute;
}

interface NoticeCounts {
  instalmentDue: number;
  instalmentOverdue: number;
  instalmentAmount: number;
  onlinePending: number;
  overdueBooks: number;
  libraryFeePending: number;
  openEnquiries: number;
  enquiryFollowUpDue: number;
  pendingSms: number;
}

const EMPTY: NoticeCounts = {
  instalmentDue: 0,
  instalmentOverdue: 0,
  instalmentAmount: 0,
  onlinePending: 0,
  overdueBooks: 0,
  libraryFeePending: 0,
  openEnquiries: 0,
  enquiryFollowUpDue: 0,
  pendingSms: 0,
};

const addDaysISO = (days: number): string => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toLocaleDateString("en-CA");
};

export const NotificationCentre: React.FC<{
  onNavigate: (route: AppRoute) => void;
}> = ({ onNavigate }) => {
  const { students, teachers, staff, profile, isManager, hasRight } =
    useAppData();
  const { lang } = useI18n();
  const hi = lang === "hi";
  const L = useCallback(
    (en: string, hiText: string) => (hi ? hiText : en),
    [hi]
  );

  const [open, setOpen] = useState(false);
  const [counts, setCounts] = useState<NoticeCounts>(EMPTY);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadedOnce, setLoadedOnce] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  const canFees = isManager || profile?.role === "teacher";
  const canLibrary = hasRight("library_manage") || hasRight("library_attendance");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const today = todayISO();
    const in7 = addDaysISO(7);
    const curMonth = monthISO(0);
    try {
      const [instRes, onlineRes, bookRes, memberRes, libPayRes, enqRes, smsRes] =
        await Promise.all([
          canFees
            ? sb
                .from("fee_installments")
                .select("amount,paid_amount,due_date,status")
                .eq("status", "pending")
                .lte("due_date", in7)
                .is("deleted_at", null)
                .limit(500)
            : Promise.resolve({ data: [], error: null }),
          canFees
            ? sb
                .from("online_payment_requests")
                .select("id", { count: "exact", head: true })
                .eq("status", "pending")
                .is("deleted_at", null)
            : Promise.resolve({ data: null, count: 0, error: null }),
          canLibrary
            ? sb
                .from("book_issues")
                .select("id", { count: "exact", head: true })
                .eq("status", "issued")
                .lt("due_date", today)
                .is("deleted_at", null)
            : Promise.resolve({ data: null, count: 0, error: null }),
          canLibrary
            ? sb
                .from("library_members")
                .select("id")
                .eq("active", true)
                .is("deleted_at", null)
                .limit(1000)
            : Promise.resolve({ data: [], error: null }),
          canLibrary
            ? sb
                .from("library_payments")
                .select("member_id")
                .eq("month", curMonth)
                .is("deleted_at", null)
                .limit(1000)
            : Promise.resolve({ data: [], error: null }),
          sb
            .from("enquiries")
            .select("follow_up_date,status")
            .in("status", ["new", "contacted", "visit", "visited"])
            .is("deleted_at", null)
            .limit(500),
          isManager
            ? sb
                .from("sms_queue")
                .select("id", { count: "exact", head: true })
                .in("status", ["pending", "sending"])
            : Promise.resolve({ data: null, count: 0, error: null }),
        ]);

      const firstError =
        instRes.error ||
        onlineRes.error ||
        bookRes.error ||
        enqRes.error ||
        smsRes.error;
      // Library fees ki ganana sahayak hai; uski galti se poora
      // centre band nahi hoga, par mukhya galti dikhegi.
      if (firstError) throw firstError;

      const instalments = (
        (instRes.data || []) as Array<{
          amount: number;
          paid_amount: number | null;
          due_date: string;
        }>
      ).filter((r) => Number(r.paid_amount || 0) < Number(r.amount || 0));

      const paidMemberIds = new Set(
        ((libPayRes.data || []) as Array<{ member_id: string }>).map(
          (r) => r.member_id
        )
      );
      const libraryFeePending = memberRes.error
        ? 0
        : ((memberRes.data || []) as Array<{ id: string }>).filter(
            (m) => !paidMemberIds.has(m.id)
          ).length;

      const enquiries = (enqRes.data || []) as Array<{
        follow_up_date: string | null;
      }>;

      setCounts({
        instalmentDue: instalments.length,
        instalmentOverdue: instalments.filter((r) => r.due_date < today)
          .length,
        instalmentAmount: instalments.reduce(
          (s, r) => s + Math.max(0, Number(r.amount || 0) - Number(r.paid_amount || 0)),
          0
        ),
        onlinePending: onlineRes.count || 0,
        overdueBooks: bookRes.count || 0,
        libraryFeePending,
        openEnquiries: enquiries.length,
        enquiryFollowUpDue: enquiries.filter(
          (e) => e.follow_up_date && e.follow_up_date <= today
        ).length,
        pendingSms: smsRes.count || 0,
      });
      setLoadedOnce(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [canFees, canLibrary, isManager]);

  // Ghanti par sankhya dikhe, isliye pehle ek baar gin liya jata hai;
  // kholne par phir taza ganana hoti hai.
  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!open) return;
    load();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node))
        setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onClick);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onClick);
    };
  }, [open, load]);

  const birthdays = useMemo(() => {
    const now = new Date();
    const md = (d: Date) =>
      `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const tmr = new Date(now);
    tmr.setDate(tmr.getDate() + 1);
    const todayMD = md(now);
    const tmrMD = md(tmr);
    const names: string[] = [];
    let todayCount = 0;
    const scan = (list: Array<{ name: string; dob?: string | null; active: boolean }>) => {
      list.forEach((p) => {
        if (!p.active || !p.dob || p.dob.length < 10) return;
        const dobMD = p.dob.slice(5, 10);
        if (dobMD === todayMD) {
          todayCount++;
          names.push(p.name);
        } else if (dobMD === tmrMD) {
          names.push(p.name);
        }
      });
    };
    scan(students);
    scan(teachers);
    scan(staff);
    return { total: names.length, todayCount, names };
  }, [students, teachers, staff]);

  const items: NoticeItem[] = [
    ...(canFees
      ? [
          {
            key: "instalments",
            icon: CalendarClock,
            tone: "text-amber-600 dark:text-amber-400",
            label: L("Instalments due (next 7 days)", "किस्तें देय हैं (अगले 7 दिन)"),
            detail:
              counts.instalmentOverdue > 0
                ? L(
                    `${counts.instalmentOverdue} overdue · ${formatINR(counts.instalmentAmount)} in all`,
                    `${counts.instalmentOverdue} विलंबित · कुल ${formatINR(counts.instalmentAmount)}`
                  )
                : counts.instalmentDue > 0
                  ? formatINR(counts.instalmentAmount)
                  : undefined,
            count: counts.instalmentDue,
            route: { id: "fees" as const, sub: "defaulters" },
          },
          {
            key: "online",
            icon: Smartphone,
            tone: "text-amber-600 dark:text-amber-400",
            label: L("Online payments to confirm", "ऑनलाइन भुगतान की पुष्टि बाकी है"),
            count: counts.onlinePending,
            route: { id: "fees" as const, sub: "online" },
          },
        ]
      : []),
    ...(canLibrary
      ? [
          {
            key: "books",
            icon: BookX,
            tone: "text-rose-600 dark:text-rose-400",
            label: L("Overdue library books", "लाइब्रेरी की विलंबित पुस्तकें"),
            count: counts.overdueBooks,
            route: { id: "library" as const, sub: "issues" },
          },
          {
            key: "library-fees",
            icon: Library,
            tone: "text-navy-700 dark:text-gold-400",
            label: L(
              "Library fees not paid this month",
              "इस माह लाइब्रेरी फीस बाकी है"
            ),
            count: counts.libraryFeePending,
            route: { id: "library" as const, sub: "members" },
          },
        ]
      : []),
    {
      key: "enquiries",
      icon: UserRoundSearch,
      tone: "text-navy-700 dark:text-gold-400",
      label: L("Open admission enquiries", "खुली प्रवेश पूछताछ"),
      detail:
        counts.enquiryFollowUpDue > 0
          ? L(
              `${counts.enquiryFollowUpDue} follow-up due today or earlier`,
              `${counts.enquiryFollowUpDue} का आज या पहले संपर्क करना था`
            )
          : undefined,
      count: counts.openEnquiries,
      route: { id: "operations", sub: "enquiries" },
    },
    {
      key: "birthdays",
      icon: Cake,
      tone: "text-emerald-600 dark:text-emerald-400",
      label: L("Birthdays today / tomorrow", "जन्मदिन आज / कल"),
      detail:
        birthdays.total > 0
          ? `${birthdays.names.slice(0, 3).join(", ")}${birthdays.names.length > 3 ? "…" : ""} · ${L(
              `${birthdays.todayCount} today`,
              `${birthdays.todayCount} आज`
            )}`
          : undefined,
      count: birthdays.total,
      route: { id: "dashboard" },
    },
    ...(isManager
      ? [
          {
            key: "sms",
            icon: MessageSquareText,
            tone: "text-amber-600 dark:text-amber-400",
            label: L("SMS waiting to be sent", "भेजे जाने की प्रतीक्षा में SMS"),
            count: counts.pendingSms,
            route: { id: "settings" as const, sub: "sms" },
          },
        ]
      : []),
  ];

  const total = items.reduce((s, i) => s + i.count, 0);
  const activeItems = items.filter((i) => i.count > 0);

  return (
    <div className="relative" ref={wrapRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={L("Notifications", "सूचनाएँ")}
        aria-expanded={open}
        className="relative min-h-[38px] min-w-[38px] rounded-lg flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
      >
        <Bell size={18} />
        {total > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
            {total > 99 ? "99+" : total}
          </span>
        )}
      </button>

      {open && (
        <div className="fixed inset-x-3 top-[60px] sm:absolute sm:inset-x-auto sm:right-0 sm:top-auto sm:mt-1.5 sm:w-[360px] rounded-xl bg-white dark:bg-[#101B2E] border border-slate-200 dark:border-[#1F2F47] shadow-xl z-40 overflow-hidden">
          <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-100 dark:border-[#1F2F47]">
            <div className="text-sm font-semibold text-slate-900 dark:text-white">
              {L("Needs attention", "ध्यान देने योग्य")}
              {total > 0 && (
                <span className="ml-2 text-xs font-medium text-slate-500 tabular-nums">
                  {total}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label={L("Close", "बंद करें")}
              className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>

          <div className="max-h-[65dvh] overflow-y-auto divide-y divide-slate-100 dark:divide-[#1A2940]">
            {error && (
              <div className="px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
                {L(
                  "Could not load notifications: ",
                  "सूचनाएँ लोड नहीं हो सकीं: "
                )}
                {error}
                <button
                  type="button"
                  onClick={load}
                  className="ml-2 font-semibold underline cursor-pointer"
                >
                  {L("Retry", "पुनः प्रयास करें")}
                </button>
              </div>
            )}
            {!error && loading && !loadedOnce && (
              <div className="px-4 py-6 text-center text-sm text-slate-500">
                {L("Loading…", "लोड हो रहा है…")}
              </div>
            )}
            {!error && loadedOnce && activeItems.length === 0 && (
              <div className="px-4 py-6 text-center text-sm text-slate-500">
                {L(
                  "Nothing needs attention right now.",
                  "अभी किसी काम पर ध्यान देने की आवश्यकता नहीं है।"
                )}
              </div>
            )}
            {activeItems.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onNavigate(item.route);
                  }}
                  className="w-full px-4 py-3 flex items-center gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/70 cursor-pointer"
                >
                  <Icon size={17} className={`shrink-0 ${item.tone}`} />
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm text-slate-800 dark:text-slate-100">
                      {item.label}
                    </span>
                    {item.detail && (
                      <span className="block text-[11px] text-slate-500 dark:text-slate-400 truncate tabular-nums">
                        {item.detail}
                      </span>
                    )}
                  </span>
                  <span className="font-mono text-sm font-semibold text-slate-900 dark:text-white tabular-nums shrink-0">
                    {item.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
