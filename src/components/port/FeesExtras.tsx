import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BarChart3,
  CalendarClock,
  Download,
  MessageCircle,
  Pencil,
  Plus,
  Printer,
  Send,
  Share2,
  Trash2,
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
  formatMonthLabel,
  makeReceiptNo,
  monthISO,
  todayISO,
  toCSV,
  whatsappUrl,
} from "../../lib/utils";
import type { FeePayment, Student } from "../../lib/types";
import {
  addMonthsYM,
  feeDueForMonth,
  loadAllBatchChanges,
  loadAllGaps,
  paymentExtraOf,
  previousBalanceLedger,
} from "../../lib/gapFees";
import {
  downloadElementImage,
  shareElementImage,
} from "../../lib/docImage";
import {
  renderSmsTemplate,
  renderTemplate,
  smsAmount,
  smsDate,
  smsFirstName,
  smsMobile,
  smsMonth,
} from "../../lib/templates";
import { queueTemplateSms, sendQueuedSmsNowByDedupe } from "../../lib/smsBridge";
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

const statusSuffix = (s: Student | undefined, hi: boolean): string =>
  !s || s.active
    ? ""
    : s.left_reason && /alumni|पूर्व|pass/i.test(s.left_reason)
      ? hi
        ? " (पूर्व विद्यार्थी)"
        : " (Alumni)"
      : hi
        ? " (बंद)"
        : " (Inactive)";

// Mahine jodkar tithi (31 taareekh chhote mahine me antim din)
const addMonthsToDate = (iso: string, n: number): string => {
  const [y, m, d] = iso.split("-").map(Number);
  const target = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)
  ).getUTCDate();
  return `${target.getUTCFullYear()}-${String(target.getUTCMonth() + 1).padStart(2, "0")}-${String(Math.min(d || 1, last)).padStart(2, "0")}`;
};

