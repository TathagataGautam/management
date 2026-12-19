import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  BarChart3,
  CalendarCheck,
  Download,
  GraduationCap,
  Printer,
  Search,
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
import type { AttendanceRow, Batch, FeePayment, Student } from "../lib/types";
import {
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

type ReportTab = "students" | "fees" | "attendance";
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
  const { students, batches, profile, isAdmin, isManager, myBatchIds, loadingCore } =
    useAppData();
  const { lang, t } = useI18n();
  const hi = lang === "hi";
  const L = (en: string, hiText: string) => (hi ? hiText : en);

  const isTeacher = profile?.role === "teacher";
  const canView = isManager || isTeacher;
  const canFees = isManager; // fees report: Admin + Principal only

  const [tab, setTab] = useState<ReportTab>(
    initialSub === "fees" || initialSub === "attendance" ? initialSub : "students"
  );
  const effectiveTab: ReportTab = tab === "fees" && !canFees ? "students" : tab;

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
  const [feePayments, setFeePayments] = useState<FeePayment[]>([]);
  const [feesLoading, setFeesLoading] = useState(false);
  const [feesError, setFeesError] = useState<string | null>(null);
  // Grand total collected (all time) — Admin only.
  const [grandCollected, setGrandCollected] = useState<number | null>(null);

  const loadFees = useCallback(async () => {
    if (!canFees) return;
    setFeesLoading(true);
    setFeesError(null);
    try {
      const rows = await fetchPaged<FeePayment>((from, to) =>
        sb
          .from("fees_payments")
          .select("id,student_id,month,amount_due,amount_paid,late_fee,paid_on,method,receipt_no")
          .like("month", `${feeMonth}%`)
          .is("deleted_at", null)
          .order("paid_on", { ascending: true })
          .range(from, to) as PromiseLike<{
          data: FeePayment[] | null;
          error: { message: string } | null;
        }>
      );
      setFeePayments(rows);
    } catch (err) {
      setFeesError(err instanceof Error ? err.message : String(err));
    } finally {
      setFeesLoading(false);
    }
  }, [canFees, feeMonth]);

  useEffect(() => {
    if (effectiveTab === "fees") loadFees();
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

  const feeRows = useMemo(() => {
    const paidMap = new Map<string, number>();
    feePayments.forEach((p) => {
      paidMap.set(p.student_id, (paidMap.get(p.student_id) || 0) + Number(p.amount_paid || 0));
    });
    return students
      .filter((s) => s.active || (paidMap.get(s.id) || 0) > 0)
      .map((s) => {
        const b = s.batch_id ? batchMap.get(s.batch_id) : undefined;
        const expected = Math.max(
          0,
          Number(s.fee_amount ?? b?.monthly_fee ?? b?.fee_amount ?? 0) -
            Number(s.discount || 0)
        );
        const paid = paidMap.get(s.id) || 0;
        const due = Math.max(0, expected - paid);
        const status: FeeStatus = due <= 0 ? "paid" : paid > 0 ? "partial" : "unpaid";
        return { student: s, batch: b, expected, paid, due, status };
      })
      .sort(
        (a, b) =>
          (a.batch?.name || "").localeCompare(b.batch?.name || "") ||
          a.student.name.localeCompare(b.student.name)
      );
  }, [students, feePayments, batchMap]);

  const feeBatchSummary = useMemo(() => {
    const map = new Map<
      string,
      { batch: Batch | null; count: number; expected: number; collected: number; due: number }
    >();
    feeRows.forEach((r) => {
      const key = r.batch?.id || "__none";
      const row =
        map.get(key) ||
        { batch: r.batch || null, count: 0, expected: 0, collected: 0, due: 0 };
      row.count += 1;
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

  const reportTitle =
    effectiveTab === "fees"
      ? `${L("Fees Report", "फीस रिपोर्ट")} — ${formatMonthLabel(feeMonth, lang)}`
      : effectiveTab === "attendance"
        ? `${L("Attendance Report", "उपस्थिति रिपोर्ट")} — ${formatDate(rangeFrom, lang)} ${L("to", "से")} ${formatDate(rangeTo, lang)}`
        : L("Student Report (Batch-wise)", "विद्यार्थी रिपोर्ट (बैच-वार)");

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
          ]}
        />
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              effectiveTab === "fees"
                ? exportFeesCSV()
                : effectiveTab === "attendance"
                  ? exportAttendanceCSV()
                  : exportStudentsCSV()
            }
          >
            <Download size={14} /> {t("downloadCsv")}
          </Button>
          <Button variant="secondary" size="sm" onClick={() => window.print()}>
            <Printer size={14} /> {t("print")}
          </Button>
        </div>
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

          <div>
            <span className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
              {L("Search student", "विद्यार्थी खोजें")}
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
                {L("Expected this month", "इस माह अपेक्षित फीस")}
              </div>
              <div className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-white">
                {formatINR(feeTotals.expected)}
              </div>
              <div className="text-xs text-slate-500 tabular-nums">
                {feeTotals.count} {L("active students", "सक्रिय विद्यार्थी")}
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
                {L("Due this month", "इस माह बकाया")}
              </div>
              <div className="mt-1 font-mono text-lg font-bold tabular-nums text-rose-700 dark:text-rose-400">
                {formatINR(feeTotals.due)}
              </div>
              <div className="text-xs text-slate-500 tabular-nums">
                {feeRows.filter((r) => r.due > 0).length}{" "}
                {L("students with balance", "विद्यार्थियों का बकाया है")}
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
                        <td className={tdNum}>{r.count}</td>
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
                        <td className={tdNum}>{feeTotals.count}</td>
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
  );
};

export default ReportsView;
