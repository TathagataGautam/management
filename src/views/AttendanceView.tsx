import React, { useEffect, useMemo, useState } from "react";
import { Save, CheckCheck, Search, CalendarCheck } from "lucide-react";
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

type StudentStatus = "present" | "absent" | "leave";
type StaffStatus = "present" | "absent" | "leave" | "half_day";

export const AttendanceView: React.FC = () => {
  const { students, batches, teachers, staff, profile, isManager, myBatchIds } =
    useAppData();
  const { t } = useI18n();
  const { toast } = useToast();

  const [tab, setTab] = useState<"students" | "staff">("students");
  const [date, setDate] = useState(todayISO());
  const [batchId, setBatchId] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [marks, setMarks] = useState<Record<string, StudentStatus>>({});
  const [remarks, setRemarks] = useState<Record<string, string>>({});
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  // Staff attendance state
  const [tMarks, setTMarks] = useState<Record<string, StaffStatus>>({});
  const [sMarks, setSMarks] = useState<Record<string, StaffStatus>>({});

  const visibleBatches = useMemo(() => {
    const active = batches.filter((b) => b.active);
    if (isManager) return active;
    if (myBatchIds.length === 0) return active;
    return active.filter((b) => myBatchIds.includes(b.id));
  }, [batches, isManager, myBatchIds]);

  const activeStudents = useMemo(() => {
    const q = query.trim().toLowerCase();
    const allowedBatchSet = new Set(visibleBatches.map((b) => b.id));
    return students.filter((s) => {
      if (!s.active) return false;
      if (s.batch_id && !allowedBatchSet.has(s.batch_id)) return false;
      if (batchId !== "all" && s.batch_id !== batchId) return false;
      if (q && !s.name.toLowerCase().includes(q) && !(s.admission_no || "").toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [students, visibleBatches, batchId, query]);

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
          const { data } = await sb
            .from("attendance")
            .select("student_id,status,remark")
            .eq("date", date)
            .is("deleted_at", null);
          if (!alive) return;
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
  }, [tab, date, isManager]);

  const markAllPresent = () => {
    const next = { ...marks };
    activeStudents.forEach((s) => {
      next[s.id] = "present";
    });
    setMarks(next);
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

  const saveStudents = async () => {
    if (activeStudents.length === 0) return;
    setSaving(true);
    try {
      const rows = activeStudents.map((s) => ({
        student_id: s.id,
        batch_id: s.batch_id || visibleBatches[0]?.id,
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
      await logActivity({
        actor: profile,
        action: "attendance",
        tableName: "attendance",
        description: `Saved student attendance for ${date} (${counts.p} P, ${counts.a} A, ${counts.l} L)`,
      });
      setSavedIds(new Set([...savedIds, ...activeStudents.map((s) => s.id)]));
      toast(`Attendance saved (${counts.p} P · ${counts.a} A · ${counts.l} L)`, { tone: "success" });
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to save attendance", { tone: "error" });
    } finally {
      setSaving(false);
    }
  };

  const saveStaffAttendance = async () => {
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
      toast("Staff & faculty attendance saved", { tone: "success" });
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to save staff attendance", { tone: "error" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        {isManager ? (
          <SegmentedTabs
            active={tab}
            onChange={(id) => setTab(id as "students" | "staff")}
            tabs={[
              { id: "students", label: "Student Attendance" },
              { id: "staff", label: "Faculty & Staff" },
            ]}
          />
        ) : (
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            Student Attendance
          </h2>
        )}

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

      {tab === "students" && (
        <Card>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 flex-1">
              <Select value={batchId} onChange={(e) => setBatchId(e.target.value)}>
                <option value="all">All my batches</option>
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
                  placeholder="Filter student..."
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
              <Button size="sm" variant="secondary" onClick={markAllPresent}>
                <CheckCheck size={14} /> All Present
              </Button>
            </div>
          </div>

          {loading ? (
            <TableSkeleton rows={6} />
          ) : activeStudents.length === 0 ? (
            <EmptyState
              icon={<CalendarCheck size={20} />}
              title="No active students found"
              description="Assign students to a batch to start marking daily attendance."
            />
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
              {activeStudents.map((s) => {
                const st: StudentStatus = marks[s.id] || "present";
                const bName = batches.find((b) => b.id === s.batch_id)?.name;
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
                          <StatusText tone="success">Saved</StatusText>
                        )}
                      </div>
                      <div className="text-xs text-slate-500 truncate tabular-nums">
                        {[bName, s.admission_no].filter(Boolean).join(" · ")}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {(["present", "absent", "leave"] as StudentStatus[]).map((opt) => {
                        const active = st === opt;
                        const label = opt === "present" ? "P" : opt === "absent" ? "A" : "L";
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
                            onClick={() => setMarks((m) => ({ ...m, [s.id]: opt }))}
                            className={cn(
                              "min-w-[48px] min-h-[44px] rounded-lg border text-sm font-bold transition-colors cursor-pointer",
                              active
                                ? activeStyle
                                : "bg-white dark:bg-[#0D1626] border-slate-200 dark:border-[#243651] text-slate-600 dark:text-slate-300"
                            )}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                    {st === "leave" && (
                      <div className="sm:w-48">
                        <Input
                          placeholder="Leave reason (optional)"
                          value={remarks[s.id] || ""}
                          onChange={(e) => setRemarks((r) => ({ ...r, [s.id]: e.target.value }))}
                          className="min-h-[38px] text-xs"
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      )}

      {tab === "staff" && isManager && (
        <div className="space-y-4">
          <Card>
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-3">
              Teaching Faculty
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
                            onClick={() => setTMarks((m) => ({ ...m, [tr.id]: opt }))}
                            className={cn(
                              "min-w-[44px] min-h-[42px] rounded-lg border text-xs font-bold cursor-pointer",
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
              Non-Teaching Staff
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
                            onClick={() => setSMarks((m) => ({ ...m, [stf.id]: opt }))}
                            className={cn(
                              "min-w-[44px] min-h-[42px] rounded-lg border text-xs font-bold cursor-pointer",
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

      {/* Sticky Thumb-Zone Save Bar */}
      <div className="fixed bottom-[64px] lg:bottom-5 right-4 left-4 lg:left-auto z-20 flex justify-end pointer-events-none no-print">
        <Button
          size="lg"
          disabled={saving}
          onClick={tab === "students" ? saveStudents : saveStaffAttendance}
          className="pointer-events-auto shadow-lg w-full sm:w-auto"
        >
          <Save size={16} />
          {saving ? t("saving") : `Save ${tab === "students" ? "Attendance" : "Staff Attendance"}`}
        </Button>
      </div>
    </div>
  );
};
export default AttendanceView;
