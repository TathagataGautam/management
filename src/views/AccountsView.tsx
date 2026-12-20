import React, { useEffect, useMemo, useState } from "react";
import { Plus, TrendingUp, TrendingDown, PiggyBank, Repeat, Download, Lock, Pencil, Trash2, Search } from "lucide-react";
import { sb } from "../lib/supabase";
import { logActivity } from "../lib/activity";
import { useAppData } from "../lib/appContext";
import { useI18n } from "../lib/i18n";
import {
  downloadFile,
  formatDate,
  formatINR,
  formatMonthLabel,
  monthISO,
  toCSV,
  todayISO,
} from "../lib/utils";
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
import { SessionsPanel } from "../components/port/AccountsSessions";

// Hisab ki gehrai (feature-gap dhara 11 + 6/14):
// - Satra chunav: satra ke pehle mahine se 12 mahine ki varshik talika.
//   Fees/library/vetan apne `month` column se, manual aay/kharch apni
//   tithi se gine jate hain (purana fees wala niyam hi aage badhaya hai).
// - Kharch ka bantwara: vetan + agrim (staff_payments) aur kharch
//   (expenses), jisme lage hue sthayi kharch (recurring_id wale) alag
//   dikhte hain. Sthayi kharch ka template dobara nahi gina jata,
//   warna lagne ke baad wahi rakam do baar gin jayegi.
// - Kul sangrah, kul yog aur vetan sirf Admin ko. Principal ko koi
//   kul yog nahi dikhta aur vetan/fees/library ka data unke liye
//   manga hi nahi jata (asli rok RLS se hai, ye sirf screen ki rok hai).

interface FeeRow {
  month: string;
  amount_paid: number;
  paid_on?: string | null;
}

interface LibraryRow {
  month: string;
  amount: number;
  paid_on?: string | null;
}

interface StaffPayRow {
  id: string;
  teacher_id?: string | null;
  staff_id?: string | null;
  month?: string | null;
  type?: string | null;
  amount: number;
  paid_on?: string | null;
  method?: string | null;
  receipt_no?: string | null;
}

interface MonthSummary {
  month: string;
  fees: number;
  library: number;
  manual: number;
  income: number;
  salary: number;
  advance: number;
  recurringApplied: number;
  otherExpenses: number;
  expense: number;
  net: number;
}

