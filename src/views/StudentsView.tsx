import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Plus,
  Search,
  Phone,
  MessageCircle,
  Edit3,
  Power,
  Award,
  IdCard,
  FileText,
  GraduationCap,
  Layers,
  Trash2,
  Clock,
  History,
  ArrowRight,
  Send,
  Upload,
  CalendarCheck,
  RotateCcw,
  IndianRupee,
  Users,
  ChevronDown,
} from "lucide-react";
import { sb } from "../lib/supabase";
import { useAppData } from "../lib/appContext";
import { useI18n } from "../lib/i18n";
import { logActivity } from "../lib/activity";
import { capOwedForGap, paymentExtraOf } from "../lib/gapFees";
import {
  renderSmsTemplate,
  renderTemplate,
  smsAmount,
  smsDate,
  smsFirstName,
  smsMobile,
} from "../lib/templates";
import { queueTemplateSms } from "../lib/smsBridge";
import {
  downloadFile,
  formatDate,
  formatINR,
  formatMonthLabel,
  todayISO,
  toCSV,
  whatsappUrl,
} from "../lib/utils";
import type {
  Batch,
  FeePayment,
  GapFeeMode,
  Student,
  StudentBatchChange,
  StudentGap,
} from "../lib/types";
import {
  StudentDocumentSheet,
  type StudentDocType,
} from "../components/Documents";
import { BehaviourNotes } from "../components/BehaviourNotes";
import { StudentDocumentsPanel } from "../components/port/StudentDocuments";
import {
  EditableAvatar,
  PhotoField,
  emptyPhotoChange,
  type PhotoChange,
} from "../components/PhotoCrop";
import {
  BulkAdmissionSheet,
  NewSessionSheet,
} from "../components/StudentBulk";
import { applyPhotoChange } from "../lib/photo";
import {
  BATCH_DAYS_EN,
  BATCH_DAYS_HI,
  batchDaysText,
  batchScheduleLabel,
  batchTimingText,
  parseBatchDays,
  parseBatchTiming,
} from "../lib/batchSchedule";
import { TimeSelect } from "../components/TimeSelect";
import {
  NameConfirmSheet,
  nameMatches,
  type NameConfirmRequest,
} from "../components/NameConfirm";
import {
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  SectionHeader,
  SegmentedTabs,
  Select,
  Sheet,
  StatusText,
  Textarea,
  useToast,
} from "../components/ui/Primitives";

/* ---------- Student gap / batch change helpers ---------- */

// Migration (schema_student_gap.sql / schema_batch_change.sql) abhi Run
// na hua ho to table nahi milegi — app toote nahi, purane tareeke se
// kaam hoga aur notice aayega.
const isMissingTableError = (
  error: { code?: string; message?: string } | null | undefined
): boolean =>
  !!error &&
  (error.code === "42P01" ||
    error.code === "PGRST205" ||
    /does not exist|schema cache|could not find the table/i.test(
      error.message || ""
    ));

const feeModeLabel = (mode: GapFeeMode | string, hi: boolean): string => {
  if (mode === "waived")
    return hi ? "आधे महीने की फीस भी माफ़" : "Partial month fee waived";
  if (mode === "full")
    return hi ? "आधे महीने की भी पूरी फीस" : "Full fee for the partial month";
  return hi ? "दिनों के अनुसार फीस" : "Fee by days attended";
};

