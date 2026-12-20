import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  BarChart3,
  CalendarClock,
  Download,
  MessageCircle,
  Pencil,
  Plus,
  Printer,
  Send,
} from "lucide-react";
import { sb } from "../../lib/supabase";
import { useAppData } from "../../lib/appContext";
import { useI18n } from "../../lib/i18n";
import { invalidateCache } from "../../lib/cache";
import { logActivity } from "../../lib/activity";
import {
  downloadFile,
  formatDate,
  formatINR,
  makeReceiptNo,
  monthISO,
  todayISO,
  toCSV,
  whatsappUrl,
} from "../../lib/utils";
import type { Student } from "../../lib/types";
import {
  renderSmsTemplate,
  renderTemplate,
  smsAmount,
  smsDate,
  smsFirstName,
  smsMobile,
  smsMonth,
} from "../../lib/templates";
import { queueTemplateSms } from "../../lib/smsBridge";
import {
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  SearchSelect,
  SectionHeader,
  Select,
  Sheet,
  StatusText,
  TableSkeleton,
  useToast,
} from "../ui/Primitives";

/*
 * Web system se, management ke adhikar ke saath:
 * - Sabhi kistein ek jagah (global Installments): jodna, jama
 *   (collect), maaf (waive), smaran SMS/WhatsApp (remind).
 *   Jama fees_payments me bhi darj hota hai taaki raseed/hisab
 *   ek rahe; amount_due jama rakam ke barabar rakha hai taaki
 *   purana bakaya dobara na badhe.
 * - Fees sangrah report (tithi-seema + bhugtan ka tareeka):
 *   kul sangrah sirf Admin ko — isliye ye panel sirf Admin ko.
 * - Parivaar samuh badalna (naam/abhibhavak/mobile/email/tippani).
 */

export interface FamilyGroup {
  id: string;
  name?: string | null;
  parent_name?: string | null;
  mobile?: string | null;
  email?: string | null;
  note?: string | null;
}

export const FamilyEditButton: React.FC<{
  family: FamilyGroup;
  onSaved: () => void | Promise<void>;
}> = ({ family, onSaved }) => {
  const { isManager } = useAppData();
  const { tx } = useI18n();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<FamilyGroup>(family);
  const [saving, setSaving] = useState(false);

  if (!isManager) return null;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name?.trim() && !form.parent_name?.trim()) {
      return toast(
        tx(
          "Please write the family name or the parent name.",
          "कृपया परिवार का नाम या अभिभावक का नाम लिखिए।"
        ),
        { tone: "error" }
      );
    }
    setSaving(true);
    try {
      const { error } = await sb
        .from("families")
        .update({
          name: form.name?.trim() || null,
          parent_name: form.parent_name?.trim() || null,
          mobile: form.mobile?.trim() || null,
          email: form.email?.trim() || null,
          note: form.note?.trim() || null,
        })
        .eq("id", family.id);
      if (error) throw error;
      toast(tx("Family details saved.", "परिवार की जानकारी सहेज दी गई है।"), {
        tone: "success",
      });
      setOpen(false);
      await onSaved();
    } catch (err) {
      toast(
        tx("Family details could not be saved: ", "परिवार की जानकारी सहेजी नहीं जा सकी: ") +
          (err instanceof Error ? err.message : String(err)),
        { tone: "error" }
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="secondary"
        onClick={() => {
          setForm(family);
          setOpen(true);
        }}
      >
        <Pencil size={13} /> {tx("Edit Family", "परिवार बदलिए")}
      </Button>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title={tx("Edit Family Group", "परिवार समूह बदलिए")}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              {tx("Cancel", "रद्द कीजिए")}
            </Button>
            <Button type="submit" form="family-edit-form" disabled={saving}>
              {saving ? tx("Saving...", "सहेज रहे हैं...") : tx("Save", "सहेजिए")}
            </Button>
          </>
        }
      >
        <form id="family-edit-form" onSubmit={save} className="space-y-3.5">
          <Field label={tx("Family Name", "परिवार का नाम")}>
            <Input
              value={form.name || ""}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder={tx("e.g. Kashyap family", "जैसे कश्यप परिवार")}
            />
          </Field>
          <Field label={tx("Parent Name", "अभिभावक का नाम")}>
            <Input
              value={form.parent_name || ""}
              onChange={(e) => setForm({ ...form, parent_name: e.target.value })}
            />
          </Field>
          <Field label={tx("Mobile Number", "मोबाइल नंबर")}>
            <Input
              value={form.mobile || ""}
              onChange={(e) => setForm({ ...form, mobile: e.target.value })}
              inputMode="numeric"
              className="font-mono tabular-nums"
            />
          </Field>
          <Field label={tx("Email (optional)", "ईमेल (चाहें तो)")}>
            <Input
              type="email"
              value={form.email || ""}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
            />
          </Field>
          <Field label={tx("Note (optional)", "टिप्पणी (चाहें तो)")}>
            <Input
              value={form.note || ""}
              onChange={(e) => setForm({ ...form, note: e.target.value })}
            />
          </Field>
        </form>
      </Sheet>
    </>
  );
};

