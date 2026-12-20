import React, { useEffect, useMemo, useState } from "react";
import {
  Plus,
  BookOpen,
  Calendar,
  Trash2,
  ArrowLeft,
  Award,
  Download,
  Printer,
  Search,
  Save,
  X,
  Pencil,
  FileText,
} from "lucide-react";
import { sb } from "../lib/supabase";
import { useAppData } from "../lib/appContext";
import { useI18n } from "../lib/i18n";
import { ACADEMY_INFO, downloadFile, formatDate, toCSV, todayISO } from "../lib/utils";
import type { Batch, Student, TestItem, TestMark, TimetableSlot } from "../lib/types";
import {
  ActionRow,
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  Field,
  Input,
  SectionHeader,
  SegmentedTabs,
  Select,
  Sheet,
  StatCard,
  StatusText,
  TableSkeleton,
  Textarea,
  useToast,
} from "../components/ui/Primitives";
import { TimeSelect } from "../components/TimeSelect";
import {
  ExamSheetsPanel,
  ResultSmsButtons,
} from "../components/port/AcademicsExtras";
import { MeritListSheet, ResultCardSheet } from "../components/Documents";
import { logActivity } from "../lib/activity";

/* ------------------------------------------------------------------ */
/* Types & helpers                                                     */
/* ------------------------------------------------------------------ */

interface SubjectDef {
  name: string;
  max: number;
}

interface SubjectRow {
  name: string;
  max: string;
}

interface EntryRow {
  absent: boolean;
  values: Record<string, string>;
}

interface RankedRow {
  student: Student;
  mark: TestMark;
  rank: number;
}

const DAY_NAMES_EN = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const DAY_NAMES_HI = ["रविवार", "सोमवार", "मंगलवार", "बुधवार", "गुरुवार", "शुक्रवार", "शनिवार"];
/** Select order: Monday first, Sunday last. Value = JS getDay() number (DB day_of_week int). */
const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

const round2 = (n: number): number => Math.round(n * 100) / 100;

const fmtNum = (n: number | null | undefined): string => {
  if (n === null || n === undefined || !Number.isFinite(Number(n))) return "—";
  const v = round2(Number(n));
  return Number.isInteger(v) ? String(v) : String(v);
};

/** subjects jsonb is [{name, max}]; tolerate string entries from older data. */
const parseSubjects = (raw: unknown): SubjectDef[] => {
  if (!Array.isArray(raw)) return [];
  const out: SubjectDef[] = [];
  for (const item of raw) {
    if (typeof item === "string" && item.trim()) {
      out.push({ name: item.trim(), max: 100 });
    } else if (item && typeof item === "object") {
      const name = String((item as { name?: unknown }).name || "").trim();
      const max = Number((item as { max?: unknown }).max);
      if (name && Number.isFinite(max) && max > 0) out.push({ name, max });
    }
  }
  return out;
};

const testSubjects = (test: TestItem): SubjectDef[] => {
  const parsed = parseSubjects(test.subjects);
  return parsed.length > 0 ? parsed : [{ name: "Total", max: 100 }];
};

const batchSubjectRows = (batch?: Batch): SubjectRow[] =>
  parseSubjects(batch?.subjects).map((s) => ({ name: s.name, max: String(s.max) }));

const dayLabel = (value: number | string | null | undefined, hi: boolean): string => {
  if (typeof value === "number" && value >= 0 && value <= 6) {
    return hi ? DAY_NAMES_HI[value] : DAY_NAMES_EN[value];
  }
  const idx = DAY_NAMES_EN.indexOf(String(value || ""));
  if (idx >= 0) return hi ? DAY_NAMES_HI[idx] : DAY_NAMES_EN[idx];
  return String(value ?? "—");
};

const daySortValue = (value: number | string | null | undefined): number => {
  const n = typeof value === "number" ? value : DAY_NAMES_EN.indexOf(String(value || ""));
  const pos = DAY_ORDER.indexOf(n);
  return pos >= 0 ? pos : 99;
};

/* ------------------------------------------------------------------ */
/* Strings (English / Hindi Devanagari)                                */
/* ------------------------------------------------------------------ */