// 'YYYY-MM' me mahine jodo/ghatao
const addMonthsYM = (ym: string, months: number): string => {
  const [y, m] = ym.slice(0, 7).split("-").map(Number);
  const d = new Date(y, m - 1 + months, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

// Gap ke din = to_date - from_date (schema ke hisab se)
const gapDayCount = (from: string, to: string): number =>
  Math.round(
    (new Date(`${to}T00:00:00`).getTime() -
      new Date(`${from}T00:00:00`).getTime()) /
      86400000
  );


/* ---------- लिंग / धर्म / वर्ग / प्रवेश क्रमांक ---------- */

// Database me gender 'male'/'female'/'other' rehta hai; purane
// record me 'Male'/'Female' bhi ho sakta hai — load par map kijiye.
const normalizeGender = (v?: string | null): string => {
  const g = (v || "").trim().toLowerCase();
  if (["male", "m", "boy", "लड़का", "पुरुष"].includes(g)) return "male";
  if (["female", "f", "girl", "लड़की", "महिला"].includes(g)) return "female";
  if (["other", "अन्य"].includes(g)) return "other";
  return g;
};

const genderLabel = (v: string | null | undefined, hi: boolean): string => {
  const g = normalizeGender(v);
  if (g === "male") return hi ? "लड़का" : "Male";
  if (g === "female") return hi ? "लड़की" : "Female";
  if (g === "other") return hi ? "अन्य" : "Other";
  return v || "";
};

// Maan (value) Hindi me hi save hota hai, taaki purane record se
// mel khaye; English screen par naam English me dikhta hai.
const RELIGION_OPTIONS: Array<[string, string]> = [
  ["हिंदू", "Hindu"],
  ["मुस्लिम", "Muslim"],
  ["ईसाई", "Christian"],
  ["सिख", "Sikh"],
  ["बौद्ध", "Buddhist"],
  ["जैन", "Jain"],
  ["नास्तिक", "Atheist"],
  ["अन्य", "Other"],
];
const CATEGORY_OPTIONS: Array<[string, string]> = [
  ["सामान्य", "General"],
  ["OBC", "OBC"],
  ["SC", "SC"],
  ["ST", "ST"],
  ["EWS", "EWS"],
  ["अन्य", "Other"],
];

// Agla pravesh kramank: 101-26 wale dhanche me, is saal ke sabse
// bade kramank se ek aage; is saal ka koi na ho to 101 se shuru.
const nextAdmissionNo = (list: Student[]): string => {
  const yy = String(new Date().getFullYear()).slice(2);
  let max = 100;
  list.forEach((st) => {
    const m = /^\s*(\d+)\s*[-/](\d{2,4})\s*$/.exec(st.admission_no || "");
    if (!m) return;
    const suffix = m[2].length === 4 ? m[2].slice(2) : m[2];
    if (suffix === yy) max = Math.max(max, Number(m[1]));
  });
  return `${max + 1}-${yy}`;
};

const BATCH_SUBJECT_PRESETS: Array<[string, string]> = [
  ["Hindi", "हिंदी"],
  ["English", "अंग्रेज़ी"],
  ["Maths", "गणित"],
  ["Science", "विज्ञान"],
  ["Social Science", "सामाजिक विज्ञान"],
  ["Sanskrit", "संस्कृत"],
  ["Computer", "कंप्यूटर"],
  ["Reasoning", "तर्क"],
  ["General Knowledge", "सामान्य ज्ञान"],
  ["EVS", "पर्यावरण"],
];

const parseBatchSubjects = (
  raw: unknown
): Array<{ name: string; max: number }> => {
  let v: unknown = raw;
  if (typeof v === "string") {
    const txt = v; try { v = JSON.parse(txt); } catch { v = txt.split(",").map((x) => x.trim()).filter(Boolean); }
  }
  if (!Array.isArray(v)) return [];
  return v
    .map((x) =>
      typeof x === "string"
        ? { name: x, max: 50 }
        : {
            name: String((x as { name?: unknown })?.name || ""),
            max: Number((x as { max?: unknown })?.max || 50),
          }
    )
    .filter((x) => x.name.trim());
};

export const StudentsView: React.FC<{ initialSub?: string }> = ({ initialSub }) => {
  const { students, batches, profile, isManager, isAdmin, hasRight, logoSrc, settings, refreshCore, canAccessBatch } =
    useAppData();
  const { lang, t } = useI18n();
  const hi = lang === "hi";
  const { toast } = useToast();

  const [tab, setTab] = useState(initialSub === "batches" ? "batches" : "students");
  const [query, setQuery] = useState("");
  const [batchFilter, setBatchFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<
    "active" | "inactive" | "alumni" | "all"
  >("active");
  const [listFilter, setListFilter] = useState<
    "all" | "due" | "paid" | "boys" | "girls"
  >("all");
  // Is mahine ki fees entry — suchi me bakaya badge/chip ke liye
  const [monthFeeRows, setMonthFeeRows] = useState<
    Array<{
      student_id: string;
      amount_due?: number | null;
      amount_paid: number;
    }>
  >([]);
  const [monthFeesLoaded, setMonthFeesLoaded] = useState(false);
  const [profileActionBusy, setProfileActionBusy] = useState<string | null>(
    null
  );
  const admissionTouchedRef = useRef(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [sessionOpen, setSessionOpen] = useState(false);
  const [studentPhoto, setStudentPhoto] =
    useState<PhotoChange>(emptyPhotoChange);
  // पूर्व विद्यार्थी बनाने की sheet — सिर्फ़ Manager
  const [alumniSheet, setAlumniSheet] = useState<Student | null>(null);
  const [alumniForm, setAlumniForm] = useState({
    leftDate: todayISO(),
    reason: "",
    confirmName: "",
  });

  const [editStudent, setEditStudent] = useState<Partial<Student> | null>(
    // Naya admission form sirf manager ya admission tick wale ko
    // khulega — Dashboard se seedha "new" aane par bhi.
    initialSub === "new" && (isManager || hasRight("admission"))
      ? { active: true, admission_date: todayISO() }
      : null
  );
  const [editBatch, setEditBatch] = useState<Partial<Batch> | null>(null);
  // Batch samay/din picker (purane system jaisa): shuru/khatm samay
  // AM/PM ke saath, Som-Ravi tick. Database me wahi text jata hai.
  const [batchStart, setBatchStart] = useState("");
  const [batchEnd, setBatchEnd] = useState("");
  const [batchDaysSel, setBatchDaysSel] = useState<number[]>([]);
  // Batch vishay tick + poornank (purane system jaisa) — test banate
  // samay yahi vishay apne aap aate hain.
  const [batchSubjects, setBatchSubjects] = useState<
    Array<{ name: string; max: number }>
  >([]);
  const [customSubject, setCustomSubject] = useState("");
  const openBatchForm = (b?: Batch) => {
    if (b) {
      const [st, en] = parseBatchTiming(b.timing);
      setBatchStart(st);
      setBatchEnd(en);
      setBatchDaysSel(parseBatchDays(b.days));
      setBatchSubjects(parseBatchSubjects(b.subjects));
      setCustomSubject("");
      setEditBatch(b);
    } else {
      // naya batch: din pehle se Som-Shani tick
      setBatchStart("");
      setBatchEnd("");
      setBatchDaysSel([0, 1, 2, 3, 4, 5]);
      setBatchSubjects(
        ["Hindi", "English", "Maths", "Science", "Social Science"].map(
          (name) => ({ name, max: 50 })
        )
      );
      setCustomSubject("");
      setEditBatch({ active: true, fee_cycle: "monthly" });
    }
  };
  const [docStudent, setDocStudent] = useState<{ s: Student; type: StudentDocType } | null>(null);
  const [saving, setSaving] = useState(false);
  const [sendingLinkId, setSendingLinkId] = useState<string | null>(null);
  const [openStudentId, setOpenStudentId] = useState<string | null>(null);
  const [nameConfirm, setNameConfirm] = useState<NameConfirmRequest | null>(
    null
  );
  const [nameConfirmBusy, setNameConfirmBusy] = useState(false);

  // Student profile sheet (opens on tapping the name)
  const [profileStudent, setProfileStudent] = useState<Student | null>(null);
  const [profilePayments, setProfilePayments] = useState<FeePayment[]>([]);
  const [profileAttendance, setProfileAttendance] = useState<
    Array<{ date: string; status: string }>
  >([]);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileUpcomingTests, setProfileUpcomingTests] = useState<
    Array<{ id: string; title: string; test_date: string }>
  >([]);
  const [profileError, setProfileError] = useState<string | null>(null);
  // Gap + batch-change history (profile me dikhti hai)
  const [profileGaps, setProfileGaps] = useState<StudentGap[]>([]);
  const [profileBatchChanges, setProfileBatchChanges] = useState<
    StudentBatchChange[]
  >([]);
  const [gapTableMissing, setGapTableMissing] = useState(false);
  const [batchChangeTableMissing, setBatchChangeTableMissing] =
    useState(false);

  // Gap shuru / punah pravesh sheet (sirf Manager)
  const [gapSheet, setGapSheet] = useState<{
    student: Student;
    mode: "start" | "rejoin";
  } | null>(null);
  const [gapForm, setGapForm] = useState<{
    fromDate: string;
    toDate: string;
    feeMode: GapFeeMode;
    reason: string;
    confirmName: string;
  }>({
    fromDate: todayISO(),
    toDate: todayISO(),
    feeMode: "days",
    reason: "",
    confirmName: "",
  });
  // Rejoin ke samay khula gap (profile ke bahar se khule to load hota hai);
  // undefined = abhi load ho raha hai, null = koi khula gap nahi
  const [rejoinOpenGap, setRejoinOpenGap] = useState<
    StudentGap | null | undefined
  >(undefined);

  // Batch badalne ki sheet (sirf Manager)
  const [batchChangeSheet, setBatchChangeSheet] = useState<Student | null>(
    null
  );
  const [batchChangeForm, setBatchChangeForm] = useState<{
    toBatchId: string;
    changeDate: string;
    feeFrom: "same" | "next";
    reason: string;
  }>({ toBatchId: "", changeDate: todayISO(), feeFrom: "same", reason: "" });

  useEffect(() => {
    let alive = true;
    if (!profileStudent) return;
    setProfileLoading(true);
    setProfileError(null);
    setProfilePayments([]);
    setProfileAttendance([]);
    setProfileGaps([]);
    setProfileBatchChanges([]);
    setProfileUpcomingTests([]);
    (async () => {
      const [payRes, attRes, gapRes, changeRes, testRes, extraRes] = await Promise.all([
        sb
          .from("fees_payments")
          .select("*")
          .eq("student_id", profileStudent.id)
          .is("deleted_at", null)
          .order("month", { ascending: false }),
        sb
          .from("attendance")
          .select("date,status")
          .eq("student_id", profileStudent.id)
          .is("deleted_at", null)
          .order("date", { ascending: false }),
        sb
          .from("student_gaps")
          .select("*")
          .eq("student_id", profileStudent.id)
          .is("deleted_at", null)
          .order("from_date", { ascending: false }),
        sb
          .from("student_batch_changes")
          .select("*")
          .eq("student_id", profileStudent.id)
          .is("deleted_at", null)
          .order("change_date", { ascending: false }),
        profileStudent.batch_id
          ? sb
              .from("tests")
              .select("id,title,test_date")
              .eq("batch_id", profileStudent.batch_id)
              .is("deleted_at", null)
              .gte("test_date", todayISO())
              .order("test_date", { ascending: true })
              .limit(5)
          : Promise.resolve({ data: [], error: null }),
        // Suchi wale record me ye khane nahi aate — profile ke liye alag se
        sb
          .from("students")
          .select("portal_email,father_occupation,mother_occupation")
          .eq("id", profileStudent.id)
          .maybeSingle(),
      ]);
      if (!alive) return;
      // Table na bani ho (migration baki) to error nahi, notice dikhega
      setGapTableMissing(isMissingTableError(gapRes.error));
      setBatchChangeTableMissing(isMissingTableError(changeRes.error));
      const errors = [
        payRes.error,
        attRes.error,
        isMissingTableError(gapRes.error) ? null : gapRes.error,
        isMissingTableError(changeRes.error) ? null : changeRes.error,
      ].filter(Boolean);
      if (errors.length > 0) {
        setProfileError(
          hi
            ? `जानकारी लोड नहीं हो सकी: ${errors.map((e) => e?.message).join("; ")}`
            : `Could not load details: ${errors.map((e) => e?.message).join("; ")}`
        );
      }
      setProfilePayments((payRes.data as FeePayment[]) || []);
      setProfileAttendance(attRes.data || []);
      setProfileGaps((gapRes.data as StudentGap[]) || []);
      setProfileBatchChanges(
        (changeRes.data as StudentBatchChange[]) || []
      );
      if (!testRes.error)
        setProfileUpcomingTests(
          (testRes.data as Array<{ id: string; title: string; test_date: string }>) || []
        );
      if (!extraRes.error && extraRes.data) {
        const extra = extraRes.data as Partial<Student>;
        setProfileStudent((prev) =>
          prev &&
          prev.id === profileStudent.id &&
          (prev.portal_email !== extra.portal_email ||
            prev.father_occupation !== extra.father_occupation ||
            prev.mother_occupation !== extra.mother_occupation)
            ? { ...prev, ...extra }
            : prev
        );
      }
      setProfileLoading(false);
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileStudent]);

  // Gap/batch badalne ke baad profile khula rahe to naya status/batch
  // wahi dikhe (students list refresh hone par profile bhi taza ho)
  useEffect(() => {
    if (!profileStudent) return;
    const fresh = students.find((s) => s.id === profileStudent.id);
    if (
      fresh &&
      (fresh.active !== profileStudent.active ||
        fresh.batch_id !== profileStudent.batch_id ||
        fresh.left_date !== profileStudent.left_date ||
        fresh.photo_url !== profileStudent.photo_url)
    ) {
      setProfileStudent(fresh);
    }
  }, [students, profileStudent]);

  const refreshProfileHistory = async (studentId: string) => {
    const [gapRes, changeRes] = await Promise.all([
      sb
        .from("student_gaps")
        .select("*")
        .eq("student_id", studentId)
        .is("deleted_at", null)
        .order("from_date", { ascending: false }),
      sb
        .from("student_batch_changes")
        .select("*")
        .eq("student_id", studentId)
        .is("deleted_at", null)
        .order("change_date", { ascending: false }),
    ]);
    setGapTableMissing(isMissingTableError(gapRes.error));
    setBatchChangeTableMissing(isMissingTableError(changeRes.error));
    if (!gapRes.error) setProfileGaps((gapRes.data as StudentGap[]) || []);
    if (!changeRes.error)
      setProfileBatchChanges((changeRes.data as StudentBatchChange[]) || []);
  };

  const profileFees = useMemo(() => {
    const byMonth = new Map<
      string,
      { due: number; carried: number; paid: number; extra: number }
    >();
    profilePayments.forEach((p) => {
      const m = (p.month || "").slice(0, 7);
      const row = byMonth.get(m) || { due: 0, carried: 0, paid: 0, extra: 0 };
      row.due = Math.max(row.due, Number(p.amount_due || 0));
      row.carried = Math.max(row.carried, Number(p.previous_balance || 0));
      row.extra = Math.max(row.extra, paymentExtraOf(p));
      row.paid += Number(p.amount_paid || 0);
      byMonth.set(m, row);
    });
    // Poori mahine ki fees (chhoot ke baad) — gap ginati ke liye
    const batch = batches.find((b) => b.id === profileStudent?.batch_id);
    const fullFee = Math.max(
      0,
      Number(
        profileStudent?.fee_amount ??
          batch?.monthly_fee ??
          batch?.fee_amount ??
          0
      ) - Number(profileStudent?.discount || 0)
    );
    let owed = 0;
    let paid = 0;
    byMonth.forEach((r, m) => {
      // Gap wala mahina: poora band = fees 0, aadha mahina mode ke
      // hisab se; vilamb shulk/heads alag rahenge.
      owed += capOwedForGap(
        Math.max(0, r.due - r.carried),
        fullFee,
        m,
        profileGaps,
        r.extra
      );
      paid += r.paid;
    });
    return { paid, balance: Math.max(0, owed - paid) };
  }, [profilePayments, profileGaps, profileStudent, batches]);

  const profileAtt = useMemo(() => {
    const total = profileAttendance.length;
    const present = profileAttendance.filter((a) => a.status === "present").length;
    const absent = profileAttendance.filter((a) => a.status === "absent").length;
    const leave = profileAttendance.filter((a) => a.status === "leave").length;
    const thisMonth = todayISO().slice(0, 7);
    const monthRows = profileAttendance.filter(
      (a) => (a.date || "").slice(0, 7) === thisMonth
    );
    const monthPresent = monthRows.filter((a) => a.status === "present").length;
    return {
      total,
      present,
      absent,
      leave,
      pct: total > 0 ? Math.round((present / total) * 100) : null,
      monthTotal: monthRows.length,
      monthPresent,
      monthPct:
        monthRows.length > 0
          ? Math.round((monthPresent / monthRows.length) * 100)
          : null,
    };
  }, [profileAttendance]);

  // फ़ॉर्म खुलते ही पिछली फ़ोटो-पसंद साफ़
  useEffect(() => {
    if (editStudent) setStudentPhoto(emptyPhotoChange);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editStudent?.id, !!editStudent]);

  const canAdd = isManager || hasRight("admission");
  // पूर्व विद्यार्थी: निष्क्रिय + छोड़ने की तिथि दर्ज (left_date)
  const isAlumni = (s: Student) => !s.active && !!s.left_date;
  const alumniCount = students.filter(isAlumni).length;

  const batchMap = useMemo(() => {
    const m = new Map<string, Batch>();
    batches.forEach((b) => m.set(b.id, b));
    return m;
  }, [batches]);

  /* ---------- नया प्रवेश / बदलें फ़ॉर्म खोलना ---------- */

  const openNewStudent = () => {
    admissionTouchedRef.current = false;
    setEditStudent({
      active: true,
      admission_date: todayISO(),
      admission_no: nextAdmissionNo(students),
    });
  };

  // Dashboard se seedha "new" aaya ho aur suchi baad me load hui ho
  // to kramank tab bhar dijiye (user ne khud badla ho to nahi).
  useEffect(() => {
    if (
      editStudent &&
      !editStudent.id &&
      !editStudent.admission_no &&
      !admissionTouchedRef.current &&
      students.length > 0
    ) {
      setEditStudent({
        ...editStudent,
        admission_no: nextAdmissionNo(students),
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [students, !!editStudent]);

  const openEditStudent = (st: Student) => {
    admissionTouchedRef.current = true;
    setEditStudent({ ...st, gender: normalizeGender(st.gender) || null });
    // Suchi wale record me portal_email / vyavasay nahi aate
    // (appContext ka select) — poora record laakar milaiye, taaki
    // save par ve khali na ho jayen.
    void (async () => {
      const { data, error } = await sb
        .from("students")
        .select("*")
        .eq("id", st.id)
        .maybeSingle();
      if (error || !data) return;
      setEditStudent((prev) =>
        prev && prev.id === st.id
          ? {
              ...(data as Student),
              ...prev,
              portal_email:
                prev.portal_email ?? (data as Student).portal_email ?? null,
              father_occupation:
                prev.father_occupation ??
                (data as Student).father_occupation ??
                null,
              mother_occupation:
                prev.mother_occupation ??
                (data as Student).mother_occupation ??
                null,
              gender: normalizeGender(prev.gender) || null,
            }
          : prev
      );
    })();
  };

  /* ---------- इस महीने का सरल बकाया (badge + chip) ---------- */

  useEffect(() => {
    let alive = true;
    void (async () => {
      const { data, error } = await sb
        .from("fees_payments")
        .select("student_id,amount_due,amount_paid")
        .eq("month", todayISO().slice(0, 7))
        .is("deleted_at", null);
      if (!alive) return;
      if (!error) {
        setMonthFeeRows((data as typeof monthFeeRows) || []);
        setMonthFeesLoaded(true);
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [students]);

  // Saral bakaya: is mahine ki dey rakam (entry ho to amount_due,
  // warna batch/student fees chhoot ghata kar) − is mahine jama.
  const studentDue = (st: Student): number => {
    if (!st.active || !monthFeesLoaded) return 0;
    if (
      st.admission_date &&
      st.admission_date.slice(0, 7) > todayISO().slice(0, 7)
    )
      return 0;
    const rows = monthFeeRows.filter((r) => r.student_id === st.id);
    const batch = batchMap.get(st.batch_id || "");
    const netFee = Math.max(
      0,
      Number(st.fee_amount ?? batch?.monthly_fee ?? batch?.fee_amount ?? 0) -
        Number(st.discount || 0)
    );
    const owed =
      rows.length > 0
        ? Math.max(...rows.map((r) => Number(r.amount_due || 0)))
        : netFee;
    const paid = rows.reduce((sum, r) => sum + Number(r.amount_paid || 0), 0);
    return Math.max(0, Math.round(owed - paid));
  };

  const filteredStudents = useMemo(() => {
    const q = query.trim().toLowerCase();
    return students.filter((s) => {
      // Teacher/staff ko sirf tick kiye batch ke vidyarthi
      if (!isManager && !canAccessBatch(s.batch_id)) return false;
      if (statusFilter === "active" && !s.active) return false;
      if (statusFilter === "inactive" && (s.active || s.left_date))
        return false;
      if (statusFilter === "alumni" && (s.active || !s.left_date))
        return false;
      if (batchFilter !== "all" && s.batch_id !== batchFilter) return false;
      if (listFilter === "boys" && normalizeGender(s.gender) !== "male")
        return false;
      if (listFilter === "girls" && normalizeGender(s.gender) !== "female")
        return false;
      if (listFilter === "due" && studentDue(s) <= 0) return false;
      if (listFilter === "paid" && (!s.active || studentDue(s) > 0))
        return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        (s.mobile || "").includes(q) ||
        (s.admission_no || "").toLowerCase().includes(q) ||
        (s.parent_name || s.father_name || "").toLowerCase().includes(q)
      );
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    students,
    query,
    batchFilter,
    statusFilter,
    listFilter,
    monthFeeRows,
    monthFeesLoaded,
    batchMap,
    isManager,
    canAccessBatch,
  ]);

  const saveStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editStudent?.name?.trim()) return;
    // Badlav (edit) sirf manager; naya admission manager ya
    // admission tick wala teacher/staff.
    if (editStudent.id ? !isManager : !canAdd) {
      return toast(
        hi
          ? "आपको यह करने का अधिकार नहीं है।"
          : "You do not have permission to do this.",
        { tone: "error" }
      );
    }
    if (Number(editStudent.discount || 0) < 0) {
      return toast(
        hi ? "छूट ऋणात्मक नहीं हो सकती।" : "Discount cannot be negative.",
        { tone: "error" }
      );
    }
    // Ek hi pravesh kramank do vidyarthiyon ka nahi hoga
    const admNo = (editStudent.admission_no || "").trim();
    if (admNo) {
      const dup = students.find(
        (x) =>
          x.id !== editStudent.id &&
          (x.admission_no || "").trim().toLowerCase() ===
            admNo.toLowerCase()
      );
      if (dup) {
        return toast(
          hi
            ? `प्रवेश क्रमांक ${admNo} पहले से ${dup.name} का है। कृपया दूसरा क्रमांक लिखिए।`
            : `Admission number ${admNo} already belongs to ${dup.name}. Please use another number.`,
          { tone: "error" }
        );
      }
    }
    setSaving(true);
    try {
      const payload = {
        name: editStudent.name.trim(),
        batch_id: editStudent.batch_id || null,
        admission_no: editStudent.admission_no?.trim() || null,
        admission_date: editStudent.admission_date || todayISO(),
        parent_name: editStudent.parent_name?.trim() || editStudent.father_name?.trim() || null,
        father_name: editStudent.father_name?.trim() || null,
        mother_name: editStudent.mother_name?.trim() || null,
        mobile: editStudent.mobile?.trim() || null,
        father_mobile: editStudent.father_mobile?.trim() || null,
        mother_mobile: editStudent.mother_mobile?.trim() || null,
        father_occupation: editStudent.father_occupation?.trim() || null,
        mother_occupation: editStudent.mother_occupation?.trim() || null,
        portal_email: editStudent.portal_email?.trim().toLowerCase() || null,
        class_name: editStudent.class_name?.trim() || null,
        religion: editStudent.religion?.trim() || null,
        category: editStudent.category?.trim() || null,
        gender: normalizeGender(editStudent.gender) || null,
        dob: editStudent.dob || null,
        fee_amount: editStudent.fee_amount ? Number(editStudent.fee_amount) : null,
        discount: editStudent.discount ? Number(editStudent.discount) : 0,
        address: editStudent.address?.trim() || null,
        active: editStudent.active ?? true,
      };
      // Poora record load na hua ho to ye teen khane payload se
      // hata dijiye — purana maan database me vaise hi rahega.
      if (editStudent.id && editStudent.portal_email === undefined)
        delete (payload as Record<string, unknown>).portal_email;
      if (editStudent.id && editStudent.father_occupation === undefined)
        delete (payload as Record<string, unknown>).father_occupation;
      if (editStudent.id && editStudent.mother_occupation === undefined)
        delete (payload as Record<string, unknown>).mother_occupation;
      let savedId: string | null = null;
      let savedStudent: Student | null = null;
      const oldPhotoUrl = editStudent.id
        ? students.find((x) => x.id === editStudent.id)?.photo_url
        : null;
      if (editStudent.id) {
        const before = students.find((x) => x.id === editStudent.id);
        const { error } = await sb.from("students").update(payload).eq("id", editStudent.id);
        if (error) throw error;
        savedId = editStudent.id;
        await logActivity({
          actor: profile,
          action: "update",
          tableName: "students",
          recordId: editStudent.id,
          description: `Updated student: ${payload.name}`,
          beforeData: before
            ? Object.fromEntries(
                Object.keys(payload).map((k) => [
                  k,
                  (before as unknown as Record<string, unknown>)[k] ?? null,
                ])
              )
            : undefined,
        });
      } else {
        const { data, error } = await sb.from("students").insert(payload).select().single();
        if (error) throw error;
        savedId = data?.id || null;
        savedStudent = (data as Student) || null;
        await logActivity({
          actor: profile,
          action: "create",
          tableName: "students",
          recordId: data?.id,
          description: `Admitted student: ${payload.name}`,
        });
        // Naye pravesh ka SMS abhibhavak ko (sirf ek-ek pravesh par;
        // bulk pravesh par nahi, warna purane vidyarthiyon ko bhi
        // sandesh chala jayega). Kataar me na jaye to pravesh nahi rukega.
        if (savedStudent) {
          const batch = batches.find((b) => b.id === payload.batch_id);
          const fee = Math.max(
            0,
            Number(
              payload.fee_amount ?? batch?.monthly_fee ?? batch?.fee_amount ?? 0
            ) - Number(payload.discount || 0)
          );
          await queueTemplateSms(settings, "admission_sms", {
            kind: "admission",
            mobile:
              payload.father_mobile ||
              payload.mother_mobile ||
              savedStudent.mother_mobile ||
              payload.mobile,
            studentId: savedStudent.id,
            month: todayISO().slice(0, 7),
            dedupeKey: `admission:${savedStudent.id}`,
            createdBy: profile?.id || null,
            values: {
              name: smsFirstName(payload.name),
              naam: payload.name,
              fee: smsAmount(fee),
              amount: smsAmount(fee),
              batch: batch?.name || "",
              class_name: savedStudent.class_name || "",
              admission_no: payload.admission_no || "",
              date: smsDate(payload.admission_date),
            },
          });
        }
      }
      // फ़ोटो: अभिलेख बनने के बाद private bucket में चढ़ती है।
      // फ़ोटो अटके तो विद्यार्थी सहेजा रहता है, साफ़ संदेश आता है।
      let photoError: string | null = null;
      if (savedId && (studentPhoto.blob || studentPhoto.remove)) {
        try {
          await applyPhotoChange("students", savedId, studentPhoto, oldPhotoUrl);
          if (savedStudent && studentPhoto.blob) {
            const { data: fresh } = await sb
              .from("students")
              .select("photo_url")
              .eq("id", savedId)
              .maybeSingle();
            if (fresh?.photo_url)
              savedStudent = { ...savedStudent, photo_url: fresh.photo_url };
          }
        } catch (err) {
          photoError = err instanceof Error ? err.message : String(err);
        }
      }
      if (photoError) {
        toast(
          hi
            ? `विद्यार्थी सहेजा गया है, पर फ़ोटो नहीं चढ़ सकी: ${photoError}। बाद में बदलें फ़ॉर्म से फ़ोटो लगा दीजिए।`
            : `Student saved, but the photo could not be uploaded: ${photoError}. Please add it later from the edit form.`,
          { tone: "error" }
        );
      } else {
        toast(
          editStudent.id
            ? hi
              ? "विद्यार्थी की जानकारी सहेज दी गई है।"
              : "Student updated"
            : hi
              ? "विद्यार्थी का प्रवेश हो गया है।"
              : "Student added",
          { tone: "success" }
        );
      }
      if (savedStudent) setDocStudent({ s: savedStudent, type: "letter" });
      setEditStudent(null);
      setStudentPhoto(emptyPhotoChange);
      await refreshCore(true);
    } catch (err) {
      toast(err instanceof Error ? err.message : hi ? "विद्यार्थी सहेजा नहीं जा सका।" : "Failed to save student", { tone: "error" });
    } finally {
      setSaving(false);
    }
  };

  /* ---------- Student gap: shuru (inactive) / punah pravesh (active) ---------- */

  const openGapStart = (s: Student) => {
    setGapForm({
      fromDate: todayISO(),
      toDate: todayISO(),
      feeMode: "days",
      reason: "",
      confirmName: "",
    });
    setRejoinOpenGap(undefined);
    setGapSheet({ student: s, mode: "start" });
  };

  const openRejoin = async (s: Student) => {
    setGapForm({
      fromDate: todayISO(),
      toDate: todayISO(),
      feeMode: "days",
      reason: "",
      confirmName: "",
    });
    setRejoinOpenGap(undefined);
    setGapSheet({ student: s, mode: "rejoin" });
    // Khula gap dhoondho (profile se aaye to wahi se, warna query se)
    const known =
      profileStudent?.id === s.id
        ? profileGaps.find((g) => !g.to_date)
        : undefined;
    if (known) {
      setRejoinOpenGap(known);
      return;
    }
    const { data, error } = await sb
      .from("student_gaps")
      .select("*")
      .eq("student_id", s.id)
      .is("to_date", null)
      .is("deleted_at", null)
      .maybeSingle();
    if (error && isMissingTableError(error)) setGapTableMissing(true);
    setRejoinOpenGap((data as StudentGap | null) || null);
  };

  const submitGap = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gapSheet || saving) return;
    // Khula gap load hone se pehle submit na ho (Enter key se bhi nahi)
    if (gapSheet.mode === "rejoin" && rejoinOpenGap === undefined) return;
    const s = gapSheet.student;
    if (gapSheet.mode === "start" && !nameMatches(gapForm.confirmName, s.name)) {
      return toast(
        hi
          ? "नाम मेल नहीं खाया — कुछ नहीं बदला। पूरा नाम लिखिए।"
          : "The name did not match — nothing was changed. Type the full name.",
        { tone: "error" }
      );
    }
    setSaving(true);
    try {
      if (gapSheet.mode === "start") {
        const fromDate = gapForm.fromDate;
        if (!fromDate)
          throw new Error(
            hi ? "अंतराल शुरू होने की तिथि चुनिए।" : "Choose the gap start date."
          );
        if (fromDate > todayISO())
          throw new Error(
            hi
              ? "अंतराल की तिथि आगे की नहीं हो सकती।"
              : "The gap start date cannot be in the future."
          );
        // Ek student ka ek hi khula gap
        const { data: openGap, error: openErr } = await sb
          .from("student_gaps")
          .select("id,from_date")
          .eq("student_id", s.id)
          .is("to_date", null)
          .is("deleted_at", null)
          .maybeSingle();
        if (openErr && !isMissingTableError(openErr)) throw openErr;
        if (openGap)
          throw new Error(
            hi
              ? `${s.name} का अंतराल पहले से चल रहा है (${formatDate(openGap.from_date, lang)} से)। पहले पुनः प्रवेश कीजिए।`
              : `${s.name} already has an open gap (since ${formatDate(openGap.from_date, lang)}). Rejoin first.`
          );
        let gapId: string | null = null;
        if (!isMissingTableError(openErr)) {
          const { data, error } = await sb
            .from("student_gaps")
            .insert({
              student_id: s.id,
              from_date: fromDate,
              to_date: null,
              reason: gapForm.reason.trim() || null,
              fee_mode: "days",
              created_by: profile?.id || null,
            })
            .select("id")
            .single();
          if (error && !isMissingTableError(error)) throw error;
          if (error) setGapTableMissing(true);
          gapId = data?.id || null;
        } else {
          setGapTableMissing(true);
        }
        const { error: updErr } = await sb
          .from("students")
          .update({ active: false })
          .eq("id", s.id);
        if (updErr) {
          // Student inactive nahi hua to gap record bhi wapas lo
          if (gapId)
            await sb
              .from("student_gaps")
              .update({ deleted_at: new Date().toISOString() })
              .eq("id", gapId);
          throw updErr;
        }
        await logActivity({
          actor: profile,
          action: "update",
          tableName: "students",
          recordId: s.id,
          description: `Gap started (inactive): ${s.name} from ${fromDate}${gapForm.reason.trim() ? ` (${gapForm.reason.trim()})` : ""}`,
          beforeData: { active: true },
        });
        toast(
          gapId
            ? hi
              ? `${s.name} का अंतराल शुरू हो गया है।`
              : `Gap started for ${s.name}.`
            : hi
              ? `${s.name} निष्क्रिय हो गए हैं।`
              : `${s.name} marked inactive.`,
          { tone: "success" }
        );
      } else {
        // Punah pravesh (rejoin)
        const toDate = gapForm.toDate;
        if (!toDate)
          throw new Error(
            hi ? "पुनः प्रवेश की तिथि चुनिए।" : "Choose the rejoin date."
          );
        if (toDate > todayISO())
          throw new Error(
            hi
              ? "पुनः प्रवेश की तिथि आगे की नहीं हो सकती।"
              : "The rejoin date cannot be in the future."
          );
        const openGap = rejoinOpenGap || null;
        if (openGap && toDate <= openGap.from_date)
          throw new Error(
            hi
              ? `पुनः प्रवेश की तिथि अंतराल शुरू होने की तिथि (${formatDate(openGap.from_date, lang)}) के बाद की होनी चाहिए।`
              : `The rejoin date must be after the gap start date (${formatDate(openGap.from_date, lang)}).`
          );
        if (openGap) {
          const { error } = await sb
            .from("student_gaps")
            .update({
              to_date: toDate,
              fee_mode: gapForm.feeMode,
              updated_at: new Date().toISOString(),
            })
            .eq("id", openGap.id)
            .is("to_date", null);
          if (error) throw error;
        }
        const { error: updErr } = await sb
          .from("students")
          .update({ active: true, left_date: null, left_reason: null })
          .eq("id", s.id);
        if (updErr) {
          if (openGap)
            await sb
              .from("student_gaps")
              .update({ to_date: null, updated_at: new Date().toISOString() })
              .eq("id", openGap.id);
          throw updErr;
        }
        await logActivity({
          actor: profile,
          action: "update",
          tableName: "students",
          recordId: s.id,
          description: openGap
            ? `Rejoined: ${s.name} on ${toDate}, fee mode ${gapForm.feeMode}`
            : `Reactivated (no open gap): ${s.name}`,
          beforeData: { active: false },
        });
        toast(
          hi
            ? `${s.name} का पुनः प्रवेश हो गया है।`
            : `${s.name} has rejoined.`,
          { tone: "success" }
        );
      }
      setGapSheet(null);
      await refreshCore(true);
      if (profileStudent?.id === s.id) await refreshProfileHistory(s.id);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed", { tone: "error" });
    } finally {
      setSaving(false);
    }
  };

  /* ---------- Batch badalna ---------- */

  const openBatchChange = (s: Student) => {
    setBatchChangeForm({
      toBatchId: "",
      changeDate: todayISO(),
      feeFrom: "same",
      reason: "",
    });
    setBatchChangeSheet(s);
  };

  const submitBatchChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!batchChangeSheet || saving) return;
    const s = batchChangeSheet;
    const toBatch = batchMap.get(batchChangeForm.toBatchId);
    const fromBatch = batchMap.get(s.batch_id || "");
    setSaving(true);
    try {
      if (!toBatch)
        throw new Error(hi ? "नया बैच चुनिए।" : "Choose the new batch.");
      if (toBatch.id === s.batch_id)
        throw new Error(
          hi
            ? "विद्यार्थी पहले से इसी बैच में हैं।"
            : "The student is already in this batch."
        );
      const changeDate = batchChangeForm.changeDate;
      if (!changeDate)
        throw new Error(
          hi ? "बैच बदलने की तिथि चुनिए।" : "Choose the change date."
        );
      const feeFromMonth = addMonthsYM(
        changeDate.slice(0, 7),
        batchChangeForm.feeFrom === "next" ? 1 : 0
      );
      const { data, error } = await sb
        .from("student_batch_changes")
        .insert({
          student_id: s.id,
          from_batch_id: s.batch_id || null,
          to_batch_id: toBatch.id,
          from_batch_name: fromBatch?.name || null,
          to_batch_name: toBatch.name,
          change_date: changeDate,
          fee_from_month: feeFromMonth,
          reason: batchChangeForm.reason.trim() || null,
          created_by: profile?.id || null,
        })
        .select("id")
        .single();
      if (error && !isMissingTableError(error)) throw error;
      if (error) setBatchChangeTableMissing(true);
      const changeId = data?.id || null;
      const { error: updErr } = await sb
        .from("students")
        .update({ batch_id: toBatch.id })
        .eq("id", s.id);
      if (updErr) {
        if (changeId)
          await sb
            .from("student_batch_changes")
            .update({ deleted_at: new Date().toISOString() })
            .eq("id", changeId);
        throw updErr;
      }
      await logActivity({
        actor: profile,
        action: "update",
        tableName: "students",
        recordId: s.id,
        description: `Batch changed: ${s.name} ${fromBatch?.name || "—"} -> ${toBatch.name} from ${changeDate}, fee from ${feeFromMonth}`,
        beforeData: { batch_id: s.batch_id || null },
      });
      toast(
        changeId
          ? hi
            ? `${s.name} का बैच बदल गया है: ${toBatch.name}।`
            : `${s.name} moved to ${toBatch.name}.`
          : hi
            ? `${s.name} का बैच बदल गया है।`
            : `${s.name} moved to ${toBatch.name}.`,
        { tone: "success" }
      );
      setBatchChangeSheet(null);
      await refreshCore(true);
      if (profileStudent?.id === s.id) await refreshProfileHistory(s.id);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed", { tone: "error" });
    } finally {
      setSaving(false);
    }
  };

  const softDeleteStudent = (s: Student) => {
    setNameConfirm({
      name: s.name,
      actionLabel: hi ? "हटाइए (कचरे में)" : "Delete (to trash)",
      description: hi
        ? "विद्यार्थी कचरे में जाएँगे और सूची से हट जाएँगे। बाद में सेटिंग्स के इतिहास से वापस लाए जा सकते हैं। पहले पूरा नाम लिखिए।"
        : "The student will move to trash and leave the list. They can be restored later from Settings history. Type the full name first.",
      onConfirm: async () => {
        setNameConfirmBusy(true);
        try {
          const { error } = await sb
            .from("students")
            .update({ deleted_at: new Date().toISOString() })
            .eq("id", s.id);
          if (error) throw error;
          await logActivity({
            actor: profile,
            action: "delete",
            tableName: "students",
            recordId: s.id,
            description: `Deleted student: ${s.name}`,
            beforeData: { deleted_at: null },
          });
          setNameConfirm(null);
          if (profileStudent?.id === s.id) setProfileStudent(null);
          await refreshCore(true);
          toast(
            hi ? `${s.name} कचरे में चले गए हैं।` : `${s.name} moved to trash`,
            {
              onUndo: async () => {
                await sb
                  .from("students")
                  .update({ deleted_at: null })
                  .eq("id", s.id);
                await refreshCore(true);
              },
            }
          );
        } catch (err) {
          toast(err instanceof Error ? err.message : "Failed", {
            tone: "error",
          });
        } finally {
          setNameConfirmBusy(false);
        }
      },
    });
  };

  /* ---------- पूर्व विद्यार्थी ---------- */
  // पढ़ाई पूरी करके गए विद्यार्थी: निष्क्रिय + छोड़ने की तिथि/कारण दर्ज।
  // अभिलेख, फीस और उपस्थिति सुरक्षित रहती है; सक्रिय सूची, फीस और
  // उपस्थिति में नहीं आते। वापस सक्रिय करना आसान है (नाम नहीं लिखना)।

  const openAlumni = (s: Student) => {
    setAlumniForm({ leftDate: todayISO(), reason: "", confirmName: "" });
    setAlumniSheet(s);
  };

  const submitAlumni = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!alumniSheet || saving || !isManager) return;
    const s = alumniSheet;
    if (!nameMatches(alumniForm.confirmName, s.name))
      return toast(
        hi
          ? "नाम मेल नहीं खाया — कुछ नहीं बदला। पूरा नाम लिखिए।"
          : "The name did not match — nothing was changed. Type the full name.",
        { tone: "error" }
      );
    if (!alumniForm.leftDate || alumniForm.leftDate > todayISO())
      return toast(
        hi
          ? "छोड़ने की तिथि आज या पहले की चुनिए।"
          : "Choose a leaving date of today or earlier.",
        { tone: "error" }
      );
    setSaving(true);
    try {
      const { error } = await sb
        .from("students")
        .update({
          active: false,
          left_date: alumniForm.leftDate,
          left_reason: alumniForm.reason.trim() || null,
        })
        .eq("id", s.id);
      if (error) throw error;
      await logActivity({
        actor: profile,
        action: "update",
        tableName: "students",
        recordId: s.id,
        description: `Made alumni: ${s.name} on ${alumniForm.leftDate}${alumniForm.reason.trim() ? ` (${alumniForm.reason.trim()})` : ""}`,
        beforeData: { active: true, left_date: null, left_reason: null },
      });
      setAlumniSheet(null);
      await refreshCore(true);
      toast(
        hi
          ? `${s.name} पूर्व विद्यार्थी बन गए हैं। अभिलेख सुरक्षित है।`
          : `${s.name} is now an alumnus. The record stays safe.`,
        {
          tone: "success",
          onUndo: async () => {
            await sb
              .from("students")
              .update({ active: true, left_date: null, left_reason: null })
              .eq("id", s.id);
            await refreshCore(true);
          },
        }
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed", { tone: "error" });
    } finally {
      setSaving(false);
    }
  };

  const reactivateAlumni = async (s: Student) => {
    if (!isManager || saving) return;
    setSaving(true);
    try {
      const { error } = await sb
        .from("students")
        .update({ active: true, left_date: null, left_reason: null })
        .eq("id", s.id);
      if (error) throw error;
      await logActivity({
        actor: profile,
        action: "update",
        tableName: "students",
        recordId: s.id,
        description: `Alumni reactivated: ${s.name}`,
        beforeData: {
          active: false,
          left_date: s.left_date || null,
          left_reason: s.left_reason || null,
        },
      });
      await refreshCore(true);
      toast(
        hi
          ? `${s.name} फिर सक्रिय विद्यार्थी हो गए हैं।`
          : `${s.name} is an active student again.`,
        { tone: "success" }
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed", { tone: "error" });
    } finally {
      setSaving(false);
    }
  };

  // Abhibhavak ko student dashboard ka link SMS se bhejna.
  // create_parent_link RPC token banata hai; link khulne par
  // PortalView me poora student dashboard dikhta hai. SMS ek hi
  // count me (70 akshar), ek din me ek baar (dedupe).
  const sendParentLink = async (s: Student) => {
    if (sendingLinkId) return;
    const mobile = smsMobile(s.father_mobile || s.mother_mobile || s.mobile);
    if (!mobile) {
      return toast(
        hi
          ? `${s.name} के अभिभावक का मोबाइल नंबर नहीं है — पहले नंबर डालिए।`
          : `${s.name} has no parent mobile number — add the number first.`,
        { tone: "error" }
      );
    }
    const dedupeKey = `parent-link:${s.id}:${todayISO()}`;
    setSendingLinkId(s.id);
    try {
      const { data: existing } = await sb
        .from("sms_queue")
        .select("id")
        .eq("dedupe_key", dedupeKey)
        .maybeSingle();
      if (existing) {
        toast(hi ? "आज लिंक पहले से भेजा गया है।" : "Link already sent today.");
        return;
      }
      const { data: link, error: linkErr } = await sb.rpc(
        "create_parent_link",
        {
          p_student: s.id,
          p_member: null,
          p_family: null,
          p_days: Math.max(1, Math.min(730, Number(settings.parent_link_days || 180) || 180)),
          p_label: "parent_link",
        }
      );
      if (linkErr || !link?.token)
        throw linkErr || new Error(hi ? "लिंक नहीं बना" : "Link was not created");
      const url = `${window.location.host}/?${link.token}`;
      const first = s.name.trim().split(/\s+/)[0] || s.name;
      const variants = [
        `${first} की जानकारी देखें।`,
        `${first} जानकारी।`,
        "जानकारी देखें।",
      ];
      let message = "";
      for (const v of variants) {
        const base = `${v} ${url}`;
        if (base.length + " -तथागत".length <= 70) {
          message = base + " -तथागत";
          break;
        }
        if (base.length <= 70) {
          message = base;
          break;
        }
      }
      if (!message) message = url; // URL kabhi na kate, chahe 2 SMS lagein
      const row = {
        student_id: s.id,
        parent_link_id: link.id || null,
        mobile,
        message,
        dedupe_key: dedupeKey,
        status: "pending",
        created_by: profile?.id || null,
      };
      let { error } = await sb
        .from("sms_queue")
        .insert({ ...row, kind: "parent_link" });
      if (error && error.code === "23514") {
        // schema_parent_link_sms.sql abhi nahi chala — purana kind
        ({ error } = await sb
          .from("sms_queue")
          .insert({ ...row, kind: "fees_reminder" }));
      }
      if (error) {
        if (error.code === "23505") {
          toast(hi ? "आज लिंक पहले से भेजा गया है।" : "Link already sent today.");
          return;
        }
        throw error;
      }
      toast(
        hi
          ? "अभिभावक लिंक का संदेश बन गया — ऐप से जाएगा या संदेश सूची से भेजिए। लिंक बंद करना हो तो सेटिंग्स → SMS और अभिभावक लिंक से होगा।"
          : "Parent link message queued — it will go from the app or the SMS list. To close the link, use Settings → SMS & Parent Links.",
        { tone: "success" }
      );
    } catch (err) {
      toast(
        (hi ? "लिंक नहीं गया: " : "Link not sent: ") +
          (err instanceof Error ? err.message : String(err)),
        { tone: "error" }
      );
    } finally {
      setSendingLinkId(null);
    }
  };

  const saveBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editBatch?.name?.trim() || !isManager) return;
    if (
      batches.some(
        (b) =>
          b.id !== editBatch.id &&
          b.name.trim().toLowerCase() === editBatch.name.trim().toLowerCase()
      )
    ) {
      return toast(
        hi
          ? "इस नाम का बैच पहले से है। कृपया दूसरा नाम रखिए।"
          : "A batch with this name already exists. Please choose another name.",
        { tone: "error" }
      );
    }
    if (!!batchStart !== !!batchEnd) {
      return toast(
        hi
          ? "शुरू और ख़त्म, दोनों समय चुनिए — या दोनों खाली छोड़िए।"
          : "Please choose both start and end time — or leave both blank.",
        { tone: "error" }
      );
    }
    if (batchStart && batchEnd && batchEnd <= batchStart) {
      return toast(
        hi
          ? "ख़त्म समय शुरू समय से बाद का रखिए।"
          : "Please keep the end time after the start time.",
        { tone: "error" }
      );
    }
    setSaving(true);
    try {
      const fee = Number(editBatch.monthly_fee ?? editBatch.fee_amount ?? 0);
      const payload = {
        name: editBatch.name.trim(),
        timing: batchTimingText(batchStart, batchEnd),
        days: batchDaysText(batchDaysSel),
        fee_amount: fee,
        monthly_fee: fee,
        subjects: batchSubjects.filter((x) => x.name.trim()),
        fee_cycle: editBatch.fee_cycle || "monthly",
        active: editBatch.active ?? true,
      };
      if (editBatch.id) {
        const { error } = await sb.from("batches").update(payload).eq("id", editBatch.id);
        if (error) throw error;
        toast(hi ? "बैच की जानकारी सहेज दी गई है।" : "Batch updated", { tone: "success" });
      } else {
        const { error } = await sb.from("batches").insert(payload);
        if (error) throw error;
        toast(hi ? "बैच बना दिया गया है।" : "Batch created", { tone: "success" });
      }
      setEditBatch(null);
      await refreshCore(true);
    } catch (err) {
      toast(err instanceof Error ? err.message : hi ? "बैच सहेजा नहीं जा सका।" : "Failed to save batch", { tone: "error" });
    } finally {
      setSaving(false);
    }
  };

  /* ---------- बैच बंद / चालू (सिर्फ़ Manager) ---------- */

  const toggleBatchActive = async (b: Batch) => {
    if (!isManager || saving) return;
    const next = !b.active;
    const ok = window.confirm(
      hi
        ? next
          ? `${b.name} फिर चालू कीजिए?`
          : `${b.name} बंद कीजिए? विद्यार्थी और पुराना अभिलेख वैसे ही रहेंगे, बैच सूची में निष्क्रिय दिखेगा।`
        : next
          ? `Activate ${b.name} again?`
          : `Deactivate ${b.name}? Students and past records stay as they are; the batch will show as inactive.`
    );
    if (!ok) return;
    setSaving(true);
    try {
      const { error } = await sb
        .from("batches")
        .update({ active: next })
        .eq("id", b.id);
      if (error) throw error;
      await logActivity({
        actor: profile,
        action: "update",
        tableName: "batches",
        recordId: b.id,
        description: `${next ? "Activated" : "Deactivated"} batch: ${b.name}`,
        beforeData: { active: b.active },
      });
      toast(
        hi
          ? next
            ? `${b.name} चालू हो गया है।`
            : `${b.name} बंद हो गया है।`
          : next
            ? `${b.name} is now active.`
            : `${b.name} is now inactive.`,
        { tone: "success" }
      );
      await refreshCore(true);
    } catch (err) {
      toast(
        err instanceof Error
          ? err.message
          : hi
            ? "बैच की स्थिति नहीं बदली जा सकी।"
            : "Could not change the batch status.",
        { tone: "error" }
      );
    } finally {
      setSaving(false);
    }
  };

  /* ---------- प्रोफ़ाइल: अंतराल / बैच-परिवर्तन पंक्तियाँ ---------- */

  const changeGapFeeMode = async (g: StudentGap, mode: GapFeeMode) => {
    if (!isManager || profileActionBusy) return;
    setProfileActionBusy(g.id);
    try {
      const { error } = await sb
        .from("student_gaps")
        .update({ fee_mode: mode, updated_at: new Date().toISOString() })
        .eq("id", g.id);
      if (error) throw error;
      await logActivity({
        actor: profile,
        action: "update",
        tableName: "student_gaps",
        recordId: g.id,
        description: `Gap fee mode changed for ${profileStudent?.name || g.student_id}: ${g.fee_mode} -> ${mode}`,
        beforeData: { fee_mode: g.fee_mode },
      });
      setProfileGaps((prev) =>
        prev.map((x) => (x.id === g.id ? { ...x, fee_mode: mode } : x))
      );
      toast(
        hi
          ? "आधे महीने की फीस का नियम बदल दिया गया है।"
          : "The partial-month fee rule has been changed.",
        { tone: "success" }
      );
    } catch (err) {
      toast(
        err instanceof Error
          ? err.message
          : hi
            ? "फीस का नियम नहीं बदला जा सका।"
            : "Could not change the fee rule.",
        { tone: "error" }
      );
    } finally {
      setProfileActionBusy(null);
    }
  };

  // Soft delete (deleted_at); column na ho to seedha delete.
  // Log me beforeData rahta hai, taaki Settings history se undo ho.
  const deleteHistoryRow = async (
    table: "student_gaps" | "student_batch_changes",
    id: string,
    description: string
  ) => {
    const soft = await sb
      .from(table)
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", id);
    if (soft.error) {
      if (/deleted_at/i.test(soft.error.message || "")) {
        const hard = await sb.from(table).delete().eq("id", id);
        if (hard.error) throw hard.error;
      } else {
        throw soft.error;
      }
    }
    await logActivity({
      actor: profile,
      action: "delete",
      tableName: table,
      recordId: id,
      description,
      beforeData: { deleted_at: null },
    });
  };

  const deleteGapRow = async (g: StudentGap) => {
    if (!isManager || profileActionBusy) return;
    const ok = window.confirm(
      hi
        ? g.to_date
          ? "यह अंतराल अभिलेख हटाइए? फीस की गिनती बदल सकती है।"
          : "यह चल रहा अंतराल हटाइए? विद्यार्थी निष्क्रिय ही रहेंगे, केवल अंतराल का अभिलेख हटेगा और फीस की गिनती बदल सकती है।"
        : g.to_date
          ? "Delete this gap record? Fee calculation may change."
          : "Delete this open gap? The student stays inactive; only the gap record is removed and fee calculation may change."
    );
    if (!ok) return;
    setProfileActionBusy(g.id);
    try {
      await deleteHistoryRow(
        "student_gaps",
        g.id,
        `Deleted gap record for ${profileStudent?.name || g.student_id} (${g.from_date} - ${g.to_date || "open"})`
      );
      setProfileGaps((prev) => prev.filter((x) => x.id !== g.id));
      toast(
        hi ? "अंतराल अभिलेख हटा दिया गया है।" : "Gap record deleted.",
        { tone: "success" }
      );
    } catch (err) {
      toast(
        err instanceof Error
          ? err.message
          : hi
            ? "अंतराल अभिलेख नहीं हटाया जा सका।"
            : "Could not delete the gap record.",
        { tone: "error" }
      );
    } finally {
      setProfileActionBusy(null);
    }
  };

  const deleteBatchChangeRow = async (c: StudentBatchChange) => {
    if (!isManager || profileActionBusy) return;
    const ok = window.confirm(
      hi
        ? "यह बैच-परिवर्तन अभिलेख हटाइए? विद्यार्थी अभी वाले बैच में ही रहेंगे, केवल इतिहास की यह पंक्ति हटेगी।"
        : "Delete this batch-change record? The student stays in the current batch; only this history row is removed."
    );
    if (!ok) return;
    setProfileActionBusy(c.id);
    try {
      await deleteHistoryRow(
        "student_batch_changes",
        c.id,
        `Deleted batch-change record for ${profileStudent?.name || c.student_id} (${c.from_batch_name || c.from_batch_id || "-"} -> ${c.to_batch_name || c.to_batch_id || "-"}, ${c.change_date})`
      );
      setProfileBatchChanges((prev) => prev.filter((x) => x.id !== c.id));
      toast(
        hi
          ? "बैच-परिवर्तन अभिलेख हटा दिया गया है।"
          : "Batch-change record deleted.",
        { tone: "success" }
      );
    } catch (err) {
      toast(
        err instanceof Error
          ? err.message
          : hi
            ? "बैच-परिवर्तन अभिलेख नहीं हटाया जा सका।"
            : "Could not delete the batch-change record.",
        { tone: "error" }
      );
    } finally {
      setProfileActionBusy(null);
    }
  };

  /* ---------- प्रोफ़ाइल से फीस / परिवार ---------- */

  const goToFeesForStudent = (st: Student) => {
    try {
      localStorage.setItem("tpa_fee_student_id", st.id);
    } catch {
      // localStorage band ho to bhi fees screen khulegi
    }
    setProfileStudent(null);
    window.location.hash = "#/fees";
  };

  const goToFamilyForStudent = (st: Student) => {
    try {
      localStorage.setItem("tpa_family_student_id", st.id);
      localStorage.setItem("tpa_fee_student_id", st.id);
    } catch {
      // localStorage band ho to bhi parivaar screen khulegi
    }
    setProfileStudent(null);
    window.location.hash = "#/fees/family";
  };

  const exportStudentsCSV = () => {
    const csv = toCSV(
      filteredStudents.map((s) => ({
        admission_no: s.admission_no || "",
        name: s.name,
        batch: batchMap.get(s.batch_id || "")?.name || "",
        parent_name: s.parent_name || s.father_name || "",
        mobile: s.mobile || "",
        admission_date: s.admission_date || "",
        fee_amount: s.fee_amount ?? batchMap.get(s.batch_id || "")?.monthly_fee ?? 0,
        discount: s.discount || 0,
        gender: normalizeGender(s.gender),
        dob: s.dob || "",
        status: s.active ? "Active" : s.left_date ? "Alumni" : "Inactive",
      }))
    );
    downloadFile(`students-${todayISO()}.csv`, csv);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <SegmentedTabs
          active={tab}
          onChange={setTab}
          tabs={[
            { id: "students", label: t("navStudents"), count: students.filter((s) => s.active).length },
            { id: "batches", label: t("navBatches"), count: batches.filter((b) => b.active).length },
          ]}
        />
        <div className="flex items-center gap-2">
          {tab === "students" && (
            <>
              <Button variant="secondary" size="sm" onClick={exportStudentsCSV}>
                {t("downloadCsv")}
              </Button>
              {canAdd && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setBulkOpen(true)}
                >
                  <Upload size={14} />
                  {hi ? "एक साथ प्रवेश" : "Bulk Admission"}
                </Button>
              )}
              {isManager && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setSessionOpen(true)}
                >
                  <CalendarCheck size={14} />
                  {hi ? "नया सत्र" : "New Session"}
                </Button>
              )}
              {canAdd && (
                <Button
                  size="sm"
                  onClick={() =>
                    openNewStudent()
                  }
                >
                  <Plus size={14} />
                  {t("newStudent")}
                </Button>
              )}
            </>
          )}
          {tab === "batches" && isManager && (
            <Button size="sm" onClick={() => openBatchForm()}>
              <Plus size={14} />
              {hi ? "नया बैच" : "New Batch"}
            </Button>
          )}
        </div>
      </div>

      {tab === "students" && (
        <Card>
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 mb-4">
            <div className="sm:col-span-5 relative">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={hi ? "नाम, मोबाइल या प्रवेश क्रमांक से खोजिए…" : "Search by name, phone, admission no..."}
                className="pl-9"
              />
            </div>
            <div className="sm:col-span-4">
              <Select value={batchFilter} onChange={(e) => setBatchFilter(e.target.value)}>
                <option value="all">{hi ? "सभी बैच" : "All batches"}</option>
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            </div>
            <div className="sm:col-span-3">
              <Select
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(
                    e.target.value as "active" | "inactive" | "alumni" | "all"
                  )
                }
              >
                <option value="active">
                  {hi ? "केवल सक्रिय" : "Active only"}
                </option>
                <option value="inactive">
                  {hi ? "निष्क्रिय (अंतराल)" : "Inactive (on gap)"}
                </option>
                <option value="alumni">
                  {hi
                    ? `पूर्व विद्यार्थी · ${alumniCount}`
                    : `Alumni · ${alumniCount}`}
                </option>
                <option value="all">
                  {hi ? "सभी अभिलेख" : "All records"}
                </option>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-5 gap-1 md:flex md:flex-wrap md:items-center md:gap-1.5 mb-4">
            {(
              [
                ["all", hi ? "सब" : "All"],
                ["due", hi ? "फीस बाकी" : "Fee Due"],
                ["paid", hi ? "फीस पूरी" : "Fee Paid"],
                ["boys", hi ? "लड़के" : "Boys"],
                ["girls", hi ? "लड़कियाँ" : "Girls"],
              ] as Array<[typeof listFilter, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setListFilter(id)}
                aria-pressed={listFilter === id}
                className={
                  listFilter === id
                    ? "min-h-[36px] min-w-0 px-1 md:px-3.5 rounded-full text-[11px] md:text-xs whitespace-nowrap text-center font-semibold bg-navy-900 text-white dark:bg-gold-500 dark:text-navy-950 cursor-pointer"
                    : "min-h-[36px] min-w-0 px-1 md:px-3.5 rounded-full text-[11px] md:text-xs whitespace-nowrap text-center font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
                }
              >
                {label}
              </button>
            ))}
          </div>

          {filteredStudents.length === 0 ? (
            <EmptyState
              icon={<GraduationCap size={20} />}
              title={hi ? "इस छँटाई से कोई विद्यार्थी नहीं मिला" : "No students match this filter"}
              description={hi ? "खोज बदलकर देखिए या नया विद्यार्थी जोड़िए।" : "Try adjusting your search or add a new student."}
              action={
                canAdd ? (
                  <Button
                    size="sm"
                    onClick={openNewStudent}
                  >
                    <Plus size={14} /> {hi ? "पहला विद्यार्थी जोड़िए" : "Add First Student"}
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <>
              {/* Desktop High-Density Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-[#1F2F47] text-left text-xs font-medium text-slate-500">
                      <th className="py-2.5 pr-3">{hi ? "विद्यार्थी" : "Student"}</th>
                      <th className="py-2.5 px-3">{hi ? "बैच" : "Batch"}</th>
                      <th className="py-2.5 px-3">{hi ? "अभिभावक और मोबाइल" : "Guardian & Phone"}</th>
                      <th className="py-2.5 px-3 text-right">{hi ? "मासिक फीस" : "Monthly Fee"}</th>
                      <th className="py-2.5 px-3">{hi ? "स्थिति" : "Status"}</th>
                      <th className="py-2.5 pl-3 text-right">{hi ? "कार्रवाई" : "Actions"}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#1A2940]">
                    {filteredStudents.map((s) => {
                      const batch = batchMap.get(s.batch_id || "");
                      const fee = Number(s.fee_amount ?? batch?.monthly_fee ?? batch?.fee_amount ?? 0);
                      return (
                        <tr
                          key={s.id}
                          className="hover:bg-slate-50/80 dark:hover:bg-slate-800/30 transition-colors"
                        >
                          <td className="py-2.5 pr-3">
                            <div className="flex items-center gap-2.5">
                              <EditableAvatar
                                name={s.name}
                                photoUrl={s.photo_url}
                                kind="students"
                                recordId={s.id}
                                hi={hi}
                                canEdit={isManager}
                                className="w-9 h-9"
                                onSaved={() => refreshCore(true)}
                              />
                              <div className="min-w-0">
                                <button
                                  type="button"
                                  onClick={() => setProfileStudent(s)}
                                  className="font-medium text-slate-900 dark:text-white truncate text-left cursor-pointer hover:underline"
                                >
                                  {s.name}
                                </button>
                                <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                                  {s.admission_no || (hi ? "क्रमांक नहीं" : "No ID")}
                                </div>
                                {studentDue(s) > 0 && (
                                  <span className="inline-block mt-0.5 text-[11px] font-semibold px-1.5 py-0.5 rounded bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400 tabular-nums">
                                    {hi
                                      ? `बकाया ${formatINR(studentDue(s))}`
                                      : `Due ${formatINR(studentDue(s))}`}
                                  </span>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                            {batch?.name || "—"}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="text-slate-700 dark:text-slate-200 truncate max-w-[180px]">
                              {s.parent_name || s.father_name || "—"}
                            </div>
                            <div className="text-[11px] text-slate-500 tabular-nums">
                              {s.mobile || "—"}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800 dark:text-slate-100">
                            {formatINR(Math.max(0, fee - Number(s.discount || 0)))}
                          </td>
                          <td className="py-2.5 px-3">
                            <StatusText
                              tone={
                                s.active
                                  ? "success"
                                  : isAlumni(s)
                                    ? "gold"
                                    : "danger"
                              }
                            >
                              {s.active
                                ? hi
                                  ? "सक्रिय"
                                  : "Active"
                                : isAlumni(s)
                                  ? hi
                                    ? "पूर्व विद्यार्थी"
                                    : "Alumni"
                                  : hi
                                    ? "निष्क्रिय"
                                    : "Inactive"}
                            </StatusText>
                          </td>
                          <td className="py-2.5 pl-3">
                            <div className="flex items-center justify-end gap-1">
                              <button
                                type="button"
                                title={hi ? "पहचान-पत्र" : "ID card"}
                                onClick={() => setDocStudent({ s, type: "id" })}
                                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                <IdCard size={15} />
                              </button>
                              <button
                                type="button"
                                title={hi ? "प्रवेश पत्र" : "Admission letter"}
                                onClick={() => setDocStudent({ s, type: "letter" })}
                                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                <FileText size={15} />
                              </button>
                              <button
                                type="button"
                                title={hi ? "प्रमाण-पत्र" : "Certificate"}
                                onClick={() => setDocStudent({ s, type: "certificate" })}
                                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                <Award size={15} />
                              </button>
                              {s.mobile && (
                                <a
                                  href={whatsappUrl(
                                    s.mobile,
                                    renderTemplate(
                                      settings,
                                      hi ? "student_whatsapp_hi" : "student_whatsapp_en",
                                      { name: s.name }
                                    )
                                  )}
                                  target="_blank"
                                  rel="noreferrer"
                                  title="WhatsApp"
                                  className="p-2 rounded-lg text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                                >
                                  <MessageCircle size={15} />
                                </a>
                              )}
                              {isManager && (
                                <>
                                  <button
                                    type="button"
                                    title={hi ? "अभिभावक को लिंक भेजिए" : "Send parent link"}
                                    disabled={sendingLinkId === s.id}
                                    onClick={() => sendParentLink(s)}
                                    className="p-2 rounded-lg text-emerald-700 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 cursor-pointer disabled:opacity-50"
                                  >
                                    <Send size={15} />
                                  </button>
                                  <button
                                    type="button"
                                    title={hi ? "बदलें" : "Edit"}
                                    onClick={() => openEditStudent(s)}
                                    className="p-2 rounded-lg text-navy-700 dark:text-gold-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                  >
                                    <Edit3 size={15} />
                                  </button>
                                  <button
                                    type="button"
                                    title={
                                      s.active
                                        ? hi
                                          ? "अंतराल शुरू कीजिए"
                                          : "Start gap"
                                        : isAlumni(s)
                                          ? hi
                                            ? "फिर सक्रिय कीजिए"
                                            : "Make active again"
                                          : hi
                                            ? "पुनः प्रवेश"
                                            : "Rejoin"
                                    }
                                    onClick={() =>
                                      s.active
                                        ? openGapStart(s)
                                        : isAlumni(s)
                                          ? reactivateAlumni(s)
                                          : openRejoin(s)
                                    }
                                    className="p-2 rounded-lg text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/40 cursor-pointer"
                                  >
                                    {isAlumni(s) ? (
                                      <RotateCcw size={15} />
                                    ) : (
                                      <Power size={15} />
                                    )}
                                  </button>
                                  {s.active && (
                                    <button
                                      type="button"
                                      title={
                                        hi
                                          ? "पूर्व विद्यार्थी कीजिए"
                                          : "Make alumni"
                                      }
                                      onClick={() => openAlumni(s)}
                                      className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                    >
                                      <GraduationCap size={15} />
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    title={hi ? "बैच बदलिए" : "Change Batch"}
                                    onClick={() => openBatchChange(s)}
                                    className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                  >
                                    <Layers size={15} />
                                  </button>
                                </>
                              )}
                              {isAdmin && (
                                <button
                                  type="button"
                                  title={hi ? "कचरे में डालिए" : "Move to Trash"}
                                  onClick={() => softDeleteStudent(s)}
                                  className="p-2 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                                >
                                  <Trash2 size={15} />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Card List */}
              <div className="md:hidden divide-y divide-slate-100 dark:divide-[#1A2940]">
                {filteredStudents.map((s) => {
                  const batch = batchMap.get(s.batch_id || "");
                  const fee = Number(s.fee_amount ?? batch?.monthly_fee ?? batch?.fee_amount ?? 0);
                  const due = studentDue(s);
                  return (
                    <div key={s.id} className="py-3.5 first:pt-0 last:pb-0 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <EditableAvatar
                            name={s.name}
                            photoUrl={s.photo_url}
                            kind="students"
                            recordId={s.id}
                            hi={hi}
                            canEdit={isManager}
                            className="w-10 h-10"
                            onSaved={() => refreshCore(true)}
                          />
                          <div className="min-w-0">
                            <button
                              type="button"
                              onClick={() => setProfileStudent(s)}
                              className="text-sm font-semibold text-slate-900 dark:text-white truncate text-left cursor-pointer"
                            >
                              {s.name}
                            </button>
                            <div className="text-xs text-slate-500 truncate tabular-nums">
                              {[batch?.name, s.admission_no, s.mobile]
                                .filter(Boolean)
                                .join(" · ")}
                            </div>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-sm font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                            {formatINR(Math.max(0, fee - Number(s.discount || 0)))}
                          </div>
                          <StatusText
                            tone={
                              s.active ? "success" : isAlumni(s) ? "gold" : "danger"
                            }
                          >
                            {s.active
                              ? hi
                                ? "सक्रिय"
                                : "Active"
                              : isAlumni(s)
                                ? hi
                                  ? "पूर्व विद्यार्थी"
                                  : "Alumni"
                                : hi
                                  ? "निष्क्रिय"
                                  : "Inactive"}
                          </StatusText>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        {due > 0 && (
                          <div className="flex items-center justify-center min-h-[40px] px-2 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400 text-xs font-semibold tabular-nums text-center">
                            {hi
                              ? `बकाया ${formatINR(due)}`
                              : `Due ${formatINR(due)}`}
                          </div>
                        )}
                        <button
                          type="button"
                          aria-expanded={openStudentId === s.id}
                          onClick={() =>
                            setOpenStudentId(openStudentId === s.id ? null : s.id)
                          }
                          className={`inline-flex items-center justify-center gap-1 min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer ${due > 0 ? "" : "col-span-2"}`}
                        >
                          {hi ? "कार्रवाई" : "Actions"}
                          <ChevronDown
                            size={14}
                            className={
                              openStudentId === s.id
                                ? "rotate-180 transition-transform"
                                : "transition-transform"
                            }
                          />
                        </button>
                      </div>
                      {openStudentId === s.id && (
                      <div className="grid grid-cols-2 gap-2 [&>button]:w-full [&>button]:min-h-[40px] [&>button]:justify-center [&>button]:text-center [&>a]:w-full [&>a]:min-h-[40px] [&>a]:justify-center [&>a]:text-center">
                        {s.mobile && (
                          <a
                            href={`tel:${s.mobile}`}
                            className="inline-flex items-center gap-1 text-xs font-medium text-navy-700 dark:text-gold-400 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800"
                          >
                            <Phone size={12} /> {hi ? "कॉल" : "Call"}
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => setDocStudent({ s, type: "letter" })}
                          className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 dark:text-slate-200 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 cursor-pointer"
                        >
                          <FileText size={12} /> {hi ? "प्रवेश पत्र" : "Admission letter"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setDocStudent({ s, type: "certificate" })}
                          className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 dark:text-slate-200 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 cursor-pointer"
                        >
                          <Award size={12} /> {hi ? "प्रमाण-पत्र" : "Certificate"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setDocStudent({ s, type: "id" })}
                          className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 dark:text-slate-200 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 cursor-pointer"
                        >
                          <IdCard size={12} /> {hi ? "पहचान-पत्र" : "ID card"}
                        </button>
                        {isManager && (
                          <>
                            <button
                              type="button"
                              disabled={sendingLinkId === s.id}
                              onClick={() => sendParentLink(s)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 cursor-pointer disabled:opacity-50"
                            >
                              <Send size={12} /> {hi ? "लिंक भेजिए" : "Send Link"}
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditStudent(s)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 dark:text-slate-200 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 cursor-pointer"
                            >
                              <Edit3 size={12} /> {hi ? "बदलें" : "Edit"}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                s.active
                                  ? openGapStart(s)
                                  : isAlumni(s)
                                    ? reactivateAlumni(s)
                                    : openRejoin(s)
                              }
                              className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-400 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 cursor-pointer"
                            >
                              {isAlumni(s) ? (
                                <RotateCcw size={12} />
                              ) : (
                                <Clock size={12} />
                              )}{" "}
                              {s.active
                                ? hi
                                  ? "अंतराल"
                                  : "Gap"
                                : isAlumni(s)
                                  ? hi
                                    ? "फिर सक्रिय कीजिए"
                                    : "Make Active"
                                  : hi
                                    ? "पुनः प्रवेश"
                                    : "Rejoin"}
                            </button>
                            {s.active && (
                              <button
                                type="button"
                                onClick={() => openAlumni(s)}
                                className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 dark:text-slate-200 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 cursor-pointer"
                              >
                                <GraduationCap size={12} />{" "}
                                {hi ? "पूर्व विद्यार्थी" : "Alumni"}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openBatchChange(s)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 dark:text-slate-200 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 cursor-pointer"
                            >
                              <Layers size={12} />{" "}
                              {hi ? "बैच बदलिए" : "Change Batch"}
                            </button>
                          </>
                        )}
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => softDeleteStudent(s)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-rose-700 dark:text-rose-400 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 cursor-pointer"
                          >
                            <Trash2 size={12} /> {hi ? "हटाइए" : "Delete"}
                          </button>
                        )}
                      </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </Card>
      )}

      {tab === "batches" && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {batches.length === 0 ? (
            <Card className="md:col-span-2 lg:col-span-3">
              <EmptyState
                icon={<Layers size={20} />}
                title={hi ? "कोई बैच नहीं बना है" : "No batches configured"}
                description={hi ? "समय और मासिक फीस के साथ पहला बैच बनाइए।" : "Create your first batch with timings and monthly tuition."}
              />
            </Card>
          ) : (
            batches.map((b) => {
              const count = students.filter((s) => s.active && s.batch_id === b.id).length;
              const subjects = parseBatchSubjects(b.subjects);
              return (
                <Card key={b.id} className="flex flex-col justify-between gap-3">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                        {b.name}
                      </h3>
                      <StatusText tone={b.active ? "success" : "danger"}>
                        {b.active ? (hi ? "सक्रिय" : "Active") : hi ? "निष्क्रिय" : "Inactive"}
                      </StatusText>
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                      {batchScheduleLabel(b.timing, b.days, hi) || (hi ? "समय तय नहीं है" : "Schedule not set")}
                    </p>
                    {subjects.length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-2">
                        {subjects.map((sub) => {
                          const preset = BATCH_SUBJECT_PRESETS.find(
                            ([en]) => en === sub.name
                          );
                          return (
                            <span
                              key={sub.name}
                              className="text-[11px] font-medium px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 tabular-nums"
                            >
                              {hi && preset ? preset[1] : sub.name}
                              {sub.max ? ` · ${sub.max}` : ""}
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>
                  <div className="flex items-end justify-between pt-3 border-t border-slate-100 dark:border-[#1A2940]">
                    <div>
                      <div className="text-[11px] text-slate-500">{hi ? "मासिक फीस" : "Monthly Tuition"}</div>
                      <div className="font-mono text-lg font-bold text-slate-900 dark:text-white tabular-nums">
                        {formatINR(b.monthly_fee ?? b.fee_amount ?? 0)}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-slate-500 tabular-nums">
                        {count} {hi ? "विद्यार्थी" : "students"}
                      </span>
                      {isManager && (
                        <>
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={saving}
                            onClick={() => toggleBatchActive(b)}
                          >
                            <Power size={13} />
                            {b.active
                              ? hi
                                ? "बंद कीजिए"
                                : "Deactivate"
                              : hi
                                ? "चालू कीजिए"
                                : "Activate"}
                          </Button>
                          <Button size="sm" variant="secondary" onClick={() => openBatchForm(b)}>
                            <Edit3 size={13} />
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                </Card>
              );
            })
          )}
        </div>
      )}

      {/* Add/Edit Student Sheet */}
      <Sheet
        open={!!editStudent && (editStudent.id ? isManager : canAdd)}
        onClose={() => setEditStudent(null)}
        title={editStudent?.id ? (hi ? "विद्यार्थी बदलिए" : "Edit Student") : hi ? "नया प्रवेश" : "New Student Admission"}
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditStudent(null)}>
              {t("cancel")}
            </Button>
            <Button type="submit" form="student-form" disabled={saving}>
              {saving ? t("saving") : t("save")}
            </Button>
          </>
        }
      >
        {editStudent && (
          <form id="student-form" onSubmit={saveStudent} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <PhotoField
                name={editStudent.name || ""}
                photoUrl={editStudent.photo_url}
                change={studentPhoto}
                onChange={setStudentPhoto}
                hi={hi}
                canEdit={canAdd}
              />
            </div>
            <Field label={hi ? "विद्यार्थी का नाम" : "Student Name"} required>
              <Input
                required
                value={editStudent.name || ""}
                onChange={(e) => setEditStudent({ ...editStudent, name: e.target.value })}
              />
            </Field>
            <Field
              label={hi ? "बैच" : "Batch"}
              hint={
                editStudent.id
                  ? hi
                    ? "बैच बदलने के लिए विद्यार्थी की प्रोफ़ाइल से ‘बैच बदलिए’ चुनिए, ताकि इतिहास दर्ज रहे।"
                    : "To change the batch, use “Change Batch” from the student profile so history is recorded."
                  : undefined
              }
            >
              <Select
                value={editStudent.batch_id || ""}
                disabled={!!editStudent.id}
                onChange={(e) => setEditStudent({ ...editStudent, batch_id: e.target.value })}
              >
                <option value="">{hi ? "बैच चुनिए" : "Select batch"}</option>
                {editStudent.batch_id &&
                  !batches.some(
                    (b) => b.id === editStudent.batch_id && b.active
                  ) && (
                    <option value={editStudent.batch_id}>
                      {batchMap.get(editStudent.batch_id)?.name ||
                        editStudent.batch_id}
                    </option>
                  )}
                {batches.filter((b) => b.active).map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({formatINR(b.monthly_fee ?? b.fee_amount ?? 0)})
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label={hi ? "प्रवेश क्रमांक" : "Admission Number"}
              hint={
                editStudent.id
                  ? undefined
                  : hi
                    ? "अगला क्रमांक अपने आप भरा गया है, बदल सकते हैं।"
                    : "The next number is filled in automatically; you can change it."
              }
            >
              <Input
                value={editStudent.admission_no || ""}
                onChange={(e) => {
                  admissionTouchedRef.current = true;
                  setEditStudent({ ...editStudent, admission_no: e.target.value });
                }}
              />
            </Field>
            <Field label={hi ? "पिता / अभिभावक का नाम" : "Father / Guardian Name"}>
              <Input
                value={editStudent.parent_name || editStudent.father_name || ""}
                onChange={(e) =>
                  setEditStudent({ ...editStudent, parent_name: e.target.value, father_name: e.target.value })
                }
              />
            </Field>
            <Field label={hi ? "मोबाइल नंबर" : "Mobile Number"}>
              <Input
                type="tel"
                value={editStudent.mobile || ""}
                onChange={(e) => setEditStudent({ ...editStudent, mobile: e.target.value })}
              />
            </Field>
            <Field label={hi ? "अपनी मासिक फीस (वैकल्पिक)" : "Custom Monthly Fee (optional)"}>
              <Input
                type="number"
                placeholder={hi ? "खाली छोड़ने पर बैच की फीस लगेगी" : "Uses batch fee if blank"}
                value={editStudent.fee_amount ?? ""}
                onChange={(e) =>
                  setEditStudent({
                    ...editStudent,
                    fee_amount: e.target.value ? Number(e.target.value) : null,
                  })
                }
              />
            </Field>
            <Field label={hi ? "जन्म तिथि" : "Date of Birth"}>
              <Input
                type="date"
                value={editStudent.dob || ""}
                onChange={(e) => setEditStudent({ ...editStudent, dob: e.target.value })}
              />
            </Field>
            <Field label={hi ? "लिंग" : "Gender"}>
              <Select
                value={normalizeGender(editStudent.gender)}
                onChange={(e) => setEditStudent({ ...editStudent, gender: e.target.value })}
              >
                <option value="">{hi ? "नहीं बताया गया" : "Not specified"}</option>
                <option value="male">{hi ? "लड़का" : "Male"}</option>
                <option value="female">{hi ? "लड़की" : "Female"}</option>
                <option value="other">{hi ? "अन्य" : "Other"}</option>
              </Select>
            </Field>
            <details className="sm:col-span-2 rounded-xl border border-slate-200 dark:border-[#1F2F47] px-3.5 py-2.5">
              <summary className="flex items-center justify-between gap-2 text-sm font-semibold text-slate-900 dark:text-white cursor-pointer list-none">
                {hi ? "और जानकारी" : "More Information"}
                <ChevronDown size={16} className="text-slate-500 shrink-0" />
              </summary>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3.5 pb-1">
                <Field label={hi ? "प्रवेश तिथि" : "Admission Date"}>
                  <Input
                    type="date"
                    value={editStudent.admission_date || todayISO()}
                    onChange={(e) => setEditStudent({ ...editStudent, admission_date: e.target.value })}
                  />
                </Field>
                <Field label={hi ? "कक्षा" : "Class"}>
                  <Input
                    value={editStudent.class_name || ""}
                    onChange={(e) => setEditStudent({ ...editStudent, class_name: e.target.value })}
                    placeholder={hi ? "जैसे कक्षा 6" : "For example Class 6"}
                  />
                </Field>
                <Field label={hi ? "माता का नाम" : "Mother's Name"}>
                  <Input
                    value={editStudent.mother_name || ""}
                    onChange={(e) => setEditStudent({ ...editStudent, mother_name: e.target.value })}
                  />
                </Field>
                <Field label={hi ? "पिता का मोबाइल" : "Father's Mobile"}>
                  <Input
                    type="tel"
                    value={editStudent.father_mobile || ""}
                    onChange={(e) => setEditStudent({ ...editStudent, father_mobile: e.target.value })}
                  />
                </Field>
                <Field label={hi ? "माता का मोबाइल" : "Mother's Mobile"}>
                  <Input
                    type="tel"
                    value={editStudent.mother_mobile || ""}
                    onChange={(e) => setEditStudent({ ...editStudent, mother_mobile: e.target.value })}
                  />
                </Field>
                <Field label={hi ? "पिता का व्यवसाय" : "Father's Occupation"}>
                  <Input
                    value={editStudent.father_occupation || ""}
                    onChange={(e) => setEditStudent({ ...editStudent, father_occupation: e.target.value })}
                  />
                </Field>
                <Field label={hi ? "माता का व्यवसाय" : "Mother's Occupation"}>
                  <Input
                    value={editStudent.mother_occupation || ""}
                    onChange={(e) => setEditStudent({ ...editStudent, mother_occupation: e.target.value })}
                  />
                </Field>
                <Field
                  label={hi ? "अभिभावक ईमेल (पोर्टल)" : "Parent Email (Portal)"}
                  hint={
                    hi
                      ? "अभिभावक इसी ईमेल से पोर्टल में प्रवेश करेंगे।"
                      : "The parent will sign in to the portal with this email."
                  }
                >
                  <Input
                    type="email"
                    value={editStudent.portal_email || ""}
                    onChange={(e) => setEditStudent({ ...editStudent, portal_email: e.target.value })}
                  />
                </Field>
                <Field label={hi ? "धर्म" : "Religion"}>
                  <Select
                    value={editStudent.religion || ""}
                    onChange={(e) => setEditStudent({ ...editStudent, religion: e.target.value })}
                  >
                    <option value="">{hi ? "धर्म चुनिए" : "Select religion"}</option>
                    {editStudent.religion &&
                      !RELIGION_OPTIONS.some(([v]) => v === editStudent.religion) && (
                        <option value={editStudent.religion}>
                          {editStudent.religion}
                        </option>
                      )}
                    {RELIGION_OPTIONS.map(([value, en]) => (
                      <option key={value} value={value}>
                        {hi ? value : en}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label={hi ? "वर्ग" : "Category"}>
                  <Select
                    value={editStudent.category || ""}
                    onChange={(e) => setEditStudent({ ...editStudent, category: e.target.value })}
                  >
                    <option value="">{hi ? "वर्ग चुनिए" : "Select category"}</option>
                    {editStudent.category &&
                      !CATEGORY_OPTIONS.some(([v]) => v === editStudent.category) && (
                        <option value={editStudent.category}>
                          {editStudent.category}
                        </option>
                      )}
                    {CATEGORY_OPTIONS.map(([value, en]) => (
                      <option key={value} value={value}>
                        {hi ? value : en}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label={hi ? "छूट (₹ / माह)" : "Discount (₹ / month)"}>
                  <Input
                    type="number"
                    min={0}
                    value={editStudent.discount ?? 0}
                    onChange={(e) => setEditStudent({ ...editStudent, discount: Number(e.target.value || 0) })}
                  />
                </Field>
              </div>
            </details>
            <div className="sm:col-span-2">
              <Field label={hi ? "पता" : "Address"}>
                <Textarea
                  value={editStudent.address || ""}
                  onChange={(e) => setEditStudent({ ...editStudent, address: e.target.value })}
                />
              </Field>
            </div>
          </form>
        )}
      </Sheet>

      {/* Add/Edit Batch Sheet */}
      <Sheet
        open={!!editBatch}
        onClose={() => setEditBatch(null)}
        title={editBatch?.id ? (hi ? "बैच बदलिए" : "Edit Batch") : hi ? "नया बैच बनाइए" : "Create New Batch"}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditBatch(null)}>
              {t("cancel")}
            </Button>
            <Button type="submit" form="batch-form" disabled={saving}>
              {saving ? t("saving") : t("save")}
            </Button>
          </>
        }
      >
        {editBatch && (
          <form id="batch-form" onSubmit={saveBatch} className="space-y-4">
            <Field label={hi ? "बैच का नाम" : "Batch Name"} required>
              <Input
                required
                value={editBatch.name || ""}
                onChange={(e) => setEditBatch({ ...editBatch, name: e.target.value })}
              />
            </Field>
            <Field label={hi ? "मासिक फीस (₹)" : "Monthly Fee (₹)"} required>
              <Input
                type="number"
                required
                value={editBatch.monthly_fee ?? editBatch.fee_amount ?? ""}
                onChange={(e) =>
                  setEditBatch({
                    ...editBatch,
                    monthly_fee: Number(e.target.value),
                    fee_amount: Number(e.target.value),
                  })
                }
              />
            </Field>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label={hi ? "शुरू समय" : "Start Time"}>
                <TimeSelect hi={hi} value={batchStart} onChange={setBatchStart} ariaLabel={hi ? "शुरू समय" : "Start Time"} />
              </Field>
              <Field label={hi ? "ख़त्म समय" : "End Time"}>
                <TimeSelect hi={hi} value={batchEnd} onChange={setBatchEnd} ariaLabel={hi ? "ख़त्म समय" : "End Time"} />
              </Field>
            </div>
            <Field label={hi ? "दिन चुनिए" : "Choose Days"}>
              <div className="space-y-2">
                <div className="grid grid-cols-7 gap-1 sm:flex sm:flex-wrap sm:gap-1.5">
                  {(hi ? BATCH_DAYS_HI : BATCH_DAYS_EN).map((label, day) => {
                    const on = batchDaysSel.includes(day);
                    return (
                      <button
                        key={label}
                        type="button"
                        aria-pressed={on}
                        onClick={() =>
                          setBatchDaysSel(
                            on
                              ? batchDaysSel.filter((d) => d !== day)
                              : [...batchDaysSel, day].sort((a, b) => a - b)
                          )
                        }
                        className={`min-h-[44px] px-0.5 sm:px-3 rounded-lg text-[11px] sm:text-sm font-medium cursor-pointer border ${
                          on
                            ? "bg-emerald-700 text-white border-emerald-700"
                            : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-transparent"
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
                <div className="grid grid-cols-3 gap-1.5 sm:flex sm:flex-wrap">
                  <button
                    type="button"
                    onClick={() => setBatchDaysSel([0, 1, 2, 3, 4, 5])}
                    className="min-h-[36px] px-1 sm:px-3 rounded-lg text-xs font-medium cursor-pointer bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                  >
                    {hi ? "सोम–शनि" : "Mon–Sat"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setBatchDaysSel([0, 1, 2, 3, 4, 5, 6])}
                    className="min-h-[36px] px-1 sm:px-3 rounded-lg text-xs font-medium cursor-pointer bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                  >
                    {hi ? "हर दिन" : "Every day"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setBatchDaysSel([])}
                    className="min-h-[36px] px-1 sm:px-3 rounded-lg text-xs font-medium cursor-pointer bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                  >
                    {hi ? "साफ़ कीजिए" : "Clear"}
                  </button>
                </div>
              </div>
            </Field>
            <Field label={hi ? "विषय चुनिए (पूर्णांक सहित)" : "Choose Subjects (with Max Marks)"}>
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-1.5 sm:flex sm:flex-wrap">
                  {[
                    ...BATCH_SUBJECT_PRESETS,
                    ...batchSubjects
                      .filter((x) => !BATCH_SUBJECT_PRESETS.some(([en]) => en === x.name))
                      .map((x) => [x.name, x.name] as [string, string]),
                  ].map(([en, labelHi]) => {
                    const on = batchSubjects.some((x) => x.name === en);
                    return (
                      <button
                        key={en}
                        type="button"
                        aria-pressed={on}
                        onClick={() =>
                          setBatchSubjects(
                            on
                              ? batchSubjects.filter((x) => x.name !== en)
                              : [...batchSubjects, { name: en, max: 50 }]
                          )
                        }
                        className={`min-h-[44px] px-2 sm:px-3 rounded-lg text-[13px] sm:text-sm font-medium cursor-pointer border ${
                          on
                            ? "bg-emerald-700 text-white border-emerald-700"
                            : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-transparent"
                        }`}
                      >
                        {hi ? labelHi : en}
                      </button>
                    );
                  })}
                </div>
                {batchSubjects.map((sub) => (
                  <div key={sub.name} className="flex items-center gap-2">
                    <span className="flex-1 min-w-0 text-sm text-slate-700 dark:text-slate-200">
                      {hi
                        ? BATCH_SUBJECT_PRESETS.find(([en]) => en === sub.name)?.[1] || sub.name
                        : sub.name}
                    </span>
                    <Input
                      type="number"
                      inputMode="numeric"
                      min={1}
                      aria-label={hi ? "पूर्णांक" : "Max marks"}
                      className="w-24 shrink-0 text-center tabular-nums"
                      value={sub.max}
                      onChange={(e) =>
                        setBatchSubjects(
                          batchSubjects.map((x) =>
                            x.name === sub.name
                              ? { ...x, max: Number(e.target.value || 0) }
                              : x
                          )
                        )
                      }
                    />
                  </div>
                ))}
                <div className="flex gap-2">
                  <Input
                    className="flex-1 min-w-0"
                    value={customSubject}
                    onChange={(e) => setCustomSubject(e.target.value)}
                    placeholder={hi ? "अपना विषय लिखिए" : "Write your own subject"}
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      const name = customSubject.trim();
                      if (!name || batchSubjects.some((x) => x.name === name)) return;
                      setBatchSubjects([...batchSubjects, { name, max: 50 }]);
                      setCustomSubject("");
                    }}
                  >
                    {hi ? "जोड़िए" : "Add"}
                  </Button>
                </div>
              </div>
            </Field>
            <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 px-3 py-2.5 text-sm text-slate-700 dark:text-slate-200">
              {[
                batchTimingText(batchStart, batchEnd)
                  ? `${hi ? "समय" : "Time"}: ${batchTimingText(batchStart, batchEnd)}`
                  : "",
                batchDaysText(batchDaysSel, hi)
                  ? `${hi ? "दिन" : "Days"}: ${batchDaysText(batchDaysSel, hi)}`
                  : "",
              ]
                .filter(Boolean)
                .join(" · ") ||
                (hi
                  ? "समय और दिन चुनिए — यहाँ झलक दिखेगी।"
                  : "Choose time and days — preview will show here.")}
            </div>
          </form>
        )}
      </Sheet>

      {/* Student Profile Sheet */}
      <Sheet
        open={!!profileStudent}
        onClose={() => setProfileStudent(null)}
        title={hi ? "विद्यार्थी प्रोफ़ाइल" : "Student Profile"}
        subtitle={profileStudent?.admission_no || undefined}
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setProfileStudent(null)}>
              {t("close")}
            </Button>
            {profileStudent && isManager && (
              <Button
                onClick={() => {
                  openEditStudent(profileStudent);
                  setProfileStudent(null);
                }}
              >
                <Edit3 size={14} /> {hi ? "बदलें" : "Edit"}
              </Button>
            )}
          </>
        }
      >
        {profileStudent &&
          (() => {
            const s = profileStudent;
            const batch = batchMap.get(s.batch_id || "");
            const fee = Number(
              s.fee_amount ?? batch?.monthly_fee ?? batch?.fee_amount ?? 0
            );
            const mobile = s.mobile || s.father_mobile || s.mother_mobile;
            const chips = Array.from(
              new Set([batch?.name, s.class_name].filter(Boolean) as string[])
            );
            const info: Array<[string, string]> = (
              [
                [hi ? "प्रवेश क्रमांक" : "Admission No.", s.admission_no],
                [
                  hi ? "प्रवेश तिथि" : "Admission Date",
                  s.admission_date ? formatDate(s.admission_date, lang) : null,
                ],
                [hi ? "पिता का नाम" : "Father's Name", s.father_name || s.parent_name],
                [hi ? "माता का नाम" : "Mother's Name", s.mother_name],
                [hi ? "मोबाइल" : "Mobile", s.mobile],
                [hi ? "पिता का मोबाइल" : "Father's Mobile", s.father_mobile],
                [hi ? "माता का मोबाइल" : "Mother's Mobile", s.mother_mobile],
                [hi ? "पिता का व्यवसाय" : "Father's Occupation", s.father_occupation],
                [hi ? "माता का व्यवसाय" : "Mother's Occupation", s.mother_occupation],
                [hi ? "अभिभावक ईमेल (पोर्टल)" : "Parent Email (Portal)", s.portal_email],
                [hi ? "कक्षा" : "Class", s.class_name],
                [
                  hi ? "जन्म तिथि" : "Date of Birth",
                  s.dob ? formatDate(s.dob, lang) : null,
                ],
                [hi ? "लिंग" : "Gender", s.gender ? genderLabel(s.gender, hi) : null],
                [hi ? "वर्ग" : "Category", s.category],
                [hi ? "धर्म" : "Religion", s.religion],
                [hi ? "पता" : "Address", s.address],
                [
                  hi ? "मासिक फीस" : "Monthly Fee",
                  fee > 0
                    ? `${formatINR(Math.max(0, fee - Number(s.discount || 0)))}${
                        Number(s.discount || 0) > 0
                          ? ` (${hi ? "छूट" : "Discount"} ${formatINR(s.discount)})`
                          : ""
                      }`
                    : null,
                ],
              ] as Array<[string, string | null | undefined]>
            ).filter(([, v]) => !!v) as Array<[string, string]>;
            return (
              <div className="space-y-4">
                <div className="flex items-center gap-3">
                  <EditableAvatar
                    name={s.name}
                    photoUrl={s.photo_url}
                    kind="students"
                    recordId={s.id}
                    hi={hi}
                    canEdit={isManager}
                    className="w-16 h-16"
                    textClassName="text-base"
                    onSaved={() => refreshCore(true)}
                  />
                  <div className="min-w-0">
                    <div className="text-lg font-bold text-slate-900 dark:text-white truncate">
                      {s.name}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1">
                      {chips.map((chip) => (
                        <span
                          key={chip}
                          className="text-xs font-medium px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                        >
                          {chip}
                        </span>
                      ))}
                      <StatusText
                        tone={
                          s.active
                            ? "success"
                            : isAlumni(s)
                              ? "gold"
                              : "danger"
                        }
                      >
                        {s.active
                          ? hi
                            ? "सक्रिय"
                            : "Active"
                          : isAlumni(s)
                            ? hi
                              ? "पूर्व विद्यार्थी"
                              : "Alumni"
                            : hi
                              ? "निष्क्रिय"
                              : "Inactive"}
                      </StatusText>
                      {isAlumni(s) && s.left_date && (
                        <span className="text-xs text-slate-500 tabular-nums">
                          {hi
                            ? `${formatDate(s.left_date, lang)} से`
                            : `since ${formatDate(s.left_date, lang)}`}
                          {s.left_reason ? ` · ${s.left_reason}` : ""}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div
                    className={`rounded-xl px-3 py-2.5 ${
                      profileFees.balance > 0
                        ? "bg-amber-50 dark:bg-amber-950/40"
                        : "bg-emerald-50 dark:bg-emerald-950/40"
                    }`}
                  >
                    <div className="text-[11px] text-slate-500">
                      {hi ? "कुल बकाया फीस" : "Total Fees Due"}
                    </div>
                    <div className="font-mono text-base font-bold tabular-nums text-slate-900 dark:text-white">
                      {profileFees.balance > 0
                        ? formatINR(profileFees.balance)
                        : hi
                          ? "कोई बकाया नहीं ✓"
                          : "No dues ✓"}
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-50 dark:bg-[#12233C] px-3 py-2.5">
                    <div className="text-[11px] text-slate-500">
                      {hi ? "आने वाला टेस्ट" : "Upcoming Test"}
                    </div>
                    {profileUpcomingTests.length > 0 ? (
                      profileUpcomingTests.slice(0, 3).map((t) => (
                        <div
                          key={t.id}
                          className="text-sm font-medium text-slate-900 dark:text-white"
                        >
                          {t.title}
                          <span className="block text-[11px] font-normal text-slate-500">
                            {formatDate(t.test_date, lang)}
                          </span>
                        </div>
                      ))
                    ) : (
                      <div className="text-sm text-slate-700 dark:text-slate-200">
                        {hi ? "कोई आने वाला टेस्ट नहीं है" : "No upcoming test"}
                      </div>
                    )}
                  </div>
                </div>

                {mobile && (
                  <div className="flex items-center gap-2">
                    <a
                      href={`tel:${mobile}`}
                      className="min-h-[42px] px-4 rounded-lg bg-navy-900 text-white text-sm font-medium inline-flex items-center gap-1.5"
                    >
                      <Phone size={15} /> {hi ? "कॉल कीजिए" : "Call"} · {mobile}
                    </a>
                    <a
                      href={whatsappUrl(
                        mobile,
                        renderTemplate(
                          settings,
                          hi ? "student_whatsapp_hi" : "student_whatsapp_en",
                          { name: s.name }
                        )
                      )}
                      target="_blank"
                      rel="noreferrer"
                      className="min-h-[42px] px-4 rounded-lg bg-emerald-700 text-white text-sm font-medium inline-flex items-center gap-1.5"
                    >
                      <MessageCircle size={15} /> WhatsApp
                    </a>
                  </div>
                )}

                {isManager && (
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      onClick={() => goToFeesForStudent(s)}
                    >
                      <IndianRupee size={14} />{" "}
                      {hi ? "फीस जमा कीजिए" : "Collect Fees"}
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => goToFamilyForStudent(s)}
                    >
                      <Users size={14} />{" "}
                      {hi
                        ? "भाई-बहन / परिवार जोड़िए"
                        : "Add Sibling / Family"}
                    </Button>
                    {s.active ? (
                      <>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => openGapStart(s)}
                        >
                          <Clock size={14} />{" "}
                          {hi ? "अंतराल शुरू कीजिए" : "Start Gap"}
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => openAlumni(s)}
                        >
                          <GraduationCap size={14} />{" "}
                          {hi ? "पूर्व विद्यार्थी कीजिए" : "Make Alumni"}
                        </Button>
                      </>
                    ) : isAlumni(s) ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => reactivateAlumni(s)}
                      >
                        <RotateCcw size={14} />{" "}
                        {hi ? "फिर सक्रिय कीजिए" : "Make Active Again"}
                      </Button>
                    ) : (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => openRejoin(s)}
                      >
                        <Power size={14} /> {hi ? "पुनः प्रवेश" : "Rejoin"}
                      </Button>
                    )}
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => openBatchChange(s)}
                    >
                      <Layers size={14} />{" "}
                      {hi ? "बैच बदलिए" : "Change Batch"}
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={sendingLinkId === s.id}
                      onClick={() => sendParentLink(s)}
                    >
                      <Send size={14} />{" "}
                      {hi ? "अभिभावक को लिंक भेजिए" : "Send Parent Link"}
                    </Button>
                    {isAdmin && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => softDeleteStudent(s)}
                      >
                        <Trash2 size={14} /> {hi ? "हटाइए" : "Delete"}
                      </Button>
                    )}
                  </div>
                )}

                {(gapTableMissing || batchChangeTableMissing) && (
                  <p className="text-sm text-amber-700 dark:text-amber-400">
                    {hi
                      ? "अंतराल/बैच का इतिहास अभी दर्ज नहीं होगा।"
                      : "Gap/batch history will not be recorded yet."}
                  </p>
                )}

                {profileError && (
                  <p className="text-sm text-rose-700 dark:text-rose-400">{profileError}</p>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0D1626] border border-slate-200 dark:border-[#1F2F47]">
                    <div className="text-[11px] text-slate-500">
                      {hi ? "फीस जमा (कुल)" : "Fees Paid (Total)"}
                    </div>
                    <div className="font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums mt-0.5">
                      {profileLoading ? "…" : formatINR(profileFees.paid)}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0D1626] border border-slate-200 dark:border-[#1F2F47]">
                    <div className="text-[11px] text-slate-500">
                      {hi ? "फीस बकाया" : "Fees Balance"}
                    </div>
                    <div className="font-mono font-bold text-rose-700 dark:text-rose-400 tabular-nums mt-0.5">
                      {profileLoading ? "…" : formatINR(profileFees.balance)}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0D1626] border border-slate-200 dark:border-[#1F2F47]">
                    <div className="text-[11px] text-slate-500">
                      {hi ? "उपस्थिति (कुल)" : "Attendance (Overall)"}
                    </div>
                    <div className="font-mono font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                      {profileLoading
                        ? "…"
                        : profileAtt.pct === null
                          ? "—"
                          : `${profileAtt.pct}%`}
                    </div>
                    <div className="text-[11px] text-slate-500 tabular-nums">
                      {hi
                        ? `${profileAtt.present}/${profileAtt.total} दिन`
                        : `${profileAtt.present}/${profileAtt.total} days`}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0D1626] border border-slate-200 dark:border-[#1F2F47]">
                    <div className="text-[11px] text-slate-500">
                      {hi ? "उपस्थिति (इस महीने)" : "Attendance (This Month)"}
                    </div>
                    <div className="font-mono font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                      {profileLoading
                        ? "…"
                        : profileAtt.monthPct === null
                          ? "—"
                          : `${profileAtt.monthPct}%`}
                    </div>
                    <div className="text-[11px] text-slate-500 tabular-nums">
                      {hi
                        ? `${profileAtt.monthPresent}/${profileAtt.monthTotal} दिन · अनुपस्थित ${profileAtt.absent} · अवकाश ${profileAtt.leave}`
                        : `${profileAtt.monthPresent}/${profileAtt.monthTotal} days · Absent ${profileAtt.absent} · Leave ${profileAtt.leave}`}
                    </div>
                  </div>
                </div>

                {info.length > 0 && (
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-2">
                      {hi ? "जानकारी" : "Details"}
                    </h3>
                    <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 text-sm">
                      {info.map(([label, value]) => (
                        <div key={label} className="flex justify-between gap-3">
                          <dt className="text-slate-500 shrink-0">{label}</dt>
                          <dd className="text-slate-900 dark:text-white text-right break-words">
                            {value}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                )}

                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-2">
                    {hi ? "हाल की फीस जमा" : "Recent Fee Payments"}
                  </h3>
                  {profileLoading ? (
                    <p className="text-sm text-slate-500">{t("loading")}</p>
                  ) : profilePayments.length === 0 ? (
                    <p className="text-sm text-slate-500">
                      {hi
                        ? "अभी कोई फीस जमा दर्ज नहीं है।"
                        : "No fee payments recorded yet."}
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
                      {profilePayments.slice(0, 6).map((p) => (
                        <div
                          key={p.id}
                          className="py-2 flex items-center justify-between gap-3 text-sm"
                        >
                          <div className="min-w-0">
                            <div className="text-slate-900 dark:text-white">
                              {formatMonthLabel(p.month, lang)}
                            </div>
                            <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                              {[p.receipt_no, formatDate(p.paid_on, lang)]
                                .filter(Boolean)
                                .join(" · ")}
                            </div>
                          </div>
                          <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums shrink-0">
                            {formatINR(p.amount_paid)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-2 inline-flex items-center gap-1.5">
                    <History size={14} />{" "}
                    {hi ? "अंतराल इतिहास" : "Gap History"}
                  </h3>
                  {profileLoading ? (
                    <p className="text-sm text-slate-500">{t("loading")}</p>
                  ) : profileGaps.length === 0 ? (
                    <p className="text-sm text-slate-500">
                      {hi
                        ? "कोई अंतराल दर्ज नहीं है।"
                        : "No gaps recorded."}
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
                      {profileGaps.map((g) => (
                        <div key={g.id} className="py-2 text-sm">
                          <div className="flex items-center justify-between gap-3">
                            <div className="text-slate-900 dark:text-white tabular-nums">
                              {formatDate(g.from_date, lang)}
                              {" – "}
                              {g.to_date
                                ? formatDate(g.to_date, lang)
                                : hi
                                  ? "अभी अंतराल में"
                                  : "Currently on gap"}
                            </div>
                            {g.to_date ? (
                              <span className="text-xs text-slate-500 tabular-nums shrink-0">
                                {hi
                                  ? `${gapDayCount(g.from_date, g.to_date)} दिन`
                                  : `${gapDayCount(g.from_date, g.to_date)} days`}
                              </span>
                            ) : (
                              <StatusText tone="warning">
                                {hi ? "चल रहा है" : "Open"}
                              </StatusText>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {[
                              !isManager && g.to_date
                                ? feeModeLabel(g.fee_mode, hi)
                                : null,
                              g.reason,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </div>
                          {isManager && (
                            <div className="flex flex-wrap items-center gap-2 mt-1.5">
                              <Select
                                aria-label={
                                  hi
                                    ? "आधे महीने की फीस कैसे लगे"
                                    : "Fee for the partial month"
                                }
                                value={g.fee_mode}
                                disabled={profileActionBusy === g.id}
                                onChange={(e) =>
                                  changeGapFeeMode(
                                    g,
                                    e.target.value as GapFeeMode
                                  )
                                }
                                className="w-auto min-h-[38px] text-xs"
                              >
                                <option value="days">
                                  {feeModeLabel("days", hi)}
                                </option>
                                <option value="waived">
                                  {feeModeLabel("waived", hi)}
                                </option>
                                <option value="full">
                                  {feeModeLabel("full", hi)}
                                </option>
                              </Select>
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                disabled={profileActionBusy === g.id}
                                onClick={() => deleteGapRow(g)}
                              >
                                <Trash2 size={13} />{" "}
                                {hi ? "अंतराल हटाइए" : "Delete Gap"}
                              </Button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-2 inline-flex items-center gap-1.5">
                    <Layers size={14} />{" "}
                    {hi ? "बैच परिवर्तन इतिहास" : "Batch Change History"}
                  </h3>
                  {profileLoading ? (
                    <p className="text-sm text-slate-500">{t("loading")}</p>
                  ) : profileBatchChanges.length === 0 ? (
                    <p className="text-sm text-slate-500">
                      {hi
                        ? "बैच परिवर्तन दर्ज नहीं है।"
                        : "No batch changes recorded."}
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
                      {profileBatchChanges.map((c) => (
                        <div key={c.id} className="py-2 text-sm">
                          <div className="flex items-center gap-1.5 text-slate-900 dark:text-white">
                            <span className="truncate">
                              {c.from_batch_name ||
                                batchMap.get(c.from_batch_id || "")?.name ||
                                "—"}
                            </span>
                            <ArrowRight
                              size={13}
                              className="text-slate-400 shrink-0"
                            />
                            <span className="truncate font-medium">
                              {c.to_batch_name ||
                                batchMap.get(c.to_batch_id || "")?.name ||
                                "—"}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 tabular-nums">
                            {[
                              formatDate(c.change_date, lang),
                              hi
                                ? `नई फीस ${formatMonthLabel(c.fee_from_month, lang)} से`
                                : `New fee from ${formatMonthLabel(c.fee_from_month, lang)}`,
                              c.reason,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </div>
                          {isManager && (
                            <div className="mt-1.5">
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                disabled={profileActionBusy === c.id}
                                onClick={() => deleteBatchChangeRow(c)}
                              >
                                <Trash2 size={13} />{" "}
                                {hi ? "यह अभिलेख हटाइए" : "Delete Record"}
                              </Button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <StudentDocumentsPanel studentId={s.id} />

                <BehaviourNotes student={s} />
              </div>
            );
          })()}
      </Sheet>

      {/* अंतराल शुरू / पुनः प्रवेश (सिर्फ़ Manager) */}
      <Sheet
        open={!!gapSheet}
        onClose={() => setGapSheet(null)}
        title={
          gapSheet?.mode === "rejoin"
            ? hi
              ? "पुनः प्रवेश"
              : "Rejoin"
            : hi
              ? "अंतराल शुरू कीजिए"
              : "Start Gap"
        }
        subtitle={gapSheet?.student.name}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setGapSheet(null)}>
              {t("cancel")}
            </Button>
            <Button
              type="submit"
              form="gap-form"
              disabled={
                saving ||
                (gapSheet?.mode === "rejoin" && rejoinOpenGap === undefined) ||
                (gapSheet?.mode === "start" &&
                  !nameMatches(gapForm.confirmName, gapSheet.student.name))
              }
            >
              {saving
                ? t("saving")
                : gapSheet?.mode === "rejoin"
                  ? hi
                    ? "पुनः प्रवेश कीजिए"
                    : "Rejoin"
                  : hi
                    ? "अंतराल शुरू कीजिए"
                    : "Start Gap"}
            </Button>
          </>
        }
      >
        {gapSheet && (
          <form id="gap-form" onSubmit={submitGap} className="space-y-4">
            {gapSheet.mode === "start" ? (
              <>
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  {hi
                    ? "विद्यार्थी निष्क्रिय हो जाएँगे। प्रवेश तिथि वही रहेगी; अंतराल का समय दर्ज रहेगा, ताकि बाद में पुनः प्रवेश हो सके।"
                    : "The student will become inactive. The admission date stays the same; the gap is recorded so they can rejoin later."}
                </p>
                <Field
                  label={hi ? "किस तिथि से बंद" : "Gap starts on"}
                  required
                  hint={
                    hi
                      ? "इस दिन से फीस/उपस्थिति नहीं लगेगी।"
                      : "No fee/attendance from this day."
                  }
                >
                  <Input
                    type="date"
                    required
                    max={todayISO()}
                    value={gapForm.fromDate}
                    onChange={(e) =>
                      setGapForm({ ...gapForm, fromDate: e.target.value })
                    }
                  />
                </Field>
                <Field label={hi ? "कारण (चाहें तो)" : "Reason (optional)"}>
                  <Textarea
                    value={gapForm.reason}
                    onChange={(e) =>
                      setGapForm({ ...gapForm, reason: e.target.value })
                    }
                  />
                </Field>
                <Field
                  label={
                    hi
                      ? `पूरा नाम लिखिए: ${gapSheet.student.name}`
                      : `Type the full name: ${gapSheet.student.name}`
                  }
                  required
                  hint={
                    hi
                      ? "निष्क्रिय करने से पहले नाम लिखना ज़रूरी है।"
                      : "Typing the name is required before making inactive."
                  }
                >
                  <Input
                    required
                    value={gapForm.confirmName}
                    onChange={(e) =>
                      setGapForm({ ...gapForm, confirmName: e.target.value })
                    }
                    placeholder={gapSheet.student.name}
                    autoComplete="off"
                  />
                </Field>
              </>
            ) : rejoinOpenGap === undefined ? (
              <p className="text-sm text-slate-500">{t("loading")}</p>
            ) : (
              <>
                {rejoinOpenGap ? (
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    {hi
                      ? `अंतराल ${formatDate(rejoinOpenGap.from_date, lang)} से चल रहा है${rejoinOpenGap.reason ? ` (${rejoinOpenGap.reason})` : ""}।`
                      : `On gap since ${formatDate(rejoinOpenGap.from_date, lang)}${rejoinOpenGap.reason ? ` (${rejoinOpenGap.reason})` : ""}.`}
                  </p>
                ) : (
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    {hi
                      ? "इनका कोई अंतराल दर्ज नहीं है। पुनः प्रवेश पर विद्यार्थी सक्रिय हो जाएँगे।"
                      : "No gap is recorded for this student. Rejoining will make them active."}
                  </p>
                )}
                <Field
                  label={hi ? "किस तिथि से फिर शुरू" : "Rejoins on"}
                  required
                  hint={
                    hi
                      ? "इस दिन से फीस/उपस्थिति लगेगी।"
                      : "Fee/attendance applies from this day."
                  }
                >
                  <Input
                    type="date"
                    required
                    max={todayISO()}
                    min={rejoinOpenGap?.from_date}
                    value={gapForm.toDate}
                    onChange={(e) =>
                      setGapForm({ ...gapForm, toDate: e.target.value })
                    }
                  />
                </Field>
                {rejoinOpenGap && (
                  <Field
                    label={
                      hi
                        ? "आधे महीने की फीस कैसे लगे"
                        : "Fee for the partial month"
                    }
                    hint={
                      hi
                        ? "जिस महीने पूरे समय बंद रहे, उस महीने की फीस हर हाल में शून्य रहेगी।"
                        : "A month spent fully on gap is always charged zero."
                    }
                  >
                    <Select
                      value={gapForm.feeMode}
                      onChange={(e) =>
                        setGapForm({
                          ...gapForm,
                          feeMode: e.target.value as GapFeeMode,
                        })
                      }
                    >
                      <option value="days">{feeModeLabel("days", hi)}</option>
                      <option value="waived">
                        {feeModeLabel("waived", hi)}
                      </option>
                      <option value="full">{feeModeLabel("full", hi)}</option>
                    </Select>
                  </Field>
                )}
              </>
            )}
          </form>
        )}
      </Sheet>

      {/* बैच बदलिए (सिर्फ़ Manager) */}
      <Sheet
        open={!!batchChangeSheet}
        onClose={() => setBatchChangeSheet(null)}
        title={hi ? "बैच बदलिए" : "Change Batch"}
        subtitle={batchChangeSheet?.name}
        size="sm"
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setBatchChangeSheet(null)}
            >
              {t("cancel")}
            </Button>
            <Button type="submit" form="batch-change-form" disabled={saving}>
              {saving ? t("saving") : hi ? "बैच बदलिए" : "Change Batch"}
            </Button>
          </>
        }
      >
        {batchChangeSheet &&
          (() => {
            const s = batchChangeSheet;
            const fromBatch = batchMap.get(s.batch_id || "");
            const toBatch = batchMap.get(batchChangeForm.toBatchId);
            const feeFromMonth = batchChangeForm.changeDate
              ? addMonthsYM(
                  batchChangeForm.changeDate.slice(0, 7),
                  batchChangeForm.feeFrom === "next" ? 1 : 0
                )
              : "";
            return (
              <form
                id="batch-change-form"
                onSubmit={submitBatchChange}
                className="space-y-4"
              >
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  {hi
                    ? `अभी का बैच: ${fromBatch?.name || "—"}${fromBatch ? ` (${formatINR(fromBatch.monthly_fee ?? fromBatch.fee_amount ?? 0)}/महीना)` : ""}। पुरानी उपस्थिति/फीस पुराने बैच में ही रहेगी।`
                    : `Current batch: ${fromBatch?.name || "—"}${fromBatch ? ` (${formatINR(fromBatch.monthly_fee ?? fromBatch.fee_amount ?? 0)}/month)` : ""}. Past attendance/fees stay with the old batch.`}
                </p>
                <Field label={hi ? "नया बैच" : "New Batch"} required>
                  <Select
                    required
                    value={batchChangeForm.toBatchId}
                    onChange={(e) =>
                      setBatchChangeForm({
                        ...batchChangeForm,
                        toBatchId: e.target.value,
                      })
                    }
                  >
                    <option value="">
                      {hi ? "नया बैच चुनिए" : "Select new batch"}
                    </option>
                    {batches
                      .filter((b) => b.active && b.id !== s.batch_id)
                      .map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name} ({formatINR(b.monthly_fee ?? b.fee_amount ?? 0)})
                        </option>
                      ))}
                  </Select>
                </Field>
                <Field
                  label={hi ? "किस तिथि से नया बैच" : "New batch from"}
                  required
                  hint={
                    hi
                      ? "इस तिथि से उपस्थिति नए बैच में लगेगी।"
                      : "Attendance goes to the new batch from this date."
                  }
                >
                  <Input
                    type="date"
                    required
                    value={batchChangeForm.changeDate}
                    onChange={(e) =>
                      setBatchChangeForm({
                        ...batchChangeForm,
                        changeDate: e.target.value,
                      })
                    }
                  />
                </Field>
                <Field
                  label={
                    hi
                      ? "नए बैच की फीस किस महीने से लगे"
                      : "New batch fee from"
                  }
                  hint={
                    feeFromMonth
                      ? hi
                        ? `नई फीस ${formatMonthLabel(feeFromMonth, lang)} से लगेगी${toBatch ? ` (${formatINR(toBatch.monthly_fee ?? toBatch.fee_amount ?? 0)}/महीना)` : ""}।`
                        : `New fee applies from ${formatMonthLabel(feeFromMonth, lang)}${toBatch ? ` (${formatINR(toBatch.monthly_fee ?? toBatch.fee_amount ?? 0)}/month)` : ""}.`
                      : undefined
                  }
                >
                  <Select
                    value={batchChangeForm.feeFrom}
                    onChange={(e) =>
                      setBatchChangeForm({
                        ...batchChangeForm,
                        feeFrom: e.target.value as "same" | "next",
                      })
                    }
                  >
                    <option value="same">
                      {hi ? "उसी महीने से" : "Same month"}
                      {batchChangeForm.changeDate
                        ? ` (${formatMonthLabel(batchChangeForm.changeDate.slice(0, 7), lang)})`
                        : ""}
                    </option>
                    <option value="next">
                      {hi ? "अगले महीने से" : "Next month"}
                      {batchChangeForm.changeDate
                        ? ` (${formatMonthLabel(addMonthsYM(batchChangeForm.changeDate.slice(0, 7), 1), lang)})`
                        : ""}
                    </option>
                  </Select>
                </Field>
                {s.fee_amount != null && Number(s.fee_amount) > 0 && (
                  <p className="text-sm text-amber-700 dark:text-amber-400">
                    {hi
                      ? `इनकी अपनी तय फीस ${formatINR(s.fee_amount)} है — बैच बदलने से फीस नहीं बदलेगी।`
                      : `This student has a custom fee of ${formatINR(s.fee_amount)} — changing batch will not change the fee.`}
                  </p>
                )}
                <Field label={hi ? "कारण (चाहें तो)" : "Reason (optional)"}>
                  <Textarea
                    value={batchChangeForm.reason}
                    onChange={(e) =>
                      setBatchChangeForm({
                        ...batchChangeForm,
                        reason: e.target.value,
                      })
                    }
                  />
                </Field>
              </form>
            );
          })()}
      </Sheet>

      {/* दस्तावेज़: प्रवेश पत्र / प्रमाण-पत्र / पहचान-पत्र (letterhead) */}
      <StudentDocumentSheet
        student={docStudent?.s ?? null}
        batch={docStudent ? batchMap.get(docStudent.s.batch_id || "") : undefined}
        logoSrc={logoSrc}
        initialType={docStudent?.type ?? "letter"}
        onClose={() => setDocStudent(null)}
      />
      {/* पूर्व विद्यार्थी कीजिए — सिर्फ़ Manager, नाम लिखकर */}
      <Sheet
        open={!!alumniSheet && isManager}
        onClose={() => setAlumniSheet(null)}
        title={hi ? "पूर्व विद्यार्थी कीजिए" : "Make Alumni"}
        subtitle={alumniSheet?.name}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setAlumniSheet(null)}>
              {t("cancel")}
            </Button>
            <Button
              type="submit"
              form="alumni-form"
              disabled={
                saving ||
                !alumniSheet ||
                !nameMatches(alumniForm.confirmName, alumniSheet.name)
              }
            >
              {saving
                ? t("saving")
                : hi
                  ? "पूर्व विद्यार्थी कीजिए"
                  : "Make Alumni"}
            </Button>
          </>
        }
      >
        {alumniSheet && (
          <form id="alumni-form" onSubmit={submitAlumni} className="space-y-4">
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {hi
                ? "पढ़ाई पूरी करके गए विद्यार्थी सक्रिय सूची, फीस और उपस्थिति से हट जाएँगे। अभिलेख सुरक्षित रहेगा और पूर्व विद्यार्थियों की अलग सूची में दिखेंगे। चाहें तो बाद में फिर सक्रिय कर सकते हैं।"
                : "The student will leave the active list, fees and attendance. The record stays safe in the separate alumni list, and they can be made active again later."}
            </p>
            <Field label={hi ? "छोड़ने की तिथि" : "Leaving Date"} required>
              <Input
                type="date"
                required
                max={todayISO()}
                value={alumniForm.leftDate}
                onChange={(e) =>
                  setAlumniForm({ ...alumniForm, leftDate: e.target.value })
                }
              />
            </Field>
            <Field label={hi ? "कारण (चाहें तो)" : "Reason (optional)"}>
              <Textarea
                value={alumniForm.reason}
                onChange={(e) =>
                  setAlumniForm({ ...alumniForm, reason: e.target.value })
                }
                placeholder={
                  hi ? "जैसे पाठ्यक्रम पूर्ण" : "For example: course completed"
                }
              />
            </Field>
            <Field
              label={
                hi
                  ? `पूरा नाम लिखिए: ${alumniSheet.name}`
                  : `Type the full name: ${alumniSheet.name}`
              }
              required
              hint={
                hi
                  ? "पूर्व विद्यार्थी करने से पहले नाम लिखना ज़रूरी है।"
                  : "Typing the name is required before making alumni."
              }
            >
              <Input
                required
                value={alumniForm.confirmName}
                onChange={(e) =>
                  setAlumniForm({ ...alumniForm, confirmName: e.target.value })
                }
                placeholder={alumniSheet.name}
                autoComplete="off"
              />
            </Field>
          </form>
        )}
      </Sheet>

      <BulkAdmissionSheet open={bulkOpen} onClose={() => setBulkOpen(false)} />
      <NewSessionSheet
        open={sessionOpen}
        onClose={() => setSessionOpen(false)}
      />
      <NameConfirmSheet
        request={nameConfirm}
        hi={hi}
        busy={nameConfirmBusy}
        onClose={() => setNameConfirm(null)}
      />
    </div>
  );
};
export default StudentsView;
