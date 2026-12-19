import React, { useEffect, useState } from "react";
import { Plus, Users, Briefcase, Wallet, Printer, Power, Trash2 } from "lucide-react";
import { sb } from "../lib/supabase";
import { useAppData } from "../lib/appContext";
import { useI18n } from "../lib/i18n";
import { logActivity } from "../lib/activity";
import {
  NameConfirmSheet,
  type NameConfirmRequest,
} from "../components/NameConfirm";
import { ACADEMY_INFO, formatDate, formatINR, makeReceiptNo, monthISO, todayISO } from "../lib/utils";
import type { StaffMember, Teacher } from "../lib/types";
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
  useToast,
} from "../components/ui/Primitives";

export const StaffView: React.FC<{ initialSub?: string }> = ({ initialSub }) => {
  const { teachers, staff, profile, isAdmin, isManager, logoSrc, refreshCore } =
    useAppData();
  const { lang } = useI18n();
  const hi = lang === "hi";
  const { toast } = useToast();
  const [nameConfirm, setNameConfirm] = useState<NameConfirmRequest | null>(null);
  const [nameConfirmBusy, setNameConfirmBusy] = useState(false);

  const [tab, setTab] = useState(
    initialSub === "staff" ? "staff" : initialSub === "payroll" ? "payroll" : "teachers"
  );
  const [editTeacher, setEditTeacher] = useState<Partial<Teacher> | null>(null);
  const [editStaff, setEditStaff] = useState<Partial<StaffMember> | null>(null);
  const [payments, setPayments] = useState<Array<Record<string, unknown>>>([]);
  const [paySheet, setPaySheet] = useState(false);
  const [payKind, setPayKind] = useState<"teacher" | "staff">("teacher");
  const [payPersonId, setPayPersonId] = useState("");
  const [payType, setPayType] = useState<"salary" | "advance">("salary");
  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState<"cash" | "upi" | "bank">("cash");
  const [slip, setSlip] = useState<Record<string, unknown> | null>(null);
  const [saving, setSaving] = useState(false);

  const loadPayments = async () => {
    if (!isAdmin) return;
    const { data } = await sb
      .from("staff_payments")
      .select("*")
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(100);
    setPayments((data as Array<Record<string, unknown>>) || []);
  };

  useEffect(() => {
    loadPayments();
  }, [isAdmin]);

  const saveTeacher = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTeacher?.name?.trim()) return;
    setSaving(true);
    try {
      const payload = {
        name: editTeacher.name.trim(),
        mobile: editTeacher.mobile?.trim() || null,
        email: editTeacher.email?.trim() || null,
        qualification: editTeacher.qualification?.trim() || null,
        joining_date: editTeacher.joining_date || todayISO(),
        employment_type: editTeacher.employment_type || "full_time",
        active: editTeacher.active ?? true,
      };
      const { error } = editTeacher.id
        ? await sb.from("teachers").update(payload).eq("id", editTeacher.id)
        : await sb.from("teachers").insert(payload);
      if (error) throw error;
      await logActivity({
        actor: profile,
        action: editTeacher.id ? "update" : "create",
        tableName: "teachers",
        recordId: editTeacher.id || null,
        description: `${editTeacher.id ? "Updated" : "Added"} teacher: ${payload.name}`,
        beforeData: editTeacher.id
          ? (() => {
              const before = teachers.find((x) => x.id === editTeacher.id);
              return before
                ? Object.fromEntries(
                    Object.keys(payload).map((k) => [
                      k,
                      (before as unknown as Record<string, unknown>)[k] ?? null,
                    ])
                  )
                : undefined;
            })()
          : undefined,
      });
      toast("Faculty saved", { tone: "success" });
      setEditTeacher(null);
      await refreshCore(true);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to save faculty", { tone: "error" });
    } finally {
      setSaving(false);
    }
  };

  const saveStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editStaff?.name?.trim()) return;
    setSaving(true);
    try {
      const payload = {
        name: editStaff.name.trim(),
        post: editStaff.post?.trim() || "Staff",
        mobile: editStaff.mobile?.trim() || null,
        email: editStaff.email?.trim() || null,
        joining_date: editStaff.joining_date || todayISO(),
        active: editStaff.active ?? true,
      };
      const { error } = editStaff.id
        ? await sb.from("staff").update(payload).eq("id", editStaff.id)
        : await sb.from("staff").insert(payload);
      if (error) throw error;
      await logActivity({
        actor: profile,
        action: editStaff.id ? "update" : "create",
        tableName: "staff",
        recordId: editStaff.id || null,
        description: `${editStaff.id ? "Updated" : "Added"} staff: ${payload.name}`,
        beforeData: editStaff.id
          ? (() => {
              const before = staff.find((x) => x.id === editStaff.id);
              return before
                ? Object.fromEntries(
                    Object.keys(payload).map((k) => [
                      k,
                      (before as unknown as Record<string, unknown>)[k] ?? null,
                    ])
                  )
                : undefined;
            })()
          : undefined,
      });
      toast("Staff member saved", { tone: "success" });
      setEditStaff(null);
      await refreshCore(true);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to save staff", { tone: "error" });
    } finally {
      setSaving(false);
    }
  };

  // Inactive/Delete naam likhkar; Active aasan (purana niyam)
  const personAction = (
    table: "teachers" | "staff",
    person: Teacher | StaffMember,
    kind: "inactive" | "delete"
  ) => {
    setNameConfirm({
      name: person.name,
      actionLabel:
        kind === "inactive"
          ? hi
            ? "निष्क्रिय कीजिए"
            : "Make Inactive"
          : hi
            ? "हटाइए (कचरे में)"
            : "Delete (to trash)",
      description:
        kind === "inactive"
          ? hi
            ? "ये निष्क्रिय हो जाएँगे। पहले पूरा नाम लिखिए।"
            : "This person will become inactive. Type the full name first."
          : hi
            ? "ये कचरे में जाएँगे। बाद में Settings के इतिहास से वापस लाए जा सकते हैं। पहले पूरा नाम लिखिए।"
            : "This person will move to trash. They can be restored later from Settings history. Type the full name first.",
      onConfirm: async () => {
        setNameConfirmBusy(true);
        try {
          const patch =
            kind === "inactive"
              ? { active: false }
              : { deleted_at: new Date().toISOString() };
          const { error } = await sb.from(table).update(patch).eq("id", person.id);
          if (error) throw error;
          await logActivity({
            actor: profile,
            action: kind === "inactive" ? "update" : "delete",
            tableName: table,
            recordId: person.id,
            description: `${kind === "inactive" ? "Made inactive" : "Deleted"} ${table === "teachers" ? "teacher" : "staff"}: ${person.name}`,
            beforeData:
              kind === "inactive" ? { active: true } : { deleted_at: null },
          });
          setNameConfirm(null);
          await refreshCore(true);
          toast(
            kind === "inactive"
              ? hi
                ? `${person.name} निष्क्रिय हो गए हैं।`
                : `${person.name} is now inactive.`
              : hi
                ? `${person.name} कचरे में चले गए हैं।`
                : `${person.name} moved to trash.`,
            { tone: "success" }
          );
        } catch (err) {
          toast(err instanceof Error ? err.message : "Failed", { tone: "error" });
        } finally {
          setNameConfirmBusy(false);
        }
      },
    });
  };

  const reactivatePerson = async (
    table: "teachers" | "staff",
    person: Teacher | StaffMember
  ) => {
    const { error } = await sb
      .from(table)
      .update({ active: true })
      .eq("id", person.id);
    if (error) return toast(error.message, { tone: "error" });
    await logActivity({
      actor: profile,
      action: "update",
      tableName: table,
      recordId: person.id,
      description: `Reactivated ${table === "teachers" ? "teacher" : "staff"}: ${person.name}`,
      beforeData: { active: false },
    });
    await refreshCore(true);
    toast(
      hi ? `${person.name} फिर सक्रिय हो गए हैं।` : `${person.name} is active again.`,
      { tone: "success" }
    );
  };

  const savePayroll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payPersonId || !payAmount) return;
    setSaving(true);
    try {
      const payload = {
        teacher_id: payKind === "teacher" ? payPersonId : null,
        staff_id: payKind === "staff" ? payPersonId : null,
        month: monthISO(0),
        type: payType,
        amount: Number(payAmount),
        paid_on: todayISO(),
        method: payMethod,
        receipt_no: makeReceiptNo("SAL"),
        paid_by: profile?.id || null,
      };
      const { data, error } = await sb.from("staff_payments").insert(payload).select().single();
      if (error) throw error;
      toast("Salary recorded", { tone: "success" });
      setPaySheet(false);
      setSlip(data as Record<string, unknown>);
      await loadPayments();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not record payroll", { tone: "error" });
    } finally {
      setSaving(false);
    }
  };

  const getPersonName = (p: Record<string, unknown>) => {
    if (p.teacher_id) return teachers.find((t) => t.id === p.teacher_id)?.name || "Faculty";
    if (p.staff_id) return staff.find((s) => s.id === p.staff_id)?.name || "Staff";
    return "Employee";
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <SegmentedTabs
          active={tab}
          onChange={setTab}
          tabs={[
            { id: "teachers", label: "Faculty", count: teachers.filter((t) => t.active).length },
            { id: "staff", label: "Non-Teaching", count: staff.filter((s) => s.active).length },
            ...(isAdmin ? [{ id: "payroll", label: "Salary & Advances", count: payments.length }] : []),
          ]}
        />
        <div className="flex items-center gap-2">
          {tab === "teachers" && (
            <Button size="sm" onClick={() => setEditTeacher({ active: true, joining_date: todayISO() })}>
              <Plus size={14} /> Add Faculty
            </Button>
          )}
          {tab === "staff" && (
            <Button size="sm" onClick={() => setEditStaff({ active: true, joining_date: todayISO() })}>
              <Plus size={14} /> Add Staff
            </Button>
          )}
          {tab === "payroll" && isAdmin && (
            <Button size="sm" onClick={() => setPaySheet(true)}>
              <Wallet size={14} /> Record Payout
            </Button>
          )}
        </div>
      </div>

      {tab === "teachers" && (
        <Card>
          <SectionHeader title="Teaching Faculty" />
          {teachers.length === 0 ? (
            <EmptyState icon={<Users size={20} />} title="No faculty added yet" />
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
              {teachers.map((tr) => (
                <div key={tr.id} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium text-slate-900 dark:text-white">{tr.name}</div>
                    <div className="text-xs text-slate-500">
                      {[tr.qualification, tr.mobile, tr.email].filter(Boolean).join(" · ") || "Faculty"}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusText tone={tr.active ? "success" : "danger"}>{tr.active ? "Active" : "Inactive"}</StatusText>
                    <Button size="sm" variant="secondary" onClick={() => setEditTeacher(tr)}>Edit</Button>
                    {isManager &&
                      (tr.active ? (
                        <Button size="sm" variant="secondary" onClick={() => personAction("teachers", tr, "inactive")}>
                          <Power size={13} /> {hi ? "निष्क्रिय" : "Inactive"}
                        </Button>
                      ) : (
                        <Button size="sm" variant="secondary" onClick={() => reactivatePerson("teachers", tr)}>
                          <Power size={13} /> {hi ? "सक्रिय कीजिए" : "Activate"}
                        </Button>
                      ))}
                    {isAdmin && (
                      <Button size="sm" variant="secondary" onClick={() => personAction("teachers", tr, "delete")}>
                        <Trash2 size={13} /> {hi ? "हटाइए" : "Delete"}
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {tab === "staff" && (
        <Card>
          <SectionHeader title="Non-Teaching Staff" />
          {staff.length === 0 ? (
            <EmptyState icon={<Briefcase size={20} />} title="No staff added yet" />
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
              {staff.map((st) => (
                <div key={st.id} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium text-slate-900 dark:text-white">{st.name}</div>
                    <div className="text-xs text-slate-500">
                      {[st.post, st.mobile, st.email].filter(Boolean).join(" · ") || "Staff"}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusText tone={st.active ? "success" : "danger"}>{st.active ? "Active" : "Inactive"}</StatusText>
                    <Button size="sm" variant="secondary" onClick={() => setEditStaff(st)}>Edit</Button>
                    {isManager &&
                      (st.active ? (
                        <Button size="sm" variant="secondary" onClick={() => personAction("staff", st, "inactive")}>
                          <Power size={13} /> {hi ? "निष्क्रिय" : "Inactive"}
                        </Button>
                      ) : (
                        <Button size="sm" variant="secondary" onClick={() => reactivatePerson("staff", st)}>
                          <Power size={13} /> {hi ? "सक्रिय कीजिए" : "Activate"}
                        </Button>
                      ))}
                    {isAdmin && (
                      <Button size="sm" variant="secondary" onClick={() => personAction("staff", st, "delete")}>
                        <Trash2 size={13} /> {hi ? "हटाइए" : "Delete"}
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {tab === "payroll" && isAdmin && (
        <Card>
          <SectionHeader title="Salary & Advance Ledger" subtitle="Visible to Administrators only" />
          {payments.length === 0 ? (
            <EmptyState icon={<Wallet size={20} />} title="No payouts recorded" />
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
              {payments.map((p) => (
                <div key={String(p.id)} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium text-slate-900 dark:text-white">
                      {getPersonName(p)}
                    </div>
                    <div className="text-xs text-slate-500 font-mono tabular-nums">
                      {String(p.receipt_no || "")} · {String(p.type || "salary")} · {formatDate(String(p.paid_on || ""))}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-bold tabular-nums">{formatINR(Number(p.amount || 0))}</span>
                    <Button size="sm" variant="secondary" onClick={() => setSlip(p)}>
                      <Printer size={13} /> Slip
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      <Sheet
        open={!!editTeacher}
        onClose={() => setEditTeacher(null)}
        title={editTeacher?.id ? "Edit Faculty" : "Add Faculty Member"}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditTeacher(null)}>Cancel</Button>
            <Button type="submit" form="teacher-form" disabled={saving}>Save</Button>
          </>
        }
      >
        {editTeacher && (
          <form id="teacher-form" onSubmit={saveTeacher} className="space-y-3.5">
            <Field label="Name" required><Input required value={editTeacher.name || ""} onChange={(e) => setEditTeacher({ ...editTeacher, name: e.target.value })} /></Field>
            <Field label="Mobile"><Input type="tel" value={editTeacher.mobile || ""} onChange={(e) => setEditTeacher({ ...editTeacher, mobile: e.target.value })} /></Field>
            <Field label="Registered Login Email"><Input type="email" value={editTeacher.email || ""} onChange={(e) => setEditTeacher({ ...editTeacher, email: e.target.value })} /></Field>
            <Field label="Qualification"><Input value={editTeacher.qualification || ""} onChange={(e) => setEditTeacher({ ...editTeacher, qualification: e.target.value })} /></Field>
          </form>
        )}
      </Sheet>

      <Sheet
        open={!!editStaff}
        onClose={() => setEditStaff(null)}
        title={editStaff?.id ? "Edit Staff" : "Add Non-Teaching Staff"}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditStaff(null)}>Cancel</Button>
            <Button type="submit" form="staff-form" disabled={saving}>Save</Button>
          </>
        }
      >
        {editStaff && (
          <form id="staff-form" onSubmit={saveStaff} className="space-y-3.5">
            <Field label="Name" required><Input required value={editStaff.name || ""} onChange={(e) => setEditStaff({ ...editStaff, name: e.target.value })} /></Field>
            <Field label="Designation / Role"><Input value={editStaff.post || ""} onChange={(e) => setEditStaff({ ...editStaff, post: e.target.value })} placeholder="Clerk, Librarian, Guard..." /></Field>
            <Field label="Mobile"><Input type="tel" value={editStaff.mobile || ""} onChange={(e) => setEditStaff({ ...editStaff, mobile: e.target.value })} /></Field>
            <Field label="Login Email (optional)"><Input type="email" value={editStaff.email || ""} onChange={(e) => setEditStaff({ ...editStaff, email: e.target.value })} /></Field>
          </form>
        )}
      </Sheet>

      <Sheet
        open={paySheet}
        onClose={() => setPaySheet(false)}
        title="Record Salary / Advance"
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setPaySheet(false)}>Cancel</Button>
            <Button type="submit" form="pay-form" disabled={saving}>Save Payout</Button>
          </>
        }
      >
        <form id="pay-form" onSubmit={savePayroll} className="space-y-3.5">
          <Field label="Employee Group">
            <Select value={payKind} onChange={(e) => { setPayKind(e.target.value as "teacher" | "staff"); setPayPersonId(""); }}>
              <option value="teacher">Teaching Faculty</option>
              <option value="staff">Non-Teaching Staff</option>
            </Select>
          </Field>
          <Field label="Employee" required>
            <Select required value={payPersonId} onChange={(e) => setPayPersonId(e.target.value)}>
              <option value="">Select employee</option>
              {(payKind === "teacher" ? teachers : staff).filter((x) => x.active).map((x) => (
                <option key={x.id} value={x.id}>{x.name}</option>
              ))}
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Type">
              <Select value={payType} onChange={(e) => setPayType(e.target.value as "salary" | "advance")}>
                <option value="salary">Salary</option>
                <option value="advance">Advance</option>
              </Select>
            </Field>
            <Field label="Method">
              <Select value={payMethod} onChange={(e) => setPayMethod(e.target.value as typeof payMethod)}>
                <option value="cash">Cash</option>
                <option value="upi">UPI</option>
                <option value="bank">Bank</option>
              </Select>
            </Field>
          </div>
          <Field label="Amount (₹)" required>
            <Input type="number" required value={payAmount} onChange={(e) => setPayAmount(e.target.value)} className="font-mono" />
          </Field>
        </form>
      </Sheet>

      <Sheet
        open={!!slip}
        onClose={() => setSlip(null)}
        title="Salary Slip"
        size="sm"
        footer={<Button onClick={() => window.print()}><Printer size={14} /> Print</Button>}
      >
        {slip && (
          <div className="print-card border border-slate-300 rounded-xl p-5 bg-white text-slate-900 space-y-3">
            <div className="flex items-center gap-3 pb-3 border-b border-slate-200">
              <img src={logoSrc} alt="" className="w-10 h-10 rounded-lg object-cover" />
              <div>
                <div className="font-display font-bold text-navy-900">{ACADEMY_INFO.nameEn}</div>
                <div className="text-[11px] text-slate-600">Salary / Advance Slip</div>
              </div>
            </div>
            <div className="space-y-1.5 text-xs tabular-nums">
              <div className="flex justify-between"><span className="text-slate-500">Receipt</span><span className="font-mono">{String(slip.receipt_no || "")}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Employee</span><span className="font-semibold">{getPersonName(slip)}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Type</span><span className="capitalize">{String(slip.type || "salary")}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Paid On</span><span>{formatDate(String(slip.paid_on || ""))}</span></div>
              <div className="flex justify-between pt-2 border-t border-slate-200 text-sm font-bold text-navy-900">
                <span>Net Paid</span>
                <span className="font-mono">{formatINR(Number(slip.amount || 0))}</span>
              </div>
            </div>
          </div>
        )}
      </Sheet>
      <NameConfirmSheet
        request={nameConfirm}
        hi={hi}
        busy={nameConfirmBusy}
        onClose={() => setNameConfirm(null)}
      />
    </div>
  );
};
export default StaffView;
