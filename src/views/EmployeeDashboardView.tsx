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
} from "lucide-react";
import { sb } from "../lib/supabase";
import { useAppData } from "../lib/appContext";
import { useI18n } from "../lib/i18n";
import { formatDate, formatMonthLabel, initials, monthISO, todayISO } from "../lib/utils";
import type { AppRoute, Notice } from "../lib/types";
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
  const [notices, setNotices] = useState<Notice[]>([]);
  const [leaves, setLeaves] = useState<LeaveRow[]>([]);
  const [upcomingTests, setUpcomingTests] = useState<
    Array<{ id: string; title: string; test_date: string; batch_id?: string | null }>
  >([]);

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
        const { data } = await sb
          .from(tbl)
          .select("status")
          .eq(col, record.id)
          .gte("date", `${curMonth}-01`)
          .lte("date", `${curMonth}-31`);
        if (active && data) {
          const rows = data as Array<{ status: string }>;
          setAttCounts({
            present: rows.filter((r) => r.status === "present").length,
            absent: rows.filter((r) => r.status === "absent").length,
            leave: rows.filter((r) => r.status === "leave").length,
            halfDay: rows.filter((r) => r.status === "half_day").length,
          });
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

  const roleLabel = isTeacher
    ? tx("Faculty Member", "शिक्षक सदस्य")
    : (record as { post?: string | null } | null)?.post || tx("Staff Member", "कर्मचारी सदस्य");

  return (
    <div className="space-y-5">
      {/* Personal Profile Banner */}
      <Card>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            {record?.photo_url ? (
              <img
                src={record.photo_url}
                alt={profile?.name || ""}
                className="w-16 h-16 rounded-2xl object-cover ring-2 ring-gold-500/40 shrink-0"
              />
            ) : (
              <div className="w-16 h-16 rounded-2xl bg-navy-900 text-gold-400 font-display text-xl font-bold flex items-center justify-center shrink-0">
                {initials(profile?.name)}
              </div>
            )}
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
