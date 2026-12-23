import React, { useEffect, useMemo, useState } from "react";
import {
  Plus,
  Users,
  Briefcase,
  Wallet,
  Printer,
  Power,
  Trash2,
  MessageCircle,
  MessageSquareText,
  Phone,
  Send,
  X,
  ChevronDown,
} from "lucide-react";
import { sb } from "../lib/supabase";
import { sendQueuedSmsNowByDedupe } from "../lib/smsBridge";
import { useAppData } from "../lib/appContext";
import { useI18n } from "../lib/i18n";
import { logActivity } from "../lib/activity";
import {
  NameConfirmSheet,
  type NameConfirmRequest,
} from "../components/NameConfirm";
import {
  ACADEMY_INFO,
  formatDate,
  formatINR,
  formatMonthLabel,
  makeReceiptNo,
  monthISO,
  todayISO,
  whatsappUrl,
  portalLinkUrl,
} from "../lib/utils";
import type {
  EmployeeAdvance,
  SalaryHead,
  StaffMember,
  StaffPayment,
  Teacher,
} from "../lib/types";
import {
  ActionRow,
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
  useToast,
} from "../components/ui/Primitives";
import {
  EditableAvatar,
  PhotoField,
  emptyPhotoChange,
  type PhotoChange,
} from "../components/PhotoCrop";
import { applyPhotoChange } from "../lib/photo";
import {
  renderSmsTemplate,
  renderTemplate,
  smsAmount,
  smsDate,
  smsFirstName,
  smsMobile,
  smsMonth,
} from "../lib/templates";
import { JoiningLetterSheet, type JoiningPerson } from "../components/JoiningLetter";
import {
  PayrollHeadsPanel,
  PrivateRecordButton,
  SalaryPortalButton,
} from "../components/port/StaffExtras";

// Vetan/advance sirf Admin ko (tab hi Admin ko dikhta hai, data bhi
// sirf Admin ke liye manga jata hai; RLS me bhi sirf Admin hai).
// Heads: bhatta (allowance) + katauti (deduction) ki suchi
// staff_payments.heads me save hoti hai. bonus/deduction khano me
// heads ka kul juda rehta hai, taaki baki ka purana hisab
// (employee_view) sahi rahe; slip par shudh bonus/katauti heads
// ghata kar dikhaya jata hai.

interface HeadRow {
  head: string;
  amount: string;
}

const ALLOWANCE_PRESETS = [
  "House Rent Allowance",
  "Travel Allowance",
  "Dearness Allowance",
  "Special Allowance",
  "मकान किराया भत्ता",
  "यात्रा भत्ता",
  "महँगाई भत्ता",
  "विशेष भत्ता",
];
const DEDUCTION_PRESETS = [
  "Provident Fund",
  "Professional Tax",
  "Late Coming",
  "Other Deduction",
  "भविष्य निधि",
  "व्यावसायिक कर",
  "देर से आना",
  "अन्य कटौती",
];

const num = (v: string | number | null | undefined): number => {
  const n = Number(v || 0);
  return Number.isFinite(n) ? n : 0;
};

