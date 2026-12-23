import React, { useCallback, useEffect, useState } from "react";
import { CalendarRange, FileText, Pencil, Plus, Send, Trash2 } from "lucide-react";
import { sb } from "../../lib/supabase";
import { useAppData } from "../../lib/appContext";
import { useI18n } from "../../lib/i18n";
import { logActivity } from "../../lib/activity";
import { formatDate, todayISO } from "../../lib/utils";
import type { Batch, Student } from "../../lib/types";
import { TimeSelect } from "../TimeSelect";
import { renderSmsTemplate, smsFirstName, smsMobile } from "../../lib/templates";
import { sendQueuedSmsNowByDedupe } from "../../lib/smsBridge";
import {
  AdmitBatchSheet,
  ExamDateSheetDocSheet,
} from "../Documents";
import {
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  SectionHeader,
  Select,
  Sheet,
  TableSkeleton,
  useToast,
} from "../ui/Primitives";

/*
 * Web system se: pariksha tithi-patrak (exam_sheets) banana/suchi,
 * medha suchi aur pravesh-patra ka samooh SMS (sms_queue).
 * Adhikar management ke hisab se: apne batch ka teacher bhi bana
 * sakta hai (RLS can_manage_batch), doosre batch ka nahi.
 * SMS chhota Devanagari, ek SMS (70 akshar) me rahe isliye
 * chhota hastakshar "-तथागत" — naam lamba ho to bhi.
 */

interface SheetRow {
  subject: string;
  date: string;
  start_time: string;
  end_time: string;
}
interface ExamSheet {
  id: string;
  batch_id: string;
  title: string;
  rows: SheetRow[];
  note?: string | null;
  created_at?: string;
}

const normRows = (raw: unknown): SheetRow[] =>
  (Array.isArray(raw) ? raw : []).map((r) => {
    const o = (r || {}) as Record<string, unknown>;
    return {
      subject: String(o.subject ?? o.name ?? ""),
      date: String(o.date ?? "").slice(0, 10),
      start_time: String(o.start_time ?? o.time ?? ""),
      end_time: String(o.end_time ?? ""),
    };
  });

const mobileOf = (s: Student): string =>
  smsMobile(s.father_mobile || s.mother_mobile || s.mobile);

/** Batch ke vishay (jsonb / string / string[]) se naam nikaalna. */
const batchSubjectNames = (batch?: Batch): string[] => {
  let v: unknown = batch?.subjects;
  if (typeof v === "string") {
    const txt = v;
    try {
      v = JSON.parse(txt);
    } catch {
      v = txt.split(",").map((x) => x.trim()).filter(Boolean);
    }
  }
  if (!Array.isArray(v)) return [];
  return v
    .map((x) =>
      typeof x === "string"
        ? x.trim()
        : String((x as { name?: unknown })?.name || "").trim()
    )
    .filter(Boolean);
};

/**
 * Batch badalne par vishay pehle se bharna. Jo taarikh/sam ay
 * pehle se bhara hai woh vishay ke naam se, na mile to kram se,
 * bacha rehta hai.
 */
const prefillRows = (batch: Batch | undefined, existing: SheetRow[]): SheetRow[] => {
  const names = batchSubjectNames(batch);
  if (names.length === 0) return existing;
  return names.map((name, i) => {
    const byName = existing.find(
      (r) => r.subject.trim().toLowerCase() === name.toLowerCase()
    );
    const prev = byName || existing[i];
    return {
      subject: name,
      date: prev?.date || todayISO(),
      start_time: prev?.start_time || "10:00",
      end_time: prev?.end_time || "",
    };
  });
};

