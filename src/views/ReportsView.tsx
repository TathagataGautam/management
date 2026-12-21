import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BarChart3,
  CalendarCheck,
  Download,
  GraduationCap,
  Printer,
  Search,
  Share2,
  ShieldAlert,
  Wallet,
} from "lucide-react";
import { sb } from "../lib/supabase";
import { useAppData } from "../lib/appContext";
import { useI18n } from "../lib/i18n";
import {
  ACADEMY_INFO,
  cn,
  downloadFile,
  formatDate,
  formatINR,
  formatMonthLabel,
  monthISO,
  todayISO,
  toCSV,
} from "../lib/utils";
import type {
  AttendanceRow,
  Batch,
  FeePayment,
  Student,
  StudentBatchChange,
  StudentGap,
} from "../lib/types";
import {
  feeDueForMonth,
  lateFeeForDue,
  loadAllBatchChanges,
  loadAllGaps,
  previousBalanceLedger,
} from "../lib/gapFees";
import {
  downloadElementImage,
  shareElementImage,
} from "../lib/docImage";
import {
  ActionRow,
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  Input,
  SectionHeader,
  SegmentedTabs,
  Select,
  StatusText,
  TableSkeleton,
} from "../components/ui/Primitives";

type ReportTab =
  | "students"
  | "fees"
  | "attendance"
  | "reportcard"
  | "parents"
  | "stuatt"
  | "staffatt";
type FeeStatus = "paid" | "partial" | "unpaid";

const PAGE = 1000;

/** Fetch every row of a query in pages (Supabase caps a single response). */
async function fetchPaged<T>(
  make: (
    from: number,
    to: number
  ) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await make(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    const chunk = data || [];
    rows.push(...chunk);
    if (chunk.length < PAGE) break;
  }
  return rows;
}

const pct = (part: number, total: number): string =>
  total > 0 ? `${((part / total) * 100).toFixed(1)}%` : "—";

const thCls =
  "px-3 py-2 text-left text-[11px] font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap";
const tdCls = "px-3 py-2 text-sm text-slate-800 dark:text-slate-200 whitespace-nowrap";
const tdNum = cn(tdCls, "text-right tabular-nums font-mono text-[13px]");
const thNum = cn(thCls, "text-right");

