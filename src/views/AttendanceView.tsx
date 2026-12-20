import React, { useEffect, useMemo, useRef, useState } from "react";
import { Save, CheckCheck, Search, CalendarCheck, ChevronDown, Send, Lock, ShieldCheck } from "lucide-react";
import { sb } from "../lib/supabase";
import { useAppData } from "../lib/appContext";
import { useI18n } from "../lib/i18n";
import { invalidateCache } from "../lib/cache";
import { logActivity } from "../lib/activity";
import { cn, todayISO } from "../lib/utils";
import {
  Button,
  Card,
  EmptyState,
  Input,
  SegmentedTabs,
  Select,
  StatusText,
  TableSkeleton,
  useToast,
} from "../components/ui/Primitives";
import {
  AbsentStreakPanel,
  LibraryAttendancePanel,
} from "../components/port/AttendanceExtras";
import { renderSmsTemplate, smsDate, smsFirstName, smsMobile } from "../lib/templates";
import { canEditAttendanceDate, normalizeRole } from "../lib/attendanceGuard";

type StudentStatus = "present" | "absent" | "leave";
type StaffStatus = "present" | "absent" | "leave" | "half_day";

export const AttendanceView: React.FC<{ initialSub?: string }> = ({ initialSub }) => {
  const {
    students,
    batches,
    teachers,
    staff,
    profile,
    isAdmin,
    isManager,
    hasRight,
    settings,
    canAccessBatch,
    loadingCore,
  } = useAppData();
  const { lang, t } = useI18n();
  const hi = lang === "hi";
  const { toast } = useToast();

  const canLibraryAttendance = hasRight("library_attendance");
  const [tab, setTab] = useState<"students" | "staff" | "library" | "reports">(
    initialSub === "library" && canLibraryAttendance
      ? "library"
      : initialSub === "reports" || initialSub === "streaks"
        ? "reports"
        : initialSub === "staff" && isManager
          ? "staff"
          : "students"
  );
  const [date, setDate] = useState(todayISO());
  const [batchId, setBatchId] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [marks, setMarks] = useState<Record<string, StudentStatus>>({});
  const [remarks, setRemarks] = useState<Record<string, string>>({});
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());
  // Load fail ho to save rok dijiye — warna sab present maan kar
  // pehle se saheji anupasthiti mit jayegi.
  const [loadFailed, setLoadFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  // Batch-wise sections: only one batch stays open at a time.
  const [openBatchId, setOpenBatchId] = useState<string | null>(null);
  const openedForDate = useRef<string>("");
  const [sendingSms, setSendingSms] = useState(false);
  const [smsResult, setSmsResult] = useState<string | null>(null);

  // Pichhli tarikh ki upasthiti sirf Admin badal sakta hai;
  // Principal/teacher/staff sirf aaj ki. Database me bhi yahi rok hai
  // (schema_past_attendance_admin.sql).
  const isPastDate = date < todayISO();
  const attendanceReadOnly = isPastDate && !isAdmin;
  const pastReadOnlyMessage = hi
    ? "पिछली तारीख़ की उपस्थिति केवल Admin बदल सकता है। आप केवल आज की उपस्थिति लगा या बदल सकते हैं।"
    : "Only the Admin can change attendance for a past date. You can mark or change only today's attendance.";

  // Staff attendance state
  const [tMarks, setTMarks] = useState<Record<string, StaffStatus>>({});
  const [sMarks, setSMarks] = useState<Record<string, StaffStatus>>({});

  // Manager ko sab batch; teacher/staff ko sirf tick kiye hue
  // batch (koi tick nahi = koi batch nahi).
  const visibleBatches = useMemo(
    () => batches.filter((b) => b.active && canAccessBatch(b.id)),
    [batches, canAccessBatch]
  );

  const activeStudents = useMemo(() => {
    const q = query.trim().toLowerCase();
    const allowedBatchSet = new Set(visibleBatches.map((b) => b.id));
    return students.filter((s) => {
      if (!s.active) return false;
      // Bina batch ke student sirf manager ko; teacher ko sirf
      // apne tick wale batch ke student.
      if (isManager) {
        if (s.batch_id && !allowedBatchSet.has(s.batch_id)) return false;
      } else if (!s.batch_id || !allowedBatchSet.has(s.batch_id)) {
        return false;
      }
      if (batchId !== "all" && s.batch_id !== batchId) return false;
      if (q && !s.name.toLowerCase().includes(q) && !(s.admission_no || "").toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [students, visibleBatches, batchId, query, isManager]);

  // Quick 7-day scroller
  const recentDays = useMemo(() => {
    const list: Array<{ iso: string; day: string; num: string }> = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      list.push({
        iso: d.toLocaleDateString("en-CA"),
        day: d.toLocaleDateString("en-IN", { weekday: "short" }),
        num: String(d.getDate()),
      });
    }
    return list;
  }, []);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      setLoading(true);
      try {
        if (tab === "students") {
          const { data, error } = await sb
            .from("attendance")
            .select("student_id,status,remark")
            .eq("date", date)
            .is("deleted_at", null);
          if (!alive) return;
          if (error) {
            setLoadFailed(true);
            toast(
              hi
                ? `उपस्थिति लोड नहीं हो सकी: ${error.message}`
                : `Could not load attendance: ${error.message}`,
              { tone: "error" }
            );
            return;
          }
          setLoadFailed(false);
          const nextMarks: Record<string, StudentStatus> = {};
          const nextRemarks: Record<string, string> = {};
          const nextSaved = new Set<string>();
          ((data || []) as Array<{ student_id: string; status: StudentStatus; remark?: string }>).forEach((r) => {
            nextMarks[r.student_id] = r.status;
            if (r.remark) nextRemarks[r.student_id] = r.remark;
            nextSaved.add(r.student_id);
          });
          setMarks(nextMarks);
          setRemarks(nextRemarks);
          setSavedIds(nextSaved);
        } else if (isManager) {
          const [tRes, sRes] = await Promise.all([
            sb.from("teacher_attendance").select("teacher_id,status").eq("date", date).is("deleted_at", null),
            sb.from("staff_attendance").select("staff_id,status").eq("date", date).is("deleted_at", null),
          ]);
          if (!alive) return;
          if (tRes.error || sRes.error) {
            setLoadFailed(true);
            toast(
              hi
                ? "शिक्षक/स्टाफ उपस्थिति लोड नहीं हो सकी। कृपया फिर प्रयास कीजिए।"
                : "Could not load staff attendance. Please try again.",
              { tone: "error" }
            );
            return;
          }
          setLoadFailed(false);
          const tm: Record<string, StaffStatus> = {};
          ((tRes.data || []) as Array<{ teacher_id: string; status: StaffStatus }>).forEach((r) => {
            tm[r.teacher_id] = r.status;
          });
          const sm: Record<string, StaffStatus> = {};
          ((sRes.data || []) as Array<{ staff_id: string; status: StaffStatus }>).forEach((r) => {
            sm[r.staff_id] = r.status;
          });
          setTMarks(tm);
          setSMarks(sm);
        }
      } finally {
        if (alive) setLoading(false);
      }
    };
    load();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, date, isManager]);

  const markAllPresent = (list = activeStudents) => {
    if (attendanceReadOnly) return;
    const next = { ...marks };
    list.forEach((s) => {
      next[s.id] = "present";
    });
    setMarks(next);
  };

  // Students grouped batch-wise, in batch order; students without a
  // batch get their own section at the end.
  const batchGroups = useMemo(() => {
    const q = query.trim();
    const groups = visibleBatches
      .filter((b) => batchId === "all" || b.id === batchId)
      .map((b) => ({
        id: b.id,
        name: b.name,
        students: activeStudents.filter((s) => s.batch_id === b.id),
      }));
    const withoutBatch = activeStudents.filter(
      (s) => !s.batch_id || !visibleBatches.some((b) => b.id === s.batch_id)
    );
    if (withoutBatch.length > 0 && batchId === "all") {
      groups.push({
        id: "__none__",
        name: hi ? "बिना बैच" : "Without batch",
        students: withoutBatch,
      });
    }
    return q ? groups.filter((g) => g.students.length > 0) : groups;
  }, [visibleBatches, activeStudents, batchId, query, hi]);

  const isGroupSaved = (g: (typeof batchGroups)[number], saved = savedIds) =>
    g.students.length > 0 && g.students.every((s) => saved.has(s.id));

  // Open the first batch whose attendance is not marked yet (once per date).
  useEffect(() => {
    if (tab !== "students" || loading || loadingCore) return;
    if (openedForDate.current === date) return;
    if (batchGroups.length === 0) return;
    openedForDate.current = date;
    const next =
      batchGroups.find((g) => g.students.length > 0 && !isGroupSaved(g)) ||
      batchGroups.find((g) => g.students.length > 0) ||
      batchGroups[0];
    setOpenBatchId(next ? next.id : null);
    setSmsResult(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, date, loading, loadingCore, batchGroups]);

  // Today's saved absentees (leave students are not included).
  const absentToday = useMemo(
    () =>
      students.filter(
        (s) =>
          s.active &&
          savedIds.has(s.id) &&
          marks[s.id] === "absent" &&
          canAccessBatch(s.batch_id)
      ),
    [students, savedIds, marks, canAccessBatch]
  );

  const sendAbsentSms = async () => {
    if (absentToday.length === 0 || sendingSms) return;
    if (date !== todayISO()) {
      toast(
        hi
          ? "अनुपस्थिति SMS केवल आज की तारीख़ पर भेजा जा सकता है।"
          : "Absent SMS can be sent only for today's date.",
        { tone: "error" }
      );
      return;
    }
    setSendingSms(true);
    setSmsResult(null);
    let queued = 0;
    let already = 0;
    let noMobile = 0;
    const failures: string[] = [];
    for (const s of absentToday) {
      const mobile = smsMobile(s.father_mobile || s.mother_mobile || s.mobile);
      if (!mobile) {
        noMobile++;
        continue;
      }
      // Settings ke Templates wala sandesh; lamba ho to naam chhota
      // karke ek hi SMS me aayega.
      const batch = batches.find((b) => b.id === s.batch_id);
      const message = renderSmsTemplate(settings, "absent_sms", {
        name: smsFirstName(s.name),
        naam: s.name,
        date: smsDate(date),
        batch: batch?.name || "",
        class_name: s.class_name || "",
        admission_no: s.admission_no || "",
      });
      const { error } = await sb.from("sms_queue").insert({
        kind: "absent_alert",
        student_id: s.id,
        mobile,
        message,
        month: date.slice(0, 7),
        dedupe_key: `absent-${s.id}-${date}`,
        status: "pending",
        created_by: profile?.id || null,
      });
      if (!error) queued++;
      else if (error.code === "23505") already++;
      else failures.push(`${s.name}: ${error.message}`);
    }
    setSendingSms(false);
    const parts: string[] = [];
    if (hi) {
      if (queued) parts.push(`${queued} संदेश SMS कतार में डाल दिए गए हैं।`);
      if (already) parts.push(`${already} विद्यार्थी को आज का संदेश पहले से जा चुका है।`);
      if (noMobile) parts.push(`${noMobile} विद्यार्थी का मोबाइल नंबर नहीं है।`);
      if (failures.length) parts.push(`संदेश नहीं जा सका — ${failures.join("; ")}`);
    } else {
      if (queued) parts.push(`${queued} message(s) added to the SMS queue.`);
      if (already) parts.push(`${already} student(s) already received today's message.`);
      if (noMobile) parts.push(`${noMobile} student(s) have no mobile number.`);
      if (failures.length) parts.push(`Could not queue — ${failures.join("; ")}`);
    }
    const text = parts.join(" ");
    setSmsResult(text);
    toast(text, { tone: failures.length ? "error" : "success" });
  };

  const counts = useMemo(() => {
    let p = 0, a = 0, l = 0;
    activeStudents.forEach((s) => {
      const st = marks[s.id] || "present";
      if (st === "present") p++;
      else if (st === "absent") a++;
      else l++;
    });
    return { p, a, l };
  }, [activeStudents, marks]);

  // Save one batch, collapse it, and open the next unmarked batch.
  const saveBatch = async (group: (typeof batchGroups)[number]) => {
    if (group.students.length === 0 || saving) return;
    // Save ke samay taaza role jaanch — purana cache/profile
    // ho to bhi teacher/principal pichhli tarikh nahi badlega.
    if (attendanceReadOnly || !(await canEditAttendanceDate(date, profile?.id))) {
      toast(pastReadOnlyMessage, { tone: "error" });
      return;
    }
    if (loadFailed || date > todayISO()) {
      toast(
        hi
          ? loadFailed
            ? "उपस्थिति लोड नहीं हुई है, इसलिए सहेजना रोका गया है। कृपया फिर प्रयास कीजिए।"
            : "आने वाले दिन की उपस्थिति नहीं लगाई जा सकती।"
          : loadFailed
            ? "Attendance did not load, so saving is blocked. Please try again."
            : "Attendance cannot be marked for a future date.",
        { tone: "error" }
      );
      return;
    }
    setSaving(true);
    try {
      const rows = group.students.map((s) => ({
        student_id: s.id,
        batch_id: s.batch_id || null,
        date,
        status: marks[s.id] || "present",
        remark: (marks[s.id] === "leave" ? remarks[s.id]?.trim() : null) || null,
        marked_by: profile?.id || null,
      }));
      const { error } = await sb
        .from("attendance")
        .upsert(rows, { onConflict: "student_id,date" });
      if (error) throw error;
      invalidateCache("dash:");
      const p = group.students.filter((s) => (marks[s.id] || "present") === "present").length;
      const a = group.students.filter((s) => marks[s.id] === "absent").length;
      const l = group.students.filter((s) => marks[s.id] === "leave").length;
      await logActivity({
        actor: profile,
        action: "attendance",
        tableName: "attendance",
        description: `Saved student attendance for ${date} (${group.name}: ${p} P, ${a} A, ${l} L)`,
      });
      const nextSaved = new Set([...savedIds, ...group.students.map((s) => s.id)]);
      setSavedIds(nextSaved);
      const idx = batchGroups.findIndex((g) => g.id === group.id);
      const ordered = [...batchGroups.slice(idx + 1), ...batchGroups.slice(0, idx)];
      const nextGroup = ordered.find(
        (g) => g.students.length > 0 && !isGroupSaved(g, nextSaved)
      );
      setOpenBatchId(nextGroup ? nextGroup.id : null);
      toast(
        hi
          ? `${group.name} की उपस्थिति सहेज दी गई है (${p} उपस्थित · ${a} अनुपस्थित · ${l} अवकाश)।`
          : `Attendance saved for ${group.name} (${p} P · ${a} A · ${l} L).`,
        { tone: "success" }
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      toast(
        hi
          ? `उपस्थिति सहेजी नहीं जा सकी: ${msg}`
          : `Could not save attendance: ${msg}`,
        { tone: "error" }
      );
    } finally {
      setSaving(false);
    }
  };

  const openGroup = batchGroups.find((g) => g.id === openBatchId) || null;

  const saveStaffAttendance = async () => {
    if (attendanceReadOnly || !(await canEditAttendanceDate(date, profile?.id))) {
      toast(pastReadOnlyMessage, { tone: "error" });
      return;
    }
    if (loadFailed || date > todayISO()) {
      toast(
        hi
          ? "उपस्थिति लोड नहीं हुई है या तारीख़ आगे की है, इसलिए सहेजना रोका गया है।"
          : "Attendance did not load or the date is in the future, so saving is blocked.",
        { tone: "error" }
      );
      return;
    }
    setSaving(true);
    try {
      const tRows = teachers
        .filter((x) => x.active)
        .map((x) => ({
          teacher_id: x.id,
          date,
          status: tMarks[x.id] || "present",
          marked_by: profile?.id || null,
        }));
      const sRows = staff
        .filter((x) => x.active)
        .map((x) => ({
          staff_id: x.id,
          date,
          status: sMarks[x.id] || "present",
          marked_by: profile?.id || null,
        }));
      const ops = [];
      if (tRows.length > 0) {
        ops.push(sb.from("teacher_attendance").upsert(tRows, { onConflict: "teacher_id,date" }));
      }
      if (sRows.length > 0) {
        ops.push(sb.from("staff_attendance").upsert(sRows, { onConflict: "staff_id,date" }));
      }
      const results = await Promise.all(ops);
      const err = results.find((r) => r.error)?.error;
      if (err) throw err;
      await logActivity({
        actor: profile,
        action: "attendance",
        tableName: "teacher_attendance",
        description: `Saved faculty & staff attendance for ${date}`,
      });
      toast(hi ? "शिक्षक और स्टाफ की उपस्थिति सहेज दी गई है।" : "Staff & faculty attendance saved", { tone: "success" });
    } catch (err) {
      toast(err instanceof Error ? err.message : hi ? "उपस्थिति सहेजी नहीं जा सकी।" : "Failed to save staff attendance", { tone: "error" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <SegmentedTabs
          active={tab}
          onChange={(id) =>
            setTab(id as "students" | "staff" | "library" | "reports")
          }
          tabs={[
            { id: "students", label: hi ? "विद्यार्थी उपस्थिति" : "Student Attendance" },
            ...(canLibraryAttendance
              ? [{ id: "library", label: hi ? "लाइब्रेरी उपस्थिति" : "Library Attendance" }]
              : []),
            ...(isManager
              ? [{ id: "staff", label: hi ? "शिक्षक और स्टाफ" : "Faculty & Staff" }]
              : []),
            { id: "reports", label: hi ? "रिपोर्ट और लंबी अनुपस्थिति" : "Reports & Streaks" },
          ]}
        />

        <div className="flex items-center gap-2">
          <Input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="w-auto tabular-nums"
          />
        </div>
      </div>

      {/* Horizontal Touch Date Scroller */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {recentDays.map((d) => {
          const active = d.iso === date;
          return (
            <button
              key={d.iso}
              type="button"
              onClick={() => setDate(d.iso)}
              className={cn(
                "min-w-[54px] min-h-[58px] px-2.5 py-2 rounded-xl flex flex-col items-center justify-center border transition-colors cursor-pointer shrink-0 tabular-nums",
                active
                  ? "bg-navy-900 text-white border-navy-900 dark:bg-gold-500 dark:text-navy-950 dark:border-gold-500"
                  : "bg-white dark:bg-[#101B2E] border-slate-200 dark:border-[#1F2F47] text-slate-700 dark:text-slate-300"
              )}
            >
              <span className="text-[11px] opacity-80">{d.day}</span>
              <span className="text-sm font-bold">{d.num}</span>
            </button>
          );
        })}
      </div>

      {isPastDate && tab !== "reports" && (
        <div
          role="status"
          className={cn(
            "rounded-xl border px-3.5 py-3 text-sm font-medium flex items-start gap-2.5",
            attendanceReadOnly
              ? "border-amber-300 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/20 text-amber-900 dark:text-amber-200"
              : "border-emerald-300 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/20 text-emerald-900 dark:text-emerald-200"
          )}
        >
          {attendanceReadOnly ? (
            <Lock size={18} className="shrink-0 mt-0.5" />
          ) : (
            <ShieldCheck size={18} className="shrink-0 mt-0.5" />
          )}
          <span>
            {attendanceReadOnly
              ? pastReadOnlyMessage
              : hi
                ? "यह पिछली तारीख़ है। पिछली तारीख़ की उपस्थिति केवल Admin बदल सकता है — आप Admin हैं, इसलिए आप बदल सकते हैं। Principal और teacher केवल आज की उपस्थिति बदल सकते हैं।"
                : "This is a past date. Only the Admin can change past attendance — you are the Admin, so you can change it. Principal and teachers can change only today's attendance."}
            {" "}
            <span className="opacity-80">
              ({hi ? "आपका login" : "Your login"}: {profile?.name || "—"} · {normalizeRole(profile?.role) || "—"})
            </span>
          </span>
        </div>
      )}

      {tab === "students" && (
        <Card>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 flex-1">
              <Select
                value={batchId}
                onChange={(e) => {
                  setBatchId(e.target.value);
                  if (e.target.value !== "all") setOpenBatchId(e.target.value);
                }}
              >
                <option value="all">{hi ? "मेरे सभी बैच" : "All my batches"}</option>
                {visibleBatches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
              <div className="relative">
                <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <Input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={hi ? "विद्यार्थी खोजिए…" : "Filter student..."}
                  className="pl-9"
                />
              </div>
            </div>

            <div className="flex items-center gap-3">
              <div className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
                <span className="text-emerald-700 dark:text-emerald-400 font-semibold">{counts.p} P</span>
                {" · "}
                <span className="text-rose-700 dark:text-rose-400 font-semibold">{counts.a} A</span>
                {" · "}
                <span className="text-amber-700 dark:text-amber-400 font-semibold">{counts.l} L</span>
              </div>
              <Button size="sm" variant="secondary" disabled={attendanceReadOnly} onClick={() => markAllPresent()}>
                <CheckCheck size={14} /> {hi ? "सब उपस्थित" : "All Present"}
              </Button>
            </div>
          </div>

          {loading ? (
            <TableSkeleton rows={6} />
          ) : batchGroups.length === 0 ? (
            <EmptyState
              icon={<CalendarCheck size={20} />}
              title={hi ? "कोई सक्रिय विद्यार्थी नहीं मिला" : "No active students found"}
              description={
                !isManager && visibleBatches.length === 0
                  ? hi
                    ? "आपको अभी कोई बैच नहीं दिया गया है। कृपया Admin से अपने बैच का टिक लगवाइए।"
                    : "No batch has been given to you yet. Please ask the Admin to tick your batch."
                  : hi
                    ? "दैनिक उपस्थिति लगाने के लिए विद्यार्थियों को बैच में जोड़िए।"
                    : "Assign students to a batch to start marking daily attendance."
              }
            />
          ) : (
            <div className="space-y-3">
              {batchGroups.map((g) => {
                const open = openBatchId === g.id;
                const saved = isGroupSaved(g);
                const gp = g.students.filter(
                  (s) => (marks[s.id] || "present") === "present"
                ).length;
                const ga = g.students.filter((s) => marks[s.id] === "absent").length;
                const gl = g.students.filter((s) => marks[s.id] === "leave").length;
                return (
                  <div
                    key={g.id}
                    className="rounded-xl border border-slate-200 dark:border-[#1F2F47] overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => setOpenBatchId(open ? null : g.id)}
                      className="w-full flex items-center justify-between gap-3 px-3.5 py-3 text-left cursor-pointer bg-slate-50 dark:bg-[#0D1626]"
                      aria-expanded={open}
                    >
                      <span className="min-w-0">
                        <span className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                            {g.name}
                          </span>
                          {g.students.length > 0 &&
                            (saved ? (
                              <StatusText tone="success">
                                {hi ? "लग चुकी ✓" : "Marked ✓"}
                              </StatusText>
                            ) : (
                              <StatusText tone="warning">
                                {hi ? "अभी नहीं लगी" : "Not marked yet"}
                              </StatusText>
                            ))}
                        </span>
                        <span className="block text-xs text-slate-500 tabular-nums mt-0.5">
                          {hi
                            ? `${g.students.length} विद्यार्थी · ${gp} उपस्थित · ${ga} अनुपस्थित · ${gl} अवकाश`
                            : `${g.students.length} students · ${gp} P · ${ga} A · ${gl} L`}
                        </span>
                      </span>
                      <ChevronDown
                        size={18}
                        className={cn(
                          "shrink-0 text-slate-500 transition-transform",
                          open && "rotate-180"
                        )}
                      />
                    </button>

                    {open && (
                      <div className="px-3.5 pb-3.5">
                        {g.students.length === 0 ? (
                          <p className="py-3 text-sm text-slate-500">
                            {hi
                              ? "इस बैच में कोई सक्रिय विद्यार्थी नहीं है।"
                              : "No active students in this batch."}
                          </p>
                        ) : (
                          <>
                            <div className="flex justify-end pt-3">
                              <Button
                                size="sm"
                                variant="secondary"
                                disabled={attendanceReadOnly}
                                onClick={() => markAllPresent(g.students)}
                              >
                                <CheckCheck size={14} />
                                {hi ? "सब उपस्थित" : "All Present"}
                              </Button>
                            </div>
                            <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
                              {g.students.map((s) => {
                                const st: StudentStatus = marks[s.id] || "present";
                                return (
                                  <div
                                    key={s.id}
                                    className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                                  >
                                    <div className="min-w-0">
                                      <div className="flex items-center gap-2">
                                        <span className="text-sm font-medium text-slate-900 dark:text-white truncate">
                                          {s.name}
                                        </span>
                                        {savedIds.has(s.id) && (
                                          <StatusText tone="success">
                                            {hi ? "सहेजी गई" : "Saved"}
                                          </StatusText>
                                        )}
                                      </div>
                                      {s.admission_no && (
                                        <div className="text-xs text-slate-500 truncate tabular-nums">
                                          {s.admission_no}
                                        </div>
                                      )}
                                    </div>

                                    <div className="flex items-center gap-2 shrink-0">
                                      {(["present", "absent", "leave"] as StudentStatus[]).map(
                                        (opt) => {
                                          const active = st === opt;
                                          const label =
                                            opt === "present" ? "P" : opt === "absent" ? "A" : "L";
                                          const activeStyle =
                                            opt === "present"
                                              ? "bg-emerald-700 text-white border-emerald-700"
                                              : opt === "absent"
                                                ? "bg-rose-700 text-white border-rose-700"
                                                : "bg-amber-600 text-white border-amber-600";
                                          return (
                                            <button
                                              key={opt}
                                              type="button"
                                              disabled={attendanceReadOnly}
                                              onClick={() => {
                                                setMarks((m) => ({ ...m, [s.id]: opt }));
                                                setSavedIds((prev) => {
                                                  const next = new Set(prev);
                                                  next.delete(s.id);
                                                  return next;
                                                });
                                              }}
                                              className={cn(
                                                "min-w-[48px] min-h-[44px] rounded-lg border text-sm font-bold transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-60",
                                                active
                                                  ? activeStyle
                                                  : "bg-white dark:bg-[#0D1626] border-slate-200 dark:border-[#243651] text-slate-600 dark:text-slate-300"
                                              )}
                                            >
                                              {label}
                                            </button>
                                          );
                                        }
                                      )}
                                    </div>
                                    {st === "leave" && (
                                      <div className="sm:w-48">
                                        <Input
                                          disabled={attendanceReadOnly}
                                          placeholder={
                                            hi
                                              ? "अवकाश का कारण (वैकल्पिक)"
                                              : "Leave reason (optional)"
                                          }
                                          value={remarks[s.id] || ""}
                                          onChange={(e) =>
                                            setRemarks((r) => ({ ...r, [s.id]: e.target.value }))
                                          }
                                          className="min-h-[38px] text-xs"
                                        />
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                            <Button
                              size="lg"
                              disabled={saving || attendanceReadOnly}
                              onClick={() => saveBatch(g)}
                              className="w-full sm:w-auto mt-2"
                            >
                              <Save size={16} />
                              {saving
                                ? t("saving")
                                : hi
                                  ? "इस बैच की उपस्थिति सहेजिए"
                                  : "Save this batch's attendance"}
                            </Button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Today's absentees + SMS to parents */}
              <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/60 dark:bg-rose-950/20 px-3.5 py-3.5">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  {hi
                    ? `आज अनुपस्थित विद्यार्थी (${absentToday.length})`
                    : `Absent today (${absentToday.length})`}
                </h3>
                {absentToday.length === 0 ? (
                  <p className="text-xs text-slate-500 mt-1">
                    {hi
                      ? "सहेजी गई उपस्थिति में आज कोई अनुपस्थित नहीं है। उपस्थिति सहेजने के बाद अनुपस्थित विद्यार्थी यहाँ दिखेंगे।"
                      : "No absentees in the saved attendance. Absent students will appear here after you save attendance."}
                  </p>
                ) : (
                  <ul className="mt-2 space-y-1 text-sm text-slate-800 dark:text-slate-100">
                    {absentToday.map((s) => {
                      const mobile = s.father_mobile || s.mother_mobile || s.mobile;
                      const bName = batches.find((b) => b.id === s.batch_id)?.name;
                      return (
                        <li key={s.id} className="flex items-center justify-between gap-2">
                          <span className="truncate">
                            {s.name}
                            {bName ? (
                              <span className="text-xs text-slate-500"> · {bName}</span>
                            ) : null}
                          </span>
                          <span className="text-xs tabular-nums text-slate-500 shrink-0">
                            {mobile || (hi ? "मोबाइल नंबर नहीं है" : "No mobile number")}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
                <Button
                  size="lg"
                  disabled={absentToday.length === 0 || sendingSms}
                  onClick={sendAbsentSms}
                  className="w-full sm:w-auto mt-3"
                >
                  <Send size={16} />
                  {sendingSms
                    ? hi
                      ? "संदेश भेज रहे हैं..."
                      : "Sending..."
                    : hi
                      ? "अभिभावकों को SMS भेजिए"
                      : "Send SMS to parents"}
                </Button>
                {smsResult && (
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-2">{smsResult}</p>
                )}
              </div>
            </div>
          )}
        </Card>
      )}

      {tab === "staff" && isManager && (
        <div className="space-y-4">
          <Card>
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-3">
              {hi ? "शिक्षक" : "Teaching Faculty"}
            </h3>
            <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
              {teachers.filter((x) => x.active).map((tr) => {
                const st: StaffStatus = tMarks[tr.id] || "present";
                return (
                  <div key={tr.id} className="py-2.5 flex items-center justify-between gap-3">
                    <span className="text-sm font-medium text-slate-900 dark:text-white truncate">
                      {tr.name}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {(["present", "absent", "leave", "half_day"] as StaffStatus[]).map((opt) => {
                        const active = st === opt;
                        const label = opt === "present" ? "P" : opt === "absent" ? "A" : opt === "leave" ? "L" : "H";
                        const cls =
                          opt === "present"
                            ? "bg-emerald-700 text-white border-emerald-700"
                            : opt === "absent"
                              ? "bg-rose-700 text-white border-rose-700"
                              : opt === "leave"
                                ? "bg-amber-600 text-white border-amber-600"
                                : "bg-navy-800 text-white border-navy-800";
                        return (
                          <button
                            key={opt}
                            type="button"
                            disabled={attendanceReadOnly}
                            onClick={() => setTMarks((m) => ({ ...m, [tr.id]: opt }))}
                            className={cn(
                              "min-w-[44px] min-h-[42px] rounded-lg border text-xs font-bold cursor-pointer disabled:cursor-not-allowed disabled:opacity-60",
                              active
                                ? cls
                                : "bg-white dark:bg-[#0D1626] border-slate-200 dark:border-[#243651] text-slate-600 dark:text-slate-300"
                            )}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>

          <Card>
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-3">
              {hi ? "अन्य स्टाफ" : "Non-Teaching Staff"}
            </h3>
            <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
              {staff.filter((x) => x.active).map((stf) => {
                const st: StaffStatus = sMarks[stf.id] || "present";
                return (
                  <div key={stf.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 dark:text-white truncate">
                        {stf.name}
                      </div>
                      <div className="text-[11px] text-slate-500">{stf.post || "Staff"}</div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {(["present", "absent", "leave", "half_day"] as StaffStatus[]).map((opt) => {
                        const active = st === opt;
                        const label = opt === "present" ? "P" : opt === "absent" ? "A" : opt === "leave" ? "L" : "H";
                        const cls =
                          opt === "present"
                            ? "bg-emerald-700 text-white border-emerald-700"
                            : opt === "absent"
                              ? "bg-rose-700 text-white border-rose-700"
                              : opt === "leave"
                                ? "bg-amber-600 text-white border-amber-600"
                                : "bg-navy-800 text-white border-navy-800";
                        return (
                          <button
                            key={opt}
                            type="button"
                            disabled={attendanceReadOnly}
                            onClick={() => setSMarks((m) => ({ ...m, [stf.id]: opt }))}
                            className={cn(
                              "min-w-[44px] min-h-[42px] rounded-lg border text-xs font-bold cursor-pointer disabled:cursor-not-allowed disabled:opacity-60",
                              active
                                ? cls
                                : "bg-white dark:bg-[#0D1626] border-slate-200 dark:border-[#243651] text-slate-600 dark:text-slate-300"
                            )}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>
        </div>
      )}

      {tab === "library" && canLibraryAttendance && (
        <LibraryAttendancePanel date={date} />
      )}

      {tab === "reports" && (
        <AbsentStreakPanel
          students={students.filter(
            (s) => s.active && canAccessBatch(s.batch_id)
          )}
          batches={visibleBatches}
        />
      )}

      {/* Sticky Thumb-Zone Save Bar */}
      {(tab === "students" || tab === "staff") && (
      <div className="fixed bottom-[64px] lg:bottom-5 right-4 left-4 lg:left-auto z-20 flex justify-end pointer-events-none no-print">
        <Button
          size="lg"
          disabled={saving || attendanceReadOnly || (tab === "students" && (!openGroup || openGroup.students.length === 0))}
          onClick={() =>
            tab === "students"
              ? openGroup && saveBatch(openGroup)
              : saveStaffAttendance()
          }
          className="pointer-events-auto shadow-lg w-full sm:w-auto"
        >
          <Save size={16} />
          {saving
            ? t("saving")
            : tab === "students"
              ? hi
                ? "इस बैच की उपस्थिति सहेजिए"
                : "Save this batch's attendance"
              : hi
                ? "कर्मचारियों की उपस्थिति सहेजिए"
                : "Save Staff Attendance"}
        </Button>
      </div>
      )}
    </div>
  );
};
export default AttendanceView;
