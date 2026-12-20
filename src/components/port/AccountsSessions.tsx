import React, { useState } from "react";
import { CalendarRange, CheckCircle2, Plus } from "lucide-react";
import { sb } from "../../lib/supabase";
import { useAppData } from "../../lib/appContext";
import { useI18n } from "../../lib/i18n";
import { logActivity } from "../../lib/activity";
import { formatDate } from "../../lib/utils";
import {
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  SectionHeader,
  Sheet,
  StatusText,
  useToast,
} from "../ui/Primitives";

/*
 * Web system se: satra (Sessions) suchi, dekhne ke liye badalna,
 * chalu satra tay karna aur naya satra banana.
 * Adhikar: suchi/dekhna Admin+Principal; naya satra aur chalu
 * satra badalna sirf Admin (database RLS bhi wahi hai).
 * "Dekhiye" Accounts ke hisab ko us satra par le jata hai —
 * chalu satra usse nahi badalta.
 */

export const SessionsPanel: React.FC<{
  selectedSessionId: string;
  onSelectSession: (id: string) => void;
}> = ({ selectedSessionId, onSelectSession }) => {
  const { sessions, profile, isAdmin, isManager, refreshCore } = useAppData();
  const { lang, tx } = useI18n();
  const { toast } = useToast();
  const [form, setForm] = useState<{
    name: string;
    start_date: string;
    end_date: string;
    is_current: boolean;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  if (!isManager) return null;

  const current = sessions.find((s) => s.is_current) || sessions[0];
  const viewingId = selectedSessionId || current?.id || "";

  const setCurrent = async (id: string, name: string) => {
    if (!isAdmin || busy) return;
    if (
      !window.confirm(
        tx(
          `Make session ${name} the current session?`,
          `क्या सत्र ${name} को चालू सत्र बनाया जाए?`
        )
      )
    )
      return;
    setBusy(true);
    try {
      const { error: clearErr } = await sb
        .from("sessions")
        .update({ is_current: false })
        .neq("id", id);
      if (clearErr) throw clearErr;
      const { error } = await sb
        .from("sessions")
        .update({ is_current: true })
        .eq("id", id);
      if (error) throw error;
      await logActivity({
        actor: profile,
        action: "update",
        tableName: "sessions",
        recordId: id,
        description: `Current session set to ${name}`,
      });
      toast(
        tx(`Session ${name} is now the current session.`, `सत्र ${name} अब चालू सत्र है।`),
        { tone: "success" }
      );
      onSelectSession(id);
      await refreshCore(true);
    } catch (err) {
      toast(
        tx("Current session could not be changed: ", "चालू सत्र बदला नहीं जा सका: ") +
          (err instanceof Error ? err.message : String(err)),
        { tone: "error" }
      );
    } finally {
      setBusy(false);
    }
  };

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form || !isAdmin) return;
    if (!form.name.trim() || !form.start_date || !form.end_date) {
      return toast(
        tx(
          "Please write the session name and both dates.",
          "कृपया सत्र का नाम और दोनों तारीख़ें लिखिए।"
        ),
        { tone: "error" }
      );
    }
    if (form.end_date < form.start_date) {
      return toast(
        tx(
          "The end date cannot be before the start date.",
          "समाप्ति तारीख़ आरंभ तारीख़ से पहले नहीं हो सकती।"
        ),
        { tone: "error" }
      );
    }
    if (sessions.some((s) => s.name.trim() === form.name.trim())) {
      return toast(
        tx("A session with this name already exists.", "इस नाम का सत्र पहले से है।"),
        { tone: "error" }
      );
    }
    setBusy(true);
    try {
      if (form.is_current) {
        const { error: clearErr } = await sb
          .from("sessions")
          .update({ is_current: false })
          .eq("is_current", true);
        if (clearErr) throw clearErr;
      }
      const { data, error } = await sb
        .from("sessions")
        .insert({
          name: form.name.trim(),
          start_date: form.start_date,
          end_date: form.end_date,
          is_current: form.is_current,
          active: true,
        })
        .select("id")
        .single();
      if (error) throw error;
      await logActivity({
        actor: profile,
        action: "create",
        tableName: "sessions",
        recordId: data?.id,
        description: `Academic session created: ${form.name.trim()}`,
      });
      toast(tx("Academic session created.", "शैक्षणिक सत्र बना दिया गया है।"), {
        tone: "success",
      });
      setForm(null);
      await refreshCore(true);
      if (data?.id) onSelectSession(data.id as string);
    } catch (err) {
      toast(
        tx("Session could not be created: ", "सत्र बनाया नहीं जा सका: ") +
          (err instanceof Error ? err.message : String(err)),
        { tone: "error" }
      );
    } finally {
      setBusy(false);
    }
  };

  const year = new Date().getFullYear();

  return (
    <Card>
      <SectionHeader
        title={tx("Academic Sessions", "शैक्षणिक सत्र")}
        subtitle={tx(
          "View accounts of any session. Creating a session and setting the current session are for the Admin only.",
          "किसी भी सत्र का हिसाब देखिए। नया सत्र बनाना और चालू सत्र तय करना केवल Admin का काम है।"
        )}
        action={
          isAdmin ? (
            <Button
              size="sm"
              onClick={() =>
                setForm({
                  name: `${year}-${String(year + 1).slice(-2)}`,
                  start_date: `${year}-04-01`,
                  end_date: `${year + 1}-03-31`,
                  is_current: false,
                })
              }
            >
              <Plus size={14} /> {tx("New Session", "नया सत्र")}
            </Button>
          ) : undefined
        }
      />
      {sessions.length === 0 ? (
        <EmptyState
          icon={<CalendarRange size={20} />}
          title={tx("No academic sessions yet", "अभी कोई शैक्षणिक सत्र नहीं है")}
        />
      ) : (
        <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
          {sessions.map((s) => (
            <div
              key={s.id}
              className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
            >
              <div>
                <div className="text-sm font-medium text-slate-900 dark:text-white flex items-center gap-2 flex-wrap">
                  {tx("Session", "सत्र")} {s.name}
                  {s.is_current && (
                    <StatusText tone="success">
                      {tx("Current Session", "चालू सत्र")}
                    </StatusText>
                  )}
                  {viewingId === s.id && !s.is_current && (
                    <StatusText tone="gold">{tx("Viewing", "देख रहे हैं")}</StatusText>
                  )}
                </div>
                <div className="text-xs text-slate-500 tabular-nums mt-0.5">
                  {formatDate(s.start_date, lang)} – {formatDate(s.end_date, lang)}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Button
                  size="sm"
                  variant={viewingId === s.id ? "primary" : "secondary"}
                  onClick={() => onSelectSession(s.id)}
                >
                  {viewingId === s.id && <CheckCircle2 size={13} />}
                  {tx("View", "देखिए")}
                </Button>
                {isAdmin && !s.is_current && (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => setCurrent(s.id, s.name)}
                  >
                    {tx("Set as Current", "चालू सत्र बनाइए")}
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <Sheet
        open={!!form}
        onClose={() => setForm(null)}
        title={tx("Create Academic Session", "नया शैक्षणिक सत्र बनाइए")}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setForm(null)}>
              {tx("Cancel", "रद्द कीजिए")}
            </Button>
            <Button type="submit" form="session-form" disabled={busy}>
              {busy ? tx("Saving...", "सहेज रहे हैं...") : tx("Create", "बनाइए")}
            </Button>
          </>
        }
      >
        {form && (
          <form id="session-form" onSubmit={create} className="space-y-3.5">
            <Field label={tx("Session Name", "सत्र का नाम")} required>
              <Input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="2026-27"
              />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label={tx("Start Date", "आरंभ तारीख़")} required>
                <Input
                  type="date"
                  required
                  value={form.start_date}
                  onChange={(e) => setForm({ ...form, start_date: e.target.value })}
                  className="tabular-nums"
                />
              </Field>
              <Field label={tx("End Date", "समाप्ति तारीख़")} required>
                <Input
                  type="date"
                  required
                  value={form.end_date}
                  onChange={(e) => setForm({ ...form, end_date: e.target.value })}
                  className="tabular-nums"
                />
              </Field>
            </div>
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={form.is_current}
                onChange={(e) => setForm({ ...form, is_current: e.target.checked })}
              />
              {tx("Make this the current session", "इसे चालू सत्र बनाइए")}
            </label>
          </form>
        )}
      </Sheet>
    </Card>
  );
};
