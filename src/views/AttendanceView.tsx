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
import { sendQueuedSmsNowByDedupe } from "../lib/smsBridge";
import { canEditAttendanceDate, normalizeRole } from "../lib/attendanceGuard";
import type {
  Student,
  StudentBatchChange,
  StudentGap,
} from "../lib/types";

type StudentStatus = "present" | "absent" | "leave";
type StaffStatus = "present" | "absent" | "leave" | "half_day";

// Chuni tarikh par vidyarthi jis batch me the, usi ke saath.
type ScopedStudent = Student & { scopeBatchId: string | null };

const isMissingTableError = (
  error: { code?: string; message?: string } | null | undefined
): boolean =>
  !!error &&
  (error.code === "42P01" ||
    error.code === "PGRST205" ||
    /does not exist|schema cache|could not find the table/i.test(
      error.message || ""
    ));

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
  // Tarikh ke hisab se batch/antaral jaanch ke liye
  const [studentGaps, setStudentGaps] = useState<StudentGap[]>([]);
  const [batchChanges, setBatchChanges] = useState<StudentBatchChange[]>([]);
  const [savedBatchByStudent, setSavedBatchByStudent] = useState<
    Record<string, string | null>
  >({});
  // Anupasthit SMS ki sthiti (sms_queue se)
  const [absentSmsRows, setAbsentSmsRows] = useState<
    Array<{ student_id: string | null; status: string }>
  >([]);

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
  // Is mahine ki sahiji upasthiti — naam ke neeche upasthit din
  const [monthTeacherRows, setMonthTeacherRows] = useState<
    Array<{ teacher_id: string; date: string; status: StaffStatus }>
  >([]);
  const [monthStaffRows, setMonthStaffRows] = useState<
    Array<{ staff_id: string; date: string; status: StaffStatus }>
  >([]);

  /* ---------- चुनी तारीख़ का दायरा (batch / अंतराल / प्रवेश / छोड़ना) ---------- */

  // Us tarikh par vidyarthi kis batch me the: batch-change history
  // se. Tarikh se pehle ka aakhri badlav -> naya batch; koi badlav
  // na hua ho to pehle badlav ka purana batch, warna abhi wala.
  const batchOnDate = (st: Student, on: string): string | null => {
    const mine = batchChanges
      .filter((c) => c.student_id === st.id && !c.deleted_at)
      .sort(
        (a, b) =>
          a.change_date.localeCompare(b.change_date) ||
          (a.created_at || "").localeCompare(b.created_at || "")
      );
    if (mine.length === 0) return st.batch_id || null;
    const applied = mine.filter((c) => c.change_date <= on);
    if (applied.length > 0)
      return applied[applied.length - 1].to_batch_id || null;
    return mine[0].from_batch_id || st.batch_id || null;
  };

  // Antaral: from_date se band, to_date se phir shuru (us din aayenge)
  const gapOnDate = (st: Student, on: string): boolean =>
    studentGaps.some(
      (g) =>
        g.student_id === st.id &&
        !g.deleted_at &&
        g.from_date <= on &&
        (!g.to_date || on < g.to_date)
    );

  // Us tarikh par suchi me aane wale vidyarthi (khoj/batch chhantai
  // se pehle). Nishkriya vidyarthi pichhli tarikh par dikhenge, jab
  // ve aate the; aaj ke liye sirf sakriya.
  const allScopedStudents = useMemo<ScopedStudent[]>(() => {
    const today = todayISO();
    const out: ScopedStudent[] = [];
    students.forEach((st) => {
      const hasSavedRow = st.id in savedBatchByStudent;
      const scopeBatchId = hasSavedRow
        ? (savedBatchByStudent[st.id] ?? batchOnDate(st, date))
        : batchOnDate(st, date);
      // Adhikar: manager sab; teacher sirf tick wale batch ke.
      // Bina batch ke sirf manager ko.
      if (!isManager && (!scopeBatchId || !canAccessBatch(scopeBatchId)))
        return;
      if (isManager && scopeBatchId && !canAccessBatch(scopeBatchId))
        return;
      if (!hasSavedRow) {
        if (st.admission_date && date < st.admission_date) return;
        if (st.left_date && date >= st.left_date) return;
        if (gapOnDate(st, date)) return;
        if (!st.active && date >= today) return;
      }
      out.push({ ...st, scopeBatchId });
    });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    students,
    date,
    studentGaps,
    batchChanges,
    savedIds,
    savedBatchByStudent,
    isManager,
    canAccessBatch,
  ]);

  // Antaral ke kaaran us tarikh par suchi se bahar vidyarthi
  const gapStudentsOnDate = useMemo(() => {
    return students.filter((st) => {
      if (st.id in savedBatchByStudent) return false;
      if (st.admission_date && date < st.admission_date) return false;
      if (st.left_date && date >= st.left_date) return false;
      if (!gapOnDate(st, date)) return false;
      const scopeBatchId = batchOnDate(st, date);
      if (!isManager && (!scopeBatchId || !canAccessBatch(scopeBatchId)))
        return false;
      if (batchId !== "all" && scopeBatchId !== batchId) return false;
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [students, date, studentGaps, batchChanges, savedBatchByStudent, batchId, isManager, canAccessBatch]);

  // Manager ko sab batch; teacher/staff ko sirf tick kiye hue
  // batch (koi tick nahi = koi batch nahi). Pichhli tarikh ka band
  // batch bhi dikhega, jab usme us din ke vidyarthi hon.
  const visibleBatches = useMemo(() => {
    const scopedIds = new Set(
      allScopedStudents.map((st) => st.scopeBatchId).filter(Boolean)
    );
    return batches.filter(
      (b) => canAccessBatch(b.id) && (b.active || scopedIds.has(b.id))
    );
  }, [batches, canAccessBatch, allScopedStudents]);

  const activeStudents = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allScopedStudents.filter((s) => {
      if (batchId !== "all" && s.scopeBatchId !== batchId) return false;
      if (
        q &&
        !s.name.toLowerCase().includes(q) &&
        !(s.admission_no || "").toLowerCase().includes(q)
      )
        return false;
      return true;
    });
  }, [allScopedStudents, batchId, query]);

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
          const [attRes, gapRes, changeRes] = await Promise.all([
            sb
              .from("attendance")
              .select("student_id,status,remark,batch_id")
              .eq("date", date)
              .is("deleted_at", null),
            sb
              .from("student_gaps")
              .select("id,student_id,from_date,to_date,fee_mode,deleted_at")
              .is("deleted_at", null),
            sb
              .from("student_batch_changes")
              .select(
                "id,student_id,from_batch_id,to_batch_id,change_date,created_at,deleted_at"
              )
              .is("deleted_at", null),
          ]);
          if (!alive) return;
          const scopeError =
            (gapRes.error && !isMissingTableError(gapRes.error)
              ? gapRes.error
              : null) ||
            (changeRes.error && !isMissingTableError(changeRes.error)
              ? changeRes.error
              : null);
          if (attRes.error || scopeError) {
            setLoadFailed(true);
            toast(
              hi
                ? `उपस्थिति लोड नहीं हो सकी: ${(attRes.error || scopeError)?.message}`
                : `Could not load attendance: ${(attRes.error || scopeError)?.message}`,
              { tone: "error" }
            );
            return;
          }
          setLoadFailed(false);
          // Table na bani ho to purane tareeke se (abhi wala batch)
          setStudentGaps(
            gapRes.error ? [] : ((gapRes.data as StudentGap[]) || [])
          );
          setBatchChanges(
            changeRes.error
              ? []
              : ((changeRes.data as StudentBatchChange[]) || [])
          );
          const nextMarks: Record<string, StudentStatus> = {};
          const nextRemarks: Record<string, string> = {};
          const nextSaved = new Set<string>();
          const nextSavedBatch: Record<string, string | null> = {};
          ((attRes.data || []) as Array<{
            student_id: string;
            status: StudentStatus;
            remark?: string;
            batch_id?: string | null;
          }>).forEach((r) => {
            nextMarks[r.student_id] = r.status;
            if (r.remark) nextRemarks[r.student_id] = r.remark;
            nextSaved.add(r.student_id);
            nextSavedBatch[r.student_id] = r.batch_id || null;
          });
          setMarks(nextMarks);
          setRemarks(nextRemarks);
          setSavedIds(nextSaved);
          setSavedBatchByStudent(nextSavedBatch);
        } else if (tab === "staff" && isManager) {
          const monthStart = `${date.slice(0, 7)}-01`;
          const [y, m] = date.slice(0, 7).split("-").map(Number);
          const nextMonth = `${m === 12 ? y + 1 : y}-${String(
            m === 12 ? 1 : m + 1
          ).padStart(2, "0")}-01`;
          const [tRes, sRes, tmRes, smRes] = await Promise.all([
            sb.from("teacher_attendance").select("teacher_id,status").eq("date", date).is("deleted_at", null),
            sb.from("staff_attendance").select("staff_id,status").eq("date", date).is("deleted_at", null),
            sb
              .from("teacher_attendance")
              .select("teacher_id,date,status")
              .gte("date", monthStart)
              .lt("date", nextMonth)
              .is("deleted_at", null),
            sb
              .from("staff_attendance")
              .select("staff_id,date,status")
              .gte("date", monthStart)
              .lt("date", nextMonth)
              .is("deleted_at", null),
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
          setMonthTeacherRows(
            tmRes.error ? [] : ((tmRes.data as typeof monthTeacherRows) || [])
          );
          setMonthStaffRows(
            smRes.error ? [] : ((smRes.data as typeof monthStaffRows) || [])
          );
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
        students: activeStudents.filter((s) => s.scopeBatchId === b.id),
      }));
    const withoutBatch = activeStudents.filter(
      (s) =>
        !s.scopeBatchId ||
        !visibleBatches.some((b) => b.id === s.scopeBatchId)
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

  // Us tarikh ke anupasthit — sahije hue bhi, abhi na sahije hue
  // bhi (leave wale nahi). SMS sirf sahije hue ko jayega.
  const absentList = useMemo(
    () => allScopedStudents.filter((s) => marks[s.id] === "absent"),
    [allScopedStudents, marks]
  );
  const savedAbsent = useMemo(
    () => absentList.filter((s) => savedIds.has(s.id)),
    [absentList, savedIds]
  );

  const loadAbsentSmsRows = async () => {
    const { data, error } = await sb
      .from("sms_queue")
      .select("student_id,status")
      .eq("kind", "absent_alert")
      .like("dedupe_key", `absent-%-${date}`);
    if (!error)
      setAbsentSmsRows(
        (data as Array<{ student_id: string | null; status: string }>) || []
      );
  };

  useEffect(() => {
    if (tab !== "students") return;
    void loadAbsentSmsRows();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, date]);

  const absentSmsBadge = (st: ScopedStudent): string => {
    const mobile = smsMobile(st.father_mobile || st.mother_mobile || st.mobile);
    if (!mobile) return hi ? "नंबर नहीं है" : "No number";
    const row = absentSmsRows.find((r) => r.student_id === st.id);
    if (!row) return hi ? "SMS नहीं भेजा गया" : "SMS not sent";
    if (row.status === "sent") return hi ? "SMS भेजा गया ✓" : "SMS sent ✓";
    if (row.status === "pending")
      return hi ? "SMS कतार में है" : "SMS in queue";
    if (row.status === "failed") return hi ? "SMS नहीं गया" : "SMS failed";
    return hi ? "SMS नहीं भेजा गया" : "SMS not sent";
  };

  const sendAbsentSms = async () => {
    if (savedAbsent.length === 0 || sendingSms) return;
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
    for (const s of savedAbsent) {
      const mobile = smsMobile(s.father_mobile || s.mother_mobile || s.mobile);
      if (!mobile) {
        noMobile++;
        continue;
      }
      // Settings ke Templates wala sandesh; lamba ho to naam chhota
      // karke ek hi SMS me aayega.
      const batch = batches.find((b) => b.id === s.scopeBatchId);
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
      if (!error) {
        queued++;
        await sendQueuedSmsNowByDedupe(`absent-${s.id}-${date}`);
      }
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
    void loadAbsentSmsRows();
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

  // Sahijne se pehle ki jaanch — pichhli tarikh sirf Admin.
  const guardSave = async (): Promise<boolean> => {
    if (attendanceReadOnly || !(await canEditAttendanceDate(date, profile?.id))) {
      toast(pastReadOnlyMessage, { tone: "error" });
      return false;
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
      return false;
    }
    return true;
  };

  // Diye gaye vidyarthiyon ki upasthiti sahijiye; batch_id wahi jo
  // us tarikh par tha (scopeBatchId).
  const saveStudents = async (
    list: ScopedStudent[],
    label: string
  ): Promise<boolean> => {
    if (list.length === 0 || saving) return false;
    if (!(await guardSave())) return false;
    setSaving(true);
    try {
      const rows = list.map((st) => ({
        student_id: st.id,
        batch_id: st.scopeBatchId || null,
        date,
        status: marks[st.id] || "present",
        remark:
          (marks[st.id] === "leave" ? remarks[st.id]?.trim() : null) || null,
        marked_by: profile?.id || null,
      }));
      const { error } = await sb
        .from("attendance")
        .upsert(rows, { onConflict: "student_id,date" });
      if (error) throw error;
      invalidateCache("dash:");
      const p = list.filter((st) => (marks[st.id] || "present") === "present").length;
      const a = list.filter((st) => marks[st.id] === "absent").length;
      const l = list.filter((st) => marks[st.id] === "leave").length;
      await logActivity({
        actor: profile,
        action: "attendance",
        tableName: "attendance",
        description: `Saved student attendance for ${date} (${label}: ${p} P, ${a} A, ${l} L)`,
      });
      setSavedIds((prev) => new Set([...prev, ...list.map((st) => st.id)]));
      setSavedBatchByStudent((prev) => {
        const next = { ...prev };
        list.forEach((st) => {
          next[st.id] = st.scopeBatchId || null;
        });
        return next;
      });
      toast(
        hi
          ? `${label} की उपस्थिति सहेज दी गई है (${p} उपस्थित · ${a} अनुपस्थित · ${l} अवकाश)।`
          : `Attendance saved for ${label} (${p} P · ${a} A · ${l} L).`,
        { tone: "success" }
      );
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      toast(
        hi
          ? `उपस्थिति सहेजी नहीं जा सकी: ${msg}`
          : `Could not save attendance: ${msg}`,
        { tone: "error" }
      );
      return false;
    } finally {
      setSaving(false);
    }
  };

  // Save one batch, collapse it, and open the next unmarked batch.
  const saveBatch = async (group: (typeof batchGroups)[number]) => {
    const ok = await saveStudents(group.students, group.name);
    if (!ok) return;
    const nextSaved = new Set([
      ...savedIds,
      ...group.students.map((st) => st.id),
    ]);
    const idx = batchGroups.findIndex((g) => g.id === group.id);
    const ordered = [...batchGroups.slice(idx + 1), ...batchGroups.slice(0, idx)];
    const nextGroup = ordered.find(
      (g) => g.students.length > 0 && !isGroupSaved(g, nextSaved)
    );
    setOpenBatchId(nextGroup ? nextGroup.id : null);
  };

  // Sab batch ek saath (khoj/batch chhantai ke bina, adhikar wale sab)
  const saveAllBatches = async () => {
    await saveStudents(
      allScopedStudents,
      hi ? "सभी बैच" : "All batches"
    );
  };

  const openGroup = batchGroups.find((g) => g.id === openBatchId) || null;

  const saveStaffAttendance = async (
    kind: "teacher" | "staff" | "both" = "both"
  ) => {
    if (!(await guardSave())) return;
    setSaving(true);
    try {
      const tRows =
        kind === "staff"
          ? []
          : teachers
              .filter((x) => x.active)
              .map((x) => ({
                teacher_id: x.id,
                date,
                status: tMarks[x.id] || "present",
                marked_by: profile?.id || null,
              }));
      const sRows =
        kind === "teacher"
          ? []
          : staff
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
        tableName:
          kind === "staff" ? "staff_attendance" : "teacher_attendance",
        description:
          kind === "teacher"
            ? `Saved teacher attendance for ${date}`
            : kind === "staff"
              ? `Saved staff attendance for ${date}`
              : `Saved faculty & staff attendance for ${date}`,
      });
      // Is mahine ke upasthit din turant taze dikhen
      if (tRows.length > 0) {
        setMonthTeacherRows((prev) => [
          ...prev.filter((r) => r.date !== date),
          ...tRows.map((r) => ({
            teacher_id: r.teacher_id,
            date,
            status: r.status,
          })),
        ]);
      }
      if (sRows.length > 0) {
        setMonthStaffRows((prev) => [
          ...prev.filter((r) => r.date !== date),
          ...sRows.map((r) => ({
            staff_id: r.staff_id,
            date,
            status: r.status,
          })),
        ]);
      }
      toast(
        hi
          ? kind === "teacher"
            ? "शिक्षकों की उपस्थिति सहेज दी गई है।"
            : kind === "staff"
              ? "स्टाफ की उपस्थिति सहेज दी गई है।"
              : "शिक्षक और स्टाफ की उपस्थिति सहेज दी गई है।"
          : kind === "teacher"
            ? "Teacher attendance saved"
            : kind === "staff"
              ? "Staff attendance saved"
              : "Staff & faculty attendance saved",
        { tone: "success" }
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : hi ? "उपस्थिति सहेजी नहीं जा सकी।" : "Failed to save staff attendance", { tone: "error" });
    } finally {
      setSaving(false);
    }
  };

  // Is mahine upasthit din (aadha din = 0.5); aaj ka na-sahija
  // badlav bhi gin liya jata hai.
  const monthPresentDays = (
    rows: Array<{ date: string; status: StaffStatus }>,
    current: StaffStatus
  ): number => {
    const value = (st: StaffStatus) =>
      st === "present" ? 1 : st === "half_day" ? 0.5 : 0;
    let total = 0;
    let hasDateRow = false;
    rows.forEach((r) => {
      if (r.date === date) {
        hasDateRow = true;
        total += value(current);
      } else {
        total += value(r.status);
      }
    });
    if (!hasDateRow && date <= todayISO()) total += value(current);
    return total;
  };
  const formatDays = (n: number): string =>
    Number.isInteger(n) ? String(n) : n.toFixed(1);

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
            className="w-full sm:w-auto tabular-nums"
          />
        </div>
      </div>

      {/* Horizontal Touch Date Scroller */}
      <div className="grid grid-cols-7 gap-1.5">
        {recentDays.map((d) => {
          const active = d.iso === date;
          return (
            <button
              key={d.iso}
              type="button"
              onClick={() => setDate(d.iso)}
              className={cn(
                "min-w-0 min-h-[56px] px-0.5 py-2 rounded-xl flex flex-col items-center justify-center border transition-colors cursor-pointer tabular-nums",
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
                    {!b.active ? (hi ? " (बंद)" : " (inactive)") : ""}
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

          <div className="flex flex-wrap items-center gap-2 mb-3">
            <Button
              size="sm"
              disabled={
                saving || attendanceReadOnly || allScopedStudents.length === 0
              }
              onClick={saveAllBatches}
            >
              <Save size={14} />
              {saving
                ? t("saving")
                : hi
                  ? "सब बैच सहेजिए"
                  : "Save All Batches"}
            </Button>
            <span className="text-xs text-slate-500 tabular-nums">
              {hi
                ? `${allScopedStudents.length} विद्यार्थी इस तारीख़ की सूची में हैं`
                : `${allScopedStudents.length} students on this date's list`}
            </span>
          </div>
          {gapStudentsOnDate.length > 0 && (
            <p className="text-xs text-amber-700 dark:text-amber-400 mb-3">
              {hi
                ? `अंतराल में हैं, इसलिए इस तारीख़ की सूची में नहीं हैं: ${gapStudentsOnDate.map((st) => st.name).join(", ")}`
                : `On gap, so not on this date's list: ${gapStudentsOnDate.map((st) => st.name).join(", ")}`}
            </p>
          )}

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
                                    className="py-3 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5"
                                  >
                                    <div className="min-w-0 flex-1 basis-32">
                                      <div className="flex items-center gap-2">
                                        <span className="text-sm font-medium text-slate-900 dark:text-white truncate">
                                          {s.name}
                                        </span>
                                        {savedIds.has(s.id) && (
                                          <StatusText tone="success">
                                            {hi ? "सहेजी गई" : "Saved"}
                                          </StatusText>
                                        )}
                                        {!s.active && (
                                          <StatusText tone="warning">
                                            {hi
                                              ? "निष्क्रिय (पुरानी तारीख़)"
                                              : "Inactive (past date)"}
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
                                                "w-11 h-11 sm:w-12 shrink-0 inline-flex items-center justify-center rounded-lg border text-sm font-bold transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-60",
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
                                      <div className="w-full sm:w-48 shrink-0">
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

              {/* Absentees (saved + unsaved) + SMS to parents */}
              <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/60 dark:bg-rose-950/20 px-3.5 py-3.5">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  {hi
                    ? `अनुपस्थित विद्यार्थी (${absentList.length})`
                    : `Absent students (${absentList.length})`}
                </h3>
                {absentList.length === 0 ? (
                  <p className="text-xs text-slate-500 mt-1">
                    {hi
                      ? "इस तारीख़ पर कोई अनुपस्थित नहीं है।"
                      : "No absentees on this date."}
                  </p>
                ) : (
                  <ul className="mt-2 space-y-1.5 text-sm text-slate-800 dark:text-slate-100">
                    {absentList.map((s) => {
                      const mobile =
                        s.father_mobile || s.mother_mobile || s.mobile;
                      const bName = batches.find(
                        (b) => b.id === s.scopeBatchId
                      )?.name;
                      const unsaved = !savedIds.has(s.id);
                      return (
                        <li
                          key={s.id}
                          className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1"
                        >
                          <span className="truncate min-w-0">
                            {s.name}
                            {bName ? (
                              <span className="text-xs text-slate-500">
                                {" "}
                                · {bName}
                              </span>
                            ) : null}
                          </span>
                          <span className="flex items-center gap-1.5 shrink-0">
                            {unsaved && (
                              <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300">
                                {hi ? "सहेजा नहीं गया" : "Not saved"}
                              </span>
                            )}
                            <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                              {absentSmsBadge(s)}
                            </span>
                            <span className="text-xs tabular-nums text-slate-500">
                              {mobile ||
                                (hi
                                  ? "मोबाइल नंबर नहीं है"
                                  : "No mobile number")}
                            </span>
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
                {absentList.some((s) => !savedIds.has(s.id)) && (
                  <p className="text-xs text-slate-500 mt-2">
                    {hi
                      ? "SMS केवल सहेजी गई अनुपस्थिति पर जाएगा — पहले उपस्थिति सहेजिए।"
                      : "SMS goes only for saved absences — please save attendance first."}
                  </p>
                )}
                <Button
                  size="lg"
                  disabled={savedAbsent.length === 0 || sendingSms}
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
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium text-slate-900 dark:text-white truncate">
                        {tr.name}
                      </div>
                      <div className="text-[11px] text-slate-500 tabular-nums">
                        {hi
                          ? `इस महीने उपस्थित: ${formatDays(monthPresentDays(monthTeacherRows.filter((r) => r.teacher_id === tr.id), st))} दिन`
                          : `Present this month: ${formatDays(monthPresentDays(monthTeacherRows.filter((r) => r.teacher_id === tr.id), st))} days`}
                      </div>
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
                            onClick={() => setTMarks((m) => ({ ...m, [tr.id]: opt }))}
                            className={cn(
                              "w-10 h-11 sm:w-11 shrink-0 inline-flex items-center justify-center rounded-lg border text-xs font-bold cursor-pointer disabled:cursor-not-allowed disabled:opacity-60",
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
            <Button
              size="lg"
              disabled={saving || attendanceReadOnly}
              onClick={() => saveStaffAttendance("teacher")}
              className="w-full sm:w-auto mt-3"
            >
              <Save size={16} />
              {saving
                ? t("saving")
                : hi
                  ? "शिक्षकों की उपस्थिति सहेजिए"
                  : "Save Teacher Attendance"}
            </Button>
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
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium text-slate-900 dark:text-white truncate">
                        {stf.name}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {stf.post || (hi ? "स्टाफ" : "Staff")}
                      </div>
                      <div className="text-[11px] text-slate-500 tabular-nums">
                        {hi
                          ? `इस महीने उपस्थित: ${formatDays(monthPresentDays(monthStaffRows.filter((r) => r.staff_id === stf.id), st))} दिन`
                          : `Present this month: ${formatDays(monthPresentDays(monthStaffRows.filter((r) => r.staff_id === stf.id), st))} days`}
                      </div>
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
                              "w-10 h-11 sm:w-11 shrink-0 inline-flex items-center justify-center rounded-lg border text-xs font-bold cursor-pointer disabled:cursor-not-allowed disabled:opacity-60",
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
            <Button
              size="lg"
              disabled={saving || attendanceReadOnly}
              onClick={() => saveStaffAttendance("staff")}
              className="w-full sm:w-auto mt-3"
            >
              <Save size={16} />
              {saving
                ? t("saving")
                : hi
                  ? "स्टाफ की उपस्थिति सहेजिए"
                  : "Save Staff Attendance"}
            </Button>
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
        <div className="fixed bottom-[calc(70px+env(safe-area-inset-bottom))] lg:bottom-5 right-3 left-3 lg:left-auto z-20 flex justify-end gap-2 pointer-events-none no-print">
          {tab === "students" ? (
            <>
              <Button
                size="lg"
                variant="secondary"
                disabled={
                  saving || attendanceReadOnly || allScopedStudents.length === 0
                }
                onClick={saveAllBatches}
                className="pointer-events-auto shadow-lg flex-1 sm:flex-none"
              >
                <Save size={16} />
                {hi ? "सब बैच सहेजिए" : "Save All Batches"}
              </Button>
              <Button
                size="lg"
                disabled={
                  saving ||
                  attendanceReadOnly ||
                  !openGroup ||
                  openGroup.students.length === 0
                }
                onClick={() => openGroup && saveBatch(openGroup)}
                className="pointer-events-auto shadow-lg flex-1 sm:flex-none"
              >
                <Save size={16} />
                {saving
                  ? t("saving")
                  : hi
                    ? "इस बैच की सहेजिए"
                    : "Save This Batch"}
              </Button>
            </>
          ) : (
            <>
              <Button
                size="lg"
                variant="secondary"
                disabled={saving || attendanceReadOnly}
                onClick={() => saveStaffAttendance("teacher")}
                className="pointer-events-auto shadow-lg flex-1 sm:flex-none"
              >
                <Save size={16} />
                {hi ? "शिक्षक सहेजिए" : "Save Teachers"}
              </Button>
              <Button
                size="lg"
                disabled={saving || attendanceReadOnly}
                onClick={() => saveStaffAttendance("staff")}
                className="pointer-events-auto shadow-lg flex-1 sm:flex-none"
              >
                <Save size={16} />
                {saving
                  ? t("saving")
                  : hi
                    ? "स्टाफ सहेजिए"
                    : "Save Staff"}
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  );
};
export default AttendanceView;
