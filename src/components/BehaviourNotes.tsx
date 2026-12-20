import React, { useCallback, useEffect, useState } from "react";
import { Eye, EyeOff, NotebookPen, Pencil, Plus, Send, Trash2 } from "lucide-react";
import { sb } from "../lib/supabase";
import { useAppData } from "../lib/appContext";
import { useI18n } from "../lib/i18n";
import { logActivity } from "../lib/activity";
import type { Student } from "../lib/types";
import { formatDate, todayISO } from "../lib/utils";
import { queueSmsBatch } from "../lib/smsBridge";
import { renderSmsTemplate, smsFirstName, smsMobile } from "../lib/templates";
import {
  Button,
  Field,
  Input,
  Select,
  StatusText,
  Textarea,
  useToast,
} from "./ui/Primitives";

/**
 * व्यवहार टिप्पणी — विद्यार्थी प्रोफ़ाइल में (schema_behaviour_notes.sql)।
 * तारीख़ + प्रकार (अच्छी बात / सुधार की बात) + लिखने वाले का नाम +
 * अभिभावक को दिखे या न दिखे (show_to_parent)।
 * अधिकार: Manager (Admin/Principal) सब विद्यार्थियों की; शिक्षक सिर्फ़
 * अपने tick किए बैच के विद्यार्थी की — यही नियम RLS (can_note_student)
 * में भी है, इसलिए पर्दे पर छिपाना सिर्फ़ सुविधा है, असली रोक RLS है।
 * बदलना/हटाना (soft delete): Manager सबकी, शिक्षक सिर्फ़ अपनी लिखी।
 * Migration न चला हो तो खंड में सूचना आएगी, बाकी प्रोफ़ाइल चलेगी।
 */

export type BehaviourKind = "good" | "bad";

export interface BehaviourNote {
  id: string;
  student_id: string;
  note_date: string;
  kind: BehaviourKind;
  note: string;
  show_to_parent: boolean;
  created_by?: string | null;
  deleted_at?: string | null;
  created_at?: string;
  updated_at?: string;
}

const isMissingTableError = (
  error: { code?: string; message?: string } | null | undefined
): boolean =>
  !!error &&
  (error.code === "42P01" ||
    error.code === "PGRST205" ||
    /does not exist|schema cache|could not find the table/i.test(
      error.message || ""
    ));

