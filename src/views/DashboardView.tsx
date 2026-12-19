import React, { useEffect, useMemo, useState } from "react";
import {
  GraduationCap,
  CalendarCheck,
  Wallet,
  Users,
  Plus,
  Library,
  ArrowRight,
  Clock,
  Cake,
  BookX,
  AlertTriangle,
  Smartphone,
  CalendarClock,
  MessageSquareText,
} from "lucide-react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  AreaChart,
  Area,
} from "recharts";
import { sb } from "../lib/supabase";
import { swrFetch } from "../lib/cache";
import { useAppData } from "../lib/appContext";
import { useI18n } from "../lib/i18n";
import {
  formatINR,
  formatMonthLabel,
  monthISO,
  todayISO,
} from "../lib/utils";
import type { ActivityLog, AppRoute } from "../lib/types";
import {
  Button,
  Card,
  EmptyState,
  SectionHeader,
  StatCard,
  TableSkeleton,
  useToast,
} from "../components/ui/Primitives";
import EmployeeDashboardView from "./EmployeeDashboardView";

// Janmadin SMS template: Settings se app_settings.birthday_sms_template
// me badla ja sakta hai. {naam} ki jagah poora naam, jaise likha hai,
// waisa hi jata hai. Automatic SMS nahi — sirf button dabane par.
const DEFAULT_BIRTHDAY_TEMPLATE =
  "प्रिय {naam}, जन्मदिन की हार्दिक शुभकामनाएँ! -तथागत PSC Academy";
const SMS_CHAR_LIMIT = 70; // ek Unicode SMS = 70 akshar

interface BirthdayEntry {
  key: string;
  kind: "student" | "teacher" | "staff";
  id: string;
  name: string;
  mobile: string;
  when: "today" | "tomorrow";
  roleLabel: string;
}

interface DashData {
  todayAtt: Array<{ student_id: string; status: string }>;
  monthFees: Array<{ student_id: string; amount_paid: number; month: string }>;
  recentFees: Array<{ month: string; amount_paid: number }>;
  weekAtt: Array<{ date: string; status: string }>;
  overdueBooks: number;
  pendingOnline: number;
  openEnquiries: number;
  instalmentDue: number;
  instalmentOverdue: number;
  pendingSms: number;
  recentLogs: ActivityLog[];
}

