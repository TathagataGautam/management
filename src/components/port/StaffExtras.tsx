import React, { useCallback, useEffect, useState } from "react";
import { Copy, Lock, MessageCircle, Plus, QrCode, SlidersHorizontal, Trash2 } from "lucide-react";
import QRCode from "qrcode";
import { sb } from "../../lib/supabase";
import { useAppData } from "../../lib/appContext";
import { useI18n } from "../../lib/i18n";
import { logActivity } from "../../lib/activity";
import {
  formatINR,
  monthISO,
  whatsappUrl,
} from "../../lib/utils";
import { renderTemplate } from "../../lib/templates";
import {
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  SectionHeader,
  Select,
  Sheet,
  StatusText,
  TableSkeleton,
  useToast,
} from "../ui/Primitives";

/*
 * Web system se, sirf Admin ke liye (vetan/niji jaankari):
 * - Payroll Heads CRUD (payroll_heads): bhatta/katauti ki tay mad,
 *   vetan darj karte samay sujhaav me aati hain.
 * - Niji karmachari abhilekh (teacher_private/staff_private):
 *   masik vetan, Aadhaar/ID, bank/IFSC/UPI, aapat sampark.
 * - Vetan portal link + QR (create_salary_link RPC).
 * Principal/teacher ko ye kuchh dikhta hi nahi; RLS bhi Admin-only.
 */

interface PayrollHead {
  id: string;
  name: string;
  type: "allowance" | "deduction";
  amount: number;
  active: boolean;
}