export const ExamSheetsPanel: React.FC<{
  batches: Batch[];
  canManageBatch: (batchId?: string | null) => boolean;
}> = ({ batches, canManageBatch }) => {
  const { profile, students, logoSrc } = useAppData();
  const { lang, tx } = useI18n();
  const hi = lang === "hi";
  const { toast } = useToast();
  const [sheets, setSheets] = useState<ExamSheet[]>([]);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  const [form, setForm] = useState<{
    id?: string;
    batch_id: string;
    title: string;
    note: string;
    rows: SheetRow[];
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [docSheet, setDocSheet] = useState<ExamSheet | null>(null);
  const [admitSheet, setAdmitSheet] = useState<ExamSheet | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await sb
      .from("exam_sheets")
      .select("*")
      .is("deleted_at", null)
      .order("created_at", { ascending: false });
    if (error) {
      setUnavailable(true);
      setSheets([]);
    } else {
      setUnavailable(false);
      setSheets(
        ((data || []) as Array<Record<string, unknown>>)
          .map((r) => ({
            id: String(r.id),
            batch_id: String(r.batch_id),
            title: String(r.title || ""),
            rows: normRows(r.rows),
            note: (r.note as string | null) || null,
            created_at: String(r.created_at || ""),
          }))
          .filter((s) => batches.some((b) => b.id === s.batch_id))
      );
    }
    setLoading(false);
  }, [batches]);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    const rows = form.rows.filter((r) => r.subject.trim() && r.date);
    if (!form.batch_id || !form.title.trim() || rows.length === 0) {
      return toast(
        tx(
          "Please choose a batch, write a title and add at least one subject with its date.",
          "कृपया बैच चुनिए, शीर्षक लिखिए और तारीख़ के साथ कम से कम एक विषय जोड़िए।"
        ),
        { tone: "error" }
      );
    }
    if (!canManageBatch(form.batch_id)) {
      return toast(
        tx(
          "You can create a date sheet only for your own batch.",
          "आप केवल अपने बैच की तिथि-पत्रक बना सकते हैं।"
        ),
        { tone: "error" }
      );
    }
    setSaving(true);
    try {
      if (form.id) {
        const before = sheets.find((x) => x.id === form.id);
        const { error } = await sb
          .from("exam_sheets")
          .update({
            batch_id: form.batch_id,
            title: form.title.trim(),
            rows,
            note: form.note.trim() || null,
          })
          .eq("id", form.id);
        if (error) throw error;
        await logActivity({
          actor: profile,
          action: "update",
          tableName: "exam_sheets",
          recordId: form.id,
          description: `Exam date sheet updated: ${form.title.trim()}`,
          beforeData: before
            ? {
                batch_id: before.batch_id,
                title: before.title,
                rows: before.rows,
                note: before.note ?? null,
              }
            : null,
          afterData: {
            batch_id: form.batch_id,
            title: form.title.trim(),
            rows,
            note: form.note.trim() || null,
          },
        });
        toast(tx("Exam date sheet updated.", "परीक्षा तिथि-पत्रक बदल दी गई है।"), {
          tone: "success",
        });
      } else {
        const { error } = await sb.from("exam_sheets").insert({
          batch_id: form.batch_id,
          title: form.title.trim(),
          rows,
          note: form.note.trim() || null,
          created_by: profile?.id || null,
        });
        if (error) throw error;
        await logActivity({
          actor: profile,
          action: "create",
          tableName: "exam_sheets",
          description: `Exam date sheet: ${form.title.trim()}`,
        });
        toast(tx("Exam date sheet saved.", "परीक्षा तिथि-पत्रक सहेज दी गई है।"), {
          tone: "success",
        });
      }
      setForm(null);
      await load();
    } catch (err) {
      toast(
        tx("Date sheet could not be saved: ", "तिथि-पत्रक सहेजी नहीं जा सकी: ") +
          (err instanceof Error ? err.message : String(err)),
        { tone: "error" }
      );
    } finally {
      setSaving(false);
    }
  };

  const remove = async (sheet: ExamSheet) => {
    if (
      !window.confirm(
        tx(`Delete "${sheet.title}"?`, `क्या "${sheet.title}" हटाई जाए?`)
      )
    )
      return;
    const { error } = await sb
      .from("exam_sheets")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", sheet.id);
    if (error) return toast(error.message, { tone: "error" });
    toast(tx("Date sheet deleted.", "तिथि-पत्रक हटा दी गई है।"), {
      tone: "success",
      undoLabel: tx("Undo", "वापस लीजिए"),
      onUndo: async () => {
        const { error: undoError } = await sb
          .from("exam_sheets")
          .update({ deleted_at: null })
          .eq("id", sheet.id);
        if (undoError) return toast(undoError.message, { tone: "error" });
        toast(tx("Date sheet restored.", "तिथि-पत्रक वापस आ गई है।"), {
          tone: "success",
        });
        await load();
      },
    });
    await load();
  };

  const fmtTime = (v: string) => {
    const m = /^(\d{1,2}):(\d{2})/.exec(v || "");
    if (!m) return v || "";
    const h = Number(m[1]);
    const ap = hi ? (h >= 12 ? "अपराह्न" : "पूर्वाह्न") : h >= 12 ? "PM" : "AM";
    return `${h % 12 || 12}:${m[2]} ${ap}`;
  };

  return (
    <Card>
      <SectionHeader
        title={tx("Exam Date Sheets", "परीक्षा तिथि-पत्रक")}
        subtitle={tx(
          "Date sheets appear on the parent dashboard and the admit card.",
          "तिथि-पत्रक अभिभावक डैशबोर्ड और परीक्षा प्रवेश-पत्र पर दिखाई देती है।"
        )}
        action={
          batches.length > 0 && !unavailable ? (
            <Button
              size="sm"
              onClick={() =>
                setForm({
                  batch_id: batches[0].id,
                  title: "",
                  note: "",
                  rows: prefillRows(batches[0], [
                    { subject: "", date: todayISO(), start_time: "10:00", end_time: "" },
                  ]),
                })
              }
            >
              <Plus size={14} /> {tx("New Date Sheet", "नई तिथि-पत्रक")}
            </Button>
          ) : undefined
        }
      />
      {unavailable ? (
        <p className="text-sm text-amber-700 dark:text-amber-400">
          {tx(
            "Date sheets are not available yet. Please ask the Admin to enable them.",
            "तिथि-पत्रक सुविधा अभी उपलब्ध नहीं है। कृपया Admin से इसे चालू करवाइए।"
          )}
        </p>
      ) : loading ? (
        <TableSkeleton rows={4} />
      ) : sheets.length === 0 ? (
        <EmptyState
          icon={<CalendarRange size={20} />}
          title={tx("No date sheets created yet", "अभी कोई तिथि-पत्रक नहीं बनी है")}
        />
      ) : (
        <div className="space-y-4">
          {sheets.map((sh) => (
            <div
              key={sh.id}
              className="border border-slate-200 dark:border-[#1F2F47] rounded-xl p-4 print-card"
            >
              <div className="flex items-start justify-between gap-3 mb-2">
                <div className="min-w-0">
                  <div className="font-semibold text-sm text-slate-900 dark:text-white">
                    {sh.title}
                  </div>
                  <div className="text-xs text-slate-500">
                    {batches.find((b) => b.id === sh.batch_id)?.name || ""}
                    {sh.note ? ` · ${sh.note}` : ""}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 shrink-0 no-print">
                  <Button size="sm" variant="secondary" onClick={() => setDocSheet(sh)}>
                    <FileText size={13} /> {tx("Document / Send", "दस्तावेज़ / भेजिए")}
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => setAdmitSheet(sh)}>
                    <FileText size={13} /> {tx("Admit Cards", "प्रवेश-पत्र")}
                  </Button>
                  {canManageBatch(sh.batch_id) && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        setForm({
                          id: sh.id,
                          batch_id: sh.batch_id,
                          title: sh.title,
                          note: sh.note || "",
                          rows: sh.rows.length
                            ? sh.rows.map((r) => ({ ...r }))
                            : [
                                {
                                  subject: "",
                                  date: todayISO(),
                                  start_time: "10:00",
                                  end_time: "",
                                },
                              ],
                        })
                      }
                    >
                      <Pencil size={13} /> {tx("Edit", "बदलिए")}
                    </Button>
                  )}
                  {canManageBatch(sh.batch_id) && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => remove(sh)}
                      aria-label={tx("Delete date sheet", "तिथि-पत्रक हटाइए")}
                    >
                      <Trash2 size={14} className="text-rose-600" />
                    </Button>
                  )}
                </div>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-[#1A2940] text-sm">
                {sh.rows.map((r, i) => (
                  <div key={i} className="py-1.5 flex justify-between gap-3 tabular-nums">
                    <span className="text-slate-600 dark:text-slate-300">
                      {formatDate(r.date, lang)}
                      {r.start_time
                        ? ` · ${fmtTime(r.start_time)}${r.end_time ? ` – ${fmtTime(r.end_time)}` : ""}`
                        : ""}
                    </span>
                    <span className="font-medium text-slate-900 dark:text-white">
                      {r.subject}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      <Sheet
        open={!!form}
        onClose={() => setForm(null)}
        title={
          form?.id
            ? tx("Edit Exam Date Sheet", "परीक्षा तिथि-पत्रक बदलिए")
            : tx("Create Exam Date Sheet", "परीक्षा तिथि-पत्रक बनाइए")
        }
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setForm(null)}>
              {tx("Cancel", "रद्द कीजिए")}
            </Button>
            <Button type="submit" form="exam-sheet-form" disabled={saving}>
              {saving ? tx("Saving...", "सहेज रहे हैं...") : tx("Save", "सहेजिए")}
            </Button>
          </>
        }
      >
        {form && (
          <form id="exam-sheet-form" onSubmit={save} className="space-y-3.5">
            <Field label={tx("Batch", "बैच")} required>
              <Select
                required
                value={form.batch_id}
                onChange={(e) =>
                  setForm({
                    ...form,
                    batch_id: e.target.value,
                    // Nayi tithi-patrak me batch ke vishay pehle se
                    // bhar jayenge; badalte samay bhare vishay rahenge.
                    rows: form.id
                      ? form.rows
                      : prefillRows(
                          batches.find((b) => b.id === e.target.value),
                          form.rows
                        ),
                  })
                }
              >
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={tx("Title", "शीर्षक")} required>
              <Input
                required
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder={tx(
                  "e.g. Half-Yearly Examination 2026",
                  "जैसे अर्धवार्षिक परीक्षा 2026"
                )}
              />
            </Field>
            <div className="space-y-3">
              {form.rows.map((r, i) => (
                <div
                  key={i}
                  className="border border-slate-200 dark:border-[#1F2F47] rounded-xl p-3 space-y-2.5"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <Field label={tx("Subject", "विषय")}>
                      <Input
                        value={r.subject}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            rows: form.rows.map((x, j) =>
                              j === i ? { ...x, subject: e.target.value } : x
                            ),
                          })
                        }
                      />
                    </Field>
                    <Field label={tx("Date", "तारीख़")}>
                      <Input
                        type="date"
                        value={r.date}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            rows: form.rows.map((x, j) =>
                              j === i ? { ...x, date: e.target.value } : x
                            ),
                          })
                        }
                        className="tabular-nums"
                      />
                    </Field>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <Field label={tx("Start Time", "आरंभ समय")}>
                      <TimeSelect
                        hi={hi}
                        value={r.start_time}
                        onChange={(v) =>
                          setForm({
                            ...form,
                            rows: form.rows.map((x, j) =>
                              j === i ? { ...x, start_time: v } : x
                            ),
                          })
                        }
                      />
                    </Field>
                    <Field label={tx("End Time (optional)", "समाप्ति समय (चाहें तो)")}>
                      <TimeSelect
                        hi={hi}
                        value={r.end_time}
                        onChange={(v) =>
                          setForm({
                            ...form,
                            rows: form.rows.map((x, j) =>
                              j === i ? { ...x, end_time: v } : x
                            ),
                          })
                        }
                      />
                    </Field>
                  </div>
                  {form.rows.length > 1 && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        setForm({ ...form, rows: form.rows.filter((_, j) => j !== i) })
                      }
                    >
                      <Trash2 size={13} className="text-rose-600" />{" "}
                      {tx("Remove subject", "विषय हटाइए")}
                    </Button>
                  )}
                </div>
              ))}
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  setForm({
                    ...form,
                    rows: [
                      ...form.rows,
                      { subject: "", date: todayISO(), start_time: "10:00", end_time: "" },
                    ],
                  })
                }
              >
                <Plus size={13} /> {tx("Add Subject", "विषय जोड़िए")}
              </Button>
            </div>
            <Field label={tx("Note (optional)", "टिप्पणी (चाहें तो)")}>
              <Input
                value={form.note}
                onChange={(e) => setForm({ ...form, note: e.target.value })}
                placeholder={tx(
                  "e.g. Please reach 15 minutes early.",
                  "जैसे कृपया 15 मिनट पहले पहुँचिए।"
                )}
              />
            </Field>
          </form>
        )}
      </Sheet>

      {docSheet && (
        <ExamDateSheetDocSheet
          sheet={{
            id: docSheet.id,
            title: docSheet.title,
            rows: docSheet.rows,
            note: docSheet.note,
          }}
          batchName={batches.find((b) => b.id === docSheet.batch_id)?.name || ""}
          students={students.filter((st) => st.batch_id === docSheet.batch_id)}
          logoSrc={logoSrc}
          onClose={() => setDocSheet(null)}
        />
      )}
      {admitSheet && (
        <AdmitBatchSheet
          sourceId={admitSheet.id}
          examTitle={admitSheet.title}
          rows={admitSheet.rows}
          note={admitSheet.note}
          batchName={batches.find((b) => b.id === admitSheet.batch_id)?.name || ""}
          students={students.filter((st) => st.batch_id === admitSheet.batch_id)}
          logoSrc={logoSrc}
          onClose={() => setAdmitSheet(null)}
        />
      )}
    </Card>
  );
};