export const GlobalInstallmentsPanel: React.FC = () => {
  const { students, batches, profile, isAdmin, isManager, settings } = useAppData();
  const { lang, tx } = useI18n();
  const hi = lang === "hi";
  const { toast } = useToast();
  const [rows, setRows] = useState<Installment[]>([]);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  const [filter, setFilter] = useState<"pending" | "all" | "paid" | "waived">("pending");
  const [addOpen, setAddOpen] = useState(false);
  const [addStudent, setAddStudent] = useState("");
  const [addAmount, setAddAmount] = useState("");
  const [addDate, setAddDate] = useState(todayISO());
  const [addNote, setAddNote] = useState("");
  const [planMode, setPlanMode] = useState(false);
  const [planTotal, setPlanTotal] = useState("");
  const [planCount, setPlanCount] = useState("3");
  const [editTarget, setEditTarget] = useState<Installment | null>(null);
  const [editAmount, setEditAmount] = useState("");
  const [editDate, setEditDate] = useState(todayISO());
  const [editNote, setEditNote] = useState("");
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
  const visible = rows.filter((i) =>
    filter === "all"
      ? true
      : filter === "pending"
        ? isPending(i)
        : filter === "waived"
          ? i.status === "waived"
          : i.status !== "waived" && remainingOf(i) <= 0
  );
  const pendingCount = rows.filter(isPending).length;

  // Kist yojana: kul rakam ÷ N kistein, har mahine ek tithi par.
  const planRows = useMemo(() => {
    const total = Number(planTotal || 0);
    const n = Math.max(1, Math.min(24, Number(planCount || 1)));
    if (!(total > 0) || !addDate) return [];
    const each = Math.round((total / n) * 100) / 100;
    return Array.from({ length: n }, (_, i) => ({
      amount:
        i === n - 1
          ? Math.round((total - each * (n - 1)) * 100) / 100
          : each,
      due_date: addMonthsToDate(addDate, i),
    }));
  }, [planTotal, planCount, addDate]);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (planMode) {
      if (!addStudent || planRows.length === 0) {
        return toast(
          tx(
            "Please choose a student and enter the total amount, number of instalments and first date.",
            "कृपया विद्यार्थी चुनिए और कुल रकम, किस्तों की संख्या व पहली तिथि भरिए।"
          ),
          { tone: "error" }
        );
      }
      setBusy(true);
      try {
        const { error } = await sb.from("fee_installments").insert(
          planRows.map((r, i) => ({
            student_id: addStudent,
            amount: r.amount,
            due_date: r.due_date,
            note:
              addNote.trim() ||
              (hi
                ? `किस्त योजना (${i + 1}/${planRows.length})`
                : `Instalment plan (${i + 1}/${planRows.length})`),
            paid_amount: 0,
            status: "pending",
          }))
        );
        if (error) throw error;
        toast(
          tx(
            `${planRows.length} instalments added.`,
            `${planRows.length} किस्तें जोड़ दी गई हैं।`
          ),
          { tone: "success" }
        );
        setAddOpen(false);
        setAddStudent("");
        setPlanTotal("");
        setAddNote("");
        await load();
      } catch (err) {
        toast(
          tx("Instalment plan could not be added: ", "किस्त योजना नहीं जोड़ी जा सकी: ") +
            (err instanceof Error ? err.message : String(err)),
          { tone: "error" }
        );
      } finally {
        setBusy(false);
      }
      return;
    }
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

  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    if (Number(editAmount) <= 0 || !editDate) {
      return toast(
        tx("Please enter a valid amount and date.", "कृपया सही रकम और तिथि भरिए।"),
        { tone: "error" }
      );
    }
    setBusy(true);
    try {
      const { error } = await sb
        .from("fee_installments")
        .update({
          amount: Number(editAmount),
          due_date: editDate,
          note: editNote.trim() || null,
        })
        .eq("id", editTarget.id);
      if (error) throw error;
      await logActivity({
        actor: profile,
        action: "update",
        tableName: "fee_installments",
        recordId: editTarget.id,
        description: `Instalment edited: ${formatINR(Number(editAmount))} due ${editDate}`,
        beforeData: {
          amount: editTarget.amount,
          due_date: editTarget.due_date,
          note: editTarget.note ?? null,
        },
        afterData: {
          amount: Number(editAmount),
          due_date: editDate,
          note: editNote.trim() || null,
        },
      });
      toast(tx("Instalment saved.", "किस्त सहेज दी गई है।"), { tone: "success" });
      setEditTarget(null);
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), { tone: "error" });
    } finally {
      setBusy(false);
    }
  };

  const removeInstallment = async (inst: Installment) => {
    if (!isAdmin) return;
    const name = studentMap.get(inst.student_id)?.name || "";
    if (
      !window.confirm(
        tx(
          `Remove this ${formatINR(inst.amount)} instalment of ${name}?`,
          `क्या ${name} की ${formatINR(inst.amount)} किस्त हटाई जाए?`
        )
      )
    )
      return;
    const { error } = await sb
      .from("fee_installments")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", inst.id);
    if (error) return toast(error.message, { tone: "error" });
    await logActivity({
      actor: profile,
      action: "delete",
      tableName: "fee_installments",
      recordId: inst.id,
      description: `Instalment removed: ${name} ${formatINR(inst.amount)}`,
      beforeData: { deleted_at: null },
      afterData: { deleted_at: new Date().toISOString() },
    });
    toast(tx("Instalment removed.", "किस्त हटा दी गई है।"), { tone: "success" });
    await load();
  };

  const unwaive = async (inst: Installment) => {
    const { error } = await sb
      .from("fee_installments")
      .update({ status: "pending" })
      .eq("id", inst.id);
    if (error) return toast(error.message, { tone: "error" });
    toast(
      tx("Waiver removed — the instalment is pending again.", "माफ़ी हटा दी गई है — किस्त फिर बाकी है।"),
      { tone: "success" }
    );
    await load();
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
    await sendQueuedSmsNowByDedupe(`installment:${inst.id}:${todayISO()}`);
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
                ["all", tx("All", "सब")],
                ["paid", tx("Paid", "जमा")],
                ["waived", tx("Waived", "माफ़")],
              ] as Array<["pending" | "all" | "paid" | "waived", string]>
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
                          {(s?.name || tx("Student", "विद्यार्थी")) + statusSuffix(s, hi)}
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
                    <div className="flex items-center gap-2 shrink-0 flex-wrap">
                      {isPending(inst) && (
                        <>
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
                        </>
                      )}
                      {inst.status === "waived" && (
                        <Button size="sm" variant="secondary" onClick={() => unwaive(inst)}>
                          {tx("Undo waiver", "माफ़ी वापस लीजिए")}
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setEditTarget(inst);
                          setEditAmount(String(inst.amount));
                          setEditDate(inst.due_date);
                          setEditNote(inst.note || "");
                        }}
                      >
                        <Pencil size={13} /> {tx("Edit", "बदलिए")}
                      </Button>
                      {isAdmin && (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => removeInstallment(inst)}
                        >
                          <Trash2 size={13} /> {tx("Remove", "हटाइए")}
                        </Button>
                      )}
                      {isPending(inst) && (
                        <>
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
                        </>
                      )}
                    </div>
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
              options={students.map((s) => ({
                id: s.id,
                label: s.name + statusSuffix(s, hi),
                sub: batches.find((b) => b.id === s.batch_id)?.name,
              }))}
            />
          </Field>
          <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={planMode}
              onChange={(e) => setPlanMode(e.target.checked)}
            />
            {tx(
              "Instalment plan (total amount ÷ number of instalments, monthly)",
              "किस्त योजना (कुल रकम ÷ किस्तों की संख्या, हर महीने)"
            )}
          </label>
          {planMode ? (
            <div className="grid grid-cols-2 gap-3">
              <Field label={tx("Total Amount (₹)", "कुल रकम (₹)")} required>
                <Input
                  type="number"
                  min="1"
                  required
                  value={planTotal}
                  onChange={(e) => setPlanTotal(e.target.value)}
                  className="font-mono tabular-nums"
                />
              </Field>
              <Field label={tx("Number of Instalments", "किस्तों की संख्या")} required>
                <Input
                  type="number"
                  min="1"
                  max="24"
                  required
                  value={planCount}
                  onChange={(e) => setPlanCount(e.target.value)}
                  className="font-mono tabular-nums"
                />
              </Field>
            </div>
          ) : (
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
          )}
          <Field
            label={
              planMode
                ? tx("First Instalment Date", "पहली किस्त की तिथि")
                : tx("Due Date", "देय तिथि")
            }
            required
          >
            <Input
              type="date"
              required
              value={addDate}
              onChange={(e) => setAddDate(e.target.value)}
              className="tabular-nums"
            />
          </Field>
          {planMode && planRows.length > 0 && (
            <div className="text-xs text-slate-500 space-y-1 tabular-nums">
              {planRows.map((r, i) => (
                <div key={i} className="flex justify-between">
                  <span>
                    {tx(`Instalment ${i + 1}`, `किस्त ${i + 1}`)} ·{" "}
                    {formatDate(r.due_date, lang)}
                  </span>
                  <span className="font-mono font-semibold text-slate-900 dark:text-white">
                    {formatINR(r.amount)}
                  </span>
                </div>
              ))}
            </div>
          )}
          <Field label={tx("Note (optional)", "टिप्पणी (चाहें तो)")}>
            <Input value={addNote} onChange={(e) => setAddNote(e.target.value)} />
          </Field>
        </form>
      </Sheet>

      <Sheet
        open={!!editTarget}
        onClose={() => setEditTarget(null)}
        title={tx("Edit Instalment", "किस्त बदलिए")}
        subtitle={
          editTarget
            ? (studentMap.get(editTarget.student_id)?.name || "") +
              statusSuffix(studentMap.get(editTarget.student_id), hi)
            : undefined
        }
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditTarget(null)}>
              {tx("Cancel", "रद्द कीजिए")}
            </Button>
            <Button type="submit" form="inst-edit-form" disabled={busy}>
              {busy ? tx("Saving...", "सहेज रहे हैं...") : tx("Save", "सहेजिए")}
            </Button>
          </>
        }
      >
        <form id="inst-edit-form" onSubmit={saveEdit} className="space-y-3.5">
          <Field label={tx("Amount (₹)", "रकम (₹)")} required>
            <Input
              type="number"
              min="1"
              required
              value={editAmount}
              onChange={(e) => setEditAmount(e.target.value)}
              className="font-mono tabular-nums"
            />
          </Field>
          <Field label={tx("Due Date", "देय तिथि")} required>
            <Input
              type="date"
              required
              value={editDate}
              onChange={(e) => setEditDate(e.target.value)}
              className="tabular-nums"
            />
          </Field>
          <Field label={tx("Note (optional)", "टिप्पणी (चाहें तो)")}>
            <Input value={editNote} onChange={(e) => setEditNote(e.target.value)} />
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