export const PayrollHeadsPanel: React.FC<{
  onChanged?: () => void | Promise<void>;
}> = ({ onChanged }) => {
  const { profile, isAdmin } = useAppData();
  const { tx } = useI18n();
  const { toast } = useToast();
  const [heads, setHeads] = useState<PayrollHead[]>([]);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  const [edit, setEdit] = useState<Partial<PayrollHead> | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await sb
      .from("payroll_heads")
      .select("*")
      .is("deleted_at", null)
      .order("name");
    if (error) {
      setUnavailable(true);
      setHeads([]);
    } else {
      setUnavailable(false);
      setHeads((data as PayrollHead[]) || []);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    if (isAdmin) void load();
  }, [isAdmin, load]);

  if (!isAdmin) return null;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!edit?.name?.trim()) return;
    setBusy(true);
    try {
      const payload = {
        name: edit.name.trim(),
        type: edit.type || "allowance",
        amount: Math.max(0, Number(edit.amount || 0)),
        active: edit.active ?? true,
      };
      const { error } = edit.id
        ? await sb.from("payroll_heads").update(payload).eq("id", edit.id)
        : await sb.from("payroll_heads").insert(payload);
      if (error) throw error;
      await logActivity({
        actor: profile,
        action: edit.id ? "update" : "create",
        tableName: "payroll_heads",
        recordId: edit.id,
        description: `Payroll head: ${payload.name}`,
      });
      toast(tx("Payroll head saved.", "वेतन मद सहेज दी गई है।"), { tone: "success" });
      setEdit(null);
      await load();
      await onChanged?.();
    } catch (err) {
      toast(
        tx("Payroll head could not be saved: ", "वेतन मद सहेजी नहीं जा सकी: ") +
          (err instanceof Error ? err.message : String(err)),
        { tone: "error" }
      );
    } finally {
      setBusy(false);
    }
  };

  const remove = async (head: PayrollHead) => {
    if (
      !window.confirm(
        tx(`Delete payroll head "${head.name}"?`, `क्या वेतन मद "${head.name}" हटाई जाए?`)
      )
    )
      return;
    const { error } = await sb
      .from("payroll_heads")
      .update({ deleted_at: new Date().toISOString(), active: false })
      .eq("id", head.id);
    if (error) return toast(error.message, { tone: "error" });
    toast(tx("Payroll head deleted.", "वेतन मद हटा दी गई है।"), { tone: "success" });
    await load();
    await onChanged?.();
  };

  return (
    <Card>
      <SectionHeader
        title={tx("Payroll Heads", "वेतन मदें")}
        subtitle={tx(
          "Fixed allowances and deductions suggested while recording salary. Visible to the Admin only.",
          "वेतन दर्ज करते समय सुझाई जाने वाली तय भत्ता और कटौती मदें। केवल Admin को दिखती हैं।"
        )}
        action={
          !unavailable ? (
            <Button
              size="sm"
              onClick={() => setEdit({ type: "allowance", amount: 0, active: true })}
            >
              <Plus size={14} /> {tx("Add Head", "मद जोड़िए")}
            </Button>
          ) : undefined
        }
      />
      {unavailable ? (
        <p className="text-sm text-amber-700 dark:text-amber-400">
          {tx(
            "Payroll heads are not available yet. Salary can still be recorded as usual.",
            "वेतन मद सुविधा अभी उपलब्ध नहीं है। वेतन सामान्य रूप से दर्ज होता रहेगा।"
          )}
        </p>
      ) : loading ? (
        <TableSkeleton rows={4} />
      ) : heads.length === 0 ? (
        <EmptyState
          icon={<SlidersHorizontal size={20} />}
          title={tx("No payroll heads defined yet", "अभी कोई वेतन मद तय नहीं है")}
        />
      ) : (
        <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
          {heads.map((h) => (
            <div key={h.id} className="py-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-medium text-slate-900 dark:text-white flex items-center gap-2 flex-wrap">
                  {h.name}
                  <StatusText tone={h.type === "allowance" ? "success" : "danger"}>
                    {h.type === "allowance"
                      ? tx("Allowance", "भत्ता")
                      : tx("Deduction", "कटौती")}
                  </StatusText>
                  {!h.active && (
                    <StatusText tone="neutral">{tx("Inactive", "बंद")}</StatusText>
                  )}
                </div>
                <div className="text-xs text-slate-500 tabular-nums mt-0.5">
                  {formatINR(h.amount)}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <Button size="sm" variant="secondary" onClick={() => setEdit(h)}>
                  {tx("Edit", "बदलिए")}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => remove(h)}
                  aria-label={tx("Delete payroll head", "वेतन मद हटाइए")}
                >
                  <Trash2 size={14} className="text-rose-600" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Sheet
        open={!!edit}
        onClose={() => setEdit(null)}
        title={edit?.id ? tx("Edit Payroll Head", "वेतन मद बदलिए") : tx("Add Payroll Head", "वेतन मद जोड़िए")}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setEdit(null)}>
              {tx("Cancel", "रद्द कीजिए")}
            </Button>
            <Button type="submit" form="payroll-head-form" disabled={busy}>
              {busy ? tx("Saving...", "सहेज रहे हैं...") : tx("Save", "सहेजिए")}
            </Button>
          </>
        }
      >
        {edit && (
          <form id="payroll-head-form" onSubmit={save} className="space-y-3.5">
            <Field label={tx("Head Name", "मद का नाम")} required>
              <Input
                required
                value={edit.name || ""}
                onChange={(e) => setEdit({ ...edit, name: e.target.value })}
                placeholder={tx(
                  "e.g. Travel Allowance",
                  "जैसे यात्रा भत्ता"
                )}
              />
            </Field>
            <Field label={tx("Type", "प्रकार")}>
              <Select
                value={edit.type || "allowance"}
                onChange={(e) =>
                  setEdit({ ...edit, type: e.target.value as PayrollHead["type"] })
                }
              >
                <option value="allowance">{tx("Allowance", "भत्ता")}</option>
                <option value="deduction">{tx("Deduction", "कटौती")}</option>
              </Select>
            </Field>
            <Field label={tx("Amount (₹)", "रकम (₹)")}>
              <Input
                type="number"
                min="0"
                value={edit.amount ?? 0}
                onChange={(e) => setEdit({ ...edit, amount: Number(e.target.value) })}
                className="font-mono tabular-nums"
              />
            </Field>
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={edit.active ?? true}
                onChange={(e) => setEdit({ ...edit, active: e.target.checked })}
              />
              {tx("Active", "चालू रखिए")}
            </label>
          </form>
        )}
      </Sheet>
    </Card>
  );
};

/* ---------------- Private employee record ---------------- */

interface PrivateRecord {
  monthly_salary: number;
  id_no?: string | null;
  bank_name?: string | null;
  bank_account?: string | null;
  bank_ifsc?: string | null;
  upi_id?: string | null;
  emergency_name?: string | null;
  emergency_mobile?: string | null;
  note?: string | null;
}

export const PrivateRecordButton: React.FC<{
  kind: "teacher" | "staff";
  personId: string;
  personName: string;
  onSaved?: () => void | Promise<void>;
}> = ({ kind, personId, personName, onSaved }) => {
  const { isAdmin } = useAppData();
  const { tx } = useI18n();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<PrivateRecord>({ monthly_salary: 0 });
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!isAdmin) return null;

  const table = kind === "teacher" ? "teacher_private" : "staff_private";
  const pk = kind === "teacher" ? "teacher_id" : "staff_id";

  const openSheet = async () => {
    setOpen(true);
    setLoading(true);
    const { data: row, error } = await sb
      .from(table)
      .select("*")
      .eq(pk, personId)
      .maybeSingle();
    if (error) {
      toast(
        tx(
          "Private record could not be loaded. It may not be enabled yet.",
          "निजी अभिलेख लोड नहीं हो सका। संभव है यह सुविधा अभी चालू न हो।"
        ),
        { tone: "error" }
      );
      setData({ monthly_salary: 0 });
    } else {
      setData((row as PrivateRecord) || { monthly_salary: 0 });
    }
    setLoading(false);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { error } = await sb.from(table).upsert(
        {
          [pk]: personId,
          monthly_salary: Math.max(0, Number(data.monthly_salary || 0)),
          id_no: data.id_no?.trim() || null,
          bank_name: data.bank_name?.trim() || null,
          bank_account: data.bank_account?.trim() || null,
          bank_ifsc: data.bank_ifsc?.trim().toUpperCase() || null,
          upi_id: data.upi_id?.trim() || null,
          emergency_name: data.emergency_name?.trim() || null,
          emergency_mobile: data.emergency_mobile?.trim() || null,
          note: data.note?.trim() || null,
          deleted_at: null,
        },
        { onConflict: pk }
      );
      if (error) throw error;
      toast(tx("Private record saved.", "निजी अभिलेख सहेज दिया गया है।"), {
        tone: "success",
      });
      setOpen(false);
      await onSaved?.();
    } catch (err) {
      toast(
        tx("Private record could not be saved: ", "निजी अभिलेख सहेजा नहीं जा सका: ") +
          (err instanceof Error ? err.message : String(err)),
        { tone: "error" }
      );
    } finally {
      setBusy(false);
    }
  };

  const set = (patch: Partial<PrivateRecord>) => setData((d) => ({ ...d, ...patch }));

  return (
    <>
      <Button size="sm" variant="secondary" onClick={openSheet}>
        <Lock size={13} /> {tx("Private Record", "निजी अभिलेख")}
      </Button>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title={tx("Private Employee Record", "निजी कर्मचारी अभिलेख")}
        subtitle={`${personName} · ${tx("Admin only", "केवल Admin के लिए")}`}
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              {tx("Cancel", "रद्द कीजिए")}
            </Button>
            <Button type="submit" form="private-record-form" disabled={busy || loading}>
              {busy ? tx("Saving...", "सहेज रहे हैं...") : tx("Save", "सहेजिए")}
            </Button>
          </>
        }
      >
        {loading ? (
          <TableSkeleton rows={4} />
        ) : (
          <form
            id="private-record-form"
            onSubmit={save}
            className="grid grid-cols-1 sm:grid-cols-2 gap-3.5"
          >
            <Field label={tx("Monthly Salary (₹)", "मासिक वेतन (₹)")} required>
              <Input
                type="number"
                min="0"
                required
                value={data.monthly_salary}
                onChange={(e) => set({ monthly_salary: Number(e.target.value) })}
                className="font-mono tabular-nums"
              />
            </Field>
            <Field label={tx("Aadhaar / ID Number", "आधार / पहचान संख्या")}>
              <Input
                value={data.id_no || ""}
                onChange={(e) => set({ id_no: e.target.value })}
                className="font-mono tabular-nums"
              />
            </Field>
            <Field label={tx("Bank Name", "बैंक का नाम")}>
              <Input
                value={data.bank_name || ""}
                onChange={(e) => set({ bank_name: e.target.value })}
              />
            </Field>
            <Field label={tx("Bank Account Number", "बैंक खाता संख्या")}>
              <Input
                value={data.bank_account || ""}
                onChange={(e) => set({ bank_account: e.target.value })}
                className="font-mono tabular-nums"
              />
            </Field>
            <Field label={tx("IFSC Code", "IFSC कोड")}>
              <Input
                value={data.bank_ifsc || ""}
                onChange={(e) => set({ bank_ifsc: e.target.value })}
                className="font-mono uppercase"
              />
            </Field>
            <Field label={tx("UPI ID", "UPI पहचान")}>
              <Input
                value={data.upi_id || ""}
                onChange={(e) => set({ upi_id: e.target.value })}
              />
            </Field>
            <Field label={tx("Emergency Contact Name", "आपातकालीन संपर्क का नाम")}>
              <Input
                value={data.emergency_name || ""}
                onChange={(e) => set({ emergency_name: e.target.value })}
              />
            </Field>
            <Field label={tx("Emergency Mobile", "आपातकालीन मोबाइल")}>
              <Input
                value={data.emergency_mobile || ""}
                onChange={(e) => set({ emergency_mobile: e.target.value })}
                inputMode="numeric"
                className="font-mono tabular-nums"
              />
            </Field>
            <div className="sm:col-span-2">
              <Field label={tx("Note (optional)", "टिप्पणी (चाहें तो)")}>
                <Input
                  value={data.note || ""}
                  onChange={(e) => set({ note: e.target.value })}
                />
              </Field>
            </div>
          </form>
        )}
      </Sheet>
    </>
  );
};

