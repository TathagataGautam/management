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
  Send,
  DatabaseBackup,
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
  formatDate,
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
import {
  renderSmsTemplate,
  smsFirstName,
  smsMobile,
} from "../lib/templates";
import { queueSmsBatch } from "../lib/smsBridge";

// Janmadin SMS template Settings ke Templates hisse se badalta hai
// (birthday_sms). {naam} ki jagah poora naam, jaise likha hai,
// waisa hi jata hai. Automatic SMS nahi — sirf button dabane par.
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
  att14: Array<{ student_id: string; date: string; status: string }>;
  todayClasses: Array<{
    id: string;
    batch_id: string;
    subject: string;
    start_time: string;
    end_time: string;
    teacher_id?: string | null;
    note?: string | null;
  }>;
  teacherAttToday: Array<{ teacher_id: string; status: string }>;
  staffAttToday: Array<{ staff_id: string; status: string }>;
  todayCollection: number;
  todayCollectionCount: number;
  enquiryFollowDue: Array<{
    id: string;
    name: string;
    mobile?: string | null;
    follow_up_date?: string | null;
    status: string;
  }>;
  enquiryFollowDueCount: number;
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
    isAdmin,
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
  const [sentSmsKeys, setSentSmsKeys] = useState<Set<string>>(() => new Set());
  const [sendingSmsKey, setSendingSmsKey] = useState<string | null>(null);
  const hi = lang === "hi";

  const curMonth = monthISO(0);
  const today = todayISO();
  const sixMonthsAgo = `${monthISO(-5)}-01`;

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const res = await swrFetch<DashData>(
          `dash2:${profile?.id}:${curMonth}:${today}`,
          async () => {
            const sevenDaysAgo = new Date();
            sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 6);
            const sevenStr = sevenDaysAgo.toLocaleDateString("en-CA");

            const fourteenDaysAgo = new Date();
            fourteenDaysAgo.setDate(fourteenDaysAgo.getDate() - 13);
            const fourteenStr = fourteenDaysAgo.toLocaleDateString("en-CA");
            const [attRes, feeRes, weekRes, bookRes, onlineRes, enqRes, logRes, instRes, smsRes, att14Res, classRes, teacherAttRes, staffAttRes, todayFeeRes, followRes] =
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
                sb
                  .from("attendance")
                  .select("student_id,date,status")
                  .gte("date", fourteenStr)
                  .lte("date", today)
                  .is("deleted_at", null),
                sb
                  .from("timetable")
                  .select("id,batch_id,subject,start_time,end_time,teacher_id,note")
                  .eq("day_of_week", new Date(`${today}T00:00:00`).getDay())
                  .is("deleted_at", null)
                  .order("start_time"),
                sb
                  .from("teacher_attendance")
                  .select("teacher_id,status")
                  .eq("date", today)
                  .is("deleted_at", null),
                sb
                  .from("staff_attendance")
                  .select("staff_id,status")
                  .eq("date", today)
                  .is("deleted_at", null),
                sb
                  .from("fees_payments")
                  .select("amount_paid")
                  .eq("paid_on", today)
                  .is("deleted_at", null),
                sb
                  .from("enquiries")
                  .select("id,name,mobile,follow_up_date,status", {
                    count: "exact",
                  })
                  .in("status", ["new", "contacted", "visit", "visited"])
                  .lte("follow_up_date", today)
                  .is("deleted_at", null)
                  .order("follow_up_date", { ascending: true })
                  .limit(20),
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
              att14: (att14Res.data || []) as DashData["att14"],
              todayClasses: (classRes.data || []) as DashData["todayClasses"],
              teacherAttToday: (teacherAttRes.data ||
                []) as DashData["teacherAttToday"],
              staffAttToday: (staffAttRes.data ||
                []) as DashData["staffAttToday"],
              todayCollection: (
                (todayFeeRes.data || []) as Array<{ amount_paid: number }>
              ).reduce((sum, f) => sum + Number(f.amount_paid || 0), 0),
              todayCollectionCount: (todayFeeRes.data || []).length,
              enquiryFollowDue: (followRes.data ||
                []) as DashData["enquiryFollowDue"],
              enquiryFollowDueCount: followRes.count || 0,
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

  const birthdayMessage = (name: string) =>
    renderSmsTemplate(
      settings,
      "birthday_sms",
      { naam: name, name },
      { respectLength: true }
    );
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
        mobile: smsMobile(b.mobile) || b.mobile,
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


  /* ---------- Aaj ki sthiti: anupasthit, bakaya, kakshaein ---------- */
  const studentById = useMemo(
    () => new Map(students.map((st) => [st.id, st])),
    [students]
  );
  const batchNameOf = (batchId?: string | null): string =>
    batches.find((b) => b.id === batchId)?.name || "—";
  const parentMobileOf = (st: (typeof students)[number]): string =>
    smsMobile(st.father_mobile || st.mother_mobile || st.mobile);

  const absentTodayList = useMemo(
    () =>
      (data?.todayAtt || [])
        .filter((a) => a.status === "absent")
        .map((a) => studentById.get(a.student_id))
        .filter(
          (st): st is (typeof students)[number] => !!st && st.active
        )
        .sort((a, b) => a.name.localeCompare(b.name)),
    [data?.todayAtt, studentById]
  );

  /** Lagataar 5 ya adhik din anupasthit (pichhle 14 din me). */
  const absentStreakList = useMemo(() => {
    const byStudent = new Map<string, Map<string, string>>();
    for (const row of data?.att14 || []) {
      if (!byStudent.has(row.student_id))
        byStudent.set(row.student_id, new Map());
      byStudent.get(row.student_id)!.set(row.date, row.status);
    }
    const out: Array<{
      student: (typeof students)[number];
      days: number;
      lastDate: string;
    }> = [];
    byStudent.forEach((days, studentId) => {
      const student = studentById.get(studentId);
      if (!student || !student.active) return;
      const absentDates = Array.from(days.entries())
        .filter(([, status]) => status === "absent")
        .map(([date]) => date)
        .sort();
      if (absentDates.length === 0) return;
      const lastDate = absentDates[absentDates.length - 1];
      // Sirf taaza shrinkhala: aakhiri anupasthiti aaj ya kal ki ho.
      const gap =
        (new Date(`${today}T00:00:00`).getTime() -
          new Date(`${lastDate}T00:00:00`).getTime()) /
        86400000;
      if (gap > 1) return;
      let streak = 0;
      const cursor = new Date(`${lastDate}T00:00:00`);
      while (
        days.get(cursor.toLocaleDateString("en-CA")) === "absent"
      ) {
        streak += 1;
        cursor.setDate(cursor.getDate() - 1);
      }
      if (streak >= 5) out.push({ student, days: streak, lastDate });
    });
    return out.sort((a, b) => b.days - a.days);
  }, [data?.att14, studentById, today]);

  const feesDueList = useMemo(() => {
    const paidByStudent = new Map<string, number>();
    (data?.monthFees || []).forEach((f) => {
      paidByStudent.set(
        f.student_id,
        (paidByStudent.get(f.student_id) || 0) + Number(f.amount_paid || 0)
      );
    });
    const batchFeeMap = new Map<string, number>();
    activeBatches.forEach((b) =>
      batchFeeMap.set(b.id, Number(b.monthly_fee ?? b.fee_amount ?? 0))
    );
    return activeStudents
      .map((st) => {
        const base = Number(
          st.fee_amount ??
            (st.batch_id ? batchFeeMap.get(st.batch_id) : 0) ??
            0
        );
        const expected = Math.max(0, base - Number(st.discount || 0));
        const paid = paidByStudent.get(st.id) || 0;
        return { student: st, expected, paid, due: expected - paid };
      })
      .filter((r) => r.due > 0)
      .sort((a, b) => b.due - a.due);
  }, [activeStudents, activeBatches, data?.monthFees]);
  const totalDue = feesDueList.reduce((sum, r) => sum + r.due, 0);
  const feeCollectedPct =
    expectedMonth > 0
      ? Math.min(100, Math.round((collectedMonth / expectedMonth) * 100))
      : 0;

  const newAdmissionsMonth = useMemo(
    () =>
      students.filter((st) => {
        const d = st.admission_date || st.created_at || "";
        return d.slice(0, 7) === curMonth;
      }).length,
    [students, curMonth]
  );

  const batchStrength = useMemo(
    () =>
      activeBatches
        .map((b) => {
          const list = activeStudents.filter((st) => st.batch_id === b.id);
          const isGirl = (g?: string | null) =>
            ["f", "female", "girl", "girls", "लड़की", "महिला"].includes(
              String(g || "").trim().toLowerCase()
            );
          const isBoy = (g?: string | null) =>
            ["m", "male", "boy", "boys", "लड़का", "पुरुष"].includes(
              String(g || "").trim().toLowerCase()
            );
          return {
            id: b.id,
            name: b.name,
            total: list.length,
            boys: list.filter((st) => isBoy(st.gender)).length,
            girls: list.filter((st) => isGirl(st.gender)).length,
          };
        })
        .sort((a, b) => b.total - a.total),
    [activeBatches, activeStudents]
  );

  const staffPresentNames = useMemo(() => {
    const names: string[] = [];
    for (const row of data?.teacherAttToday || []) {
      if (row.status !== "present" && row.status !== "half_day") continue;
      const name = teachers.find((tc) => tc.id === row.teacher_id)?.name;
      if (name)
        names.push(
          row.status === "half_day"
            ? `${name} (${hi ? "आधा दिन" : "half day"})`
            : name
        );
    }
    for (const row of data?.staffAttToday || []) {
      if (row.status !== "present" && row.status !== "half_day") continue;
      const name = staff.find((st) => st.id === row.staff_id)?.name;
      if (name)
        names.push(
          row.status === "half_day"
            ? `${name} (${hi ? "आधा दिन" : "half day"})`
            : name
        );
    }
    return names.sort((a, b) => a.localeCompare(b));
  }, [data?.teacherAttToday, data?.staffAttToday, teachers, staff, hi]);
  const staffMarkedToday =
    (data?.teacherAttToday.length || 0) + (data?.staffAttToday.length || 0);

  const lastBackupAt = settings.last_backup_at || "";
  const backupAgeDays = lastBackupAt
    ? Math.floor(
        (Date.now() - new Date(lastBackupAt).getTime()) / 86400000
      )
    : null;
  const backupOverdue =
    isAdmin && (backupAgeDays === null || backupAgeDays > 30);

  // Aaj ke absent/fees/streak SMS pehle se kataar me hain ya nahi.
  useEffect(() => {
    let active = true;
    (async () => {
      const { data: rows, error } = await sb
        .from("sms_queue")
        .select("dedupe_key")
        .like("dedupe_key", `%-${today}`)
        .in("status", ["pending", "sending", "sent"]);
      if (!active || error || !rows) return;
      setSentSmsKeys(
        new Set(
          (rows as Array<{ dedupe_key: string | null }>)
            .map((r) => r.dedupe_key)
            .filter(
              (k): k is string =>
                !!k &&
                (k.startsWith("absent-") || k.startsWith("fees-reminder-"))
            )
        )
      );
    })();
    return () => {
      active = false;
    };
  }, [today]);

  const sendDashSms = async (
    busyKey: string,
    rows: Array<{
      kind: string;
      mobile: string;
      message: string;
      studentId: string;
      dedupeKey: string;
    }>
  ) => {
    if (!isManager || sendingSmsKey) return;
    const fresh = rows.filter(
      (r) => r.mobile.length === 10 && !sentSmsKeys.has(r.dedupeKey)
    );
    if (fresh.length === 0) {
      toast(
        hi
          ? "भेजने के लिए कोई नया संदेश नहीं है — या तो नंबर नहीं है या आज पहले से जा चुका है।"
          : "Nothing new to send — either no mobile number or already sent today.",
        { tone: "error" }
      );
      return;
    }
    setSendingSmsKey(busyKey);
    try {
      const tally = await queueSmsBatch(
        fresh.map((r) => ({ ...r, createdBy: profile?.id || null }))
      );
      if (tally.queued > 0 || tally.already > 0) {
        setSentSmsKeys((prev) => {
          const next = new Set(prev);
          fresh.forEach((r) => next.add(r.dedupeKey));
          return next;
        });
      }
      toast(
        hi
          ? `${tally.queued} संदेश SMS कतार में डाल दिए गए हैं${tally.already ? `, ${tally.already} पहले से कतार में हैं` : ""}${tally.failed ? `, ${tally.failed} नहीं जा सके` : ""}।`
          : `${tally.queued} message(s) added to the SMS queue${tally.already ? `, ${tally.already} already queued` : ""}${tally.failed ? `, ${tally.failed} failed` : ""}.`,
        { tone: tally.failed ? "error" : "success" }
      );
    } finally {
      setSendingSmsKey(null);
    }
  };

  const absentSmsRow = (st: (typeof students)[number]) => ({
    kind: "absent_alert",
    mobile: parentMobileOf(st),
    message: renderSmsTemplate(settings, "absent_sms", {
      name: smsFirstName(st.name),
      naam: st.name,
      date: formatDate(today, "hi"),
    }),
    studentId: st.id,
    dedupeKey: `absent-${st.id}-${today}`,
  });
  const streakSmsRow = (st: (typeof students)[number], days: number) => ({
    kind: "absent_streak",
    mobile: parentMobileOf(st),
    message: renderSmsTemplate(settings, "absent_streak_sms", {
      name: smsFirstName(st.name),
      naam: st.name,
      days,
    }),
    studentId: st.id,
    dedupeKey: `absent-streak-${st.id}-${today}`,
  });
  const feesSmsRow = (st: (typeof students)[number], due: number) => ({
    kind: "fees_reminder",
    mobile: parentMobileOf(st),
    message: renderSmsTemplate(settings, "fees_reminder_sms", {
      name: smsFirstName(st.name),
      naam: st.name,
      due: formatINR(due),
      amount: formatINR(due),
      month: formatMonthLabel(curMonth, "hi"),
    }),
    studentId: st.id,
    dedupeKey: `fees-reminder-${st.id}-${today}`,
  });

  const fmtClassTime = (v?: string | null): string => {
    const m = /^(\d{1,2}):(\d{2})/.exec(v || "");
    if (!m) return v || "";
    const h = Number(m[1]);
    const ap = hi ? (h >= 12 ? "अपराह्न" : "पूर्वाह्न") : h >= 12 ? "PM" : "AM";
    return `${h % 12 || 12}:${m[2]} ${ap}`;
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

        <div className="flex flex-wrap items-stretch gap-2 [&>button]:flex-1 sm:[&>button]:flex-none">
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


      {backupOverdue && (
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 rounded-2xl border border-amber-300 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 px-4 py-3">
          <DatabaseBackup size={20} className="text-amber-700 dark:text-amber-400 shrink-0" />
          <div className="flex-1 text-sm text-amber-900 dark:text-amber-200">
            {backupAgeDays === null
              ? hi
                ? "अभी तक कोई बैकअप दर्ज नहीं है। कृपया आज ही बैकअप लीजिए, ताकि जानकारी सुरक्षित रहे।"
                : "No backup has been recorded yet. Please take a backup today so the data stays safe."
              : hi
                ? `अंतिम बैकअप ${backupAgeDays} दिन पहले लिया गया था (${formatDate(lastBackupAt.slice(0, 10), lang)})। 30 दिन से अधिक हो गए हैं — कृपया नया बैकअप लीजिए।`
                : `The last backup was ${backupAgeDays} days ago (${formatDate(lastBackupAt.slice(0, 10), lang)}). It is over 30 days old — please take a new backup.`}
          </div>
          <Button
            size="sm"
            onClick={() => onNavigate({ id: "settings", sub: "backup" })}
          >
            {hi ? "बैकअप लीजिए" : "Take Backup"}
          </Button>
        </div>
      )}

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


      {/* Dusri KPI patti: aaj ka sangrah (Admin), kul bakaya,
          naye pravesh, sampark baaki */}
      <div
        className={`grid grid-cols-2 gap-3 sm:gap-4 ${
          canCollectTotal ? "lg:grid-cols-4" : "lg:grid-cols-3"
        }`}
      >
        {canCollectTotal && (
          <StatCard
            label={hi ? "आज का संग्रह" : "Today's Collection"}
            value={formatINR(data?.todayCollection || 0)}
            meta={
              hi
                ? `${data?.todayCollectionCount || 0} जमा आज`
                : `${data?.todayCollectionCount || 0} payment(s) today`
            }
            icon={<Wallet size={18} />}
            tone="emerald"
            onClick={() => onNavigate({ id: "fees" })}
          />
        )}
        <StatCard
          label={hi ? "इस माह कुल बकाया" : "Total Due This Month"}
          value={
            canCollectTotal ? formatINR(totalDue) : feesDueList.length
          }
          meta={
            canCollectTotal
              ? hi
                ? `${feesDueList.length} विद्यार्थियों का बकाया`
                : `${feesDueList.length} student(s) with dues`
              : hi
                ? "विद्यार्थियों का बकाया"
                : "student(s) with dues"
          }
          icon={<Wallet size={18} />}
          tone="amber"
          onClick={() => onNavigate({ id: "fees", sub: "defaulters" })}
        />
        <StatCard
          label={hi ? "इस माह नए प्रवेश" : "New Admissions This Month"}
          value={newAdmissionsMonth}
          meta={formatMonthLabel(curMonth, lang)}
          icon={<GraduationCap size={18} />}
          tone="navy"
          onClick={() => onNavigate({ id: "students" })}
        />
        <StatCard
          label={hi ? "पूछताछ संपर्क बाकी" : "Enquiry Follow-ups Due"}
          value={data?.enquiryFollowDueCount || 0}
          meta={
            data && data.enquiryFollowDue.length > 0
              ? data.enquiryFollowDue
                  .slice(0, 2)
                  .map((e) => e.name)
                  .join(", ")
              : hi
                ? "आज कोई संपर्क बाकी नहीं"
                : "Nothing due today"
          }
          icon={<MessageSquareText size={18} />}
          tone="gold"
          onClick={() => onNavigate({ id: "operations", sub: "enquiries" })}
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


      {/* Aaj anupasthit + lagataar anupasthit */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <SectionHeader
            title={hi ? "आज अनुपस्थित विद्यार्थी" : "Absent Today"}
            subtitle={
              absentTodayList.length
                ? hi
                  ? `${absentTodayList.length} विद्यार्थी`
                  : `${absentTodayList.length} student(s)`
                : undefined
            }
            action={
              isManager && absentTodayList.length > 0 ? (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!!sendingSmsKey}
                  onClick={() =>
                    sendDashSms(
                      "absent-all",
                      absentTodayList.map(absentSmsRow)
                    )
                  }
                >
                  <Send size={13} />{" "}
                  {sendingSmsKey === "absent-all"
                    ? hi ? "भेजा जा रहा है…" : "Sending…"
                    : hi ? "सभी को SMS भेजिए" : "SMS to All"}
                </Button>
              ) : undefined
            }
          />
          {loading ? (
            <TableSkeleton rows={3} />
          ) : absentTodayList.length === 0 ? (
            <EmptyState
              icon={<CalendarCheck size={20} />}
              title={
                attTotal > 0
                  ? hi
                    ? "आज कोई अनुपस्थित नहीं है।"
                    : "No one is absent today."
                  : hi
                    ? "आज की उपस्थिति अभी दर्ज नहीं है।"
                    : "Today's attendance is not marked yet."
              }
            />
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#1A2940] max-h-72 overflow-y-auto">
              {absentTodayList.map((st) => {
                const key = `absent-${st.id}-${today}`;
                const sent = sentSmsKeys.has(key);
                const mobile = parentMobileOf(st);
                return (
                  <div
                    key={st.id}
                    className="py-2.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 dark:text-white truncate">
                        {st.name}
                      </div>
                      <div className="text-xs text-slate-500 tabular-nums">
                        {[batchNameOf(st.batch_id), mobile || (hi ? "मोबाइल नहीं है" : "No mobile")]
                          .join(" · ")}
                      </div>
                    </div>
                    {isManager &&
                      (sent ? (
                        <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400 shrink-0">
                          ✓ {hi ? "SMS भेज दिया" : "SMS sent"}
                        </span>
                      ) : (
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={!mobile || !!sendingSmsKey}
                          onClick={() =>
                            sendDashSms(key, [absentSmsRow(st)])
                          }
                        >
                          <Send size={13} /> SMS
                        </Button>
                      ))}
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        <Card>
          <SectionHeader
            title={
              hi
                ? "लगातार 5 या अधिक दिन अनुपस्थित"
                : "Absent 5 or More Days in a Row"
            }
            subtitle={
              absentStreakList.length
                ? hi
                  ? `${absentStreakList.length} विद्यार्थी — अभिभावक से बात कीजिए`
                  : `${absentStreakList.length} student(s) — please speak to the parents`
                : undefined
            }
            action={
              isManager && absentStreakList.length > 0 ? (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!!sendingSmsKey}
                  onClick={() =>
                    sendDashSms(
                      "streak-all",
                      absentStreakList.map((r) =>
                        streakSmsRow(r.student, r.days)
                      )
                    )
                  }
                >
                  <Send size={13} />{" "}
                  {hi ? "सभी को SMS भेजिए" : "SMS to All"}
                </Button>
              ) : undefined
            }
          />
          {loading ? (
            <TableSkeleton rows={3} />
          ) : absentStreakList.length === 0 ? (
            <EmptyState
              icon={<CalendarCheck size={20} />}
              title={
                hi
                  ? "कोई विद्यार्थी लगातार 5 दिन अनुपस्थित नहीं है।"
                  : "No student has been absent 5 days in a row."
              }
            />
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#1A2940] max-h-72 overflow-y-auto">
              {absentStreakList.map(({ student: st, days, lastDate }) => {
                const key = `absent-streak-${st.id}-${today}`;
                const sent = sentSmsKeys.has(key);
                const mobile = parentMobileOf(st);
                return (
                  <div
                    key={st.id}
                    className="py-2.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 dark:text-white truncate">
                        {st.name}{" "}
                        <span className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                          {hi ? `${days} दिन` : `${days} days`}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 tabular-nums">
                        {batchNameOf(st.batch_id)} ·{" "}
                        {hi ? "अंतिम अनुपस्थिति" : "Last absent"}{" "}
                        {formatDate(lastDate, lang)}
                      </div>
                    </div>
                    {isManager &&
                      (sent ? (
                        <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400 shrink-0">
                          ✓ {hi ? "SMS भेज दिया" : "SMS sent"}
                        </span>
                      ) : (
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={!mobile || !!sendingSmsKey}
                          onClick={() =>
                            sendDashSms(key, [streakSmsRow(st, days)])
                          }
                        >
                          <Send size={13} /> SMS
                        </Button>
                      ))}
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>

      {/* Aaj ki kakshaein + upasthit karmachari */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <SectionHeader
            title={hi ? "आज की कक्षाएँ" : "Today's Classes"}
            subtitle={
              data?.todayClasses.length
                ? hi
                  ? `${data.todayClasses.length} कक्षाएँ`
                  : `${data.todayClasses.length} class(es)`
                : undefined
            }
          />
          {loading ? (
            <TableSkeleton rows={3} />
          ) : !data || data.todayClasses.length === 0 ? (
            <EmptyState
              icon={<Clock size={20} />}
              title={
                hi
                  ? "आज समय-सारणी में कोई कक्षा नहीं है।"
                  : "No classes in today's timetable."
              }
            />
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#1A2940] max-h-72 overflow-y-auto">
              {data.todayClasses.map((slot) => (
                <div
                  key={slot.id}
                  className="py-2.5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 dark:text-white truncate">
                      {slot.subject}
                      <span className="text-xs font-normal text-slate-500">
                        {" "}
                        · {batchNameOf(slot.batch_id)}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500">
                      {[
                        teachers.find((tc) => tc.id === slot.teacher_id)?.name,
                        slot.note,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                  </div>
                  <span className="text-xs font-medium tabular-nums text-slate-700 dark:text-slate-200 shrink-0">
                    {fmtClassTime(slot.start_time)}
                    {slot.end_time ? ` – ${fmtClassTime(slot.end_time)}` : ""}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card>
          <SectionHeader
            title={hi ? "आज उपस्थित शिक्षक / स्टाफ" : "Teachers / Staff Present Today"}
            subtitle={
              staffMarkedToday > 0
                ? hi
                  ? `${staffPresentNames.length} उपस्थित`
                  : `${staffPresentNames.length} present`
                : undefined
            }
          />
          {loading ? (
            <TableSkeleton rows={3} />
          ) : staffMarkedToday === 0 ? (
            <EmptyState
              icon={<Users size={20} />}
              title={
                hi
                  ? "आज शिक्षक/स्टाफ की उपस्थिति अभी दर्ज नहीं है।"
                  : "Teacher/staff attendance is not marked yet today."
              }
            />
          ) : staffPresentNames.length === 0 ? (
            <EmptyState
              icon={<Users size={20} />}
              title={
                hi
                  ? "आज कोई शिक्षक/स्टाफ उपस्थित दर्ज नहीं है।"
                  : "No teacher/staff member is marked present today."
              }
            />
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {staffPresentNames.map((name) => (
                <span
                  key={name}
                  className="inline-flex items-center rounded-full bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/60 px-2.5 py-1 text-xs font-medium text-emerald-800 dark:text-emerald-300"
                >
                  {name}
                </span>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Fees bakaya suchi + anumaan + batch shakti */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <Card className="lg:col-span-5">
          <SectionHeader
            title={hi ? "इस माह फीस बकाया" : "Fees Due This Month"}
            subtitle={
              feesDueList.length
                ? hi
                  ? `${feesDueList.length} विद्यार्थी${canCollectTotal ? ` · कुल ${formatINR(totalDue)}` : ""}`
                  : `${feesDueList.length} student(s)${canCollectTotal ? ` · total ${formatINR(totalDue)}` : ""}`
                : formatMonthLabel(curMonth, lang)
            }
            action={
              isManager && feesDueList.length > 0 ? (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!!sendingSmsKey}
                  onClick={() => {
                    if (
                      !window.confirm(
                        hi
                          ? `${feesDueList.length} विद्यार्थियों के अभिभावकों को फीस स्मरण SMS भेजा जाए? एक नंबर पर एक ही SMS जाएगा।`
                          : `Send a fees reminder SMS for ${feesDueList.length} student(s)? One SMS per number.`
                      )
                    )
                      return;
                    void sendDashSms(
                      "fees-all",
                      feesDueList.map((r) => feesSmsRow(r.student, r.due))
                    );
                  }}
                >
                  <Send size={13} />{" "}
                  {sendingSmsKey === "fees-all"
                    ? hi ? "भेजा जा रहा है…" : "Sending…"
                    : hi ? "सभी को स्मरण भेजिए" : "Remind All"}
                </Button>
              ) : undefined
            }
          />
          {loading ? (
            <TableSkeleton rows={4} />
          ) : feesDueList.length === 0 ? (
            <EmptyState
              icon={<Wallet size={20} />}
              title={
                hi
                  ? "इस माह किसी का बकाया नहीं है।"
                  : "No fees are due this month."
              }
            />
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#1A2940] max-h-80 overflow-y-auto">
              {feesDueList.map(({ student: st, due, paid }) => {
                const key = `fees-reminder-${st.id}-${today}`;
                const sent = sentSmsKeys.has(key);
                const mobile = parentMobileOf(st);
                return (
                  <div
                    key={st.id}
                    className="py-2.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 dark:text-white truncate">
                        {st.name}
                      </div>
                      <div className="text-xs text-slate-500 tabular-nums">
                        {batchNameOf(st.batch_id)}
                        {paid > 0
                          ? hi
                            ? ` · ${formatINR(paid)} जमा`
                            : ` · ${formatINR(paid)} paid`
                          : ""}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-sm font-semibold tabular-nums text-slate-900 dark:text-white">
                        {formatINR(due)}
                      </span>
                      {isManager &&
                        (sent ? (
                          <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                            ✓ {hi ? "भेज दिया" : "Sent"}
                          </span>
                        ) : (
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={!mobile || !!sendingSmsKey}
                            onClick={() =>
                              sendDashSms(key, [feesSmsRow(st, due)])
                            }
                          >
                            <Send size={13} /> SMS
                          </Button>
                        ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        {canCollectTotal && (
          <Card className="lg:col-span-3">
            <SectionHeader
              title={hi ? "फीस अनुमान" : "Fee Estimate"}
              subtitle={formatMonthLabel(curMonth, lang)}
            />
            <div className="space-y-2.5 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-500">
                  {hi ? "अपेक्षित" : "Expected"}
                </span>
                <span className="font-semibold tabular-nums">
                  {formatINR(expectedMonth)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">
                  {hi ? "संग्रहित" : "Collected"}
                </span>
                <span className="font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                  {formatINR(collectedMonth)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">
                  {hi ? "शेष" : "Remaining"}
                </span>
                <span className="font-semibold tabular-nums text-amber-700 dark:text-amber-400">
                  {formatINR(pendingMonth)}
                </span>
              </div>
              <div className="pt-1">
                <div className="h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-emerald-600 transition-all duration-300"
                    style={{ width: `${feeCollectedPct}%` }}
                  />
                </div>
                <div className="text-xs text-slate-500 mt-1.5 tabular-nums">
                  {hi
                    ? `${feeCollectedPct}% फीस संग्रहित हो चुकी है।`
                    : `${feeCollectedPct}% of fees collected.`}
                </div>
              </div>
            </div>
          </Card>
        )}

        <Card className={canCollectTotal ? "lg:col-span-4" : "lg:col-span-7"}>
          <SectionHeader
            title={hi ? "बैच शक्ति" : "Batch Strength"}
            subtitle={
              hi
                ? "लड़के / लड़कियाँ / कुल"
                : "Boys / Girls / Total"
            }
          />
          {batchStrength.length === 0 ? (
            <EmptyState
              icon={<GraduationCap size={20} />}
              title={hi ? "कोई सक्रिय बैच नहीं है।" : "No active batches."}
            />
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#1A2940] max-h-80 overflow-y-auto">
              {batchStrength.map((b) => (
                <div
                  key={b.id}
                  className="py-2.5 flex items-center justify-between gap-3"
                >
                  <span className="text-sm font-medium text-slate-900 dark:text-white truncate">
                    {b.name}
                  </span>
                  <span className="text-xs tabular-nums text-slate-600 dark:text-slate-300 shrink-0">
                    {hi ? "लड़के" : "Boys"} {b.boys} ·{" "}
                    {hi ? "लड़कियाँ" : "Girls"} {b.girls} ·{" "}
                    <b className="text-slate-900 dark:text-white">
                      {hi ? "कुल" : "Total"} {b.total}
                    </b>
                  </span>
                </div>
              ))}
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