export const StaffView: React.FC<{ initialSub?: string }> = ({ initialSub }) => {
  const { teachers, staff, batches, profile, isAdmin, isManager, logoSrc, refreshCore, settings } =
    useAppData();
  const { lang } = useI18n();
  const hi = lang === "hi";
  const { toast } = useToast();
  const [nameConfirm, setNameConfirm] = useState<NameConfirmRequest | null>(null);
  const [nameConfirmBusy, setNameConfirmBusy] = useState(false);

  const [tab, setTab] = useState(
    initialSub === "staff"
      ? "staff"
      : initialSub === "payroll"
        ? "payroll"
        : initialSub === "heads"
          ? "heads"
          : "teachers"
  );
  const [openCard, setOpenCard] = useState<string | null>(null);
  const [editTeacher, setEditTeacher] = useState<Partial<Teacher> | null>(null);
  const [editStaff, setEditStaff] = useState<Partial<StaffMember> | null>(null);
  const [payments, setPayments] = useState<StaffPayment[]>([]);
  const [advances, setAdvances] = useState<EmployeeAdvance[]>([]);
  // Tay mahina vetan (teacher_private/staff_private) — sirf Admin
  const [monthlySalary, setMonthlySalary] = useState<Record<string, number>>({});
  // payroll_heads: Admin ki tay allowance/deduction mad (naam + rakam)
  const [headPresets, setHeadPresets] = useState<
    Array<{ name: string; type: string; amount: number }>
  >([]);
  const [paySheet, setPaySheet] = useState(false);
  const [payKind, setPayKind] = useState<"teacher" | "staff">("teacher");
  const [payPersonId, setPayPersonId] = useState("");
  const [payType, setPayType] = useState<"salary" | "advance">("salary");
  const [payMonth, setPayMonth] = useState(monthISO(0));
  const [payDate, setPayDate] = useState(todayISO());
  const [payAmount, setPayAmount] = useState("");
  const [baseAmount, setBaseAmount] = useState("");
  const [bonus, setBonus] = useState("");
  const [absentDeduction, setAbsentDeduction] = useState("");
  const [otherDeduction, setOtherDeduction] = useState("");
  const [allowanceHeads, setAllowanceHeads] = useState<HeadRow[]>([]);
  const [deductionHeads, setDeductionHeads] = useState<HeadRow[]>([]);
  const [recoveryAdvanceId, setRecoveryAdvanceId] = useState("");
  const [recoveryAmount, setRecoveryAmount] = useState("");
  const [monthlyRecovery, setMonthlyRecovery] = useState("");
  const [payMethod, setPayMethod] = useState<"cash" | "upi" | "bank" | "other">("cash");
  const [payNote, setPayNote] = useState("");
  const [slip, setSlip] = useState<StaffPayment | null>(null);
  const [saving, setSaving] = useState(false);
  const [teacherPhoto, setTeacherPhoto] =
    useState<PhotoChange>(emptyPhotoChange);
  const [staffPhoto, setStaffPhoto] = useState<PhotoChange>(emptyPhotoChange);
  // Form me mahine ka vetan (sirf Admin; teacher_private/staff_private)
  const [teacherSalary, setTeacherSalary] = useState("");
  const [staffSalary, setStaffSalary] = useState("");

  // फ़ॉर्म खुलते ही पिछली फ़ोटो-पसंद साफ़
  useEffect(() => {
    if (editTeacher) {
      setTeacherPhoto(emptyPhotoChange);
      setTeacherBatchIds(
        editTeacher.profile_id ? profileBatches[editTeacher.profile_id] || [] : []
      );
      setTeacherBatchNote("");
      const tay = editTeacher.id ? monthlySalary[`teacher:${editTeacher.id}`] : undefined;
      setTeacherSalary(tay ? String(tay) : "");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editTeacher?.id, !!editTeacher]);
  useEffect(() => {
    if (editStaff) {
      setStaffPhoto(emptyPhotoChange);
      const tay = editStaff.id ? monthlySalary[`staff:${editStaff.id}`] : undefined;
      setStaffSalary(tay ? String(tay) : "");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editStaff?.id, !!editStaff]);
  const [smsBusy, setSmsBusy] = useState(false);
  const [joiningPerson, setJoiningPerson] = useState<
    (JoiningPerson & {
      salaryKey: string;
      personId?: string;
      kind?: "teacher" | "staff";
      salaryOverride?: number;
    }) | null
  >(null);
  const [joiningSmsBusy, setJoiningSmsBusy] = useState(false);

  // Khoj/chhantni, batch tick, profile sheet, vetan suchi mahina
  const [listSearch, setListSearch] = useState("");
  const [listFilter, setListFilter] = useState<"active" | "inactive" | "all">("all");
  const [profileBatches, setProfileBatches] = useState<Record<string, string[]>>({});
  const [teacherBatchIds, setTeacherBatchIds] = useState<string[]>([]);
  const [teacherBatchNote, setTeacherBatchNote] = useState("");
  const [payrollMonth, setPayrollMonth] = useState(monthISO(0));
  const [payAttendance, setPayAttendance] = useState<{
    p: number; a: number; l: number; h: number;
    approvedLeaveDays: number; deductibleAbsent: number; suggestion: number;
  } | null>(null);
  const [profilePerson, setProfilePerson] = useState<{
    kind: "teacher" | "staff";
    person: Teacher | StaffMember;
  } | null>(null);
  const [profileAttendance, setProfileAttendance] = useState<{
    p: number; a: number; l: number; h: number;
  } | null>(null);
  const [profilePrivate, setProfilePrivate] = useState<Record<string, unknown> | null>(null);

  const loadProfileBatches = async () => {
    const { data, error } = await sb.from("profile_batches").select("profile_id,batch_id");
    if (error) return;
    const map: Record<string, string[]> = {};
    for (const r of (data || []) as Array<{ profile_id: string; batch_id: string }>) {
      map[r.profile_id] = [...(map[r.profile_id] || []), r.batch_id];
    }
    setProfileBatches(map);
  };
  useEffect(() => {
    if (isManager) void loadProfileBatches();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isManager]);

  const batchNamesOf = (profileId?: string | null): string[] =>
    profileId
      ? (profileBatches[profileId] || [])
          .map((id) => batches.find((b) => b.id === id)?.name || "")
          .filter(Boolean)
      : [];

  // Mahine ki upasthiti P/A/L/H + manzoor avakash (katauti nahi)
  const fetchMonthAttendance = async (
    kind: "teacher" | "staff",
    personId: string,
    ym: string
  ) => {
    const [y, m] = ym.split("-").map(Number);
    const start = `${ym}-01`;
    const end =
      m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
    const table = kind === "teacher" ? "teacher_attendance" : "staff_attendance";
    const col = kind === "teacher" ? "teacher_id" : "staff_id";
    const [attRes, leaveRes] = await Promise.all([
      sb.from(table).select("date,status").eq(col, personId)
        .gte("date", start).lt("date", end).is("deleted_at", null),
      sb.from("leave_requests").select("from_date,to_date,status")
        .eq(col, personId).eq("status", "approved").is("deleted_at", null)
        .lte("from_date", end).gte("to_date", start),
    ]);
    const rows = (attRes.data || []) as Array<{ date: string; status: string }>;
    const approvedDates = new Set<string>();
    for (const lv of (leaveRes.data || []) as Array<{ from_date: string; to_date: string }>) {
      const d = new Date(`${lv.from_date}T00:00:00`);
      const last = new Date(`${lv.to_date}T00:00:00`);
      while (d <= last) {
        const iso = d.toLocaleDateString("en-CA");
        if (iso >= start && iso < end) approvedDates.add(iso);
        d.setDate(d.getDate() + 1);
      }
    }
    const count = (st: string[]) => rows.filter((r) => st.includes(r.status)).length;
    const absentRows = rows.filter((r) => r.status === "absent");
    const deductibleAbsent = absentRows.filter((r) => !approvedDates.has(r.date)).length;
    return {
      p: count(["present"]),
      a: absentRows.length,
      l: count(["leave"]),
      h: count(["half_day", "half"]),
      approvedLeaveDays: approvedDates.size,
      deductibleAbsent,
      daysInMonth: new Date(y, m, 0).getDate(),
    };
  };

  const loadPayroll = async () => {
    if (!isAdmin) return;
    const { data } = await sb
      .from("staff_payments")
      .select("*")
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(300);
    setPayments((data as StaffPayment[]) || []);
    // Advance ledger / tay vetan ki table na ho (migration baki)
    // to vetan ka aam kaam na ruke — khali suchi rahegi.
    const [advRes, tpRes, spRes, phRes] = await Promise.all([
      sb
        .from("employee_advances")
        .select("*")
        .is("deleted_at", null)
        .order("given_on", { ascending: false })
        .limit(300),
      sb.from("teacher_private").select("teacher_id, monthly_salary"),
      sb.from("staff_private").select("staff_id, monthly_salary"),
      sb
        .from("payroll_heads")
        .select("name, type, amount")
        .eq("active", true)
        .is("deleted_at", null),
    ]);
    if (!phRes.error)
      setHeadPresets(
        ((phRes.data || []) as Array<Record<string, unknown>>).map((r) => ({
          name: String(r.name || ""),
          type: String(r.type || ""),
          amount: num(r.amount as number),
        }))
      );
    if (!advRes.error) setAdvances((advRes.data as EmployeeAdvance[]) || []);
    const salaryMap: Record<string, number> = {};
    if (!tpRes.error)
      for (const r of (tpRes.data || []) as Array<Record<string, unknown>>)
        salaryMap[`teacher:${String(r.teacher_id)}`] = num(r.monthly_salary as number);
    if (!spRes.error)
      for (const r of (spRes.data || []) as Array<Record<string, unknown>>)
        salaryMap[`staff:${String(r.staff_id)}`] = num(r.monthly_salary as number);
    setMonthlySalary(salaryMap);
  };

  useEffect(() => {
    loadPayroll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin]);

  // Advance par ab tak kitni katauti hui
  const recoveredByAdvance = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of payments) {
      if (p.advance_id && num(p.advance_recovery) > 0)
        map.set(p.advance_id, (map.get(p.advance_id) || 0) + num(p.advance_recovery));
    }
    return map;
  }, [payments]);

  const advanceBalance = (a: EmployeeAdvance): number =>
    Math.max(0, num(a.amount) - (recoveredByAdvance.get(a.id) || 0));

  const personAdvances = useMemo(
    () =>
      advances.filter((a) =>
        payKind === "teacher" ? a.teacher_id === payPersonId : a.staff_id === payPersonId
      ),
    [advances, payKind, payPersonId]
  );
  const openAdvances = personAdvances.filter((a) => advanceBalance(a) > 0);

  // Is mahine is vyakti ko vetan me kitna diya ja chuka hai
  const paidThisMonthFor = (kind: "teacher" | "staff", personId: string, ym: string) =>
    payments
      .filter(
        (pay) =>
          (kind === "teacher" ? pay.teacher_id === personId : pay.staff_id === personId) &&
          pay.month === ym &&
          (pay.type || "salary") !== "advance"
      )
      .reduce((sum, pay) => sum + num(pay.amount), 0);

  // Vyakti/mahina chunte hi: mool vetan = tay vetan − is mahine
  // diya gaya (baki rakam), upasthiti P/A/L/H aur anupasthiti
  // katauti ka sujhav (manzoor avakash par katauti nahi).
  useEffect(() => {
    if (!payPersonId) {
      setPayAttendance(null);
      return;
    }
    const tay = monthlySalary[`${payKind}:${payPersonId}`] || 0;
    const alreadyPaid = paidThisMonthFor(payKind, payPersonId, payMonth);
    setBaseAmount(tay > 0 ? String(Math.max(0, tay - alreadyPaid)) : "");
    const open = advances.filter(
      (a) =>
        (payKind === "teacher" ? a.teacher_id === payPersonId : a.staff_id === payPersonId) &&
        num(a.amount) - (recoveredByAdvance.get(a.id) || 0) > 0
    );
    if (open.length > 0) {
      const first = open[0];
      const balance = num(first.amount) - (recoveredByAdvance.get(first.id) || 0);
      setRecoveryAdvanceId(first.id);
      setRecoveryAmount(
        String(Math.min(num(first.monthly_recovery) || balance, balance))
      );
    } else {
      setRecoveryAdvanceId("");
      setRecoveryAmount("");
    }
    let cancelled = false;
    void fetchMonthAttendance(payKind, payPersonId, payMonth).then((att) => {
      if (cancelled) return;
      const suggestion =
        tay > 0
          ? Math.round((tay / att.daysInMonth) * (att.deductibleAbsent + att.h * 0.5))
          : 0;
      setPayAttendance({ ...att, suggestion });
      // Katauti sujhav sirf pehle bhugtan par bharein; dobara
      // bhugtan me wahi katauti phir na kat jaye (badli ja sakti hai).
      setAbsentDeduction(alreadyPaid > 0 ? "" : suggestion > 0 ? String(suggestion) : "");
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payPersonId, payKind, payMonth]);

  const allowanceTotal = allowanceHeads.reduce((s, h) => s + num(h.amount), 0);
  const deductionHeadsTotal = deductionHeads.reduce((s, h) => s + num(h.amount), 0);
  const grossPay = num(baseAmount) + allowanceTotal + num(bonus);
  const totalDeductions =
    deductionHeadsTotal +
    num(otherDeduction) +
    num(absentDeduction) +
    (recoveryAdvanceId ? num(recoveryAmount) : 0);
  const netPay = grossPay - totalDeductions;

  const thisMonth = monthISO(0);
  const monthTotals = useMemo(() => {
    const rows = payments.filter((p) => p.month === thisMonth);
    return {
      salary: rows
        .filter((p) => (p.type || "salary") !== "advance")
        .reduce((s, p) => s + num(p.amount), 0),
      advance: rows
        .filter((p) => p.type === "advance")
        .reduce((s, p) => s + num(p.amount), 0),
      recovery: rows.reduce((s, p) => s + num(p.advance_recovery), 0),
    };
  }, [payments, thisMonth]);

  // Mahine ka vetan private table me (sirf Admin). Khali chhoda
  // naya record ho to kuch nahi likhte; purana ho to 0 hoga.
  const saveMonthlySalary = async (
    kind: "teacher" | "staff",
    personId: string | null,
    value: string,
    existed: boolean
  ): Promise<string | null> => {
    if (!isAdmin || !personId) return null;
    if (!value.trim() && !existed) return null;
    const table = kind === "teacher" ? "teacher_private" : "staff_private";
    const pk = kind === "teacher" ? "teacher_id" : "staff_id";
    const { error } = await sb.from(table).upsert(
      {
        [pk]: personId,
        monthly_salary: Math.max(0, num(value)),
        deleted_at: null,
      },
      { onConflict: pk }
    );
    return error ? error.message : null;
  };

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
        experience: editTeacher.experience?.trim() || null,
        dob: editTeacher.dob || null,
        gender: editTeacher.gender || null,
        address: editTeacher.address?.trim() || null,
        joining_date: editTeacher.joining_date || todayISO(),
        employment_type: editTeacher.employment_type || "full_time",
        active: editTeacher.active ?? true,
      };
      let savedTeacherId = editTeacher.id || null;
      if (editTeacher.id) {
        const { error } = await sb
          .from("teachers")
          .update(payload)
          .eq("id", editTeacher.id);
        if (error) throw error;
      } else {
        const { data, error } = await sb
          .from("teachers")
          .insert(payload)
          .select("id")
          .single();
        if (error) throw error;
        savedTeacherId = data?.id || null;
      }
      // फ़ोटो private bucket में; अटके तो अभिलेख सहेजा रहता है
      let teacherPhotoError: string | null = null;
      if (savedTeacherId && (teacherPhoto.blob || teacherPhoto.remove)) {
        try {
          await applyPhotoChange(
            "teachers",
            savedTeacherId,
            teacherPhoto,
            editTeacher.photo_url
          );
        } catch (err) {
          teacherPhotoError =
            err instanceof Error ? err.message : String(err);
        }
      }
      const teacherSalaryError = await saveMonthlySalary(
        "teacher",
        savedTeacherId,
        teacherSalary,
        !!editTeacher.id
      );
      if (teacherSalaryError && !teacherPhotoError)
        teacherPhotoError = teacherSalaryError;
      // Batch tick: login (profile) juda ho to profile_batches me
      // save; na juda ho to tick note me rahenge aur niyukti patra
      // par dikhenge — login judne par Settings se lagaye jayenge.
      let batchWarn = "";
      const tickedBatchNames = teacherBatchIds
        .map((id) => batches.find((b) => b.id === id)?.name || "")
        .filter(Boolean);
      if (editTeacher.profile_id && isAdmin) {
        const before = profileBatches[editTeacher.profile_id] || [];
        const add = teacherBatchIds.filter((id) => !before.includes(id));
        const remove = before.filter((id) => !teacherBatchIds.includes(id));
        if (add.length > 0) {
          const { error } = await sb.from("profile_batches").upsert(
            add.map((batch_id) => ({ profile_id: editTeacher.profile_id, batch_id })),
            { onConflict: "profile_id,batch_id", ignoreDuplicates: true }
          );
          if (error) batchWarn = error.message;
        }
        if (!batchWarn && remove.length > 0) {
          const { error } = await sb
            .from("profile_batches")
            .delete()
            .eq("profile_id", editTeacher.profile_id)
            .in("batch_id", remove);
          if (error) batchWarn = error.message;
        }
        if (!batchWarn) await loadProfileBatches();
      } else if (teacherBatchIds.length > 0) {
        setTeacherBatchNote(tickedBatchNames.join(", "));
        batchWarn = hi
          ? "बैच टिक नोट कर लिए गए हैं — शिक्षक का लॉगिन जुड़ने पर ये बैच लागू होंगे।"
          : "Batch ticks noted — they will apply once the teacher login is linked.";
      }
      if (batchWarn && !teacherPhotoError) teacherPhotoError = batchWarn;
      await logActivity({
        actor: profile,
        action: editTeacher.id ? "update" : "create",
        tableName: "teachers",
        recordId: savedTeacherId,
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
      if (teacherPhotoError) {
        toast(
          hi
            ? `शिक्षक सहेजे गए हैं, पर फ़ोटो नहीं चढ़ सकी: ${teacherPhotoError}। बाद में बदलें फ़ॉर्म से फ़ोटो लगा दीजिए।`
            : `Teacher saved, but the photo could not be uploaded: ${teacherPhotoError}. Please add it later from the edit form.`,
          { tone: "error" }
        );
      } else {
        toast(hi ? "शिक्षक की जानकारी सहेज दी गई है।" : "Faculty saved", {
          tone: "success",
        });
      }
      const isNewTeacher = !editTeacher.id;
      setEditTeacher(null);
      setTeacherPhoto(emptyPhotoChange);
      await refreshCore(true);
      loadPayroll();
      // Naye shikshak par niyukti patra apne aap khule (batch pankti ke saath)
      if (isNewTeacher && savedTeacherId) {
        setJoiningPerson({
          name: payload.name,
          post:
            (hi ? "शिक्षक" : "Teacher") +
            (tickedBatchNames.length
              ? hi
                ? ` · बैच: ${tickedBatchNames.join(", ")}`
                : ` · Batches: ${tickedBatchNames.join(", ")}`
              : ""),
          mobile: payload.mobile,
          joining_date: payload.joining_date,
          employment_type: payload.employment_type,
          qualification: payload.qualification,
          salaryKey: `teacher:${savedTeacherId}`,
          personId: savedTeacherId,
          kind: "teacher",
          salaryOverride: num(teacherSalary) || undefined,
        });
      }
    } catch (err) {
      toast(
        err instanceof Error
          ? err.message
          : hi
            ? "शिक्षक की जानकारी सहेजी नहीं जा सकी।"
            : "Failed to save faculty",
        { tone: "error" }
      );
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
        qualification: editStaff.qualification?.trim() || null,
        experience: editStaff.experience?.trim() || null,
        dob: editStaff.dob || null,
        gender: editStaff.gender || null,
        address: editStaff.address?.trim() || null,
        joining_date: editStaff.joining_date || todayISO(),
        employment_type: editStaff.employment_type || "full_time",
        active: editStaff.active ?? true,
      };
      let savedStaffId = editStaff.id || null;
      if (editStaff.id) {
        const { error } = await sb
          .from("staff")
          .update(payload)
          .eq("id", editStaff.id);
        if (error) throw error;
      } else {
        const { data, error } = await sb
          .from("staff")
          .insert(payload)
          .select("id")
          .single();
        if (error) throw error;
        savedStaffId = data?.id || null;
      }
      let staffPhotoError: string | null = null;
      if (savedStaffId && (staffPhoto.blob || staffPhoto.remove)) {
        try {
          await applyPhotoChange(
            "staff",
            savedStaffId,
            staffPhoto,
            editStaff.photo_url
          );
        } catch (err) {
          staffPhotoError = err instanceof Error ? err.message : String(err);
        }
      }
      const staffSalaryError = await saveMonthlySalary(
        "staff",
        savedStaffId,
        staffSalary,
        !!editStaff.id
      );
      if (staffSalaryError && !staffPhotoError)
        staffPhotoError = staffSalaryError;
      await logActivity({
        actor: profile,
        action: editStaff.id ? "update" : "create",
        tableName: "staff",
        recordId: savedStaffId,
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
      if (staffPhotoError) {
        toast(
          hi
            ? `स्टाफ सहेजे गए हैं, पर फ़ोटो नहीं चढ़ सकी: ${staffPhotoError}। बाद में बदलें फ़ॉर्म से फ़ोटो लगा दीजिए।`
            : `Staff member saved, but the photo could not be uploaded: ${staffPhotoError}. Please add it later from the edit form.`,
          { tone: "error" }
        );
      } else {
        toast(hi ? "स्टाफ की जानकारी सहेज दी गई है।" : "Staff member saved", {
          tone: "success",
        });
      }
      const isNewStaff = !editStaff.id;
      setEditStaff(null);
      setStaffPhoto(emptyPhotoChange);
      await refreshCore(true);
      loadPayroll();
      if (isNewStaff && savedStaffId) {
        setJoiningPerson({
          name: payload.name,
          post: payload.post,
          mobile: payload.mobile,
          joining_date: payload.joining_date,
          employment_type: payload.employment_type,
          qualification: payload.qualification,
          salaryKey: `staff:${savedStaffId}`,
          personId: savedStaffId,
          kind: "staff",
          salaryOverride: num(staffSalary) || undefined,
        });
      }
    } catch (err) {
      toast(
        err instanceof Error
          ? err.message
          : hi
            ? "स्टाफ की जानकारी सहेजी नहीं जा सकी।"
            : "Failed to save staff",
        { tone: "error" }
      );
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
            ? "ये कचरे में जाएँगे। बाद में सेटिंग्स के इतिहास से वापस लाए जा सकते हैं। पहले पूरा नाम लिखिए।"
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

  const getPerson = (p: {
    teacher_id?: string | null;
    staff_id?: string | null;
  }): { name: string; mobile: string; detail: string } => {
    if (p.teacher_id) {
      const t = teachers.find((x) => x.id === p.teacher_id);
      return {
        name: t?.name || (hi ? "शिक्षक" : "Faculty"),
        mobile: t?.mobile || "",
        detail: t?.qualification || (hi ? "शिक्षण स्टाफ" : "Teaching Staff"),
      };
    }
    if (p.staff_id) {
      const s = staff.find((x) => x.id === p.staff_id);
      return {
        name: s?.name || (hi ? "स्टाफ" : "Staff"),
        mobile: s?.mobile || "",
        detail: s?.post || (hi ? "गैर-शिक्षण स्टाफ" : "Non-Teaching Staff"),
      };
    }
    return { name: hi ? "कर्मचारी" : "Employee", mobile: "", detail: "" };
  };

  const resetPayForm = () => {
    setPayAmount("");
    setBaseAmount("");
    setBonus("");
    setAbsentDeduction("");
    setOtherDeduction("");
    setAllowanceHeads([]);
    setDeductionHeads([]);
    setRecoveryAdvanceId("");
    setRecoveryAmount("");
    setMonthlyRecovery("");
    setPayNote("");
    setPayMonth(monthISO(0));
    setPayDate(todayISO());
  };

  const savePayroll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !payPersonId) return;
    const person = getPerson(
      payKind === "teacher" ? { teacher_id: payPersonId } : { staff_id: payPersonId }
    );

    if (payType === "salary") {
      const badHead = [...allowanceHeads, ...deductionHeads].find(
        (h) => num(h.amount) > 0 && !h.head.trim()
      );
      if (badHead)
        return toast(
          hi
            ? "हर मद का नाम लिखिए, या वह पंक्ति हटा दीजिए।"
            : "Please name every head, or remove that row.",
          { tone: "error" }
        );
      if (netPay <= 0)
        return toast(
          hi
            ? "शुद्ध वेतन शून्य या उससे कम है — मूल वेतन और कटौती जाँच लीजिए।"
            : "Net salary is zero or less — please check the base salary and deductions.",
          { tone: "error" }
        );
      const chosenAdvance = openAdvances.find((a) => a.id === recoveryAdvanceId);
      if (chosenAdvance && num(recoveryAmount) > advanceBalance(chosenAdvance))
        return toast(
          hi
            ? `कटौती अग्रिम के बाकी ${formatINR(advanceBalance(chosenAdvance))} से अधिक है।`
            : `Recovery is more than the advance balance of ${formatINR(advanceBalance(chosenAdvance))}.`,
          { tone: "error" }
        );
    } else if (num(payAmount) <= 0) {
      return toast(
        hi ? "अग्रिम की राशि लिखिए।" : "Please enter the advance amount.",
        { tone: "error" }
      );
    }

    setSaving(true);
    try {
      const heads: SalaryHead[] = [
        ...allowanceHeads
          .filter((h) => h.head.trim() && num(h.amount) > 0)
          .map((h) => ({
            head: h.head.trim(),
            amount: num(h.amount),
            kind: "allowance" as const,
          })),
        ...deductionHeads
          .filter((h) => h.head.trim() && num(h.amount) > 0)
          .map((h) => ({
            head: h.head.trim(),
            amount: num(h.amount),
            kind: "deduction" as const,
          })),
      ];

      let ledgerId: string | null = null;
      let ledgerWarn = false;
      if (payType === "advance") {
        // Advance ledger me bhi likhiye, taaki har mahine katauti
        // aur baki hisab banta rahe. Ledger na bane to bhugtan
        // phir bhi save hoga, chetaavni ke saath.
        const { data: ledger, error: ledgerErr } = await sb
          .from("employee_advances")
          .insert({
            teacher_id: payKind === "teacher" ? payPersonId : null,
            staff_id: payKind === "staff" ? payPersonId : null,
            amount: num(payAmount),
            given_on: payDate,
            monthly_recovery: num(monthlyRecovery),
            method: payMethod,
            note: payNote.trim() || null,
          })
          .select()
          .single();
        if (ledgerErr) ledgerWarn = true;
        else ledgerId = (ledger as EmployeeAdvance).id;
      }

      const basic = {
        teacher_id: payKind === "teacher" ? payPersonId : null,
        staff_id: payKind === "staff" ? payPersonId : null,
        month: payMonth,
        type: payType,
        amount: payType === "salary" ? netPay : num(payAmount),
        paid_on: payDate,
        method: payMethod,
        receipt_no: makeReceiptNo("SAL"),
        note: payNote.trim() || null,
        paid_by: profile?.id || null,
      };
      const full: Record<string, unknown> =
        payType === "salary"
          ? {
              ...basic,
              base_amount: num(baseAmount),
              // heads ka kul bonus/deduction me juda (upar ki tippani)
              bonus: num(bonus) + allowanceTotal,
              deduction: num(otherDeduction) + deductionHeadsTotal,
              absent_deduction: num(absentDeduction),
              advance_recovery: recoveryAdvanceId ? num(recoveryAmount) : 0,
              advance_id: recoveryAdvanceId || null,
              heads,
            }
          : { ...basic, advance_ledger_id: ledgerId };

      let { data, error } = await sb
        .from("staff_payments")
        .insert(full)
        .select()
        .single();
      let headsWarn = false;
      if (error && /column|schema cache/i.test(error.message)) {
        // Purana database (migration baki): aam bhugtan save kijiye
        headsWarn = payType === "salary" && heads.length > 0;
        const retry = await sb
          .from("staff_payments")
          .insert(basic)
          .select()
          .single();
        data = retry.data;
        error = retry.error;
      }
      if (error) throw error;

      await logActivity({
        actor: profile,
        action: "create",
        tableName: "staff_payments",
        recordId: (data as StaffPayment).id,
        description: `${payType === "salary" ? "Salary" : "Advance"} paid to ${person.name}: ${formatINR(basic.amount)} (${payMonth})`,
      });
      toast(
        payType === "salary"
          ? hi
            ? `वेतन दर्ज हो गया है — ${person.name}, ${formatINR(netPay)}।`
            : `Salary recorded — ${person.name}, ${formatINR(netPay)}.`
          : hi
            ? `अग्रिम दर्ज हो गया है — ${person.name}, ${formatINR(num(payAmount))}।`
            : `Advance recorded — ${person.name}, ${formatINR(num(payAmount))}.`,
        { tone: "success" }
      );
      if (ledgerWarn)
        toast(
          hi
            ? "अग्रिम का खाता नहीं बन सका — कटौती का हिसाब हाथ से रखना होगा।"
            : "The advance ledger could not be created — recovery will need manual tracking.",
          { tone: "error" }
        );
      if (headsWarn)
        toast(
          hi
            ? "मदों का विवरण सहेजा नहीं जा सका, शुद्ध राशि सहेज दी गई है।"
            : "Head details could not be saved (database migration pending); the net amount is saved.",
          { tone: "error" }
        );
      setPaySheet(false);
      setSlip(data as StaffPayment);
      resetPayForm();
      // Vetan/advance save hote hi parchi link ke saath SMS kataar me
      // (dedupe: ek parchi ka ek hi SMS, haath wala button bhi yahi).
      await queueSlipSms(data as StaffPayment, { auto: true });
      await loadPayroll();
    } catch (err) {
      toast(
        err instanceof Error
          ? err.message
          : hi
            ? "भुगतान दर्ज नहीं हो सका।"
            : "Could not record payroll",
        { tone: "error" }
      );
    } finally {
      setSaving(false);
    }
  };

  // ---- Slip ke hisab ----
  const slipBreakdown = (p: StaffPayment) => {
    const heads = Array.isArray(p.heads) ? p.heads : [];
    const allowances = heads.filter((h) => h.kind === "allowance");
    const deductions = heads.filter((h) => h.kind === "deduction");
    const allowanceSum = allowances.reduce((s, h) => s + num(h.amount), 0);
    const deductionSum = deductions.reduce((s, h) => s + num(h.amount), 0);
    const pureBonus = Math.max(0, num(p.bonus) - allowanceSum);
    const pureDeduction = Math.max(0, num(p.deduction) - deductionSum);
    const gross =
      p.base_amount !== null && p.base_amount !== undefined
        ? num(p.base_amount) + allowanceSum + pureBonus
        : null;
    const totalDed =
      deductionSum +
      pureDeduction +
      num(p.absent_deduction) +
      num(p.advance_recovery);
    return { allowances, deductions, pureBonus, pureDeduction, gross, totalDed };
  };

  // Is bhugtan ke baad advance ka baki
  const balanceAfterSlip = (p: StaffPayment): number | null => {
    const advanceId = p.type === "advance" ? p.advance_ledger_id : p.advance_id;
    if (!advanceId) return null;
    const adv = advances.find((a) => a.id === advanceId);
    if (!adv) return p.type === "advance" ? num(p.amount) : null;
    const recoveredOthers = payments
      .filter((x) => x.advance_id === advanceId && x.id !== p.id)
      .reduce((s, x) => s + num(x.advance_recovery), 0);
    return Math.max(
      0,
      num(adv.amount) - recoveredOthers - num(p.advance_recovery)
    );
  };

  const methodLabel = (m: string) =>
    m === "upi"
      ? "UPI"
      : m === "bank"
        ? hi
          ? "बैंक"
          : "Bank"
        : m === "other"
          ? hi
            ? "अन्य"
            : "Other"
          : hi
            ? "नकद"
            : "Cash";

  const slipText = (p: StaffPayment): string => {
    const person = getPerson(p);
    const b = slipBreakdown(p);
    const balance = balanceAfterSlip(p);
    const lines: string[] = [];
    if (hi) {
      lines.push(`${ACADEMY_INFO.nameHi} — ${p.type === "advance" ? "अग्रिम पर्ची" : "वेतन पर्ची"}`);
      lines.push(`नाम: ${person.name}${person.detail ? ` (${person.detail})` : ""}`);
      lines.push(`महीना: ${formatMonthLabel(p.month, "hi")} · रसीद: ${p.receipt_no || ""}`);
      if (p.type !== "advance" && b.gross !== null) {
        lines.push(`मूल वेतन: ${formatINR(p.base_amount)}`);
        for (const h of b.allowances) lines.push(`${h.head}: +${formatINR(h.amount)}`);
        if (b.pureBonus > 0) lines.push(`बोनस: +${formatINR(b.pureBonus)}`);
        lines.push(`कुल देय: ${formatINR(b.gross)}`);
        for (const h of b.deductions) lines.push(`${h.head}: −${formatINR(h.amount)}`);
        if (b.pureDeduction > 0) lines.push(`अन्य कटौती: −${formatINR(b.pureDeduction)}`);
        if (num(p.absent_deduction) > 0)
          lines.push(`अनुपस्थित कटौती: −${formatINR(p.absent_deduction)}`);
        if (num(p.advance_recovery) > 0)
          lines.push(`अग्रिम कटौती: −${formatINR(p.advance_recovery)}`);
      }
      lines.push(
        `${p.type === "advance" ? "दिया गया अग्रिम" : "शुद्ध वेतन"}: ${formatINR(p.amount)} (${methodLabel(p.method)}, ${formatDate(p.paid_on, "hi")})`
      );
      if (balance !== null) lines.push(`अग्रिम बाकी: ${formatINR(balance)}`);
      if (p.note) lines.push(`टिप्पणी: ${p.note}`);
      lines.push(
        renderTemplate(settings, "salary_slip_footer_hi", {
          name: person.name,
          amount: formatINR(p.amount),
          month: formatMonthLabel(p.month, "hi"),
          receipt_no: p.receipt_no || "",
          date: formatDate(p.paid_on, "hi"),
        })
      );
    } else {
      lines.push(`${ACADEMY_INFO.nameEn} — ${p.type === "advance" ? "Advance Slip" : "Salary Slip"}`);
      lines.push(`Name: ${person.name}${person.detail ? ` (${person.detail})` : ""}`);
      lines.push(`Month: ${formatMonthLabel(p.month, "en")} · Receipt: ${p.receipt_no || ""}`);
      if (p.type !== "advance" && b.gross !== null) {
        lines.push(`Base salary: ${formatINR(p.base_amount)}`);
        for (const h of b.allowances) lines.push(`${h.head}: +${formatINR(h.amount)}`);
        if (b.pureBonus > 0) lines.push(`Bonus: +${formatINR(b.pureBonus)}`);
        lines.push(`Gross pay: ${formatINR(b.gross)}`);
        for (const h of b.deductions) lines.push(`${h.head}: −${formatINR(h.amount)}`);
        if (b.pureDeduction > 0) lines.push(`Other deduction: −${formatINR(b.pureDeduction)}`);
        if (num(p.absent_deduction) > 0)
          lines.push(`Absent deduction: −${formatINR(p.absent_deduction)}`);
        if (num(p.advance_recovery) > 0)
          lines.push(`Advance recovery: −${formatINR(p.advance_recovery)}`);
      }
      lines.push(
        `${p.type === "advance" ? "Advance given" : "Net salary"}: ${formatINR(p.amount)} (${methodLabel(p.method)}, ${formatDate(p.paid_on, "en")})`
      );
      if (balance !== null) lines.push(`Advance balance: ${formatINR(balance)}`);
      if (p.note) lines.push(`Note: ${p.note}`);
      lines.push(
        renderTemplate(settings, "salary_slip_footer_en", {
          name: person.name,
          amount: formatINR(p.amount),
          month: formatMonthLabel(p.month, "en"),
          receipt_no: p.receipt_no || "",
          date: formatDate(p.paid_on, "en"),
        })
      );
    }
    return lines.join("\n");
  };

  const sendSlipWhatsApp = (p: StaffPayment) => {
    const person = getPerson(p);
    if (person.mobile.replace(/\D/g, "").length < 10)
      return toast(
        hi
          ? `${person.name} का मोबाइल नंबर दर्ज नहीं है।`
          : `No mobile number is recorded for ${person.name}.`,
        { tone: "error" }
      );
    window.open(whatsappUrl(person.mobile, slipText(p)), "_blank");
  };

  // SMS: ek shisht Devanagari SMS (70 akshar tak), sms_queue me.
  // Asli SMS SIM wale phone/app se jata hai, jaise baaki SMS.
  const queueSlipSms = async (
    p: StaffPayment,
    opts?: { auto?: boolean }
  ): Promise<boolean> => {
    // Auto SMS band hai (23 Dec 2026): vetan dete hi SMS apne
    // aap nahi jayega. Sirf button dabane par jayega.
    if (opts?.auto) return false;
    const person = getPerson(p);
    const mobile = smsMobile(person.mobile);
    if (!mobile) {
      toast(
        hi
          ? `${person.name} का मोबाइल नंबर दर्ज नहीं है${opts?.auto ? " — SMS नहीं गया" : ""}।`
          : `No mobile number is recorded for ${person.name}${opts?.auto ? " — SMS not sent" : ""}.`,
        { tone: "error" }
      );
      return false;
    }
    const b = slipBreakdown(p);
    const tay =
      monthlySalary[p.teacher_id ? `teacher:${p.teacher_id}` : `staff:${p.staff_id}`] || 0;
    let balance = 0;
    if (p.type !== "advance") {
      if (tay > 0) {
        const cumulative =
          payments
            .filter(
              (x) =>
                x.id !== p.id &&
                x.month === p.month &&
                (x.type || "salary") !== "advance" &&
                (p.teacher_id ? x.teacher_id === p.teacher_id : x.staff_id === p.staff_id)
            )
            .reduce((sum, x) => sum + num(x.amount), 0) + num(p.amount);
        balance = Math.max(0, tay - cumulative);
      } else if (b.gross !== null) {
        balance = Math.max(0, b.gross - b.totalDed - num(p.amount));
      }
    }
    const partial = p.type !== "advance" && balance > 0.01;
    // Parchi ka link (create_salary_link); na bane to bina link SMS.
    let slipLink = "";
    try {
      const days = Math.max(1, Math.min(730, Number(settings.parent_link_days || 180) || 180));
      const { data: linkData } = await sb.rpc("create_salary_link", {
        p_teacher: p.teacher_id || null,
        p_staff: p.staff_id || null,
        p_days: days,
        p_label: person.name,
        p_month: p.month,
      });
      const token = (linkData as { token?: string } | null)?.token;
      if (token) slipLink = portalLinkUrl(token);
    } catch {
      slipLink = "";
    }
    const templateMessage = renderSmsTemplate(
      settings,
      p.type === "advance"
        ? "advance_paid_sms"
        : partial
          ? "salary_partial_sms"
          : "salary_paid_sms",
      {
        name: smsFirstName(person.name),
        naam: person.name,
        amount: smsAmount(num(p.amount)),
        salary: smsAmount(num(p.amount)),
        balance: smsAmount(balance),
        month: smsMonth(p.month),
        receipt_no: p.receipt_no || "",
        date: smsDate(p.paid_on),
        link: slipLink,
      }
    );
    // Ek SMS (70 akshar) me link ke saath: lamba ho to chhota roop,
    // link kabhi kata nahi jata.
    let message = slipLink ? `${templateMessage} ${slipLink}` : templateMessage;
    if (slipLink && message.length > 70) {
      const short =
        p.type === "advance"
          ? `नमस्ते ${smsFirstName(person.name)}, अग्रिम ${smsAmount(num(p.amount))} दिया गया। पर्ची: ${slipLink}`
          : partial
            ? `नमस्ते ${smsFirstName(person.name)}, वेतन ${smsAmount(num(p.amount))} दिया, ${smsAmount(balance)} बाकी। पर्ची: ${slipLink}`
            : `नमस्ते ${smsFirstName(person.name)}, वेतन ${smsAmount(num(p.amount))} दिया गया। पर्ची: ${slipLink}`;
      message = short.length <= 70 ? short : slipLink;
    }
    setSmsBusy(true);
    try {
      const { error } = await sb.from("sms_queue").insert({
        kind:
          p.type === "advance"
            ? "advance_paid"
            : partial
              ? "salary_partial"
              : "salary_paid",
        teacher_id: p.teacher_id || null,
        staff_id: p.staff_id || null,
        mobile,
        message,
        month: p.month,
        dedupe_key: `salary-slip-${p.id}`,
        created_by: profile?.id || null,
      });
      if (error && /duplicate|unique/i.test(error.message)) {
        if (!opts?.auto)
          toast(
            hi
              ? "इस पर्ची का SMS पहले ही सूची में डाल दिया गया है।"
              : "The SMS for this slip is already in the sending list.",
            { tone: "success" }
          );
        return true;
      }
      if (error) throw error;
      await sendQueuedSmsNowByDedupe(`salary-slip-${p.id}`);
      toast(
        slipLink
          ? hi
            ? "पर्ची के लिंक के साथ SMS भेजने की सूची में डाल दिया गया है।"
            : "SMS with the slip link added to the sending list."
          : hi
            ? "SMS भेजने की सूची में डाल दिया गया है (पर्ची का लिंक नहीं बन सका)।"
            : "SMS added to the sending list (the slip link could not be made).",
        { tone: "success" }
      );
      return true;
    } catch (err) {
      toast(
        (hi ? "SMS सूची में नहीं डाला जा सका: " : "Could not queue the SMS: ") +
          (err instanceof Error ? err.message : String(err)),
        { tone: "error" }
      );
      return false;
    } finally {
      setSmsBusy(false);
    }
  };

  // --- Vetan sheet (mahina) + baki suchi ---
  const salarySheetRows = useMemo(() => {
    const people = [
      ...teachers.filter((t) => t.active).map((t) => ({ kind: "teacher" as const, person: t as Teacher | StaffMember })),
      ...staff.filter((st) => st.active).map((st) => ({ kind: "staff" as const, person: st as Teacher | StaffMember })),
    ];
    return people
      .map(({ kind, person }) => {
        const mine = payments.filter(
          (pay) =>
            pay.month === payrollMonth &&
            (pay.type || "salary") !== "advance" &&
            (kind === "teacher" ? pay.teacher_id === person.id : pay.staff_id === person.id)
        );
        const tay =
          monthlySalary[`${kind}:${person.id}`] ||
          mine.reduce((mx, pay) => Math.max(mx, num(pay.base_amount)), 0);
        const bonusTotal = mine.reduce((sum, pay) => sum + num(pay.bonus), 0);
        const katauti = mine.reduce(
          (sum, pay) => sum + num(pay.deduction) + num(pay.absent_deduction),
          0
        );
        const advanceKatauti = mine.reduce((sum, pay) => sum + num(pay.advance_recovery), 0);
        const diya = mine.reduce((sum, pay) => sum + num(pay.amount), 0);
        const payable = tay + bonusTotal - katauti - advanceKatauti;
        const baki = Math.max(0, payable - diya);
        const advanceBaki = advances
          .filter((a) => (kind === "teacher" ? a.teacher_id === person.id : a.staff_id === person.id))
          .reduce((sum, a) => sum + advanceBalance(a), 0);
        return { kind, person, tay, bonusTotal, katauti, advanceKatauti, diya, baki, advanceBaki };
      })
      .filter((r) => r.tay > 0 || r.diya > 0)
      .sort((a, b) => b.baki - a.baki || a.person.name.localeCompare(b.person.name));
    // advanceBalance payments par nirbhar hai
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teachers, staff, payments, advances, monthlySalary, payrollMonth]);
  const salaryDueRows = salarySheetRows.filter((r) => r.baki > 0);

  const openPayFor = (kind: "teacher" | "staff", personId: string) => {
    resetPayForm();
    setPayKind(kind);
    setPayType("salary");
    setPayMonth(payrollMonth);
    setPayPersonId(personId);
    setPaySheet(true);
  };

  // --- Profile sheet kholna ---
  const openProfile = async (kind: "teacher" | "staff", person: Teacher | StaffMember) => {
    setProfilePerson({ kind, person });
    setProfileAttendance(null);
    setProfilePrivate(null);
    const att = await fetchMonthAttendance(kind, person.id, monthISO(0));
    setProfileAttendance({ p: att.p, a: att.a, l: att.l, h: att.h });
    if (isAdmin) {
      const table = kind === "teacher" ? "teacher_private" : "staff_private";
      const col = kind === "teacher" ? "teacher_id" : "staff_id";
      const { data } = await sb.from(table).select("*").eq(col, person.id).maybeSingle();
      if (data) setProfilePrivate(data as Record<string, unknown>);
    }
  };

  // Niyukti patra ka SMS (patra khula ho tab button dikhta hai)
  const queueJoiningSms = async () => {
    if (!joiningPerson || joiningSmsBusy) return;
    const mobile = smsMobile(joiningPerson.mobile);
    if (!mobile)
      return toast(
        hi ? "मोबाइल नंबर दर्ज नहीं है।" : "No mobile number is recorded.",
        { tone: "error" }
      );
    setJoiningSmsBusy(true);
    try {
      const message = `नमस्ते ${smsFirstName(joiningPerson.name)}, तथागत PSC Academy में आपकी नियुक्ति हो गई है। नियुक्ति पत्र कार्यालय से मिलेगा।`;
      const { error } = await sb.from("sms_queue").insert({
        kind: "joining_letter",
        teacher_id: joiningPerson.kind === "teacher" ? joiningPerson.personId || null : null,
        staff_id: joiningPerson.kind === "staff" ? joiningPerson.personId || null : null,
        mobile,
        message: message.length <= 70 ? message : message.slice(0, 70).trimEnd(),
        month: monthISO(0),
        dedupe_key: `joining:${joiningPerson.kind || "person"}:${joiningPerson.personId || joiningPerson.name}`,
        created_by: profile?.id || null,
      });
      if (error && /duplicate|unique/i.test(error.message)) {
        toast(hi ? "नियुक्ति का SMS पहले ही सूची में है।" : "The joining SMS is already in the list.", { tone: "success" });
        return;
      }
      if (error) throw error;
      await sendQueuedSmsNowByDedupe(
        `joining:${joiningPerson.kind || "person"}:${joiningPerson.personId || joiningPerson.name}`
      );
      toast(hi ? "नियुक्ति का SMS सूची में डाल दिया गया है।" : "Joining SMS added to the sending list.", { tone: "success" });
    } catch (err) {
      toast(
        (hi ? "SMS सूची में नहीं डाला जा सका: " : "Could not queue the SMS: ") +
          (err instanceof Error ? err.message : String(err)),
        { tone: "error" }
      );
    } finally {
      setJoiningSmsBusy(false);
    }
  };

  const headRowsEditor = (
    rows: HeadRow[],
    setRows: React.Dispatch<React.SetStateAction<HeadRow[]>>,
    presets: string[],
    listId: string,
    kind: "allowance" | "deduction"
  ) => (
    <div className="space-y-2">
      <datalist id={listId}>
        {presets.map((preset) => (
          <option key={preset} value={preset} />
        ))}
      </datalist>
      {rows.map((row, i) => (
        <div key={i} className="flex items-center gap-2">
          <Input
            list={listId}
            value={row.head}
            placeholder={hi ? "मद का नाम" : "Head name"}
            onChange={(e) => {
              const name = e.target.value;
              const preset = headPresets.find(
                (presetRow) =>
                  presetRow.type === kind &&
                  presetRow.name.toLowerCase() === name.trim().toLowerCase()
              );
              setRows(
                rows.map((r, j) =>
                  j === i
                    ? {
                        head: name,
                        amount:
                          preset && preset.amount > 0
                            ? String(preset.amount)
                            : r.amount,
                      }
                    : r
                )
              );
            }}
            className="flex-1 min-w-0"
          />
          <Input
            type="number"
            min="0"
            value={row.amount}
            placeholder="₹"
            onChange={(e) =>
              setRows(rows.map((r, j) => (j === i ? { ...r, amount: e.target.value } : r)))
            }
            className="w-28 font-mono shrink-0"
          />
          <Button
            type="button"
            size="sm"
            variant="ghost"
            aria-label={hi ? "पंक्ति हटाइए" : "Remove row"}
            onClick={() => setRows(rows.filter((_, j) => j !== i))}
          >
            <X size={14} />
          </Button>
        </div>
      ))}
      <Button
        type="button"
        size="sm"
        variant="secondary"
        onClick={() => setRows([...rows, { head: "", amount: "" }])}
      >
        <Plus size={13} /> {hi ? "मद जोड़िए" : "Add head"}
      </Button>
    </div>
  );

  if (!isManager) {
    return (
      <EmptyState
        icon={<Users size={20} />}
        title={
          hi
            ? "शिक्षक और स्टाफ की जानकारी केवल Admin और Principal देख सकते हैं।"
            : "Teacher and staff details can be seen only by Admin and Principal."
        }
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <SegmentedTabs
          active={tab}
          onChange={setTab}
          tabs={[
            {
              id: "teachers",
              label: hi ? "शिक्षक" : "Faculty",
              count: teachers.filter((t) => t.active).length,
            },
            {
              id: "staff",
              label: hi ? "गैर-शिक्षण स्टाफ" : "Non-Teaching",
              count: staff.filter((s) => s.active).length,
            },
            ...(isAdmin
              ? [
                  {
                    id: "payroll",
                    label: hi ? "वेतन और अग्रिम" : "Salary & Advances",
                    count: payments.length,
                  },
                  {
                    id: "heads",
                    label: hi ? "वेतन मदें" : "Payroll Heads",
                    count: headPresets.length || undefined,
                  },
                ]
              : []),
          ]}
        />
        <ActionRow>
          {tab === "teachers" && (
            <Button size="sm" onClick={() => setEditTeacher({ active: true, joining_date: todayISO() })}>
              <Plus size={14} /> {hi ? "शिक्षक जोड़िए" : "Add Faculty"}
            </Button>
          )}
          {tab === "staff" && (
            <Button size="sm" onClick={() => setEditStaff({ active: true, joining_date: todayISO() })}>
              <Plus size={14} /> {hi ? "स्टाफ जोड़िए" : "Add Staff"}
            </Button>
          )}
          {tab === "heads" && isAdmin && (
        <div className="col-span-2 sm:col-span-1 w-full"><PayrollHeadsPanel onChanged={loadPayroll} /></div>
      )}

      {tab === "payroll" && isAdmin && (
            <Button size="sm" onClick={() => setPaySheet(true)}>
              <Wallet size={14} /> {hi ? "भुगतान दर्ज कीजिए" : "Record Payout"}
            </Button>
          )}
        </ActionRow>
      </div>

      {tab === "teachers" && (
        <Card>
          <SectionHeader title={hi ? "शिक्षण स्टाफ" : "Teaching Faculty"} />
          <div className="space-y-2.5 mb-3">
            <Input
              value={listSearch}
              onChange={(e) => setListSearch(e.target.value)}
              placeholder={hi ? "नाम, मोबाइल या पद से खोजिए…" : "Search by name, mobile or post..."}
              aria-label={hi ? "कर्मचारी खोजिए" : "Search employees"}
            />
            <div className="flex flex-nowrap overflow-x-auto no-scrollbar sm:flex-wrap gap-1.5 [&>button]:shrink-0">
              {(
                [
                  ["all", hi ? "सब" : "All"],
                  ["active", hi ? "चालू" : "Active"],
                  ["inactive", hi ? "निष्क्रिय" : "Inactive"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setListFilter(id)}
                  className={`min-h-[36px] px-3 rounded-full border text-xs font-medium cursor-pointer ${
                    listFilter === id
                      ? "bg-navy-900 text-white border-navy-900 dark:bg-gold-500 dark:text-navy-950 dark:border-gold-500"
                      : "border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          {teachers.length === 0 ? (
            <EmptyState
              icon={<Users size={20} />}
              title={hi ? "अभी कोई शिक्षक नहीं जोड़ा गया है" : "No faculty added yet"}
            />
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
               {teachers
                .filter((tr) => {
                  const q = listSearch.trim().toLowerCase();
                  const match =
                    !q ||
                    tr.name.toLowerCase().includes(q) ||
                    (tr.mobile || "").includes(q) ||
                    (tr.qualification || "").toLowerCase().includes(q);
                  return match && (listFilter === "all" || (listFilter === "active" ? tr.active : !tr.active));
                })
                .map((tr) => (
                <div key={tr.id} className="py-3 flex flex-col gap-2.5">
                  <div className="flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <EditableAvatar
                      name={tr.name}
                      photoUrl={tr.photo_url}
                      kind="teachers"
                      recordId={tr.id}
                      hi={hi}
                      canEdit={isManager}
                      className="w-10 h-10"
                      onSaved={() => refreshCore(true)}
                    />
                    <div className="min-w-0">
                      <button type="button" onClick={() => void openProfile("teacher", tr)} className="text-sm font-medium text-slate-900 dark:text-white text-left cursor-pointer hover:underline break-words">
                        {tr.name}
                      </button>
                      <div className="text-xs text-slate-500 break-words [overflow-wrap:anywhere]">
                        {[tr.qualification, tr.mobile, tr.email].filter(Boolean).join(" · ") ||
                          (hi ? "शिक्षक" : "Faculty")}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-expanded={openCard === "teacher:" + tr.id}
                    onClick={() => setOpenCard(openCard === "teacher:" + tr.id ? null : "teacher:" + tr.id)}
                    className="shrink-0 inline-flex lg:hidden items-center gap-1 min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    {hi ? "कार्रवाई" : "Actions"}
                    <ChevronDown size={14} className={openCard === "teacher:" + tr.id ? "rotate-180 transition-transform" : "transition-transform"} />
                  </button>
                  </div>
                  <div className={(openCard === "teacher:" + tr.id ? "flex" : "hidden") + " lg:flex items-center gap-2 flex-wrap [&>button]:shrink-0"}>
                    <StatusText tone={tr.active ? "success" : "danger"}>
                      {tr.active ? (hi ? "सक्रिय" : "Active") : hi ? "निष्क्रिय" : "Inactive"}
                    </StatusText>
                    <Button size="sm" variant="secondary" onClick={() => setEditTeacher(tr)}>
                      {hi ? "बदलिए" : "Edit"}
                    </Button>
                    {isManager && (
                      <Button size="sm" variant="secondary" onClick={() =>
                          setJoiningPerson({
                            ...tr,
                            post:
                              (hi ? "शिक्षक" : "Teacher") +
                              (batchNamesOf(tr.profile_id).length
                                ? hi
                                  ? ` · बैच: ${batchNamesOf(tr.profile_id).join(", ")}`
                                  : ` · Batches: ${batchNamesOf(tr.profile_id).join(", ")}`
                                : ""),
                            salaryKey: `teacher:${tr.id}`,
                            personId: tr.id,
                            kind: "teacher",
                          })
                        }>
                        {hi ? "नियुक्ति पत्र" : "Joining Letter"}
                      </Button>
                    )}
                    {isAdmin && (
                      <PrivateRecordButton
                        kind="teacher"
                        personId={tr.id}
                        personName={tr.name}
                        onSaved={loadPayroll}
                      />
                    )}
                    {isAdmin && (
                      <SalaryPortalButton
                        kind="teacher"
                        personId={tr.id}
                        personName={tr.name}
                        mobile={tr.mobile}
                      />
                    )}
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
          <SectionHeader title={hi ? "गैर-शिक्षण स्टाफ" : "Non-Teaching Staff"} />
          <div className="space-y-2.5 mb-3">
            <Input
              value={listSearch}
              onChange={(e) => setListSearch(e.target.value)}
              placeholder={hi ? "नाम, मोबाइल या पद से खोजिए…" : "Search by name, mobile or post..."}
              aria-label={hi ? "कर्मचारी खोजिए" : "Search employees"}
            />
            <div className="flex flex-nowrap overflow-x-auto no-scrollbar sm:flex-wrap gap-1.5 [&>button]:shrink-0">
              {(
                [
                  ["all", hi ? "सब" : "All"],
                  ["active", hi ? "चालू" : "Active"],
                  ["inactive", hi ? "निष्क्रिय" : "Inactive"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setListFilter(id)}
                  className={`min-h-[36px] px-3 rounded-full border text-xs font-medium cursor-pointer ${
                    listFilter === id
                      ? "bg-navy-900 text-white border-navy-900 dark:bg-gold-500 dark:text-navy-950 dark:border-gold-500"
                      : "border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          {staff.length === 0 ? (
            <EmptyState
              icon={<Briefcase size={20} />}
              title={hi ? "अभी कोई स्टाफ नहीं जोड़ा गया है" : "No staff added yet"}
            />
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
               {staff
                .filter((st) => {
                  const q = listSearch.trim().toLowerCase();
                  const match =
                    !q ||
                    st.name.toLowerCase().includes(q) ||
                    (st.mobile || "").includes(q) ||
                    (st.post || "").toLowerCase().includes(q);
                  return match && (listFilter === "all" || (listFilter === "active" ? st.active : !st.active));
                })
                .map((st) => (
                <div key={st.id} className="py-3 flex flex-col gap-2.5">
                  <div className="flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <EditableAvatar
                      name={st.name}
                      photoUrl={st.photo_url}
                      kind="staff"
                      recordId={st.id}
                      hi={hi}
                      canEdit={isManager}
                      className="w-10 h-10"
                      onSaved={() => refreshCore(true)}
                    />
                    <div className="min-w-0">
                      <button type="button" onClick={() => void openProfile("staff", st)} className="text-sm font-medium text-slate-900 dark:text-white text-left cursor-pointer hover:underline break-words">
                        {st.name}
                      </button>
                      <div className="text-xs text-slate-500 break-words [overflow-wrap:anywhere]">
                        {[st.post, st.mobile, st.email].filter(Boolean).join(" · ") ||
                          (hi ? "स्टाफ" : "Staff")}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-expanded={openCard === "staff:" + st.id}
                    onClick={() => setOpenCard(openCard === "staff:" + st.id ? null : "staff:" + st.id)}
                    className="shrink-0 inline-flex lg:hidden items-center gap-1 min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    {hi ? "कार्रवाई" : "Actions"}
                    <ChevronDown size={14} className={openCard === "staff:" + st.id ? "rotate-180 transition-transform" : "transition-transform"} />
                  </button>
                  </div>
                  <div className={(openCard === "staff:" + st.id ? "flex" : "hidden") + " lg:flex items-center gap-2 flex-wrap [&>button]:shrink-0"}>
                    <StatusText tone={st.active ? "success" : "danger"}>
                      {st.active ? (hi ? "सक्रिय" : "Active") : hi ? "निष्क्रिय" : "Inactive"}
                    </StatusText>
                    <Button size="sm" variant="secondary" onClick={() => setEditStaff(st)}>
                      {hi ? "बदलिए" : "Edit"}
                    </Button>
                    {isManager && (
                      <Button size="sm" variant="secondary" onClick={() => setJoiningPerson({ ...st, salaryKey: `staff:${st.id}`, personId: st.id, kind: "staff" })}>
                        {hi ? "नियुक्ति पत्र" : "Joining Letter"}
                      </Button>
                    )}
                    {isAdmin && (
                      <PrivateRecordButton
                        kind="staff"
                        personId={st.id}
                        personName={st.name}
                        onSaved={loadPayroll}
                      />
                    )}
                    {isAdmin && (
                      <SalaryPortalButton
                        kind="staff"
                        personId={st.id}
                        personName={st.name}
                        mobile={st.mobile}
                      />
                    )}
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
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {[
              {
                label: hi
                  ? `इस महीने का वेतन (${formatMonthLabel(thisMonth, "hi")})`
                  : `Salary this month (${formatMonthLabel(thisMonth, "en")})`,
                value: monthTotals.salary,
              },
              {
                label: hi ? "इस महीने का अग्रिम" : "Advance this month",
                value: monthTotals.advance,
              },
              {
                label: hi ? "इस महीने की अग्रिम कटौती" : "Advance recovery this month",
                value: monthTotals.recovery,
              },
            ].map((item) => (
              <Card key={item.label} className="!p-3.5">
                <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                  {item.label}
                </div>
                <div className="font-mono text-base sm:text-lg font-bold tabular-nums text-slate-900 dark:text-white mt-1">
                  {formatINR(item.value)}
                </div>
              </Card>
            ))}
          </div>


          <Card>
            <SectionHeader
              title={hi ? "वेतन बाकी सूची" : "Salary Due List"}
              subtitle={
                hi
                  ? `${formatMonthLabel(payrollMonth, "hi")} — जिनका वेतन बाकी है`
                  : `${formatMonthLabel(payrollMonth, "en")} — salary still due`
              }
              action={
                <Input
                  type="month"
                  value={payrollMonth}
                  onChange={(e) => setPayrollMonth(e.target.value)}
                  className="w-auto tabular-nums"
                  aria-label={hi ? "महीना चुनिए" : "Choose month"}
                />
              }
            />
            {salaryDueRows.length === 0 ? (
              <EmptyState
                icon={<Wallet size={20} />}
                title={hi ? "इस महीने किसी का वेतन बाकी नहीं है" : "No salary is due this month"}
              />
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
                {salaryDueRows.map((r) => (
                  <div key={`${r.kind}:${r.person.id}`} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-medium truncate">{r.person.name}</div>
                      <div className="text-xs text-slate-500 tabular-nums">
                        {hi ? "तय वेतन" : "Fixed"} {formatINR(r.tay)} · {hi ? "दिया" : "Paid"} {formatINR(r.diya)}
                        {r.advanceBaki > 0
                          ? hi
                            ? ` · अग्रिम बाकी ${formatINR(r.advanceBaki)}`
                            : ` · Advance balance ${formatINR(r.advanceBaki)}`
                          : ""}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono text-sm font-bold text-rose-700 dark:text-rose-400 tabular-nums">
                        {formatINR(r.baki)}
                      </span>
                      <Button size="sm" onClick={() => openPayFor(r.kind, r.person.id)}>
                        {hi ? "वेतन दीजिए" : "Pay Salary"}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card className="print-area">
            <SectionHeader
              title={hi ? `वेतन शीट — ${formatMonthLabel(payrollMonth, "hi")}` : `Salary Sheet — ${formatMonthLabel(payrollMonth, "en")}`}
              action={
                <Button size="sm" variant="secondary" onClick={() => window.print()}>
                  <Printer size={13} /> {hi ? "छापिए" : "Print"}
                </Button>
              }
            />
            {salarySheetRows.length === 0 ? (
              <EmptyState icon={<Wallet size={20} />} title={hi ? "इस महीने का वेतन विवरण नहीं है" : "No salary details for this month"} />
            ) : (
              <>
              {/* Mobile: har vyakti ka card, rakam kabhi nahi tootegi */}
              <div className="md:hidden print:hidden divide-y divide-slate-100 dark:divide-[#1A2940]">
                {salarySheetRows.map((r) => (
                  <div key={`${r.kind}:${r.person.id}`} className="py-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="text-sm font-medium text-slate-900 dark:text-white min-w-0">{r.person.name}</div>
                      <div className="shrink-0 text-right">
                        <div className="text-[11px] text-slate-500">{hi ? "बाकी" : "Due"}</div>
                        <div className="font-mono font-semibold tabular-nums text-rose-700 dark:text-rose-400">{formatINR(r.baki)}</div>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-x-4 gap-y-1 mt-2 text-xs tabular-nums">
                      <div className="flex justify-between gap-2"><span className="text-slate-500">{hi ? "तय वेतन" : "Fixed"}</span><span className="font-mono">{formatINR(r.tay)}</span></div>
                      <div className="flex justify-between gap-2"><span className="text-slate-500">{hi ? "दिया" : "Paid"}</span><span className="font-mono font-semibold">{formatINR(r.diya)}</span></div>
                      <div className="flex justify-between gap-2"><span className="text-slate-500">{hi ? "+ बोनस/भत्ता" : "+ Bonus"}</span><span className="font-mono">{formatINR(r.bonusTotal)}</span></div>
                      <div className="flex justify-between gap-2"><span className="text-slate-500">{hi ? "− कटौती" : "− Deduction"}</span><span className="font-mono">{formatINR(r.katauti)}</span></div>
                      <div className="flex justify-between gap-2"><span className="text-slate-500">{hi ? "− अग्रिम कटौती" : "− Advance Recovery"}</span><span className="font-mono">{formatINR(r.advanceKatauti)}</span></div>
                      <div className="flex justify-between gap-2"><span className="text-slate-500">{hi ? "अग्रिम बाकी" : "Advance Balance"}</span><span className="font-mono">{formatINR(r.advanceBaki)}</span></div>
                    </div>
                  </div>
                ))}
              </div>
              <div className="hidden md:block print:block overflow-x-auto">
                <table className="w-full text-sm tabular-nums">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-[#1F2F47] text-left text-xs font-medium text-slate-500">
                      <th className="py-2 pr-3">{hi ? "नाम" : "Name"}</th>
                      <th className="py-2 px-2 text-right">{hi ? "तय वेतन" : "Fixed"}</th>
                      <th className="py-2 px-2 text-right">{hi ? "+ बोनस/भत्ता" : "+ Bonus"}</th>
                      <th className="py-2 px-2 text-right">{hi ? "− कटौती" : "− Deduction"}</th>
                      <th className="py-2 px-2 text-right">{hi ? "− अग्रिम कटौती" : "− Advance Recovery"}</th>
                      <th className="py-2 px-2 text-right">{hi ? "दिया" : "Paid"}</th>
                      <th className="py-2 px-2 text-right">{hi ? "बाकी" : "Due"}</th>
                      <th className="py-2 pl-2 text-right">{hi ? "अग्रिम बाकी" : "Advance Balance"}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#1A2940]">
                    {salarySheetRows.map((r) => (
                      <tr key={`${r.kind}:${r.person.id}`}>
                        <td className="py-2.5 pr-3 font-medium">{r.person.name}</td>
                        <td className="py-2.5 px-2 text-right font-mono">{formatINR(r.tay)}</td>
                        <td className="py-2.5 px-2 text-right font-mono">{formatINR(r.bonusTotal)}</td>
                        <td className="py-2.5 px-2 text-right font-mono">{formatINR(r.katauti)}</td>
                        <td className="py-2.5 px-2 text-right font-mono">{formatINR(r.advanceKatauti)}</td>
                        <td className="py-2.5 px-2 text-right font-mono font-semibold">{formatINR(r.diya)}</td>
                        <td className="py-2.5 px-2 text-right font-mono font-semibold text-rose-700 dark:text-rose-400">{formatINR(r.baki)}</td>
                        <td className="py-2.5 pl-2 text-right font-mono">{formatINR(r.advanceBaki)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              </>
            )}
          </Card>

          <Card>
            <SectionHeader
              title={hi ? "वेतन और अग्रिम का विवरण" : "Salary & Advance Ledger"}
              subtitle={
                hi
                  ? "कुल और वेतन केवल Admin को दिखता है।"
                  : "Totals and salary are visible to the Admin only."
              }
            />
            {payments.length === 0 ? (
              <EmptyState
                icon={<Wallet size={20} />}
                title={hi ? "अभी कोई भुगतान दर्ज नहीं है" : "No payouts recorded"}
              />
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
                {payments.map((p) => (
                  <div key={p.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 dark:text-white">
                        {getPerson(p).name}
                      </div>
                      <div className="text-xs text-slate-500 tabular-nums">
                        {p.type === "advance"
                          ? hi
                            ? "अग्रिम"
                            : "Advance"
                          : hi
                            ? "वेतन"
                            : "Salary"}{" "}
                        · {formatMonthLabel(p.month, hi ? "hi" : "en")} ·{" "}
                        {formatDate(p.paid_on, hi ? "hi" : "en")}
                        {num(p.advance_recovery) > 0
                          ? hi
                            ? ` · अग्रिम कटौती ${formatINR(p.advance_recovery)}`
                            : ` · recovery ${formatINR(p.advance_recovery)}`
                          : ""}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono text-sm font-bold tabular-nums">
                        {formatINR(p.amount)}
                      </span>
                      <Button size="sm" variant="secondary" onClick={() => setSlip(p)}>
                        <Printer size={13} /> {hi ? "पर्ची" : "Slip"}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card>
            <SectionHeader
              title={hi ? "अग्रिम / ऋण का खाता" : "Advance / Loan Ledger"}
              subtitle={
                hi
                  ? `कुल बाकी अग्रिम ${formatINR(advances.reduce((s, a) => s + advanceBalance(a), 0))} — वेतन से कटौती अपने आप घटती है।`
                  : `Total advance balance ${formatINR(advances.reduce((s, a) => s + advanceBalance(a), 0))} — salary recovery reduces it automatically.`
              }
            />
            {advances.length === 0 ? (
              <EmptyState
                icon={<Wallet size={20} />}
                title={hi ? "अभी कोई अग्रिम दर्ज नहीं है" : "No advance recorded yet"}
              />
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
                {advances.map((a) => {
                  const balance = advanceBalance(a);
                  return (
                    <div key={a.id} className="py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-slate-900 dark:text-white">
                          {getPerson(a).name}
                        </div>
                        <div className="text-xs text-slate-500 tabular-nums">
                          {hi ? "दिया गया" : "Given"} {formatINR(a.amount)} ·{" "}
                          {formatDate(a.given_on, hi ? "hi" : "en")}
                          {num(a.monthly_recovery) > 0
                            ? hi
                              ? ` · हर महीने कटौती ${formatINR(a.monthly_recovery)}`
                              : ` · monthly recovery ${formatINR(a.monthly_recovery)}`
                            : ""}
                          {a.note ? ` · ${a.note}` : ""}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-mono text-sm font-bold tabular-nums">
                          {formatINR(balance)}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {balance > 0
                            ? hi
                              ? "बाकी"
                              : "balance"
                            : hi
                              ? "पूरा कट गया"
                              : "fully recovered"}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
      )}

      <Sheet
        open={!!editTeacher}
        onClose={() => setEditTeacher(null)}
        title={
          editTeacher?.id
            ? hi
              ? "शिक्षक की जानकारी बदलिए"
              : "Edit Faculty"
            : hi
              ? "शिक्षक जोड़िए"
              : "Add Faculty Member"
        }
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditTeacher(null)}>
              {hi ? "रद्द कीजिए" : "Cancel"}
            </Button>
            <Button type="submit" form="teacher-form" disabled={saving}>
              {hi ? "सहेजिए" : "Save"}
            </Button>
          </>
        }
      >
        {editTeacher && (
          <form id="teacher-form" onSubmit={saveTeacher} className="space-y-3.5">
            <PhotoField
              name={editTeacher.name || ""}
              photoUrl={editTeacher.photo_url}
              change={teacherPhoto}
              onChange={setTeacherPhoto}
              hi={hi}
              canEdit={isManager}
            />
            <Field label={hi ? "नाम" : "Name"} required>
              <Input required value={editTeacher.name || ""} onChange={(e) => setEditTeacher({ ...editTeacher, name: e.target.value })} />
            </Field>
            <Field label={hi ? "मोबाइल" : "Mobile"}>
              <Input type="tel" value={editTeacher.mobile || ""} onChange={(e) => setEditTeacher({ ...editTeacher, mobile: e.target.value })} />
            </Field>
            <Field label={hi ? "पंजीकृत लॉगिन ईमेल" : "Registered Login Email"}>
              <Input type="email" value={editTeacher.email || ""} onChange={(e) => setEditTeacher({ ...editTeacher, email: e.target.value })} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label={hi ? "योग्यता (पढ़ाई)" : "Qualification"}>
                <Input value={editTeacher.qualification || ""} onChange={(e) => setEditTeacher({ ...editTeacher, qualification: e.target.value })} placeholder={hi ? "जैसे M.Sc, B.Ed" : "e.g. M.Sc, B.Ed"} />
              </Field>
              <Field label={hi ? "अनुभव" : "Experience"}>
                <Input value={editTeacher.experience || ""} onChange={(e) => setEditTeacher({ ...editTeacher, experience: e.target.value })} placeholder={hi ? "जैसे 5 साल" : "e.g. 5 years"} />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label={hi ? "जन्म तारीख़" : "Date of Birth"}>
                <Input type="date" value={editTeacher.dob || ""} onChange={(e) => setEditTeacher({ ...editTeacher, dob: e.target.value })} />
              </Field>
              <Field label={hi ? "लिंग" : "Gender"}>
                <Select value={editTeacher.gender || ""} onChange={(e) => setEditTeacher({ ...editTeacher, gender: e.target.value })}>
                  <option value="">{hi ? "— चुनिए —" : "— Select —"}</option>
                  <option value="male">{hi ? "पुरुष" : "Male"}</option>
                  <option value="female">{hi ? "महिला" : "Female"}</option>
                  <option value="other">{hi ? "अन्य" : "Other"}</option>
                </Select>
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label={hi ? "जुड़ने की तारीख़" : "Joining Date"}>
                <Input type="date" value={editTeacher.joining_date || ""} onChange={(e) => setEditTeacher({ ...editTeacher, joining_date: e.target.value })} />
              </Field>
              <Field label={hi ? "पूर्णकालिक / अंशकालिक" : "Full Time / Part Time"}>
                <Select value={editTeacher.employment_type || "full_time"} onChange={(e) => setEditTeacher({ ...editTeacher, employment_type: e.target.value })}>
                  <option value="full_time">{hi ? "पूर्णकालिक" : "Full Time"}</option>
                  <option value="part_time">{hi ? "अंशकालिक" : "Part Time"}</option>
                </Select>
              </Field>
            </div>
            <Field label={hi ? "पता" : "Address"}>
              <Input value={editTeacher.address || ""} onChange={(e) => setEditTeacher({ ...editTeacher, address: e.target.value })} />
            </Field>
            <Field label={hi ? "बैच टिक कीजिए" : "Tick Batches"}>
              <div className="space-y-1.5 max-h-44 overflow-y-auto rounded-lg border border-slate-200 dark:border-[#243651] p-2">
                {batches.filter((b) => b.active).length === 0 ? (
                  <p className="text-xs text-slate-500">{hi ? "कोई चालू बैच नहीं है।" : "No active batches."}</p>
                ) : (
                  batches
                    .filter((b) => b.active)
                    .map((b) => (
                      <label key={b.id} className="flex items-center gap-2.5 min-h-[36px] px-2 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={teacherBatchIds.includes(b.id)}
                          onChange={(e) =>
                            setTeacherBatchIds(
                              e.target.checked
                                ? [...teacherBatchIds, b.id]
                                : teacherBatchIds.filter((id) => id !== b.id)
                            )
                          }
                          className="w-4 h-4 shrink-0"
                        />
                        <span className="text-sm">
                          {b.name}
                          {b.timing ? <span className="text-xs text-slate-500"> · {b.timing}</span> : null}
                        </span>
                      </label>
                    ))
                )}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
                {editTeacher.profile_id
                  ? hi
                    ? "लॉगिन जुड़ा है — सहेजने पर टिक किए बैच ही इस शिक्षक को दिखेंगे।"
                    : "Login is linked — on save, only ticked batches will be visible to this teacher."
                  : hi
                    ? "लॉगिन अभी नहीं जुड़ा है — टिक नोट रहेंगे और नियुक्ति पत्र पर आएँगे; लॉगिन जुड़ने पर लागू होंगे।"
                    : "Login is not linked yet — ticks are noted, shown on the joining letter, and apply once the login is linked."}
                {teacherBatchNote ? ` (${teacherBatchNote})` : ""}
              </p>
            </Field>
            {isAdmin && (
              <Field label={hi ? "महीने का वेतन (₹) — सिर्फ़ Admin को दिखेगा" : "Monthly Salary (₹) — Admin only"}>
                <Input type="number" min="0" inputMode="numeric" value={teacherSalary} onChange={(e) => setTeacherSalary(e.target.value)} className="font-mono" />
              </Field>
            )}
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              {hi
                ? "आपका यह जोड़ना ही असली प्रविष्टि है। शिक्षक लॉगिन पर्दे पर इसी ईमेल से अपना पासवर्ड बनाएँगे — तंत्र ईमेल मिलाकर उन्हें इसी अभिलेख से जोड़ देगा।"
                : "Adding here is the real entry. The teacher will create their own password on the login screen with this email — the system matches the email and links them to this record."}
            </p>
          </form>
        )}
      </Sheet>

      <Sheet
        open={!!editStaff}
        onClose={() => setEditStaff(null)}
        title={
          editStaff?.id
            ? hi
              ? "स्टाफ की जानकारी बदलिए"
              : "Edit Staff"
            : hi
              ? "स्टाफ जोड़िए"
              : "Add Non-Teaching Staff"
        }
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditStaff(null)}>
              {hi ? "रद्द कीजिए" : "Cancel"}
            </Button>
            <Button type="submit" form="staff-form" disabled={saving}>
              {hi ? "सहेजिए" : "Save"}
            </Button>
          </>
        }
      >
        {editStaff && (
          <form id="staff-form" onSubmit={saveStaff} className="space-y-3.5">
            <PhotoField
              name={editStaff.name || ""}
              photoUrl={editStaff.photo_url}
              change={staffPhoto}
              onChange={setStaffPhoto}
              hi={hi}
              canEdit={isManager}
            />
            <Field label={hi ? "नाम" : "Name"} required>
              <Input required value={editStaff.name || ""} onChange={(e) => setEditStaff({ ...editStaff, name: e.target.value })} />
            </Field>
            <Field label={hi ? "पद / कार्य" : "Designation / Role"}>
              <Input
                value={editStaff.post || ""}
                onChange={(e) => setEditStaff({ ...editStaff, post: e.target.value })}
                placeholder={hi ? "जैसे चपरासी, सफ़ाई, लिपिक…" : "e.g. Peon, Cleaning, Clerk..."}
                list="staff-post-list"
              />
              <datalist id="staff-post-list">
                <option value={hi ? "चपरासी" : "Peon"} />
                <option value={hi ? "सफ़ाई कर्मचारी" : "Cleaning Staff"} />
                <option value={hi ? "लिपिक" : "Clerk"} />
                <option value={hi ? "लाइब्रेरियन" : "Librarian"} />
                <option value={hi ? "चौकीदार" : "Guard"} />
                <option value={hi ? "चालक" : "Driver"} />
                <option value={hi ? "अन्य" : "Other"} />
              </datalist>
            </Field>
            <Field label={hi ? "मोबाइल" : "Mobile"}>
              <Input type="tel" value={editStaff.mobile || ""} onChange={(e) => setEditStaff({ ...editStaff, mobile: e.target.value })} />
            </Field>
            <Field label={hi ? "लॉगिन ईमेल (वैकल्पिक)" : "Login Email (optional)"}>
              <Input type="email" value={editStaff.email || ""} onChange={(e) => setEditStaff({ ...editStaff, email: e.target.value })} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label={hi ? "योग्यता (पढ़ाई)" : "Qualification"}>
                <Input value={editStaff.qualification || ""} onChange={(e) => setEditStaff({ ...editStaff, qualification: e.target.value })} placeholder={hi ? "जैसे 12th, B.A" : "e.g. 12th, B.A"} />
              </Field>
              <Field label={hi ? "अनुभव" : "Experience"}>
                <Input value={editStaff.experience || ""} onChange={(e) => setEditStaff({ ...editStaff, experience: e.target.value })} placeholder={hi ? "जैसे 3 साल" : "e.g. 3 years"} />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label={hi ? "जन्म तारीख़" : "Date of Birth"}>
                <Input type="date" value={editStaff.dob || ""} onChange={(e) => setEditStaff({ ...editStaff, dob: e.target.value })} />
              </Field>
              <Field label={hi ? "लिंग" : "Gender"}>
                <Select value={editStaff.gender || ""} onChange={(e) => setEditStaff({ ...editStaff, gender: e.target.value })}>
                  <option value="">{hi ? "— चुनिए —" : "— Select —"}</option>
                  <option value="male">{hi ? "पुरुष" : "Male"}</option>
                  <option value="female">{hi ? "महिला" : "Female"}</option>
                  <option value="other">{hi ? "अन्य" : "Other"}</option>
                </Select>
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label={hi ? "जुड़ने की तारीख़" : "Joining Date"}>
                <Input type="date" value={editStaff.joining_date || ""} onChange={(e) => setEditStaff({ ...editStaff, joining_date: e.target.value })} />
              </Field>
              <Field label={hi ? "पूर्णकालिक / अंशकालिक" : "Full Time / Part Time"}>
                <Select value={editStaff.employment_type || "full_time"} onChange={(e) => setEditStaff({ ...editStaff, employment_type: e.target.value })}>
                  <option value="full_time">{hi ? "पूर्णकालिक" : "Full Time"}</option>
                  <option value="part_time">{hi ? "अंशकालिक" : "Part Time"}</option>
                </Select>
              </Field>
            </div>
            <Field label={hi ? "पता" : "Address"}>
              <Input value={editStaff.address || ""} onChange={(e) => setEditStaff({ ...editStaff, address: e.target.value })} />
            </Field>
            {isAdmin && (
              <Field label={hi ? "महीने का वेतन (₹) — सिर्फ़ Admin को दिखेगा" : "Monthly Salary (₹) — Admin only"}>
                <Input type="number" min="0" inputMode="numeric" value={staffSalary} onChange={(e) => setStaffSalary(e.target.value)} className="font-mono" />
              </Field>
            )}
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              {hi
                ? "आपका यह जोड़ना ही असली प्रविष्टि है। स्टाफ लॉगिन पर्दे पर इसी ईमेल से अपना पासवर्ड बनाएँगे — तंत्र ईमेल मिलाकर उन्हें इसी अभिलेख से जोड़ देगा।"
                : "Adding here is the real entry. The staff member will create their own password on the login screen with this email — the system matches the email and links them to this record."}
            </p>
          </form>
        )}
      </Sheet>

      <Sheet
        open={paySheet}
        onClose={() => setPaySheet(false)}
        title={hi ? "वेतन / अग्रिम दर्ज कीजिए" : "Record Salary / Advance"}
        subtitle={
          hi ? "केवल Admin के लिए" : "Admin only"
        }
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setPaySheet(false)}>
              {hi ? "रद्द कीजिए" : "Cancel"}
            </Button>
            <Button type="submit" form="pay-form" disabled={saving}>
              {saving
                ? hi
                  ? "सहेज रहे हैं…"
                  : "Saving…"
                : hi
                  ? "भुगतान सहेजिए"
                  : "Save Payout"}
            </Button>
          </>
        }
      >
        <form id="pay-form" onSubmit={savePayroll} className="space-y-3.5">
          <Field label={hi ? "कर्मचारी (शिक्षण + गैर-शिक्षण)" : "Employee (Teaching + Non-Teaching)"} required>
            <SearchSelect
              value={payPersonId ? `${payKind}:${payPersonId}` : ""}
              onChange={(v) => {
                if (!v) {
                  setPayPersonId("");
                  return;
                }
                const [kind, id] = v.split(":");
                setPayKind(kind as "teacher" | "staff");
                setPayPersonId(id);
              }}
              placeholder={hi ? "कर्मचारी का नाम खोजिए…" : "Search employee name..."}
              options={[
                ...teachers
                  .filter((t) => t.active)
                  .map((t) => ({
                    id: `teacher:${t.id}`,
                    label: t.name,
                    sub: [hi ? "शिक्षक" : "Teacher", t.mobile || ""].filter(Boolean).join(" · "),
                  })),
                ...staff
                  .filter((st) => st.active)
                  .map((st) => ({
                    id: `staff:${st.id}`,
                    label: st.name,
                    sub: [st.post || (hi ? "गैर-शिक्षण स्टाफ" : "Non-Teaching Staff"), st.mobile || ""]
                      .filter(Boolean)
                      .join(" · "),
                  })),
              ]}
            />
          </Field>
          <Field label={hi ? "प्रकार" : "Type"}>
            <Select value={payType} onChange={(e) => setPayType(e.target.value as "salary" | "advance")}>
              <option value="salary">{hi ? "वेतन" : "Salary"}</option>
              <option value="advance">{hi ? "अग्रिम / ऋण" : "Advance / Loan"}</option>
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={hi ? "महीना" : "Month"} required>
              <Input type="month" required value={payMonth} onChange={(e) => setPayMonth(e.target.value)} />
            </Field>
            <Field label={hi ? "भुगतान तारीख़" : "Paid On"} required>
              <Input type="date" required value={payDate} onChange={(e) => setPayDate(e.target.value)} />
            </Field>
          </div>

          {payType === "salary" ? (
            <>
              {payPersonId && (
                <div className="rounded-xl bg-slate-50 dark:bg-[#0D1626] border border-slate-200 dark:border-[#1F2F47] p-3.5 space-y-1.5 text-xs tabular-nums">
                  <div className="flex flex-wrap gap-x-4 gap-y-1">
                    <span>{hi ? "तय वेतन" : "Fixed salary"}: <strong className="font-mono">{formatINR(monthlySalary[`${payKind}:${payPersonId}`] || 0)}</strong></span>
                    <span>{hi ? "इस महीने दिया" : "Paid this month"}: <strong className="font-mono">{formatINR(paidThisMonthFor(payKind, payPersonId, payMonth))}</strong></span>
                    <span>{hi ? "बाकी" : "Remaining"}: <strong className="font-mono">{formatINR(Math.max(0, (monthlySalary[`${payKind}:${payPersonId}`] || 0) - paidThisMonthFor(payKind, payPersonId, payMonth)))}</strong></span>
                  </div>
                  {payAttendance ? (
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-slate-600 dark:text-slate-300">
                      <span>{hi ? "उपस्थिति" : "Attendance"} ({formatMonthLabel(payMonth, hi ? "hi" : "en")}):</span>
                      <span>P {payAttendance.p}</span>
                      <span>A {payAttendance.a}</span>
                      <span>L {payAttendance.l}</span>
                      <span>H {payAttendance.h}</span>
                      {payAttendance.approvedLeaveDays > 0 && (
                        <span>{hi ? `मंज़ूर अवकाश ${payAttendance.approvedLeaveDays} दिन (कटौती नहीं)` : `Approved leave ${payAttendance.approvedLeaveDays} day(s) (no deduction)`}</span>
                      )}
                      <span>
                        {hi ? "अनुपस्थित कटौती सुझाव" : "Suggested absent deduction"}:{" "}
                        <strong className="font-mono">{formatINR(payAttendance.suggestion)}</strong>
                        {hi ? " (नीचे बदला जा सकता है)" : " (editable below)"}
                      </span>
                    </div>
                  ) : (
                    <div className="text-slate-500">{hi ? "उपस्थिति देख रहे हैं…" : "Loading attendance..."}</div>
                  )}
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <Field label={hi ? "मूल वेतन (₹) — बाकी राशि" : "Base Salary (₹) — Remaining"} required>
                  <Input
                    type="number"
                    min="0"
                    required
                    value={baseAmount}
                    onChange={(e) => setBaseAmount(e.target.value)}
                    className="font-mono"
                  />
                </Field>
                <Field label={hi ? "बोनस (₹)" : "Bonus (₹)"}>
                  <Input
                    type="number"
                    min="0"
                    value={bonus}
                    onChange={(e) => setBonus(e.target.value)}
                    className="font-mono"
                  />
                </Field>
              </div>
              <Field
                label={
                  hi
                    ? `भत्ते की मदें${allowanceTotal > 0 ? ` — कुल ${formatINR(allowanceTotal)}` : ""}`
                    : `Allowance Heads${allowanceTotal > 0 ? ` — total ${formatINR(allowanceTotal)}` : ""}`
                }
              >
                {headRowsEditor(
                  allowanceHeads,
                  setAllowanceHeads,
                  [
                    ...headPresets
                      .filter((preset) => preset.type === "allowance")
                      .map((preset) => preset.name),
                    ...ALLOWANCE_PRESETS,
                  ],
                  "allowance-presets",
                  "allowance"
                )}
              </Field>
              <Field
                label={
                  hi
                    ? `कटौती की मदें${deductionHeadsTotal > 0 ? ` — कुल ${formatINR(deductionHeadsTotal)}` : ""}`
                    : `Deduction Heads${deductionHeadsTotal > 0 ? ` — total ${formatINR(deductionHeadsTotal)}` : ""}`
                }
              >
                {headRowsEditor(
                  deductionHeads,
                  setDeductionHeads,
                  [
                    ...headPresets
                      .filter((preset) => preset.type === "deduction")
                      .map((preset) => preset.name),
                    ...DEDUCTION_PRESETS,
                  ],
                  "deduction-presets",
                  "deduction"
                )}
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label={hi ? "अनुपस्थित कटौती (₹)" : "Absent Deduction (₹)"}>
                  <Input
                    type="number"
                    min="0"
                    value={absentDeduction}
                    onChange={(e) => setAbsentDeduction(e.target.value)}
                    className="font-mono"
                  />
                </Field>
                <Field label={hi ? "अन्य कटौती (₹)" : "Other Deduction (₹)"}>
                  <Input
                    type="number"
                    min="0"
                    value={otherDeduction}
                    onChange={(e) => setOtherDeduction(e.target.value)}
                    className="font-mono"
                  />
                </Field>
              </div>
              {payPersonId &&
                (openAdvances.length > 0 ? (
                  <div className="grid grid-cols-2 gap-3">
                    <Field label={hi ? "अग्रिम कटौती — कौन-सा अग्रिम" : "Advance Recovery — Which Advance"}>
                      <Select
                        value={recoveryAdvanceId}
                        onChange={(e) => {
                          setRecoveryAdvanceId(e.target.value);
                          const chosen = openAdvances.find((a) => a.id === e.target.value);
                          if (chosen)
                            setRecoveryAmount(
                              String(
                                Math.min(
                                  num(chosen.monthly_recovery) || advanceBalance(chosen),
                                  advanceBalance(chosen)
                                )
                              )
                            );
                          else setRecoveryAmount("");
                        }}
                      >
                        <option value="">{hi ? "इस महीने कटौती नहीं" : "No recovery this month"}</option>
                        {openAdvances.map((a) => (
                          <option key={a.id} value={a.id}>
                            {formatDate(a.given_on, hi ? "hi" : "en")} ·{" "}
                            {hi ? "बाकी" : "balance"} {formatINR(advanceBalance(a))}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label={hi ? "कटौती राशि (₹)" : "Recovery Amount (₹)"}>
                      <Input
                        type="number"
                        min="0"
                        value={recoveryAmount}
                        disabled={!recoveryAdvanceId}
                        onChange={(e) => setRecoveryAmount(e.target.value)}
                        className="font-mono"
                      />
                    </Field>
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {hi
                      ? "इस कर्मचारी का कोई अग्रिम बाकी नहीं है।"
                      : "This employee has no advance balance."}
                  </p>
                ))}
              <div className="rounded-xl bg-slate-50 dark:bg-[#0D1626] border border-slate-200 dark:border-[#1F2F47] p-3.5 space-y-1 text-sm tabular-nums">
                <div className="flex justify-between">
                  <span className="text-slate-500">{hi ? "कुल देय" : "Gross Pay"}</span>
                  <span className="font-mono">{formatINR(grossPay)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">{hi ? "कुल कटौती" : "Total Deductions"}</span>
                  <span className="font-mono">−{formatINR(totalDeductions)}</span>
                </div>
                <div className="flex justify-between pt-1.5 border-t border-slate-200 dark:border-[#1F2F47] font-bold text-slate-900 dark:text-white">
                  <span>{hi ? "शुद्ध वेतन" : "Net Salary"}</span>
                  <span className="font-mono">{formatINR(netPay)}</span>
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3">
                <Field label={hi ? "अग्रिम राशि (₹)" : "Advance Amount (₹)"} required>
                  <Input
                    type="number"
                    min="0"
                    required
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    className="font-mono"
                  />
                </Field>
                <Field label={hi ? "हर महीने कटौती (₹)" : "Monthly Recovery (₹)"}>
                  <Input
                    type="number"
                    min="0"
                    value={monthlyRecovery}
                    onChange={(e) => setMonthlyRecovery(e.target.value)}
                    className="font-mono"
                  />
                </Field>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                {hi
                  ? "यह अग्रिम खाते में दर्ज होगा। वेतन देते समय कटौती चुनने पर बाकी अपने आप घटेगा।"
                  : "This advance is recorded in the ledger. When you choose recovery while paying salary, the balance reduces automatically."}
              </p>
            </>
          )}

          <div className="grid grid-cols-2 gap-3">
            <Field label={hi ? "भुगतान माध्यम" : "Method"}>
              <Select value={payMethod} onChange={(e) => setPayMethod(e.target.value as typeof payMethod)}>
                <option value="cash">{hi ? "नकद" : "Cash"}</option>
                <option value="upi">UPI</option>
                <option value="bank">{hi ? "बैंक" : "Bank"}</option>
                <option value="other">{hi ? "अन्य" : "Other"}</option>
              </Select>
            </Field>
            <Field label={hi ? "टिप्पणी (वैकल्पिक)" : "Note (optional)"}>
              <Input value={payNote} onChange={(e) => setPayNote(e.target.value)} />
            </Field>
          </div>
        </form>
      </Sheet>

      <Sheet
        open={!!slip}
        onClose={() => setSlip(null)}
        title={
          slip?.type === "advance"
            ? hi
              ? "अग्रिम पर्ची"
              : "Advance Slip"
            : hi
              ? "वेतन पर्ची"
              : "Salary Slip"
        }
        size="sm"
        footer={
          slip ? (
            <div className="grid grid-cols-2 gap-2 [&>*]:w-full [&>*]:justify-center [&>*:last-child:nth-child(odd)]:col-span-2 sm:flex sm:flex-wrap sm:justify-end sm:[&>*]:w-auto sm:[&>*:last-child:nth-child(odd)]:col-span-1">
              <Button size="sm" variant="secondary" onClick={() => sendSlipWhatsApp(slip)}>
                <MessageCircle size={14} /> WhatsApp
              </Button>
              <Button size="sm" variant="secondary" disabled={smsBusy} onClick={() => queueSlipSms(slip)}>
                <MessageSquareText size={14} />{" "}
                {smsBusy ? (hi ? "डाल रहे हैं…" : "Queuing…") : "SMS"}
              </Button>
              <Button size="sm" onClick={() => window.print()}>
                <Printer size={14} /> {hi ? "प्रिंट कीजिए" : "Print"}
              </Button>
            </div>
          ) : undefined
        }
      >
        {slip &&
          (() => {
            const person = getPerson(slip);
            const b = slipBreakdown(slip);
            const balance = balanceAfterSlip(slip);
            const row = (label: string, value: string, strong = false) => (
              <div
                className={`flex justify-between gap-3 ${strong ? "font-bold text-slate-900" : ""}`}
              >
                <span className={strong ? "" : "text-slate-500"}>{label}</span>
                <span className="font-mono tabular-nums text-right">{value}</span>
              </div>
            );
            return (
              <div className="print-card print-area border border-slate-300 rounded-xl p-5 bg-white text-slate-900 space-y-3">
                {/* Letterhead */}
                <div className="flex items-center gap-3 pb-3 border-b-2 border-slate-800">
                  <img src={logoSrc} alt="" className="w-12 h-12 rounded-lg object-cover shrink-0" />
                  <div className="min-w-0">
                    <div className="font-display font-bold text-navy-900 leading-tight">
                      {hi ? ACADEMY_INFO.nameHi : ACADEMY_INFO.nameEn}
                    </div>
                    <div className="text-[11px] text-slate-600 leading-snug">
                      {hi ? ACADEMY_INFO.addressHi : ACADEMY_INFO.addressEn}
                    </div>
                    <div className="text-[11px] text-slate-600 tabular-nums">
                      {hi ? "मोबाइल" : "Mobile"}: {ACADEMY_INFO.phone} · {ACADEMY_INFO.website}
                    </div>
                  </div>
                </div>
                <div className="text-center text-sm font-bold tracking-wide">
                  {slip.type === "advance"
                    ? hi
                      ? "अग्रिम पर्ची"
                      : "ADVANCE SLIP"
                    : hi
                      ? "वेतन पर्ची"
                      : "SALARY SLIP"}
                </div>
                <div className="space-y-1.5 text-xs tabular-nums">
                  {row(hi ? "रसीद संख्या" : "Receipt No.", slip.receipt_no || "—")}
                  {row(
                    hi ? "कर्मचारी" : "Employee",
                    person.detail ? `${person.name} (${person.detail})` : person.name
                  )}
                  {row(
                    hi ? "महीना" : "Month",
                    formatMonthLabel(slip.month, hi ? "hi" : "en")
                  )}
                  {row(
                    hi ? "भुगतान तारीख़" : "Paid On",
                    `${formatDate(slip.paid_on, hi ? "hi" : "en")} · ${methodLabel(slip.method)}`
                  )}
                </div>
                {slip.type !== "advance" && b.gross !== null && (
                  <div className="space-y-1.5 text-xs tabular-nums pt-2 border-t border-slate-200">
                    {row(hi ? "मूल वेतन" : "Base Salary", formatINR(slip.base_amount))}
                    {b.allowances.map((h) => (
                      <React.Fragment key={`a-${h.head}`}>
                        {row(h.head, `+${formatINR(h.amount)}`)}
                      </React.Fragment>
                    ))}
                    {b.pureBonus > 0 &&
                      row(hi ? "बोनस" : "Bonus", `+${formatINR(b.pureBonus)}`)}
                    {row(hi ? "कुल देय" : "Gross Pay", formatINR(b.gross), true)}
                    {b.deductions.map((h) => (
                      <React.Fragment key={`d-${h.head}`}>
                        {row(h.head, `−${formatINR(h.amount)}`)}
                      </React.Fragment>
                    ))}
                    {b.pureDeduction > 0 &&
                      row(
                        hi ? "अन्य कटौती" : "Other Deduction",
                        `−${formatINR(b.pureDeduction)}`
                      )}
                    {num(slip.absent_deduction) > 0 &&
                      row(
                        hi ? "अनुपस्थित कटौती" : "Absent Deduction",
                        `−${formatINR(slip.absent_deduction)}`
                      )}
                    {num(slip.advance_recovery) > 0 &&
                      row(
                        hi ? "अग्रिम कटौती" : "Advance Recovery",
                        `−${formatINR(slip.advance_recovery)}`
                      )}
                    {b.totalDed > 0 &&
                      row(
                        hi ? "कुल कटौती" : "Total Deductions",
                        `−${formatINR(b.totalDed)}`,
                        true
                      )}
                  </div>
                )}
                <div className="space-y-1.5 text-xs tabular-nums pt-2 border-t border-slate-200">
                  <div className="flex justify-between text-sm font-bold text-navy-900">
                    <span>
                      {slip.type === "advance"
                        ? hi
                          ? "दिया गया अग्रिम"
                          : "Advance Given"
                        : hi
                          ? "शुद्ध वेतन"
                          : "Net Salary"}
                    </span>
                    <span className="font-mono">{formatINR(slip.amount)}</span>
                  </div>
                  {balance !== null &&
                    row(hi ? "अग्रिम बाकी" : "Advance Balance", formatINR(balance))}
                  {slip.note && row(hi ? "टिप्पणी" : "Note", slip.note)}
                </div>
                <div className="pt-2.5 border-t border-slate-200 text-[11px] text-slate-600 whitespace-pre-line">
                  {renderTemplate(
                    settings,
                    hi ? "salary_slip_footer_hi" : "salary_slip_footer_en",
                    {
                      name: person.name,
                      amount: formatINR(slip.amount),
                      month: formatMonthLabel(slip.month, hi ? "hi" : "en"),
                      receipt_no: slip.receipt_no || "",
                      date: formatDate(slip.paid_on, hi ? "hi" : "en"),
                    }
                  )}
                </div>
                <div className="flex justify-between items-end pt-6 text-[11px] text-slate-600">
                  <span>
                    {hi ? "कर्मचारी हस्ताक्षर" : "Employee Signature"}
                  </span>
                  <span className="text-right">
                    {hi ? ACADEMY_INFO.nameHi : ACADEMY_INFO.nameEn}
                    <br />
                    {hi ? "प्रबंधक हस्ताक्षर" : "Manager Signature"}
                  </span>
                </div>
              </div>
            );
          })()}
      </Sheet>

      <Sheet
        open={!!profilePerson}
        onClose={() => setProfilePerson(null)}
        title={profilePerson?.person.name || ""}
        subtitle={
          profilePerson
            ? profilePerson.kind === "teacher"
              ? hi
                ? "शिक्षक विवरण"
                : "Teacher Profile"
              : (profilePerson.person as StaffMember).post || (hi ? "स्टाफ विवरण" : "Staff Profile")
            : undefined
        }
        size="md"
        footer={
          profilePerson ? (
            <div className="grid grid-cols-2 gap-2 [&>*]:w-full [&>*]:justify-center [&>*:last-child:nth-child(odd)]:col-span-2 sm:flex sm:flex-wrap sm:justify-end sm:[&>*]:w-auto sm:[&>*:last-child:nth-child(odd)]:col-span-1">
              {profilePerson.person.mobile && (
                <>
                  <a
                    href={`tel:${profilePerson.person.mobile}`}
                    className="min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1.5"
                  >
                    <Phone size={14} /> {hi ? "कॉल कीजिए" : "Call"}
                  </a>
                  <a
                    href={whatsappUrl(profilePerson.person.mobile, hi ? `नमस्ते ${profilePerson.person.name} जी,` : `Hello ${profilePerson.person.name},`)}
                    target="_blank"
                    rel="noreferrer"
                    className="min-h-[40px] px-3 rounded-lg bg-emerald-700 text-white text-xs font-medium inline-flex items-center gap-1.5"
                  >
                    <MessageCircle size={14} /> WhatsApp
                  </a>
                </>
              )}
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  if (profilePerson.kind === "teacher")
                    setEditTeacher(profilePerson.person as Teacher);
                  else setEditStaff(profilePerson.person as StaffMember);
                  setProfilePerson(null);
                }}
              >
                {hi ? "बदलिए" : "Edit"}
              </Button>
            </div>
          ) : undefined
        }
      >
        {profilePerson &&
          (() => {
            const person = profilePerson.person;
            const kind = profilePerson.kind;
            const personBatches = batchNamesOf(person.profile_id);
            const rows: Array<[string, string]> = (
              [
                [hi ? "पद" : "Post", kind === "teacher" ? (hi ? "शिक्षक" : "Teacher") : (person as StaffMember).post || ""],
                [hi ? "मोबाइल" : "Mobile", person.mobile || ""],
                [hi ? "ईमेल" : "Email", person.email || ""],
                [hi ? "योग्यता" : "Qualification", person.qualification || ""],
                [hi ? "अनुभव" : "Experience", person.experience || ""],
                [hi ? "जन्म तारीख़" : "Date of Birth", person.dob ? formatDate(person.dob, hi ? "hi" : "en") : ""],
                [
                  hi ? "लिंग" : "Gender",
                  person.gender === "male"
                    ? hi ? "पुरुष" : "Male"
                    : person.gender === "female"
                      ? hi ? "महिला" : "Female"
                      : person.gender || "",
                ],
                [hi ? "पता" : "Address", person.address || ""],
                [hi ? "जुड़ने की तारीख़" : "Joining Date", person.joining_date ? formatDate(person.joining_date, hi ? "hi" : "en") : ""],
                [
                  hi ? "प्रकार" : "Type",
                  person.employment_type === "part_time"
                    ? hi ? "अंशकालिक" : "Part Time"
                    : hi ? "पूर्णकालिक" : "Full Time",
                ],
                [hi ? "स्थिति" : "Status", person.active ? (hi ? "चालू" : "Active") : hi ? "निष्क्रिय" : "Inactive"],
                [
                  hi ? "लॉगिन" : "Login",
                  person.profile_id
                    ? hi ? "जुड़ा हुआ" : "Linked"
                    : hi ? "अभी नहीं जुड़ा" : "Not linked yet",
                ],
              ] as Array<[string, string]>
            ).filter(([, v]) => !!v);
            const priv = profilePrivate || {};
            const privText = (key: string) =>
              typeof priv[key] === "string" ? (priv[key] as string) : "";
            return (
              <div className="space-y-4">
                {person.photo_url && (
                  <img
                    src={person.photo_url}
                    alt={person.name}
                    referrerPolicy="no-referrer"
                    className="w-20 h-20 rounded-2xl object-cover"
                  />
                )}
                <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
                  {rows.map(([label, value]) => (
                    <div key={label} className="py-2 flex justify-between gap-4 text-sm">
                      <span className="text-slate-500 shrink-0">{label}</span>
                      <span className="font-medium text-right break-words">{value}</span>
                    </div>
                  ))}
                </div>
                <div>
                  <div className="text-xs font-medium text-slate-500 mb-1.5">
                    {hi ? "बैच" : "Batches"}
                  </div>
                  {personBatches.length > 0 ? (
                    <div className="flex flex-nowrap overflow-x-auto no-scrollbar sm:flex-wrap gap-1.5 [&>button]:shrink-0">
                      {personBatches.map((name) => (
                        <span key={name} className="px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800 text-xs font-medium">
                          {name}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500">
                      {person.profile_id
                        ? hi
                          ? "कोई बैच टिक नहीं है।"
                          : "No batches ticked."
                        : hi
                          ? "लॉगिन जुड़ने पर बैच दिखेंगे।"
                          : "Batches will show once the login is linked."}
                    </p>
                  )}
                </div>
                <div className="rounded-xl bg-slate-50 dark:bg-[#0D1626] border border-slate-200 dark:border-[#1F2F47] p-3.5 text-xs tabular-nums">
                  <span className="font-medium">
                    {hi ? "इस महीने की उपस्थिति" : "Attendance this month"} ({formatMonthLabel(monthISO(0), hi ? "hi" : "en")}):
                  </span>{" "}
                  {profileAttendance ? (
                    <span>
                      P {profileAttendance.p} · A {profileAttendance.a} · L {profileAttendance.l} · H {profileAttendance.h}
                    </span>
                  ) : (
                    <span className="text-slate-500">{hi ? "देख रहे हैं…" : "Loading..."}</span>
                  )}
                </div>
                {isAdmin && (
                  <div className="rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50/60 dark:bg-amber-950/20 p-3.5 space-y-1.5 text-sm tabular-nums">
                    <div className="text-xs font-medium text-slate-500">
                      {hi ? "केवल Admin के लिए" : "Admin only"}
                    </div>
                    <div className="flex justify-between gap-4">
                      <span className="text-slate-500">{hi ? "तय मासिक वेतन" : "Fixed Monthly Salary"}</span>
                      <span className="font-mono font-semibold">
                        {formatINR(monthlySalary[`${kind}:${person.id}`] || num(priv.monthly_salary as number))}
                      </span>
                    </div>
                    {privText("upi_id") && (
                      <div className="flex justify-between gap-4">
                        <span className="text-slate-500">UPI</span>
                        <span className="font-medium break-all text-right">{privText("upi_id")}</span>
                      </div>
                    )}
                    {(privText("bank_name") || privText("bank_account")) && (
                      <div className="flex justify-between gap-4">
                        <span className="text-slate-500">{hi ? "बैंक" : "Bank"}</span>
                        <span className="font-medium text-right">
                          {[privText("bank_name"), privText("bank_account"), privText("bank_ifsc")]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </div>
                    )}
                    {(privText("emergency_name") || privText("emergency_mobile")) && (
                      <div className="flex justify-between gap-4">
                        <span className="text-slate-500">{hi ? "आपातकालीन संपर्क" : "Emergency Contact"}</span>
                        <span className="font-medium text-right">
                          {[privText("emergency_name"), privText("emergency_mobile")]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })()}
      </Sheet>

      <JoiningLetterSheet
        person={joiningPerson}
        salary={
          joiningPerson
            ? joiningPerson.salaryOverride ?? monthlySalary[joiningPerson.salaryKey]
            : undefined
        }
        onClose={() => setJoiningPerson(null)}
      />
      {joiningPerson && (
        <div className="fixed bottom-20 sm:bottom-24 left-1/2 -translate-x-1/2 z-[60] no-print">
          <Button size="sm" disabled={joiningSmsBusy} onClick={queueJoiningSms}>
            <Send size={14} />{" "}
            {joiningSmsBusy
              ? hi
                ? "डाल रहे हैं…"
                : "Queuing..."
              : hi
                ? "नियुक्ति SMS भेजिए"
                : "Send Joining SMS"}
          </Button>
        </div>
      )}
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