export const ReportsView: React.FC<{ initialSub?: string }> = ({ initialSub }) => {
  const {
    students,
    batches,
    teachers,
    staff,
    profile,
    isAdmin,
    isManager,
    myBatchIds,
    loadingCore,
  } = useAppData();
  const { lang, t } = useI18n();
  const hi = lang === "hi";
  const L = (en: string, hiText: string) => (hi ? hiText : en);

  const isTeacher = profile?.role === "teacher";
  const canView = isManager || isTeacher;
  const canFees = isManager; // fees report: Admin + Principal only

  const [tab, setTab] = useState<ReportTab>(
    initialSub &&
      ["fees", "attendance", "reportcard", "parents", "stuatt", "staffatt"].includes(
        initialSub
      )
      ? (initialSub as ReportTab)
      : "students"
  );
  const effectiveTab: ReportTab =
    (tab === "fees" && !canFees) || (tab === "staffatt" && !isManager)
      ? "students"
      : tab;
  const reportRef = useRef<HTMLDivElement | null>(null);
  const [repMonth, setRepMonth] = useState(monthISO(0));

  /* ---------------- scope: manager = all batches, teacher = own batches ---------------- */
  const visibleBatches = useMemo<Batch[]>(() => {
    const active = batches.filter((b) => b.active);
    if (isManager) return active;
    return active.filter((b) => myBatchIds.includes(b.id));
  }, [batches, isManager, myBatchIds]);

  const batchMap = useMemo(() => {
    const m = new Map<string, Batch>();
    batches.forEach((b) => m.set(b.id, b));
    return m;
  }, [batches]);

  const scopedStudents = useMemo<Student[]>(() => {
    if (isManager) return students;
    const allowed = new Set(visibleBatches.map((b) => b.id));
    return students.filter((s) => s.batch_id && allowed.has(s.batch_id));
  }, [students, isManager, visibleBatches]);

  const studentMap = useMemo(() => {
    const m = new Map<string, Student>();
    students.forEach((s) => m.set(s.id, s));
    return m;
  }, [students]);

  /* ---------------- shared filters ---------------- */
  const [batchFilter, setBatchFilter] = useState<string>("all");
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const matchesQuery = useCallback(
    (s: Student) =>
      !q ||
      s.name.toLowerCase().includes(q) ||
      (s.admission_no || "").toLowerCase().includes(q) ||
      (s.mobile || "").includes(q),
    [q]
  );
  const inBatchFilter = useCallback(
    (batchId?: string | null) => batchFilter === "all" || batchId === batchFilter,
    [batchFilter]
  );

  /* ---------------- students report ---------------- */
  const [studentStatus, setStudentStatus] = useState<"active" | "inactive" | "all">("active");

  const studentGroups = useMemo(() => {
    const filtered = scopedStudents.filter(
      (s) =>
        (studentStatus === "all" || s.active === (studentStatus === "active")) &&
        inBatchFilter(s.batch_id) &&
        matchesQuery(s)
    );
    const groups: Array<{ batch: Batch | null; rows: Student[] }> = visibleBatches
      .filter((b) => batchFilter === "all" || b.id === batchFilter)
      .map((b) => ({
        batch: b,
        rows: filtered
          .filter((s) => s.batch_id === b.id)
          .sort((a, b2) => a.name.localeCompare(b2.name)),
      }))
      .filter((g) => g.rows.length > 0);
    if (isManager && batchFilter === "all") {
      const noBatch = filtered.filter(
        (s) => !s.batch_id || !batchMap.has(s.batch_id)
      );
      if (noBatch.length > 0) groups.push({ batch: null, rows: noBatch });
    }
    return groups;
  }, [scopedStudents, studentStatus, inBatchFilter, matchesQuery, visibleBatches, batchFilter, isManager, batchMap]);

  const studentRowCount = studentGroups.reduce((n, g) => n + g.rows.length, 0);

  const exportStudentsCSV = () => {
    const rows = studentGroups.flatMap((g) =>
      g.rows.map((s, i) => ({
        batch: g.batch?.name || L("No batch", "बिना बैच"),
        sno: i + 1,
        admission_no: s.admission_no || "",
        name: s.name,
        class: s.class_name || "",
        parent_name: s.parent_name || s.father_name || "",
        mobile: s.mobile || s.father_mobile || "",
        admission_date: s.admission_date || "",
        status: s.active ? "Active" : "Inactive",
      }))
    );
    downloadFile(`report-students-${todayISO()}.csv`, toCSV(rows));
  };

  /* ---------------- fees report (manager only) ---------------- */
  const [feeMonth, setFeeMonth] = useState(monthISO(0));
  const [feeStatus, setFeeStatus] = useState<"all" | FeeStatus>("all");
  const [allFeePayments, setAllFeePayments] = useState<FeePayment[]>([]);
  const [gaps, setGaps] = useState<StudentGap[]>([]);
  const [batchChanges, setBatchChanges] = useState<StudentBatchChange[]>([]);
  const [libReport, setLibReport] = useState<{
    expected: number;
    collected: number;
    due: number;
  } | null>(null);
  const [feesLoading, setFeesLoading] = useState(false);
  const [feesError, setFeesError] = useState<string | null>(null);
  // Grand total collected (all time) — Admin only.
  const [grandCollected, setGrandCollected] = useState<number | null>(null);

  const loadFees = useCallback(async () => {
    if (!canFees && effectiveTab !== "reportcard") return;
    setFeesLoading(true);
    setFeesError(null);
    try {
      const [rows, gapRows, changeRows, memRes, libPayRes, libSetRes] =
        await Promise.all([
          fetchPaged<FeePayment>((from, to) =>
            sb
              .from("fees_payments")
              .select("*")
              .is("deleted_at", null)
              .order("month", { ascending: true })
              .range(from, to) as PromiseLike<{
              data: FeePayment[] | null;
              error: { message: string } | null;
            }>
          ),
          loadAllGaps(),
          loadAllBatchChanges(),
          sb
            .from("library_members")
            .select("id,student_id,start_date,fee_amount,active")
            .is("deleted_at", null)
            .limit(2000),
          sb
            .from("library_payments")
            .select("member_id,month,amount,kind")
            .is("deleted_at", null)
            .limit(10000),
          sb.from("library_settings").select("fee_amount").eq("id", 1).maybeSingle(),
        ]);
      setAllFeePayments(rows);
      setGaps(gapRows);
      setBatchChanges(changeRows);
      // Library: is mahine apेक्षित / sangrah / bakaya
      const libFee =
        !libSetRes.error && libSetRes.data?.fee_amount != null
          ? Number(libSetRes.data.fee_amount) || 500
          : 500;
      let expected = 0;
      let collected = 0;
      let due = 0;
      ((memRes.data as Array<{
        id: string;
        start_date?: string | null;
        fee_amount?: number | null;
        active: boolean;
      }>) || [])
        .filter((m) => m.active)
        .forEach((m) => {
          if (m.start_date && m.start_date.slice(0, 7) > feeMonth) return;
          const exp = Number(m.fee_amount ?? libFee);
          const paid = ((libPayRes.data as Array<{
            member_id: string;
            month: string;
            amount: number;
            kind?: string | null;
          }>) || [])
            .filter(
              (x) =>
                x.member_id === m.id &&
                (x.month || "").slice(0, 7) === feeMonth &&
                x.kind !== "fine"
            )
            .reduce((sum, x) => sum + Number(x.amount || 0), 0);
          expected += exp;
          collected += paid;
          due += Math.max(0, exp - paid);
        });
      setLibReport({ expected, collected, due });
    } catch (err) {
      setFeesError(err instanceof Error ? err.message : String(err));
    } finally {
      setFeesLoading(false);
    }
  }, [canFees, feeMonth, effectiveTab]);

  useEffect(() => {
    if (effectiveTab === "fees" || effectiveTab === "reportcard") loadFees();
  }, [effectiveTab, loadFees]);

  useEffect(() => {
    if (!isAdmin || effectiveTab !== "fees" || grandCollected !== null) return;
    let alive = true;
    (async () => {
      try {
        const rows = await fetchPaged<{ amount_paid: number }>((from, to) =>
          sb
            .from("fees_payments")
            .select("amount_paid")
            .is("deleted_at", null)
            .range(from, to) as PromiseLike<{
            data: Array<{ amount_paid: number }> | null;
            error: { message: string } | null;
          }>
        );
        if (alive)
          setGrandCollected(rows.reduce((s, r) => s + Number(r.amount_paid || 0), 0));
      } catch {
        if (alive) setGrandCollected(null);
      }
    })();
    return () => {
      alive = false;
    };
  }, [isAdmin, effectiveTab, grandCollected]);

  const feeOpts = useMemo(
    () => ({
      batches,
      gaps,
      batchChanges,
      systemStartMonth: allFeePayments.length
        ? allFeePayments
            .map((x) => (x.month || "").slice(0, 7))
            .filter(Boolean)
            .sort()[0]
        : null,
    }),
    [batches, gaps, batchChanges, allFeePayments]
  );

  // Ek विद्यार्थी ka mahine ka bakaya: is mahine ki fees + purana
  // bakaya (khata) + vilamb shulk − jama. Band विद्यार्थी bhi.
  const studentDue = useCallback(
    (st: Student, m: string) => {
      const fee = feeDueForMonth(st, m, feeOpts);
      const prev = previousBalanceLedger(st, m, allFeePayments, feeOpts).balance;
      const rows = allFeePayments.filter(
        (x) => x.student_id === st.id && (x.month || "").slice(0, 7) === m
      );
      const paid = rows.reduce((sum, x) => sum + Number(x.amount_paid || 0), 0);
      const recordedLate = Math.max(
        0,
        ...rows.map((x) => (x.late_fee_waived ? 0 : Number(x.late_fee || 0)))
      );
      const late =
        recordedLate > 0
          ? 0
          : lateFeeForDue({
              month: m,
              today: todayISO(),
              due: fee.due,
              previousBalance: prev,
              paid,
              admittedAfterSeventh: Boolean(
                st.admission_date &&
                  st.admission_date.slice(0, 7) === m &&
                  st.admission_date > `${m}-07`
              ),
            });
      const unknownDue =
        fee.unknownLeft && !fee.due && prev <= 0 && !paid ? fee.baseDue : 0;
      const expected = fee.due + unknownDue + Math.max(0, prev) + late;
      return {
        fee,
        prev,
        late,
        paid,
        expected,
        due: Math.max(0, expected - paid),
      };
    },
    [feeOpts, allFeePayments]
  );

  const feeRows = useMemo(() => {
    return students
      .map((st) => {
        const d = studentDue(st, feeMonth);
        const b = d.fee.batchId ? batchMap.get(d.fee.batchId) : undefined;
        const status: FeeStatus =
          d.due <= 0 ? "paid" : d.paid > 0 ? "partial" : "unpaid";
        return {
          student: st,
          batch: b,
          expected: d.expected,
          paid: d.paid,
          due: d.due,
          status,
          present: d.fee.present || d.prev > 0 || d.fee.unknownLeft,
        };
      })
      .filter((r) => r.present && (r.expected > 0 || r.paid > 0))
      .sort(
        (a, b) =>
          (a.batch?.name || "").localeCompare(b.batch?.name || "") ||
          a.student.name.localeCompare(b.student.name)
      );
  }, [students, feeMonth, batchMap, studentDue]);

  const feeBatchSummary = useMemo(() => {
    const map = new Map<
      string,
      {
        batch: Batch | null;
        count: number;
        activeCount: number;
        inactiveCount: number;
        expected: number;
        collected: number;
        due: number;
      }
    >();
    feeRows.forEach((r) => {
      const key = r.batch?.id || "__none";
      const row =
        map.get(key) ||
        {
          batch: r.batch || null,
          count: 0,
          activeCount: 0,
          inactiveCount: 0,
          expected: 0,
          collected: 0,
          due: 0,
        };
      row.count += 1;
      if (r.student.active) row.activeCount += 1;
      else row.inactiveCount += 1;
      row.expected += r.expected;
      row.collected += r.paid;
      row.due += r.due;
      map.set(key, row);
    });
    return Array.from(map.values()).sort((a, b) =>
      (a.batch?.name || "").localeCompare(b.batch?.name || "")
    );
  }, [feeRows]);

  const feeTotals = useMemo(
    () => ({
      count: feeRows.length,
      activeCount: feeRows.filter((r) => r.student.active).length,
      inactiveCount: feeRows.filter((r) => !r.student.active).length,
      dueActiveCount: feeRows.filter((r) => r.due > 0 && r.student.active).length,
      dueInactiveCount: feeRows.filter((r) => r.due > 0 && !r.student.active).length,
      expected: feeRows.reduce((s, r) => s + r.expected, 0),
      collected: feeRows.reduce((s, r) => s + r.paid, 0),
      due: feeRows.reduce((s, r) => s + r.due, 0),
    }),
    [feeRows]
  );

  const feeStudentRows = useMemo(
    () =>
      feeRows.filter(
        (r) =>
          inBatchFilter(r.student.batch_id) &&
          (feeStatus === "all" || r.status === feeStatus) &&
          matchesQuery(r.student)
      ),
    [feeRows, inBatchFilter, feeStatus, matchesQuery]
  );

  const exportFeesCSV = () => {
    const summary = feeBatchSummary.map((r) => ({
      section: "batch_summary",
      batch: r.batch?.name || L("No batch", "बिना बैच"),
      students: r.count,
      expected: r.expected,
      collected: isAdmin ? r.collected : "",
      due: r.due,
      collection_percent:
        isAdmin && r.expected > 0 ? ((r.collected / r.expected) * 100).toFixed(1) : "",
      name: "",
      admission_no: "",
      status: "",
    }));
    const detail = feeStudentRows.map((r) => ({
      section: "student",
      batch: r.batch?.name || L("No batch", "बिना बैच"),
      students: "",
      expected: r.expected,
      collected: isAdmin ? r.paid : "",
      due: r.due,
      collection_percent: "",
      name: r.student.name,
      admission_no: r.student.admission_no || "",
      status: r.status,
    }));
    // Grand-total row only for Admin (total collection is Admin-only).
    const totalRow = isAdmin
      ? [
          {
            section: "total",
            batch: L("All batches", "सभी बैच"),
            students: feeTotals.count,
            expected: feeTotals.expected,
            collected: feeTotals.collected,
            due: feeTotals.due,
            collection_percent:
              feeTotals.expected > 0
                ? ((feeTotals.collected / feeTotals.expected) * 100).toFixed(1)
                : "",
            name: "",
            admission_no: "",
            status: "",
          },
        ]
      : [];
    downloadFile(
      `report-fees-${feeMonth}.csv`,
      toCSV([...summary, ...totalRow, ...detail])
    );
  };

  /* ---------------- attendance report ---------------- */
  const [attMonth, setAttMonth] = useState(monthISO(0));
  const [attFrom, setAttFrom] = useState(`${monthISO(0)}-01`);
  const [attTo, setAttTo] = useState(todayISO());
  const [attRows, setAttRows] = useState<AttendanceRow[]>([]);
  const [attLoading, setAttLoading] = useState(false);
  const [attError, setAttError] = useState<string | null>(null);

  const rangeFrom = attFrom <= attTo ? attFrom : attTo;
  const rangeTo = attFrom <= attTo ? attTo : attFrom;

  const onAttMonthChange = (ym: string) => {
    setAttMonth(ym);
    if (!ym) return;
    const [y, m] = ym.split("-").map(Number);
    const lastDay = new Date(y, m, 0).getDate();
    setAttFrom(`${ym}-01`);
    const end = `${ym}-${String(lastDay).padStart(2, "0")}`;
    setAttTo(end > todayISO() ? todayISO() : end);
  };

  const loadAttendance = useCallback(async () => {
    setAttLoading(true);
    setAttError(null);
    try {
      const rows = await fetchPaged<AttendanceRow>((from, to) =>
        sb
          .from("attendance")
          .select("student_id,batch_id,date,status")
          .gte("date", rangeFrom)
          .lte("date", rangeTo)
          .is("deleted_at", null)
          .order("date", { ascending: true })
          .range(from, to) as PromiseLike<{
          data: AttendanceRow[] | null;
          error: { message: string } | null;
        }>
      );
      setAttRows(rows);
    } catch (err) {
      setAttError(err instanceof Error ? err.message : String(err));
    } finally {
      setAttLoading(false);
    }
  }, [rangeFrom, rangeTo]);

  useEffect(() => {
    if (effectiveTab === "attendance" && canView) loadAttendance();
  }, [effectiveTab, canView, loadAttendance]);

  const scopedAttRows = useMemo(() => {
    const allowedStudents = new Set(scopedStudents.map((s) => s.id));
    return attRows.filter(
      (r) => allowedStudents.has(r.student_id) && inBatchFilter(r.batch_id)
    );
  }, [attRows, scopedStudents, inBatchFilter]);

  const attBatchSummary = useMemo(() => {
    const map = new Map<
      string,
      { batch: Batch | null; present: number; absent: number; leave: number; days: Set<string> }
    >();
    scopedAttRows.forEach((r) => {
      const key = r.batch_id || "__none";
      const row =
        map.get(key) ||
        {
          batch: batchMap.get(r.batch_id) || null,
          present: 0,
          absent: 0,
          leave: 0,
          days: new Set<string>(),
        };
      if (r.status === "present") row.present += 1;
      else if (r.status === "absent") row.absent += 1;
      else if (r.status === "leave") row.leave += 1;
      row.days.add(r.date);
      map.set(key, row);
    });
    return Array.from(map.values())
      .map((r) => ({ ...r, total: r.present + r.absent + r.leave, dayCount: r.days.size }))
      .sort((a, b) => (a.batch?.name || "").localeCompare(b.batch?.name || ""));
  }, [scopedAttRows, batchMap]);

  const attStudentRows = useMemo(() => {
    const map = new Map<
      string,
      { student: Student; present: number; absent: number; leave: number }
    >();
    scopedAttRows.forEach((r) => {
      const student = studentMap.get(r.student_id);
      if (!student || !matchesQuery(student)) return;
      const row = map.get(r.student_id) || { student, present: 0, absent: 0, leave: 0 };
      if (r.status === "present") row.present += 1;
      else if (r.status === "absent") row.absent += 1;
      else if (r.status === "leave") row.leave += 1;
      map.set(r.student_id, row);
    });
    return Array.from(map.values())
      .map((r) => ({ ...r, total: r.present + r.absent + r.leave }))
      .sort(
        (a, b) =>
          (batchMap.get(a.student.batch_id || "")?.name || "").localeCompare(
            batchMap.get(b.student.batch_id || "")?.name || ""
          ) || a.student.name.localeCompare(b.student.name)
      );
  }, [scopedAttRows, studentMap, matchesQuery, batchMap]);

  const exportAttendanceCSV = () => {
    const summary = attBatchSummary.map((r) => ({
      section: "batch_summary",
      batch: r.batch?.name || L("No batch", "बिना बैच"),
      name: "",
      admission_no: "",
      days_marked: r.dayCount,
      present: r.present,
      absent: r.absent,
      leave: r.leave,
      total: r.total,
      present_percent: r.total ? ((r.present / r.total) * 100).toFixed(1) : "",
      absent_percent: r.total ? ((r.absent / r.total) * 100).toFixed(1) : "",
      leave_percent: r.total ? ((r.leave / r.total) * 100).toFixed(1) : "",
    }));
    const detail = attStudentRows.map((r) => ({
      section: "student",
      batch: batchMap.get(r.student.batch_id || "")?.name || "",
      name: r.student.name,
      admission_no: r.student.admission_no || "",
      days_marked: r.total,
      present: r.present,
      absent: r.absent,
      leave: r.leave,
      total: r.total,
      present_percent: r.total ? ((r.present / r.total) * 100).toFixed(1) : "",
      absent_percent: r.total ? ((r.absent / r.total) * 100).toFixed(1) : "",
      leave_percent: r.total ? ((r.leave / r.total) * 100).toFixed(1) : "",
    }));
    downloadFile(
      `report-attendance-${rangeFrom}-to-${rangeTo}.csv`,
      toCSV([...summary, ...detail])
    );
  };

  /* ---------------- report card / parents / day grids ---------------- */
  const [repTests, setRepTests] = useState<
    Array<{ id: string; batch_id: string; title: string; test_date: string }>
  >([]);
  const [repMarks, setRepMarks] = useState<
    Array<{
      test_id: string;
      student_id: string;
      total: number;
      percentage: number;
      absent: boolean;
    }>
  >([]);
  const [repAtt, setRepAtt] = useState<AttendanceRow[]>([]);
  const [staffAtt, setStaffAtt] = useState<
    Array<{ person_id: string; kind: "teacher" | "staff"; date: string; status: string }>
  >([]);
  const [repLoading, setRepLoading] = useState(false);
  const [repError, setRepError] = useState<string | null>(null);

  const repMonthRange = useMemo(() => {
    const [y, m] = repMonth.split("-").map(Number);
    const last = new Date(y, m, 0).getDate();
    return {
      from: `${repMonth}-01`,
      to: `${repMonth}-${String(last).padStart(2, "0")}`,
      days: last,
    };
  }, [repMonth]);

  useEffect(() => {
    if (!["reportcard", "stuatt", "staffatt"].includes(effectiveTab)) return;
    let alive = true;
    setRepLoading(true);
    setRepError(null);
    void (async () => {
      try {
        if (effectiveTab === "staffatt") {
          const [tRes, sRes] = await Promise.all([
            sb
              .from("teacher_attendance")
              .select("teacher_id,date,status")
              .gte("date", repMonthRange.from)
              .lte("date", repMonthRange.to)
              .is("deleted_at", null)
              .limit(10000),
            sb
              .from("staff_attendance")
              .select("staff_id,date,status")
              .gte("date", repMonthRange.from)
              .lte("date", repMonthRange.to)
              .is("deleted_at", null)
              .limit(10000),
          ]);
          if (!alive) return;
          if (tRes.error) throw new Error(tRes.error.message);
          if (sRes.error) throw new Error(sRes.error.message);
          setStaffAtt([
            ...((tRes.data as Array<{ teacher_id: string; date: string; status: string }>) || []).map(
              (r) => ({ person_id: r.teacher_id, kind: "teacher" as const, date: r.date, status: r.status })
            ),
            ...((sRes.data as Array<{ staff_id: string; date: string; status: string }>) || []).map(
              (r) => ({ person_id: r.staff_id, kind: "staff" as const, date: r.date, status: r.status })
            ),
          ]);
        } else {
          const att = await fetchPaged<AttendanceRow>((from, to) =>
            sb
              .from("attendance")
              .select("student_id,batch_id,date,status")
              .gte("date", repMonthRange.from)
              .lte("date", repMonthRange.to)
              .is("deleted_at", null)
              .order("date", { ascending: true })
              .range(from, to) as PromiseLike<{
              data: AttendanceRow[] | null;
              error: { message: string } | null;
            }>
          );
          if (!alive) return;
          setRepAtt(att);
          if (effectiveTab === "reportcard") {
            const tests = await fetchPaged<{
              id: string;
              batch_id: string;
              title: string;
              test_date: string;
            }>((from, to) =>
              sb
                .from("tests")
                .select("id,batch_id,title,test_date")
                .gte("test_date", repMonthRange.from)
                .lte("test_date", repMonthRange.to)
                .is("deleted_at", null)
                .order("test_date", { ascending: true })
                .range(from, to) as PromiseLike<{
                data: Array<{
                  id: string;
                  batch_id: string;
                  title: string;
                  test_date: string;
                }> | null;
                error: { message: string } | null;
              }>
            );
            if (!alive) return;
            setRepTests(tests);
            if (tests.length > 0) {
              const marks = await fetchPaged<{
                test_id: string;
                student_id: string;
                total: number;
                percentage: number;
                absent: boolean;
              }>((from, to) =>
                sb
                  .from("test_marks")
                  .select("test_id,student_id,total,percentage,absent")
                  .in(
                    "test_id",
                    tests.map((t) => t.id)
                  )
                  .is("deleted_at", null)
                  .range(from, to) as PromiseLike<{
                  data: Array<{
                    test_id: string;
                    student_id: string;
                    total: number;
                    percentage: number;
                    absent: boolean;
                  }> | null;
                  error: { message: string } | null;
                }>
              );
              if (!alive) return;
              setRepMarks(marks);
            } else {
              setRepMarks([]);
            }
          }
        }
      } catch (err) {
        if (alive) setRepError(err instanceof Error ? err.message : String(err));
      } finally {
        if (alive) setRepLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [effectiveTab, repMonthRange]);

  const reportCardRows = useMemo(() => {
    const testById = new Map(repTests.map((t) => [t.id, t]));
    return scopedStudents
      .filter((st) => inBatchFilter(st.batch_id) && matchesQuery(st))
      .map((st) => {
        const marks = repMarks.filter(
          (mk) =>
            mk.student_id === st.id &&
            testById.has(mk.test_id) &&
            (batchFilter === "all" ||
              testById.get(mk.test_id)?.batch_id === batchFilter)
        );
        const appeared = marks.filter((mk) => !mk.absent);
        const avgPct = appeared.length
          ? appeared.reduce((sum, mk) => sum + Number(mk.percentage || 0), 0) /
            appeared.length
          : null;
        const att = repAtt.filter((r) => r.student_id === st.id);
        const present = att.filter((r) => r.status === "present").length;
        const absent = att.filter((r) => r.status === "absent").length;
        const leave = att.filter((r) => r.status === "leave").length;
        const fees = canFees ? studentDue(st, repMonth) : null;
        return {
          student: st,
          batchName: batchMap.get(st.batch_id || "")?.name || "—",
          tests: marks.length,
          avgPct,
          totalMarks: appeared.reduce((sum, mk) => sum + Number(mk.total || 0), 0),
          present,
          absent,
          leave,
          attPct: att.length ? (present / att.length) * 100 : null,
          fees,
        };
      })
      .filter((r) => r.student.active || r.tests > 0 || (r.fees?.due || 0) > 0)
      .sort(
        (a, b) =>
          a.batchName.localeCompare(b.batchName) ||
          a.student.name.localeCompare(b.student.name)
      );
  }, [
    scopedStudents,
    inBatchFilter,
    matchesQuery,
    repMarks,
    repTests,
    repAtt,
    batchMap,
    batchFilter,
    canFees,
    studentDue,
    repMonth,
  ]);

  const parentRows = useMemo(
    () =>
      scopedStudents
        .filter((st) => inBatchFilter(st.batch_id) && matchesQuery(st))
        .sort(
          (a, b) =>
            (batchMap.get(a.batch_id || "")?.name || "").localeCompare(
              batchMap.get(b.batch_id || "")?.name || ""
            ) || a.name.localeCompare(b.name)
        ),
    [scopedStudents, inBatchFilter, matchesQuery, batchMap]
  );

  const dayLetter = (status?: string): string =>
    status === "present" ? "P" : status === "absent" ? "A" : status === "leave" ? "L" : "·";

  const stuGridRows = useMemo(() => {
    const byStudent = new Map<string, Map<number, string>>();
    repAtt.forEach((r) => {
      const day = Number(r.date.slice(8, 10));
      const m = byStudent.get(r.student_id) || new Map<number, string>();
      m.set(day, r.status);
      byStudent.set(r.student_id, m);
    });
    return scopedStudents
      .filter((st) => inBatchFilter(st.batch_id) && matchesQuery(st))
      .filter((st) => st.active || byStudent.has(st.id))
      .map((st) => {
        const days = byStudent.get(st.id) || new Map<number, string>();
        const vals = Array.from(days.values());
        return {
          student: st,
          batchName: batchMap.get(st.batch_id || "")?.name || "—",
          days,
          present: vals.filter((v) => v === "present").length,
          absent: vals.filter((v) => v === "absent").length,
          leave: vals.filter((v) => v === "leave").length,
        };
      })
      .sort(
        (a, b) =>
          a.batchName.localeCompare(b.batchName) ||
          a.student.name.localeCompare(b.student.name)
      );
  }, [repAtt, scopedStudents, inBatchFilter, matchesQuery, batchMap]);

  const staffGridRows = useMemo(() => {
    const people = [
      ...teachers
        .filter((t) => t.active)
        .map((t) => ({ id: t.id, name: t.name, kind: "teacher" as const })),
      ...staff
        .filter((t) => t.active)
        .map((t) => ({ id: t.id, name: t.name, kind: "staff" as const })),
    ];
    return people
      .filter((person) => !q || person.name.toLowerCase().includes(q))
      .map((person) => {
        const days = new Map<number, string>();
        staffAtt
          .filter((r) => r.person_id === person.id && r.kind === person.kind)
          .forEach((r) => days.set(Number(r.date.slice(8, 10)), r.status));
        const vals = Array.from(days.values());
        return {
          ...person,
          days,
          present: vals.filter((v) => v === "present").length,
          absent: vals.filter((v) => v === "absent").length,
          leave: vals.filter((v) => v === "leave").length,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [teachers, staff, staffAtt, q]);

  const reportTitle =
    effectiveTab === "fees"
      ? `${L("Fees Report", "फीस रिपोर्ट")} — ${formatMonthLabel(feeMonth, lang)}`
      : effectiveTab === "attendance"
        ? `${L("Attendance Report", "उपस्थिति रिपोर्ट")} — ${formatDate(rangeFrom, lang)} ${L("to", "से")} ${formatDate(rangeTo, lang)}`
        : effectiveTab === "reportcard"
          ? `${L("Student Report Card", "विद्यार्थी रिपोर्ट कार्ड")} — ${formatMonthLabel(repMonth, lang)}`
          : effectiveTab === "parents"
            ? L("Parents Information Report", "अभिभावक जानकारी रिपोर्ट")
            : effectiveTab === "stuatt"
              ? `${L("Student Monthly Attendance", "विद्यार्थी मासिक उपस्थिति")} — ${formatMonthLabel(repMonth, lang)}`
              : effectiveTab === "staffatt"
                ? `${L("Staff Monthly Attendance", "कर्मचारी मासिक उपस्थिति")} — ${formatMonthLabel(repMonth, lang)}`
                : L("Student Report (Batch-wise)", "विद्यार्थी रिपोर्ट (बैच-वार)");

  const exportReportCardCSV = () =>
    downloadFile(
      `report-card-${repMonth}.csv`,
      toCSV(
        reportCardRows.map((r) => ({
          batch: r.batchName,
          name: r.student.name,
          admission_no: r.student.admission_no || "",
          tests: r.tests,
          total_marks: r.totalMarks,
          average_percent: r.avgPct === null ? "" : r.avgPct.toFixed(1),
          present: r.present,
          absent: r.absent,
          leave: r.leave,
          attendance_percent: r.attPct === null ? "" : r.attPct.toFixed(1),
          fees_expected: r.fees?.expected ?? "",
          fees_paid: isAdmin ? (r.fees?.paid ?? "") : "",
          fees_due: r.fees?.due ?? "",
        }))
      )
    );

  const exportParentsCSV = () =>
    downloadFile(
      `report-parents-${todayISO()}.csv`,
      toCSV(
        parentRows.map((st) => ({
          batch: batchMap.get(st.batch_id || "")?.name || "",
          name: st.name,
          admission_no: st.admission_no || "",
          father: st.father_name || st.parent_name || "",
          father_mobile: st.father_mobile || "",
          mother: st.mother_name || "",
          mother_mobile: st.mother_mobile || "",
          mobile: st.mobile || "",
          address: st.address || "",
          status: st.active ? "Active" : "Inactive",
        }))
      )
    );

  const exportGridCSV = (kind: "student" | "staff") => {
    const dayCols = Array.from({ length: repMonthRange.days }, (_, i) => i + 1);
    const rows =
      kind === "student"
        ? stuGridRows.map((r) => ({
            batch: r.batchName,
            name: r.student.name,
            ...Object.fromEntries(
              dayCols.map((d) => [`day_${d}`, dayLetter(r.days.get(d))])
            ),
            present: r.present,
            absent: r.absent,
            leave: r.leave,
          }))
        : staffGridRows.map((r) => ({
            batch: r.kind,
            name: r.name,
            ...Object.fromEntries(
              dayCols.map((d) => [`day_${d}`, dayLetter(r.days.get(d))])
            ),
            present: r.present,
            absent: r.absent,
            leave: r.leave,
          }));
    downloadFile(`report-${kind}-attendance-${repMonth}.csv`, toCSV(rows));
  };

  const shareReportImage = async (downloadOnly = false) => {
    const el = reportRef.current;
    if (!el) return;
    const filename = `report-${effectiveTab}-${repMonth}.jpg`;
    try {
      if (downloadOnly) {
        await downloadElementImage(el, filename);
      } else {
        const ok = await shareElementImage(el, filename, reportTitle);
        if (!ok) await downloadElementImage(el, filename);
      }
    } catch {
      // Chhavi na bane to print/CSV ka rasta khula hai
    }
  };

  /* ---------------- render ---------------- */
  if (!canView) {
    return (
      <Card>
        <EmptyState
          icon={<ShieldAlert size={20} />}
          title={L("Reports are not available for your role", "आपकी भूमिका के लिए रिपोर्ट उपलब्ध नहीं है")}
          description={L(
            "Please contact the academy office if you need a report.",
            "रिपोर्ट चाहिए तो कृपया अकादमी कार्यालय से संपर्क कीजिए।"
          )}
        />
      </Card>
    );
  }

  const feeStatusLabel = (s: FeeStatus) =>
    s === "paid" ? t("paid") : s === "partial" ? t("partial") : L("Unpaid", "अदत्त");

  return (
    <div className="space-y-4">
      {/* Print-only header */}
      <div className="print-only hidden text-center pb-3 border-b border-slate-300">
        <div className="text-lg font-bold">
          {hi ? ACADEMY_INFO.nameHi : ACADEMY_INFO.nameEn}
        </div>
        <div className="text-sm">{hi ? ACADEMY_INFO.addressHi : ACADEMY_INFO.addressEn}</div>
        <div className="text-base font-semibold mt-2">{reportTitle}</div>
        <div className="text-xs text-slate-600">
          {L("Printed on", "प्रिंट तिथि")}: {formatDate(todayISO(), lang)}
        </div>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 no-print">
        <SegmentedTabs
          active={effectiveTab}
          onChange={(id) => setTab(id as ReportTab)}
          tabs={[
            { id: "students", label: L("Students", "विद्यार्थी") },
            ...(canFees ? [{ id: "fees", label: L("Fees", "फीस") }] : []),
            { id: "attendance", label: L("Attendance", "उपस्थिति") },
            { id: "reportcard", label: L("Report Card", "रिपोर्ट कार्ड") },
            { id: "parents", label: L("Parents", "अभिभावक") },
            { id: "stuatt", label: L("Student Attendance Grid", "विद्यार्थी उपस्थिति तालिका") },
            ...(isManager
              ? [{ id: "staffatt", label: L("Staff Attendance Grid", "कर्मचारी उपस्थिति तालिका") }]
              : []),
          ]}
        />
        <ActionRow>
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              effectiveTab === "fees"
                ? exportFeesCSV()
                : effectiveTab === "attendance"
                  ? exportAttendanceCSV()
                  : effectiveTab === "reportcard"
                    ? exportReportCardCSV()
                    : effectiveTab === "parents"
                      ? exportParentsCSV()
                      : effectiveTab === "stuatt"
                        ? exportGridCSV("student")
                        : effectiveTab === "staffatt"
                          ? exportGridCSV("staff")
                          : exportStudentsCSV()
            }
          >
            <Download size={14} /> {t("downloadCsv")}
          </Button>
          <Button variant="secondary" size="sm" onClick={() => shareReportImage(false)}>
            <Share2 size={14} /> {L("Share image", "छवि साझा कीजिए")}
          </Button>
          <Button variant="secondary" size="sm" onClick={() => shareReportImage(true)}>
            <Download size={14} /> {L("Image", "छवि")}
          </Button>
          <Button variant="secondary" size="sm" onClick={() => window.print()}>
            <Printer size={14} /> {t("print")}
          </Button>
        </ActionRow>
      </div>

      {/* Filters */}
      <Card className="no-print">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <span className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
              {L("Batch", "बैच")}
            </span>
            <Select value={batchFilter} onChange={(e) => setBatchFilter(e.target.value)}>
              <option value="all">{t("all")}</option>
              {visibleBatches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          </div>

          {effectiveTab === "students" && (
            <div>
              <span className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                {t("status")}
              </span>
              <Select
                value={studentStatus}
                onChange={(e) =>
                  setStudentStatus(e.target.value as "active" | "inactive" | "all")
                }
              >
                <option value="active">{t("active")}</option>
                <option value="inactive">{t("inactive")}</option>
                <option value="all">{t("all")}</option>
              </Select>
            </div>
          )}

          {effectiveTab === "fees" && (
            <>
              <div>
                <span className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                  {t("month")}
                </span>
                <Input
                  type="month"
                  value={feeMonth}
                  onChange={(e) => e.target.value && setFeeMonth(e.target.value)}
                  className="tabular-nums"
                />
              </div>
              <div>
                <span className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                  {t("status")}
                </span>
                <Select
                  value={feeStatus}
                  onChange={(e) => setFeeStatus(e.target.value as "all" | FeeStatus)}
                >
                  <option value="all">{t("all")}</option>
                  <option value="paid">{t("paid")}</option>
                  <option value="partial">{t("partial")}</option>
                  <option value="unpaid">{L("Unpaid", "अदत्त")}</option>
                </Select>
              </div>
            </>
          )}

          {effectiveTab === "attendance" && (
            <>
              <div>
                <span className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                  {t("month")}
                </span>
                <Input
                  type="month"
                  value={attMonth}
                  onChange={(e) => onAttMonthChange(e.target.value)}
                  className="tabular-nums"
                />
              </div>
              <div>
                <span className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                  {L("From date", "प्रारंभ तिथि")}
                </span>
                <Input
                  type="date"
                  value={attFrom}
                  max={todayISO()}
                  onChange={(e) => e.target.value && setAttFrom(e.target.value)}
                  className="tabular-nums"
                />
              </div>
              <div>
                <span className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                  {L("To date", "अंतिम तिथि")}
                </span>
                <Input
                  type="date"
                  value={attTo}
                  max={todayISO()}
                  onChange={(e) => e.target.value && setAttTo(e.target.value)}
                  className="tabular-nums"
                />
              </div>
            </>
          )}

          {["reportcard", "stuatt", "staffatt"].includes(effectiveTab) && (
            <div>
              <span className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                {t("month")}
              </span>
              <Input
                type="month"
                value={repMonth}
                onChange={(e) => e.target.value && setRepMonth(e.target.value)}
                className="tabular-nums"
              />
            </div>
          )}

          <div>
            <span className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
              {effectiveTab === "staffatt"
                ? L("Search staff", "कर्मचारी खोजें")
                : L("Search student", "विद्यार्थी खोजें")}
            </span>
            <div className="relative">
              <Search
                size={15}
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={L("Name, admission no. or mobile", "नाम, प्रवेश संख्या या मोबाइल")}
                className="pl-8"
              />
            </div>
          </div>
        </div>
        {isTeacher && (
          <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
            {L(
              "Showing only your assigned batches.",
              "केवल आपके निर्धारित बैच दिखाए जा रहे हैं।"
            )}
          </p>
        )}
      </Card>

      <div ref={reportRef} className="bg-white dark:bg-transparent">
      {isTeacher && visibleBatches.length === 0 ? (
        <Card>
          <EmptyState
            icon={<BarChart3 size={20} />}
            title={L("No batch assigned yet", "अभी कोई बैच निर्धारित नहीं है")}
            description={L(
              "Please ask the Admin to assign your batches, then your student and attendance reports will appear here.",
              "कृपया एडमिन से अपने बैच निर्धारित करवाइए, फिर आपकी विद्यार्थी और उपस्थिति रिपोर्ट यहाँ दिखेगी।"
            )}
          />
        </Card>
      ) : effectiveTab === "students" ? (
        <Card className="print-card">
          <SectionHeader
            title={reportTitle}
            subtitle={`${studentRowCount} ${L("students", "विद्यार्थी")}`}
          />
          {loadingCore ? (
            <TableSkeleton rows={6} />
          ) : studentGroups.length === 0 ? (
            <EmptyState
              icon={<GraduationCap size={20} />}
              title={t("noData")}
              description={L(
                "No students match the selected filters.",
                "चुने गए फ़िल्टर से कोई विद्यार्थी नहीं मिला।"
              )}
            />
          ) : (
            <div className="space-y-6">
              {studentGroups.map((g) => (
                <div key={g.batch?.id || "__none"}>
                  <div className="flex items-baseline justify-between gap-2 mb-1.5">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      {g.batch?.name || L("No batch", "बिना बैच")}
                      {g.batch?.timing ? (
                        <span className="ml-2 text-xs font-normal text-slate-500">
                          {g.batch.timing}
                        </span>
                      ) : null}
                    </h3>
                    <span className="text-xs text-slate-500 tabular-nums">
                      {g.rows.length} {L("students", "विद्यार्थी")}
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-[#1F2F47]">
                          <th className={thCls}>#</th>
                          <th className={thCls}>{L("Name", "नाम")}</th>
                          <th className={thCls}>{L("Admission No.", "प्रवेश संख्या")}</th>
                          <th className={thCls}>{L("Class", "कक्षा")}</th>
                          <th className={thCls}>{L("Parent", "अभिभावक")}</th>
                          <th className={thCls}>{L("Mobile", "मोबाइल")}</th>
                          <th className={thCls}>{L("Admission Date", "प्रवेश तिथि")}</th>
                          <th className={thCls}>{t("status")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {g.rows.map((s, i) => (
                          <tr
                            key={s.id}
                            className="border-b border-slate-100 dark:border-[#1A2940]"
                          >
                            <td className={cn(tdCls, "tabular-nums text-slate-500")}>{i + 1}</td>
                            <td className={cn(tdCls, "font-medium")}>{s.name}</td>
                            <td className={cn(tdCls, "tabular-nums")}>{s.admission_no || "—"}</td>
                            <td className={tdCls}>{s.class_name || "—"}</td>
                            <td className={tdCls}>{s.parent_name || s.father_name || "—"}</td>
                            <td className={cn(tdCls, "tabular-nums")}>
                              {s.mobile || s.father_mobile || "—"}
                            </td>
                            <td className={tdCls}>{formatDate(s.admission_date, lang)}</td>
                            <td className={tdCls}>
                              <StatusText tone={s.active ? "success" : "neutral"}>
                                {s.active ? t("active") : t("inactive")}
                              </StatusText>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      ) : effectiveTab === "fees" ? (
        <div className="space-y-4">
          {feesError && <ErrorBanner message={feesError} onRetry={loadFees} />}

          {/* Month totals — grand collected total is Admin-only */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Card>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {L(
                  "Expected (incl. old balance)",
                  "अपेक्षित फीस (पुराना बकाया सहित)"
                )}
              </div>
              <div className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-white">
                {formatINR(feeTotals.expected)}
              </div>
              <div className="text-xs text-slate-500 tabular-nums">
                {feeTotals.inactiveCount > 0
                  ? L(
                      `${feeTotals.activeCount} active + ${feeTotals.inactiveCount} inactive with old balance`,
                      `${feeTotals.activeCount} सक्रिय + ${feeTotals.inactiveCount} निष्क्रिय (पुराना बकाया)`
                    )
                  : `${feeTotals.activeCount} ${L("active students", "सक्रिय विद्यार्थी")}`}
              </div>
            </Card>
            {isAdmin && (
              <Card>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {L("Collected this month (total)", "इस माह कुल संग्रह")}
                </div>
                <div className="mt-1 font-mono text-lg font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                  {formatINR(feeTotals.collected)}
                </div>
                <div className="text-xs text-slate-500 tabular-nums">
                  {pct(feeTotals.collected, feeTotals.expected)}{" "}
                  {L("of expected", "अपेक्षित का")}
                </div>
              </Card>
            )}
            <Card>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {L("Total due (incl. old balance)", "कुल बकाया (पुराना बकाया सहित)")}
              </div>
              <div className="mt-1 font-mono text-lg font-bold tabular-nums text-rose-700 dark:text-rose-400">
                {formatINR(feeTotals.due)}
              </div>
              <div className="text-xs text-slate-500 tabular-nums">
                {feeTotals.dueInactiveCount > 0
                  ? L(
                      `${feeTotals.dueActiveCount} active + ${feeTotals.dueInactiveCount} inactive students with balance`,
                      `${feeTotals.dueActiveCount} सक्रिय + ${feeTotals.dueInactiveCount} निष्क्रिय विद्यार्थियों का बकाया है`
                    )
                  : `${feeTotals.dueActiveCount} ${L(
                      "students with balance",
                      "विद्यार्थियों का बकाया है"
                    )}`}
              </div>
            </Card>
            {isAdmin && (
              <Card>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {L("Total collection (all time)", "कुल संग्रह (अब तक)")}
                </div>
                <div className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-white">
                  {grandCollected === null ? "…" : formatINR(grandCollected)}
                </div>
                <div className="text-xs text-slate-500">
                  {L("Visible to Admin only", "केवल एडमिन को दिखता है")}
                </div>
              </Card>
            )}
          </div>

          <Card className="print-card">
            <SectionHeader
              title={`${L("Batch-wise Summary", "बैच-वार सारांश")} — ${formatMonthLabel(feeMonth, lang)}`}
            />
            {feesLoading ? (
              <TableSkeleton rows={5} />
            ) : feeBatchSummary.length === 0 ? (
              <EmptyState icon={<Wallet size={20} />} title={t("noData")} />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-[#1F2F47]">
                      <th className={thCls}>{L("Batch", "बैच")}</th>
                      <th className={thNum}>{L("Students", "विद्यार्थी")}</th>
                      <th className={thNum}>{L("Expected", "अपेक्षित")}</th>
                      {isAdmin && <th className={thNum}>{L("Collected", "प्राप्त")}</th>}
                      <th className={thNum}>{L("Due", "बकाया")}</th>
                      {isAdmin && <th className={thNum}>{L("Collection %", "संग्रह %")}</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {feeBatchSummary.map((r) => (
                      <tr
                        key={r.batch?.id || "__none"}
                        className="border-b border-slate-100 dark:border-[#1A2940]"
                      >
                        <td className={cn(tdCls, "font-medium")}>
                          {r.batch?.name || L("No batch", "बिना बैच")}
                        </td>
                        <td className={tdNum}>
                          {r.count}
                          {r.inactiveCount > 0 && (
                            <span className="block text-[11px] font-normal text-slate-500 dark:text-slate-400">
                              {L(
                                `${r.activeCount} active + ${r.inactiveCount} inactive`,
                                `${r.activeCount} सक्रिय + ${r.inactiveCount} निष्क्रिय`
                              )}
                            </span>
                          )}
                        </td>
                        <td className={tdNum}>{formatINR(r.expected)}</td>
                        {isAdmin && (
                          <td className={cn(tdNum, "text-emerald-700 dark:text-emerald-400")}>
                            {formatINR(r.collected)}
                          </td>
                        )}
                        <td className={cn(tdNum, r.due > 0 && "text-rose-700 dark:text-rose-400")}>
                          {formatINR(r.due)}
                        </td>
                        {isAdmin && <td className={tdNum}>{pct(r.collected, r.expected)}</td>}
                      </tr>
                    ))}
                    {isAdmin && (
                      <tr className="border-t-2 border-slate-300 dark:border-[#243651] font-semibold">
                        <td className={tdCls}>{t("total")}</td>
                        <td className={tdNum}>
                          {feeTotals.count}
                          {feeTotals.inactiveCount > 0 && (
                            <span className="block text-[11px] font-normal text-slate-500 dark:text-slate-400">
                              {L(
                                `${feeTotals.activeCount} active + ${feeTotals.inactiveCount} inactive`,
                                `${feeTotals.activeCount} सक्रिय + ${feeTotals.inactiveCount} निष्क्रिय`
                              )}
                            </span>
                          )}
                        </td>
                        <td className={tdNum}>{formatINR(feeTotals.expected)}</td>
                        <td className={tdNum}>{formatINR(feeTotals.collected)}</td>
                        <td className={tdNum}>{formatINR(feeTotals.due)}</td>
                        <td className={tdNum}>{pct(feeTotals.collected, feeTotals.expected)}</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          {libReport && (
            <Card className="print-card">
              <SectionHeader
                title={`${L("Library", "लाइब्रेरी")} — ${formatMonthLabel(feeMonth, lang)}`}
              />
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
                <div>
                  <div className="text-xs text-slate-500">{L("Library expected", "लाइब्रेरी अपेक्षित")}</div>
                  <div className="font-mono text-lg font-bold tabular-nums">{formatINR(libReport.expected)}</div>
                </div>
                {isAdmin && (
                  <div>
                    <div className="text-xs text-slate-500">{L("Library collected", "लाइब्रेरी संग्रह")}</div>
                    <div className="font-mono text-lg font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                      {formatINR(libReport.collected)}
                    </div>
                  </div>
                )}
                <div>
                  <div className="text-xs text-slate-500">{L("Library due", "लाइब्रेरी बाकी")}</div>
                  <div className="font-mono text-lg font-bold tabular-nums text-rose-700 dark:text-rose-400">
                    {formatINR(libReport.due)}
                  </div>
                </div>
              </div>
            </Card>
          )}

          <Card className="print-card">
            <SectionHeader
              title={L("Student-wise Due / Paid", "विद्यार्थी-वार बकाया / जमा")}
              subtitle={`${feeStudentRows.length} ${L("students", "विद्यार्थी")} · ${formatMonthLabel(feeMonth, lang)}`}
            />
            {feesLoading ? (
              <TableSkeleton rows={6} />
            ) : feeStudentRows.length === 0 ? (
              <EmptyState
                icon={<Wallet size={20} />}
                title={t("noData")}
                description={L(
                  "No students match the selected filters.",
                  "चुने गए फ़िल्टर से कोई विद्यार्थी नहीं मिला।"
                )}
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-[#1F2F47]">
                      <th className={thCls}>#</th>
                      <th className={thCls}>{L("Name", "नाम")}</th>
                      <th className={thCls}>{L("Batch", "बैच")}</th>
                      <th className={thNum}>{L("Expected", "अपेक्षित")}</th>
                      {isAdmin && <th className={thNum}>{t("paid")}</th>}
                      <th className={thNum}>{L("Due", "बकाया")}</th>
                      <th className={thCls}>{t("status")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {feeStudentRows.map((r, i) => (
                      <tr
                        key={r.student.id}
                        className="border-b border-slate-100 dark:border-[#1A2940]"
                      >
                        <td className={cn(tdCls, "tabular-nums text-slate-500")}>{i + 1}</td>
                        <td className={cn(tdCls, "font-medium")}>
                          {r.student.name}
                          {r.student.admission_no ? (
                            <span className="ml-2 text-xs font-normal text-slate-500 tabular-nums">
                              {r.student.admission_no}
                            </span>
                          ) : null}
                        </td>
                        <td className={tdCls}>{r.batch?.name || "—"}</td>
                        <td className={tdNum}>{formatINR(r.expected)}</td>
                        {isAdmin && (
                          <td className={cn(tdNum, "text-emerald-700 dark:text-emerald-400")}>
                            {formatINR(r.paid)}
                          </td>
                        )}
                        <td className={cn(tdNum, r.due > 0 && "text-rose-700 dark:text-rose-400 font-semibold")}>
                          {formatINR(r.due)}
                        </td>
                        <td className={tdCls}>
                          <StatusText
                            tone={
                              r.status === "paid"
                                ? "success"
                                : r.status === "partial"
                                  ? "warning"
                                  : "danger"
                            }
                          >
                            {feeStatusLabel(r.status)}
                          </StatusText>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      ) : effectiveTab === "reportcard" ? (
        <Card className="print-card">
          <SectionHeader
            title={reportTitle}
            subtitle={L(
              "Test marks, attendance and fees for the month",
              "महीने के टेस्ट अंक, उपस्थिति और फीस"
            )}
          />
          {repError && <ErrorBanner message={repError} />}
          {repLoading || feesLoading ? (
            <TableSkeleton rows={6} />
          ) : reportCardRows.length === 0 ? (
            <EmptyState icon={<GraduationCap size={20} />} title={t("noData")} />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-[#1F2F47]">
                    <th className={thCls}>#</th>
                    <th className={thCls}>{L("Name", "नाम")}</th>
                    <th className={thCls}>{L("Batch", "बैच")}</th>
                    <th className={thNum}>{L("Tests", "टेस्ट")}</th>
                    <th className={thNum}>{L("Total Marks", "कुल अंक")}</th>
                    <th className={thNum}>{L("Average %", "औसत %")}</th>
                    <th className={thNum}>{t("present")}</th>
                    <th className={thNum}>{t("absent")}</th>
                    <th className={thNum}>{t("leave")}</th>
                    <th className={thNum}>{L("Attendance %", "उपस्थिति %")}</th>
                    {canFees && <th className={thNum}>{L("Fees Due", "फीस बाकी")}</th>}
                    {isAdmin && <th className={thNum}>{L("Fees Paid", "फीस जमा")}</th>}
                  </tr>
                </thead>
                <tbody>
                  {reportCardRows.map((r, i) => (
                    <tr key={r.student.id} className="border-b border-slate-100 dark:border-[#1A2940]">
                      <td className={cn(tdCls, "tabular-nums text-slate-500")}>{i + 1}</td>
                      <td className={cn(tdCls, "font-medium")}>
                        {r.student.name}
                        {!r.student.active && (
                          <span className="ml-1 text-xs text-slate-500">
                            ({L("Inactive", "बंद")})
                          </span>
                        )}
                      </td>
                      <td className={tdCls}>{r.batchName}</td>
                      <td className={tdNum}>{r.tests}</td>
                      <td className={tdNum}>{r.totalMarks}</td>
                      <td className={tdNum}>
                        {r.avgPct === null ? "—" : `${r.avgPct.toFixed(1)}%`}
                      </td>
                      <td className={cn(tdNum, "text-emerald-700 dark:text-emerald-400")}>{r.present}</td>
                      <td className={cn(tdNum, "text-rose-700 dark:text-rose-400")}>{r.absent}</td>
                      <td className={cn(tdNum, "text-amber-700 dark:text-amber-400")}>{r.leave}</td>
                      <td className={tdNum}>
                        {r.attPct === null ? "—" : `${r.attPct.toFixed(1)}%`}
                      </td>
                      {canFees && (
                        <td className={cn(tdNum, (r.fees?.due || 0) > 0 && "text-rose-700 dark:text-rose-400 font-semibold")}>
                          {formatINR(r.fees?.due || 0)}
                        </td>
                      )}
                      {isAdmin && <td className={tdNum}>{formatINR(r.fees?.paid || 0)}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : effectiveTab === "parents" ? (
        <Card className="print-card">
          <SectionHeader
            title={reportTitle}
            subtitle={`${parentRows.length} ${L("students", "विद्यार्थी")}`}
          />
          {parentRows.length === 0 ? (
            <EmptyState icon={<GraduationCap size={20} />} title={t("noData")} />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-[#1F2F47]">
                    <th className={thCls}>#</th>
                    <th className={thCls}>{L("Student", "विद्यार्थी")}</th>
                    <th className={thCls}>{L("Batch", "बैच")}</th>
                    <th className={thCls}>{L("Father / Parent", "पिता / अभिभावक")}</th>
                    <th className={thCls}>{L("Father Mobile", "पिता का मोबाइल")}</th>
                    <th className={thCls}>{L("Mother", "माता")}</th>
                    <th className={thCls}>{L("Mother Mobile", "माता का मोबाइल")}</th>
                    <th className={thCls}>{L("Address", "पता")}</th>
                    <th className={thCls}>{t("status")}</th>
                  </tr>
                </thead>
                <tbody>
                  {parentRows.map((st, i) => (
                    <tr key={st.id} className="border-b border-slate-100 dark:border-[#1A2940]">
                      <td className={cn(tdCls, "tabular-nums text-slate-500")}>{i + 1}</td>
                      <td className={cn(tdCls, "font-medium")}>
                        {st.name}
                        {st.admission_no ? (
                          <span className="ml-2 text-xs font-normal text-slate-500 tabular-nums">
                            {st.admission_no}
                          </span>
                        ) : null}
                      </td>
                      <td className={tdCls}>{batchMap.get(st.batch_id || "")?.name || "—"}</td>
                      <td className={tdCls}>{st.father_name || st.parent_name || "—"}</td>
                      <td className={cn(tdCls, "tabular-nums")}>{st.father_mobile || st.mobile || "—"}</td>
                      <td className={tdCls}>{st.mother_name || "—"}</td>
                      <td className={cn(tdCls, "tabular-nums")}>{st.mother_mobile || "—"}</td>
                      <td className={cn(tdCls, "whitespace-normal min-w-[160px]")}>{st.address || "—"}</td>
                      <td className={tdCls}>
                        <StatusText tone={st.active ? "success" : "neutral"}>
                          {st.active ? t("active") : t("inactive")}
                        </StatusText>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : effectiveTab === "stuatt" || effectiveTab === "staffatt" ? (
        <Card className="print-card">
          <SectionHeader
            title={reportTitle}
            subtitle={L(
              "P = Present, A = Absent, L = Leave",
              "P = उपस्थित, A = अनुपस्थित, L = अवकाश"
            )}
          />
          {repError && <ErrorBanner message={repError} />}
          {repLoading ? (
            <TableSkeleton rows={6} />
          ) : (effectiveTab === "stuatt" ? stuGridRows : staffGridRows).length === 0 ? (
            <EmptyState icon={<CalendarCheck size={20} />} title={t("noData")} />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-[#1F2F47]">
                    <th className={thCls}>#</th>
                    <th className={thCls}>{L("Name", "नाम")}</th>
                    <th className={thCls}>
                      {effectiveTab === "stuatt" ? L("Batch", "बैच") : L("Type", "प्रकार")}
                    </th>
                    {Array.from({ length: repMonthRange.days }, (_, i) => (
                      <th key={i} className={cn(thCls, "px-1 text-center tabular-nums")}>
                        {i + 1}
                      </th>
                    ))}
                    <th className={thNum}>P</th>
                    <th className={thNum}>A</th>
                    <th className={thNum}>L</th>
                  </tr>
                </thead>
                <tbody>
                  {(effectiveTab === "stuatt"
                    ? stuGridRows.map((r) => ({
                        id: r.student.id,
                        name: r.student.name + (r.student.active ? "" : ` (${L("Inactive", "बंद")})`),
                        sub: r.batchName,
                        days: r.days,
                        present: r.present,
                        absent: r.absent,
                        leave: r.leave,
                      }))
                    : staffGridRows.map((r) => ({
                        id: `${r.kind}:${r.id}`,
                        name: r.name,
                        sub:
                          r.kind === "teacher"
                            ? L("Teacher", "शिक्षक")
                            : L("Staff", "कर्मचारी"),
                        days: r.days,
                        present: r.present,
                        absent: r.absent,
                        leave: r.leave,
                      }))
                  ).map((r, i) => (
                    <tr key={r.id} className="border-b border-slate-100 dark:border-[#1A2940]">
                      <td className={cn(tdCls, "tabular-nums text-slate-500")}>{i + 1}</td>
                      <td className={cn(tdCls, "font-medium")}>{r.name}</td>
                      <td className={tdCls}>{r.sub}</td>
                      {Array.from({ length: repMonthRange.days }, (_, d) => {
                        const letter = dayLetter(r.days.get(d + 1));
                        return (
                          <td
                            key={d}
                            className={cn(
                              tdCls,
                              "px-1 text-center font-mono text-[12px]",
                              letter === "P" && "text-emerald-700 dark:text-emerald-400 font-semibold",
                              letter === "A" && "text-rose-700 dark:text-rose-400 font-semibold",
                              letter === "L" && "text-amber-700 dark:text-amber-400 font-semibold",
                              letter === "·" && "text-slate-300 dark:text-slate-600"
                            )}
                          >
                            {letter}
                          </td>
                        );
                      })}
                      <td className={cn(tdNum, "text-emerald-700 dark:text-emerald-400")}>{r.present}</td>
                      <td className={cn(tdNum, "text-rose-700 dark:text-rose-400")}>{r.absent}</td>
                      <td className={cn(tdNum, "text-amber-700 dark:text-amber-400")}>{r.leave}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : (
        <div className="space-y-4">
          {attError && <ErrorBanner message={attError} onRetry={loadAttendance} />}

          <Card className="print-card">
            <SectionHeader
              title={reportTitle}
              subtitle={L(
                "Batch-wise present / absent / leave percentage",
                "बैच-वार उपस्थित / अनुपस्थित / अवकाश प्रतिशत"
              )}
            />
            {attLoading ? (
              <TableSkeleton rows={5} />
            ) : attBatchSummary.length === 0 ? (
              <EmptyState
                icon={<CalendarCheck size={20} />}
                title={L(
                  "No attendance marked in this period",
                  "इस अवधि में उपस्थिति दर्ज नहीं है"
                )}
                description={L(
                  "Please choose another date range.",
                  "कृपया दूसरी तिथि-अवधि चुनिए।"
                )}
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-[#1F2F47]">
                      <th className={thCls}>{L("Batch", "बैच")}</th>
                      <th className={thNum}>{L("Days Marked", "दर्ज दिन")}</th>
                      <th className={thNum}>{t("present")}</th>
                      <th className={thNum}>{t("absent")}</th>
                      <th className={thNum}>{t("leave")}</th>
                      <th className={thNum}>{L("Present %", "उपस्थित %")}</th>
                      <th className={thNum}>{L("Absent %", "अनुपस्थित %")}</th>
                      <th className={thNum}>{L("Leave %", "अवकाश %")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {attBatchSummary.map((r) => (
                      <tr
                        key={r.batch?.id || "__none"}
                        className="border-b border-slate-100 dark:border-[#1A2940]"
                      >
                        <td className={cn(tdCls, "font-medium")}>
                          {r.batch?.name || L("No batch", "बिना बैच")}
                        </td>
                        <td className={tdNum}>{r.dayCount}</td>
                        <td className={cn(tdNum, "text-emerald-700 dark:text-emerald-400")}>
                          {r.present}
                        </td>
                        <td className={cn(tdNum, "text-rose-700 dark:text-rose-400")}>
                          {r.absent}
                        </td>
                        <td className={cn(tdNum, "text-amber-700 dark:text-amber-400")}>
                          {r.leave}
                        </td>
                        <td className={cn(tdNum, "font-semibold")}>{pct(r.present, r.total)}</td>
                        <td className={tdNum}>{pct(r.absent, r.total)}</td>
                        <td className={tdNum}>{pct(r.leave, r.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card className="print-card">
            <SectionHeader
              title={L("Student-wise Attendance", "विद्यार्थी-वार उपस्थिति")}
              subtitle={`${attStudentRows.length} ${L("students", "विद्यार्थी")}`}
            />
            {attLoading ? (
              <TableSkeleton rows={6} />
            ) : attStudentRows.length === 0 ? (
              <EmptyState icon={<CalendarCheck size={20} />} title={t("noData")} />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-[#1F2F47]">
                      <th className={thCls}>#</th>
                      <th className={thCls}>{L("Name", "नाम")}</th>
                      <th className={thCls}>{L("Batch", "बैच")}</th>
                      <th className={thNum}>{t("present")}</th>
                      <th className={thNum}>{t("absent")}</th>
                      <th className={thNum}>{t("leave")}</th>
                      <th className={thNum}>{L("Total Days", "कुल दिन")}</th>
                      <th className={thNum}>{L("Present %", "उपस्थित %")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {attStudentRows.map((r, i) => (
                      <tr
                        key={r.student.id}
                        className="border-b border-slate-100 dark:border-[#1A2940]"
                      >
                        <td className={cn(tdCls, "tabular-nums text-slate-500")}>{i + 1}</td>
                        <td className={cn(tdCls, "font-medium")}>{r.student.name}</td>
                        <td className={tdCls}>
                          {batchMap.get(r.student.batch_id || "")?.name || "—"}
                        </td>
                        <td className={cn(tdNum, "text-emerald-700 dark:text-emerald-400")}>
                          {r.present}
                        </td>
                        <td className={cn(tdNum, "text-rose-700 dark:text-rose-400")}>
                          {r.absent}
                        </td>
                        <td className={cn(tdNum, "text-amber-700 dark:text-amber-400")}>
                          {r.leave}
                        </td>
                        <td className={tdNum}>{r.total}</td>
                        <td className={cn(tdNum, "font-semibold")}>
                          {pct(r.present, r.total)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}
      </div>
    </div>
  );
};

export default ReportsView;