export const DashboardView: React.FC<{
  onNavigate: (route: AppRoute) => void;
}> = ({ onNavigate }) => {
  const {
    students,
    batches,
    teachers,
    staff,
    profile,
    isManager,
    canCollectTotal,
    hasRight,
    settings,
  } = useAppData();
  const { lang, t } = useI18n();
  const { toast } = useToast();
  const [data, setData] = useState<DashData | null>(null);
  const [loading, setLoading] = useState(true);
  // Aaj jinhe janmadin SMS queue me ja chuka hai (dedupe_key), aur
  // jis ka SMS abhi bheja ja raha hai.
  const [sentBirthdayKeys, setSentBirthdayKeys] = useState<Set<string>>(
    () => new Set()
  );
  const [sendingBirthdayKey, setSendingBirthdayKey] = useState<string | null>(
    null
  );

  const curMonth = monthISO(0);
  const today = todayISO();
  const sixMonthsAgo = `${monthISO(-5)}-01`;

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const res = await swrFetch<DashData>(
          `dash:${profile?.id}:${curMonth}:${today}`,
          async () => {
            const sevenDaysAgo = new Date();
            sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 6);
            const sevenStr = sevenDaysAgo.toLocaleDateString("en-CA");

            const [attRes, feeRes, weekRes, bookRes, onlineRes, enqRes, logRes, instRes, smsRes] =
              await Promise.all([
                sb
                  .from("attendance")
                  .select("student_id,status")
                  .eq("date", today)
                  .is("deleted_at", null),
                sb
                  .from("fees_payments")
                  .select("student_id,amount_paid,month")
                  .gte("month", sixMonthsAgo.slice(0, 7))
                  .is("deleted_at", null),
                sb
                  .from("attendance")
                  .select("date,status")
                  .gte("date", sevenStr)
                  .is("deleted_at", null),
                sb
                  .from("book_issues")
                  .select("id", { count: "exact", head: true })
                  .eq("status", "issued")
                  .lt("due_date", today)
                  .is("deleted_at", null),
                sb
                  .from("online_payment_requests")
                  .select("id", { count: "exact", head: true })
                  .eq("status", "pending")
                  .is("deleted_at", null),
                sb
                  .from("enquiries")
                  .select("id", { count: "exact", head: true })
                  .in("status", ["new", "contacted", "visit", "visited"])
                  .is("deleted_at", null),
                sb
                  .from("activity_log")
                  .select("id,actor_name,action,table_name,description,created_at")
                  .order("created_at", { ascending: false })
                  .limit(6),
                sb
                  .from("fee_installments")
                  .select("amount,paid_amount,due_date")
                  .eq("status", "pending")
                  .lte(
                    "due_date",
                    new Date(Date.now() + 7 * 86400000).toLocaleDateString("en-CA")
                  )
                  .is("deleted_at", null)
                  .limit(500),
                sb
                  .from("sms_queue")
                  .select("id", { count: "exact", head: true })
                  .in("status", ["pending", "sending"]),
              ]);

            const allFees = (feeRes.data || []) as Array<{
              student_id: string;
              amount_paid: number;
              month: string;
            }>;

            return {
              todayAtt: (attRes.data || []) as Array<{ student_id: string; status: string }>,
              monthFees: allFees.filter((f) => (f.month || "").slice(0, 7) === curMonth),
              recentFees: allFees,
              weekAtt: (weekRes.data || []) as Array<{ date: string; status: string }>,
              overdueBooks: bookRes.count || 0,
              pendingOnline: onlineRes.count || 0,
              openEnquiries: enqRes.count || 0,
              instalmentDue: (
                (instRes.data || []) as Array<{
                  amount: number;
                  paid_amount: number | null;
                  due_date: string;
                }>
              ).filter((r) => Number(r.paid_amount || 0) < Number(r.amount || 0))
                .length,
              instalmentOverdue: (
                (instRes.data || []) as Array<{
                  amount: number;
                  paid_amount: number | null;
                  due_date: string;
                }>
              ).filter(
                (r) =>
                  Number(r.paid_amount || 0) < Number(r.amount || 0) &&
                  r.due_date < today
              ).length,
              pendingSms: smsRes.count || 0,
              recentLogs: (logRes.data || []) as ActivityLog[],
            };
          },
          { maxAgeMs: 60_000 }
        );
        if (active) setData(res);
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [profile?.id, curMonth, today, sixMonthsAgo]);

  const activeStudents = useMemo(() => students.filter((s) => s.active), [students]);
  const activeTeachers = useMemo(() => teachers.filter((t) => t.active), [teachers]);
  const activeStaff = useMemo(() => staff.filter((s) => s.active), [staff]);
  const activeBatches = useMemo(() => batches.filter((b) => b.active), [batches]);

  const presentToday = data?.todayAtt.filter((a) => a.status === "present").length || 0;
  const absentToday = data?.todayAtt.filter((a) => a.status === "absent").length || 0;
  const attTotal = data?.todayAtt.length || 0;
  const attPct = attTotal > 0 ? Math.round((presentToday / attTotal) * 100) : 0;

  const collectedMonth = (data?.monthFees || []).reduce(
    (s, f) => s + Number(f.amount_paid || 0),
    0
  );

  const expectedMonth = useMemo(() => {
    const batchFeeMap = new Map<string, number>();
    activeBatches.forEach((b) =>
      batchFeeMap.set(b.id, Number(b.monthly_fee ?? b.fee_amount ?? 0))
    );
    return activeStudents.reduce((sum, s) => {
      const base = Number(s.fee_amount ?? (s.batch_id ? batchFeeMap.get(s.batch_id) : 0) ?? 0);
      const disc = Number(s.discount || 0);
      return sum + Math.max(0, base - disc);
    }, 0);
  }, [activeStudents, activeBatches]);

  const pendingMonth = Math.max(0, expectedMonth - collectedMonth);

  const feeChartData = useMemo(() => {
    const months = [-5, -4, -3, -2, -1, 0].map((o) => monthISO(o));
    const map = new Map<string, number>();
    months.forEach((m) => map.set(m, 0));
    (data?.recentFees || []).forEach((f) => {
      const ym = (f.month || "").slice(0, 7);
      if (map.has(ym)) map.set(ym, (map.get(ym) || 0) + Number(f.amount_paid || 0));
    });
    return months.map((m) => ({
      month: formatMonthLabel(m, lang).replace(/\s\d{4}$/, ""),
      amount: Math.round(map.get(m) || 0),
    }));
  }, [data?.recentFees, lang]);

  const attChartData = useMemo(() => {
    const days: string[] = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      days.push(d.toLocaleDateString("en-CA"));
    }
    const grouped = new Map<string, { p: number; total: number }>();
    days.forEach((d) => grouped.set(d, { p: 0, total: 0 }));
    (data?.weekAtt || []).forEach((a) => {
      const g = grouped.get(a.date);
      if (g) {
        g.total++;
        if (a.status === "present") g.p++;
      }
    });
    return days.map((d) => {
      const g = grouped.get(d)!;
      const pct = g.total > 0 ? Math.round((g.p / g.total) * 100) : 0;
      const dt = new Date(`${d}T00:00:00`);
      return {
        day: dt.toLocaleDateString(lang === "hi" ? "hi-IN" : "en-IN", {
          weekday: "short",
        }),
        pct,
        present: g.p,
      };
    });
  }, [data?.weekAtt, lang]);

  const batchProgress = useMemo(() => {
    const paidByStudent = new Map<string, number>();
    (data?.monthFees || []).forEach((f) => {
      paidByStudent.set(
        f.student_id,
        (paidByStudent.get(f.student_id) || 0) + Number(f.amount_paid || 0)
      );
    });
    return activeBatches
      .map((b) => {
        const list = activeStudents.filter((s) => s.batch_id === b.id);
        const batchFee = Number(b.monthly_fee ?? b.fee_amount ?? 0);
        const target = list.reduce(
          (sum, s) => sum + Math.max(0, Number(s.fee_amount ?? batchFee) - Number(s.discount || 0)),
          0
        );
        const paid = list.reduce((sum, s) => sum + (paidByStudent.get(s.id) || 0), 0);
        const pct = target > 0 ? Math.min(100, Math.round((paid / target) * 100)) : 0;
        return { id: b.id, name: b.name, count: list.length, target, paid, pct };
      })
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);
  }, [activeBatches, activeStudents, data?.monthFees]);

  // Aaj/kal ke janmadin — student, teacher aur staff, teeno.
  const birthdays = useMemo<BirthdayEntry[]>(() => {
    const now = new Date();
    const todayMD = `${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const tmr = new Date(now);
    tmr.setDate(tmr.getDate() + 1);
    const tmrMD = `${String(tmr.getMonth() + 1).padStart(2, "0")}-${String(tmr.getDate()).padStart(2, "0")}`;
    const whenOf = (dob?: string | null): "today" | "tomorrow" | null => {
      if (!dob || dob.length < 10) return null;
      const md = dob.slice(5, 10);
      if (md === todayMD) return "today";
      if (md === tmrMD) return "tomorrow";
      return null;
    };
    const list: BirthdayEntry[] = [];
    activeStudents.forEach((s) => {
      const when = whenOf(s.dob);
      if (!when) return;
      list.push({
        key: `student-${s.id}`,
        kind: "student",
        id: s.id,
        name: s.name,
        mobile: (s.father_mobile || s.mother_mobile || s.mobile || "").trim(),
        when,
        roleLabel: lang === "hi" ? "विद्यार्थी" : "Student",
      });
    });
    activeTeachers.forEach((tc) => {
      const when = whenOf(tc.dob);
      if (!when) return;
      list.push({
        key: `teacher-${tc.id}`,
        kind: "teacher",
        id: tc.id,
        name: tc.name,
        mobile: (tc.mobile || "").trim(),
        when,
        roleLabel: lang === "hi" ? "शिक्षक" : "Teacher",
      });
    });
    activeStaff.forEach((st) => {
      const when = whenOf(st.dob);
      if (!when) return;
      list.push({
        key: `staff-${st.id}`,
        kind: "staff",
        id: st.id,
        name: st.name,
        mobile: (st.mobile || "").trim(),
        when,
        roleLabel: lang === "hi" ? "स्टाफ" : "Staff",
      });
    });
    // Aaj wale pehle, phir kal wale.
    return list.sort((a, b) =>
      a.when === b.when
        ? a.name.localeCompare(b.name)
        : a.when === "today"
          ? -1
          : 1
    );
  }, [activeStudents, activeTeachers, activeStaff, lang]);

  const birthdayTemplate =
    (settings.birthday_sms_template || "").trim() || DEFAULT_BIRTHDAY_TEMPLATE;
  const birthdayMessage = (name: string) =>
    birthdayTemplate.split("{naam}").join(name);
  const birthdayDedupeKey = (b: BirthdayEntry) =>
    `birthday-${b.kind}-${b.id}-${today}`;

  // Aaj pehle se queue me gaya janmadin SMS: button "भेज दी गई" dikhe,
  // dobara na jaye. (Asli rok sms_queue ke dedupe unique index se hai.)
  useEffect(() => {
    let active = true;
    (async () => {
      const { data: rows, error } = await sb
        .from("sms_queue")
        .select("dedupe_key")
        .eq("kind", "birthday")
        .like("dedupe_key", `birthday-%-${today}`)
        .in("status", ["pending", "sent"]);
      if (!active || error || !rows) return;
      setSentBirthdayKeys(
        new Set(
          (rows as Array<{ dedupe_key: string | null }>)
            .map((r) => r.dedupe_key)
            .filter((k): k is string => Boolean(k))
        )
      );
    })();
    return () => {
      active = false;
    };
  }, [today]);

  // Sirf button dabane par SMS queue me jata hai — automatic kabhi nahi.
  const sendBirthdaySms = async (b: BirthdayEntry) => {
    if (!isManager) return;
    const dedupeKey = birthdayDedupeKey(b);
    if (sendingBirthdayKey || sentBirthdayKeys.has(dedupeKey)) return;
    if (!b.mobile) {
      toast(
        lang === "hi"
          ? `${b.name} का मोबाइल नंबर नहीं है, SMS नहीं जा सकता।`
          : `No mobile number for ${b.name}; SMS cannot be sent.`,
        { tone: "error" }
      );
      return;
    }
    setSendingBirthdayKey(dedupeKey);
    try {
      const { error } = await sb.from("sms_queue").insert({
        kind: "birthday",
        student_id: b.kind === "student" ? b.id : null,
        teacher_id: b.kind === "teacher" ? b.id : null,
        staff_id: b.kind === "staff" ? b.id : null,
        mobile: b.mobile,
        message: birthdayMessage(b.name),
        month: today.slice(0, 7),
        dedupe_key: dedupeKey,
        status: "pending",
        created_by: profile?.id || null,
      });
      if (error && error.code !== "23505") throw error;
      setSentBirthdayKeys((prev) => new Set(prev).add(dedupeKey));
      toast(
        error
          ? lang === "hi"
            ? `${b.name} को आज की शुभकामना पहले से जा चुकी है।`
            : `Birthday wish for ${b.name} was already sent today.`
          : lang === "hi"
            ? `🎂 ${b.name} की शुभकामना SMS कतार में डाल दी गई है।`
            : `🎂 Birthday SMS for ${b.name} added to the SMS queue.`,
        { tone: "success" }
      );
    } catch (err) {
      toast(
        lang === "hi"
          ? `शुभकामना SMS नहीं जा सका — ${err instanceof Error ? err.message : "कृपया फिर कोशिश कीजिए।"}`
          : `Could not queue birthday SMS — ${err instanceof Error ? err.message : "please try again."}`,
        { tone: "error" }
      );
    } finally {
      setSendingBirthdayKey(null);
    }
  };

  // Teacher/staff ko unka apna dashboard (web wale system se laya gaya):
  // apni haaziri, batch, chhutti, notice aur aane wale test.
  if (profile?.role === "teacher" || profile?.role === "staff") {
    return <EmployeeDashboardView onNavigate={onNavigate} />;
  }

  return (
    <div className="space-y-5">
      {/* Greeting & Quick Actions Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            {lang === "hi"
              ? `नमस्ते, ${profile?.name || ""}`
              : `Welcome back, ${profile?.name || "Team"}`}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            {new Date().toLocaleDateString(lang === "hi" ? "hi-IN" : "en-IN", {
              weekday: "long",
              day: "numeric",
              month: "long",
              year: "numeric",
            })}
            {" · "}
            {activeBatches.length} {lang === "hi" ? "सक्रिय बैच" : "active batches"}
          </p>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
          <Button size="sm" onClick={() => onNavigate({ id: "fees" })}>
            <Wallet size={14} />
            {t("collectFee")}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => onNavigate({ id: "attendance" })}
          >
            <CalendarCheck size={14} />
            {t("markAttendance")}
          </Button>
          {(isManager || hasRight("admission")) && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => onNavigate({ id: "students", sub: "new" })}
            >
              <Plus size={14} />
              {t("newStudent")}
            </Button>
          )}
        </div>
      </div>

      {/* KPI Row — kul sangrah wala card sirf Admin ko (canCollectTotal) */}
      <div
        className={`grid grid-cols-2 gap-3 sm:gap-4 ${
          canCollectTotal ? "lg:grid-cols-4" : "lg:grid-cols-3"
        }`}
      >
        <StatCard
          label={t("kpiStudents")}
          value={activeStudents.length}
          meta={`${activeBatches.length} ${lang === "hi" ? "बैच" : "batches"}`}
          icon={<GraduationCap size={18} />}
          tone="navy"
          onClick={() => onNavigate({ id: "students" })}
        />
        <StatCard
          label={t("kpiAttendance")}
          value={attTotal > 0 ? `${attPct}%` : "—"}
          meta={
            attTotal > 0
              ? `${presentToday} ${t("present")} · ${absentToday} ${t("absent")}`
              : lang === "hi"
                ? "अभी दर्ज नहीं"
                : "Not marked yet"
          }
          icon={<CalendarCheck size={18} />}
          tone="emerald"
          onClick={() => onNavigate({ id: "attendance" })}
        />
        {canCollectTotal && (
          <StatCard
            label={t("kpiFeesCollected")}
            value={formatINR(collectedMonth)}
            meta={`${formatINR(pendingMonth)} ${t("pendingDues")}`}
            icon={<Wallet size={18} />}
            tone="gold"
            onClick={() => onNavigate({ id: "fees" })}
          />
        )}
        <StatCard
          label={t("kpiStaff")}
          value={activeTeachers.length + activeStaff.length}
          meta={`${activeTeachers.length} ${lang === "hi" ? "शिक्षक" : "faculty"} · ${activeStaff.length} ${lang === "hi" ? "स्टाफ" : "staff"}`}
          icon={<Users size={18} />}
          tone="amber"
          onClick={isManager ? () => onNavigate({ id: "staff" }) : undefined}
        />
      </div>

      {/* Charts Row — fees sangrah ka chart sirf Admin ko */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {canCollectTotal && (
        <Card className="lg:col-span-7">
          <SectionHeader
            title={t("chartFeesTitle")}
            subtitle={t("chartFeesSub")}
            action={
              <button
                type="button"
                onClick={() => onNavigate({ id: "fees", sub: "defaulters" })}
                className="text-xs font-medium text-navy-700 dark:text-gold-400 hover:underline flex items-center gap-1 cursor-pointer"
              >
                {lang === "hi" ? "बकाया देखिए" : "View dues"} <ArrowRight size={13} />
              </button>
            }
          />
          {loading ? (
            <TableSkeleton rows={5} />
          ) : (
            <div className="h-[240px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={feeChartData} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#94A3B8" strokeOpacity={0.2} />
                  <XAxis dataKey="month" tick={{ fontSize: 11, fill: "#64748B" }} axisLine={false} tickLine={false} />
                  <YAxis
                    tick={{ fontSize: 11, fill: "#64748B" }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))}
                  />
                  <Tooltip
                    formatter={(val: unknown) => [formatINR(Number(val || 0)), "Collected"]}
                    contentStyle={{
                      borderRadius: 10,
                      border: "1px solid #E2E8F0",
                      fontSize: 12,
                    }}
                  />
                  <Bar dataKey="amount" fill="#0F2C59" radius={[6, 6, 0, 0]} maxBarSize={40} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        )}
        <Card className={canCollectTotal ? "lg:col-span-5" : "lg:col-span-12"}>
          <SectionHeader
            title={t("chartAttTitle")}
            subtitle={t("chartAttSub")}
          />
          {loading ? (
            <TableSkeleton rows={5} />
          ) : (
            <div className="h-[240px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={attChartData} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                  <defs>
                    <linearGradient id="attGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#C59B27" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#C59B27" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#94A3B8" strokeOpacity={0.2} />
                  <XAxis dataKey="day" tick={{ fontSize: 11, fill: "#64748B" }} axisLine={false} tickLine={false} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: "#64748B" }} axisLine={false} tickLine={false} tickFormatter={(v) => `${v}%`} />
                  <Tooltip
                    formatter={(val: unknown) => [`${Number(val || 0)}%`, "Present"]}
                    contentStyle={{
                      borderRadius: 10,
                      border: "1px solid #E2E8F0",
                      fontSize: 12,
                    }}
                  />
                  <Area type="monotone" dataKey="pct" stroke="#C59B27" strokeWidth={2.2} fill="url(#attGrad)" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>
      </div>

      {/* Bottom Operational Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Batch Collection Progress — rakam sirf Admin ko */}
        {canCollectTotal && (
        <Card className="lg:col-span-5">
          <SectionHeader
            title={t("batchCollection")}
            subtitle={formatMonthLabel(curMonth, lang)}
          />
          {batchProgress.length === 0 ? (
            <EmptyState
              icon={<GraduationCap size={20} />}
              title={t("noData")}
              description={lang === "hi" ? "मासिक फीस प्रगति देखने के लिए बैच और विद्यार्थी जोड़िए।" : "Add batches and students to monitor monthly fee progress."}
            />
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
              {batchProgress.map((b) => (
                <div key={b.id} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex items-center justify-between text-sm mb-1.5">
                    <span className="font-medium text-slate-800 dark:text-slate-100 truncate pr-2">
                      {b.name}
                    </span>
                    <span className="text-xs font-mono text-slate-600 dark:text-slate-300 tabular-nums shrink-0">
                      {formatINR(b.paid)} / {formatINR(b.target)} ({b.pct}%)
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-navy-800 dark:bg-gold-500 transition-all duration-300"
                      style={{ width: `${b.pct}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        )}
        {/* Attention Queue */}
        <Card className={canCollectTotal ? "lg:col-span-4" : "lg:col-span-8"}>
          <SectionHeader title={t("attentionNeeded")} />
          <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
            {[
              {
                label:
                  lang === "hi"
                    ? `किस्तें देय हैं (अगले 7 दिन)${data && data.instalmentOverdue > 0 ? ` · ${data.instalmentOverdue} विलंबित` : ""}`
                    : `Instalments due (next 7 days)${data && data.instalmentOverdue > 0 ? ` · ${data.instalmentOverdue} overdue` : ""}`,
                count: data?.instalmentDue || 0,
                icon: CalendarClock,
                tone: "text-amber-600",
                go: { id: "fees" as const, sub: "defaulters" },
              },
              {
                label:
                  lang === "hi"
                    ? "ऑनलाइन भुगतान की पुष्टि बाकी है"
                    : "Pending online fee approvals",
                count: data?.pendingOnline || 0,
                icon: Smartphone,
                tone: "text-amber-600",
                go: { id: "fees" as const, sub: "online" },
              },
              {
                label:
                  lang === "hi"
                    ? "लाइब्रेरी की विलंबित पुस्तकें"
                    : "Overdue library books",
                count: data?.overdueBooks || 0,
                icon: BookX,
                tone: "text-rose-600",
                go: { id: "library" as const, sub: "issues" },
              },
              {
                label:
                  lang === "hi"
                    ? "खुली प्रवेश पूछताछ"
                    : "Open admission enquiries",
                count: data?.openEnquiries || 0,
                icon: AlertTriangle,
                tone: "text-navy-700 dark:text-gold-400",
                go: { id: "operations" as const, sub: "enquiries" },
              },
              {
                label:
                  lang === "hi"
                    ? "जन्मदिन आज / कल"
                    : "Upcoming birthdays (today/tomorrow)",
                count: birthdays.length,
                icon: Cake,
                tone: "text-emerald-600",
                go: { id: "students" as const },
              },
              ...(isManager
                ? [
                    {
                      label:
                        lang === "hi"
                          ? "भेजे जाने की प्रतीक्षा में SMS"
                          : "SMS waiting to be sent",
                      count: data?.pendingSms || 0,
                      icon: MessageSquareText,
                      tone: "text-amber-600",
                      go: { id: "settings" as const, sub: "sms" },
                    },
                  ]
                : []),
            ].map((row) => {
              const Icon = row.icon;
              return (
                <button
                  key={row.label}
                  type="button"
                  onClick={() => onNavigate(row.go)}
                  className="w-full py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3 text-left hover:opacity-80 cursor-pointer"
                >
                  <span className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-200 min-w-0">
                    <Icon size={16} className={`shrink-0 ${row.tone}`} />
                    <span className="truncate">{row.label}</span>
                  </span>
                  <span className="font-mono text-sm font-semibold text-slate-900 dark:text-white tabular-nums shrink-0">
                    {row.count}
                  </span>
                </button>
              );
            })}
          </div>
          {birthdays.length > 0 && (
            <div className="mt-4 pt-3 border-t border-slate-100 dark:border-[#1A2940] space-y-3">
              {birthdays.map((b) => {
                const dedupeKey = birthdayDedupeKey(b);
                const alreadySent = sentBirthdayKeys.has(dedupeKey);
                const message = birthdayMessage(b.name);
                const smsCount = Math.max(
                  1,
                  Math.ceil(message.length / SMS_CHAR_LIMIT)
                );
                const tooLong = message.length > SMS_CHAR_LIMIT;
                return (
                  <div key={b.key} className="space-y-1.5">
                    <div className="text-sm text-slate-800 dark:text-slate-100">
                      🎂 {b.name}{" "}
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        ({b.roleLabel} ·{" "}
                        {b.when === "today"
                          ? lang === "hi"
                            ? "आज"
                            : "Today"
                          : lang === "hi"
                            ? "कल"
                            : "Tomorrow"}
                        )
                      </span>
                    </div>
                    {b.when === "today" ? (
                      <>
                        <div className="text-xs text-slate-500 dark:text-slate-400 break-words">
                          {message}
                        </div>
                        <div
                          className={`text-[11px] tabular-nums ${
                            tooLong
                              ? "text-rose-600 dark:text-rose-400 font-medium"
                              : "text-slate-500 dark:text-slate-400"
                          }`}
                        >
                          {message.length}/{SMS_CHAR_LIMIT}{" "}
                          {lang === "hi" ? "अक्षर" : "characters"} · {smsCount}{" "}
                          SMS
                          {tooLong &&
                            (lang === "hi"
                              ? ` — चेतावनी: ${SMS_CHAR_LIMIT} अक्षर से अधिक है, ${smsCount} SMS लगेंगे।`
                              : ` — warning: over ${SMS_CHAR_LIMIT} characters, ${smsCount} SMS will be used.`)}
                        </div>
                        {!b.mobile && (
                          <div className="text-[11px] text-rose-600 dark:text-rose-400">
                            {lang === "hi"
                              ? "मोबाइल नंबर नहीं है — पहले नंबर जोड़िए।"
                              : "No mobile number — add one first."}
                          </div>
                        )}
                        <Button
                          size="sm"
                          variant={alreadySent ? "secondary" : "gold"}
                          className="w-full"
                          disabled={
                            alreadySent ||
                            !b.mobile ||
                            sendingBirthdayKey === dedupeKey
                          }
                          onClick={() => sendBirthdaySms(b)}
                        >
                          {alreadySent
                            ? lang === "hi"
                              ? "✓ शुभकामना भेज दी गई"
                              : "✓ Birthday wish sent"
                            : sendingBirthdayKey === dedupeKey
                              ? lang === "hi"
                                ? "भेजा जा रहा है…"
                                : "Sending…"
                              : lang === "hi"
                                ? "🎂 शुभकामना भेजिए"
                                : "🎂 Send Birthday Wish"}
                        </Button>
                      </>
                    ) : (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {lang === "hi"
                          ? "कल जन्मदिन है — शुभकामना कल भेज सकेंगे।"
                          : "Birthday is tomorrow — you can send the wish tomorrow."}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          <div className="mt-4 pt-3 border-t border-slate-100 dark:border-[#1A2940]">
            <Button
              variant="secondary"
              size="sm"
              className="w-full"
              onClick={() => onNavigate({ id: "library" })}
            >
              <Library size={14} />
              {t("openLibrary")}
            </Button>
          </div>
        </Card>

        {/* Recent Activity Feed — vivaran me vetan/jama rakam hoti
            hai, isliye sirf Admin ko dikhega */}
        {canCollectTotal && (
        <Card className="lg:col-span-3">
          <SectionHeader
            title={t("recentActivity")}
            action={
              isManager ? (
                <button
                  type="button"
                  onClick={() => onNavigate({ id: "settings", sub: "history" })}
                  className="text-xs font-medium text-navy-700 dark:text-gold-400 hover:underline flex items-center gap-1 cursor-pointer"
                >
                  {lang === "hi" ? "पूरा विवरण" : "View all"}{" "}
                  <ArrowRight size={13} />
                </button>
              ) : undefined
            }
          />
          {!data || data.recentLogs.length === 0 ? (
            <EmptyState
              icon={<Clock size={18} />}
              title={lang === "hi" ? "हाल की कोई गतिविधि नहीं है" : "No recent activity"}
            />
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
              {data.recentLogs.map((log) => (
                <div key={log.id} className="py-2.5 first:pt-0 last:pb-0">
                  <div className="text-xs font-medium text-slate-800 dark:text-slate-100 line-clamp-2">
                    {log.description || `${log.action} ${log.table_name}`}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                    {log.actor_name || "System"} ·{" "}
                    {new Date(log.created_at).toLocaleDateString(
                      lang === "hi" ? "hi-IN" : "en-IN",
                      { day: "2-digit", month: "short" }
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
        )}
      </div>
    </div>
  );
};
export default DashboardView;