const STR = {
  en: {
    testsTab: "Tests & Results",
    timetableTab: "Class Timetable",
    newTest: "New Test",
    addSlot: "Add Slot",
    scheduledTests: "Tests & Exams",
    scheduledSub: "Create a test, enter marks, and see the result and merit list.",
    noTests: "No tests created yet",
    noTestsDesc: "Create the first test to start entering marks.",
    noBatchAccess: "No batch is assigned to you yet. Please ask the Admin to tick your batches.",
    allBatches: "All batches",
    subjects: "subjects",
    maxMarks: "Max",
    entered: "entered",
    absentWord: "absent",
    notEnteredYet: "Marks not entered yet",
    viewResult: "Result",
    enterMarks: "Enter Marks",
    backToTests: "All Tests",
    deleteTest: "Delete Test",
    deleteTestConfirm:
      "Delete this test? Its marks and result will also be hidden. This cannot be undone from the app.",
    testDeleted: "Test deleted",
    result: "Result",
    meritList: "Merit List",
    meritSub: "Top 10 ranks",
    rank: "Rank",
    student: "Student",
    admissionNo: "Admission No.",
    total: "Total",
    percentage: "Percentage",
    status: "Status",
    present: "Present",
    absent: "Absent",
    pending: "Not entered",
    appeared: "Appeared",
    classAverage: "Class Average",
    highest: "Highest",
    subjectAverage: "Subject-wise Average",
    subject: "Subject",
    average: "Average",
    weakestSubject: "Weakest subject",
    weakestNote: "needs the most attention",
    noMarksYet: "No marks entered for this test yet",
    noMarksDesc: "Tap Enter Marks to fill the marks sheet for this batch.",
    print: "Print",
    csv: "CSV",
    // Create test
    createTitle: "Create New Test",
    testTitle: "Test Title",
    testTitlePh: "e.g. Weekly Test 5",
    batch: "Batch",
    selectBatch: "Select batch",
    testDate: "Test Date",
    note: "Note (optional)",
    subjectName: "Subject",
    subjectNamePh: "Subject name",
    maxMarksLabel: "Max Marks",
    addSubject: "Add Subject",
    removeSubject: "Remove subject",
    totalMax: "Total maximum marks",
    cancel: "Cancel",
    save: "Save",
    saving: "Saving...",
    testCreated: "Test created",
    errTitle: "Please enter the test title.",
    errBatch: "Please select a batch.",
    errBatchAccess: "You can create tests only for your assigned batches.",
    errSubjectName: "Please enter a name for every subject.",
    errSubjectMax: "Maximum marks must be more than 0 for every subject.",
    errSubjectDup: "The same subject is added twice. Please keep each subject only once.",
    errSaveTest: "Could not save the test",
    // Marks entry
    marksSheet: "Marks Sheet",
    searchStudent: "Search student",
    absentTick: "Absent",
    marksHint:
      "Tick Absent for students who did not appear. A blank subject counts as 0 in the total. Leave a student fully blank if marks are not ready yet.",
    noStudents: "No active students in this batch",
    saveMarks: "Save Marks",
    marksSaved: "Marks saved",
    errMarksRange: "marks must be between 0 and",
    errMarksNumber: "please enter numbers only",
    fixErrors: "Please correct these entries before saving:",
    errSaveMarks: "Could not save marks",
    enteredCount: "students filled",
    // Timetable
    weeklyTimetable: "Weekly Timetable",
    noSlots: "No class slots added",
    day: "Day",
    time: "Time",
    faculty: "Faculty",
    action: "Action",
    addSlotTitle: "Add Timetable Slot",
    start: "Start",
    end: "End",
    unassigned: "Unassigned",
    slotAdded: "Class slot added",
    slotRemoved: "Slot removed",
    errSaveSlot: "Could not add slot",
    loadFailed: "Could not load tests. The test tables may not be set up yet.",
    retry: "Retry",
    editTest: "Edit Test",
    testUpdated: "Test updated. Entered marks are unchanged.",
    editWarn:
      "Marks already entered will stay as they are. If you rename a subject, its old marks will not show under the new name — please re-enter them if needed.",
    editSlot: "Edit Slot",
    slotUpdated: "Class slot updated",
    slotNote: "Note (room / special point)",
    meritDoc: "Merit List Document",
    resultCard: "Result Card",
  },
  hi: {
    testsTab: "परीक्षा और परिणाम",
    timetableTab: "कक्षा समय-सारणी",
    newTest: "नई परीक्षा",
    addSlot: "समय जोड़ें",
    scheduledTests: "परीक्षाएँ",
    scheduledSub: "परीक्षा बनाएँ, अंक भरें, और परिणाम व मेधा सूची देखें।",
    noTests: "अभी कोई परीक्षा नहीं बनाई गई है",
    noTestsDesc: "अंक भरना शुरू करने के लिए पहली परीक्षा बनाएँ।",
    noBatchAccess: "आपको अभी कोई बैच नहीं दिया गया है। कृपया Admin से अपने बैच टिक करवाएँ।",
    allBatches: "सभी बैच",
    subjects: "विषय",
    maxMarks: "पूर्णांक",
    entered: "भरे गए",
    absentWord: "अनुपस्थित",
    notEnteredYet: "अंक अभी नहीं भरे गए हैं",
    viewResult: "परिणाम",
    enterMarks: "अंक भरें",
    backToTests: "सभी परीक्षाएँ",
    deleteTest: "परीक्षा हटाएँ",
    deleteTestConfirm:
      "क्या यह परीक्षा हटानी है? इसके अंक और परिणाम भी छिप जाएँगे। ऐप से यह वापस नहीं होगा।",
    testDeleted: "परीक्षा हटा दी गई",
    result: "परिणाम",
    meritList: "मेधा सूची",
    meritSub: "प्रथम 10 स्थान",
    rank: "स्थान",
    student: "विद्यार्थी",
    admissionNo: "प्रवेश क्रमांक",
    total: "कुल अंक",
    percentage: "प्रतिशत",
    status: "स्थिति",
    present: "उपस्थित",
    absent: "अनुपस्थित",
    pending: "अंक नहीं भरे",
    appeared: "उपस्थित विद्यार्थी",
    classAverage: "कक्षा औसत",
    highest: "सर्वाधिक अंक",
    subjectAverage: "विषय-वार औसत",
    subject: "विषय",
    average: "औसत",
    weakestSubject: "सबसे कमज़ोर विषय",
    weakestNote: "इस पर सबसे अधिक ध्यान चाहिए",
    noMarksYet: "इस परीक्षा के अंक अभी नहीं भरे गए हैं",
    noMarksDesc: "इस बैच की अंक-पत्रक भरने के लिए ‘अंक भरें’ दबाएँ।",
    print: "प्रिंट",
    csv: "CSV",
    createTitle: "नई परीक्षा बनाएँ",
    testTitle: "परीक्षा का नाम",
    testTitlePh: "जैसे — साप्ताहिक परीक्षा 5",
    batch: "बैच",
    selectBatch: "बैच चुनें",
    testDate: "परीक्षा तिथि",
    note: "टिप्पणी (वैकल्पिक)",
    subjectName: "विषय",
    subjectNamePh: "विषय का नाम",
    maxMarksLabel: "पूर्णांक",
    addSubject: "विषय जोड़ें",
    removeSubject: "विषय हटाएँ",
    totalMax: "कुल पूर्णांक",
    cancel: "रद्द करें",
    save: "सहेजें",
    saving: "सहेज रहे हैं...",
    testCreated: "परीक्षा बन गई",
    errTitle: "कृपया परीक्षा का नाम लिखें।",
    errBatch: "कृपया बैच चुनें।",
    errBatchAccess: "आप केवल अपने दिए गए बैचों की परीक्षा बना सकते हैं।",
    errSubjectName: "कृपया हर विषय का नाम लिखें।",
    errSubjectMax: "हर विषय का पूर्णांक 0 से अधिक होना चाहिए।",
    errSubjectDup: "एक ही विषय दो बार जोड़ दिया गया है। कृपया हर विषय एक ही बार रखें।",
    errSaveTest: "परीक्षा सहेजी नहीं जा सकी",
    marksSheet: "अंक-पत्रक",
    searchStudent: "विद्यार्थी खोजें",
    absentTick: "अनुपस्थित",
    marksHint:
      "जो विद्यार्थी परीक्षा में नहीं आए, उनके आगे अनुपस्थित टिक करें। खाली छोड़ा विषय कुल अंक में 0 गिना जाएगा। जिनके अंक तैयार न हों, उन्हें पूरा खाली छोड़ दें।",
    noStudents: "इस बैच में कोई सक्रिय विद्यार्थी नहीं है",
    saveMarks: "अंक सहेजें",
    marksSaved: "अंक सहेज लिए गए",
    errMarksRange: "अंक 0 से",
    errMarksNumber: "कृपया केवल अंक लिखें",
    fixErrors: "सहेजने से पहले कृपया ये प्रविष्टियाँ ठीक करें:",
    errSaveMarks: "अंक सहेजे नहीं जा सके",
    enteredCount: "विद्यार्थी भरे गए",
    weeklyTimetable: "साप्ताहिक समय-सारणी",
    noSlots: "अभी कोई कक्षा समय नहीं जोड़ा गया है",
    day: "दिन",
    time: "समय",
    faculty: "शिक्षक",
    action: "कार्रवाई",
    addSlotTitle: "समय-सारणी में समय जोड़ें",
    start: "आरंभ",
    end: "समाप्ति",
    unassigned: "नियुक्त नहीं",
    slotAdded: "कक्षा का समय जोड़ दिया गया",
    slotRemoved: "समय हटा दिया गया",
    errSaveSlot: "समय जोड़ा नहीं जा सका",
    loadFailed: "परीक्षाएँ लोड नहीं हो सकीं। संभव है परीक्षा की तालिकाएँ अभी बनी न हों।",
    retry: "पुनः प्रयास करें",
    editTest: "परीक्षा बदलिए",
    testUpdated: "परीक्षा बदल दी गई है। भरे गए अंक जैसे थे वैसे ही हैं।",
    editWarn:
      "पहले से भरे गए अंक वैसे ही रहेंगे। विषय का नाम बदलने पर पुराने अंक नए नाम के नीचे नहीं दिखेंगे — ज़रूरत हो तो अंक फिर से भरिए।",
    editSlot: "समय बदलिए",
    slotUpdated: "कक्षा का समय बदल दिया गया है",
    slotNote: "टिप्पणी (कमरा / ख़ास बात)",
    meritDoc: "मेधा सूची दस्तावेज़",
    resultCard: "परिणाम पत्र",
  },
} as const;

/* ------------------------------------------------------------------ */
/* View                                                                */
/* ------------------------------------------------------------------ */

