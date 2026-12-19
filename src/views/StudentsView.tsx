import React, { useEffect, useMemo, useState } from "react";
import {
  Plus,
  Search,
  Phone,
  MessageCircle,
  Edit3,
  Power,
  Printer,
  IdCard,
  FileText,
  GraduationCap,
  Layers,
  Trash2,
} from "lucide-react";
import { sb } from "../lib/supabase";
import { useAppData } from "../lib/appContext";
import { useI18n } from "../lib/i18n";
import { logActivity } from "../lib/activity";
import {
  ACADEMY_INFO,
  DEFAULT_ADMISSION_TERMS_EN,
  downloadFile,
  formatDate,
  formatINR,
  formatMonthLabel,
  initials,
  todayISO,
  toCSV,
  whatsappUrl,
} from "../lib/utils";
import type { Batch, FeePayment, Student } from "../lib/types";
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

export const StudentsView: React.FC<{ initialSub?: string }> = ({ initialSub }) => {
  const { students, batches, profile, isManager, isAdmin, hasRight, logoSrc, refreshCore } =
    useAppData();
  const { lang, t } = useI18n();
  const hi = lang === "hi";
  const { toast } = useToast();

  const [tab, setTab] = useState(initialSub === "batches" ? "batches" : "students");
  const [query, setQuery] = useState("");
  const [batchFilter, setBatchFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<"active" | "inactive" | "all">("active");

  const [editStudent, setEditStudent] = useState<Partial<Student> | null>(
    initialSub === "new" ? { active: true, admission_date: todayISO() } : null
  );
  const [editBatch, setEditBatch] = useState<Partial<Batch> | null>(null);
  const [docStudent, setDocStudent] = useState<{ s: Student; type: "id" | "letter" } | null>(null);
  const [saving, setSaving] = useState(false);

  // Student profile sheet (opens on tapping the name)
  const [profileStudent, setProfileStudent] = useState<Student | null>(null);
  const [profilePayments, setProfilePayments] = useState<FeePayment[]>([]);
  const [profileAttendance, setProfileAttendance] = useState<
    Array<{ date: string; status: string }>
  >([]);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    if (!profileStudent) return;
    setProfileLoading(true);
    setProfileError(null);
    setProfilePayments([]);
    setProfileAttendance([]);
    (async () => {
      const [payRes, attRes] = await Promise.all([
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
      ]);
      if (!alive) return;
      const errors = [payRes.error, attRes.error].filter(Boolean);
      if (errors.length > 0) {
        setProfileError(
          hi
            ? `जानकारी लोड नहीं हो सकी: ${errors.map((e) => e?.message).join("; ")}`
            : `Could not load details: ${errors.map((e) => e?.message).join("; ")}`
        );
      }
      setProfilePayments((payRes.data as FeePayment[]) || []);
      setProfileAttendance(attRes.data || []);
      setProfileLoading(false);
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileStudent]);

  const profileFees = useMemo(() => {
    const byMonth = new Map<string, { due: number; carried: number; paid: number }>();
    profilePayments.forEach((p) => {
      const m = (p.month || "").slice(0, 7);
      const row = byMonth.get(m) || { due: 0, carried: 0, paid: 0 };
      row.due = Math.max(row.due, Number(p.amount_due || 0));
      row.carried = Math.max(row.carried, Number(p.previous_balance || 0));
      row.paid += Number(p.amount_paid || 0);
      byMonth.set(m, row);
    });
    let owed = 0;
    let paid = 0;
    byMonth.forEach((r) => {
      owed += Math.max(0, r.due - r.carried);
      paid += r.paid;
    });
    return { paid, balance: Math.max(0, owed - paid) };
  }, [profilePayments]);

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

  const canAdd = isManager || hasRight("admission");

  const batchMap = useMemo(() => {
    const m = new Map<string, Batch>();
    batches.forEach((b) => m.set(b.id, b));
    return m;
  }, [batches]);

  const filteredStudents = useMemo(() => {
    const q = query.trim().toLowerCase();
    return students.filter((s) => {
      if (statusFilter === "active" && !s.active) return false;
      if (statusFilter === "inactive" && s.active) return false;
      if (batchFilter !== "all" && s.batch_id !== batchFilter) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        (s.mobile || "").includes(q) ||
        (s.admission_no || "").toLowerCase().includes(q) ||
        (s.parent_name || s.father_name || "").toLowerCase().includes(q)
      );
    });
  }, [students, query, batchFilter, statusFilter]);

  const saveStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editStudent?.name?.trim()) return;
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
        father_mobile: editStudent.father_mobile?.trim() || editStudent.mobile?.trim() || null,
        gender: editStudent.gender || null,
        dob: editStudent.dob || null,
        fee_amount: editStudent.fee_amount ? Number(editStudent.fee_amount) : null,
        discount: editStudent.discount ? Number(editStudent.discount) : 0,
        address: editStudent.address?.trim() || null,
        active: editStudent.active ?? true,
      };
      if (editStudent.id) {
        const { error } = await sb.from("students").update(payload).eq("id", editStudent.id);
        if (error) throw error;
        await logActivity({
          actor: profile,
          action: "update",
          tableName: "students",
          recordId: editStudent.id,
          description: `Updated student: ${payload.name}`,
        });
        toast("Student updated", { tone: "success" });
      } else {
        const { data, error } = await sb.from("students").insert(payload).select().single();
        if (error) throw error;
        await logActivity({
          actor: profile,
          action: "create",
          tableName: "students",
          recordId: data?.id,
          description: `Admitted student: ${payload.name}`,
        });
        toast("Student added", { tone: "success" });
        if (data) setDocStudent({ s: data as Student, type: "letter" });
      }
      setEditStudent(null);
      await refreshCore(true);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to save student", { tone: "error" });
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (s: Student) => {
    const next = !s.active;
    const { error } = await sb.from("students").update({ active: next }).eq("id", s.id);
    if (error) return toast(error.message, { tone: "error" });
    await refreshCore(true);
    toast(next ? `${s.name} reactivated` : `${s.name} marked inactive`, {
      tone: "success",
      onUndo: async () => {
        await sb.from("students").update({ active: !next }).eq("id", s.id);
        await refreshCore(true);
      },
    });
  };

  const softDeleteStudent = async (s: Student) => {
    const { error } = await sb
      .from("students")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", s.id);
    if (error) return toast(error.message, { tone: "error" });
    await refreshCore(true);
    toast(`${s.name} moved to trash`, {
      onUndo: async () => {
        await sb.from("students").update({ deleted_at: null }).eq("id", s.id);
        await refreshCore(true);
      },
    });
  };

  const saveBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editBatch?.name?.trim()) return;
    setSaving(true);
    try {
      const fee = Number(editBatch.monthly_fee ?? editBatch.fee_amount ?? 0);
      const payload = {
        name: editBatch.name.trim(),
        timing: editBatch.timing?.trim() || null,
        days: editBatch.days?.trim() || null,
        fee_amount: fee,
        monthly_fee: fee,
        fee_cycle: editBatch.fee_cycle || "monthly",
        active: editBatch.active ?? true,
      };
      if (editBatch.id) {
        const { error } = await sb.from("batches").update(payload).eq("id", editBatch.id);
        if (error) throw error;
        toast("Batch updated", { tone: "success" });
      } else {
        const { error } = await sb.from("batches").insert(payload);
        if (error) throw error;
        toast("Batch created", { tone: "success" });
      }
      setEditBatch(null);
      await refreshCore(true);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to save batch", { tone: "error" });
    } finally {
      setSaving(false);
    }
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
        gender: s.gender || "",
        dob: s.dob || "",
        status: s.active ? "Active" : "Inactive",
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
                  onClick={() =>
                    setEditStudent({ active: true, admission_date: todayISO() })
                  }
                >
                  <Plus size={14} />
                  {t("newStudent")}
                </Button>
              )}
            </>
          )}
          {tab === "batches" && isManager && (
            <Button size="sm" onClick={() => setEditBatch({ active: true, fee_cycle: "monthly" })}>
              <Plus size={14} />
              New Batch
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
                placeholder="Search by name, phone, admission no..."
                className="pl-9"
              />
            </div>
            <div className="sm:col-span-4">
              <Select value={batchFilter} onChange={(e) => setBatchFilter(e.target.value)}>
                <option value="all">All batches</option>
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
                onChange={(e) => setStatusFilter(e.target.value as "active" | "inactive" | "all")}
              >
                <option value="active">Active only</option>
                <option value="inactive">Inactive</option>
                <option value="all">All records</option>
              </Select>
            </div>
          </div>

          {filteredStudents.length === 0 ? (
            <EmptyState
              icon={<GraduationCap size={20} />}
              title="No students match this filter"
              description="Try adjusting your search or add a new student."
              action={
                canAdd ? (
                  <Button
                    size="sm"
                    onClick={() => setEditStudent({ active: true, admission_date: todayISO() })}
                  >
                    <Plus size={14} /> Add First Student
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
                      <th className="py-2.5 pr-3">Student</th>
                      <th className="py-2.5 px-3">Batch</th>
                      <th className="py-2.5 px-3">Guardian &amp; Phone</th>
                      <th className="py-2.5 px-3 text-right">Monthly Fee</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 pl-3 text-right">Actions</th>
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
                              {s.photo_url ? (
                                <img
                                  src={s.photo_url}
                                  alt={s.name}
                                  className="w-8 h-8 rounded-lg object-cover shrink-0"
                                />
                              ) : (
                                <div className="w-8 h-8 rounded-lg bg-navy-50 dark:bg-navy-800 text-navy-800 dark:text-gold-400 text-xs font-bold flex items-center justify-center shrink-0">
                                  {initials(s.name)}
                                </div>
                              )}
                              <div className="min-w-0">
                                <button
                                  type="button"
                                  onClick={() => setProfileStudent(s)}
                                  className="font-medium text-slate-900 dark:text-white truncate text-left cursor-pointer hover:underline"
                                >
                                  {s.name}
                                </button>
                                <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                                  {s.admission_no || "No ID"}
                                </div>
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
                            <StatusText tone={s.active ? "success" : "danger"}>
                              {s.active ? "Active" : "Inactive"}
                            </StatusText>
                          </td>
                          <td className="py-2.5 pl-3">
                            <div className="flex items-center justify-end gap-1">
                              <button
                                type="button"
                                title="ID Card"
                                onClick={() => setDocStudent({ s, type: "id" })}
                                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                <IdCard size={15} />
                              </button>
                              <button
                                type="button"
                                title="Admission Letter"
                                onClick={() => setDocStudent({ s, type: "letter" })}
                                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                <FileText size={15} />
                              </button>
                              {s.mobile && (
                                <a
                                  href={whatsappUrl(s.mobile, `Hello from ${ACADEMY_INFO.nameEn}`)}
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
                                    title="Edit"
                                    onClick={() => setEditStudent(s)}
                                    className="p-2 rounded-lg text-navy-700 dark:text-gold-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                  >
                                    <Edit3 size={15} />
                                  </button>
                                  <button
                                    type="button"
                                    title={s.active ? "Deactivate" : "Reactivate"}
                                    onClick={() => toggleActive(s)}
                                    className="p-2 rounded-lg text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/40 cursor-pointer"
                                  >
                                    <Power size={15} />
                                  </button>
                                </>
                              )}
                              {isAdmin && (
                                <button
                                  type="button"
                                  title="Move to Trash"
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
                  return (
                    <div key={s.id} className="py-3.5 first:pt-0 last:pb-0 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-10 h-10 rounded-xl bg-navy-50 dark:bg-navy-800 text-navy-800 dark:text-gold-400 text-xs font-bold flex items-center justify-center shrink-0">
                            {initials(s.name)}
                          </div>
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
                          <StatusText tone={s.active ? "success" : "danger"}>
                            {s.active ? "Active" : "Inactive"}
                          </StatusText>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 flex-wrap">
                        {s.mobile && (
                          <a
                            href={`tel:${s.mobile}`}
                            className="inline-flex items-center gap-1 text-xs font-medium text-navy-700 dark:text-gold-400 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800"
                          >
                            <Phone size={12} /> Call
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => setDocStudent({ s, type: "id" })}
                          className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 dark:text-slate-200 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 cursor-pointer"
                        >
                          <IdCard size={12} /> ID
                        </button>
                        {isManager && (
                          <button
                            type="button"
                            onClick={() => setEditStudent(s)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 dark:text-slate-200 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 cursor-pointer"
                          >
                            <Edit3 size={12} /> Edit
                          </button>
                        )}
                      </div>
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
                title="No batches configured"
                description="Create your first batch with timings and monthly tuition."
              />
            </Card>
          ) : (
            batches.map((b) => {
              const count = students.filter((s) => s.active && s.batch_id === b.id).length;
              return (
                <Card key={b.id} className="flex flex-col justify-between gap-3">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                        {b.name}
                      </h3>
                      <StatusText tone={b.active ? "success" : "danger"}>
                        {b.active ? "Active" : "Inactive"}
                      </StatusText>
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                      {[b.timing, b.days].filter(Boolean).join(" · ") || "Schedule not set"}
                    </p>
                  </div>
                  <div className="flex items-end justify-between pt-3 border-t border-slate-100 dark:border-[#1A2940]">
                    <div>
                      <div className="text-[11px] text-slate-500">Monthly Tuition</div>
                      <div className="font-mono text-lg font-bold text-slate-900 dark:text-white tabular-nums">
                        {formatINR(b.monthly_fee ?? b.fee_amount ?? 0)}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-slate-500 tabular-nums">
                        {count} students
                      </span>
                      {isManager && (
                        <Button size="sm" variant="secondary" onClick={() => setEditBatch(b)}>
                          <Edit3 size={13} />
                        </Button>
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
        open={!!editStudent}
        onClose={() => setEditStudent(null)}
        title={editStudent?.id ? "Edit Student" : "New Student Admission"}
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
            <Field label="Student Name" required>
              <Input
                required
                value={editStudent.name || ""}
                onChange={(e) => setEditStudent({ ...editStudent, name: e.target.value })}
              />
            </Field>
            <Field label="Batch">
              <Select
                value={editStudent.batch_id || ""}
                onChange={(e) => setEditStudent({ ...editStudent, batch_id: e.target.value })}
              >
                <option value="">Select batch</option>
                {batches.filter((b) => b.active).map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({formatINR(b.monthly_fee ?? b.fee_amount ?? 0)})
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Admission Number">
              <Input
                value={editStudent.admission_no || ""}
                onChange={(e) => setEditStudent({ ...editStudent, admission_no: e.target.value })}
              />
            </Field>
            <Field label="Admission Date">
              <Input
                type="date"
                value={editStudent.admission_date || todayISO()}
                onChange={(e) => setEditStudent({ ...editStudent, admission_date: e.target.value })}
              />
            </Field>
            <Field label="Father / Guardian Name">
              <Input
                value={editStudent.parent_name || editStudent.father_name || ""}
                onChange={(e) =>
                  setEditStudent({ ...editStudent, parent_name: e.target.value, father_name: e.target.value })
                }
              />
            </Field>
            <Field label="Mobile Number">
              <Input
                type="tel"
                value={editStudent.mobile || ""}
                onChange={(e) => setEditStudent({ ...editStudent, mobile: e.target.value })}
              />
            </Field>
            <Field label="Custom Monthly Fee (optional)">
              <Input
                type="number"
                placeholder="Uses batch fee if blank"
                value={editStudent.fee_amount ?? ""}
                onChange={(e) =>
                  setEditStudent({
                    ...editStudent,
                    fee_amount: e.target.value ? Number(e.target.value) : null,
                  })
                }
              />
            </Field>
            <Field label="Discount (₹ / month)">
              <Input
                type="number"
                value={editStudent.discount ?? 0}
                onChange={(e) => setEditStudent({ ...editStudent, discount: Number(e.target.value || 0) })}
              />
            </Field>
            <Field label="Date of Birth">
              <Input
                type="date"
                value={editStudent.dob || ""}
                onChange={(e) => setEditStudent({ ...editStudent, dob: e.target.value })}
              />
            </Field>
            <Field label="Gender">
              <Select
                value={editStudent.gender || ""}
                onChange={(e) => setEditStudent({ ...editStudent, gender: e.target.value })}
              >
                <option value="">Not specified</option>
                <option value="Male">Male</option>
                <option value="Female">Female</option>
                <option value="Other">Other</option>
              </Select>
            </Field>
            <div className="sm:col-span-2">
              <Field label="Address">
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
        title={editBatch?.id ? "Edit Batch" : "Create New Batch"}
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
            <Field label="Batch Name" required>
              <Input
                required
                value={editBatch.name || ""}
                onChange={(e) => setEditBatch({ ...editBatch, name: e.target.value })}
              />
            </Field>
            <Field label="Monthly Fee (₹)" required>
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
            <Field label="Class Timing">
              <Input
                placeholder="e.g. 07:00 AM - 09:00 AM"
                value={editBatch.timing || ""}
                onChange={(e) => setEditBatch({ ...editBatch, timing: e.target.value })}
              />
            </Field>
            <Field label="Days">
              <Input
                placeholder="e.g. Mon - Sat"
                value={editBatch.days || ""}
                onChange={(e) => setEditBatch({ ...editBatch, days: e.target.value })}
              />
            </Field>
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
                  setEditStudent(profileStudent);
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
                [
                  hi ? "जन्म तिथि" : "Date of Birth",
                  s.dob ? formatDate(s.dob, lang) : null,
                ],
                [hi ? "लिंग" : "Gender", s.gender],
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
                  {s.photo_url ? (
                    <img
                      src={s.photo_url}
                      alt={s.name}
                      className="w-14 h-14 rounded-xl object-cover shrink-0"
                    />
                  ) : (
                    <div className="w-14 h-14 rounded-xl bg-navy-50 dark:bg-navy-800 text-navy-800 dark:text-gold-400 text-base font-bold flex items-center justify-center shrink-0">
                      {initials(s.name)}
                    </div>
                  )}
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
                      <StatusText tone={s.active ? "success" : "danger"}>
                        {s.active
                          ? hi
                            ? "सक्रिय"
                            : "Active"
                          : hi
                            ? "निष्क्रिय"
                            : "Inactive"}
                      </StatusText>
                    </div>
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
                        hi
                          ? `नमस्ते, तथागत PSC अकादमी से ${s.name} के संबंध में संदेश है।`
                          : `Hello, this is Tathagata PSC Academy regarding ${s.name}.`
                      )}
                      target="_blank"
                      rel="noreferrer"
                      className="min-h-[42px] px-4 rounded-lg bg-emerald-700 text-white text-sm font-medium inline-flex items-center gap-1.5"
                    >
                      <MessageCircle size={15} /> WhatsApp
                    </a>
                  </div>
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
              </div>
            );
          })()}
      </Sheet>

      {/* Printable ID Card / Admission Letter Sheet */}
      <Sheet
        open={!!docStudent}
        onClose={() => setDocStudent(null)}
        title={docStudent?.type === "id" ? "Student ID Card" : "Admission Letter"}
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDocStudent(null)}>
              {t("close")}
            </Button>
            <Button onClick={() => window.print()}>
              <Printer size={15} />
              {t("print")}
            </Button>
          </>
        }
      >
        {docStudent && (
          <div className="print-card border border-slate-300 rounded-xl p-6 bg-white text-slate-900">
            <div className="flex items-center gap-3 pb-4 border-b border-slate-200">
              <img
                src={logoSrc}
                alt="Logo"
                className="w-12 h-12 rounded-lg object-cover border border-gold-500/50"
              />
              <div>
                <h3 className="font-display text-lg font-bold text-navy-900">
                  {ACADEMY_INFO.nameEn}
                </h3>
                <p className="text-[11px] text-slate-600">{ACADEMY_INFO.addressEn}</p>
                <p className="text-[11px] text-slate-600 tabular-nums">
                  Phone: {ACADEMY_INFO.phone} · {ACADEMY_INFO.website}
                </p>
              </div>
            </div>

            {docStudent.type === "id" ? (
              <div className="mt-5 text-center space-y-2">
                <div className="w-24 h-28 mx-auto rounded-xl border border-slate-300 bg-slate-50 flex items-center justify-center overflow-hidden text-lg font-bold text-navy-900">
                  {docStudent.s.photo_url ? (
                    <img src={docStudent.s.photo_url} alt="" className="w-full h-full object-cover" />
                  ) : (
                    initials(docStudent.s.name)
                  )}
                </div>
                <div className="font-display text-xl font-bold text-navy-900">
                  {docStudent.s.name}
                </div>
                <div className="text-xs text-slate-600 space-y-1 tabular-nums">
                  <div>Batch: {batchMap.get(docStudent.s.batch_id || "")?.name || "—"}</div>
                  <div>Admission No: {docStudent.s.admission_no || "—"}</div>
                  <div>Guardian: {docStudent.s.parent_name || docStudent.s.father_name || "—"}</div>
                  <div>Phone: {docStudent.s.mobile || "—"}</div>
                </div>
              </div>
            ) : (
              <div className="mt-4 space-y-3 text-xs text-slate-700 leading-relaxed">
                <div className="font-display text-sm font-bold text-navy-900">
                  Admission Confirmation
                </div>
                <p>
                  We are pleased to confirm the admission of{" "}
                  <strong>{docStudent.s.name}</strong> to{" "}
                  <strong>{batchMap.get(docStudent.s.batch_id || "")?.name || "the academy"}</strong>{" "}
                  effective <strong>{formatDate(docStudent.s.admission_date)}</strong>.
                </p>
                <div className="grid grid-cols-2 gap-2 py-2 border-y border-slate-200 tabular-nums">
                  <div>Admission No: {docStudent.s.admission_no || "—"}</div>
                  <div>Phone: {docStudent.s.mobile || "—"}</div>
                  <div>Guardian: {docStudent.s.parent_name || "—"}</div>
                  <div>
                    Monthly Fee:{" "}
                    {formatINR(
                      Number(
                        docStudent.s.fee_amount ??
                          batchMap.get(docStudent.s.batch_id || "")?.monthly_fee ??
                          0
                      ) - Number(docStudent.s.discount || 0)
                    )}
                  </div>
                </div>
                <div className="pt-1">
                  <div className="font-semibold text-slate-900 mb-1">Terms &amp; Guidelines</div>
                  <ol className="list-decimal list-inside space-y-1 text-[11px] text-slate-600">
                    {DEFAULT_ADMISSION_TERMS_EN.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ol>
                </div>
              </div>
            )}
          </div>
        )}
      </Sheet>
    </div>
  );
};
export default StudentsView;
