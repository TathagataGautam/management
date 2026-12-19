import React, { useEffect, useMemo, useState } from "react";
import { Plus, TrendingUp, TrendingDown, PiggyBank, Repeat } from "lucide-react";
import { sb } from "../lib/supabase";
import { useAppData } from "../lib/appContext";
import { formatDate, formatINR, monthISO, todayISO } from "../lib/utils";
import type { ExpenseEntry, IncomeEntry, RecurringExpense } from "../lib/types";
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
  StatCard,
  useToast,
} from "../components/ui/Primitives";

export const AccountsView: React.FC = () => {
  const { sessions, profile, isAdmin } = useAppData();
  const { toast } = useToast();

  const [tab, setTab] = useState("overview");
  const [month, setMonth] = useState(monthISO(0));
  const [incomes, setIncomes] = useState<IncomeEntry[]>([]);
  const [expenses, setExpenses] = useState<ExpenseEntry[]>([]);
  const [feeSum, setFeeSum] = useState(0);
  const [recurring, setRecurring] = useState<RecurringExpense[]>([]);

  const [addIncome, setAddIncome] = useState(false);
  const [addExpense, setAddExpense] = useState(false);
  const [category, setCategory] = useState("rent");
  const [amount, setAmount] = useState("");
  const [paidTo, setPaidTo] = useState("");
  const [note, setNote] = useState("");
  const [method, setMethod] = useState("cash");
  const [entryDate, setEntryDate] = useState(todayISO());
  const [saving, setSaving] = useState(false);

  const load = async () => {
    const [incRes, expRes, feeRes, recRes] = await Promise.all([
      sb.from("income_entries").select("*").is("deleted_at", null).order("date", { ascending: false }).limit(200),
      sb.from("expenses").select("*").is("deleted_at", null).order("date", { ascending: false }).limit(200),
      sb.from("fees_payments").select("amount_paid,month").is("deleted_at", null).eq("month", month),
      sb.from("recurring_expenses").select("*").is("deleted_at", null).eq("active", true),
    ]);
    setIncomes((incRes.data as IncomeEntry[]) || []);
    setExpenses((expRes.data as ExpenseEntry[]) || []);
    setFeeSum(((feeRes.data || []) as Array<{ amount_paid: number }>).reduce((s, r) => s + Number(r.amount_paid || 0), 0));
    setRecurring((recRes.data as RecurringExpense[]) || []);
  };

  useEffect(() => {
    load();
  }, [month]);

  const monthIncomes = useMemo(() => incomes.filter((i) => (i.date || "").slice(0, 7) === month), [incomes, month]);
  const monthExpenses = useMemo(
    () =>
      expenses.filter(
        (e) =>
          (e.date || "").slice(0, 7) === month &&
          (isAdmin || e.category.toLowerCase() !== "salary")
      ),
    [expenses, month, isAdmin]
  );

  const totalIncome = feeSum + monthIncomes.reduce((s, i) => s + Number(i.amount || 0), 0);
  const totalExpense = monthExpenses.reduce((s, e) => s + Number(e.amount || 0), 0);
  const net = totalIncome - totalExpense;
  const currentSession = sessions.find((s) => s.is_current) || sessions[0];

  const submitEntry = async (kind: "income" | "expense", e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (kind === "income") {
        const { error } = await sb.from("income_entries").insert({
          date: entryDate,
          category,
          amount: Number(amount),
          note: note.trim() || null,
          method,
          session_id: currentSession?.id || null,
          created_by: profile?.id || null,
        });
        if (error) throw error;
        toast("Income added", { tone: "success" });
        setAddIncome(false);
      } else {
        const { error } = await sb.from("expenses").insert({
          date: entryDate,
          category,
          amount: Number(amount),
          paid_to: paidTo.trim() || null,
          note: note.trim() || null,
          method,
          month,
          session_id: currentSession?.id || null,
          created_by: profile?.id || null,
        });
        if (error) throw error;
        toast("Expense added", { tone: "success" });
        setAddExpense(false);
      }
      setAmount("");
      setNote("");
      setPaidTo("");
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Save failed", { tone: "error" });
    } finally {
      setSaving(false);
    }
  };

  const applyRecurring = async () => {
    const existingIds = new Set(monthExpenses.map((e) => e.recurring_id).filter(Boolean));
    const missing = recurring.filter((r) => !existingIds.has(r.id) && (isAdmin || r.category.toLowerCase() !== "salary"));
    if (missing.length === 0) return toast("All recurring expenses already added for this month");
    const rows = missing.map((r) => ({
      date: `${month}-${String(Math.min(28, r.day_of_month || 1)).padStart(2, "0")}`,
      category: r.category,
      amount: r.amount,
      paid_to: r.paid_to || null,
      method: r.method || "cash",
      note: r.note || r.name,
      recurring_id: r.id,
      month,
      session_id: currentSession?.id || null,
      created_by: profile?.id || null,
    }));
    const { error } = await sb.from("expenses").insert(rows);
    if (error) return toast(error.message, { tone: "error" });
    toast(`Added ${rows.length} recurring expenses`, { tone: "success" });
    await load();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <SegmentedTabs
          active={tab}
          onChange={setTab}
          tabs={[
            { id: "overview", label: "Summary" },
            { id: "expenses", label: "Expenses", count: monthExpenses.length },
            { id: "recurring", label: "Recurring", count: recurring.length },
          ]}
        />
        <div className="flex items-center gap-2 flex-wrap">
          <Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="w-auto tabular-nums" />
          <Button size="sm" variant="secondary" onClick={() => { setCategory("other"); setAddIncome(true); }}>
            <Plus size={14} /> Income
          </Button>
          <Button size="sm" onClick={() => { setCategory("rent"); setAddExpense(true); }}>
            <Plus size={14} /> Expense
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
        <StatCard label="Total Income" value={formatINR(totalIncome)} meta={`Includes ${formatINR(feeSum)} tuition fees`} icon={<TrendingUp size={18} />} tone="emerald" />
        <StatCard label="Total Expenses" value={formatINR(totalExpense)} meta={`${monthExpenses.length} entries`} icon={<TrendingDown size={18} />} tone="rose" />
        <StatCard label="Net Balance" value={formatINR(net)} meta={currentSession ? `Session ${currentSession.name}` : "Current month"} icon={<PiggyBank size={18} />} tone="gold" />
      </div>

      {tab === "overview" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card>
            <SectionHeader title="Manual Income Entries" />
            {monthIncomes.length === 0 ? (
              <EmptyState icon={<TrendingUp size={18} />} title="No extra income entries" />
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
                {monthIncomes.map((i) => (
                  <div key={i.id} className="py-2.5 flex justify-between gap-2 text-sm">
                    <div>
                      <div className="font-medium capitalize">{i.category}</div>
                      <div className="text-xs text-slate-500">{formatDate(i.date)} {i.note ? `· ${i.note}` : ""}</div>
                    </div>
                    <span className="font-mono font-semibold text-emerald-700 tabular-nums">{formatINR(i.amount)}</span>
                  </div>
                ))}
              </div>
            )}
          </Card>
          <Card>
            <SectionHeader title="Recent Expenses" />
            {monthExpenses.length === 0 ? (
              <EmptyState icon={<TrendingDown size={18} />} title="No expenses recorded" />
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
                {monthExpenses.slice(0, 8).map((e) => (
                  <div key={e.id} className="py-2.5 flex justify-between gap-2 text-sm">
                    <div>
                      <div className="font-medium capitalize">{e.category}</div>
                      <div className="text-xs text-slate-500">{formatDate(e.date)} {e.paid_to ? `· ${e.paid_to}` : ""}</div>
                    </div>
                    <span className="font-mono font-semibold text-rose-700 tabular-nums">{formatINR(e.amount)}</span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {tab === "expenses" && (
        <Card>
          <SectionHeader title="All Monthly Expenses" />
          <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
            {monthExpenses.map((e) => (
              <div key={e.id} className="py-2.5 flex items-center justify-between gap-3 text-sm">
                <div>
                  <div className="font-medium capitalize">{e.category} {e.paid_to ? `— ${e.paid_to}` : ""}</div>
                  <div className="text-xs text-slate-500">{formatDate(e.date)} · {e.method.toUpperCase()} {e.note ? `· ${e.note}` : ""}</div>
                </div>
                <span className="font-mono font-bold tabular-nums">{formatINR(e.amount)}</span>
              </div>
            ))}
          </div>
        </Card>
      )}

      {tab === "recurring" && (
        <Card>
          <SectionHeader
            title="Recurring Monthly Expenses"
            action={
              <Button size="sm" onClick={applyRecurring}>
                <Repeat size={14} /> Apply for {month}
              </Button>
            }
          />
          {recurring.length === 0 ? (
            <EmptyState icon={<Repeat size={18} />} title="No recurring expenses configured" />
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
              {recurring.map((r) => (
                <div key={r.id} className="py-3 flex items-center justify-between text-sm">
                  <div>
                    <div className="font-medium">{r.name}</div>
                    <div className="text-xs text-slate-500 capitalize">{r.category} · Day {r.day_of_month}</div>
                  </div>
                  <span className="font-mono font-semibold tabular-nums">{formatINR(r.amount)}</span>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      <Sheet
        open={addIncome}
        onClose={() => setAddIncome(false)}
        title="Add Income Entry"
        size="sm"
        footer={<Button type="submit" form="inc-form" disabled={saving}>Save</Button>}
      >
        <form id="inc-form" onSubmit={(e) => submitEntry("income", e)} className="space-y-3.5">
          <Field label="Date"><Input type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} /></Field>
          <Field label="Category"><Input value={category} onChange={(e) => setCategory(e.target.value)} /></Field>
          <Field label="Amount (₹)" required><Input type="number" required value={amount} onChange={(e) => setAmount(e.target.value)} className="font-mono" /></Field>
          <Field label="Method"><Select value={method} onChange={(e) => setMethod(e.target.value)}><option value="cash">Cash</option><option value="upi">UPI</option><option value="bank">Bank</option></Select></Field>
          <Field label="Note"><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        </form>
      </Sheet>

      <Sheet
        open={addExpense}
        onClose={() => setAddExpense(false)}
        title="Add Expense"
        size="sm"
        footer={<Button type="submit" form="exp-form" disabled={saving}>Save</Button>}
      >
        <form id="exp-form" onSubmit={(e) => submitEntry("expense", e)} className="space-y-3.5">
          <Field label="Date"><Input type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} /></Field>
          <Field label="Category">
            <Select value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="rent">Rent</option>
              <option value="electricity">Electricity</option>
              <option value="internet">Internet</option>
              <option value="printing">Printing</option>
              {isAdmin && <option value="salary">Salary</option>}
              <option value="other">Other</option>
            </Select>
          </Field>
          <Field label="Amount (₹)" required><Input type="number" required value={amount} onChange={(e) => setAmount(e.target.value)} className="font-mono" /></Field>
          <Field label="Paid To"><Input value={paidTo} onChange={(e) => setPaidTo(e.target.value)} /></Field>
          <Field label="Method"><Select value={method} onChange={(e) => setMethod(e.target.value)}><option value="cash">Cash</option><option value="upi">UPI</option><option value="bank">Bank</option></Select></Field>
          <Field label="Note"><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        </form>
      </Sheet>
    </div>
  );
};
export default AccountsView;