const addMonths = (ym: string, n: number): string => {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

const monthRange = (startYm: string, count = 12): string[] =>
  Array.from({ length: count }, (_, i) => addMonths(startYm, i));

const fmtSigned = (n: number): string => (n < 0 ? `−${formatINR(-n)}` : formatINR(n));

export const AccountsView: React.FC<{ initialSub?: string }> = ({ initialSub }) => {
  const { sessions, teachers, staff, profile, isAdmin, isManager } = useAppData();
  const { lang } = useI18n();
  const hi = lang === "hi";
  const { toast } = useToast();

  const [tab, setTab] = useState(initialSub === "sessions" ? "sessions" : "overview");
  const [month, setMonth] = useState(monthISO(0));
  const [sessionId, setSessionId] = useState("");
  const [loading, setLoading] = useState(true);
  const [incomes, setIncomes] = useState<IncomeEntry[]>([]);
  const [expenses, setExpenses] = useState<ExpenseEntry[]>([]);
  const [feeRows, setFeeRows] = useState<FeeRow[]>([]);
  const [libraryRows, setLibraryRows] = useState<LibraryRow[]>([]);
  const [staffPays, setStaffPays] = useState<StaffPayRow[]>([]);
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
  // Badlav ke liye chuni entry (aay/kharch)
  const [editEntry, setEditEntry] = useState<{
    kind: "income" | "expense";
    id: string;
  } | null>(null);
  // Kharch khoj + shreni chhantni
  const [expenseQuery, setExpenseQuery] = useState("");
  const [expenseCat, setExpenseCat] = useState("");
  // Varshik: satra ya calendar varsh (Jan–Dec)
  const [yearMode, setYearMode] = useState<"session" | "calendar">("session");
  const [calYear, setCalYear] = useState(monthISO(0).slice(0, 4));
  // Sthayi kharch jodna/badlana
  const [recFormOpen, setRecFormOpen] = useState(false);
  const [recEditId, setRecEditId] = useState<string | null>(null);
  const [recName, setRecName] = useState("");
  const [recCategory, setRecCategory] = useState("rent");
  const [recAmount, setRecAmount] = useState("");
  const [recDay, setRecDay] = useState("1");
  const [recPaidTo, setRecPaidTo] = useState("");
  const [recMethod, setRecMethod] = useState("cash");
  const [recNote, setRecNote] = useState("");

  const selectedSession =
    sessions.find((s) => s.id === sessionId) ||
    sessions.find((s) => s.is_current) ||
    sessions[0] ||
    null;

  // Varshik 12 mahine: satra ke aarambh mahine se; satra na ho to
  // chune mahine ke calendar varsh se.
  const yearStartYm =
    yearMode === "calendar"
      ? `${calYear}-01`
      : selectedSession?.start_date
        ? selectedSession.start_date.slice(0, 7)
        : `${month.slice(0, 4)}-01`;
  const yearMonths = useMemo(() => monthRange(yearStartYm, 12), [yearStartYm]);
  const rangeStart = `${yearMonths[0]}-01`;
  const rangeEnd = `${addMonths(yearMonths[11], 1)}-01`;

  const sessionStartYm = selectedSession?.start_date?.slice(0, 7) || "";
  const sessionEndYm = selectedSession?.end_date?.slice(0, 7) || "";

  // Mahina satra ke bahar ho (jaise purana satra chuna) to use satra
  // ke andar le aaiye, warna khali hisab dikhega.
  useEffect(() => {
    if (yearMode === "calendar") return;
    if (!selectedSession || !sessionStartYm || !sessionEndYm) return;
    if (month < sessionStartYm || month > sessionEndYm) {
      const now = monthISO(0);
      setMonth(now >= sessionStartYm && now <= sessionEndYm ? now : sessionStartYm);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSession?.id, yearMode]);

  const load = async () => {
    setLoading(true);
    try {
      const months = monthRange(rangeStart.slice(0, 7), 12);
      const empty = Promise.resolve({ data: [] as never[] });
      const [incRes, expRes, feeRes, libRes, payRes, recRes] = await Promise.all([
        sb
          .from("income_entries")
          .select("*")
          .is("deleted_at", null)
          .gte("date", rangeStart)
          .lt("date", rangeEnd)
          .order("date", { ascending: false })
          .limit(2000),
        sb
          .from("expenses")
          .select("*")
          .is("deleted_at", null)
          .gte("date", rangeStart)
          .lt("date", rangeEnd)
          .order("date", { ascending: false })
          .limit(2000),
        // Kul sangrah aur vetan sirf Admin ke liye manga jata hai.
        // Aay/kharch bhugtan tithi (paid_on) ke mahine se gina
        // jayega — fees kis mahine ki hai, usse nahi.
        isAdmin
          ? sb
              .from("fees_payments")
              .select("amount_paid,month,paid_on")
              .is("deleted_at", null)
              .gte("paid_on", rangeStart)
              .lt("paid_on", rangeEnd)
              .limit(10000)
          : empty,
        isAdmin
          ? sb
              .from("library_payments")
              .select("amount,month,paid_on")
              .is("deleted_at", null)
              .gte("paid_on", rangeStart)
              .lt("paid_on", rangeEnd)
              .limit(10000)
          : empty,
        isAdmin
          ? sb
              .from("staff_payments")
              .select("id,teacher_id,staff_id,month,type,amount,paid_on,method,receipt_no")
              .is("deleted_at", null)
              .gte("paid_on", rangeStart)
              .lt("paid_on", rangeEnd)
              .order("paid_on", { ascending: false })
              .limit(5000)
          : empty,
        // Band sthayi kharch bhi dikhenge (chalu karne ke liye)
        sb.from("recurring_expenses").select("*").is("deleted_at", null).order("name"),
      ]);
      setIncomes((incRes.data as IncomeEntry[]) || []);
      setExpenses((expRes.data as ExpenseEntry[]) || []);
      setFeeRows((feeRes.data as FeeRow[]) || []);
      setLibraryRows((libRes.data as LibraryRow[]) || []);
      setStaffPays((payRes.data as StaffPayRow[]) || []);
      setRecurring((recRes.data as RecurringExpense[]) || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rangeStart, rangeEnd, isAdmin]);

  const summaries = useMemo<MonthSummary[]>(() => {
    const blank = (m: string): MonthSummary => ({
      month: m,
      fees: 0,
      library: 0,
      manual: 0,
      income: 0,
      salary: 0,
      advance: 0,
      recurringApplied: 0,
      otherExpenses: 0,
      expense: 0,
      net: 0,
    });
    const byMonth = new Map<string, MonthSummary>(yearMonths.map((m) => [m, blank(m)]));
    const row = (m?: string | null) => (m ? byMonth.get(m.slice(0, 7)) : undefined);

    feeRows.forEach((r) => {
      const s = row(r.paid_on || r.month);
      if (s) s.fees += Number(r.amount_paid || 0);
    });
    libraryRows.forEach((r) => {
      const s = row(r.paid_on || r.month);
      if (s) s.library += Number(r.amount || 0);
    });
    incomes.forEach((r) => {
      const s = row(r.date);
      if (s) s.manual += Number(r.amount || 0);
    });
    staffPays.forEach((r) => {
      const s = row(r.paid_on || r.month);
      if (!s) return;
      if ((r.type || "salary").toLowerCase() === "advance") s.advance += Number(r.amount || 0);
      else s.salary += Number(r.amount || 0);
    });
    expenses.forEach((r) => {
      const s = row(r.date);
      if (!s) return;
      const cat = (r.category || "").toLowerCase();
      const amt = Number(r.amount || 0);
      // Vetan/agrim shreni ke kharch usi pankti me, lage hue sthayi
      // kharch alag, baki anya kharch me — har rakam ek hi baar.
      if (cat === "salary") s.salary += amt;
      else if (cat === "advance") s.advance += amt;
      else if (r.recurring_id) s.recurringApplied += amt;
      else s.otherExpenses += amt;
    });
    byMonth.forEach((s) => {
      s.income = s.fees + s.library + s.manual;
      s.expense = s.salary + s.advance + s.recurringApplied + s.otherExpenses;
      s.net = s.income - s.expense;
    });
    return yearMonths.map((m) => byMonth.get(m) as MonthSummary);
  }, [yearMonths, feeRows, libraryRows, incomes, expenses, staffPays]);

  const current =
    summaries.find((s) => s.month === month) ||
    ({
      month,
      fees: 0,
      library: 0,
      manual: 0,
      income: 0,
      salary: 0,
      advance: 0,
      recurringApplied: 0,
      otherExpenses: 0,
      expense: 0,
      net: 0,
    } as MonthSummary);

  const yearTotals = useMemo(
    () =>
      summaries.reduce(
        (acc, s) => ({
          fees: acc.fees + s.fees,
          library: acc.library + s.library,
          manual: acc.manual + s.manual,
          income: acc.income + s.income,
          salary: acc.salary + s.salary,
          advance: acc.advance + s.advance,
          recurringApplied: acc.recurringApplied + s.recurringApplied,
          otherExpenses: acc.otherExpenses + s.otherExpenses,
          expense: acc.expense + s.expense,
          net: acc.net + s.net,
        }),
        {
          fees: 0,
          library: 0,
          manual: 0,
          income: 0,
          salary: 0,
          advance: 0,
          recurringApplied: 0,
          otherExpenses: 0,
          expense: 0,
          net: 0,
        }
      ),
    [summaries]
  );

  const monthIncomes = useMemo(
    () => incomes.filter((i) => (i.date || "").slice(0, 7) === month),
    [incomes, month]
  );
  const monthExpenses = useMemo(
    () =>
      expenses.filter(
        (e) =>
          (e.date || "").slice(0, 7) === month &&
          (isAdmin || !["salary", "advance"].includes((e.category || "").toLowerCase()))
      ),
    [expenses, month, isAdmin]
  );
  const visibleRecurring = useMemo(
    () => recurring.filter((r) => isAdmin || !["salary", "advance"].includes((r.category || "").toLowerCase())),
    [recurring, isAdmin]
  );
  const categoryPresets = useMemo(() => {
    const preset = [
      "rent",
      "electricity",
      "internet",
      "printing",
      "stationery",
      "maintenance",
      "transport",
      ...(isAdmin ? ["salary", "advance"] : []),
      "admission",
      "other",
    ];
    const existing = [
      ...expenses.map((e) => e.category),
      ...incomes.map((i) => i.category),
      ...recurring.map((r) => r.category),
    ].filter(Boolean) as string[];
    return Array.from(new Set([...preset, ...existing]));
  }, [expenses, incomes, recurring, isAdmin]);

  const appliedRecurringIds = useMemo(
    () => new Set(monthExpenses.map((e) => e.recurring_id).filter(Boolean)),
    [monthExpenses]
  );
  const unappliedRecurring = visibleRecurring.filter(
    (r) => r.active && !appliedRecurringIds.has(r.id)
  );
  const unappliedAmount = unappliedRecurring.reduce((s, r) => s + Number(r.amount || 0), 0);
  const recurringExpected = visibleRecurring
    .filter((r) => r.active)
    .reduce((s, r) => s + Number(r.amount || 0), 0);

  // Vetan sheet (chuna mahina): sakriya shikshak/staff sab, chahe
  // is mahine vetan mila ho ya baki ho; suchi se bahar ke bhugtan
  // bhi alag pankti me, taaki kul yog milta rahe.
  const salarySheet = useMemo(() => {
    interface SheetRow {
      key: string;
      name: string;
      kind: "teacher" | "staff" | "other";
      salary: number;
      advance: number;
      total: number;
    }
    const rows = new Map<string, SheetRow>();
    teachers
      .filter((t) => t.active)
      .forEach((t) =>
        rows.set(`teacher:${t.id}`, {
          key: `teacher:${t.id}`,
          name: t.name,
          kind: "teacher",
          salary: 0,
          advance: 0,
          total: 0,
        })
      );
    staff
      .filter((s) => s.active)
      .forEach((s) =>
        rows.set(`staff:${s.id}`, {
          key: `staff:${s.id}`,
          name: s.name,
          kind: "staff",
          salary: 0,
          advance: 0,
          total: 0,
        })
      );
    const monthPays = staffPays.filter(
      (p) => (p.paid_on || p.month || "").slice(0, 7) === month
    );
    monthPays.forEach((p) => {
      const key = p.teacher_id
        ? `teacher:${p.teacher_id}`
        : p.staff_id
          ? `staff:${p.staff_id}`
          : `other:${p.id}`;
      let row = rows.get(key);
      if (!row) {
        row = {
          key,
          name: hi ? "अन्य (सूची से बाहर)" : "Other (not in list)",
          kind: "other",
          salary: 0,
          advance: 0,
          total: 0,
        };
        rows.set(key, row);
      }
      const amt = Number(p.amount || 0);
      if ((p.type || "salary").toLowerCase() === "advance") row.advance += amt;
      else row.salary += amt;
      row.total += amt;
    });
    const list = Array.from(rows.values()).sort((a, b) => a.name.localeCompare(b.name));
    return { list, monthPays };
  }, [teachers, staff, staffPays, month, hi]);

  const personName = (p: StaffPayRow): string => {
    if (p.teacher_id) return teachers.find((t) => t.id === p.teacher_id)?.name || (hi ? "शिक्षक" : "Teacher");
    if (p.staff_id) return staff.find((s) => s.id === p.staff_id)?.name || (hi ? "स्टाफ" : "Staff");
    return hi ? "अन्य" : "Other";
  };

  const categoryLabel = (cat: string): string => {
    const c = (cat || "").toLowerCase();
    const labels: Record<string, [string, string]> = {
      rent: ["Rent", "किराया"],
      electricity: ["Electricity", "बिजली"],
      internet: ["Internet", "इंटरनेट"],
      printing: ["Printing", "छपाई"],
      stationery: ["Stationery", "स्टेशनरी"],
      maintenance: ["Maintenance", "मरम्मत"],
      transport: ["Transport", "यातायात"],
      admission: ["Admission", "प्रवेश"],
      salary: ["Salary", "वेतन"],
      advance: ["Advance", "अग्रिम"],
      other: ["Other", "अन्य"],
    };
    const hit = labels[c];
    if (hit) return hi ? hit[1] : hit[0];
    return cat ? cat.charAt(0).toUpperCase() + cat.slice(1) : "—";
  };

  const filteredExpenses = useMemo(() => {
    const q = expenseQuery.trim().toLowerCase();
    return monthExpenses.filter((e) => {
      if (expenseCat && e.category !== expenseCat) return false;
      if (!q) return true;
      return [e.category, categoryLabel(e.category), e.paid_to || "", e.note || ""]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [monthExpenses, expenseQuery, expenseCat, hi]);

  const expenseCategoryTotals = useMemo(() => {
    const m = new Map<string, number>();
    filteredExpenses.forEach((e) =>
      m.set(e.category, (m.get(e.category) || 0) + Number(e.amount || 0))
    );
    return Array.from(m.entries()).sort((a, b) => b[1] - a[1]);
  }, [filteredExpenses]);

  const methodLabel = (m?: string | null): string => {
    const v = (m || "cash").toLowerCase();
    if (v === "upi") return "UPI";
    if (v === "bank") return hi ? "बैंक" : "Bank";
    return hi ? "नकद" : "Cash";
  };

  const sessionForDate = (date: string) =>
    sessions.find(
      (s) =>
        (!s.start_date || date >= s.start_date) && (!s.end_date || date <= s.end_date)
    ) ||
    selectedSession ||
    null;

  const openEntry = (kind: "income" | "expense") => {
    setEditEntry(null);
    setAmount("");
    setNote("");
    setPaidTo("");
    setMethod("cash");
    setCategory(kind === "income" ? "other" : "rent");
    setEntryDate(month === monthISO(0) ? todayISO() : `${month}-01`);
    if (kind === "income") setAddIncome(true);
    else setAddExpense(true);
  };

  const submitEntry = async (kind: "income" | "expense", e: React.FormEvent) => {
    e.preventDefault();
    if (!isManager || saving) return;
    if (
      !isAdmin &&
      kind === "expense" &&
      ["salary", "advance"].includes(category.trim().toLowerCase())
    ) {
      toast(
        hi
          ? "वेतन/अग्रिम श्रेणी केवल Admin उपयोग कर सकता है।"
          : "Only the Admin can use the salary/advance category.",
        { tone: "error" }
      );
      return;
    }
    if (!(Number(amount) > 0) || !entryDate) {
      toast(
        hi ? "कृपया रकम और तारीख़ सही भरिए।" : "Please enter a valid amount and date.",
        { tone: "error" }
      );
      return;
    }
    setSaving(true);
    try {
      const session = sessionForDate(entryDate);
      if (editEntry && editEntry.kind === kind) {
        const table = kind === "income" ? "income_entries" : "expenses";
        const before =
          kind === "income"
            ? incomes.find((x) => x.id === editEntry.id)
            : expenses.find((x) => x.id === editEntry.id);
        const patch =
          kind === "income"
            ? {
                date: entryDate,
                category: category.trim() || "other",
                amount: Number(amount),
                note: note.trim() || null,
                method,
                session_id: session?.id || null,
              }
            : {
                date: entryDate,
                category: category.trim() || "other",
                amount: Number(amount),
                paid_to: paidTo.trim() || null,
                note: note.trim() || null,
                method,
                month: entryDate.slice(0, 7),
                session_id: session?.id || null,
              };
        const { error } = await sb.from(table).update(patch).eq("id", editEntry.id);
        if (error) throw error;
        await logActivity({
          actor: profile,
          action: "update",
          tableName: table,
          recordId: editEntry.id,
          description: `${kind === "income" ? "Income" : "Expense"} edited ${formatINR(Number(amount))} (${category}, ${entryDate})`,
          beforeData: before
            ? {
                date: before.date,
                category: before.category,
                amount: before.amount,
                note: before.note ?? null,
                method: before.method,
              }
            : null,
          afterData: patch,
        });
        toast(
          hi ? "प्रविष्टि सहेज दी गई है।" : "Entry saved.",
          { tone: "success" }
        );
        if (kind === "income") setAddIncome(false);
        else setAddExpense(false);
        setEditEntry(null);
        setAmount("");
        setNote("");
        setPaidTo("");
        await load();
        return;
      }
      if (kind === "income") {
        const { error } = await sb.from("income_entries").insert({
          date: entryDate,
          category: category.trim() || "other",
          amount: Number(amount),
          note: note.trim() || null,
          method,
          session_id: session?.id || null,
          created_by: profile?.id || null,
        });
        if (error) throw error;
        await logActivity({
          actor: profile,
          action: "create",
          tableName: "income_entries",
          description: `Income added ${formatINR(Number(amount))} (${category}, ${entryDate})`,
        });
        toast(hi ? "आय जोड़ दी गई है।" : "Income added.", { tone: "success" });
        setAddIncome(false);
      } else {
        const { error } = await sb.from("expenses").insert({
          date: entryDate,
          category: category.trim() || "other",
          amount: Number(amount),
          paid_to: paidTo.trim() || null,
          note: note.trim() || null,
          method,
          month: entryDate.slice(0, 7),
          session_id: session?.id || null,
          created_by: profile?.id || null,
        });
        if (error) throw error;
        await logActivity({
          actor: profile,
          action: "create",
          tableName: "expenses",
          description: `Expense added ${formatINR(Number(amount))} (${category}, ${entryDate})`,
        });
        toast(hi ? "खर्च जोड़ दिया गया है।" : "Expense added.", { tone: "success" });
        setAddExpense(false);
      }
      setAmount("");
      setNote("");
      setPaidTo("");
      await load();
    } catch (err) {
      toast(
        err instanceof Error
          ? err.message
          : hi
            ? "सहेजा नहीं जा सका। कृपया फिर प्रयास कीजिए।"
            : "Could not save. Please try again.",
        { tone: "error" }
      );
    } finally {
      setSaving(false);
    }
  };

  const startEditEntry = (
    kind: "income" | "expense",
    entry: IncomeEntry | ExpenseEntry
  ) => {
    setEditEntry({ kind, id: entry.id });
    setCategory(entry.category || "other");
    setAmount(String(entry.amount));
    setEntryDate(entry.date);
    setMethod(entry.method || "cash");
    setNote(entry.note || "");
    setPaidTo(kind === "expense" ? (entry as ExpenseEntry).paid_to || "" : "");
    if (kind === "income") setAddIncome(true);
    else setAddExpense(true);
  };

  // Hatana sirf Admin, naram (soft) — undo log ke saath.
  const deleteEntry = async (
    kind: "income" | "expense",
    entry: IncomeEntry | ExpenseEntry
  ) => {
    if (!isAdmin) return;
    if (
      !window.confirm(
        hi
          ? `क्या ${formatINR(entry.amount)} की यह प्रविष्टि हटाई जाए?`
          : `Remove this ${formatINR(entry.amount)} entry?`
      )
    )
      return;
    const table = kind === "income" ? "income_entries" : "expenses";
    const { error } = await sb
      .from(table)
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", entry.id);
    if (error) return toast(error.message, { tone: "error" });
    await logActivity({
      actor: profile,
      action: "delete",
      tableName: table,
      recordId: entry.id,
      description: `${kind === "income" ? "Income" : "Expense"} removed ${formatINR(entry.amount)} (${entry.category}, ${entry.date})`,
      beforeData: { deleted_at: null },
      afterData: { deleted_at: new Date().toISOString() },
    });
    toast(hi ? "प्रविष्टि हटा दी गई है।" : "Entry removed.", { tone: "success" });
    await load();
  };

  const entryActions = (
    kind: "income" | "expense",
    entry: IncomeEntry | ExpenseEntry
  ) => (
    <span className="flex items-center gap-1 shrink-0">
      <Button
        type="button"
        size="sm"
        variant="secondary"
        onClick={() => startEditEntry(kind, entry)}
      >
        <Pencil size={13} /> {hi ? "बदलिए" : "Edit"}
      </Button>
      {isAdmin && (
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() => deleteEntry(kind, entry)}
        >
          <Trash2 size={13} /> {hi ? "हटाइए" : "Remove"}
        </Button>
      )}
    </span>
  );

  /* ---------- Sthayi kharch CRUD ---------- */
  const openRecForm = (r?: RecurringExpense) => {
    setRecEditId(r?.id || null);
    setRecName(r?.name || "");
    setRecCategory(r?.category || "rent");
    setRecAmount(r ? String(r.amount) : "");
    setRecDay(String(r?.day_of_month || 1));
    setRecPaidTo(r?.paid_to || "");
    setRecMethod(r?.method || "cash");
    setRecNote(r?.note || "");
    setRecFormOpen(true);
  };

  const saveRecurring = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isManager || saving) return;
    if (
      !isAdmin &&
      ["salary", "advance"].includes(recCategory.trim().toLowerCase())
    ) {
      return toast(
        hi
          ? "वेतन/अग्रिम श्रेणी केवल Admin उपयोग कर सकता है।"
          : "Only the Admin can use the salary/advance category.",
        { tone: "error" }
      );
    }
    if (!recName.trim() || !(Number(recAmount) > 0)) {
      return toast(
        hi ? "कृपया नाम और सही रकम भरिए।" : "Please enter a name and valid amount.",
        { tone: "error" }
      );
    }
    const payload = {
      name: recName.trim(),
      category: recCategory.trim() || "other",
      amount: Number(recAmount),
      day_of_month: Math.max(1, Math.min(28, Number(recDay || 1))),
      paid_to: recPaidTo.trim() || null,
      method: recMethod,
      note: recNote.trim() || null,
    };
    setSaving(true);
    try {
      if (recEditId) {
        const before = recurring.find((x) => x.id === recEditId);
        const { error } = await sb
          .from("recurring_expenses")
          .update(payload)
          .eq("id", recEditId);
        if (error) throw error;
        await logActivity({
          actor: profile,
          action: "update",
          tableName: "recurring_expenses",
          recordId: recEditId,
          description: `Recurring expense edited: ${payload.name} ${formatINR(payload.amount)}`,
          beforeData: before
            ? {
                name: before.name,
                category: before.category,
                amount: before.amount,
                day_of_month: before.day_of_month,
                paid_to: before.paid_to ?? null,
                method: before.method,
                note: before.note ?? null,
              }
            : null,
          afterData: payload,
        });
      } else {
        const { data, error } = await sb
          .from("recurring_expenses")
          .insert({ ...payload, active: true, created_by: profile?.id || null })
          .select()
          .single();
        if (error) throw error;
        await logActivity({
          actor: profile,
          action: "create",
          tableName: "recurring_expenses",
          recordId: data?.id,
          description: `Recurring expense added: ${payload.name} ${formatINR(payload.amount)}`,
        });
      }
      toast(
        hi ? "स्थायी खर्च सहेज दिया गया है।" : "Recurring expense saved.",
        { tone: "success" }
      );
      setRecFormOpen(false);
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), { tone: "error" });
    } finally {
      setSaving(false);
    }
  };

  const toggleRecurring = async (r: RecurringExpense) => {
    if (!isManager) return;
    const { error } = await sb
      .from("recurring_expenses")
      .update({ active: !r.active })
      .eq("id", r.id);
    if (error) return toast(error.message, { tone: "error" });
    await logActivity({
      actor: profile,
      action: "update",
      tableName: "recurring_expenses",
      recordId: r.id,
      description: `Recurring expense ${r.active ? "stopped" : "started"}: ${r.name}`,
      beforeData: { active: r.active },
      afterData: { active: !r.active },
    });
    toast(
      r.active
        ? hi
          ? "स्थायी खर्च बंद कर दिया गया है।"
          : "Recurring expense stopped."
        : hi
          ? "स्थायी खर्च चालू कर दिया गया है।"
          : "Recurring expense started.",
      { tone: "success" }
    );
    await load();
  };

  const deleteRecurring = async (r: RecurringExpense) => {
    if (!isAdmin) return;
    if (
      !window.confirm(
        hi
          ? `क्या स्थायी खर्च “${r.name}” हटाया जाए?`
          : `Remove the recurring expense "${r.name}"?`
      )
    )
      return;
    const { error } = await sb
      .from("recurring_expenses")
      .update({ deleted_at: new Date().toISOString(), active: false })
      .eq("id", r.id);
    if (error) return toast(error.message, { tone: "error" });
    await logActivity({
      actor: profile,
      action: "delete",
      tableName: "recurring_expenses",
      recordId: r.id,
      description: `Recurring expense removed: ${r.name}`,
      beforeData: { deleted_at: null, active: r.active },
      afterData: { deleted_at: new Date().toISOString(), active: false },
    });
    toast(hi ? "स्थायी खर्च हटा दिया गया है।" : "Recurring expense removed.", {
      tone: "success",
    });
    await load();
  };

  const applyRecurring = async () => {
    if (!isManager || saving) return;
    if (unappliedRecurring.length === 0) {
      return toast(
        hi
          ? "इस महीने के सभी स्थायी खर्च पहले से लगे हुए हैं।"
          : "All recurring expenses are already added for this month."
      );
    }
    const rows = unappliedRecurring.map((r) => ({
      date: `${month}-${String(Math.min(28, r.day_of_month || 1)).padStart(2, "0")}`,
      category: r.category,
      amount: r.amount,
      paid_to: r.paid_to || null,
      method: r.method || "cash",
      note: r.note || r.name,
      recurring_id: r.id,
      month,
      session_id: sessionForDate(`${month}-01`)?.id || null,
      created_by: profile?.id || null,
    }));
    setSaving(true);
    const { error } = await sb.from("expenses").insert(rows);
    setSaving(false);
    if (error) return toast(error.message, { tone: "error" });
    await logActivity({
      actor: profile,
      action: "create",
      tableName: "expenses",
      description: `Recurring expenses applied for ${month} (${rows.length})`,
    });
    toast(
      hi
        ? `${rows.length} स्थायी खर्च जोड़ दिए गए हैं।`
        : `Added ${rows.length} recurring expenses.`,
      { tone: "success" }
    );
    await load();
  };

  const changeSession = (id: string) => {
    setSessionId(id);
    const s = sessions.find((x) => x.id === id);
    if (s?.start_date && s?.end_date) {
      const startYm = s.start_date.slice(0, 7);
      const endYm = s.end_date.slice(0, 7);
      const now = monthISO(0);
      setMonth(now >= startYm && now <= endYm ? now : startYm);
    }
  };

  const changeMonth = (value: string) => {
    if (!value) return;
    if (yearMode === "session" && selectedSession && sessionStartYm && sessionEndYm) {
      if (value < sessionStartYm || value > sessionEndYm) {
        toast(
          hi
            ? "चुना हुआ महीना इस सत्र में नहीं है। कृपया सत्र के अंदर का महीना चुनिए।"
            : "That month is not in this session. Please choose a month within the session.",
          { tone: "error" }
        );
        return;
      }
    }
    setMonth(value);
  };

  const downloadYearlyCsv = () => {
    const rows = summaries.map((s) => ({
      [hi ? "महीना" : "Month"]: s.month,
      [hi ? "फीस" : "Fees"]: s.fees,
      [hi ? "लाइब्रेरी" : "Library"]: s.library,
      [hi ? "अन्य आय" : "Other Income"]: s.manual,
      [hi ? "कुल आय" : "Total Income"]: s.income,
      [hi ? "वेतन" : "Salary"]: s.salary,
      [hi ? "अग्रिम" : "Advance"]: s.advance,
      [hi ? "स्थायी खर्च (लगे हुए)" : "Recurring (applied)"]: s.recurringApplied,
      [hi ? "अन्य खर्च" : "Other Expenses"]: s.otherExpenses,
      [hi ? "कुल खर्च" : "Total Expenses"]: s.expense,
      [hi ? "बचत" : "Savings"]: s.net,
    }));
    downloadFile(
      `hisab-${selectedSession?.name || yearMonths[0]}.csv`,
      toCSV(rows as Record<string, unknown>[])
    );
  };

  const downloadSalaryCsv = () => {
    const rows = salarySheet.list.map((r) => ({
      [hi ? "नाम" : "Name"]: r.name,
      [hi ? "प्रकार" : "Type"]:
        r.kind === "teacher"
          ? hi
            ? "शिक्षक"
            : "Teacher"
          : r.kind === "staff"
            ? hi
              ? "स्टाफ"
              : "Staff"
            : hi
              ? "अन्य"
              : "Other",
      [hi ? "महीना" : "Month"]: month,
      [hi ? "वेतन" : "Salary"]: r.salary,
      [hi ? "अग्रिम" : "Advance"]: r.advance,
      [hi ? "कुल" : "Total"]: r.total,
    }));
    downloadFile(`vetan-sheet-${month}.csv`, toCSV(rows as Record<string, unknown>[]));
  };

  const effectiveTab =
    !isAdmin && (tab === "yearly" || tab === "salary") ? "overview" : tab;
  const monthLabel = formatMonthLabel(month, lang);

  const breakdownRow = (
    label: string,
    value: number,
    opts?: { bold?: boolean; tone?: string }
  ) => (
    <div
      className={`py-2 flex items-center justify-between gap-3 text-sm ${
        opts?.bold ? "font-bold text-slate-900 dark:text-slate-100" : ""
      }`}
    >
      <span className={opts?.bold ? "" : "text-slate-600 dark:text-slate-400"}>{label}</span>
      <span className={`font-mono tabular-nums ${opts?.tone || ""}`}>{fmtSigned(value)}</span>
    </div>
  );

  if (!isManager) {
    return (
      <EmptyState
        icon={<Lock size={18} />}
        title={
          hi
            ? "हिसाब केवल Admin और Principal देख सकते हैं।"
            : "Accounts can be seen only by Admin and Principal."
        }
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <SegmentedTabs
          active={effectiveTab}
          onChange={setTab}
          tabs={[
            { id: "overview", label: hi ? "सारांश" : "Summary" },
            ...(isAdmin
              ? [
                  { id: "yearly", label: hi ? "वार्षिक तालिका" : "Yearly Table" },
                  { id: "salary", label: hi ? "वेतन शीट" : "Salary Sheet" },
                ]
              : []),
            { id: "expenses", label: hi ? "खर्च" : "Expenses", count: monthExpenses.length },
            {
              id: "recurring",
              label: hi ? "स्थायी खर्च" : "Recurring",
              count: visibleRecurring.length,
            },
            {
              id: "sessions",
              label: hi ? "सत्र" : "Sessions",
              count: sessions.length || undefined,
            },
          ]}
        />
        <div className="flex items-center gap-2 flex-wrap">
          {sessions.length > 0 && (
            <Select
              value={selectedSession?.id || ""}
              onChange={(e) => changeSession(e.target.value)}
              className="w-auto"
              aria-label={hi ? "सत्र चुनिए" : "Choose session"}
            >
              {sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {(hi ? "सत्र " : "Session ") + s.name}
                  {s.is_current ? (hi ? " (चालू)" : " (current)") : ""}
                </option>
              ))}
            </Select>
          )}
          <Input
            type="month"
            value={month}
            min={sessionStartYm || undefined}
            max={sessionEndYm || undefined}
            onChange={(e) => changeMonth(e.target.value)}
            className="w-auto tabular-nums"
            aria-label={hi ? "महीना चुनिए" : "Choose month"}
          />
          <Button size="sm" variant="secondary" onClick={() => openEntry("income")}>
            <Plus size={14} /> {hi ? "आय" : "Income"}
          </Button>
          <Button size="sm" onClick={() => openEntry("expense")}>
            <Plus size={14} /> {hi ? "खर्च" : "Expense"}
          </Button>
        </div>
      </div>

      {selectedSession && (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {hi ? "सत्र" : "Session"} {selectedSession.name}
          {selectedSession.start_date && selectedSession.end_date
            ? ` · ${formatDate(selectedSession.start_date, lang)} – ${formatDate(selectedSession.end_date, lang)}`
            : ""}
          {loading ? (hi ? " · हिसाब लोड हो रहा है…" : " · Loading accounts…") : ""}
        </p>
      )}

      {effectiveTab !== "sessions" && (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {hi
            ? "हिसाब का आधार: फीस, लाइब्रेरी और वेतन भुगतान तिथि (paid_on) के महीने में गिने जाते हैं; हाथ की आय/खर्च अपनी तिथि से।"
            : "Basis: fees, library and salary are counted in the month of the payment date (paid_on); manual income/expenses by their own date."}
        </p>
      )}

      {!isAdmin && effectiveTab !== "sessions" && (
        <Card>
          <div className="flex items-start gap-3 text-sm">
            <Lock size={18} className="shrink-0 mt-0.5 text-slate-400" />
            <p className="text-slate-600 dark:text-slate-300">
              {hi
                ? "कुल संग्रह, कुल योग और वेतन केवल Admin को दिखता है। आप यहाँ आय और खर्च की प्रविष्टियाँ जोड़ सकते हैं और देख सकते हैं।"
                : "Total collection, overall totals and salary are visible to the Admin only. You can add and view income and expense entries here."}
            </p>
          </div>
        </Card>
      )}

      {isAdmin && effectiveTab !== "sessions" && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
          <StatCard
            label={hi ? `कुल आय — ${monthLabel}` : `Total Income — ${monthLabel}`}
            value={formatINR(current.income)}
            meta={
              hi
                ? `फीस ${formatINR(current.fees)} · लाइब्रेरी ${formatINR(current.library)}`
                : `Fees ${formatINR(current.fees)} · Library ${formatINR(current.library)}`
            }
            icon={<TrendingUp size={18} />}
            tone="emerald"
          />
          <StatCard
            label={hi ? `कुल खर्च — ${monthLabel}` : `Total Expenses — ${monthLabel}`}
            value={formatINR(current.expense)}
            meta={
              hi
                ? `वेतन ${formatINR(current.salary)} · अग्रिम ${formatINR(current.advance)}`
                : `Salary ${formatINR(current.salary)} · Advance ${formatINR(current.advance)}`
            }
            icon={<TrendingDown size={18} />}
            tone="rose"
          />
          <StatCard
            label={hi ? `बचत — ${monthLabel}` : `Savings — ${monthLabel}`}
            value={fmtSigned(current.net)}
            meta={
              selectedSession
                ? `${hi ? "सत्र" : "Session"} ${selectedSession.name} · ${hi ? "वार्षिक बचत" : "Year savings"} ${fmtSigned(yearTotals.net)}`
                : monthLabel
            }
            icon={<PiggyBank size={18} />}
            tone="gold"
          />
        </div>
      )}

      {effectiveTab === "sessions" && (
        <SessionsPanel
          selectedSessionId={selectedSession?.id || sessionId}
          onSelectSession={changeSession}
        />
      )}

      {effectiveTab === "overview" && (
        <div className="space-y-4">
          {isAdmin && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <Card>
                <SectionHeader
                  title={hi ? `आय का विवरण — ${monthLabel}` : `Income Breakdown — ${monthLabel}`}
                />
                <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
                  {breakdownRow(hi ? "फीस संग्रह" : "Fee Collection", current.fees)}
                  {breakdownRow(hi ? "लाइब्रेरी फीस" : "Library Fees", current.library)}
                  {breakdownRow(hi ? "अन्य आय (हाथ से जोड़ी)" : "Other Income (manual)", current.manual)}
                  {breakdownRow(hi ? "कुल आय" : "Total Income", current.income, {
                    bold: true,
                    tone: "text-emerald-700 dark:text-emerald-400",
                  })}
                </div>
              </Card>
              <Card>
                <SectionHeader
                  title={hi ? `खर्च का विवरण — ${monthLabel}` : `Expense Breakdown — ${monthLabel}`}
                />
                <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
                  {breakdownRow(hi ? "वेतन" : "Salary", current.salary)}
                  {breakdownRow(hi ? "अग्रिम" : "Advance", current.advance)}
                  {breakdownRow(
                    hi ? "स्थायी खर्च (इस महीने लगे हुए)" : "Recurring Expenses (applied)",
                    current.recurringApplied
                  )}
                  {breakdownRow(hi ? "अन्य खर्च" : "Other Expenses", current.otherExpenses)}
                  {breakdownRow(hi ? "कुल खर्च" : "Total Expenses", current.expense, {
                    bold: true,
                    tone: "text-rose-700 dark:text-rose-400",
                  })}
                  {breakdownRow(hi ? "बचत (आय − खर्च)" : "Savings (income − expenses)", current.net, {
                    bold: true,
                  })}
                </div>
                {unappliedAmount > 0 && (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-700 dark:text-amber-400">
                    <span>
                      {hi
                        ? `इस महीने के ${formatINR(unappliedAmount)} स्थायी खर्च अभी नहीं लगे हैं — लगने पर खर्च और बचत बदल जाएगी।`
                        : `${formatINR(unappliedAmount)} of this month's recurring expenses are not applied yet — expenses and savings will change once applied.`}
                    </span>
                    <Button size="sm" variant="secondary" onClick={applyRecurring}>
                      <Repeat size={14} /> {hi ? "अभी लगाइए" : "Apply now"}
                    </Button>
                  </div>
                )}
              </Card>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card>
              <SectionHeader title={hi ? "अन्य आय की प्रविष्टियाँ" : "Manual Income Entries"} />
              {monthIncomes.length === 0 ? (
                <EmptyState
                  icon={<TrendingUp size={18} />}
                  title={hi ? "इस महीने अन्य आय की कोई प्रविष्टि नहीं है" : "No extra income entries this month"}
                />
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
                  {monthIncomes.map((i) => (
                    <div key={i.id} className="py-2.5 flex justify-between gap-2 text-sm">
                      <div>
                        <div className="font-medium">{categoryLabel(i.category)}</div>
                        <div className="text-xs text-slate-500">
                          {formatDate(i.date, lang)} · {methodLabel(i.method)}
                          {i.note ? ` · ${i.note}` : ""}
                        </div>
                      </div>
                      <span className="flex items-center gap-2">
                        <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                          {formatINR(i.amount)}
                        </span>
                        {entryActions("income", i)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </Card>
            <Card>
              <SectionHeader title={hi ? "हाल के खर्च" : "Recent Expenses"} />
              {monthExpenses.length === 0 ? (
                <EmptyState
                  icon={<TrendingDown size={18} />}
                  title={hi ? "इस महीने कोई खर्च दर्ज नहीं है" : "No expenses recorded this month"}
                />
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
                  {monthExpenses.slice(0, 8).map((e) => (
                    <div key={e.id} className="py-2.5 flex justify-between gap-2 text-sm">
                      <div>
                        <div className="font-medium">{categoryLabel(e.category)}</div>
                        <div className="text-xs text-slate-500">
                          {formatDate(e.date, lang)}
                          {e.paid_to ? ` · ${e.paid_to}` : ""}
                        </div>
                      </div>
                      <span className="flex items-center gap-2">
                        <span className="font-mono font-semibold text-rose-700 dark:text-rose-400 tabular-nums">
                          {formatINR(e.amount)}
                        </span>
                        {entryActions("expense", e)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        </div>
      )}

      {effectiveTab === "yearly" && isAdmin && (
        <Card>
          <SectionHeader
            title={
              hi
                ? `वार्षिक तालिका — ${yearMode === "calendar" ? `वर्ष ${calYear}` : selectedSession ? `सत्र ${selectedSession.name}` : formatMonthLabel(yearMonths[0], lang)}`
                : `Yearly Table — ${yearMode === "calendar" ? `Year ${calYear}` : selectedSession ? `Session ${selectedSession.name}` : formatMonthLabel(yearMonths[0], lang)}`
            }
            subtitle={
              hi
                ? "महीने पर दबाइए, उस महीने का सारांश खुल जाएगा।"
                : "Tap a month to open its summary."
            }
            action={
              <Button size="sm" variant="secondary" onClick={downloadYearlyCsv}>
                <Download size={14} /> CSV
              </Button>
            }
          />
          <div className="flex flex-wrap items-end gap-3 mb-4">
            <Field label={hi ? "वर्ष का प्रकार" : "Year type"}>
              <Select
                value={yearMode}
                onChange={(e) => {
                  const mode = e.target.value as "session" | "calendar";
                  setYearMode(mode);
                  if (mode === "calendar" && month.slice(0, 4) !== calYear)
                    setMonth(`${calYear}-01`);
                }}
                className="w-auto"
              >
                <option value="session">{hi ? "सत्र वर्ष" : "Session year"}</option>
                <option value="calendar">
                  {hi ? "Calendar वर्ष (जनवरी–दिसंबर)" : "Calendar year (Jan–Dec)"}
                </option>
              </Select>
            </Field>
            {yearMode === "calendar" && (
              <Field label={hi ? "वर्ष" : "Year"}>
                <Input
                  type="number"
                  min="2000"
                  max="2100"
                  value={calYear}
                  onChange={(e) => {
                    setCalYear(e.target.value);
                    if (/^\d{4}$/.test(e.target.value))
                      setMonth(`${e.target.value}-01`);
                  }}
                  className="w-28 tabular-nums font-mono"
                />
              </Field>
            )}
            <span className="text-xs text-slate-500 pb-2">
              {formatMonthLabel(yearMonths[0], lang)} –{" "}
              {formatMonthLabel(yearMonths[11], lang)} ·{" "}
              {hi ? "वार्षिक बचत" : "Year savings"}{" "}
              <span className="font-mono font-bold">{fmtSigned(yearTotals.net)}</span>
            </span>
          </div>
          <div className="overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0">
            <table className="w-full min-w-[760px] text-sm tabular-nums">
              <thead>
                <tr className="text-left text-xs text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-[#243651]">
                  <th className="py-2 pr-3 font-medium">{hi ? "महीना" : "Month"}</th>
                  <th className="py-2 pr-3 font-medium text-right">{hi ? "फीस" : "Fees"}</th>
                  <th className="py-2 pr-3 font-medium text-right">{hi ? "लाइब्रेरी" : "Library"}</th>
                  <th className="py-2 pr-3 font-medium text-right">{hi ? "अन्य आय" : "Other Income"}</th>
                  <th className="py-2 pr-3 font-medium text-right">{hi ? "कुल आय" : "Total Income"}</th>
                  <th className="py-2 pr-3 font-medium text-right">{hi ? "वेतन + अग्रिम" : "Salary + Advance"}</th>
                  <th className="py-2 pr-3 font-medium text-right">{hi ? "अन्य खर्च" : "Other Expenses"}</th>
                  <th className="py-2 pr-3 font-medium text-right">{hi ? "कुल खर्च" : "Total Expenses"}</th>
                  <th className="py-2 font-medium text-right">{hi ? "बचत" : "Savings"}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#1A2940]">
                {summaries.map((s) => (
                  <tr
                    key={s.month}
                    onClick={() => {
                      setMonth(s.month);
                      setTab("overview");
                    }}
                    className={`cursor-pointer hover:bg-slate-50 dark:hover:bg-[#16233A] ${
                      s.month === month ? "bg-gold-50 dark:bg-gold-500/10 font-semibold" : ""
                    }`}
                  >
                    <td className="py-2.5 pr-3 whitespace-nowrap">
                      {formatMonthLabel(s.month, lang)}
                      {s.month === monthISO(0) ? (hi ? " (चालू)" : " (current)") : ""}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono">{formatINR(s.fees)}</td>
                    <td className="py-2.5 pr-3 text-right font-mono">{formatINR(s.library)}</td>
                    <td className="py-2.5 pr-3 text-right font-mono">{formatINR(s.manual)}</td>
                    <td className="py-2.5 pr-3 text-right font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                      {formatINR(s.income)}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono">
                      {formatINR(s.salary + s.advance)}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono">
                      {formatINR(s.recurringApplied + s.otherExpenses)}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono font-semibold text-rose-700 dark:text-rose-400">
                      {formatINR(s.expense)}
                    </td>
                    <td
                      className={`py-2.5 text-right font-mono font-bold ${
                        s.net < 0 ? "text-rose-700 dark:text-rose-400" : ""
                      }`}
                    >
                      {fmtSigned(s.net)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-200 dark:border-[#243651] font-bold">
                  <td className="py-2.5 pr-3">{hi ? "वार्षिक कुल" : "Year Total"}</td>
                  <td className="py-2.5 pr-3 text-right font-mono">{formatINR(yearTotals.fees)}</td>
                  <td className="py-2.5 pr-3 text-right font-mono">{formatINR(yearTotals.library)}</td>
                  <td className="py-2.5 pr-3 text-right font-mono">{formatINR(yearTotals.manual)}</td>
                  <td className="py-2.5 pr-3 text-right font-mono text-emerald-700 dark:text-emerald-400">
                    {formatINR(yearTotals.income)}
                  </td>
                  <td className="py-2.5 pr-3 text-right font-mono">
                    {formatINR(yearTotals.salary + yearTotals.advance)}
                  </td>
                  <td className="py-2.5 pr-3 text-right font-mono">
                    {formatINR(yearTotals.recurringApplied + yearTotals.otherExpenses)}
                  </td>
                  <td className="py-2.5 pr-3 text-right font-mono text-rose-700 dark:text-rose-400">
                    {formatINR(yearTotals.expense)}
                  </td>
                  <td
                    className={`py-2.5 text-right font-mono ${
                      yearTotals.net < 0 ? "text-rose-700 dark:text-rose-400" : ""
                    }`}
                  >
                    {fmtSigned(yearTotals.net)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </Card>
      )}

      {effectiveTab === "salary" && isAdmin && (
        <div className="space-y-4">
          <Card>
            <SectionHeader
              title={hi ? `वेतन शीट — ${monthLabel}` : `Salary Sheet — ${monthLabel}`}
              subtitle={
                hi
                  ? "वेतन स्टाफ स्क्रीन से दर्ज कीजिए। वही वेतन यहाँ खर्च में भी न डालिए, वरना दो बार गिना जाएगा।"
                  : "Record salary from the Staff screen. Do not enter the same salary again as an expense here, or it will be counted twice."
              }
              action={
                <Button size="sm" variant="secondary" onClick={downloadSalaryCsv}>
                  <Download size={14} /> CSV
                </Button>
              }
            />
            {salarySheet.list.length === 0 ? (
              <EmptyState
                icon={<TrendingDown size={18} />}
                title={hi ? "कोई सक्रिय शिक्षक या स्टाफ नहीं मिला" : "No active teachers or staff found"}
              />
            ) : (
              <div className="overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0">
                <table className="w-full min-w-[560px] text-sm tabular-nums">
                  <thead>
                    <tr className="text-left text-xs text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-[#243651]">
                      <th className="py-2 pr-3 font-medium">{hi ? "नाम" : "Name"}</th>
                      <th className="py-2 pr-3 font-medium">{hi ? "प्रकार" : "Type"}</th>
                      <th className="py-2 pr-3 font-medium text-right">{hi ? "वेतन" : "Salary"}</th>
                      <th className="py-2 pr-3 font-medium text-right">{hi ? "अग्रिम" : "Advance"}</th>
                      <th className="py-2 pr-3 font-medium text-right">{hi ? "कुल" : "Total"}</th>
                      <th className="py-2 font-medium">{hi ? "स्थिति" : "Status"}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#1A2940]">
                    {salarySheet.list.map((r) => (
                      <tr key={r.key}>
                        <td className="py-2.5 pr-3 font-medium">{r.name}</td>
                        <td className="py-2.5 pr-3 text-slate-500 dark:text-slate-400">
                          {r.kind === "teacher"
                            ? hi
                              ? "शिक्षक"
                              : "Teacher"
                            : r.kind === "staff"
                              ? hi
                                ? "स्टाफ"
                                : "Staff"
                              : hi
                                ? "अन्य"
                                : "Other"}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono">
                          {r.salary > 0 ? formatINR(r.salary) : "—"}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono">
                          {r.advance > 0 ? formatINR(r.advance) : "—"}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono font-bold">
                          {r.total > 0 ? formatINR(r.total) : "—"}
                        </td>
                        <td className="py-2.5">
                          {r.total > 0 ? (
                            <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                              {hi ? "दिया गया" : "Paid"}
                            </span>
                          ) : (
                            <span className="text-amber-700 dark:text-amber-400 font-semibold">
                              {hi ? "बाकी" : "Pending"}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-slate-200 dark:border-[#243651] font-bold">
                      <td className="py-2.5 pr-3" colSpan={2}>
                        {hi ? "कुल" : "Total"}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono">
                        {formatINR(salarySheet.list.reduce((s, r) => s + r.salary, 0))}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono">
                        {formatINR(salarySheet.list.reduce((s, r) => s + r.advance, 0))}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono">
                        {formatINR(salarySheet.list.reduce((s, r) => s + r.total, 0))}
                      </td>
                      <td className="py-2.5" />
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </Card>

          <Card>
            <SectionHeader
              title={hi ? `इस महीने के वेतन/अग्रिम भुगतान — ${monthLabel}` : `Salary / Advance Payments — ${monthLabel}`}
            />
            {salarySheet.monthPays.length === 0 ? (
              <EmptyState
                icon={<TrendingDown size={18} />}
                title={hi ? "इस महीने कोई वेतन या अग्रिम दर्ज नहीं है" : "No salary or advance recorded this month"}
              />
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
                {salarySheet.monthPays.map((p) => (
                  <div key={p.id} className="py-2.5 flex items-center justify-between gap-3 text-sm">
                    <div>
                      <div className="font-medium">
                        {personName(p)} —{" "}
                        {(p.type || "salary").toLowerCase() === "advance"
                          ? hi
                            ? "अग्रिम"
                            : "Advance"
                          : hi
                            ? "वेतन"
                            : "Salary"}
                      </div>
                      <div className="text-xs text-slate-500">
                        {formatDate(p.paid_on, lang)} · {methodLabel(p.method)}
                        {p.receipt_no ? ` · ${p.receipt_no}` : ""}
                      </div>
                    </div>
                    <span className="font-mono font-bold tabular-nums">{formatINR(p.amount)}</span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {effectiveTab === "expenses" && (
        <Card>
          <SectionHeader title={hi ? `इस महीने के सभी खर्च — ${monthLabel}` : `All Monthly Expenses — ${monthLabel}`} />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
            <div className="relative">
              <Search
                size={15}
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <Input
                value={expenseQuery}
                onChange={(e) => setExpenseQuery(e.target.value)}
                placeholder={
                  hi
                    ? "खर्च खोजिए — श्रेणी, किसे दिया, टिप्पणी…"
                    : "Search expenses — category, paid to, note…"
                }
                className="pl-8"
              />
            </div>
            <Select
              value={expenseCat}
              onChange={(e) => setExpenseCat(e.target.value)}
              aria-label={hi ? "श्रेणी चुनिए" : "Choose category"}
            >
              <option value="">{hi ? "सभी श्रेणियाँ" : "All categories"}</option>
              {Array.from(new Set(monthExpenses.map((e) => e.category))).map((c) => (
                <option key={c} value={c}>
                  {categoryLabel(c)}
                </option>
              ))}
            </Select>
          </div>
          {expenseCategoryTotals.length > 0 && (
            <div className="flex flex-wrap gap-2 mb-3 text-xs tabular-nums">
              {expenseCategoryTotals.map(([c, amt]) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setExpenseCat(expenseCat === c ? "" : c)}
                  className={`px-2.5 py-1.5 rounded-lg border cursor-pointer ${
                    expenseCat === c
                      ? "border-navy-900 bg-navy-900 text-white dark:border-gold-500 dark:bg-gold-500 dark:text-navy-950"
                      : "border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                  }`}
                >
                  {categoryLabel(c)} ·{" "}
                  <span className="font-mono font-semibold">{formatINR(amt)}</span>
                </button>
              ))}
              <span className="px-2.5 py-1.5 text-slate-500">
                {hi ? "कुल" : "Total"}{" "}
                <span className="font-mono font-bold text-rose-700 dark:text-rose-400">
                  {formatINR(filteredExpenses.reduce((sum, e) => sum + Number(e.amount || 0), 0))}
                </span>
              </span>
            </div>
          )}
          {filteredExpenses.length === 0 ? (
            <EmptyState
              icon={<TrendingDown size={18} />}
              title={
                monthExpenses.length === 0
                  ? hi
                    ? "इस महीने कोई खर्च दर्ज नहीं है"
                    : "No expenses recorded this month"
                  : hi
                    ? "खोज से कोई खर्च नहीं मिला"
                    : "No expenses match the search"
              }
            />
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
              {filteredExpenses.map((e) => (
                <div key={e.id} className="py-2.5 flex items-center justify-between gap-3 text-sm">
                  <div className="min-w-0">
                    <div className="font-medium">
                      {categoryLabel(e.category)}
                      {e.paid_to ? ` — ${e.paid_to}` : ""}
                      {e.recurring_id ? (hi ? " (स्थायी)" : " (recurring)") : ""}
                    </div>
                    <div className="text-xs text-slate-500">
                      {formatDate(e.date, lang)} · {methodLabel(e.method)}
                      {e.note ? ` · ${e.note}` : ""}
                    </div>
                  </div>
                  <span className="flex items-center gap-2 shrink-0">
                    <span className="font-mono font-bold tabular-nums">{formatINR(e.amount)}</span>
                    {entryActions("expense", e)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {effectiveTab === "recurring" && (
        <Card>
          <SectionHeader
            title={hi ? "स्थायी मासिक खर्च" : "Recurring Monthly Expenses"}
            subtitle={
              isAdmin
                ? hi
                  ? `चालू स्थायी खर्च हर महीने कुल ${formatINR(recurringExpected)} · इस महीने बाकी ${formatINR(unappliedAmount)}`
                  : `Active recurring expenses ${formatINR(recurringExpected)} every month · Pending this month ${formatINR(unappliedAmount)}`
                : hi
                  ? `${monthLabel} के लिए लगाइए`
                  : `Apply for ${monthLabel}`
            }
            action={
              <div className="flex items-center gap-2 flex-wrap">
                <Button size="sm" variant="secondary" onClick={() => openRecForm()}>
                  <Plus size={14} /> {hi ? "स्थायी खर्च जोड़िए" : "Add recurring"}
                </Button>
                <Button size="sm" onClick={applyRecurring}>
                  <Repeat size={14} /> {hi ? `${monthLabel} के लिए लगाइए` : `Apply for ${monthLabel}`}
                </Button>
              </div>
            }
          />
          {visibleRecurring.length === 0 ? (
            <EmptyState
              icon={<Repeat size={18} />}
              title={hi ? "कोई स्थायी खर्च तय नहीं है" : "No recurring expenses configured"}
            />
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
              {visibleRecurring.map((r) => {
                const applied = appliedRecurringIds.has(r.id);
                return (
                  <div key={r.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-sm">
                    <div className="min-w-0">
                      <div className="font-medium">
                        {r.name}
                        {!r.active && (
                          <span className="ml-2 text-xs font-semibold text-slate-500">
                            {hi ? "(बंद)" : "(Stopped)"}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500">
                        {categoryLabel(r.category)} · {hi ? "तिथि" : "Day"} {r.day_of_month}
                        {r.paid_to ? ` · ${r.paid_to}` : ""}
                        {r.note ? ` · ${r.note}` : ""}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap shrink-0">
                      <span
                        className={`text-xs font-semibold px-2 py-1 rounded-lg ${
                          !r.active
                            ? "bg-slate-100 text-slate-500 dark:bg-slate-800"
                            : applied
                              ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400"
                              : "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-400"
                        }`}
                      >
                        {!r.active
                          ? hi
                            ? "बंद है"
                            : "Stopped"
                          : applied
                            ? hi
                              ? "इस महीने जुड़ गया"
                              : "Added this month"
                            : hi
                              ? "इस महीने बाकी"
                              : "Pending this month"}
                      </span>
                      <span className="font-mono font-semibold tabular-nums">
                        {formatINR(r.amount)}
                      </span>
                      <Button size="sm" variant="secondary" onClick={() => openRecForm(r)}>
                        <Pencil size={13} /> {hi ? "बदलिए" : "Edit"}
                      </Button>
                      <Button size="sm" variant="secondary" onClick={() => toggleRecurring(r)}>
                        {r.active
                          ? hi
                            ? "बंद कीजिए"
                            : "Stop"
                          : hi
                            ? "चालू कीजिए"
                            : "Start"}
                      </Button>
                      {isAdmin && (
                        <Button size="sm" variant="secondary" onClick={() => deleteRecurring(r)}>
                          <Trash2 size={13} /> {hi ? "हटाइए" : "Remove"}
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      )}

      <Sheet
        open={recFormOpen}
        onClose={() => setRecFormOpen(false)}
        title={
          recEditId
            ? hi
              ? "स्थायी खर्च बदलिए"
              : "Edit Recurring Expense"
            : hi
              ? "स्थायी खर्च जोड़िए"
              : "Add Recurring Expense"
        }
        size="sm"
        footer={
          <Button type="submit" form="rec-form" disabled={saving}>
            {saving ? (hi ? "सहेज रहे हैं…" : "Saving…") : hi ? "सहेजिए" : "Save"}
          </Button>
        }
      >
        <form id="rec-form" onSubmit={saveRecurring} className="space-y-3.5">
          <Field label={hi ? "नाम" : "Name"} required>
            <Input
              value={recName}
              onChange={(e) => setRecName(e.target.value)}
              placeholder={hi ? "जैसे — अकादमी का किराया" : "e.g. Academy rent"}
            />
          </Field>
          <Field label={hi ? "श्रेणी (चुनिए या अपना नाम लिखिए)" : "Category (choose or write your own)"}>
            <Input
              value={recCategory}
              onChange={(e) => setRecCategory(e.target.value)}
              list="hisab-categories"
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={hi ? "राशि (₹)" : "Amount (₹)"} required>
              <Input
                type="number"
                min="1"
                required
                value={recAmount}
                onChange={(e) => setRecAmount(e.target.value)}
                className="font-mono tabular-nums"
              />
            </Field>
            <Field label={hi ? "महीने की तिथि (1–28)" : "Day of month (1–28)"}>
              <Input
                type="number"
                min="1"
                max="28"
                value={recDay}
                onChange={(e) => setRecDay(e.target.value)}
                className="font-mono tabular-nums"
              />
            </Field>
          </div>
          <Field label={hi ? "किसे दिया" : "Paid To"}>
            <Input value={recPaidTo} onChange={(e) => setRecPaidTo(e.target.value)} />
          </Field>
          <Field label={hi ? "माध्यम" : "Method"}>
            <Select value={recMethod} onChange={(e) => setRecMethod(e.target.value)}>
              <option value="cash">{hi ? "नकद" : "Cash"}</option>
              <option value="upi">UPI</option>
              <option value="bank">{hi ? "बैंक" : "Bank"}</option>
              <option value="other">{hi ? "अन्य" : "Other"}</option>
            </Select>
          </Field>
          <Field label={hi ? "टिप्पणी" : "Note"}>
            <Input value={recNote} onChange={(e) => setRecNote(e.target.value)} />
          </Field>
        </form>
      </Sheet>
      <datalist id="hisab-income-categories">
        <option value="admission">{hi ? "प्रवेश" : "Admission"}</option>
        <option value="fees">{hi ? "फीस" : "Fees"}</option>
        <option value="library">{hi ? "लाइब्रेरी" : "Library"}</option>
        <option value="other">{hi ? "अन्य" : "Other"}</option>
      </datalist>
      <datalist id="hisab-categories">
        {categoryPresets.map((c) => (
          <option key={c} value={c}>
            {categoryLabel(c)}
          </option>
        ))}
      </datalist>

      <Sheet
        open={addIncome}
        onClose={() => setAddIncome(false)}
        title={editEntry?.kind === "income" ? (hi ? "आय की प्रविष्टि बदलिए" : "Edit Income Entry") : hi ? "आय की प्रविष्टि जोड़िए" : "Add Income Entry"}
        size="sm"
        footer={
          <Button type="submit" form="inc-form" disabled={saving}>
            {saving ? (hi ? "सहेज रहे हैं…" : "Saving…") : hi ? "सहेजिए" : "Save"}
          </Button>
        }
      >
        <form id="inc-form" onSubmit={(e) => submitEntry("income", e)} className="space-y-3.5">
          <Field label={hi ? "तिथि" : "Date"}>
            <Input type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} />
          </Field>
          <Field label={hi ? "श्रेणी (चुनिए या अपना नाम लिखिए)" : "Category (choose or write your own)"}>
            <Input
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder={hi ? "जैसे — अन्य" : "e.g. other"}
              list="hisab-income-categories"
            />
          </Field>
          <Field label={hi ? "राशि (₹)" : "Amount (₹)"} required>
            <Input
              type="number"
              required
              min="0"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="font-mono"
            />
          </Field>
          <Field label={hi ? "माध्यम" : "Method"}>
            <Select value={method} onChange={(e) => setMethod(e.target.value)}>
              <option value="cash">{hi ? "नकद" : "Cash"}</option>
              <option value="upi">UPI</option>
              <option value="bank">{hi ? "बैंक" : "Bank"}</option>
            </Select>
          </Field>
          <Field label={hi ? "टिप्पणी" : "Note"}>
            <Input value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        </form>
      </Sheet>

      <Sheet
        open={addExpense}
        onClose={() => setAddExpense(false)}
        title={editEntry?.kind === "expense" ? (hi ? "खर्च बदलिए" : "Edit Expense") : hi ? "खर्च जोड़िए" : "Add Expense"}
        size="sm"
        footer={
          <Button type="submit" form="exp-form" disabled={saving}>
            {saving ? (hi ? "सहेज रहे हैं…" : "Saving…") : hi ? "सहेजिए" : "Save"}
          </Button>
        }
      >
        <form id="exp-form" onSubmit={(e) => submitEntry("expense", e)} className="space-y-3.5">
          <Field label={hi ? "तिथि" : "Date"}>
            <Input type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} />
          </Field>
          <Field label={hi ? "श्रेणी (चुनिए या अपना नाम लिखिए)" : "Category (choose or write your own)"}>
            <Input
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder={hi ? "जैसे — किराया" : "e.g. rent"}
              list="hisab-categories"
            />
          </Field>
          <Field label={hi ? "राशि (₹)" : "Amount (₹)"} required>
            <Input
              type="number"
              required
              min="0"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="font-mono"
            />
          </Field>
          <Field label={hi ? "किसे दिया" : "Paid To"}>
            <Input value={paidTo} onChange={(e) => setPaidTo(e.target.value)} />
          </Field>
          <Field label={hi ? "माध्यम" : "Method"}>
            <Select value={method} onChange={(e) => setMethod(e.target.value)}>
              <option value="cash">{hi ? "नकद" : "Cash"}</option>
              <option value="upi">UPI</option>
              <option value="bank">{hi ? "बैंक" : "Bank"}</option>
            </Select>
          </Field>
          <Field label={hi ? "टिप्पणी" : "Note"}>
            <Input value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        </form>
      </Sheet>
    </div>
  );
};
export default AccountsView;
