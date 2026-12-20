import React, { useEffect, useMemo, useState } from "react";
import {
  CalendarCheck,
  GraduationCap,
  Library,
  CalendarOff,
  Megaphone,
  Clock,
  Phone,
  Mail,
  Award,
  Wallet,
  IndianRupee,
  HandCoins,
  ReceiptText,
} from "lucide-react";
import { sb } from "../lib/supabase";
import { useAppData } from "../lib/appContext";
import { useI18n } from "../lib/i18n";
import {
  formatDate,
  formatINR,
  formatMonthLabel,
  monthISO,
  todayISO,
} from "../lib/utils";
import type {
  AppRoute,
  EmployeeAdvance,
  Notice,
  StaffPayment,
} from "../lib/types";
import { Avatar } from "../components/PhotoCrop";
import {
  Button,
  Card,
  EmptyState,
  SectionHeader,
  StatCard,
  StatusText,
} from "../components/ui/Primitives";

interface LeaveRow {
  id: string;
  from_date: string;
  to_date: string;
  reason?: string | null;
  status: "pending" | "approved" | "rejected";
}

export const EmployeeDashboardView: React.FC<{
  onNavigate: (route: AppRoute) => void;
}> = ({ onNavigate }) => {
  const { profile, teachers, staff, batches, myBatchIds, hasRight } = useAppData();
  const { lang, t, tx } = useI18n();
  const curMonth = monthISO(0);

  const [attCounts, setAttCounts] = useState({ present: 0, absent: 0, leave: 0, halfDay: 0 });
  const [attRows, setAttRows] = useState<Array<{ date: string; status: string }>>([]);
  const [slots, setSlots] = useState<
    Array<{
      id: string;
      batch_id: string;
      day_of_week: number;
      start_time: string;
      end_time: string;
      subject: string;
      teacher_id?: string | null;
      note?: string | null;
    }>
  >([]);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [leaves, setLeaves] = useState<LeaveRow[]>([]);
  const [upcomingTests, setUpcomingTests] = useState<
    Array<{ id: string; title: string; test_date: string; batch_id?: string | null }>
  >([]);
  // मेरा वेतन — सिर्फ़ अपनी पंक्तियाँ (RLS: staff_payments_own_select,
  // employee_advances_own_select, teacher/staff_private_own_select)।
  const [monthlySalary, setMonthlySalary] = useState(0);
  const [salaryPayments, setSalaryPayments] = useState<StaffPayment[]>([]);
  const [myAdvances, setMyAdvances] = useState<EmployeeAdvance[]>([]);
  const [salaryLoaded, setSalaryLoaded] = useState(false);

  const isTeacher = profile?.role === "teacher";
  const record = useMemo(() => {
    const email = (profile?.email || "").toLowerCase();
    if (isTeacher) {
      return (
        teachers.find((t) => t.profile_id === profile?.id) ||
        teachers.find((t) => email && (t.email || "").toLowerCase() === email) ||
        null
      );
    }
    return (
      staff.find((s) => s.profile_id === profile?.id) ||
      staff.find((s) => email && (s.email || "").toLowerCase() === email) ||
      null
    );
  }, [profile, isTeacher, teachers, staff]);

  const myBatches = useMemo(
    () => batches.filter((b) => myBatchIds.includes(b.id) && b.active),
    [batches, myBatchIds]
  );

  useEffect(() => {
    let active = true;
    const load = async () => {
      const [noticeRes, leaveRes] = await Promise.all([
        sb
          .from("notices")
          .select("*")
          .is("deleted_at", null)
          .eq("active", true)
          .in("audience", ["all", isTeacher ? "teachers" : "staff"])
          .order("created_at", { ascending: false })
          .limit(5),
        sb
          .from("leave_requests")
          .select("id,from_date,to_date,reason,status")
          .eq("profile_id", profile?.id || "")
          .is("deleted_at", null)
          .order("from_date", { ascending: false })
          .limit(5),
      ]);

      if (active) {
        setNotices((noticeRes.data as Notice[]) || []);
        setLeaves((leaveRes.data as LeaveRow[]) || []);
      }

      if (record?.id) {
        const tbl = isTeacher ? "teacher_attendance" : "staff_attendance";
        const col = isTeacher ? "teacher_id" : "staff_id";
        const sevenAgo = new Date();
        sevenAgo.setDate(sevenAgo.getDate() - 6);
        const fromDate =
          `${curMonth}-01` < sevenAgo.toLocaleDateString("en-CA")
            ? `${curMonth}-01`
            : sevenAgo.toLocaleDateString("en-CA");
        const { data } = await sb
          .from(tbl)
          .select("date,status")
          .eq(col, record.id)
          .gte("date", fromDate)
          .lte("date", todayISO())
          .is("deleted_at", null)
          .order("date", { ascending: true });
        if (active && data) {
          const allRows = data as Array<{ date: string; status: string }>;
          setAttRows(allRows);
          const rows = allRows.filter((r) => r.date.slice(0, 7) === curMonth);
          setAttCounts({
            present: rows.filter((r) => r.status === "present").length,
            absent: rows.filter((r) => r.status === "absent").length,
            leave: rows.filter((r) => r.status === "leave").length,
            halfDay: rows.filter((r) => r.status === "half_day").length,
          });
        }
      }

      if (record?.id) {
        const personCol = isTeacher ? "teacher_id" : "staff_id";
        const privateTbl = isTeacher ? "teacher_private" : "staff_private";
        const [payRes, advRes, privRes] = await Promise.all([
          sb
            .from("staff_payments")
            .select("*")
            .eq(personCol, record.id)
            .is("deleted_at", null)
            .order("paid_on", { ascending: false })
            .limit(60),
          sb
            .from("employee_advances")
            .select("*")
            .eq(personCol, record.id)
            .is("deleted_at", null)
            .order("given_on", { ascending: false })
            .limit(60),
          sb
            .from(privateTbl)
            .select("monthly_salary")
            .eq(personCol, record.id)
            .maybeSingle(),
        ]);
        if (active) {
          if (!payRes.error)
            setSalaryPayments((payRes.data as StaffPayment[]) || []);
          if (!advRes.error)
            setMyAdvances((advRes.data as EmployeeAdvance[]) || []);
          if (!privRes.error)
            setMonthlySalary(
              Number(
                (privRes.data as { monthly_salary?: number } | null)
                  ?.monthly_salary || 0
              )
            );
          setSalaryLoaded(true);
        }
      }

      {
        // Samay-saarani: apne batch ki kakshaein; shikshak ki apni
        // kaksha batch tick na ho tab bhi dikhe.
        const queries = [];
        if (myBatchIds.length > 0) {
          queries.push(
            sb
              .from("timetable")
              .select("id,batch_id,day_of_week,start_time,end_time,subject,teacher_id,note")
              .in("batch_id", myBatchIds)
              .is("deleted_at", null)
              .order("start_time")
          );
        }
        if (isTeacher && record?.id) {
          queries.push(
            sb
              .from("timetable")
              .select("id,batch_id,day_of_week,start_time,end_time,subject,teacher_id,note")
              .eq("teacher_id", record.id)
              .is("deleted_at", null)
              .order("start_time")
          );
        }
        if (queries.length > 0) {
          const results = await Promise.all(queries);
          if (active) {
            const merged = new Map<string, (typeof slots)[number]>();
            for (const res of results) {
              for (const row of (res.data || []) as typeof slots) {
                merged.set(row.id, row);
              }
            }
            setSlots(Array.from(merged.values()));
          }
        }
      }

      if (myBatchIds.length > 0) {
        const { data: tstData } = await sb
          .from("tests")
          .select("id,title,test_date,batch_id")
          .in("batch_id", myBatchIds)
          .is("deleted_at", null)
          .gte("test_date", todayISO())
          .order("test_date", { ascending: true })
          .limit(5);
        if (active && tstData) {
          setUpcomingTests(tstData as Array<{ id: string; title: string; test_date: string; batch_id?: string | null }>);
        }
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [profile?.id, record?.id, isTeacher, curMonth, myBatchIds]);

  // वेतन गिनती — वही नियम जो वेतन पर्ची/employee_view में है:
  // बाकी = तय वेतन + (बोनस − कटौती − अनुपस्थिति कटौती − अग्रिम कटौती) − मिला।
  const num = (v: number | null | undefined) => Number(v || 0);
  const monthSalary = (ym: string) => {
    const rows = salaryPayments.filter(
      (p) => p.month === ym && (p.type || "salary") === "salary"
    );
    const mila = rows.reduce((s, p) => s + num(p.amount), 0);
    const bonus = rows.reduce((s, p) => s + num(p.bonus), 0);
    const katauti = rows.reduce(
      (s, p) => s + num(p.deduction) + num(p.absent_deduction),
      0
    );
    const advanceKatauti = rows.reduce(
      (s, p) => s + num(p.advance_recovery),
      0
    );
    const baki =
      rows.length === 0 && monthlySalary <= 0
        ? 0
        : Math.max(
            0,
            monthlySalary + bonus - katauti - advanceKatauti - mila
          );
    return { mila, bonus, katauti, advanceKatauti, baki, rows };
  };
  const thisMonthSalary = monthSalary(curMonth);
  const advanceTotal = myAdvances.reduce((s, a) => s + num(a.amount), 0);
  const advanceRecovered = salaryPayments.reduce(
    (s, p) => s + num(p.advance_recovery),
    0
  );
  const advanceBaki = Math.max(0, advanceTotal - advanceRecovered);
  const previousMonths = [-1, -2, -3, -4, -5, -6].map((off) => {
    const ym = monthISO(off);
    return { ym, ...monthSalary(ym) };
  });
  const hasSalaryInfo =
    monthlySalary > 0 || salaryPayments.length > 0 || myAdvances.length > 0;


  const hi = lang === "hi";
  const attTotal =
    attCounts.present + attCounts.absent + attCounts.leave + attCounts.halfDay;
  const attPct =
    attTotal > 0
      ? Math.round(
          ((attCounts.present + attCounts.halfDay * 0.5) / attTotal) * 100
        )
      : 0;
  const last7 = useMemo(() => {
    const byDate = new Map(attRows.map((r) => [r.date, r.status]));
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date();
      d.setDate(d.getDate() - (6 - i));
      const iso = d.toLocaleDateString("en-CA");
      return {
        iso,
        status: byDate.get(iso) || null,
        label: d.toLocaleDateString(hi ? "hi-IN" : "en-IN", {
          weekday: "narrow",
        }),
        day: d.getDate(),
      };
    });
  }, [attRows, hi]);
  const statusMeta = (status: string | null) =>
    status === "present"
      ? {
          label: tx("Present", "उपस्थित"),
          cls: "bg-emerald-600 text-white border-emerald-600",
        }
      : status === "absent"
        ? {
            label: tx("Absent", "अनुपस्थित"),
            cls: "bg-rose-600 text-white border-rose-600",
          }
        : status === "leave"
          ? {
              label: tx("Leave", "अवकाश"),
              cls: "bg-amber-500 text-white border-amber-500",
            }
          : status === "half_day"
            ? {
                label: tx("Half day", "आधा दिन"),
                cls: "bg-teal-500 text-white border-teal-500",
              }
            : {
                label: tx("Not marked", "दर्ज नहीं"),
                cls: "bg-slate-100 dark:bg-slate-800 text-slate-500 border-slate-200 dark:border-[#1F2F47]",
              };
  const todayDow = new Date().getDay();
  const dayNames = hi
    ? ["रविवार", "सोमवार", "मंगलवार", "बुधवार", "गुरुवार", "शुक्रवार", "शनिवार"]
    : ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const fmtSlotTime = (v?: string | null): string => {
    const m = /^(\d{1,2}):(\d{2})/.exec(v || "");
    if (!m) return v || "";
    const h = Number(m[1]);
    const ap = hi ? (h >= 12 ? "अपराह्न" : "पूर्वाह्न") : h >= 12 ? "PM" : "AM";
    return `${h % 12 || 12}:${m[2]} ${ap}`;
  };
  const sortedSlots = [...slots].sort(
    (a, b) =>
      [1, 2, 3, 4, 5, 6, 0].indexOf(a.day_of_week) -
        [1, 2, 3, 4, 5, 6, 0].indexOf(b.day_of_week) ||
      String(a.start_time).localeCompare(String(b.start_time))
  );
  const todaySlots = sortedSlots.filter((sl) => sl.day_of_week === todayDow);
  const ringR = 34;
  const ringC = 2 * Math.PI * ringR;

  const roleLabel = isTeacher
    ? tx("Faculty Member", "शिक्षक सदस्य")
    : (record as { post?: string | null } | null)?.post || tx("Staff Member", "कर्मचारी सदस्य");

  return (
    <div className="space-y-5">
      {/* Personal Profile Banner */}
      <Card>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            {/* फ़ोटो private bucket में है — Avatar signed URL बनाकर दिखाता है */}
            <Avatar
              name={profile?.name || ""}
              photoUrl={record?.photo_url}
              className="w-16 h-16 ring-2 ring-gold-500/40"
              textClassName="text-xl"
            />
            <div className="min-w-0">
              <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-white truncate">
                {lang === "hi" ? `नमस्ते, ${profile?.name}` : `Welcome, ${profile?.name}`}
              </h1>
              <div className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-medium text-gold-600 dark:text-gold-400">{roleLabel}</span>
                {record?.joining_date && (
                  <span>Joined {formatDate(record.joining_date, lang)}</span>
                )}
                {record?.mobile && (
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <Phone size={12} /> {record.mobile}
                  </span>
                )}
                {profile?.email && (
                  <span className="inline-flex items-center gap-1 truncate">
                    <Mail size={12} /> {profile.email}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <Button size="sm" onClick={() => onNavigate({ id: "attendance" })}>
              <CalendarCheck size={14} /> {t("navAttendance")}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => onNavigate({ id: "operations", sub: "leaves" })}
            >
              <CalendarOff size={14} /> {tx("Request Leave", "अवकाश आवेदन")}
            </Button>
          </div>
        </div>
      </Card>

      {/* Personal Monthly Attendance Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatCard
          label={tx("Present Days", "उपस्थित दिन")}
          value={attCounts.present}
          meta={formatMonthLabel(curMonth, lang)}
          icon={<CalendarCheck size={18} />}
          tone="emerald"
        />
        <StatCard
          label={tx("Absent Days", "अनुपस्थित दिन")}
          value={attCounts.absent}
          meta={
            attCounts.halfDay > 0
              ? tx(`${attCounts.halfDay} half day`, `${attCounts.halfDay} आधा दिन`)
              : formatMonthLabel(curMonth, lang)
          }
          icon={<Clock size={18} />}
          tone="rose"
        />
        <StatCard
          label={tx("Leave Taken", "अवकाश लिया")}
          value={attCounts.leave}
          meta={formatMonthLabel(curMonth, lang)}
          icon={<CalendarOff size={18} />}
          tone="amber"
        />
        <StatCard
          label={tx("Assigned Batches", "सौंपे गए बैच")}
          value={myBatches.length}
          meta={tx("Active classes", "सक्रिय कक्षाएं")}
          icon={<GraduationCap size={18} />}
          tone="navy"
          onClick={() => onNavigate({ id: "students" })}
        />
      </div>


      {/* Upasthiti gol ghara + pichhle 7 din, aur aaj ki kakshaein */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <SectionHeader
            title={tx("My Attendance", "मेरी उपस्थिति")}
            subtitle={formatMonthLabel(curMonth, lang)}
          />
          <div className="flex items-center gap-5 flex-wrap">
            <div className="relative w-[92px] h-[92px] shrink-0">
              <svg viewBox="0 0 92 92" className="w-full h-full -rotate-90">
                <circle
                  cx="46"
                  cy="46"
                  r={ringR}
                  fill="none"
                  strokeWidth="10"
                  className="stroke-slate-200 dark:stroke-slate-700"
                />
                <circle
                  cx="46"
                  cy="46"
                  r={ringR}
                  fill="none"
                  stroke="#059669"
                  strokeWidth="10"
                  strokeLinecap="round"
                  strokeDasharray={ringC}
                  strokeDashoffset={ringC - (ringC * attPct) / 100}
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-lg font-bold tabular-nums text-slate-900 dark:text-white">
                  {attTotal > 0 ? `${attPct}%` : "—"}
                </span>
                <span className="text-[10px] text-slate-500">
                  {tx("present", "उपस्थित")}
                </span>
              </div>
            </div>
            <div className="text-sm space-y-1 tabular-nums">
              <div>
                <span className="inline-block w-2.5 h-2.5 rounded-full bg-emerald-600 mr-2" />
                {tx("Present", "उपस्थित")}: <b>{attCounts.present}</b>
              </div>
              <div>
                <span className="inline-block w-2.5 h-2.5 rounded-full bg-rose-600 mr-2" />
                {tx("Absent", "अनुपस्थित")}: <b>{attCounts.absent}</b>
              </div>
              <div>
                <span className="inline-block w-2.5 h-2.5 rounded-full bg-amber-500 mr-2" />
                {tx("Leave", "अवकाश")}: <b>{attCounts.leave}</b>
              </div>
              <div>
                <span className="inline-block w-2.5 h-2.5 rounded-full bg-teal-500 mr-2" />
                {tx("Half day", "आधा दिन")}: <b>{attCounts.halfDay}</b>
              </div>
            </div>
          </div>
          <div className="mt-4">
            <div className="text-xs font-semibold text-slate-700 dark:text-slate-200 mb-2">
              {tx("Last 7 days", "पिछले 7 दिन")}
            </div>
            <div className="flex gap-1.5">
              {last7.map((d) => {
                const meta = statusMeta(d.status);
                return (
                  <div
                    key={d.iso}
                    title={`${formatDate(d.iso, lang)} — ${meta.label}`}
                    className={`flex-1 rounded-lg border px-1 py-1.5 text-center ${meta.cls}`}
                  >
                    <div className="text-[10px] leading-tight">{d.label}</div>
                    <div className="text-sm font-bold leading-tight tabular-nums">
                      {d.day}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </Card>

        <Card>
          <SectionHeader
            title={tx("Today's Classes", "आज की कक्षाएँ")}
            subtitle={dayNames[todayDow]}
          />
          {todaySlots.length === 0 ? (
            <EmptyState
              icon={<Clock size={20} />}
              title={tx(
                "No classes for you today.",
                "आज आपकी कोई कक्षा नहीं है।"
              )}
            />
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
              {todaySlots.map((slot) => {
                const mine = isTeacher && slot.teacher_id === record?.id;
                return (
                  <div
                    key={slot.id}
                    className={`py-2.5 flex items-center justify-between gap-3 ${
                      mine
                        ? "rounded-lg bg-emerald-50 dark:bg-emerald-950/30 px-2.5 -mx-2.5"
                        : ""
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 dark:text-white truncate">
                        {slot.subject}
                        {mine && (
                          <span className="ml-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                            {tx("Your class", "आपकी कक्षा")}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500">
                        {[
                          batches.find((b) => b.id === slot.batch_id)?.name,
                          teachers.find((tc) => tc.id === slot.teacher_id)
                            ?.name,
                          slot.note,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </div>
                    </div>
                    <span className="text-xs font-medium tabular-nums shrink-0">
                      {fmtSlotTime(slot.start_time)}
                      {slot.end_time
                        ? ` – ${fmtSlotTime(slot.end_time)}`
                        : ""}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>

      {/* Poori samay-saarani */}
      <Card>
        <SectionHeader
          title={tx("Full Timetable", "पूरी समय-सारणी")}
          subtitle={tx(
            "Classes of your assigned batches for the whole week",
            "पूरे सप्ताह आपके बैचों की कक्षाएँ"
          )}
        />
        {sortedSlots.length === 0 ? (
          <EmptyState
            icon={<Clock size={20} />}
            title={tx(
              "No timetable has been added for your batches yet.",
              "आपके बैचों की समय-सारणी अभी नहीं जोड़ी गई है।"
            )}
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {[1, 2, 3, 4, 5, 6, 0]
              .filter((dow) => sortedSlots.some((sl) => sl.day_of_week === dow))
              .map((dow) => (
                <div
                  key={dow}
                  className={`rounded-xl border p-3 ${
                    dow === todayDow
                      ? "border-emerald-300 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/20"
                      : "border-slate-200 dark:border-[#1F2F47]"
                  }`}
                >
                  <div className="text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                    {dayNames[dow]}
                    {dow === todayDow
                      ? ` · ${tx("Today", "आज")}`
                      : ""}
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
                    {sortedSlots
                      .filter((sl) => sl.day_of_week === dow)
                      .map((slot) => {
                        const mine =
                          isTeacher && slot.teacher_id === record?.id;
                        return (
                          <div
                            key={slot.id}
                            className="py-1.5 flex items-center justify-between gap-2 text-sm"
                          >
                            <span className="min-w-0 truncate">
                              <span className="font-medium">{slot.subject}</span>
                              <span className="text-xs text-slate-500">
                                {" "}
                                ·{" "}
                                {batches.find((b) => b.id === slot.batch_id)
                                  ?.name || ""}
                                {mine
                                  ? ` · ${tx("Your class", "आपकी कक्षा")}`
                                  : ""}
                              </span>
                            </span>
                            <span className="text-xs tabular-nums shrink-0">
                              {fmtSlotTime(slot.start_time)}
                            </span>
                          </div>
                        );
                      })}
                  </div>
                </div>
              ))}
          </div>
        )}
      </Card>

      {/* मेरा वेतन — इस महीने का वेतन, मिला/बाकी, अग्रिम कटौती, पिछले महीने */}
      <Card>
        <SectionHeader
          title={tx("My Salary", "मेरा वेतन")}
          subtitle={tx(
            "Your salary for this month and the previous months",
            "इस महीने और पिछले महीनों का आपका वेतन"
          )}
        />
        {!salaryLoaded ? (
          <div className="text-sm text-slate-500">
            {tx("Loading your salary…", "आपका वेतन आ रहा है…")}
          </div>
        ) : !hasSalaryInfo ? (
          <EmptyState
            icon={<Wallet size={18} />}
            title={tx("Salary is not recorded yet", "वेतन अभी दर्ज नहीं है")}
            description={tx(
              "Please ask the Admin to record your monthly salary.",
              "कृपया प्रशासक से अपना मासिक वेतन दर्ज करने के लिए कहिए।"
            )}
          />
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
              <StatCard
                label={tx("This Month's Salary", "इस महीने का वेतन")}
                value={formatINR(monthlySalary)}
                meta={formatMonthLabel(curMonth, lang)}
                icon={<Wallet size={18} />}
                tone="navy"
              />
              <StatCard
                label={tx("Received", "मिला")}
                value={formatINR(thisMonthSalary.mila)}
                meta={formatMonthLabel(curMonth, lang)}
                icon={<IndianRupee size={18} />}
                tone="emerald"
              />
              <StatCard
                label={tx("Balance Due", "बाकी")}
                value={formatINR(thisMonthSalary.baki)}
                meta={formatMonthLabel(curMonth, lang)}
                icon={<ReceiptText size={18} />}
                tone={thisMonthSalary.baki > 0 ? "amber" : "emerald"}
              />
              <StatCard
                label={tx("Advance Deducted", "अग्रिम कटौती")}
                value={formatINR(thisMonthSalary.advanceKatauti)}
                meta={
                  advanceBaki > 0
                    ? tx(
                        `Advance balance ${formatINR(advanceBaki)}`,
                        `अग्रिम बाकी ${formatINR(advanceBaki)}`
                      )
                    : tx("No advance balance", "अग्रिम बाकी नहीं है")
                }
                icon={<HandCoins size={18} />}
                tone="rose"
              />
            </div>

            {(thisMonthSalary.bonus > 0 ||
              thisMonthSalary.katauti > 0 ||
              advanceBaki > 0) && (
              <div className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 flex flex-wrap gap-x-4 gap-y-1">
                {thisMonthSalary.bonus > 0 && (
                  <span>
                    {tx("Bonus", "बोनस")}:{" "}
                    <span className="font-medium tabular-nums">
                      {formatINR(thisMonthSalary.bonus)}
                    </span>
                  </span>
                )}
                {thisMonthSalary.katauti > 0 && (
                  <span>
                    {tx("Deduction", "कटौती")}:{" "}
                    <span className="font-medium tabular-nums">
                      {formatINR(thisMonthSalary.katauti)}
                    </span>
                  </span>
                )}
                {advanceBaki > 0 && (
                  <span>
                    {tx("Advance taken", "लिया गया अग्रिम")}:{" "}
                    <span className="font-medium tabular-nums">
                      {formatINR(advanceTotal)}
                    </span>
                    {" · "}
                    {tx("recovered so far", "अब तक कटौती")}:{" "}
                    <span className="font-medium tabular-nums">
                      {formatINR(advanceRecovered)}
                    </span>
                  </span>
                )}
              </div>
            )}

            {/* पिछले महीने */}
            <div>
              <div className="text-sm font-semibold text-slate-900 dark:text-white mb-1">
                {tx("Previous Months", "पिछले महीने")}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-slate-500 border-b border-slate-100 dark:border-[#1A2940]">
                      <th className="py-2 pr-3 font-medium">
                        {tx("Month", "महीना")}
                      </th>
                      <th className="py-2 pr-3 font-medium text-right">
                        {tx("Received", "मिला")}
                      </th>
                      <th className="py-2 pr-3 font-medium text-right">
                        {tx("Advance Deducted", "अग्रिम कटौती")}
                      </th>
                      <th className="py-2 font-medium text-right">
                        {tx("Balance Due", "बाकी")}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#1A2940]">
                    {previousMonths.map((m) => (
                      <tr key={m.ym}>
                        <td className="py-2 pr-3 whitespace-nowrap">
                          {formatMonthLabel(m.ym, lang)}
                        </td>
                        <td className="py-2 pr-3 text-right tabular-nums">
                          {m.rows.length > 0 ? formatINR(m.mila) : "—"}
                        </td>
                        <td className="py-2 pr-3 text-right tabular-nums">
                          {m.advanceKatauti > 0
                            ? formatINR(m.advanceKatauti)
                            : "—"}
                        </td>
                        <td className="py-2 text-right tabular-nums">
                          {m.rows.length > 0 || monthlySalary > 0
                            ? formatINR(m.baki)
                            : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* हाल के भुगतान */}
            {salaryPayments.length > 0 && (
              <div>
                <div className="text-sm font-semibold text-slate-900 dark:text-white mb-1">
                  {tx("Recent Payments", "हाल के भुगतान")}
                </div>
                <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
                  {salaryPayments.slice(0, 5).map((p) => (
                    <div
                      key={p.id}
                      className="py-2 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-slate-900 dark:text-white">
                          {(p.type || "salary") === "advance"
                            ? tx("Advance", "अग्रिम")
                            : tx("Salary", "वेतन")}
                          {" · "}
                          {formatMonthLabel(p.month, lang)}
                        </div>
                        <div className="text-xs text-slate-500 tabular-nums">
                          {formatDate(p.paid_on, lang)}
                          {p.method ? ` · ${p.method.toUpperCase()}` : ""}
                          {p.receipt_no ? ` · ${p.receipt_no}` : ""}
                        </div>
                      </div>
                      <div className="text-sm font-semibold tabular-nums shrink-0">
                        {formatINR(p.amount)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </Card>

      {/* Quick Actions & Assigned Batches */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <Card className="lg:col-span-5">
          <SectionHeader title={tx("My Batches & Access", "मेरे बैच एवं पहुँच")} />
          {myBatches.length === 0 ? (
            <EmptyState
              icon={<GraduationCap size={20} />}
              title={tx("No batches assigned yet", "अभी कोई बैच नहीं सौंपा गया")}
              description={tx("Contact the Admin to assign your classes or library access.", "कक्षा या लाइब्रेरी पहुँच के लिए प्रशासक से संपर्क करें।")}
            />
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
              {myBatches.map((b) => (
                <div key={b.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-medium text-slate-900 dark:text-white">{b.name}</div>
                    <div className="text-xs text-slate-500">
                      {[b.timing, b.days].filter(Boolean).join(" · ") || tx("Scheduled", "निर्धारित")}
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => onNavigate({ id: "attendance" })}
                  >
                    {tx("Mark", "लगाएं")}
                  </Button>
                </div>
              ))}
            </div>
          )}

          {(hasRight("library_manage") || hasRight("library_attendance")) && (
            <div className="mt-4 pt-3 border-t border-slate-100 dark:border-[#1A2940] flex flex-wrap gap-2">
              {hasRight("library_manage") && (
                <Button size="sm" variant="secondary" onClick={() => onNavigate({ id: "library" })}>
                  <Library size={14} /> {t("openLibrary")}
                </Button>
              )}
              {hasRight("library_attendance") && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => onNavigate({ id: "attendance", sub: "library" })}
                >
                  <CalendarCheck size={14} /> {tx("Library Att.", "लाइब्रेरी उपस्थिति")}
                </Button>
              )}
            </div>
          )}
        </Card>

        <Card className="lg:col-span-4">
          <SectionHeader title={tx("Recent Notices", "हाल की सूचनाएं")} />
          {notices.length === 0 ? (
            <EmptyState icon={<Megaphone size={18} />} title={tx("No recent notices", "कोई नई सूचना नहीं")} />
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
              {notices.map((n) => (
                <div key={n.id} className="py-2.5 first:pt-0 last:pb-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-white">{n.title}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                    {formatDate(n.event_date, lang)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="lg:col-span-3">
          <SectionHeader title={tx("My Leave Requests", "मेरे अवकाश आवेदन")} />
          {leaves.length === 0 ? (
            <EmptyState icon={<CalendarOff size={18} />} title={tx("No leave requests", "कोई अवकाश आवेदन नहीं")} />
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
              {leaves.map((l) => (
                <div key={l.id} className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-2">
                  <div className="text-xs tabular-nums">
                    {formatDate(l.from_date)} – {formatDate(l.to_date)}
                  </div>
                  <StatusText
                    tone={
                      l.status === "approved"
                        ? "success"
                        : l.status === "rejected"
                          ? "danger"
                          : "warning"
                    }
                  >
                    {l.status === "approved"
                      ? tx("approved", "स्वीकृत")
                      : l.status === "rejected"
                        ? tx("rejected", "अस्वीकृत")
                        : tx("pending", "लंबित")}
                  </StatusText>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Upcoming Tests for Assigned Batches */}
      <Card>
        <SectionHeader
          title={tx("Upcoming Tests", "आगामी टेस्ट")}
          subtitle={tx("Scheduled exams for your assigned batches", "आपके बैच की निर्धारित परीक्षाएं")}
          action={
            <Button size="sm" variant="secondary" onClick={() => onNavigate({ id: "academics" })}>
              <Award size={13} /> {tx("Open Tests", "टेस्ट खोलें")}
            </Button>
          }
        />
        {upcomingTests.length === 0 ? (
          <EmptyState icon={<Award size={18} />} title={tx("No upcoming tests scheduled", "कोई आगामी टेस्ट निर्धारित नहीं")} />
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
            {upcomingTests.map((tst) => (
              <div key={tst.id} className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-medium text-slate-900 dark:text-white">{tst.title}</div>
                  <div className="text-xs text-slate-500">
                    {batches.find((b) => b.id === tst.batch_id)?.name || tx("Batch", "बैच")}
                  </div>
                </div>
                <span className="text-xs font-mono text-gold-700 dark:text-gold-400 tabular-nums">
                  {formatDate(tst.test_date, lang)}
                </span>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
};
export default EmployeeDashboardView;
