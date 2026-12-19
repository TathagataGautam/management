import React, { useEffect, useState } from "react";
import { Plus, BookOpen, Calendar, Trash2 } from "lucide-react";
import { sb } from "../lib/supabase";
import { useAppData } from "../lib/appContext";
import { formatDate, todayISO } from "../lib/utils";
import type { TestItem, TimetableSlot } from "../lib/types";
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
  TableSkeleton,
  useToast,
} from "../components/ui/Primitives";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export const AcademicsView: React.FC = () => {
  const { batches, teachers, profile, isManager } = useAppData();
  const { toast } = useToast();
  const [tab, setTab] = useState("tests");
  const [tests, setTests] = useState<TestItem[]>([]);
  const [slots, setSlots] = useState<TimetableSlot[]>([]);
  const [loading, setLoading] = useState(true);

  const [newTest, setNewTest] = useState<Partial<TestItem> | null>(null);
  const [newSlot, setNewSlot] = useState<Partial<TimetableSlot> | null>(null);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const [tRes, sRes] = await Promise.all([
        sb.from("tests").select("*").is("deleted_at", null).order("test_date", { ascending: false }),
        sb.from("timetable").select("*").is("deleted_at", null).order("start_time"),
      ]);
      setTests((tRes.data as TestItem[]) || []);
      setSlots((sRes.data as TimetableSlot[]) || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const saveTest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTest?.title || !newTest?.batch_id) return;
    setSaving(true);
    try {
      const { error } = await sb.from("tests").insert({
        title: newTest.title.trim(),
        batch_id: newTest.batch_id,
        test_date: newTest.test_date || todayISO(),
        note: newTest.note?.trim() || null,
        subjects: [{ name: "Total", max: 100 }],
        created_by: profile?.id || null,
      });
      if (error) throw error;
      toast("Test scheduled", { tone: "success" });
      setNewTest(null);
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to save test", { tone: "error" });
    } finally {
      setSaving(false);
    }
  };

  const saveSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSlot?.batch_id || !newSlot?.subject) return;
    setSaving(true);
    try {
      const { error } = await sb.from("timetable").insert({
        batch_id: newSlot.batch_id,
        day_of_week: newSlot.day_of_week || "Monday",
        start_time: newSlot.start_time || "08:00",
        end_time: newSlot.end_time || "09:00",
        subject: newSlot.subject.trim(),
        teacher_id: newSlot.teacher_id || null,
        active: true,
      });
      if (error) throw error;
      toast("Class slot added", { tone: "success" });
      setNewSlot(null);
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to add slot", { tone: "error" });
    } finally {
      setSaving(false);
    }
  };

  const deleteSlot = async (id: string) => {
    await sb.from("timetable").update({ deleted_at: new Date().toISOString() }).eq("id", id);
    toast("Slot removed");
    await load();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <SegmentedTabs
          active={tab}
          onChange={setTab}
          tabs={[
            { id: "tests", label: "Tests & Exams", count: tests.length },
            { id: "timetable", label: "Class Timetable", count: slots.length },
          ]}
        />
        {isManager && (
          <Button
            size="sm"
            onClick={() =>
              tab === "tests"
                ? setNewTest({ test_date: todayISO(), batch_id: batches[0]?.id })
                : setNewSlot({ day_of_week: "Monday", start_time: "08:00", end_time: "09:00", batch_id: batches[0]?.id })
            }
          >
            <Plus size={14} /> {tab === "tests" ? "New Test" : "Add Slot"}
          </Button>
        )}
      </div>

      {loading ? (
        <Card><TableSkeleton rows={5} /></Card>
      ) : tab === "tests" ? (
        <Card>
          <SectionHeader title="Scheduled Tests & Exams" />
          {tests.length === 0 ? (
            <EmptyState icon={<BookOpen size={20} />} title="No tests created yet" />
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
              {tests.map((tItem) => (
                <div key={tItem.id} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium text-slate-900 dark:text-white">{tItem.title}</div>
                    <div className="text-xs text-slate-500 tabular-nums">
                      {batches.find((b) => b.id === tItem.batch_id)?.name || "Batch"} · {formatDate(tItem.test_date)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      ) : (
        <Card>
          <SectionHeader title="Weekly Timetable" />
          {slots.length === 0 ? (
            <EmptyState icon={<Calendar size={20} />} title="No class slots added" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-[#1F2F47] text-left text-xs font-medium text-slate-500">
                    <th className="py-2 pr-3">Day</th>
                    <th className="py-2 px-3">Time</th>
                    <th className="py-2 px-3">Subject</th>
                    <th className="py-2 px-3">Batch</th>
                    <th className="py-2 px-3">Faculty</th>
                    {isManager && <th className="py-2 pl-3 text-right">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#1A2940]">
                  {slots.map((s) => (
                    <tr key={s.id}>
                      <td className="py-2.5 pr-3 font-medium">{s.day_of_week}</td>
                      <td className="py-2.5 px-3 font-mono text-xs tabular-nums">{s.start_time} – {s.end_time}</td>
                      <td className="py-2.5 px-3">{s.subject}</td>
                      <td className="py-2.5 px-3 text-xs text-slate-500">{batches.find((b) => b.id === s.batch_id)?.name || "—"}</td>
                      <td className="py-2.5 px-3 text-xs text-slate-500">{teachers.find((t) => t.id === s.teacher_id)?.name || "—"}</td>
                      {isManager && (
                        <td className="py-2.5 pl-3 text-right">
                          <button type="button" onClick={() => deleteSlot(s.id)} className="p-1.5 text-rose-600 cursor-pointer">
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

      <Sheet
        open={!!newTest}
        onClose={() => setNewTest(null)}
        title="Schedule New Test"
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setNewTest(null)}>Cancel</Button>
            <Button type="submit" form="test-form" disabled={saving}>Save</Button>
          </>
        }
      >
        {newTest && (
          <form id="test-form" onSubmit={saveTest} className="space-y-3.5">
            <Field label="Title" required>
              <Input required value={newTest.title || ""} onChange={(e) => setNewTest({ ...newTest, title: e.target.value })} />
            </Field>
            <Field label="Batch" required>
              <Select required value={newTest.batch_id || ""} onChange={(e) => setNewTest({ ...newTest, batch_id: e.target.value })}>
                <option value="">Select batch</option>
                {batches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </Select>
            </Field>
            <Field label="Test Date" required>
              <Input type="date" required value={newTest.test_date || todayISO()} onChange={(e) => setNewTest({ ...newTest, test_date: e.target.value })} />
            </Field>
          </form>
        )}
      </Sheet>

      <Sheet
        open={!!newSlot}
        onClose={() => setNewSlot(null)}
        title="Add Timetable Slot"
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setNewSlot(null)}>Cancel</Button>
            <Button type="submit" form="slot-form" disabled={saving}>Save</Button>
          </>
        }
      >
        {newSlot && (
          <form id="slot-form" onSubmit={saveSlot} className="space-y-3.5">
            <Field label="Batch" required>
              <Select required value={newSlot.batch_id || ""} onChange={(e) => setNewSlot({ ...newSlot, batch_id: e.target.value })}>
                <option value="">Select batch</option>
                {batches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </Select>
            </Field>
            <Field label="Day">
              <Select value={newSlot.day_of_week || "Monday"} onChange={(e) => setNewSlot({ ...newSlot, day_of_week: e.target.value })}>
                {DAYS.map((d) => <option key={d} value={d}>{d}</option>)}
              </Select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Start"><Input type="time" value={newSlot.start_time || "08:00"} onChange={(e) => setNewSlot({ ...newSlot, start_time: e.target.value })} /></Field>
              <Field label="End"><Input type="time" value={newSlot.end_time || "09:00"} onChange={(e) => setNewSlot({ ...newSlot, end_time: e.target.value })} /></Field>
            </div>
            <Field label="Subject" required>
              <Input required value={newSlot.subject || ""} onChange={(e) => setNewSlot({ ...newSlot, subject: e.target.value })} />
            </Field>
            <Field label="Faculty">
              <Select value={newSlot.teacher_id || ""} onChange={(e) => setNewSlot({ ...newSlot, teacher_id: e.target.value })}>
                <option value="">Unassigned</option>
                {teachers.filter((t) => t.active).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </Select>
            </Field>
          </form>
        )}
      </Sheet>
    </div>
  );
};
export default AcademicsView;