export const AcademicsView: React.FC<{ initialSub?: string }> = ({ initialSub }) => {
  const { batches, students, teachers, profile, isManager, myBatchIds, loadingCore, logoSrc } =
    useAppData();
  const { lang } = useI18n();
  const hi = lang === "hi";
  const L = hi ? STR.hi : STR.en;
  const { toast } = useToast();

  const [tab, setTab] = useState(initialSub === "sheets" ? "sheets" : "tests");
  const [tests, setTests] = useState<TestItem[]>([]);
  const [slots, setSlots] = useState<TimetableSlot[]>([]);
  const [marksSummary, setMarksSummary] = useState<
    Record<string, { entered: number; absent: number }>
  >({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [batchFilter, setBatchFilter] = useState<string>("all");
  const [selectedTestId, setSelectedTestId] = useState<string | null>(null);
  const [marks, setMarks] = useState<TestMark[]>([]);
  const [marksLoading, setMarksLoading] = useState(false);

  const [testForm, setTestForm] = useState<{
    id?: string;
    title: string;
    batch_id: string;
    test_date: string;
    note: string;
    subjects: SubjectRow[];
  } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [newSlot, setNewSlot] = useState<Partial<TimetableSlot> | null>(null);
  const [saving, setSaving] = useState(false);

  const [entryOpen, setEntryOpen] = useState(false);
  const [entry, setEntry] = useState<Record<string, EntryRow>>({});
  const [entrySearch, setEntrySearch] = useState("");
  const [entryErrors, setEntryErrors] = useState<string[]>([]);
  const [savingMarks, setSavingMarks] = useState(false);
  const [meritDocOpen, setMeritDocOpen] = useState(false);
  const [resultCard, setResultCard] = useState<{
    student: Student;
    rank: number | null;
    total: number;
    pct: number;
    absent: boolean;
    marks: Record<string, number> | null;
  } | null>(null);

  /** Manager: all batches. Teacher/staff: only ticked batches (myBatchIds). */
  const visibleBatches = useMemo(
    () => (isManager ? batches : batches.filter((b) => myBatchIds.includes(b.id))),
    [batches, isManager, myBatchIds]
  );
  const allowedBatchIds = useMemo(
    () => new Set(visibleBatches.map((b) => b.id)),
    [visibleBatches]
  );
  const canManageBatch = (batchId?: string | null): boolean =>
    isManager || (!!batchId && myBatchIds.includes(batchId));

  const visibleTests = useMemo(
    () =>
      tests.filter(
        (tItem) =>
          (isManager || allowedBatchIds.has(tItem.batch_id)) &&
          (batchFilter === "all" || tItem.batch_id === batchFilter)
      ),
    [tests, isManager, allowedBatchIds, batchFilter]
  );

  const selectedTest = useMemo(
    () => tests.find((tItem) => tItem.id === selectedTestId) || null,
    [tests, selectedTestId]
  );

  const load = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [tRes, sRes, mRes] = await Promise.all([
        sb.from("tests").select("*").is("deleted_at", null).order("test_date", { ascending: false }),
        sb.from("timetable").select("*").is("deleted_at", null).order("start_time"),
        sb.from("test_marks").select("test_id,absent").is("deleted_at", null),
      ]);
      if (tRes.error) {
        setLoadError(`${L.loadFailed} (${tRes.error.message})`);
        setTests([]);
      } else {
        setTests((tRes.data as TestItem[]) || []);
      }
      setSlots((sRes.data as TimetableSlot[]) || []);
      const summary: Record<string, { entered: number; absent: number }> = {};
      for (const row of (mRes.data || []) as Array<{ test_id: string; absent: boolean }>) {
        const cur = summary[row.test_id] || { entered: 0, absent: 0 };
        cur.entered += 1;
        if (row.absent) cur.absent += 1;
        summary[row.test_id] = cur;
      }
      setMarksSummary(summary);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadMarks = async (testId: string) => {
    setMarksLoading(true);
    try {
      const { data, error } = await sb
        .from("test_marks")
        .select("*")
        .eq("test_id", testId)
        .is("deleted_at", null);
      if (error) throw error;
      setMarks((data as TestMark[]) || []);
    } catch (err) {
      toast(err instanceof Error ? err.message : L.errSaveMarks, { tone: "error" });
      setMarks([]);
    } finally {
      setMarksLoading(false);
    }
  };

  useEffect(() => {
    if (selectedTestId) loadMarks(selectedTestId);
    else setMarks([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedTestId]);

  /* ------------------------- derived result data ------------------------- */

  const studentById = useMemo(() => {
    const map = new Map<string, Student>();
    for (const s of students) map.set(s.id, s);
    return map;
  }, [students]);

  const batchStudents = useMemo(() => {
    if (!selectedTest) return [];
    return students
      .filter((s) => s.active && s.batch_id === selectedTest.batch_id)
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [students, selectedTest]);

  /** Entry sheet: active batch students + anyone who already has marks in this test. */
  const entryStudents = useMemo(() => {
    const seen = new Set(batchStudents.map((s) => s.id));
    const extra: Student[] = [];
    for (const m of marks) {
      if (!seen.has(m.student_id)) {
        const s = studentById.get(m.student_id);
        if (s) {
          extra.push(s);
          seen.add(s.id);
        }
      }
    }
    return [...batchStudents, ...extra.sort((a, b) => a.name.localeCompare(b.name))];
  }, [batchStudents, marks, studentById]);

  const result = useMemo(() => {
    if (!selectedTest) return null;
    const subjects = testSubjects(selectedTest);
    const maxTotal = subjects.reduce((sum, s) => sum + s.max, 0);

    const appeared: Array<{ student: Student; mark: TestMark }> = [];
    const absentRows: Array<{ student: Student; mark: TestMark }> = [];
    const markedIds = new Set<string>();
    for (const mark of marks) {
      const student = studentById.get(mark.student_id);
      if (!student) continue;
      markedIds.add(mark.student_id);
      (mark.absent ? absentRows : appeared).push({ student, mark });
    }
    appeared.sort(
      (a, b) =>
        Number(b.mark.total) - Number(a.mark.total) ||
        a.student.name.localeCompare(b.student.name)
    );
    absentRows.sort((a, b) => a.student.name.localeCompare(b.student.name));

    // Competition ranking: 1, 1, 3 (equal totals share a rank, next rank skips).
    const ranked: RankedRow[] = [];
    appeared.forEach((row, i) => {
      const prev = ranked[i - 1];
      const rank =
        prev && round2(Number(prev.mark.total)) === round2(Number(row.mark.total))
          ? prev.rank
          : i + 1;
      ranked.push({ ...row, rank });
    });

    const pendingStudents = batchStudents.filter((s) => !markedIds.has(s.id));

    const subjectStats = subjects.map((subject) => {
      const values = appeared
        .map((r) => r.mark.marks?.[subject.name])
        .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
      const avg = values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
      return {
        ...subject,
        count: values.length,
        avg,
        avgPct: avg === null ? null : (avg / subject.max) * 100,
        highest: values.length ? Math.max(...values) : null,
      };
    });
    const withAvg = subjectStats.filter((s) => s.avgPct !== null);
    const weakest = withAvg.length
      ? withAvg.reduce((min, s) => ((s.avgPct as number) < (min.avgPct as number) ? s : min))
      : null;

    const classAvgPct = appeared.length
      ? appeared.reduce((sum, r) => sum + Number(r.mark.percentage || 0), 0) / appeared.length
      : null;

    return {
      subjects,
      maxTotal,
      ranked,
      absentRows,
      pendingStudents,
      subjectStats,
      weakest,
      classAvgPct,
      merit: ranked.filter((r) => r.rank <= 10),
    };
  }, [selectedTest, marks, studentById, batchStudents]);

  /* ------------------------- create test ------------------------- */

  const openNewTest = () => {
    const first = visibleBatches[0];
    const prefill = batchSubjectRows(first);
    setFormError(null);
    setTestForm({
      title: "",
      batch_id: first?.id || "",
      test_date: todayISO(),
      note: "",
      subjects: prefill.length ? prefill : [{ name: "", max: "100" }],
    });
  };

  const openEditTest = (test: TestItem) => {
    setFormError(null);
    setTestForm({
      id: test.id,
      title: test.title,
      batch_id: test.batch_id,
      test_date: test.test_date,
      note: test.note || "",
      subjects: testSubjects(test).map((x) => ({
        name: x.name,
        max: String(x.max),
      })),
    });
  };

  const onTestBatchChange = (batchId: string) => {
    if (!testForm) return;
    // Badalte samay vishay jaise hain vaise rahenge — batch badalne
    // par purane vishay/ank nahi udenge.
    if (testForm.id) {
      setTestForm({ ...testForm, batch_id: batchId });
      return;
    }
    const prefill = batchSubjectRows(batches.find((b) => b.id === batchId));
    setTestForm({
      ...testForm,
      batch_id: batchId,
      subjects: prefill.length ? prefill : testForm.subjects,
    });
  };

  const saveTest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!testForm) return;
    const title = testForm.title.trim();
    if (!title) return setFormError(L.errTitle);
    if (!testForm.batch_id) return setFormError(L.errBatch);
    if (!canManageBatch(testForm.batch_id)) return setFormError(L.errBatchAccess);

    const subjects: SubjectDef[] = [];
    const seenNames = new Set<string>();
    for (const row of testForm.subjects) {
      const name = row.name.trim();
      if (!name) return setFormError(L.errSubjectName);
      const max = Number(row.max);
      if (!Number.isFinite(max) || max <= 0) return setFormError(L.errSubjectMax);
      const key = name.toLowerCase();
      if (seenNames.has(key)) return setFormError(L.errSubjectDup);
      seenNames.add(key);
      subjects.push({ name, max: round2(max) });
    }
    if (subjects.length === 0) return setFormError(L.errSubjectName);

    setFormError(null);
    setSaving(true);
    try {
      if (testForm.id) {
        const before = tests.find((x) => x.id === testForm.id);
        const { error } = await sb
          .from("tests")
          .update({
            title,
            batch_id: testForm.batch_id,
            test_date: testForm.test_date || todayISO(),
            note: testForm.note.trim() || null,
            subjects,
          })
          .eq("id", testForm.id);
        if (error) throw error;
        await logActivity({
          actor: profile,
          action: "update",
          tableName: "tests",
          recordId: testForm.id,
          description: `Test updated: ${title}`,
          beforeData: before
            ? {
                title: before.title,
                batch_id: before.batch_id,
                test_date: before.test_date,
                note: before.note ?? null,
                subjects: before.subjects ?? null,
              }
            : null,
          afterData: { title, batch_id: testForm.batch_id, subjects },
        });
        toast(L.testUpdated, { tone: "success" });
        setTestForm(null);
        await load();
        return;
      }
      const { data, error } = await sb
        .from("tests")
        .insert({
          title,
          batch_id: testForm.batch_id,
          test_date: testForm.test_date || todayISO(),
          note: testForm.note.trim() || null,
          subjects,
          created_by: profile?.id || null,
        })
        .select()
        .single();
      if (error) throw error;
      toast(L.testCreated, { tone: "success" });
      setTestForm(null);
      await load();
      if (data?.id) setSelectedTestId(data.id as string);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : L.errSaveTest);
    } finally {
      setSaving(false);
    }
  };

  const deleteTest = async (test: TestItem) => {
    if (!window.confirm(L.deleteTestConfirm)) return;
    const { error } = await sb
      .from("tests")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", test.id);
    if (error) {
      toast(error.message, { tone: "error" });
      return;
    }
    toast(L.testDeleted, {
      undoLabel: hi ? "वापस लीजिए" : "Undo",
      onUndo: async () => {
        const { error: undoError } = await sb
          .from("tests")
          .update({ deleted_at: null })
          .eq("id", test.id);
        if (undoError) {
          toast(undoError.message, { tone: "error" });
          return;
        }
        toast(hi ? "परीक्षा वापस आ गई है।" : "Test restored.", {
          tone: "success",
        });
        await load();
      },
    });
    setSelectedTestId(null);
    await load();
  };

  /* ------------------------- marks entry ------------------------- */

  const openEntry = () => {
    if (!selectedTest || !result) return;
    const next: Record<string, EntryRow> = {};
    const markByStudent = new Map(marks.map((m) => [m.student_id, m]));
    for (const student of entryStudents) {
      const existing = markByStudent.get(student.id);
      const values: Record<string, string> = {};
      for (const subject of result.subjects) {
        const v = existing?.marks?.[subject.name];
        values[subject.name] = typeof v === "number" ? String(v) : "";
      }
      next[student.id] = { absent: !!existing?.absent, values };
    }
    setEntry(next);
    setEntrySearch("");
    setEntryErrors([]);
    setEntryOpen(true);
  };

  const entryRowTotal = (row: EntryRow): number | null => {
    if (row.absent) return 0;
    let total = 0;
    let any = false;
    for (const raw of Object.values(row.values)) {
      if (raw.trim() === "") continue;
      const v = Number(raw);
      if (!Number.isFinite(v)) return null;
      total += v;
      any = true;
    }
    return any ? round2(total) : null;
  };

  const filledCount = useMemo(
    () =>
      entryStudents.filter((s) => {
        const row = entry[s.id];
        return row && (row.absent || Object.values(row.values).some((v) => v.trim() !== ""));
      }).length,
    [entry, entryStudents]
  );

  const saveMarks = async () => {
    if (!selectedTest || !result) return;
    const errors: string[] = [];
    const rows: Array<Record<string, unknown>> = [];
    const clearIds: string[] = [];
    const existingIds = new Set(marks.map((m) => m.student_id));

    for (const student of entryStudents) {
      const row = entry[student.id] || { absent: false, values: {} };
      if (row.absent) {
        rows.push({
          test_id: selectedTest.id,
          student_id: student.id,
          marks: {},
          absent: true,
          total: 0,
          percentage: 0,
          created_by: profile?.id || null,
          deleted_at: null,
        });
        continue;
      }
      const subjectMarks: Record<string, number> = {};
      let total = 0;
      let anyFilled = false;
      for (const subject of result.subjects) {
        const raw = (row.values[subject.name] || "").trim();
        if (raw === "") continue;
        const value = Number(raw);
        if (!Number.isFinite(value)) {
          errors.push(`${student.name} — ${subject.name}: ${L.errMarksNumber}`);
          continue;
        }
        if (value < 0 || value > subject.max) {
          errors.push(
            hi
              ? `${student.name} — ${subject.name}: ${L.errMarksRange} ${fmtNum(subject.max)} के बीच होने चाहिए`
              : `${student.name} — ${subject.name}: ${L.errMarksRange} ${fmtNum(subject.max)}`
          );
          continue;
        }
        subjectMarks[subject.name] = round2(value);
        total += value;
        anyFilled = true;
      }
      if (!anyFilled) {
        // Fully blank: leave untouched, or clear a previously saved row.
        if (existingIds.has(student.id)) clearIds.push(student.id);
        continue;
      }
      const totalRounded = round2(total);
      rows.push({
        test_id: selectedTest.id,
        student_id: student.id,
        marks: subjectMarks,
        absent: false,
        total: totalRounded,
        percentage: result.maxTotal > 0 ? round2((totalRounded / result.maxTotal) * 100) : 0,
        created_by: profile?.id || null,
        deleted_at: null,
      });
    }

    if (errors.length > 0) {
      setEntryErrors(errors);
      return;
    }
    setEntryErrors([]);
    setSavingMarks(true);
    try {
      for (let i = 0; i < rows.length; i += 200) {
        const { error } = await sb
          .from("test_marks")
          .upsert(rows.slice(i, i + 200), { onConflict: "test_id,student_id" });
        if (error) throw error;
      }
      if (clearIds.length > 0) {
        const { error } = await sb
          .from("test_marks")
          .update({ deleted_at: new Date().toISOString() })
          .eq("test_id", selectedTest.id)
          .in("student_id", clearIds);
        if (error) throw error;
      }
      toast(L.marksSaved, { tone: "success" });
      setEntryOpen(false);
      await Promise.all([loadMarks(selectedTest.id), load()]);
    } catch (err) {
      setEntryErrors([err instanceof Error ? err.message : L.errSaveMarks]);
    } finally {
      setSavingMarks(false);
    }
  };

  /* ------------------------- CSV ------------------------- */

  const downloadCsv = () => {
    if (!selectedTest || !result) return;
    const batchName = batches.find((b) => b.id === selectedTest.batch_id)?.name || "";
    const rows: Record<string, unknown>[] = [];
    const base = (student: Student) => ({
      [L.student]: student.name,
      [L.admissionNo]: student.admission_no || "",
      [L.batch]: batchName,
    });
    for (const r of result.ranked) {
      const row: Record<string, unknown> = { [L.rank]: r.rank, ...base(r.student) };
      for (const s of result.subjects) row[`${s.name} (${fmtNum(s.max)})`] = r.mark.marks?.[s.name] ?? "";
      row[L.total] = Number(r.mark.total);
      row[L.maxMarks] = result.maxTotal;
      row[L.percentage] = Number(r.mark.percentage);
      row[L.status] = L.present;
      rows.push(row);
    }
    for (const r of result.absentRows) {
      const row: Record<string, unknown> = { [L.rank]: "", ...base(r.student) };
      for (const s of result.subjects) row[`${s.name} (${fmtNum(s.max)})`] = "";
      row[L.total] = "";
      row[L.maxMarks] = result.maxTotal;
      row[L.percentage] = "";
      row[L.status] = L.absent;
      rows.push(row);
    }
    for (const student of result.pendingStudents) {
      const row: Record<string, unknown> = { [L.rank]: "", ...base(student) };
      for (const s of result.subjects) row[`${s.name} (${fmtNum(s.max)})`] = "";
      row[L.total] = "";
      row[L.maxMarks] = result.maxTotal;
      row[L.percentage] = "";
      row[L.status] = L.pending;
      rows.push(row);
    }
    const safeTitle = selectedTest.title.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "");
    downloadFile(
      `result-${safeTitle || "test"}-${selectedTest.test_date}.csv`,
      toCSV(rows)
    );
  };

  /* ------------------------- timetable (existing) ------------------------- */

  const saveSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSlot?.batch_id || !newSlot?.subject?.trim() || !isManager) return;
    if (
      newSlot.start_time &&
      newSlot.end_time &&
      newSlot.end_time <= newSlot.start_time
    ) {
      toast(
        hi ? "ख़त्म समय शुरू समय से बाद का रखिए।" : "End time must be after start time.",
        { tone: "error" }
      );
      return;
    }
    setSaving(true);
    try {
      const payload = {
        batch_id: newSlot.batch_id,
        day_of_week: Number(newSlot.day_of_week ?? 1),
        start_time: newSlot.start_time || "08:00",
        end_time: newSlot.end_time || "09:00",
        subject: String(newSlot.subject).trim(),
        teacher_id: newSlot.teacher_id || null,
        note: (newSlot.note || "").trim() || null,
        active: true,
      };
      if (newSlot.id) {
        const before = slots.find((x) => x.id === newSlot.id);
        const { error } = await sb
          .from("timetable")
          .update(payload)
          .eq("id", newSlot.id);
        if (error) throw error;
        await logActivity({
          actor: profile,
          action: "update",
          tableName: "timetable",
          recordId: newSlot.id,
          description: `Timetable slot updated: ${payload.subject}`,
          beforeData: before
            ? {
                batch_id: before.batch_id,
                day_of_week: before.day_of_week,
                start_time: before.start_time,
                end_time: before.end_time,
                subject: before.subject,
                teacher_id: before.teacher_id ?? null,
                note: before.note ?? null,
              }
            : null,
          afterData: payload,
        });
        toast(L.slotUpdated, { tone: "success" });
      } else {
        const { error } = await sb.from("timetable").insert(payload);
        if (error) throw error;
        toast(L.slotAdded, { tone: "success" });
      }
      setNewSlot(null);
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : L.errSaveSlot, { tone: "error" });
    } finally {
      setSaving(false);
    }
  };

  const deleteSlot = async (id: string) => {
    if (!isManager) return;
    if (
      !window.confirm(
        hi ? "यह समय-सारणी प्रविष्टि हटा दी जाए?" : "Remove this timetable entry?"
      )
    )
      return;
    const { error } = await sb
      .from("timetable")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", id);
    if (error) {
      toast(error.message, { tone: "error" });
      return;
    }
    toast(L.slotRemoved, {
      undoLabel: hi ? "वापस लीजिए" : "Undo",
      onUndo: async () => {
        const { error: undoError } = await sb
          .from("timetable")
          .update({ deleted_at: null })
          .eq("id", id);
        if (undoError) {
          toast(undoError.message, { tone: "error" });
          return;
        }
        toast(hi ? "समय वापस आ गया है।" : "Slot restored.", {
          tone: "success",
        });
        await load();
      },
    });
    await load();
  };

  const sortedSlots = useMemo(
    () =>
      slots
        .filter((sl) => isManager || myBatchIds.includes(sl.batch_id))
        .sort(
        (a, b) =>
          daySortValue(a.day_of_week) - daySortValue(b.day_of_week) ||
          String(a.start_time || "").localeCompare(String(b.start_time || ""))
      ),
    [slots, isManager, myBatchIds]
  );

  /* ------------------------- render helpers ------------------------- */

  const medalColor = (rank: number): string =>
    rank === 1
      ? "text-amber-500"
      : rank === 2
        ? "text-slate-400"
        : rank === 3
          ? "text-amber-700"
          : "text-slate-300 dark:text-slate-600";

  const batchNameOf = (batchId: string): string =>
    batches.find((b) => b.id === batchId)?.name || L.batch;

  const renderTestDetail = () => {
    if (!selectedTest || !result) return null;
    const canManage = canManageBatch(selectedTest.batch_id);
    const hasMarks = marks.length > 0;
    return (
      <div className="space-y-4">
        <ActionRow className="no-print">
          <Button variant="ghost" size="sm" onClick={() => setSelectedTestId(null)}>
            <ArrowLeft size={14} /> {L.backToTests}
          </Button>
          <div className="flex-1 hidden sm:block" />
          {canManage && (
            <Button size="sm" onClick={openEntry}>
              <Save size={14} /> {L.enterMarks}
            </Button>
          )}
          {canManage && (
            <Button variant="secondary" size="sm" onClick={() => openEditTest(selectedTest)}>
              <Pencil size={14} /> {L.editTest}
            </Button>
          )}
          {hasMarks && result.ranked.length > 0 && (
            <Button variant="secondary" size="sm" onClick={() => setMeritDocOpen(true)}>
              <FileText size={14} /> {L.meritDoc}
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={() => window.print()}>
            <Printer size={14} /> {L.print}
          </Button>
          <Button variant="secondary" size="sm" onClick={downloadCsv}>
            <Download size={14} /> {L.csv}
          </Button>
          {canManage && hasMarks && (
            <ResultSmsButtons
              testId={selectedTest.id}
              testTitle={selectedTest.title}
              batchId={selectedTest.batch_id}
              merit={result.ranked.map((r) => ({
                student: r.student,
                rank: r.rank,
                total: Number(r.mark.total),
                pct: Number(r.mark.percentage),
              }))}
              batchStudents={batchStudents}
            />
          )}
          {canManage && (
            <Button variant="ghost" size="sm" onClick={() => deleteTest(selectedTest)}>
              <Trash2 size={14} /> {L.deleteTest}
            </Button>
          )}
        </ActionRow>

        <Card className="print-card">
          <div className="hidden print:block text-center mb-4">
            <div className="text-lg font-bold">{hi ? ACADEMY_INFO.nameHi : ACADEMY_INFO.nameEn}</div>
            <div className="text-xs">{hi ? ACADEMY_INFO.addressHi : ACADEMY_INFO.addressEn}</div>
          </div>
          <SectionHeader
            title={`${selectedTest.title} — ${L.result}`}
            subtitle={`${batchNameOf(selectedTest.batch_id)} · ${formatDate(selectedTest.test_date, lang)} · ${L.maxMarks} ${fmtNum(result.maxTotal)}${selectedTest.note ? ` · ${selectedTest.note}` : ""}`}
          />

          {marksLoading ? (
            <TableSkeleton rows={5} />
          ) : !hasMarks ? (
            <EmptyState
              icon={<BookOpen size={20} />}
              title={L.noMarksYet}
              description={L.noMarksDesc}
              action={
                canManage ? (
                  <Button size="sm" onClick={openEntry}>
                    {L.enterMarks}
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
                <StatCard
                  label={L.appeared}
                  value={result.ranked.length}
                  meta={`${L.absent} ${result.absentRows.length} · ${L.pending} ${result.pendingStudents.length}`}
                  icon={<BookOpen size={16} />}
                />
                <StatCard
                  label={L.classAverage}
                  value={result.classAvgPct === null ? "—" : `${fmtNum(result.classAvgPct)}%`}
                  icon={<Award size={16} />}
                  tone="gold"
                />
                <StatCard
                  label={L.highest}
                  value={
                    result.ranked.length
                      ? `${fmtNum(Number(result.ranked[0].mark.total))} / ${fmtNum(result.maxTotal)}`
                      : "—"
                  }
                  meta={result.ranked[0]?.student.name}
                  icon={<Award size={16} />}
                  tone="emerald"
                />
                <StatCard
                  label={L.weakestSubject}
                  value={result.weakest ? result.weakest.name : "—"}
                  meta={
                    result.weakest
                      ? `${L.average} ${fmtNum(result.weakest.avgPct)}% · ${L.weakestNote}`
                      : undefined
                  }
                  icon={<BookOpen size={16} />}
                  tone="rose"
                />
              </div>

              {/* Merit list */}
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 mb-2">
                {L.meritList} <span className="text-xs font-normal text-slate-500">({L.meritSub})</span>
              </h3>
              <div className="divide-y divide-slate-100 dark:divide-[#1A2940] mb-6">
                {result.merit.map((r) => (
                  <div key={r.student.id} className="py-2 flex items-center gap-3">
                    <span className={`flex items-center gap-1 w-14 shrink-0 ${medalColor(r.rank)}`}>
                      <Award size={18} fill={r.rank <= 3 ? "currentColor" : "none"} />
                      <span className="text-sm font-bold tabular-nums text-slate-900 dark:text-white">
                        {r.rank}
                      </span>
                    </span>
                    <span className="flex-1 min-w-0 text-sm font-medium text-slate-900 dark:text-white truncate">
                      {r.student.name}
                    </span>
                    <span className="text-sm tabular-nums text-slate-600 dark:text-slate-300">
                      {fmtNum(Number(r.mark.total))} / {fmtNum(result.maxTotal)}
                    </span>
                    <span className="w-16 text-right text-sm font-semibold tabular-nums text-slate-900 dark:text-white">
                      {fmtNum(Number(r.mark.percentage))}%
                    </span>
                  </div>
                ))}
              </div>

              {/* Subject averages */}
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 mb-2">
                {L.subjectAverage}
              </h3>
              <div className="overflow-x-auto mb-6">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-[#1F2F47] text-left text-xs font-medium text-slate-500">
                      <th className="py-2 pr-3">{L.subject}</th>
                      <th className="py-2 px-3 text-right">{L.maxMarks}</th>
                      <th className="py-2 px-3 text-right">{L.average}</th>
                      <th className="py-2 px-3 text-right">{L.percentage}</th>
                      <th className="py-2 pl-3 text-right">{L.highest}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#1A2940]">
                    {result.subjectStats.map((s) => {
                      const isWeakest = result.weakest?.name === s.name && result.subjectStats.length > 1;
                      return (
                        <tr key={s.name} className={isWeakest ? "bg-rose-50 dark:bg-rose-950/30" : undefined}>
                          <td className="py-2.5 pr-3 font-medium">
                            {s.name}
                            {isWeakest && (
                              <span className="ml-2">
                                <StatusText tone="danger">{L.weakestSubject}</StatusText>
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums">{fmtNum(s.max)}</td>
                          <td className="py-2.5 px-3 text-right tabular-nums">{fmtNum(s.avg)}</td>
                          <td className="py-2.5 px-3 text-right tabular-nums">
                            {s.avgPct === null ? "—" : `${fmtNum(s.avgPct)}%`}
                          </td>
                          <td className="py-2.5 pl-3 text-right tabular-nums">{fmtNum(s.highest)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Full result */}
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 mb-2">
                {L.result}
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-[#1F2F47] text-left text-xs font-medium text-slate-500">
                      <th className="py-2 pr-3">{L.rank}</th>
                      <th className="py-2 px-3">{L.student}</th>
                      {result.subjects.map((s) => (
                        <th key={s.name} className="py-2 px-3 text-right whitespace-nowrap">
                          {s.name}
                          <span className="block text-[10px] font-normal">/ {fmtNum(s.max)}</span>
                        </th>
                      ))}
                      <th className="py-2 px-3 text-right">{L.total}</th>
                      <th className="py-2 px-3 text-right">{L.percentage}</th>
                      <th className="py-2 pl-3 text-right no-print">{L.resultCard}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#1A2940]">
                    {result.ranked.map((r) => (
                      <tr key={r.student.id}>
                        <td className="py-2.5 pr-3">
                          <span className="inline-flex items-center gap-1 font-semibold tabular-nums">
                            {r.rank <= 3 && (
                              <Award size={15} className={medalColor(r.rank)} fill="currentColor" />
                            )}
                            {r.rank}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 font-medium whitespace-nowrap">{r.student.name}</td>
                        {result.subjects.map((s) => (
                          <td key={s.name} className="py-2.5 px-3 text-right tabular-nums">
                            {fmtNum(r.mark.marks?.[s.name])}
                          </td>
                        ))}
                        <td className="py-2.5 px-3 text-right font-semibold tabular-nums">
                          {fmtNum(Number(r.mark.total))}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums">
                          {fmtNum(Number(r.mark.percentage))}%
                        </td>
                        <td className="py-2.5 pl-3 text-right no-print">
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              setResultCard({
                                student: r.student,
                                rank: r.rank,
                                total: Number(r.mark.total),
                                pct: Number(r.mark.percentage),
                                absent: false,
                                marks: r.mark.marks || null,
                              })
                            }
                          >
                            <FileText size={13} /> {L.resultCard}
                          </Button>
                        </td>
                      </tr>
                    ))}
                    {result.absentRows.map((r) => (
                      <tr key={r.student.id} className="text-slate-500 dark:text-slate-400">
                        <td className="py-2.5 pr-3">—</td>
                        <td className="py-2.5 px-3 whitespace-nowrap">{r.student.name}</td>
                        {result.subjects.map((s) => (
                          <td key={s.name} className="py-2.5 px-3 text-right">—</td>
                        ))}
                        <td className="py-2.5 px-3 text-right">
                          <StatusText tone="danger">{L.absent}</StatusText>
                        </td>
                        <td className="py-2.5 pl-3 text-right no-print">
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              setResultCard({
                                student: r.student,
                                rank: null,
                                total: 0,
                                pct: 0,
                                absent: true,
                                marks: null,
                              })
                            }
                          >
                            <FileText size={13} /> {L.resultCard}
                          </Button>
                        </td>
                      </tr>
                    ))}
                    {result.pendingStudents.map((student) => (
                      <tr key={student.id} className="text-slate-500 dark:text-slate-400">
                        <td className="py-2.5 pr-3">—</td>
                        <td className="py-2.5 px-3 whitespace-nowrap">{student.name}</td>
                        {result.subjects.map((s) => (
                          <td key={s.name} className="py-2.5 px-3 text-right">—</td>
                        ))}
                        <td className="py-2.5 px-3 text-right">
                          <StatusText tone="warning">{L.pending}</StatusText>
                        </td>
                        <td className="py-2.5 pl-3" />
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Card>
      </div>
    );
  };

  /* ------------------------- render ------------------------- */

  const showTestsLoading = loading || loadingCore;

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 no-print">
        <SegmentedTabs
          active={tab}
          onChange={(id) => {
            setTab(id);
            setSelectedTestId(null);
          }}
          tabs={[
            { id: "tests", label: L.testsTab, count: visibleTests.length },
            { id: "timetable", label: L.timetableTab, count: sortedSlots.length },
            {
              id: "sheets",
              label: hi ? "परीक्षा तिथि-पत्रक" : "Exam Date Sheets",
            },
          ]}
        />
        {tab === "sheets" ? null : tab === "tests" ? (
          visibleBatches.length > 0 && (
            <Button size="sm" onClick={openNewTest}>
              <Plus size={14} /> {L.newTest}
            </Button>
          )
        ) : (
          isManager && (
            <Button
              size="sm"
              onClick={() =>
                setNewSlot({
                  day_of_week: 1,
                  start_time: "08:00",
                  end_time: "09:00",
                  batch_id: batches[0]?.id,
                })
              }
            >
              <Plus size={14} /> {L.addSlot}
            </Button>
          )
        )}
      </div>

      {tab === "tests" && loadError && (
        <div className="no-print">
          <ErrorBanner message={loadError} onRetry={load} />
        </div>
      )}

      {showTestsLoading ? (
        <Card>
          <TableSkeleton rows={5} />
        </Card>
      ) : tab === "tests" ? (
        selectedTest ? (
          renderTestDetail()
        ) : (
          <Card>
            <SectionHeader
              title={L.scheduledTests}
              subtitle={L.scheduledSub}
              action={
                visibleBatches.length > 1 ? (
                  <div className="w-44">
                    <Select value={batchFilter} onChange={(e) => setBatchFilter(e.target.value)}>
                      <option value="all">{L.allBatches}</option>
                      {visibleBatches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </Select>
                  </div>
                ) : undefined
              }
            />
            {!isManager && visibleBatches.length === 0 ? (
              <EmptyState icon={<BookOpen size={20} />} title={L.noBatchAccess} />
            ) : visibleTests.length === 0 ? (
              <EmptyState
                icon={<BookOpen size={20} />}
                title={L.noTests}
                description={L.noTestsDesc}
                action={
                  visibleBatches.length > 0 ? (
                    <Button size="sm" onClick={openNewTest}>
                      <Plus size={14} /> {L.newTest}
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
                {visibleTests.map((tItem) => {
                  const subjects = testSubjects(tItem);
                  const maxTotal = subjects.reduce((sum, s) => sum + s.max, 0);
                  const summary = marksSummary[tItem.id];
                  return (
                    <div
                      key={tItem.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => setSelectedTestId(tItem.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") setSelectedTestId(tItem.id);
                      }}
                      className="w-full py-3 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50 rounded-lg px-2 -mx-2 transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-slate-900 dark:text-white truncate">
                          {tItem.title}
                        </div>
                        <div className="text-xs text-slate-500 tabular-nums">
                          {batchNameOf(tItem.batch_id)} · {formatDate(tItem.test_date, lang)} ·{" "}
                          {subjects.length} {L.subjects} · {L.maxMarks} {fmtNum(maxTotal)}
                        </div>
                        <div className="text-xs mt-0.5">
                          {summary ? (
                            <span className="text-slate-500 tabular-nums">
                              {summary.entered} {L.entered}
                              {summary.absent > 0 ? ` · ${summary.absent} ${L.absentWord}` : ""}
                            </span>
                          ) : (
                            <StatusText tone="warning">{L.notEnteredYet}</StatusText>
                          )}
                        </div>
                      </div>
                      <span className="flex items-center gap-1 shrink-0">
                        {canManageBatch(tItem.batch_id) && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={(e) => {
                              e.stopPropagation();
                              openEditTest(tItem);
                            }}
                          >
                            <Pencil size={13} /> {L.editTest}
                          </Button>
                        )}
                        <span className="text-xs font-medium text-navy-700 dark:text-gold-400">
                          {L.viewResult}
                        </span>
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        )
      ) : tab === "sheets" ? (
        <ExamSheetsPanel
          batches={visibleBatches}
          canManageBatch={canManageBatch}
        />
      ) : (
        <Card>
          <SectionHeader title={L.weeklyTimetable} />
          {sortedSlots.length === 0 ? (
            <EmptyState icon={<Calendar size={20} />} title={L.noSlots} />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-[#1F2F47] text-left text-xs font-medium text-slate-500">
                    <th className="py-2 pr-3">{L.day}</th>
                    <th className="py-2 px-3">{L.time}</th>
                    <th className="py-2 px-3">{L.subject}</th>
                    <th className="py-2 px-3">{L.batch}</th>
                    <th className="py-2 px-3">{L.faculty}</th>
                    <th className="py-2 px-3">{L.slotNote}</th>
                    {isManager && <th className="py-2 pl-3 text-right">{L.action}</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#1A2940]">
                  {sortedSlots.map((s) => (
                    <tr key={s.id}>
                      <td className="py-2.5 pr-3 font-medium whitespace-nowrap">
                        {dayLabel(s.day_of_week, hi)}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-xs tabular-nums whitespace-nowrap">
                        {String(s.start_time || "").slice(0, 5)} – {String(s.end_time || "").slice(0, 5)}
                      </td>
                      <td className="py-2.5 px-3">{s.subject}</td>
                      <td className="py-2.5 px-3 text-xs text-slate-500">{batchNameOf(s.batch_id)}</td>
                      <td className="py-2.5 px-3 text-xs text-slate-500">
                        {teachers.find((t) => t.id === s.teacher_id)?.name || "—"}
                      </td>
                      <td className="py-2.5 px-3 text-xs text-slate-500">{s.note || "—"}</td>
                      {isManager && (
                        <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() =>
                              setNewSlot({
                                id: s.id,
                                batch_id: s.batch_id,
                                day_of_week:
                                  typeof s.day_of_week === "number"
                                    ? s.day_of_week
                                    : DAY_NAMES_EN.indexOf(String(s.day_of_week)),
                                start_time: String(s.start_time || "08:00").slice(0, 5),
                                end_time: String(s.end_time || "09:00").slice(0, 5),
                                subject: s.subject,
                                teacher_id: s.teacher_id || "",
                                note: s.note || "",
                              })
                            }
                            className="p-1.5 text-slate-600 dark:text-slate-300 cursor-pointer"
                            aria-label={L.editSlot}
                            title={L.editSlot}
                          >
                            <Pencil size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteSlot(s.id)}
                            className="p-1.5 text-rose-600 cursor-pointer"
                            aria-label={L.action}
                          >
                            <Trash2 size={14} />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* ---------- Create test sheet ---------- */}
      <Sheet
        open={!!testForm}
        onClose={() => setTestForm(null)}
        title={testForm?.id ? L.editTest : L.createTitle}
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setTestForm(null)}>
              {L.cancel}
            </Button>
            <Button type="submit" form="test-form" disabled={saving}>
              {saving ? L.saving : L.save}
            </Button>
          </>
        }
      >
        {testForm && (
          <form id="test-form" onSubmit={saveTest} className="space-y-3.5">
            {formError && <ErrorBanner message={formError} />}
            {testForm.id && (marksSummary[testForm.id]?.entered || 0) > 0 && (
              <p className="text-xs rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 text-amber-900 dark:text-amber-200 px-3 py-2">
                {L.editWarn}
              </p>
            )}
            <Field label={L.testTitle} required>
              <Input
                required
                value={testForm.title}
                placeholder={L.testTitlePh}
                onChange={(e) => setTestForm({ ...testForm, title: e.target.value })}
              />
            </Field>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label={L.batch} required>
                <Select
                  required
                  value={testForm.batch_id}
                  onChange={(e) => onTestBatchChange(e.target.value)}
                >
                  <option value="">{L.selectBatch}</option>
                  {visibleBatches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={L.testDate} required>
                <Input
                  type="date"
                  required
                  value={testForm.test_date}
                  onChange={(e) => setTestForm({ ...testForm, test_date: e.target.value })}
                />
              </Field>
            </div>

            <div>
              <div className="text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                {L.subjects} <span className="text-rose-600">*</span>
              </div>
              <div className="space-y-2">
                {testForm.subjects.map((row, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <div className="flex-1 min-w-0">
                      <Input
                        value={row.name}
                        placeholder={L.subjectNamePh}
                        aria-label={`${L.subjectName} ${idx + 1}`}
                        onChange={(e) => {
                          const subjects = [...testForm.subjects];
                          subjects[idx] = { ...subjects[idx], name: e.target.value };
                          setTestForm({ ...testForm, subjects });
                        }}
                      />
                    </div>
                    <div className="w-28 shrink-0">
                      <Input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="any"
                        value={row.max}
                        placeholder={L.maxMarksLabel}
                        aria-label={`${L.maxMarksLabel} ${idx + 1}`}
                        onChange={(e) => {
                          const subjects = [...testForm.subjects];
                          subjects[idx] = { ...subjects[idx], max: e.target.value };
                          setTestForm({ ...testForm, subjects });
                        }}
                      />
                    </div>
                    <button
                      type="button"
                      aria-label={L.removeSubject}
                      disabled={testForm.subjects.length <= 1}
                      onClick={() =>
                        setTestForm({
                          ...testForm,
                          subjects: testForm.subjects.filter((_, i) => i !== idx),
                        })
                      }
                      className="min-h-[40px] min-w-[40px] rounded-lg flex items-center justify-center text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-30 cursor-pointer shrink-0"
                    >
                      <X size={16} />
                    </button>
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-between mt-2.5">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    setTestForm({
                      ...testForm,
                      subjects: [...testForm.subjects, { name: "", max: "100" }],
                    })
                  }
                >
                  <Plus size={14} /> {L.addSubject}
                </Button>
                <span className="text-xs text-slate-500 tabular-nums">
                  {L.totalMax}:{" "}
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {fmtNum(
                      testForm.subjects.reduce(
                        (sum, r) => sum + (Number.isFinite(Number(r.max)) ? Number(r.max) : 0),
                        0
                      )
                    )}
                  </span>
                </span>
              </div>
            </div>

            <Field label={L.note}>
              <Textarea
                value={testForm.note}
                onChange={(e) => setTestForm({ ...testForm, note: e.target.value })}
              />
            </Field>
          </form>
        )}
      </Sheet>

      {/* ---------- Marks entry sheet ---------- */}
      <Sheet
        open={entryOpen && !!selectedTest}
        onClose={() => setEntryOpen(false)}
        title={selectedTest ? `${selectedTest.title} — ${L.marksSheet}` : L.marksSheet}
        subtitle={
          selectedTest
            ? `${batchNameOf(selectedTest.batch_id)} · ${formatDate(selectedTest.test_date, lang)}`
            : undefined
        }
        size="lg"
        footer={
          <>
            <span className="mr-auto text-xs text-slate-500 tabular-nums">
              {filledCount} / {entryStudents.length} {L.enteredCount}
            </span>
            <Button variant="secondary" onClick={() => setEntryOpen(false)}>
              {L.cancel}
            </Button>
            <Button onClick={saveMarks} disabled={savingMarks}>
              <Save size={14} /> {savingMarks ? L.saving : L.saveMarks}
            </Button>
          </>
        }
      >
        {selectedTest && result && (
          <div className="space-y-3">
            <p className="text-xs text-slate-500 dark:text-slate-400">{L.marksHint}</p>
            {entryErrors.length > 0 && (
              <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-rose-800 dark:text-rose-200 text-sm">
                <div className="font-medium mb-1">{L.fixErrors}</div>
                <ul className="list-disc pl-5 space-y-0.5 text-xs">
                  {entryErrors.map((err, i) => (
                    <li key={i}>{err}</li>
                  ))}
                </ul>
              </div>
            )}
            <div className="relative">
              <Search
                size={15}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
              />
              <Input
                value={entrySearch}
                onChange={(e) => setEntrySearch(e.target.value)}
                placeholder={L.searchStudent}
                className="pl-9"
              />
            </div>
            {entryStudents.length === 0 ? (
              <EmptyState icon={<BookOpen size={20} />} title={L.noStudents} />
            ) : (
              <div className="overflow-x-auto -mx-5 px-5">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-[#1F2F47] text-left text-xs font-medium text-slate-500">
                      <th className="py-2 pr-3 sticky left-0 bg-white dark:bg-[#101B2E]">{L.student}</th>
                      <th className="py-2 px-2 text-center whitespace-nowrap">{L.absentTick}</th>
                      {result.subjects.map((s) => (
                        <th key={s.name} className="py-2 px-2 text-center whitespace-nowrap">
                          {s.name}
                          <span className="block text-[10px] font-normal">/ {fmtNum(s.max)}</span>
                        </th>
                      ))}
                      <th className="py-2 px-2 text-right">{L.total}</th>
                      <th className="py-2 pl-2 text-right">{L.percentage}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#1A2940]">
                    {entryStudents
                      .filter(
                        (s) =>
                          !entrySearch.trim() ||
                          s.name.toLowerCase().includes(entrySearch.trim().toLowerCase())
                      )
                      .map((student) => {
                        const row = entry[student.id] || { absent: false, values: {} };
                        const total = entryRowTotal(row);
                        return (
                          <tr key={student.id} className={row.absent ? "opacity-60" : undefined}>
                            <td className="py-2 pr-3 font-medium whitespace-nowrap sticky left-0 bg-white dark:bg-[#101B2E]">
                              {student.name}
                              {student.admission_no && (
                                <span className="block text-[10px] font-normal text-slate-400 tabular-nums">
                                  {student.admission_no}
                                </span>
                              )}
                            </td>
                            <td className="py-2 px-2 text-center">
                              <input
                                type="checkbox"
                                checked={row.absent}
                                aria-label={`${student.name} — ${L.absentTick}`}
                                onChange={(e) =>
                                  setEntry({
                                    ...entry,
                                    [student.id]: { ...row, absent: e.target.checked },
                                  })
                                }
                                className="w-5 h-5 accent-rose-600 cursor-pointer"
                              />
                            </td>
                            {result.subjects.map((subject) => {
                              const raw = row.values[subject.name] || "";
                              const value = Number(raw);
                              const invalid =
                                raw.trim() !== "" &&
                                (!Number.isFinite(value) || value < 0 || value > subject.max);
                              return (
                                <td key={subject.name} className="py-2 px-2">
                                  <Input
                                    type="number"
                                    inputMode="decimal"
                                    min="0"
                                    max={subject.max}
                                    step="any"
                                    disabled={row.absent}
                                    value={raw}
                                    aria-label={`${student.name} — ${subject.name}`}
                                    onChange={(e) =>
                                      setEntry({
                                        ...entry,
                                        [student.id]: {
                                          ...row,
                                          values: { ...row.values, [subject.name]: e.target.value },
                                        },
                                      })
                                    }
                                    className={`w-20 text-center tabular-nums ${
                                      invalid ? "border-rose-500 ring-2 ring-rose-500/20" : ""
                                    }`}
                                  />
                                </td>
                              );
                            })}
                            <td className="py-2 px-2 text-right font-semibold tabular-nums whitespace-nowrap">
                              {row.absent ? (
                                <StatusText tone="danger">{L.absent}</StatusText>
                              ) : total === null ? (
                                "—"
                              ) : (
                                `${fmtNum(total)} / ${fmtNum(result.maxTotal)}`
                              )}
                            </td>
                            <td className="py-2 pl-2 text-right tabular-nums whitespace-nowrap">
                              {row.absent || total === null || result.maxTotal === 0
                                ? "—"
                                : `${fmtNum(round2((total / result.maxTotal) * 100))}%`}
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </Sheet>

      {meritDocOpen && selectedTest && result && (
        <MeritListSheet
          testId={selectedTest.id}
          testTitle={selectedTest.title}
          testDate={selectedTest.test_date}
          batchName={batchNameOf(selectedTest.batch_id)}
          maxTotal={result.maxTotal}
          rows={result.ranked.map((r) => ({
            student: r.student,
            rank: r.rank,
            total: Number(r.mark.total),
            pct: Number(r.mark.percentage),
          }))}
          absent={result.absentRows.map((r) => r.student)}
          logoSrc={logoSrc}
          onClose={() => setMeritDocOpen(false)}
        />
      )}
      {resultCard && selectedTest && result && (
        <ResultCardSheet
          student={resultCard.student}
          batchName={batchNameOf(selectedTest.batch_id)}
          testTitle={selectedTest.title}
          testDate={selectedTest.test_date}
          subjects={result.subjects}
          marks={resultCard.marks}
          total={resultCard.total}
          pct={resultCard.pct}
          rank={resultCard.rank}
          absent={resultCard.absent}
          logoSrc={logoSrc}
          onClose={() => setResultCard(null)}
        />
      )}

      {/* ---------- Timetable slot sheet (existing) ---------- */}
      <Sheet
        open={!!newSlot}
        onClose={() => setNewSlot(null)}
        title={newSlot?.id ? L.editSlot : L.addSlotTitle}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setNewSlot(null)}>
              {L.cancel}
            </Button>
            <Button type="submit" form="slot-form" disabled={saving}>
              {saving ? L.saving : L.save}
            </Button>
          </>
        }
      >
        {newSlot && (
          <form id="slot-form" onSubmit={saveSlot} className="space-y-3.5">
            <Field label={L.batch} required>
              <Select
                required
                value={newSlot.batch_id || ""}
                onChange={(e) => setNewSlot({ ...newSlot, batch_id: e.target.value })}
              >
                <option value="">{L.selectBatch}</option>
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={L.day}>
              <Select
                value={String(newSlot.day_of_week ?? 1)}
                onChange={(e) => setNewSlot({ ...newSlot, day_of_week: Number(e.target.value) })}
              >
                {DAY_ORDER.map((d) => (
                  <option key={d} value={d}>
                    {hi ? DAY_NAMES_HI[d] : DAY_NAMES_EN[d]}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label={L.start}>
                <TimeSelect hi={hi} value={newSlot.start_time || "08:00"} onChange={(v) => setNewSlot({ ...newSlot, start_time: v })} ariaLabel={L.start} />
              </Field>
              <Field label={L.end}>
                <TimeSelect hi={hi} value={newSlot.end_time || "09:00"} onChange={(v) => setNewSlot({ ...newSlot, end_time: v })} ariaLabel={L.end} />
              </Field>
            </div>
            <Field label={L.subject} required>
              <Input
                required
                value={newSlot.subject || ""}
                onChange={(e) => setNewSlot({ ...newSlot, subject: e.target.value })}
              />
            </Field>
            <Field label={L.faculty}>
              <Select
                value={newSlot.teacher_id || ""}
                onChange={(e) => setNewSlot({ ...newSlot, teacher_id: e.target.value })}
              >
                <option value="">{L.unassigned}</option>
                {teachers
                  .filter((t) => t.active)
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
              </Select>
            </Field>
            <Field label={L.slotNote}>
              <Input
                value={newSlot.note || ""}
                placeholder={hi ? "जैसे — कमरा 2" : "e.g. Room 2"}
                onChange={(e) => setNewSlot({ ...newSlot, note: e.target.value })}
              />
            </Field>
          </form>
        )}
      </Sheet>
    </div>
  );
};
export default AcademicsView;