export const BehaviourNotes: React.FC<{ student: Student }> = ({ student }) => {
  const { profile, isManager, canAccessBatch, settings } = useAppData();
  const { lang } = useI18n();
  const hi = lang === "hi";
  const { toast } = useToast();

  const canUse =
    isManager ||
    (profile?.role === "teacher" && canAccessBatch(student.batch_id));

  const [notes, setNotes] = useState<BehaviourNote[]>([]);
  const [authorNames, setAuthorNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [tableMissing, setTableMissing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [noteDate, setNoteDate] = useState(todayISO());
  const [kind, setKind] = useState<BehaviourKind>("good");
  const [noteText, setNoteText] = useState("");
  const [showToParent, setShowToParent] = useState(true);
  const [smsOnSave, setSmsOnSave] = useState(false);
  const [saving, setSaving] = useState(false);
  const [smsBusyId, setSmsBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!canUse) return;
    setLoading(true);
    setLoadError(null);
    const { data, error } = await sb
      .from("student_behaviour_notes")
      .select("*")
      .eq("student_id", student.id)
      .is("deleted_at", null)
      .order("note_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) {
      if (isMissingTableError(error)) setTableMissing(true);
      else setLoadError(error.message);
      setLoading(false);
      return;
    }
    setTableMissing(false);
    const rows = (data as BehaviourNote[]) || [];
    setNotes(rows);

    // लिखने वालों के नाम — Manager को सबके मिलेंगे; शिक्षक को RLS के
    // कारण सिर्फ़ अपना नाम मिलेगा, बाकी जगह "अकादमी" लिखा आएगा।
    const ids = Array.from(
      new Set(rows.map((r) => r.created_by).filter(Boolean) as string[])
    );
    if (ids.length) {
      const { data: profiles } = await sb
        .from("profiles")
        .select("id,name")
        .in("id", ids);
      const map: Record<string, string> = {};
      for (const p of (profiles || []) as Array<{ id: string; name: string }>) {
        map[p.id] = p.name;
      }
      if (profile?.id && profile.name) map[profile.id] = profile.name;
      setAuthorNames(map);
    }
    setLoading(false);
  }, [canUse, student.id, profile?.id, profile?.name]);

  useEffect(() => {
    setFormOpen(false);
    setEditingId(null);
    setNoteText("");
    load();
  }, [load]);

  if (!canUse) return null;

  const kindLabel = (k: BehaviourKind): string =>
    k === "good"
      ? hi
        ? "अच्छी बात"
        : "Good"
      : hi
        ? "सुधार की बात"
        : "Needs improvement";

  const authorOf = (n: BehaviourNote): string => {
    if (n.created_by && authorNames[n.created_by])
      return authorNames[n.created_by];
    if (n.created_by && n.created_by === profile?.id)
      return profile?.name || (hi ? "आप" : "You");
    return hi ? "अकादमी" : "Academy";
  };

  const canEdit = (n: BehaviourNote): boolean =>
    isManager || (!!profile?.id && n.created_by === profile.id);

  const openAdd = () => {
    setEditingId(null);
    setNoteDate(todayISO());
    setKind("good");
    setNoteText("");
    setShowToParent(true);
    setSmsOnSave(false);
    setFormOpen(true);
  };

  const openEdit = (n: BehaviourNote) => {
    setEditingId(n.id);
    setNoteDate(n.note_date);
    setKind(n.kind);
    setNoteText(n.note);
    setShowToParent(n.show_to_parent);
    setSmsOnSave(false);
    setFormOpen(true);
  };

  /**
   * Abhibhavak ko SMS. Bhejne par tippani abhibhavak ko dikhne
   * lagegi (show_to_parent), taaki SMS ke baad portal par dikhe.
   * Ek tippani ka ek din me ek hi sandesh (dedupe).
   */
  const sendSms = async (n: BehaviourNote): Promise<boolean> => {
    const mobile = smsMobile(
      student.father_mobile || student.mother_mobile || student.mobile
    );
    if (mobile.length !== 10) {
      toast(
        hi
          ? "अभिभावक का मोबाइल नंबर दर्ज नहीं है, इसलिए SMS नहीं भेजा जा सका।"
          : "The parent mobile number is not recorded, so the SMS could not be sent.",
        { tone: "error" }
      );
      return false;
    }
    if (!n.show_to_parent) {
      const { error } = await sb
        .from("student_behaviour_notes")
        .update({ show_to_parent: true, updated_at: new Date().toISOString() })
        .eq("id", n.id);
      if (error) {
        toast(error.message, { tone: "error" });
        return false;
      }
      setNotes((rows) =>
        rows.map((r) => (r.id === n.id ? { ...r, show_to_parent: true } : r))
      );
    }
    const message = renderSmsTemplate(settings, "behaviour_sms", {
      name: smsFirstName(student.name),
      naam: student.name,
      kind: n.kind === "good" ? "अच्छी बात" : "सुधार की बात",
      date: formatDate(n.note_date, "hi"),
      note: n.note,
    });
    const tally = await queueSmsBatch([
      {
        kind: "behaviour_note",
        mobile,
        message,
        studentId: student.id,
        dedupeKey: `behaviour:${n.id}:${todayISO()}`,
        createdBy: profile?.id || null,
      },
    ]);
    if (tally.queued > 0 || tally.already > 0) {
      toast(
        tally.already > 0
          ? hi
            ? "यह संदेश आज पहले से SMS कतार में है।"
            : "This message is already in today's SMS queue."
          : hi
            ? "अभिभावक को SMS कतार में डाल दिया गया है।"
            : "SMS to the parent has been added to the queue.",
        { tone: "success" }
      );
      return true;
    }
    toast(
      hi ? "SMS नहीं भेजा जा सका।" : "SMS could not be sent.",
      { tone: "error" }
    );
    return false;
  };

  const save = async () => {
    const text = noteText.trim();
    if (!text || saving) return;
    if (!profile?.id) {
      toast(hi ? "पहले लॉगिन कीजिए।" : "Please sign in first.", {
        tone: "error",
      });
      return;
    }
    setSaving(true);
    const payload = {
      note_date: noteDate || todayISO(),
      kind,
      note: text,
      // SMS chunne par tippani abhibhavak ko dikhna zaroori hai.
      show_to_parent: smsOnSave ? true : showToParent,
      updated_at: new Date().toISOString(),
    };
    const { data, error } = editingId
      ? await sb
          .from("student_behaviour_notes")
          .update(payload)
          .eq("id", editingId)
          .select("*")
          .single()
      : await sb
          .from("student_behaviour_notes")
          .insert({ ...payload, student_id: student.id, created_by: profile.id })
          .select("*")
          .single();
    setSaving(false);
    if (error) {
      if (isMissingTableError(error)) setTableMissing(true);
      toast(
        hi
          ? `टिप्पणी सहेजी नहीं जा सकी: ${error.message}`
          : `Could not save the note: ${error.message}`,
        { tone: "error" }
      );
      return;
    }
    toast(
      hi ? "व्यवहार टिप्पणी सहेज ली गई।" : "Behaviour note saved.",
      { tone: "success" }
    );
    void logActivity({
      actor: profile,
      action: editingId ? "update" : "create",
      tableName: "student_behaviour_notes",
      recordId: (data as BehaviourNote)?.id || editingId,
      description: `${editingId ? "Updated" : "Added"} behaviour note (${kind}) for ${student.name}`,
    });
    setFormOpen(false);
    setEditingId(null);
    setNoteText("");
    const saved = data as BehaviourNote | null;
    if (smsOnSave && saved?.id) {
      // Tippani sahj gayi hai; SMS na ja sake to bhi tippani rahegi.
      await sendSms({ ...saved, show_to_parent: true });
    }
    setSmsOnSave(false);
    await load();
  };

  const remove = async (n: BehaviourNote) => {
    const ok = window.confirm(
      hi
        ? "यह टिप्पणी हटा दी जाए?"
        : "Remove this behaviour note?"
    );
    if (!ok) return;
    const { error } = await sb
      .from("student_behaviour_notes")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", n.id);
    if (error) {
      toast(
        hi
          ? `टिप्पणी हटाई नहीं जा सकी: ${error.message}`
          : `Could not remove the note: ${error.message}`,
        { tone: "error" }
      );
      return;
    }
    toast(hi ? "टिप्पणी हटा दी गई।" : "Note removed.", {
      tone: "success",
      undoLabel: hi ? "वापस लीजिए" : "Undo",
      onUndo: async () => {
        const { error: undoError } = await sb
          .from("student_behaviour_notes")
          .update({ deleted_at: null })
          .eq("id", n.id);
        if (undoError) {
          toast(undoError.message, { tone: "error" });
          return;
        }
        toast(hi ? "टिप्पणी वापस आ गई है।" : "Note restored.", {
          tone: "success",
        });
        await load();
      },
    });
    void logActivity({
      actor: profile,
      action: "delete",
      tableName: "student_behaviour_notes",
      recordId: n.id,
      description: `Removed behaviour note for ${student.name}`,
    });
    await load();
  };

  return (
    <div>
      <div className="flex items-center justify-between gap-2 mb-2">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white inline-flex items-center gap-1.5">
          <NotebookPen size={14} />{" "}
          {hi ? "व्यवहार टिप्पणी" : "Behaviour Notes"}
        </h3>
        {!tableMissing && (
          <Button variant="secondary" size="sm" onClick={openAdd}>
            <Plus size={13} /> {hi ? "टिप्पणी जोड़िए" : "Add Note"}
          </Button>
        )}
      </div>

      {tableMissing ? (
        <p className="text-sm text-amber-700 dark:text-amber-400">
          {hi
            ? "यह हिस्सा अभी चालू नहीं है।"
            : "This section is not active yet."}
        </p>
      ) : loadError ? (
        <p className="text-sm text-rose-700 dark:text-rose-400">
          {hi
            ? `टिप्पणियाँ नहीं आ सकीं: ${loadError}`
            : `Could not load notes: ${loadError}`}
        </p>
      ) : (
        <>
          {formOpen && (
            <div className="space-y-3 mb-3 p-3 rounded-xl border border-slate-200 dark:border-[#1F2F47] bg-slate-50 dark:bg-[#0D1626]">
              <div className="grid grid-cols-2 gap-3">
                <Field label={hi ? "तारीख़" : "Date"} required>
                  <Input
                    type="date"
                    max={todayISO()}
                    value={noteDate}
                    onChange={(e) => setNoteDate(e.target.value || todayISO())}
                  />
                </Field>
                <Field label={hi ? "प्रकार" : "Type"} required>
                  <Select
                    value={kind}
                    onChange={(e) => {
                      const k = e.target.value as BehaviourKind;
                      setKind(k);
                      // Sudhar ki baat abhibhavak ko apne aap na dikhe
                      if (!editingId) setShowToParent(k === "good");
                    }}
                  >
                    <option value="good">{kindLabel("good")}</option>
                    <option value="bad">{kindLabel("bad")}</option>
                  </Select>
                </Field>
              </div>
              <Field label={hi ? "टिप्पणी" : "Note"} required>
                <Textarea
                  value={noteText}
                  onChange={(e) => setNoteText(e.target.value)}
                  placeholder={
                    hi
                      ? "जैसे आज गृहकार्य समय पर पूरा किया"
                      : "e.g. Completed homework on time today"
                  }
                />
              </Field>
              <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  className="w-4 h-4 accent-emerald-700"
                  checked={showToParent}
                  onChange={(e) => setShowToParent(e.target.checked)}
                />
                {hi
                  ? "अभिभावक को दिखाइए (पोर्टल और अभिभावक लिंक पर)"
                  : "Show to parent (portal and parent link)"}
              </label>
              <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  className="w-4 h-4 accent-emerald-700"
                  checked={smsOnSave}
                  onChange={(e) => {
                    setSmsOnSave(e.target.checked);
                    if (e.target.checked) setShowToParent(true);
                  }}
                />
                {hi
                  ? "सहेजने पर अभिभावक को SMS भेजिए"
                  : "Send SMS to the parent on save"}
              </label>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={save} disabled={saving || !noteText.trim()}>
                  {saving
                    ? hi
                      ? "सहेज रहे हैं…"
                      : "Saving…"
                    : editingId
                      ? hi
                        ? "बदलाव सहेजिए"
                        : "Save Changes"
                      : hi
                        ? "टिप्पणी सहेजिए"
                        : "Save Note"}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setFormOpen(false);
                    setEditingId(null);
                  }}
                >
                  {hi ? "रद्द कीजिए" : "Cancel"}
                </Button>
              </div>
            </div>
          )}

          {loading ? (
            <p className="text-sm text-slate-500">…</p>
          ) : notes.length === 0 ? (
            <p className="text-sm text-slate-500">
              {hi
                ? "अभी कोई व्यवहार टिप्पणी दर्ज नहीं है।"
                : "No behaviour notes recorded yet."}
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
              {notes.map((n) => (
                <div key={n.id} className="py-2.5 text-sm">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <StatusText tone={n.kind === "good" ? "success" : "warning"}>
                          {kindLabel(n.kind)}
                        </StatusText>
                        <span className="text-xs text-slate-500 tabular-nums">
                          {formatDate(n.note_date, lang)}
                        </span>
                        <span className="text-xs text-slate-500">
                          {hi ? "लिखा:" : "By"} {authorOf(n)}
                        </span>
                        <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                          {n.show_to_parent ? <Eye size={12} /> : <EyeOff size={12} />}
                          {n.show_to_parent
                            ? hi
                              ? "अभिभावक को दिखेगी"
                              : "Visible to parent"
                            : hi
                              ? "अभिभावक को नहीं दिखेगी"
                              : "Hidden from parent"}
                        </span>
                      </div>
                      <p className="text-slate-900 dark:text-white mt-0.5 break-words whitespace-pre-wrap">
                        {n.note}
                      </p>
                    </div>
                    {canEdit(n) && (
                      <div className="flex shrink-0 gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={smsBusyId === n.id}
                          aria-label={
                            hi ? "अभिभावक को SMS भेजिए" : "Send SMS to parent"
                          }
                          title={
                            hi ? "अभिभावक को SMS भेजिए" : "Send SMS to parent"
                          }
                          onClick={async () => {
                            setSmsBusyId(n.id);
                            try {
                              await sendSms(n);
                            } finally {
                              setSmsBusyId(null);
                            }
                          }}
                        >
                          <Send size={13} />
                          <span className="hidden sm:inline">
                            {hi ? "SMS भेजिए" : "SMS"}
                          </span>
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={hi ? "बदलें" : "Edit"}
                          onClick={() => openEdit(n)}
                        >
                          <Pencil size={13} />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={hi ? "हटाएँ" : "Delete"}
                          onClick={() => remove(n)}
                        >
                          <Trash2 size={13} />
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default BehaviourNotes;
