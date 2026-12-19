import React, { useEffect, useMemo, useState } from "react";
import {
  Wallet,
  Printer,
  MessageCircle,
  CheckCircle2,
  Download,
  ReceiptIndianRupee,
} from "lucide-react";
import { sb } from "../lib/supabase";
import { useAppData } from "../lib/appContext";
import { useI18n } from "../lib/i18n";
import { invalidateCache } from "../lib/cache";
import { logActivity } from "../lib/activity";
import {
  ACADEMY_INFO,
  downloadFile,
  formatDate,
  formatINR,
  formatMonthLabel,
  makeReceiptNo,
  monthISO,
  todayISO,
  toCSV,
  whatsappUrl,
} from "../lib/utils";
import type { FeePayment, Student } from "../lib/types";
import {
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  SearchSelect,
  SectionHeader,
  SegmentedTabs,
  Select,
  Sheet,
  StatusText,
  TableSkeleton,
  useToast,
} from "../components/ui/Primitives";

export const FeesView: React.FC<{ initialSub?: string }> = ({ initialSub }) => {
  const { students, batches, profile, logoSrc, isManager } = useAppData();
  const { lang, t } = useI18n();
  const { toast } = useToast();

  const [tab, setTab] = useState(
    initialSub === "defaulters"
      ? "defaulters"
      : initialSub === "online"
        ? "online"
        : "collect"
  );
  const [month, setMonth] = useState(monthISO(0));
  const [payments, setPayments] = useState<FeePayment[]>([]);
  const [onlineReqs, setOnlineReqs] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(false);

  // Collect form
  const [studentId, setStudentId] = useState("");
  const [amountPaid, setAmountPaid] = useState("");
  const [lateFee, setLateFee] = useState("0");
  const [waiveLate, setWaiveLate] = useState(false);
  const [method, setMethod] = useState<"cash" | "upi" | "bank" | "other">("cash");
  const [paidOn, setPaidOn] = useState(todayISO());
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [receipt, setReceipt] = useState<FeePayment | null>(null);

  const batchMap = useMemo(() => {
    const m = new Map<string, (typeof batches)[number]>();
    batches.forEach((b) => m.set(b.id, b));
    return m;
  }, [batches]);

  const studentMap = useMemo(() => {
    const m = new Map<string, Student>();
    students.forEach((s) => m.set(s.id, s));
    return m;
  }, [students]);

  const loadPayments = async () => {
    setLoading(true);
    try {
      const [payRes, reqRes] = await Promise.all([
        sb
          .from("fees_payments")
          .select("*")
          .is("deleted_at", null)
          .order("created_at", { ascending: false })
          .limit(300),
        sb
          .from("online_payment_requests")
          .select("*")
          .eq("status", "pending")
          .is("deleted_at", null)
          .order("created_at", { ascending: false }),
      ]);
      setPayments((payRes.data as FeePayment[]) || []);
      setOnlineReqs((reqRes.data as Array<Record<string, unknown>>) || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPayments();
  }, []);

  const selectedStudent = studentMap.get(studentId);
  const selectedBatch = selectedStudent?.batch_id
    ? batchMap.get(selectedStudent.batch_id)
    : undefined;
  const baseFee = Number(
    selectedStudent?.fee_amount ?? selectedBatch?.monthly_fee ?? selectedBatch?.fee_amount ?? 0
  );
  const discount = Number(selectedStudent?.discount || 0);
  const netTuition = Math.max(0, baseFee - discount);
  const alreadyPaidForMonth = useMemo(() => {
    if (!studentId) return 0;
    return payments
      .filter((p) => p.student_id === studentId && (p.month || "").slice(0, 7) === month)
      .reduce((s, p) => s + Number(p.amount_paid || 0), 0);
  }, [payments, studentId, month]);

  // Pre-fill when student or month changes
  useEffect(() => {
    if (!studentId) return;
    const isPastDue = new Date().getDate() > 7 && month === monthISO(0);
    const lf = isPastDue && alreadyPaidForMonth === 0 ? 100 : 0;
    setLateFee(String(lf));
    setWaiveLate(false);
    const dueNow = Math.max(0, netTuition - alreadyPaidForMonth) + lf;
    setAmountPaid(String(dueNow));
  }, [studentId, month, netTuition, alreadyPaidForMonth]);

  const handleCollect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!studentId) return toast("Please select a student first", { tone: "error" });
    const paid = Number(amountPaid || 0);
    if (paid <= 0) return toast("Enter a valid payment amount", { tone: "error" });
    setSaving(true);
    try {
      const lf = waiveLate ? 0 : Number(lateFee || 0);
      const payload = {
        student_id: studentId,
        month,
        amount_due: netTuition + lf,
        amount_paid: paid,
        late_fee: lf,
        late_fee_waived: waiveLate,
        paid_on: paidOn,
        method,
        receipt_no: makeReceiptNo("TPA"),
        note: note.trim() || null,
        collected_by: profile?.id || null,
      };
      const { data, error } = await sb
        .from("fees_payments")
        .insert(payload)
        .select()
        .single();
      if (error) throw error;
      invalidateCache("dash:");
      await logActivity({
        actor: profile,
        action: "payment",
        tableName: "fees_payments",
        recordId: data?.id,
        description: `Collected ${formatINR(paid)} from ${selectedStudent?.name} (${month})`,
      });
      toast(`Fee recorded — ${payload.receipt_no}`, { tone: "success" });
      setReceipt(data as FeePayment);
      setNote("");
      await loadPayments();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not record fee", { tone: "error" });
    } finally {
      setSaving(false);
    }
  };

  const confirmOnlineRequest = async (id: string) => {
    try {
      const { error } = await sb.rpc("confirm_online_payment", { p_request: id });
      if (error) throw error;
      invalidateCache("dash:");
      toast("Online payment confirmed", { tone: "success" });
      await loadPayments();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not confirm request", { tone: "error" });
    }
  };

  const defaulters = useMemo(() => {
    const paidMap = new Map<string, number>();
    payments
      .filter((p) => (p.month || "").slice(0, 7) === month)
      .forEach((p) => {
        paidMap.set(p.student_id, (paidMap.get(p.student_id) || 0) + Number(p.amount_paid || 0));
      });
    return students
      .filter((s) => s.active)
      .map((s) => {
        const b = s.batch_id ? batchMap.get(s.batch_id) : undefined;
        const expected = Math.max(
          0,
          Number(s.fee_amount ?? b?.monthly_fee ?? b?.fee_amount ?? 0) - Number(s.discount || 0)
        );
        const paid = paidMap.get(s.id) || 0;
        const due = Math.max(0, expected - paid);
        return { student: s, batchName: b?.name || "—", expected, paid, due };
      })
      .filter((r) => r.due > 0)
      .sort((a, b) => b.due - a.due);
  }, [students, payments, month, batchMap]);

  const monthReceipts = useMemo(
    () => payments.filter((p) => (p.month || "").slice(0, 7) === month),
    [payments, month]
  );

  const exportFeesCSV = () => {
    downloadFile(
      `fees-${month}.csv`,
      toCSV(
        monthReceipts.map((p) => ({
          receipt_no: p.receipt_no || "",
          student: studentMap.get(p.student_id)?.name || p.student_id,
          month: p.month,
          amount_due: p.amount_due ?? 0,
          amount_paid: p.amount_paid,
          late_fee: p.late_fee ?? 0,
          method: p.method,
          paid_on: p.paid_on,
          note: p.note || "",
        }))
      )
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <SegmentedTabs
          active={tab}
          onChange={setTab}
          tabs={[
            { id: "collect", label: "Collect Fee" },
            { id: "defaulters", label: "Defaulters", count: defaulters.length },
            { id: "history", label: "Receipts", count: monthReceipts.length },
            { id: "online", label: "Online Requests", count: onlineReqs.length },
          ]}
        />
        <div className="flex items-center gap-2">
          <Input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="w-auto tabular-nums"
          />
          <Button variant="secondary" size="sm" onClick={exportFeesCSV}>
            <Download size={14} /> CSV
          </Button>
        </div>
      </div>

      {tab === "collect" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <Card className="lg:col-span-7">
            <SectionHeader
              title="Record Fee Payment"
              subtitle={`Billing cycle: ${formatMonthLabel(month, lang)}`}
            />
            <form onSubmit={handleCollect} className="space-y-4">
              <Field label="Select Student" required>
                <SearchSelect
                  value={studentId}
                  onChange={setStudentId}
                  placeholder="Type student name, admission no., or phone..."
                  options={students
                    .filter((s) => s.active)
                    .map((s) => ({
                      id: s.id,
                      label: s.name,
                      sub: [batchMap.get(s.batch_id || "")?.name, s.admission_no, s.mobile]
                        .filter(Boolean)
                        .join(" · "),
                    }))}
                />
              </Field>

              {selectedStudent && (
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#0D1626] border border-slate-200 dark:border-[#1F2F47] grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs tabular-nums">
                  <div>
                    <div className="text-slate-500">Base Tuition</div>
                    <div className="font-mono font-semibold text-slate-900 dark:text-white mt-0.5">
                      {formatINR(baseFee)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Discount</div>
                    <div className="font-mono font-semibold text-slate-900 dark:text-white mt-0.5">
                      {formatINR(discount)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Already Paid</div>
                    <div className="font-mono font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5">
                      {formatINR(alreadyPaidForMonth)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Balance Due</div>
                    <div className="font-mono font-semibold text-rose-700 dark:text-rose-400 mt-0.5">
                      {formatINR(Math.max(0, netTuition - alreadyPaidForMonth))}
                    </div>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Amount Received (₹)" required>
                  <Input
                    type="number"
                    required
                    min="1"
                    value={amountPaid}
                    onChange={(e) => setAmountPaid(e.target.value)}
                    className="font-mono tabular-nums"
                  />
                </Field>
                <Field label="Late Fee (₹)">
                  <div className="flex items-center gap-2">
                    <Input
                      type="number"
                      min="0"
                      disabled={waiveLate}
                      value={waiveLate ? "0" : lateFee}
                      onChange={(e) => setLateFee(e.target.value)}
                      className="font-mono tabular-nums"
                    />
                    <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 shrink-0 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={waiveLate}
                        onChange={(e) => setWaiveLate(e.target.checked)}
                      />
                      Waive
                    </label>
                  </div>
                </Field>
                <Field label="Payment Date">
                  <Input type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
                </Field>
                <Field label="Payment Method">
                  <Select
                    value={method}
                    onChange={(e) => setMethod(e.target.value as typeof method)}
                  >
                    <option value="cash">Cash</option>
                    <option value="upi">UPI</option>
                    <option value="bank">Bank Transfer</option>
                    <option value="other">Other</option>
                  </Select>
                </Field>
              </div>

              <Field label="Note (optional)">
                <Input
                  placeholder="Reference number, installment note..."
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </Field>

              <Button type="submit" size="lg" disabled={saving} className="w-full sm:w-auto">
                <Wallet size={16} />
                {saving ? t("saving") : "Save & Generate Receipt"}
              </Button>
            </form>
          </Card>

          <Card className="lg:col-span-5">
            <SectionHeader title="Latest Collections" subtitle={formatMonthLabel(month, lang)} />
            {loading ? (
              <TableSkeleton rows={5} />
            ) : monthReceipts.length === 0 ? (
              <EmptyState icon={<ReceiptIndianRupee size={20} />} title="No payments for this month" />
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
                {monthReceipts.slice(0, 8).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setReceipt(p)}
                    className="w-full py-2.5 flex items-center justify-between gap-2 text-left hover:opacity-80 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 dark:text-white truncate">
                        {studentMap.get(p.student_id)?.name || "Student"}
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                        {p.receipt_no || "Receipt"} · {formatDate(p.paid_on)} · {p.method.toUpperCase()}
                      </div>
                    </div>
                    <span className="font-mono text-sm font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums shrink-0">
                      {formatINR(p.amount_paid)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {tab === "defaulters" && (
        <Card>
          <SectionHeader
            title={`Pending Fees — ${formatMonthLabel(month, lang)}`}
            subtitle={`${defaulters.length} students with remaining balance`}
          />
          {defaulters.length === 0 ? (
            <EmptyState
              icon={<CheckCircle2 size={20} />}
              title="All clear for this month"
              description="No pending tuition balances remain."
            />
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
              {defaulters.map((d) => (
                <div
                  key={d.student.id}
                  className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-slate-900 dark:text-white truncate">
                        {d.student.name}
                      </span>
                      <StatusText tone={d.paid > 0 ? "warning" : "danger"}>
                        {d.paid > 0 ? "Partial" : "Unpaid"}
                      </StatusText>
                    </div>
                    <div className="text-xs text-slate-500 tabular-nums">
                      {d.batchName} · Expected {formatINR(d.expected)} · Paid {formatINR(d.paid)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono text-sm font-bold text-rose-700 dark:text-rose-400 tabular-nums mr-1">
                      {formatINR(d.due)}
                    </span>
                    <Button
                      size="sm"
                      onClick={() => {
                        setStudentId(d.student.id);
                        setTab("collect");
                      }}
                    >
                      Collect
                    </Button>
                    {d.student.mobile && (
                      <a
                        href={whatsappUrl(
                          d.student.mobile,
                          `Fee reminder from ${ACADEMY_INFO.nameEn}: ₹${d.due} is pending for ${formatMonthLabel(month, lang)} for ${d.student.name}. Helpline: ${ACADEMY_INFO.phone}`
                        )}
                        target="_blank"
                        rel="noreferrer"
                        className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400"
                      >
                        <MessageCircle size={13} /> Remind
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {tab === "history" && (
        <Card>
          <SectionHeader title={`Receipts — ${formatMonthLabel(month, lang)}`} />
          {monthReceipts.length === 0 ? (
            <EmptyState icon={<ReceiptIndianRupee size={20} />} title="No receipts recorded" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-[#1F2F47] text-left text-xs font-medium text-slate-500">
                    <th className="py-2 pr-3">Receipt</th>
                    <th className="py-2 px-3">Student</th>
                    <th className="py-2 px-3">Date</th>
                    <th className="py-2 px-3">Method</th>
                    <th className="py-2 px-3 text-right">Amount</th>
                    <th className="py-2 pl-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#1A2940]">
                  {monthReceipts.map((p) => (
                    <tr key={p.id}>
                      <td className="py-2.5 pr-3 font-mono text-xs tabular-nums">
                        {p.receipt_no || "—"}
                      </td>
                      <td className="py-2.5 px-3 font-medium">
                        {studentMap.get(p.student_id)?.name || "Student"}
                      </td>
                      <td className="py-2.5 px-3 text-xs text-slate-500 tabular-nums">
                        {formatDate(p.paid_on)}
                      </td>
                      <td className="py-2.5 px-3 text-xs uppercase text-slate-500">{p.method}</td>
                      <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums">
                        {formatINR(p.amount_paid)}
                      </td>
                      <td className="py-2.5 pl-3 text-right">
                        <Button size="sm" variant="secondary" onClick={() => setReceipt(p)}>
                          <Printer size={13} /> View
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {tab === "online" && (
        <Card>
          <SectionHeader title="Online Payment Requests" subtitle="Pending UPI submissions awaiting confirmation" />
          {onlineReqs.length === 0 ? (
            <EmptyState icon={<CheckCircle2 size={20} />} title="No pending requests" />
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
              {onlineReqs.map((req) => (
                <div key={String(req.id)} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium text-slate-900 dark:text-white">
                      {String(req.payer_name || "Parent submission")}
                    </div>
                    <div className="text-xs text-slate-500 font-mono tabular-nums">
                      UTR: {String(req.utr || "—")} · {String(req.month || "")}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-mono font-bold tabular-nums">
                      {formatINR(Number(req.amount || 0))}
                    </span>
                    {isManager && (
                      <Button size="sm" onClick={() => confirmOnlineRequest(String(req.id))}>
                        Confirm
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* Printable Receipt Modal */}
      <Sheet
        open={!!receipt}
        onClose={() => setReceipt(null)}
        title="Fee Receipt"
        subtitle={receipt?.receipt_no || undefined}
        size="sm"
        footer={
          <>
            {receipt && studentMap.get(receipt.student_id)?.mobile && (
              <a
                href={whatsappUrl(
                  studentMap.get(receipt.student_id)?.mobile,
                  `Fee Receipt (${receipt.receipt_no}) — ${ACADEMY_INFO.nameEn}\nStudent: ${studentMap.get(receipt.student_id)?.name}\nMonth: ${formatMonthLabel(receipt.month, lang)}\nPaid: ${formatINR(receipt.amount_paid)}\nDate: ${formatDate(receipt.paid_on)}`
                )}
                target="_blank"
                rel="noreferrer"
                className="min-h-[40px] px-4 rounded-lg bg-emerald-700 text-white text-xs font-medium inline-flex items-center gap-1.5"
              >
                <MessageCircle size={14} /> WhatsApp
              </a>
            )}
            <Button onClick={() => window.print()}>
              <Printer size={14} /> {t("print")}
            </Button>
          </>
        }
      >
        {receipt && (
          <div className="print-card border border-slate-300 rounded-xl p-5 bg-white text-slate-900 space-y-3">
            <div className="flex items-center gap-3 pb-3 border-b border-slate-200">
              <img src={logoSrc} alt="Logo" className="w-10 h-10 rounded-lg object-cover" />
              <div>
                <div className="font-display font-bold text-navy-900">{ACADEMY_INFO.nameEn}</div>
                <div className="text-[11px] text-slate-600 tabular-nums">
                  {ACADEMY_INFO.phone} · {ACADEMY_INFO.website}
                </div>
              </div>
            </div>
            <div className="space-y-1.5 text-xs tabular-nums">
              <div className="flex justify-between"><span className="text-slate-500">Receipt No</span><span className="font-mono font-semibold">{receipt.receipt_no}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Student</span><span className="font-semibold">{studentMap.get(receipt.student_id)?.name}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Billing Month</span><span>{formatMonthLabel(receipt.month, lang)}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Date Paid</span><span>{formatDate(receipt.paid_on)}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Method</span><span className="uppercase">{receipt.method}</span></div>
              {Number(receipt.late_fee || 0) > 0 && (
                <div className="flex justify-between"><span className="text-slate-500">Late Fee</span><span className="font-mono">{formatINR(receipt.late_fee)}</span></div>
              )}
              <div className="flex justify-between pt-2 border-t border-slate-200 text-sm font-bold text-navy-900">
                <span>Amount Paid</span>
                <span className="font-mono">{formatINR(receipt.amount_paid)}</span>
              </div>
            </div>
          </div>
        )}
      </Sheet>
    </div>
  );
};
export default FeesView;