/* ---------------- Fees report (Admin + Principal) ----------------
 * Mahina ya poora varsh, batch chhantni. Apेक्षित (expected) rakam
 * mahina-dar-mahina khate se: avadhi ke aarambh ka purana bakaya +
 * har mahine ki din-hisab fees (batch fee_from_month/gap/pravesh).
 * Kul sangrah ke yog sirf Admin ko; Principal ko apेक्षित/bakaya. */

interface LibMemberRow {
  id: string;
  name: string;
  student_id?: string | null;
  start_date?: string | null;
  fee_amount?: number | null;
  active: boolean;
}
interface LibPayRow {
  member_id: string;
  month: string;
  amount: number;
  kind?: string | null;
}

export const FeeCollectionReportPanel: React.FC = () => {
  const { students, batches, isAdmin, isManager } = useAppData();
  const { lang, tx } = useI18n();
  const hi = lang === "hi";
  const { toast } = useToast();
  const [mode, setMode] = useState<"month" | "year">("month");
  const [month, setMonth] = useState(monthISO(0));
  const [year, setYear] = useState(monthISO(0).slice(0, 4));
  const [batchId, setBatchId] = useState("");
  const [payments, setPayments] = useState<FeePayment[]>([]);
  const [libMembers, setLibMembers] = useState<LibMemberRow[]>([]);
  const [libPays, setLibPays] = useState<LibPayRow[]>([]);
  const [libFee, setLibFee] = useState(500);
  const [feeData, setFeeData] = useState<{
    gaps: Awaited<ReturnType<typeof loadAllGaps>>;
    batchChanges: Awaited<ReturnType<typeof loadAllBatchChanges>>;
    systemStartMonth: string | null;
  }>({ gaps: [], batchChanges: [], systemStartMonth: null });
  const feeOpts = useMemo(
    () => ({ batches, ...feeData }),
    [batches, feeData]
  );
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const reportRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isManager) return;
    let alive = true;
    setLoading(true);
    void (async () => {
      const all: FeePayment[] = [];
      let failed = false;
      for (let from = 0; from < 30000; from += 1000) {
        const { data, error } = await sb
          .from("fees_payments")
          .select("*")
          .is("deleted_at", null)
          .order("month", { ascending: true })
          .range(from, from + 999);
        if (!alive) return;
        if (error) {
          failed = true;
          break;
        }
        const page = (data as FeePayment[]) || [];
        all.push(...page);
        if (page.length < 1000) break;
      }
      const [gapRows, changeRows, memRes, libPayRes, libSetRes] =
        await Promise.all([
          loadAllGaps(),
          loadAllBatchChanges(),
          sb
            .from("library_members")
            .select("id,name,student_id,start_date,fee_amount,active")
            .is("deleted_at", null)
            .limit(2000),
          sb
            .from("library_payments")
            .select("member_id,month,amount,kind")
            .is("deleted_at", null)
            .limit(10000),
          sb.from("library_settings").select("fee_amount").eq("id", 1).maybeSingle(),
        ]);
      if (!alive) return;
      setLoadFailed(failed);
      setPayments(all);
      setLibMembers(memRes.error ? [] : ((memRes.data as LibMemberRow[]) || []));
      setLibPays(libPayRes.error ? [] : ((libPayRes.data as LibPayRow[]) || []));
      if (!libSetRes.error && libSetRes.data?.fee_amount != null)
        setLibFee(Number(libSetRes.data.fee_amount) || 500);
      setFeeData({
        gaps: gapRows,
        batchChanges: changeRows,
        systemStartMonth: all.length
          ? all.map((x) => (x.month || "").slice(0, 7)).filter(Boolean).sort()[0]
          : null,
      });
      setLoading(false);
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isManager]);

  const months = useMemo(
    () =>
      mode === "month"
        ? [month]
        : Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, "0")}`),
    [mode, month, year]
  );
  const periodStart = months[0];
  const periodEnd = addMonthsYM(months[months.length - 1], 1);

  const report = useMemo(() => {
    interface Agg {
      expected: number;
      collected: number;
      discount: number;
      late: number;
      heads: number;
      advDiscount: number;
      students: Set<string>;
    }
    const blank = (): Agg => ({
      expected: 0,
      collected: 0,
      discount: 0,
      late: 0,
      heads: 0,
      advDiscount: 0,
      students: new Set<string>(),
    });
    const total = blank();
    const byBatch = new Map<string, Agg & { name: string }>();
    const byMonth = new Map<string, Agg>(months.map((m) => [m, blank()]));
    const batchAgg = (bid: string | null) => {
      const key = bid || "__none";
      let row = byBatch.get(key);
      if (!row) {
        row = {
          ...blank(),
          name:
            batches.find((b) => b.id === bid)?.name ||
            tx("No batch", "बैच नहीं है"),
        };
        byBatch.set(key, row);
      }
      return row;
    };
    const inPeriod = (p: FeePayment) => {
      const m = (p.month || "").slice(0, 7);
      return m >= periodStart && m < periodEnd;
    };
    const periodPays = payments.filter(inPeriod);

    // Pehle entry mahine se pehle ke mahine kabhi nahi gine jate
    // (22 Dec 2026 sudhar) — khata wahi se shuru hota hai.
    const firstEntryMonth = new Map<string, string>();
    payments.forEach((p) => {
      if (p.deleted_at || !p.month) return;
      const m = (p.month || "").slice(0, 7);
      const cur = firstEntryMonth.get(p.student_id);
      if (!cur || m < cur) firstEntryMonth.set(p.student_id, m);
    });
    students.forEach((st) => {
      // Avadhi ke aarambh ka purana bakaya (khata)
      const opening = Math.max(
        0,
        previousBalanceLedger(st, periodStart, payments, feeOpts).balance
      );
      let studentExpected = opening;
      months.forEach((m) => {
        const fee = feeDueForMonth(st, m, feeOpts);
        if (batchId && fee.batchId !== batchId && m === periodStart && opening > 0) {
          // batch chhantni me purana bakaya usi batch ka gina jayega
        }
        if (batchId && fee.batchId !== batchId) return;
        const firstEntry = firstEntryMonth.get(st.id);
        // Chaloo mahine ki fees sakriya student ki rahegi, entry
        // ho ya na ho; purane mahine sirf pehle entry se aage ke.
        if ((!firstEntry || m < firstEntry) && !(st.active && m === monthISO(0)))
          return;
        if (!fee.present && fee.due <= 0) return;
        studentExpected += fee.due;
        const disc = Math.round(fee.discount * fee.factor);
        total.expected += fee.due;
        total.discount += disc;
        const ba = batchAgg(fee.batchId);
        ba.expected += fee.due;
        ba.discount += disc;
        ba.students.add(st.id);
        const ma = byMonth.get(m);
        if (ma) {
          ma.expected += fee.due;
          ma.discount += disc;
          ma.students.add(st.id);
        }
      });
      if (opening > 0) {
        const fee0 = feeDueForMonth(st, periodStart, feeOpts);
        if (!batchId || fee0.batchId === batchId) {
          total.expected += opening;
          const ba = batchAgg(fee0.batchId);
          ba.expected += opening;
          ba.students.add(st.id);
          const ma = byMonth.get(periodStart);
          if (ma) ma.expected += opening;
        } else {
          studentExpected -= opening;
        }
      }
      if (studentExpected > 0) total.students.add(st.id);
    });

    // Jama, vilamb shulk, mad, agrim chhoot — entry se
    // (ek mahine ki kai entry ho to shulk/mad ek hi baar)
    const seenExtra = new Set<string>();
    periodPays.forEach((p) => {
      const st = students.find((x) => x.id === p.student_id);
      const m = (p.month || "").slice(0, 7);
      const fee = st ? feeDueForMonth(st, m, feeOpts) : null;
      if (batchId && fee?.batchId !== batchId) return;
      const amt = Number(p.amount_paid || 0);
      total.collected += amt;
      const ba = batchAgg(fee?.batchId || st?.batch_id || null);
      ba.collected += amt;
      const ma = byMonth.get(m);
      if (ma) ma.collected += amt;
      const key = `${p.student_id}:${m}`;
      if (!seenExtra.has(key)) {
        seenExtra.add(key);
        const rows = periodPays.filter(
          (x) => x.student_id === p.student_id && (x.month || "").slice(0, 7) === m
        );
        const late = Math.max(
          0,
          ...rows.map((x) => (x.late_fee_waived ? 0 : Number(x.late_fee || 0)))
        );
        const heads = Math.max(
          0,
          ...rows.map((x) => paymentExtraOf(x) - (x.late_fee_waived ? 0 : Number(x.late_fee || 0)))
        );
        const adv = Math.max(0, ...rows.map((x) => Number(x.advance_discount || 0)));
        total.late += late;
        total.heads += heads;
        total.advDiscount += adv;
        ba.late += late;
        ba.heads += heads;
        ba.advDiscount += adv;
        if (ma) {
          ma.late += late;
          ma.heads += heads;
          ma.advDiscount += adv;
        }
      }
    });

    const dueOf = (a: Agg) =>
      Math.max(0, a.expected + a.late + a.heads - a.advDiscount - a.collected);
    return {
      total,
      totalDue: dueOf(total),
      byBatch: Array.from(byBatch.values())
        .map((r) => ({ ...r, due: dueOf(r), count: r.students.size }))
        .filter((r) => r.expected > 0 || r.collected > 0)
        .sort((a, b) => b.expected - a.expected),
      byMonth: months.map((m) => {
        const a = byMonth.get(m) || blank();
        return { month: m, ...a, due: dueOf(a) };
      }),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [students, batches, payments, feeOpts, months, periodStart, periodEnd, batchId]);

  const library = useMemo(() => {
    let expected = 0;
    let collected = 0;
    let due = 0;
    libMembers
      .filter((mem) => mem.active)
      .filter((mem) => {
        if (!batchId) return true;
        const st = students.find((x) => x.id === mem.student_id);
        return st?.batch_id === batchId;
      })
      .forEach((mem) => {
        months.forEach((m) => {
          if (mem.start_date && mem.start_date.slice(0, 7) > m) return;
          const exp = Number(mem.fee_amount ?? libFee ?? 500);
          const paid = libPays
            .filter(
              (x) =>
                x.member_id === mem.id &&
                (x.month || "").slice(0, 7) === m &&
                x.kind !== "fine"
            )
            .reduce((sum, x) => sum + Number(x.amount || 0), 0);
          expected += exp;
          collected += paid;
          due += Math.max(0, exp - paid);
        });
      });
    return { expected, collected, due };
  }, [libMembers, libPays, libFee, months, batchId, students]);

  if (!isManager) return null;

  const periodLabel =
    mode === "month"
      ? formatMonthLabel(month, lang)
      : hi
        ? `वर्ष ${year} (जनवरी–दिसंबर)`
        : `Year ${year} (January–December)`;

  const exportCsv = () => {
    const rows: Array<Record<string, unknown>> = report.byBatch.map((r) => ({
      batch: r.name,
      students: r.count,
      expected: r.expected,
      collected: isAdmin ? r.collected : "",
      due: r.due,
      discount: r.discount,
      late_fee: r.late,
      heads: r.heads,
      advance_discount: r.advDiscount,
    }));
    rows.push({
      batch: tx("Library", "लाइब्रेरी"),
      students: "",
      expected: library.expected,
      collected: isAdmin ? library.collected : "",
      due: library.due,
      discount: "",
      late_fee: "",
      heads: "",
      advance_discount: "",
    });
    downloadFile(`fees-report-${mode === "month" ? month : year}.csv`, toCSV(rows));
  };

  const imageAction = async (share: boolean) => {
    const el = reportRef.current;
    if (!el) return;
    const filename = `fees-report-${mode === "month" ? month : year}.jpg`;
    try {
      if (share) {
        const ok = await shareElementImage(el, filename, tx("Fees Report", "फीस रिपोर्ट"));
        if (!ok) await downloadElementImage(el, filename);
      } else {
        await downloadElementImage(el, filename);
      }
    } catch (err) {
      toast(
        tx("Report image could not be created: ", "रिपोर्ट की छवि नहीं बन सकी: ") +
          (err instanceof Error ? err.message : String(err)),
        { tone: "error" }
      );
    }
  };

  const stat = (label: string, value: number, tone = "") => (
    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#0D1626] border border-slate-200 dark:border-[#1F2F47]">
      <div className="text-xs text-slate-500">{label}</div>
      <div className={`font-mono text-lg font-bold tabular-nums mt-1 ${tone}`}>
        {formatINR(value)}
      </div>
    </div>
  );

  const chartRows =
    mode === "year"
      ? report.byMonth.map((r) => ({
          label: formatMonthLabel(r.month, lang),
          expected: r.expected,
          collected: r.collected,
          due: r.due,
        }))
      : report.byBatch.map((r) => ({
          label: r.name,
          expected: r.expected,
          collected: r.collected,
          due: r.due,
        }));
  const chartMax = Math.max(1, ...chartRows.map((r) => Math.max(r.expected, r.collected, r.due)));

  return (
    <Card>
      <SectionHeader
        title={tx("Fees Report", "फीस रिपोर्ट")}
        subtitle={tx(
          "Expected amount from the month-wise ledger (opening balance + each month's fee). Total collection is visible to the Admin only.",
          "अपेक्षित रकम महीना-वार खाते से (आरंभ का पुराना बकाया + हर महीने की फीस)। कुल संग्रह केवल Admin को दिखता है।"
        )}
        action={
          <div className="flex items-center gap-2 flex-wrap no-print">
            <Button size="sm" variant="secondary" onClick={exportCsv}>
              <Download size={14} /> CSV
            </Button>
            <Button size="sm" variant="secondary" onClick={() => imageAction(true)}>
              <Share2 size={14} /> {tx("Share image", "छवि साझा कीजिए")}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => imageAction(false)}>
              <Download size={14} /> {tx("Image", "छवि")}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => window.print()}>
              <Printer size={14} /> {tx("Print", "छापिए")}
            </Button>
          </div>
        }
      />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4 no-print">
        <Field label={tx("Period", "अवधि")}>
          <Select value={mode} onChange={(e) => setMode(e.target.value as "month" | "year")}>
            <option value="month">{tx("One month", "एक महीना")}</option>
            <option value="year">{tx("Full year", "पूरा वर्ष")}</option>
          </Select>
        </Field>
        {mode === "month" ? (
          <Field label={tx("Month", "महीना")}>
            <Input
              type="month"
              value={month}
              onChange={(e) => e.target.value && setMonth(e.target.value)}
              className="tabular-nums"
            />
          </Field>
        ) : (
          <Field label={tx("Year", "वर्ष")}>
            <Input
              type="number"
              min="2000"
              max="2100"
              value={year}
              onChange={(e) => setYear(e.target.value)}
              className="tabular-nums font-mono"
            />
          </Field>
        )}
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
      ) : (
        <div ref={reportRef} className="print-card space-y-5 bg-white dark:bg-transparent p-1">
          <div className="text-sm font-semibold text-slate-900 dark:text-white">
            {tx("Fees Report", "फीस रिपोर्ट")} — {periodLabel}
            {batchId
              ? ` · ${batches.find((b) => b.id === batchId)?.name || ""}`
              : ""}
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {stat(tx("Expected", "अपेक्षित"), report.total.expected)}
            {isAdmin &&
              stat(
                tx("Collected (total)", "संग्रह (कुल)"),
                report.total.collected,
                "text-emerald-700 dark:text-emerald-400"
              )}
            {stat(tx("Due", "बाकी"), report.totalDue, "text-rose-700 dark:text-rose-400")}
            {stat(tx("Discount", "छूट"), report.total.discount)}
            {stat(tx("Late fee", "विलंब शुल्क"), report.total.late)}
            {stat(tx("Fee heads", "फीस मद"), report.total.heads)}
            {stat(tx("Advance discount", "अग्रिम छूट"), report.total.advDiscount)}
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#0D1626] border border-slate-200 dark:border-[#1F2F47]">
              <div className="text-xs text-slate-500">{tx("Students", "विद्यार्थी")}</div>
              <div className="font-mono text-lg font-bold tabular-nums mt-1">
                {report.total.students.size}
              </div>
            </div>
          </div>

          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-2">
              {tx("Batch-wise", "बैच-वार")}
            </h3>
            {report.byBatch.length === 0 ? (
              <EmptyState icon={<BarChart3 size={20} />} title={tx("No data", "कोई जानकारी नहीं है")} />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm tabular-nums">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-[#1F2F47] text-left text-xs font-medium text-slate-500">
                      <th className="py-2 pr-3">{tx("Batch", "बैच")}</th>
                      <th className="py-2 px-3 text-right">{tx("Students", "विद्यार्थी")}</th>
                      <th className="py-2 px-3 text-right">{tx("Expected", "अपेक्षित")}</th>
                      {isAdmin && (
                        <th className="py-2 px-3 text-right">{tx("Collected", "संग्रह")}</th>
                      )}
                      <th className="py-2 px-3 text-right">{tx("Due", "बाकी")}</th>
                      <th className="py-2 px-3 text-right">{tx("Discount", "छूट")}</th>
                      <th className="py-2 px-3 text-right">{tx("Late fee", "विलंब शुल्क")}</th>
                      <th className="py-2 px-3 text-right">{tx("Heads", "मद")}</th>
                      <th className="py-2 pl-3 text-right">{tx("Advance discount", "अग्रिम छूट")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.byBatch.map((r) => (
                      <tr key={r.name} className="border-b border-slate-100 dark:border-[#1A2940]">
                        <td className="py-2.5 pr-3 font-medium text-slate-900 dark:text-white">{r.name}</td>
                        <td className="py-2.5 px-3 text-right font-mono">{r.count}</td>
                        <td className="py-2.5 px-3 text-right font-mono">{formatINR(r.expected)}</td>
                        {isAdmin && (
                          <td className="py-2.5 px-3 text-right font-mono text-emerald-700 dark:text-emerald-400">
                            {formatINR(r.collected)}
                          </td>
                        )}
                        <td className="py-2.5 px-3 text-right font-mono font-semibold text-rose-700 dark:text-rose-400">
                          {formatINR(r.due)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono">{formatINR(r.discount)}</td>
                        <td className="py-2.5 px-3 text-right font-mono">{formatINR(r.late)}</td>
                        <td className="py-2.5 px-3 text-right font-mono">{formatINR(r.heads)}</td>
                        <td className="py-2.5 pl-3 text-right font-mono">{formatINR(r.advDiscount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {chartRows.length > 0 && (
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-2">
                {mode === "year"
                  ? tx("Month-wise chart", "महीना-वार चार्ट")
                  : tx("Batch-wise chart", "बैच-वार चार्ट")}
              </h3>
              <div className="space-y-2.5">
                {chartRows.map((r) => (
                  <div key={r.label} className="text-xs tabular-nums">
                    <div className="flex justify-between gap-2 mb-1">
                      <span className="font-medium text-slate-700 dark:text-slate-200 truncate">
                        {r.label}
                      </span>
                      <span className="font-mono text-slate-500 shrink-0">
                        {tx("Expected", "अपेक्षित")} {formatINR(r.expected)}
                        {isAdmin
                          ? ` · ${tx("Collected", "संग्रह")} ${formatINR(r.collected)}`
                          : ""}{" "}
                        · {tx("Due", "बाकी")} {formatINR(r.due)}
                      </span>
                    </div>
                    <div className="h-2.5 rounded bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-navy-900 dark:bg-gold-500"
                        style={{ width: `${Math.round((r.expected / chartMax) * 100)}%` }}
                      />
                    </div>
                    {isAdmin && (
                      <div className="h-2.5 rounded bg-slate-100 dark:bg-slate-800 overflow-hidden mt-1">
                        <div
                          className="h-full bg-emerald-600"
                          style={{ width: `${Math.round((r.collected / chartMax) * 100)}%` }}
                        />
                      </div>
                    )}
                    <div className="h-2.5 rounded bg-slate-100 dark:bg-slate-800 overflow-hidden mt-1">
                      <div
                        className="h-full bg-rose-500"
                        style={{ width: `${Math.round((r.due / chartMax) * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
              <p className="text-[11px] text-slate-500 mt-2">
                {tx(
                  "Dark bar = expected, green bar = collected (Admin only), red bar = due.",
                  "गहरी पट्टी = अपेक्षित, हरी पट्टी = संग्रह (केवल Admin), लाल पट्टी = बाकी।"
                )}
              </p>
            </div>
          )}

          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-2">
              {tx("Library", "लाइब्रेरी")} — {periodLabel}
            </h3>
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
              {stat(tx("Library expected", "लाइब्रेरी अपेक्षित"), library.expected)}
              {isAdmin &&
                stat(
                  tx("Library collected", "लाइब्रेरी संग्रह"),
                  library.collected,
                  "text-emerald-700 dark:text-emerald-400"
                )}
              {stat(tx("Library due", "लाइब्रेरी बाकी"), library.due, "text-rose-700 dark:text-rose-400")}
            </div>
          </div>
        </div>
      )}
    </Card>
  );
};