/* ---------------- Global installments ---------------- */

interface Installment {
  id: string;
  student_id: string;
  amount: number;
  due_date: string;
  note?: string | null;
  paid_amount?: number | null;
  paid_on?: string | null;
  receipt_no?: string | null;
  status?: string | null;
}

const mobileOf = (s?: Student): string =>
  smsMobile(s?.father_mobile || s?.mother_mobile || s?.mobile);

export const GlobalInstallmentsPanel: React.FC = () => {
  const { students, batches, profile, isManager, settings } = useAppData();
  const { lang, tx } = useI18n();
  const hi = lang === "hi";
  const { toast } = useToast();
  const [rows, setRows] = useState<Installment[]>([]);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  const [filter, setFilter] = useState<"pending" | "all">("pending");
  const [addOpen, setAddOpen] = useState(false);
  const [addStudent, setAddStudent] = useState("");
  const [addAmount, setAddAmount] = useState("");
  const [addDate, setAddDate] = useState(todayISO());
  const [addNote, setAddNote] = useState("");
  const [payTarget, setPayTarget] = useState<Installment | null>(null);
  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState<"cash" | "upi" | "bank" | "other">("cash");
  const [busy, setBusy] = useState(false);

  const studentMap = useMemo(() => {
    const m = new Map<string, Student>();
    students.forEach((s) => m.set(s.id, s));
    return m;
  }, [students]);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await sb
      .from("fee_installments")
      .select("*")
      .is("deleted_at", null)
      .order("due_date", { ascending: true })
      .limit(1000);
    if (error) {
      setUnavailable(true);
      setRows([]);
    } else {
      setUnavailable(false);
      setRows((data as Installment[]) || []);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    if (isManager) void load();
  }, [isManager, load]);

  if (!isManager) return null;

  const remainingOf = (i: Installment) =>
    Math.max(0, Number(i.amount || 0) - Number(i.paid_amount || 0));
  const isPending = (i: Installment) =>
    i.status !== "waived" && remainingOf(i) > 0;
  const visible = rows.filter((i) => filter === "all" || isPending(i));
  const pendingCount = rows.filter(isPending).length;

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addStudent || Number(addAmount) <= 0 || !addDate) {
      return toast(
        tx(
          "Please choose a student and enter a valid amount and date.",
          "कृपया विद्यार्थी चुनिए और सही रकम व तारीख़ भरिए।"
        ),
        { tone: "error" }
      );
    }
    setBusy(true);
    try {
      const { error } = await sb.from("fee_installments").insert({
        student_id: addStudent,
        amount: Number(addAmount),
        due_date: addDate,
        note: addNote.trim() || null,
        paid_amount: 0,
        status: "pending",
      });
      if (error) throw error;
      toast(tx("Instalment added.", "किस्त जोड़ दी गई है।"), { tone: "success" });
      setAddOpen(false);
      setAddStudent("");
      setAddAmount("");
      setAddNote("");
      await load();
    } catch (err) {
      toast(
        tx("Instalment could not be added: ", "किस्त जोड़ी नहीं जा सकी: ") +
          (err instanceof Error ? err.message : String(err)),
        { tone: "error" }
      );
    } finally {
      setBusy(false);
    }
  };

  const collect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payTarget) return;
    const pay = Number(payAmount || 0);
    const remaining = remainingOf(payTarget);
    if (pay <= 0 || pay > remaining + 0.01) {
      return toast(
        tx(
          `Please enter an amount up to ${formatINR(remaining)}.`,
          `कृपया ${formatINR(remaining)} तक की रकम भरिए।`
        ),
        { tone: "error" }
      );
    }
    setBusy(true);
    try {
      const receiptNo = makeReceiptNo("INS");
      const { error: payErr } = await sb.from("fees_payments").insert({
        student_id: payTarget.student_id,
        month: (payTarget.due_date || todayISO()).slice(0, 7),
        amount_due: pay,
        amount_paid: pay,
        late_fee: 0,
        paid_on: todayISO(),
        method: payMethod,
        receipt_no: receiptNo,
        note: payTarget.note
          ? hi
            ? `किस्त: ${payTarget.note}`
            : `Instalment: ${payTarget.note}`
          : hi
            ? "किस्त जमा"
            : "Instalment payment",
        collected_by: profile?.id || null,
      });
      if (payErr) throw payErr;
      const { error } = await sb
        .from("fee_installments")
        .update({
          paid_amount: Number(payTarget.paid_amount || 0) + pay,
          paid_on: todayISO(),
          receipt_no: receiptNo,
        })
        .eq("id", payTarget.id);
      if (error) throw error;
      // Kist jama ka SMS (poora / aanshik) — kataar me na jaye to
      // bhi jama ka kaam nahi rukega.
      const stu = studentMap.get(payTarget.student_id);
      const balanceLeft = Math.max(0, remaining - pay);
      if (stu) {
        await queueTemplateSms(
          settings,
          balanceLeft > 0 ? "fees_partial_sms" : "fees_paid_sms",
          {
            kind: balanceLeft > 0 ? "fees_partial" : "fees_paid",
            mobile: stu.father_mobile || stu.mother_mobile || stu.mobile,
            studentId: stu.id,
            month: (payTarget.due_date || todayISO()).slice(0, 7),
            dedupeKey: `fees:${receiptNo}`,
            createdBy: profile?.id || null,
            values: {
              name: smsFirstName(stu.name),
              naam: stu.name,
              amount: smsAmount(pay),
              balance: smsAmount(balanceLeft),
              month: smsMonth((payTarget.due_date || todayISO()).slice(0, 7)),
              receipt_no: receiptNo,
              date: smsDate(todayISO()),
            },
          }
        );
      }
      invalidateCache("dash:");
      await logActivity({
        actor: profile,
        action: "payment",
        tableName: "fee_installments",
        recordId: payTarget.id,
        description: `Instalment collected ${formatINR(pay)} (${receiptNo})`,
      });
      toast(
        hi
          ? `किस्त जमा दर्ज हो गई — रसीद ${receiptNo}।`
          : `Instalment payment recorded — receipt ${receiptNo}.`,
        { tone: "success" }
      );
      setPayTarget(null);
      await load();
    } catch (err) {
      toast(
        tx("Instalment could not be collected: ", "किस्त जमा दर्ज नहीं हो सकी: ") +
          (err instanceof Error ? err.message : String(err)),
        { tone: "error" }
      );
    } finally {
      setBusy(false);
    }
  };

  const waive = async (inst: Installment) => {
    const name = studentMap.get(inst.student_id)?.name || "";
    if (
      !window.confirm(
        tx(
          `Waive the remaining ${formatINR(remainingOf(inst))} instalment of ${name}?`,
          `क्या ${name} की बाकी ${formatINR(remainingOf(inst))} किस्त माफ़ की जाए?`
        )
      )
    )
      return;
    const { error } = await sb
      .from("fee_installments")
      .update({ status: "waived" })
      .eq("id", inst.id);
    if (error) return toast(error.message, { tone: "error" });
    toast(tx("Instalment waived.", "किस्त माफ़ कर दी गई है।"), { tone: "success" });
    await load();
  };

  const remindSms = async (inst: Installment) => {
    const s = studentMap.get(inst.student_id);
    const mobile = mobileOf(s);
    if (mobile.length !== 10) {
      return toast(
        tx("No mobile number is recorded.", "मोबाइल नंबर दर्ज नहीं है।"),
        { tone: "error" }
      );
    }
    const { error } = await sb.from("sms_queue").insert({
      kind: "installment_reminder",
      student_id: inst.student_id,
      mobile,
      message: renderSmsTemplate(settings, "installment_reminder_sms", {
        name: smsFirstName(s?.name),
        naam: s?.name || "",
        amount: smsAmount(remainingOf(inst)),
        due: smsAmount(remainingOf(inst)),
        due_date: smsDate(inst.due_date),
        month: smsMonth((inst.due_date || todayISO()).slice(0, 7)),
      }),
      month: (inst.due_date || todayISO()).slice(0, 7),
      dedupe_key: `installment:${inst.id}:${todayISO()}`,
      status: "pending",
      created_by: profile?.id || null,
    });
    if (error) {
      return toast(
        error.code === "23505"
          ? tx("A reminder was already queued today.", "आज का स्मरण पहले से कतार में है।")
          : error.message,
        { tone: error.code === "23505" ? "success" : "error" }
      );
    }
    toast(tx("Reminder added to the SMS queue.", "स्मरण SMS कतार में डाल दिया गया है।"), {
      tone: "success",
    });
  };

  return (
    <Card>
      <SectionHeader
        title={tx("All Fee Instalments", "सभी फीस किस्तें")}
        subtitle={tx(
          "Every student's instalments in one place — collect, waive or remind.",
          "सभी विद्यार्थियों की किस्तें एक ही जगह — जमा कीजिए, माफ़ कीजिए या स्मरण भेजिए।"
        )}
        action={
          !unavailable ? (
            <Button size="sm" onClick={() => setAddOpen(true)}>
              <Plus size={14} /> {tx("Add Instalment", "किस्त जोड़िए")}
            </Button>
          ) : undefined
        }
      />
      {unavailable ? (
        <p className="text-sm text-amber-700 dark:text-amber-400">
          {tx(
            "Instalments are not available yet. Please ask the Admin to enable them.",
            "किस्त सुविधा अभी उपलब्ध नहीं है। कृपया Admin से इसे चालू करवाइए।"
          )}
        </p>
      ) : loading ? (
        <TableSkeleton rows={5} />
      ) : (
        <>
          <div className="flex items-center gap-2 mb-3">
            {(
              [
                ["pending", tx(`Pending (${pendingCount})`, `बाकी (${pendingCount})`)],
                ["all", tx("All", "सभी")],
              ] as Array<["pending" | "all", string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setFilter(id)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                  filter === id
                    ? "bg-navy-900 text-white dark:bg-gold-500 dark:text-navy-950"
                    : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {visible.length === 0 ? (
            <EmptyState
              icon={<CalendarClock size={20} />}
              title={
                filter === "pending"
                  ? tx("No pending instalments", "कोई बाकी किस्त नहीं है")
                  : tx("No instalments scheduled yet", "अभी कोई किस्त तय नहीं है")
              }
            />
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
              {visible.map((inst) => {
                const s = studentMap.get(inst.student_id);
                const rem = remainingOf(inst);
                const paid = rem <= 0 && inst.status !== "waived";
                const overdue = isPending(inst) && inst.due_date < todayISO();
                return (
                  <div
                    key={inst.id}
                    className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-medium text-slate-900 dark:text-white">
                          {s?.name || tx("Student", "विद्यार्थी")}
                        </span>
                        <StatusText
                          tone={
                            inst.status === "waived"
                              ? "neutral"
                              : paid
                                ? "success"
                                : overdue
                                  ? "danger"
                                  : "warning"
                          }
                        >
                          {inst.status === "waived"
                            ? tx("Waived", "माफ़")
                            : paid
                              ? tx("Paid", "जमा")
                              : overdue
                                ? tx("Overdue", "समय निकल गया")
                                : tx("Pending", "बाकी")}
                        </StatusText>
                      </div>
                      <div className="text-xs text-slate-500 tabular-nums mt-0.5">
                        {batches.find((b) => b.id === s?.batch_id)?.name || ""}
                        {hi ? " · देय तिथि " : " · Due "}
                        {formatDate(inst.due_date, lang)}
                        {hi ? " · कुल " : " · Total "}
                        {formatINR(inst.amount)}
                        {hi ? " · जमा " : " · Paid "}
                        {formatINR(inst.paid_amount || 0)}
                        {inst.note ? ` · ${inst.note}` : ""}
                        {inst.receipt_no ? ` · ${inst.receipt_no}` : ""}
                      </div>
                    </div>
                    {isPending(inst) && (
                      <div className="flex items-center gap-2 shrink-0 flex-wrap">
                        <span className="font-mono text-sm font-bold text-rose-700 dark:text-rose-400 tabular-nums">
                          {formatINR(rem)}
                        </span>
                        <Button
                          size="sm"
                          onClick={() => {
                            setPayTarget(inst);
                            setPayAmount(String(rem));
                          }}
                        >
                          {tx("Collect", "जमा कीजिए")}
                        </Button>
                        <Button size="sm" variant="secondary" onClick={() => waive(inst)}>
                          {tx("Waive", "माफ़ कीजिए")}
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => remindSms(inst)}
                        >
                          <Send size={13} /> {tx("Remind SMS", "SMS स्मरण")}
                        </Button>
                        {mobileOf(s).length === 10 && (
                          <a
                            href={whatsappUrl(
                              mobileOf(s),
                              renderTemplate(
                                settings,
                                hi
                                  ? "installment_reminder_whatsapp_hi"
                                  : "installment_reminder_whatsapp_en",
                                {
                                  name: s?.name || "",
                                  amount: formatINR(rem),
                                  due: formatINR(rem),
                                  due_date: formatDate(inst.due_date, lang),
                                  academy: hi
                                    ? "तथागत PSC Academy"
                                    : "Tathagata PSC Academy",
                                }
                              )
                            )}
                            target="_blank"
                            rel="noreferrer"
                            className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400"
                          >
                            <MessageCircle size={13} /> WhatsApp
                          </a>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      <Sheet
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title={tx("Add Instalment", "किस्त जोड़िए")}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setAddOpen(false)}>
              {tx("Cancel", "रद्द कीजिए")}
            </Button>
            <Button type="submit" form="inst-add-form" disabled={busy}>
              {busy ? tx("Saving...", "सहेज रहे हैं...") : tx("Save", "सहेजिए")}
            </Button>
          </>
        }
      >
        <form id="inst-add-form" onSubmit={add} className="space-y-3.5">
          <Field label={tx("Student", "विद्यार्थी")} required>
            <SearchSelect
              value={addStudent}
              onChange={setAddStudent}
              placeholder={tx("Type student name...", "विद्यार्थी का नाम लिखिए...")}
              options={students
                .filter((s) => s.active)
                .map((s) => ({
                  id: s.id,
                  label: s.name,
                  sub: batches.find((b) => b.id === s.batch_id)?.name,
                }))}
            />
          </Field>
          <Field label={tx("Amount (₹)", "रकम (₹)")} required>
            <Input
              type="number"
              min="1"
              required
              value={addAmount}
              onChange={(e) => setAddAmount(e.target.value)}
              className="font-mono tabular-nums"
            />
          </Field>
          <Field label={tx("Due Date", "देय तिथि")} required>
            <Input
              type="date"
              required
              value={addDate}
              onChange={(e) => setAddDate(e.target.value)}
              className="tabular-nums"
            />
          </Field>
          <Field label={tx("Note (optional)", "टिप्पणी (चाहें तो)")}>
            <Input value={addNote} onChange={(e) => setAddNote(e.target.value)} />
          </Field>
        </form>
      </Sheet>

      <Sheet
        open={!!payTarget}
        onClose={() => setPayTarget(null)}
        title={tx("Collect Instalment", "किस्त जमा कीजिए")}
        subtitle={
          payTarget
            ? `${studentMap.get(payTarget.student_id)?.name || ""} · ${tx("Remaining", "बाकी")} ${formatINR(remainingOf(payTarget))}`
            : undefined
        }
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setPayTarget(null)}>
              {tx("Cancel", "रद्द कीजिए")}
            </Button>
            <Button type="submit" form="inst-pay-form" disabled={busy}>
              {busy ? tx("Saving...", "सहेज रहे हैं...") : tx("Collect", "जमा कीजिए")}
            </Button>
          </>
        }
      >
        <form id="inst-pay-form" onSubmit={collect} className="space-y-3.5">
          <Field label={tx("Amount Received (₹)", "प्राप्त रकम (₹)")} required>
            <Input
              type="number"
              min="1"
              required
              value={payAmount}
              onChange={(e) => setPayAmount(e.target.value)}
              className="font-mono tabular-nums"
            />
          </Field>
          <Field label={tx("Payment Method", "भुगतान का तरीका")}>
            <Select
              value={payMethod}
              onChange={(e) => setPayMethod(e.target.value as typeof payMethod)}
            >
              <option value="cash">{tx("Cash", "नकद")}</option>
              <option value="upi">UPI</option>
              <option value="bank">{tx("Bank Transfer", "बैंक से")}</option>
              <option value="other">{tx("Other", "अन्य")}</option>
            </Select>
          </Field>
        </form>
      </Sheet>
    </Card>
  );
};

/* ---------------- Fee collection report (Admin only) ---------------- */

interface ReportPayment {
  id: string;
  student_id: string;
  month: string;
  amount_paid: number;
  method?: string | null;
  paid_on: string;
  receipt_no?: string | null;
}

export const FeeCollectionReportPanel: React.FC = () => {
  const { students, batches, isAdmin } = useAppData();
  const { lang, tx } = useI18n();
  const hi = lang === "hi";
  const [from, setFrom] = useState(() => `${monthISO(0)}-01`);
  const [to, setTo] = useState(todayISO());
  const [batchId, setBatchId] = useState("");
  const [method, setMethod] = useState("");
  const [rows, setRows] = useState<ReportPayment[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  const studentMap = useMemo(() => {
    const m = new Map<string, Student>();
    students.forEach((s) => m.set(s.id, s));
    return m;
  }, [students]);

  useEffect(() => {
    if (!isAdmin) return;
    let alive = true;
    setLoading(true);
    void (async () => {
      const all: ReportPayment[] = [];
      let failed = false;
      for (let start = 0; start < 20000; start += 1000) {
        const { data, error } = await sb
          .from("fees_payments")
          .select("id,student_id,month,amount_paid,method,paid_on,receipt_no")
          .gte("paid_on", from)
          .lte("paid_on", to)
          .is("deleted_at", null)
          .order("paid_on", { ascending: true })
          .range(start, start + 999);
        if (!alive) return;
        if (error) {
          failed = true;
          break;
        }
        const page = (data || []) as ReportPayment[];
        all.push(...page);
        if (page.length < 1000) break;
      }
      if (!alive) return;
      setLoadFailed(failed);
      setRows(failed ? [] : all);
      setLoading(false);
    })();
    return () => {
      alive = false;
    };
  }, [isAdmin, from, to]);

  // Kul sangrah sirf Admin ko — Principal ko ye panel dikhta hi nahi.
  const filtered = rows.filter((p) => {
    if (method && (p.method || "cash").toLowerCase() !== method) return false;
    if (batchId && studentMap.get(p.student_id)?.batch_id !== batchId) return false;
    return true;
  });
  const total = filtered.reduce((s, p) => s + Number(p.amount_paid || 0), 0);
  const byMethod = useMemo(() => {
    const m = new Map<string, { count: number; total: number }>();
    filtered.forEach((p) => {
      const k = (p.method || "cash").toLowerCase();
      const cur = m.get(k) || { count: 0, total: 0 };
      cur.count++;
      cur.total += Number(p.amount_paid || 0);
      m.set(k, cur);
    });
    return Array.from(m.entries()).sort((a, b) => b[1].total - a[1].total);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, batchId, method]);
  const byBatch = useMemo(() => {
    const m = new Map<string, { count: number; total: number }>();
    filtered.forEach((p) => {
      const bId = studentMap.get(p.student_id)?.batch_id || "";
      const name =
        batches.find((b) => b.id === bId)?.name || tx("No batch", "बैच नहीं है");
      const cur = m.get(name) || { count: 0, total: 0 };
      cur.count++;
      cur.total += Number(p.amount_paid || 0);
      m.set(name, cur);
    });
    return Array.from(m.entries()).sort((a, b) => b[1].total - a[1].total);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, batchId, method, students, batches]);

  if (!isAdmin) return null;


  const methodLabel = (m: string) =>
    m === "cash"
      ? tx("Cash", "नकद")
      : m === "upi"
        ? "UPI"
        : m === "bank"
          ? tx("Bank Transfer", "बैंक से")
          : tx("Other", "अन्य");

  const exportCsv = () =>
    downloadFile(
      `fee-collection-${from}-to-${to}.csv`,
      toCSV(
        filtered.map((p) => ({
          receipt_no: p.receipt_no || "",
          student: studentMap.get(p.student_id)?.name || "",
          batch:
            batches.find(
              (b) => b.id === studentMap.get(p.student_id)?.batch_id
            )?.name || "",
          month: p.month,
          amount_paid: p.amount_paid,
          method: p.method || "cash",
          paid_on: p.paid_on,
        }))
      )
    );

  return (
    <Card>
      <SectionHeader
        title={tx("Fee Collection Report", "फीस संग्रह रिपोर्ट")}
        subtitle={tx(
          "Collection by date range and payment method. Total collection is visible to the Admin only.",
          "तिथि-सीमा और भुगतान के तरीके के अनुसार संग्रह। कुल संग्रह केवल Admin को दिखता है।"
        )}
        action={
          <div className="flex items-center gap-2 no-print">
            <Button size="sm" variant="secondary" onClick={exportCsv}>
              <Download size={14} /> CSV
            </Button>
            <Button size="sm" variant="secondary" onClick={() => window.print()}>
              <Printer size={14} /> {tx("Print", "छापिए")}
            </Button>
          </div>
        }
      />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4 no-print">
        <Field label={tx("From Date", "कब से")}>
          <Input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className="tabular-nums"
          />
        </Field>
        <Field label={tx("To Date", "कब तक")}>
          <Input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className="tabular-nums"
          />
        </Field>
        <Field label={tx("Payment Method", "भुगतान का तरीका")}>
          <Select value={method} onChange={(e) => setMethod(e.target.value)}>
            <option value="">{tx("All Methods", "सभी तरीके")}</option>
            <option value="cash">{tx("Cash", "नकद")}</option>
            <option value="upi">UPI</option>
            <option value="bank">{tx("Bank Transfer", "बैंक से")}</option>
            <option value="other">{tx("Other", "अन्य")}</option>
          </Select>
        </Field>
        <Field label={tx("Batch", "बैच")}>
          <Select value={batchId} onChange={(e) => setBatchId(e.target.value)}>
            <option value="">{tx("All Batches", "सभी बैच")}</option>
            {batches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      {loadFailed ? (
        <p className="text-sm text-rose-700 dark:text-rose-400">
          {tx(
            "The report could not be loaded. Please try again.",
            "रिपोर्ट लोड नहीं हो सकी। कृपया फिर प्रयास कीजिए।"
          )}
        </p>
      ) : loading ? (
        <TableSkeleton rows={4} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<BarChart3 size={20} />}
          title={tx("No collections in this range", "इस सीमा में कोई संग्रह नहीं है")}
        />
      ) : (
        <div className="print-card space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-xl bg-navy-900 text-white dark:bg-gold-500 dark:text-navy-950">
              <div className="text-xs opacity-80">
                {tx("Total Collected", "कुल संग्रह")}
              </div>
              <div className="font-mono text-xl font-bold tabular-nums mt-1">
                {formatINR(total)}
              </div>
              <div className="text-[11px] opacity-80 tabular-nums">
                {hi ? `${filtered.length} रसीदें` : `${filtered.length} receipts`} ·{" "}
                {formatDate(from, lang)} – {formatDate(to, lang)}
              </div>
            </div>
            {byMethod.map(([m, v]) => (
              <div
                key={m}
                className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#0D1626] border border-slate-200 dark:border-[#1F2F47]"
              >
                <div className="text-xs text-slate-500">{methodLabel(m)}</div>
                <div className="font-mono text-lg font-bold text-slate-900 dark:text-white tabular-nums mt-1">
                  {formatINR(v.total)}
                </div>
                <div className="text-[11px] text-slate-500 tabular-nums">
                  {hi ? `${v.count} रसीदें` : `${v.count} receipts`}
                </div>
              </div>
            ))}
          </div>

          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-2">
              {tx("Batch-wise Collection", "बैच-वार संग्रह")}
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-[#1F2F47] text-left text-xs font-medium text-slate-500">
                    <th className="py-2 pr-3">{tx("Batch", "बैच")}</th>
                    <th className="py-2 px-3 text-right">{tx("Receipts", "रसीदें")}</th>
                    <th className="py-2 pl-3 text-right">{tx("Collected", "संग्रह")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#1A2940]">
                  {byBatch.map(([name, v]) => (
                    <tr key={name}>
                      <td className="py-2.5 pr-3 font-medium text-slate-900 dark:text-white">
                        {name}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-500">
                        {v.count}
                      </td>
                      <td className="py-2.5 pl-3 text-right font-mono font-semibold tabular-nums">
                        {formatINR(v.total)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </Card>
  );
};