/* ---------------- Salary portal link + QR ---------------- */

export const SalaryPortalButton: React.FC<{
  kind: "teacher" | "staff";
  personId: string;
  personName: string;
  mobile?: string | null;
}> = ({ kind, personId, personName, mobile }) => {
  const { settings, isAdmin } = useAppData();
  const { lang, tx } = useI18n();
  const hi = lang === "hi";
  const { toast } = useToast();
  const [link, setLink] = useState<{ url: string; qr: string } | null>(null);
  const [busy, setBusy] = useState(false);

  if (!isAdmin) return null;

  const open = async () => {
    setBusy(true);
    try {
      const days = Math.max(1, Math.min(730, Number(settings.parent_link_days || 180) || 180));
      const { data, error } = await sb.rpc("create_salary_link", {
        p_teacher: kind === "teacher" ? personId : null,
        p_staff: kind === "staff" ? personId : null,
        p_days: days,
        p_label: personName,
        p_month: monthISO(0),
      });
      if (error) throw error;
      const token = (data as { token?: string })?.token;
      if (!token) throw new Error(tx("Link was not created", "लिंक नहीं बना"));
      const url = `${window.location.origin}${window.location.pathname}?${token}`;
      const qr = await QRCode.toDataURL(url, { width: 220, margin: 1 });
      setLink({ url, qr });
    } catch (err) {
      toast(
        tx("Salary link could not be created: ", "वेतन लिंक बनाया नहीं जा सका: ") +
          (err instanceof Error ? err.message : String(err)),
        { tone: "error" }
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button size="sm" variant="secondary" disabled={busy} onClick={open}>
        <QrCode size={13} />
        {busy ? tx("Creating...", "बना रहे हैं...") : tx("Salary Link", "वेतन लिंक")}
      </Button>
      <Sheet
        open={!!link}
        onClose={() => setLink(null)}
        title={tx("Employee Salary Portal Link", "कर्मचारी वेतन पोर्टल लिंक")}
        subtitle={personName}
        size="sm"
      >
        {link && (
          <div className="flex flex-col items-center text-center space-y-4">
            <img
              src={link.qr}
              alt={tx("Salary portal QR code", "वेतन पोर्टल का QR कोड")}
              className="w-48 h-48 aspect-square object-contain shrink-0 rounded-xl border border-slate-200 p-2 bg-white"
            />
            <p className="text-xs text-slate-500">
              {tx(
                "This link shows only this employee's salary slip. Please share it with the employee only.",
                "इस लिंक पर केवल इसी कर्मचारी की वेतन पर्ची दिखेगी। कृपया इसे केवल उसी कर्मचारी को भेजिए।"
              )}
            </p>
            <div className="w-full p-2.5 rounded-lg bg-slate-50 dark:bg-[#0D1626] border border-slate-200 dark:border-[#1F2F47] text-xs font-mono break-all">
              {link.url}
            </div>
            <div className="flex items-center gap-2 flex-wrap justify-center">
              <Button
                variant="secondary"
                onClick={() => {
                  void navigator.clipboard.writeText(link.url);
                  toast(tx("Link copied.", "लिंक की प्रति बन गई है।"), {
                    tone: "success",
                  });
                }}
              >
                <Copy size={14} /> {tx("Copy Link", "लिंक की प्रति कीजिए")}
              </Button>
              {mobile && (
                <a
                  href={whatsappUrl(
                    mobile,
                    renderTemplate(
                      settings,
                      hi ? "salary_link_whatsapp_hi" : "salary_link_whatsapp_en",
                      { name: personName, link: link.url }
                    )
                  )}
                  target="_blank"
                  rel="noreferrer"
                  className="min-h-[42px] px-4 rounded-lg bg-emerald-700 text-white text-sm font-medium inline-flex items-center gap-1.5"
                >
                  <MessageCircle size={14} /> WhatsApp
                </a>
              )}
            </div>
          </div>
        )}
      </Sheet>
    </>
  );
};