/* ---------- Medha / pravesh-patra samooh SMS ---------- */

export interface MeritSmsRow {
  student: Student;
  rank: number;
  total: number;
  pct: number;
}

export const ResultSmsButtons: React.FC<{
  testId: string;
  testTitle: string;
  batchId: string;
  merit: MeritSmsRow[];
  batchStudents: Student[];
}> = ({ testId, testTitle, batchId, merit, batchStudents }) => {
  const { profile, settings } = useAppData();
  const { tx } = useI18n();
  const { toast } = useToast();
  const [busy, setBusy] = useState<"merit" | "admit" | null>(null);
  void batchId;

  const queue = async (
    kind: "merit_list" | "admit_card",
    rows: Array<Record<string, unknown>>
  ) => {
    if (!rows.length) {
      return toast(
        tx(
          "No students with a mobile number were found.",
          "मोबाइल नंबर वाले विद्यार्थी नहीं मिले।"
        ),
        { tone: "error" }
      );
    }
    setBusy(kind === "merit_list" ? "merit" : "admit");
    let queued = 0;
    let already = 0;
    const failures: string[] = [];
    for (const row of rows) {
      const { error } = await sb.from("sms_queue").insert(row);
      if (!error) {
        queued++;
        if (row.dedupe_key)
          await sendQueuedSmsNowByDedupe(String(row.dedupe_key));
      }
      else if (error.code === "23505") already++;
      else failures.push(error.message);
    }
    setBusy(null);
    const parts: string[] = [];
    if (queued)
      parts.push(
        tx(
          `${queued} message(s) added to the SMS queue.`,
          `${queued} संदेश SMS कतार में डाल दिए गए हैं।`
        )
      );
    if (already)
      parts.push(
        tx(
          `${already} message(s) were already queued.`,
          `${already} संदेश पहले से कतार में हैं।`
        )
      );
    if (failures.length)
      parts.push(tx("Some messages failed: ", "कुछ संदेश नहीं जा सके: ") + failures[0]);
    toast(parts.join(" "), { tone: failures.length ? "error" : "success" });
  };

  const queueMerit = () => {
    const rows = merit
      .filter((r) => mobileOf(r.student).length === 10)
      .map((r) => {
        return {
          kind: "merit_list",
          student_id: r.student.id,
          mobile: mobileOf(r.student),
          message: renderSmsTemplate(settings, "merit_sms", {
            name: smsFirstName(r.student.name),
            naam: r.student.name,
            marks: r.total,
            percent: Math.round(r.pct),
            rank: r.rank,
            test: testTitle,
          }),
          dedupe_key: `merit:${testId}:${r.student.id}:${todayISO()}`,
          status: "pending",
          created_by: profile?.id || null,
        };
      });
    void queue("merit_list", rows);
  };

  const queueAdmit = () => {
    const rows = batchStudents
      .filter((s) => s.active && mobileOf(s).length === 10)
      .map((s) => {
        return {
          kind: "admit_card",
          student_id: s.id,
          mobile: mobileOf(s),
          message: renderSmsTemplate(settings, "admit_card_sms", {
            name: smsFirstName(s.name),
            naam: s.name,
            test: testTitle,
            class_name: s.class_name || "",
            admission_no: s.admission_no || "",
          }),
          dedupe_key: `admit:${testId}:${s.id}:${todayISO()}`,
          status: "pending",
          created_by: profile?.id || null,
        };
      });
    void queue("admit_card", rows);
  };

  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        disabled={busy !== null || merit.length === 0}
        onClick={queueMerit}
        title={testTitle}
      >
        <Send size={13} />
        {busy === "merit"
          ? tx("Queueing...", "कतार में डाल रहे हैं...")
          : tx("Queue Merit SMS", "मेधा सूची SMS भेजिए")}
      </Button>
      <Button
        size="sm"
        variant="secondary"
        disabled={busy !== null || batchStudents.length === 0}
        onClick={queueAdmit}
      >
        <Send size={13} />
        {busy === "admit"
          ? tx("Queueing...", "कतार में डाल रहे हैं...")
          : tx("Queue Admit Card SMS", "प्रवेश-पत्र SMS भेजिए")}
      </Button>
    </>
  );
};
