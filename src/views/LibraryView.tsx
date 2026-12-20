import React, { useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";
import {
  Plus,
  BookOpen,
  Users,
  Settings2,
  CheckCircle2,
  RotateCcw,
  Send,
  Edit3,
  Power,
  Trash2,
  QrCode,
  Printer,
  MessageCircle,
  ClipboardCheck,
  AlertCircle,
  Copy,
  FileText,
  ExternalLink,
} from "lucide-react";
import { sb } from "../lib/supabase";
import { useAppData } from "../lib/appContext";
import { useI18n } from "../lib/i18n";
import { logActivity } from "../lib/activity";
import {
  NameConfirmSheet,
  type NameConfirmRequest,
} from "../components/NameConfirm";
import {
  ACADEMY_INFO,
  compressImage,
  computeSmsStats,
  formatDate,
  formatINR,
  formatMonthLabel,
  makeReceiptNo,
  monthISO,
  todayISO,
  whatsappUrl,
} from "../lib/utils";
import type { Book, BookIssue, LibraryMember, LibraryPayment, LibrarySettings } from "../lib/types";
import {
  renderSmsTemplate,
  renderTemplate,
  smsAmount,
  smsDate,
  smsFirstName,
  smsMobile,
  smsMonth,
} from "../lib/templates";
import { queueTemplateSms } from "../lib/smsBridge";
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

// Library SMS Settings ke Templates hisse se badalte hain;
// ek SMS 70 akshar me rahe, link kabhi kata nahi jata.
const smsMobileOf = smsMobile;

// Migration (fine/documents/student link) na chala ho to bhi purana
// kaam na ruke: column missing par bina us column ke dobara koshish.
const isMissingColumn = (err: { message?: string } | null | undefined, cols: string[]) =>
  !!err?.message && cols.some((c) => err.message!.includes(c));

type MemberDoc = {
  id: string;
  doc_type: string;
  title?: string | null;
  storage_path: string;
  file_size: number;
  created_at: string;
};

export const LibraryView: React.FC<{ initialSub?: string }> = ({ initialSub }) => {
  const { students, profile, settings: appSettings, logoSrc, isAdmin, isManager, hasRight } =
    useAppData();
  const canManage = isManager || hasRight("library_manage");
  const { lang } = useI18n();
  const hi = lang === "hi";
  const { toast } = useToast();

  const [tab, setTab] = useState(
    initialSub === "issues"
      ? "books"
      : initialSub === "defaulters"
        ? "defaulters"
        : initialSub === "fines"
          ? "fines"
          : initialSub === "history" || initialSub === "payments"
            ? "history"
            : "seats"
  );
  const [month, setMonth] = useState(monthISO(0));
  const [settings, setSettings] = useState<LibrarySettings | null>(null);
  const [members, setMembers] = useState<LibraryMember[]>([]);
  const [payments, setPayments] = useState<LibraryPayment[]>([]);
  const [books, setBooks] = useState<Book[]>([]);
  const [issues, setIssues] = useState<BookIssue[]>([]);
  const [loading, setLoading] = useState(true);

  const [editMember, setEditMember] = useState<Partial<LibraryMember> | null>(null);
  const [payMember, setPayMember] = useState<LibraryMember | null>(null);
  const [payAmount, setPayAmount] = useState("500");
  const [payMethod, setPayMethod] = useState<"cash" | "upi" | "bank" | "other">("cash");
  const [receipt, setReceipt] = useState<LibraryPayment | null>(null);
  const [editBook, setEditBook] = useState<Partial<Book> | null>(null);
  const [issueSheet, setIssueSheet] = useState(false);
  const [issueBookId, setIssueBookId] = useState("");
  const [issueMemberId, setIssueMemberId] = useState("");
  const [issueDue, setIssueDue] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 14);
    return d.toLocaleDateString("en-CA");
  });
  const [saving, setSaving] = useState(false);
  const [sendingLinkId, setSendingLinkId] = useState<string | null>(null);
  const [remindingId, setRemindingId] = useState<string | null>(null);
  const [nameConfirm, setNameConfirm] = useState<NameConfirmRequest | null>(null);
  const [nameConfirmBusy, setNameConfirmBusy] = useState(false);

  // Vilamb shulk (fine) — wapsi par ya baki suchi se
  const [fineTarget, setFineTarget] = useState<{
    issue: BookIssue;
    computed: number;
    returning: boolean;
  } | null>(null);
  const [fineAmt, setFineAmt] = useState("0");
  const [fineMethod, setFineMethod] = useState<"cash" | "upi" | "bank" | "other">("cash");

  // Sadasya portal link + QR
  const [portalLink, setPortalLink] = useState<{
    member: LibraryMember;
    linkId?: string | null;
    url: string;
    shortUrl: string;
    qr: string;
    smsMessage: string;
  } | null>(null);

  // Sadasya dastavej (academy_documents + documents bucket)
  const [docMember, setDocMember] = useState<LibraryMember | null>(null);
  const [memberDocs, setMemberDocs] = useState<MemberDoc[]>([]);
  const [docError, setDocError] = useState<string | null>(null);
  const [docType, setDocType] = useState<"aadhaar" | "photo" | "certificate" | "marksheet" | "other">("aadhaar");
  const [docTitle, setDocTitle] = useState("");
  const [docUploading, setDocUploading] = useState(false);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [sRes, mRes, pRes, bRes, iRes] = await Promise.all([
        sb.from("library_settings").select("*").eq("id", 1).maybeSingle(),
        sb.from("library_members").select("*").is("deleted_at", null).order("seat_no", { ascending: true }),
        sb.from("library_payments").select("*").is("deleted_at", null).order("created_at", { ascending: false }).limit(1000),
        sb.from("books").select("*").is("deleted_at", null).order("title"),
        sb.from("book_issues").select("*").is("deleted_at", null).order("issue_date", { ascending: false }),
      ]);
      const loadErr = sRes.error || mRes.error || pRes.error || bRes.error || iRes.error;
      if (loadErr) {
        toast(
          hi
            ? `लाइब्रेरी जानकारी लोड नहीं हो सकी: ${loadErr.message}`
            : `Could not load library data: ${loadErr.message}`,
          { tone: "error" }
        );
      }
      setSettings(
        (sRes.data as LibrarySettings) || {
          id: 1,
          total_seats: 30,
          fee_amount: 500,
          timing: "6 AM - 1 AM",
          fine_per_day: 5,
          fine_grace_days: 0,
        }
      );
      setMembers((mRes.data as LibraryMember[]) || []);
      setPayments((pRes.data as LibraryPayment[]) || []);
      setBooks((bRes.data as Book[]) || []);
      setIssues((iRes.data as BookIssue[]) || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const activeMembers = useMemo(() => members.filter((m) => m.active), [members]);
  const seatMap = useMemo(() => {
    const map = new Map<number, LibraryMember>();
    activeMembers.forEach((m) => {
      if (m.seat_no) map.set(m.seat_no, m);
    });
    return map;
  }, [activeMembers]);

  const totalSeats = Number(settings?.total_seats || 30);
  const openIssues = useMemo(() => issues.filter((i) => i.status === "issued"), [issues]);
  const today = todayISO();

  // Vilamb shulk: due date ke baad ke din, chhoot ke din ghata kar.
  const calcFine = (dueDate: string, refDate = today): number => {
    const rate = Number(settings?.fine_per_day ?? 5);
    const grace = Number(settings?.fine_grace_days ?? 0);
    if (rate <= 0) return 0;
    const due = new Date(`${dueDate}T00:00:00`).getTime();
    const ref = new Date(`${refDate}T00:00:00`).getTime();
    const lateDays = Math.floor((ref - due) / 86_400_000) - grace;
    return lateDays > 0 ? lateDays * rate : 0;
  };

  const defaulters = useMemo(() => {
    const paidMap = new Map<string, number>();
    payments
      .filter((p) => (p.kind || "fees") === "fees" && (p.month || "").slice(0, 7) === month)
      .forEach((p) => {
        paidMap.set(p.member_id, (paidMap.get(p.member_id) || 0) + Number(p.amount || 0));
      });
    return activeMembers
      .map((m) => {
        const expected = Number(m.fee_amount ?? settings?.fee_amount ?? 500);
        const paid = paidMap.get(m.id) || 0;
        const due = Math.max(0, expected - paid);
        return { member: m, expected, paid, due };
      })
      .filter((r) => r.due > 0)
      .sort((a, b) => b.due - a.due);
  }, [activeMembers, payments, month, settings?.fee_amount]);

  const fineLedger = useMemo(
    () =>
      issues.filter((i) => {
        const pendingOverdue = i.status === "issued" && calcFine(i.due_date) > 0;
        const hasRecordedFine = Number(i.fine_amount || 0) > 0;
        return pendingOverdue || hasRecordedFine;
      }),
    // calcFine settings/today par nirbhar hai
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [issues, settings?.fine_per_day, settings?.fine_grace_days, today]
  );

  // Fees jama sheet kholna: bakaya suchi se aaye to wahi mahina rahe,
  // baaki jagah se chalu mahina.
  const openPay = (m: LibraryMember, amount?: number, forMonth?: string) => {
    setMonth(forMonth || monthISO(0));
    setPayMember(m);
    setPayAmount(String(amount ?? m.fee_amount ?? settings?.fee_amount ?? 500));
  };

  const saveMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editMember?.name?.trim() || !canManage) return;
    const seatNo = editMember.seat_no ? Number(editMember.seat_no) : null;
    if (seatNo !== null && (seatNo < 1 || seatNo > totalSeats)) {
      toast(
        hi
          ? `सीट नंबर 1 से ${totalSeats} के बीच रखिए।`
          : `Seat number must be between 1 and ${totalSeats}.`,
        { tone: "error" }
      );
      return;
    }
    if (
      seatNo !== null &&
      (editMember.active ?? true) &&
      activeMembers.some((m) => m.seat_no === seatNo && m.id !== editMember.id)
    ) {
      toast(
        hi
          ? `सीट ${seatNo} पहले से भरी है। कृपया दूसरी सीट चुनिए।`
          : `Seat ${seatNo} is already taken. Please choose another seat.`,
        { tone: "error" }
      );
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: editMember.name.trim(),
        mobile: editMember.mobile?.trim() || null,
        student_id: editMember.student_id || null,
        seat_no: editMember.seat_no ? Number(editMember.seat_no) : null,
        fee_amount:
          editMember.fee_amount === null || editMember.fee_amount === undefined
            ? Number(settings?.fee_amount || 500)
            : Number(editMember.fee_amount),
        start_date: editMember.start_date || todayISO(),
        active: editMember.active ?? true,
      };
      const runSave = async (body: Record<string, unknown>) => {
        if (editMember.id) {
          const { error } = await sb
            .from("library_members")
            .update(body)
            .eq("id", editMember.id);
          return { data: null as LibraryMember | null, error };
        }
        const { data, error } = await sb
          .from("library_members")
          .insert(body)
          .select()
          .single();
        return { data: (data as LibraryMember) || null, error };
      };
      let { data: savedMember, error } = await runSave(payload);
      if (error && isMissingColumn(error, ["student_id"])) {
        const { student_id: _drop, ...rest } = payload;
        ({ data: savedMember, error } = await runSave(rest));
        if (!error)
          toast(
            hi
              ? "सदस्य सहेजा गया, पर विद्यार्थी से जोड़ने की व्यवस्था अभी चालू नहीं है।"
              : "Member saved, but linking to a student is not enabled yet.",
            { tone: "error" }
          );
      }
      if (error) throw error;
      // Naye sadasya ko pravesh SMS (badlav par nahi).
      if (!editMember.id && savedMember) {
        await queueTemplateSms(appSettings, "library_admission_sms", {
          kind: "library_admission",
          mobile: payload.mobile,
          libraryMemberId: savedMember.id,
          studentId: payload.student_id,
          month: todayISO().slice(0, 7),
          dedupeKey: `library-admission:${savedMember.id}`,
          createdBy: profile?.id || null,
          values: {
            name: smsFirstName(payload.name),
            naam: payload.name,
            fee: smsAmount(payload.fee_amount),
            amount: smsAmount(payload.fee_amount),
            seat: payload.seat_no || "",
            date: smsDate(payload.start_date),
          },
        });
      }
      await logActivity({
        actor: profile,
        action: editMember.id ? "update" : "create",
        tableName: "library_members",
        recordId: editMember.id || null,
        description: `${editMember.id ? "Updated" : "Added"} library member: ${payload.name}`,
        beforeData: editMember.id
          ? (() => {
              const before = members.find((x) => x.id === editMember.id);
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
      toast(hi ? "सदस्य की जानकारी सहेज दी गई है।" : "Member saved", { tone: "success" });
      setEditMember(null);
      await loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : hi ? "सदस्य सहेजा नहीं जा सका।" : "Failed to save member", { tone: "error" });
    } finally {
      setSaving(false);
    }
  };

  // Inactive/Delete naam likhkar; Active aasan (purana niyam)
  const memberAction = (m: LibraryMember, kind: "inactive" | "delete") => {
    setNameConfirm({
      name: m.name,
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
            ? "सदस्य निष्क्रिय हो जाएँगे और सीट खाली मानी जाएगी। पहले पूरा नाम लिखिए।"
            : "The member will become inactive and the seat will be free. Type the full name first."
          : hi
            ? "सदस्य कचरे में जाएँगे। बाद में सेटिंग्स के इतिहास से वापस लाए जा सकते हैं। पहले पूरा नाम लिखिए।"
            : "The member will move to trash. They can be restored later from Settings history. Type the full name first.",
      onConfirm: async () => {
        setNameConfirmBusy(true);
        try {
          const patch =
            kind === "inactive"
              ? { active: false }
              : { deleted_at: new Date().toISOString() };
          const { error } = await sb
            .from("library_members")
            .update(patch)
            .eq("id", m.id);
          if (error) throw error;
          await logActivity({
            actor: profile,
            action: kind === "inactive" ? "update" : "delete",
            tableName: "library_members",
            recordId: m.id,
            description: `${kind === "inactive" ? "Made inactive" : "Deleted"} library member: ${m.name}`,
            beforeData:
              kind === "inactive" ? { active: true } : { deleted_at: null },
          });
          setNameConfirm(null);
          await loadAll();
          toast(
            kind === "inactive"
              ? hi
                ? `${m.name} निष्क्रिय हो गए हैं।`
                : `${m.name} is now inactive.`
              : hi
                ? `${m.name} कचरे में चले गए हैं।`
                : `${m.name} moved to trash.`,
            { tone: "success" }
          );
        } catch (err) {
          toast(err instanceof Error ? err.message : hi ? "काम नहीं हो सका।" : "Failed", { tone: "error" });
        } finally {
          setNameConfirmBusy(false);
        }
      },
    });
  };

  const reactivateMember = async (m: LibraryMember) => {
    const { error } = await sb
      .from("library_members")
      .update({ active: true })
      .eq("id", m.id);
    if (error) return toast(error.message, { tone: "error" });
    await logActivity({
      actor: profile,
      action: "update",
      tableName: "library_members",
      recordId: m.id,
      description: `Reactivated library member: ${m.name}`,
      beforeData: { active: false },
    });
    await loadAll();
    toast(hi ? `${m.name} फिर सक्रिय हो गए हैं।` : `${m.name} is active again.`, {
      tone: "success",
    });
  };

  const collectLibFee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payMember || !canManage) return;
    if (!(Number(payAmount) > 0)) {
      toast(hi ? "कृपया सही रकम भरिए।" : "Please enter a valid amount.", {
        tone: "error",
      });
      return;
    }
    if (!/^\d{4}-\d{2}$/.test(month)) {
      toast(hi ? "कृपया महीना चुनिए।" : "Please choose a month.", { tone: "error" });
      return;
    }
    const alreadyThisMonth = payments.some(
      (pay) =>
        pay.member_id === payMember.id &&
        (pay.month || "").slice(0, 7) === month &&
        (pay.kind || "fees") === "fees"
    );
    if (
      alreadyThisMonth &&
      !window.confirm(
        hi
          ? `${formatMonthLabel(month, "hi")} की फीस पहले से दर्ज है। फिर भी जमा कीजिए?`
          : `The fee for ${formatMonthLabel(month)} is already recorded. Collect again?`
      )
    )
      return;
    setSaving(true);
    try {
      const feeBody = {
        member_id: payMember.id,
        month,
        amount: Number(payAmount || 0),
        paid_on: todayISO(),
        method: payMethod,
        kind: "fees",
        receipt_no: makeReceiptNo("LIB"),
        collected_by: profile?.id || null,
      };
      let { data, error } = await sb.from("library_payments").insert(feeBody).select().single();
      if (error && isMissingColumn(error, ["kind"])) {
        const { kind: _drop, ...rest } = feeBody;
        ({ data, error } = await sb.from("library_payments").insert(rest).select().single());
      }
      if (error) throw error;
      // Fees jama ka SMS (poora / aanshik); kataar me na jaye to
      // bhi jama nahi rukega.
      {
        const paidBefore = payments
          .filter(
            (pay) =>
              pay.member_id === payMember.id &&
              (pay.month || "").slice(0, 7) === month &&
              (pay.kind || "fees") === "fees"
          )
          .reduce((a, pay) => a + Number(pay.amount || 0), 0);
        const expected = Number(
          payMember.fee_amount ?? settings?.fee_amount ?? 500
        );
        const balance = Math.max(
          0,
          expected - paidBefore - Number(payAmount || 0)
        );
        const receiptNo =
          (data as LibraryPayment)?.receipt_no || feeBody.receipt_no;
        await queueTemplateSms(
          appSettings,
          balance > 0 ? "library_partial_sms" : "library_paid_sms",
          {
            kind: balance > 0 ? "library_partial" : "library_paid",
            mobile: payMember.mobile,
            libraryMemberId: payMember.id,
            studentId: payMember.student_id || null,
            month,
            dedupeKey: `library-fees:${receiptNo}`,
            createdBy: profile?.id || null,
            values: {
              name: smsFirstName(payMember.name),
              naam: payMember.name,
              amount: smsAmount(Number(payAmount || 0)),
              balance: smsAmount(balance),
              month: smsMonth(month),
              receipt_no: receiptNo,
              seat: payMember.seat_no || "",
              date: smsDate(todayISO()),
            },
          }
        );
      }
      await logActivity({
        actor: profile,
        action: "create",
        tableName: "library_payments",
        recordId: (data as LibraryPayment)?.id || null,
        description: `Collected library fee ${formatINR(Number(payAmount || 0))} from ${payMember.name} for ${month}`,
      });
      toast(hi ? "लाइब्रेरी फीस जमा हो गई है।" : "Library fee collected", { tone: "success" });
      setPayMember(null);
      if (data) setReceipt(data as LibraryPayment);
      await loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : hi ? "फीस जमा नहीं हो सकी।" : "Failed to collect fee", { tone: "error" });
    } finally {
      setSaving(false);
    }
  };

  // Link SMS Settings ke template se; bakaya {due} me milta hai.
  const librarySmsFor = (m: LibraryMember, url: string) => {
    const paid = payments
      .filter(
        (pay) =>
          pay.member_id === m.id &&
          (pay.month || "").slice(0, 7) === monthISO(0) &&
          (pay.kind || "fees") === "fees"
      )
      .reduce((a, pay) => a + Number(pay.amount || 0), 0);
    const baki = Math.max(Number(m.fee_amount ?? settings?.fee_amount ?? 500) - paid, 0);
    return renderSmsTemplate(appSettings, "library_link_sms", {
      name: smsFirstName(m.name),
      naam: m.name,
      due: smsAmount(baki),
      amount: smsAmount(baki),
      month: smsMonth(monthISO(0)),
      seat: m.seat_no || "",
      link: url,
    });
  };

  // Sadasya ko haath se uska link bhejna (suchi ke button se).
  // create_parent_link RPC se token banta hai; link khulne par
  // parent_view se library dashboard dikhta hai. SMS sms_queue me
  // kind "library_link" se jata hai, dedupe ek din me ek baar.
  const sendLibraryLink = async (m: LibraryMember) => {
    if (sendingLinkId) return;
    const mobile = smsMobileOf(m.mobile);
    if (!mobile) {
      toast(
        hi
          ? `${m.name} का मोबाइल नंबर नहीं है — पहले नंबर डालिए।`
          : `${m.name} has no mobile number — add the number first.`,
        { tone: "error" }
      );
      return;
    }
    const dedupeKey = `library-link:${m.id}:${todayISO()}`;
    setSendingLinkId(m.id);
    try {
      // Aaj pehle se gaya ho to naya link na bane (dedupe: ek din ek baar)
      const { data: existing } = await sb
        .from("sms_queue")
        .select("id")
        .eq("dedupe_key", dedupeKey)
        .maybeSingle();
      if (existing) {
        toast(hi ? "आज लिंक पहले से भेजा गया है।" : "Link already sent today.");
        return;
      }
      const days = Math.max(1, Number(appSettings.parent_link_days || 180));
      const { data: link, error: linkErr } = await sb.rpc("create_parent_link", {
        p_student: null,
        p_member: m.id,
        p_family: null,
        p_days: days,
        p_label: "library_link",
      });
      if (linkErr || !link?.token) throw linkErr || new Error(hi ? "लिंक नहीं बना" : "The link could not be made");
      const url = `${window.location.host}/?${link.token}`;
      const message = librarySmsFor(m, url);
      const { error } = await sb.from("sms_queue").insert({
        kind: "library_link",
        library_member_id: m.id,
        parent_link_id: link.id || null,
        mobile,
        message,
        month: monthISO(0),
        dedupe_key: dedupeKey,
        status: "pending",
        created_by: profile?.id || null,
      });
      if (error) {
        if (error.code === "23505") {
          toast(hi ? "आज लिंक पहले से भेजा गया है।" : "Link already sent today.");
          return;
        }
        throw error;
      }
      toast(
        hi
          ? "लिंक का संदेश बन गया है — ऐप से जाएगा या संदेश सूची से भेजिए।"
          : "Link message queued — it will go from the app or the SMS list",
        { tone: "success" }
      );
    } catch (err) {
      toast(
        (hi ? "लिंक नहीं गया: " : "Link not sent: ") +
          (err instanceof Error ? err.message : String(err)),
        { tone: "error" }
      );
    } finally {
      setSendingLinkId(null);
    }
  };

  // Portal link + QR sheet: link yahi banta hai, SMS preview me wahi
  // 70 akshar wala sandesh dikhta hai jo asal me jayega.
  const openMemberPortal = async (member: LibraryMember) => {
    try {
      const days = Math.max(1, Number(appSettings.parent_link_days || 180));
      const { data, error } = await sb.rpc("create_parent_link", {
        p_student: null,
        p_member: member.id,
        p_family: null,
        p_days: days,
        p_label: "library_link",
      });
      if (error) throw error;
      const res = data as { id?: string; token?: string };
      if (!res?.token) throw new Error(hi ? "लिंक नहीं बना" : "The link could not be made");
      const url = `${window.location.origin}${window.location.pathname}?${res.token}`;
      const shortUrl = `${window.location.host}/?${res.token}`;
      const qr = await QRCode.toDataURL(url, { width: 220, margin: 1 });
      setPortalLink({
        member,
        linkId: res.id || null,
        url,
        shortUrl,
        qr,
        smsMessage: librarySmsFor(member, shortUrl),
      });
    } catch (err) {
      toast(
        err instanceof Error
          ? err.message
          : hi
            ? "पोर्टल लिंक नहीं बन सका।"
            : "Could not create portal link",
        { tone: "error" }
      );
    }
  };

  const queueMemberLinkSms = async () => {
    if (!portalLink) return;
    const mobile = smsMobileOf(portalLink.member.mobile);
    if (!mobile) {
      return toast(
        hi
          ? `${portalLink.member.name} का मोबाइल नंबर नहीं है — पहले नंबर डालिए।`
          : `${portalLink.member.name} has no mobile number — add the number first.`,
        { tone: "error" }
      );
    }
    const dedupeKey = `library-link:${portalLink.member.id}:${todayISO()}`;
    const { data: existing } = await sb
      .from("sms_queue")
      .select("id")
      .eq("dedupe_key", dedupeKey)
      .maybeSingle();
    if (existing) {
      toast(hi ? "आज लिंक पहले से भेजा गया है।" : "Link already sent today.");
      return;
    }
    const { error } = await sb.from("sms_queue").insert({
      kind: "library_link",
      library_member_id: portalLink.member.id,
      parent_link_id: portalLink.linkId || null,
      mobile,
      message: portalLink.smsMessage,
      month: monthISO(0),
      dedupe_key: dedupeKey,
      status: "pending",
      created_by: profile?.id || null,
    });
    if (error) {
      if (error.code === "23505") {
        toast(hi ? "आज लिंक पहले से भेजा गया है।" : "Link already sent today.");
        return;
      }
      return toast(error.message, { tone: "error" });
    }
    toast(
      hi
        ? "लिंक का संदेश बन गया है — ऐप से जाएगा या संदेश सूची से भेजिए।"
        : "Link message queued — it will go from the app or the SMS list",
      { tone: "success" }
    );
  };

  // Bakaya smaran SMS (bakayadaar suchi se).
  const sendLibraryReminderSms = async (d: (typeof defaulters)[number]) => {
    if (remindingId) return;
    setRemindingId(d.member.id);
    const ok = await queueTemplateSms(appSettings, "library_reminder_sms", {
      kind: "library_reminder",
      mobile: d.member.mobile,
      libraryMemberId: d.member.id,
      studentId: d.member.student_id || null,
      month,
      dedupeKey: `library-reminder:${d.member.id}:${month}:${todayISO()}`,
      createdBy: profile?.id || null,
      values: {
        name: smsFirstName(d.member.name),
        naam: d.member.name,
        due: smsAmount(d.due),
        amount: smsAmount(d.due),
        month: smsMonth(month),
        seat: d.member.seat_no || "",
      },
    });
    setRemindingId(null);
    toast(
      ok
        ? hi
          ? "स्मरण SMS कतार में डाल दिया गया है।"
          : "Reminder SMS queued."
        : hi
          ? "SMS कतार में नहीं गया — कृपया मोबाइल नंबर देखिए, या आज पहले से कतार में हो सकता है।"
          : "SMS could not be queued — please check the mobile number, or it may already be queued today.",
      { tone: ok ? "success" : "error" }
    );
  };

  // Vilambit pustak ka SMS.
  const sendBookReturnSms = async (
    issue: BookIssue,
    member: LibraryMember | undefined,
    bookTitle: string,
    estFine: number
  ) => {
    if (!member || remindingId) return;
    setRemindingId(issue.id);
    const ok = await queueTemplateSms(appSettings, "book_return_sms", {
      kind: "book_return",
      mobile: member.mobile,
      libraryMemberId: member.id,
      studentId: member.student_id || null,
      month: todayISO().slice(0, 7),
      dedupeKey: `book-return:${issue.id}:${todayISO()}`,
      createdBy: profile?.id || null,
      values: {
        name: smsFirstName(member.name),
        naam: member.name,
        book: bookTitle,
        due_date: smsDate(issue.due_date),
        fine: smsAmount(estFine),
        seat: member.seat_no || "",
      },
    });
    setRemindingId(null);
    toast(
      ok
        ? hi
          ? "पुस्तक वापसी का SMS कतार में डाल दिया गया है।"
          : "Book return SMS queued."
        : hi
          ? "SMS कतार में नहीं गया — कृपया मोबाइल नंबर देखिए, या आज पहले से कतार में हो सकता है।"
          : "SMS could not be queued — please check the mobile number, or it may already be queued today.",
      { tone: ok ? "success" : "error" }
    );
  };

  // --- Sadasya dastavej: table/bucket na ho to sheet me saaf sandesh,
  // baaki library kaam rukta nahi. ---
  const docsUnavailable = (detail?: string) =>
    (hi
      ? "दस्तावेज़ व्यवस्था अभी उपलब्ध नहीं है। कृपया बाद में फिर देखिए।"
      : "The documents facility is not available yet. Please try again later.") +
    (detail ? ` (${detail})` : "");

  const openMemberDocs = async (member: LibraryMember) => {
    setDocMember(member);
    setMemberDocs([]);
    setDocError(null);
    const { data, error } = await sb
      .from("academy_documents")
      .select("id,doc_type,title,storage_path,file_size,created_at")
      .eq("library_member_id", member.id)
      .is("deleted_at", null)
      .order("created_at", { ascending: false });
    if (error) {
      setDocError(docsUnavailable(error.message));
      return;
    }
    setMemberDocs((data as MemberDoc[]) || []);
  };

  const uploadMemberDoc = async (file: File) => {
    if (!docMember) return;
    setDocUploading(true);
    let uploadedPath: string | null = null;
    try {
      let uploadBlob: Blob = file;
      let mime = file.type || "application/octet-stream";
      if (file.type.startsWith("image/") && file.size > 290_000) {
        const compressed = await compressImage(file, 1000, 0.72);
        uploadBlob = compressed.blob;
        mime = "image/jpeg";
      }
      if (uploadBlob.size > 307_200) {
        throw new Error(
          hi ? "फ़ाइल 300 KB या उससे छोटी रखिए।" : "File must be 300 KB or smaller."
        );
      }
      const ext = (file.name.split(".").pop() || "bin").replace(/[^a-zA-Z0-9]/g, "") || "bin";
      const path = `library/${docMember.id}/${Date.now()}.${ext}`;
      const { error: stErr } = await sb.storage.from("documents").upload(path, uploadBlob, { contentType: mime });
      if (stErr) throw stErr;
      uploadedPath = path;
      const { error: dbErr } = await sb.from("academy_documents").insert({
        library_member_id: docMember.id,
        doc_type: docType,
        title: docTitle.trim() || file.name,
        storage_path: path,
        file_size: uploadBlob.size,
        mime_type: mime,
        uploaded_by: profile?.id || null,
      });
      if (dbErr) throw dbErr;
      toast(hi ? "दस्तावेज़ चढ़ गया है।" : "Document uploaded", { tone: "success" });
      setDocTitle("");
      setDocError(null);
      await openMemberDocs(docMember);
    } catch (err) {
      // Table me entry na bane to bucket me padi file saaf kar dein.
      if (uploadedPath) {
        await sb.storage.from("documents").remove([uploadedPath]).catch(() => undefined);
      }
      const msg = err instanceof Error ? err.message : "";
      const missing = /bucket|academy_documents|relation|does not exist|not found/i.test(msg);
      if (missing) setDocError(docsUnavailable(msg));
      toast(
        missing
          ? docsUnavailable()
          : msg || (hi ? "दस्तावेज़ नहीं चढ़ सका।" : "Upload failed"),
        { tone: "error" }
      );
    } finally {
      setDocUploading(false);
    }
  };

  const viewMemberDoc = async (storagePath: string) => {
    const { data, error } = await sb.storage.from("documents").createSignedUrl(storagePath, 120);
    if (error || !data?.signedUrl)
      return toast(hi ? "दस्तावेज़ नहीं खुल सका।" : "Could not open document", { tone: "error" });
    const a = document.createElement("a");
    a.href = data.signedUrl;
    a.target = "_blank";
    a.rel = "noreferrer";
    a.click();
  };

  const deleteMemberDoc = async (doc: MemberDoc) => {
    if (!docMember) return;
    if (
      !window.confirm(
        hi ? "यह दस्तावेज़ हटा दीजिए?" : "Delete this document?"
      )
    )
      return;
    const { error } = await sb
      .from("academy_documents")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", doc.id);
    if (error) return toast(error.message, { tone: "error" });
    await sb.storage.from("documents").remove([doc.storage_path]).catch(() => undefined);
    toast(hi ? "दस्तावेज़ हटा दिया गया है।" : "Document deleted", { tone: "success" });
    await openMemberDocs(docMember);
  };

  const saveBook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editBook?.title?.trim()) return;
    setSaving(true);
    try {
      const copies = Number(editBook.copies || 1);
      const payload = {
        title: editBook.title.trim(),
        author: editBook.author?.trim() || null,
        category: editBook.category?.trim() || null,
        copies,
        available: editBook.id ? Number(editBook.available ?? copies) : copies,
        active: true,
      };
      if (editBook.id) {
        const { error } = await sb.from("books").update(payload).eq("id", editBook.id);
        if (error) throw error;
      } else {
        const { error } = await sb.from("books").insert(payload);
        if (error) throw error;
      }
      toast(hi ? "पुस्तक सहेज दी गई है।" : "Book saved", { tone: "success" });
      setEditBook(null);
      await loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : hi ? "पुस्तक सहेजी नहीं जा सकी।" : "Failed to save book", { tone: "error" });
    } finally {
      setSaving(false);
    }
  };

  const issueBook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!issueBookId || !issueMemberId || !canManage) return;
    if (issueDue < todayISO()) {
      toast(
        hi ? "वापसी की तारीख़ आज से पहले की नहीं हो सकती।" : "Due date cannot be before today.",
        { tone: "error" }
      );
      return;
    }
    setSaving(true);
    try {
      const b = books.find((x) => x.id === issueBookId);
      if (!b || b.available <= 0) throw new Error(hi ? "यह पुस्तक उपलब्ध नहीं है।" : "This book is not available.");
      const { data: dec, error: decErr } = await sb
        .from("books")
        .update({ available: b.available - 1 })
        .eq("id", b.id)
        .eq("available", b.available)
        .gt("available", 0)
        .select("id");
      if (decErr) throw decErr;
      if (!dec || dec.length === 0)
        throw new Error(hi ? "यह पुस्तक अभी-अभी किसी और को दे दी गई है।" : "This book was just issued to someone else.");
      const { error } = await sb.from("book_issues").insert({
        book_id: issueBookId,
        member_id: issueMemberId,
        issue_date: todayISO(),
        due_date: issueDue,
        status: "issued",
        issued_by: profile?.id || null,
      });
      if (error) {
        await sb.from("books").update({ available: b.available }).eq("id", b.id);
        throw error;
      }
      toast(hi ? "पुस्तक दे दी गई है।" : "Book issued", { tone: "success" });
      setIssueSheet(false);
      await loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : hi ? "पुस्तक नहीं दी जा सकी।" : "Could not issue book", { tone: "error" });
    } finally {
      setSaving(false);
    }
  };

  const startReturnBook = async (issue: BookIssue) => {
    if (!canManage) return;
    const fine = calcFine(issue.due_date, todayISO());
    if (fine > 0) {
      setFineAmt(String(fine));
      setFineTarget({ issue, computed: fine, returning: true });
      return;
    }
    await finalizeReturn(issue, 0, false, false);
  };

  // fineAmount: collectNow ho to abhi li ja rahi rakam, waive ho to
  // maaf ki ja rahi kul rakam. Pehle se jama shulk judta hai, mitta nahi.
  const finalizeReturn = async (
    issue: BookIssue,
    fineAmount: number,
    collectNow: boolean,
    waive: boolean
  ) => {
    if (!canManage) return;
    const amount = Math.max(0, Number(fineAmount || 0));
    const priorPaid = Number(issue.fine_paid || 0);
    const wasIssued = issue.status === "issued";
    setSaving(true);
    try {
      const updatePayload: Record<string, unknown> = {
        status: "returned",
        return_date: issue.return_date || todayISO(),
        fine_waived: waive,
      };
      if (waive) {
        updatePayload.fine_amount = Math.max(Number(issue.fine_amount || 0), amount, priorPaid);
      } else if (collectNow) {
        const newPaid = priorPaid + amount;
        updatePayload.fine_paid = newPaid;
        // Wapsi par kam rakam li jaye to wahi kul shulk mana jayega;
        // pehle wapas ho chuki pustak par baki bacha reh sakta hai.
        updatePayload.fine_amount = wasIssued
          ? newPaid
          : Math.max(Number(issue.fine_amount || 0), newPaid);
      } else {
        updatePayload.fine_amount = Math.max(Number(issue.fine_amount || 0), amount);
      }

      const runUpdate = (body: Record<string, unknown>) => {
        let q = sb.from("book_issues").update(body).eq("id", issue.id);
        if (wasIssued) q = q.eq("status", "issued");
        return q.select("id");
      };
      let { data, error } = await runUpdate(updatePayload);
      if (error && isMissingColumn(error, ["fine_amount", "fine_paid", "fine_waived"])) {
        // Fine migration na chala ho: sirf wapsi darj ho, shulk nahi.
        ({ data, error } = await runUpdate({
          status: "returned",
          return_date: issue.return_date || todayISO(),
        }));
        if (!error && (collectNow || waive))
          toast(
            hi
              ? "विलंब शुल्क व्यवस्था अभी चालू नहीं है — केवल वापसी दर्ज हुई है।"
              : "The fine facility is not enabled yet — only the return was recorded.",
            { tone: "error" }
          );
      }
      if (error) throw error;
      if (!data || data.length === 0) {
        toast(hi ? "यह पुस्तक पहले से वापसी दर्ज है।" : "This book is already marked returned.");
        setFineTarget(null);
        await loadAll();
        return;
      }

      if (wasIssued) {
        const b = books.find((x) => x.id === issue.book_id);
        if (b) {
          await sb.from("books").update({ available: Math.min(b.copies, b.available + 1) }).eq("id", b.id);
        }
      }

      let receiptRow: LibraryPayment | null = null;
      let receiptErr: string | null = null;
      if (collectNow && amount > 0) {
        const fineBody = {
          member_id: issue.member_id,
          month: monthISO(0),
          amount,
          paid_on: todayISO(),
          method: fineMethod,
          kind: "fine",
          book_issue_id: issue.id,
          receipt_no: makeReceiptNo("FIN"),
          collected_by: profile?.id || null,
        };
        let { data: payRow, error: payErr } = await sb
          .from("library_payments")
          .insert(fineBody)
          .select()
          .single();
        if (payErr && isMissingColumn(payErr, ["kind", "book_issue_id"])) {
          const { kind: _k, book_issue_id: _b, ...rest } = fineBody;
          ({ data: payRow, error: payErr } = await sb
            .from("library_payments")
            .insert(rest)
            .select()
            .single());
        }
        if (payErr) receiptErr = payErr.message;
        else receiptRow = payRow as LibraryPayment;
      }

      await logActivity({
        actor: profile,
        action: "update",
        tableName: "book_issues",
        recordId: issue.id,
        description: waive
          ? `Waived library fine ${formatINR(Number(updatePayload.fine_amount || 0))} for issue ${issue.id}`
          : collectNow && amount > 0
            ? `Collected library fine ${formatINR(amount)} for issue ${issue.id}`
            : `Returned library book issue ${issue.id}`,
        beforeData: {
          status: issue.status,
          fine_amount: issue.fine_amount ?? null,
          fine_paid: issue.fine_paid ?? null,
          fine_waived: issue.fine_waived ?? null,
        },
      });

      if (receiptErr) {
        toast(
          hi
            ? `पुस्तक वापसी दर्ज हो गई, पर शुल्क की रसीद नहीं बन सकी: ${receiptErr}`
            : `Book return recorded, but the fine receipt could not be made: ${receiptErr}`,
          { tone: "error" }
        );
      } else {
        toast(
          collectNow && amount > 0
            ? hi
              ? `पुस्तक वापसी दर्ज हुई और विलंब शुल्क ${formatINR(amount)} जमा हो गया है।`
              : `Returned & fine ${formatINR(amount)} collected`
            : waive
              ? hi
                ? "विलंब शुल्क माफ़ करके वापसी दर्ज हो गई है।"
                : "Returned with fine waived"
              : hi
                ? "पुस्तक वापसी दर्ज हो गई है।"
                : "Book marked returned",
          { tone: "success" }
        );
      }
      setFineTarget(null);
      if (receiptRow) setReceipt(receiptRow);
      await loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : hi ? "पुस्तक वापसी दर्ज नहीं हो सकी।" : "Could not update book issue", { tone: "error" });
    } finally {
      setSaving(false);
    }
  };

  const saveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    try {
      const base = {
        id: 1,
        total_seats: Number(settings.total_seats || 30),
        fee_amount: Number(settings.fee_amount || 500),
        timing: settings.timing || "6 AM - 1 AM",
      };
      let { error } = await sb.from("library_settings").upsert({
        ...base,
        fine_per_day: Math.max(0, Number(settings.fine_per_day ?? 5)),
        fine_grace_days: Math.max(0, Number(settings.fine_grace_days ?? 0)),
      });
      if (error && isMissingColumn(error, ["fine_per_day", "fine_grace_days"])) {
        ({ error } = await sb.from("library_settings").upsert(base));
        if (!error)
          toast(
            hi
              ? "व्यवस्था सहेजी गई, पर विलंब शुल्क नियम अभी चालू नहीं हैं।"
              : "Settings saved, but the fine rules are not enabled yet.",
            { tone: "error" }
          );
      }
      if (error) throw error;
      toast(hi ? "लाइब्रेरी व्यवस्था सहेज दी गई है।" : "Library settings saved", { tone: "success" });
    } catch (err) {
      toast(err instanceof Error ? err.message : hi ? "व्यवस्था सहेजी नहीं जा सकी।" : "Failed to save settings", { tone: "error" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <SegmentedTabs
          active={tab}
          onChange={setTab}
          tabs={[
            { id: "seats", label: hi ? "सीट नक्शा" : "Seat Map", count: activeMembers.length },
            { id: "members", label: hi ? "सदस्य" : "Members", count: activeMembers.length },
            { id: "defaulters", label: hi ? "बकाया सूची" : "Defaulters", count: defaulters.length },
            { id: "books", label: hi ? "पुस्तकें और निर्गम" : "Books & Issues", count: openIssues.length },
            { id: "fines", label: hi ? "विलंब शुल्क" : "Fines", count: fineLedger.length },
            { id: "history", label: hi ? "भुगतान" : "Payments", count: payments.length },
            ...(isAdmin ? [{ id: "settings", label: hi ? "व्यवस्था" : "Settings" }] : []),
          ]}
        />
        <div className="flex items-center gap-2 flex-wrap">
          <a
            href="#/attendance/library"
            className="min-h-[40px] sm:min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#101B2E] text-xs font-medium inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/50"
          >
            <ClipboardCheck size={14} /> {hi ? "उपस्थिति" : "Attendance"}
          </a>
          {isManager && (
            <Button
              size="sm"
              onClick={() =>
                setEditMember({
                  active: true,
                  start_date: todayISO(),
                  fee_amount: Number(settings?.fee_amount || 500),
                })
              }
            >
              <Plus size={14} /> {hi ? "सदस्य जोड़िए" : "Add Member"}
            </Button>
          )}
          {canManage && (
            <Button size="sm" variant="secondary" onClick={() => setIssueSheet(true)}>
              <BookOpen size={14} /> {hi ? "पुस्तक दीजिए" : "Issue Book"}
            </Button>
          )}
        </div>
      </div>

      {loading ? (
        <Card>
          <TableSkeleton rows={6} />
        </Card>
      ) : (
        <>
          {tab === "seats" && (
            <Card>
              <SectionHeader
                title={hi ? "लाइब्रेरी सीट नक्शा" : "Library Seat Map"}
                subtitle={
                  hi
                    ? `${activeMembers.filter((m) => m.seat_no).length} सीट भरी / कुल ${totalSeats} सीट · ${settings?.timing || "6 AM - 1 AM"} · विलंब शुल्क ${formatINR(settings?.fine_per_day ?? 5)}/दिन`
                    : `${activeMembers.filter((m) => m.seat_no).length} occupied / ${totalSeats} total seats · ${settings?.timing || "6 AM - 1 AM"} · Fine ${formatINR(settings?.fine_per_day ?? 5)}/day`
                }
              />
              <div className="grid grid-cols-5 sm:grid-cols-8 md:grid-cols-10 gap-2">
                {Array.from({ length: totalSeats }).map((_, idx) => {
                  const seatNo = idx + 1;
                  const occupant = seatMap.get(seatNo);
                  return (
                    <button
                      key={seatNo}
                      type="button"
                      onClick={() => {
                        if (!canManage) return;
                        if (occupant) openPay(occupant);
                        else
                          setEditMember({
                            seat_no: seatNo,
                            active: true,
                            start_date: todayISO(),
                            fee_amount: Number(settings?.fee_amount || 500),
                          });
                      }}
                      className={`p-2 min-h-[54px] rounded-xl border text-center transition-colors cursor-pointer ${
                        occupant
                          ? "bg-navy-900 text-white border-navy-900 dark:bg-gold-500/20 dark:text-gold-300 dark:border-gold-500/40"
                          : "bg-emerald-50/70 text-emerald-900 border-emerald-200 hover:bg-emerald-100 dark:bg-emerald-950/30 dark:text-emerald-300 dark:border-emerald-900"
                      }`}
                    >
                      <div className="font-mono text-xs font-bold tabular-nums">{seatNo}</div>
                      <div className="text-[10px] truncate opacity-85 mt-0.5">
                        {occupant ? occupant.name.split(" ")[0] : hi ? "खाली" : "Free"}
                      </div>
                    </button>
                  );
                })}
              </div>
            </Card>
          )}

          {tab === "members" && (
            <Card>
              <SectionHeader
                title={hi ? "लाइब्रेरी सदस्य" : "Library Members"}
                subtitle={
                  hi
                    ? `इस महीने ${payments.filter((p) => (p.kind || "fees") === "fees" && (p.month || "").slice(0, 7) === monthISO(0)).length} फीस जमा हुई`
                    : `${payments.filter((p) => (p.kind || "fees") === "fees" && (p.month || "").slice(0, 7) === monthISO(0)).length} fees paid this month`
                }
              />
              {members.length === 0 ? (
                <EmptyState icon={<Users size={20} />} title={hi ? "अभी कोई सदस्य नहीं है" : "No members yet"} />
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
                  {members.map((m) => {
                    const linkedStudent = m.student_id
                      ? students.find((s) => s.id === m.student_id)
                      : undefined;
                    return (
                      <div key={m.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-slate-900 dark:text-white truncate">
                            {m.name}
                            {linkedStudent && (
                              <span className="ml-1.5 text-[11px] font-normal text-gold-600 dark:text-gold-400">
                                · {hi ? "जुड़े विद्यार्थी" : "Linked student"}: {linkedStudent.name}
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-500 tabular-nums">
                            {m.seat_no ? (hi ? `सीट ${m.seat_no}` : `Seat ${m.seat_no}`) : hi ? "सीट नहीं" : "No seat"} · {formatINR(m.fee_amount ?? settings?.fee_amount ?? 500)}{hi ? "/माह" : "/mo"}
                            {m.mobile ? ` · ${m.mobile}` : ""}
                            {!m.active ? (hi ? " · निष्क्रिय" : " · Inactive") : ""}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 flex-wrap">
                          {isManager && (
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={sendingLinkId === m.id}
                              onClick={() => sendLibraryLink(m)}
                            >
                              <Send size={13} /> {hi ? "लिंक भेजिए" : "Send Link"}
                            </Button>
                          )}
                          {canManage && (
                            <>
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => openMemberPortal(m)}
                                title={hi ? "सदस्य पोर्टल लिंक और QR" : "Member Portal Link & QR"}
                              >
                                <QrCode size={13} /> {hi ? "लिंक / QR" : "Link / QR"}
                              </Button>
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => openMemberDocs(m)}
                                title={hi ? "सदस्य के दस्तावेज़" : "Member Documents"}
                              >
                                <FileText size={13} /> {hi ? "दस्तावेज़" : "Documents"}
                              </Button>
                            </>
                          )}
                          {m.active && canManage && (
                            <Button size="sm" variant="secondary" onClick={() => openPay(m)}>
                              {hi ? "फीस जमा कीजिए" : "Collect Fee"}
                            </Button>
                          )}
                          {isManager && (
                            <>
                              <Button size="sm" variant="secondary" onClick={() => setEditMember(m)}>
                                <Edit3 size={13} /> {hi ? "बदलें" : "Edit"}
                              </Button>
                              {m.active ? (
                                <Button size="sm" variant="secondary" onClick={() => memberAction(m, "inactive")}>
                                  <Power size={13} /> {hi ? "निष्क्रिय" : "Inactive"}
                                </Button>
                              ) : (
                                <Button size="sm" variant="secondary" onClick={() => reactivateMember(m)}>
                                  <Power size={13} /> {hi ? "सक्रिय कीजिए" : "Activate"}
                                </Button>
                              )}
                            </>
                          )}
                          {isAdmin && (
                            <Button size="sm" variant="secondary" onClick={() => memberAction(m, "delete")}>
                              <Trash2 size={13} /> {hi ? "हटाइए" : "Delete"}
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

          {tab === "defaulters" && (
            <Card>
              <SectionHeader
                title={
                  hi
                    ? `लाइब्रेरी फीस बकाया — ${formatMonthLabel(month, "hi")}`
                    : `Library Fee Defaulters — ${formatMonthLabel(month)}`
                }
                action={
                  <Input
                    type="month"
                    value={month}
                    onChange={(e) => setMonth(e.target.value)}
                    className="w-auto tabular-nums"
                    aria-label={hi ? "महीना चुनिए" : "Choose month"}
                  />
                }
              />
              {defaulters.length === 0 ? (
                <EmptyState
                  icon={<CheckCircle2 size={20} />}
                  title={hi ? "इस महीने कोई फीस बकाया नहीं है" : "No pending library fees"}
                />
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
                  {defaulters.map((d) => (
                    <div key={d.member.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div>
                        <div className="text-sm font-medium text-slate-900 dark:text-white flex items-center gap-2">
                          {d.member.name}
                          <StatusText tone={d.paid > 0 ? "warning" : "danger"}>
                            {d.paid > 0 ? (hi ? "आंशिक जमा" : "Partial") : hi ? "बकाया" : "Unpaid"}
                          </StatusText>
                        </div>
                        <div className="text-xs text-slate-500 tabular-nums">
                          {d.member.seat_no ? (hi ? `सीट ${d.member.seat_no} · ` : `Seat ${d.member.seat_no} · `) : ""}
                          {hi
                            ? `कुल फीस ${formatINR(d.expected)} · जमा ${formatINR(d.paid)}`
                            : `Expected ${formatINR(d.expected)} · Paid ${formatINR(d.paid)}`}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-sm font-bold text-rose-700 dark:text-rose-400 tabular-nums">
                          {formatINR(d.due)}
                        </span>
                        {canManage && (
                          <Button size="sm" onClick={() => openPay(d.member, d.due, month)}>
                            {hi ? "जमा कीजिए" : "Collect"}
                          </Button>
                        )}
                        {d.member.mobile && (
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={remindingId === d.member.id}
                            onClick={() => void sendLibraryReminderSms(d)}
                          >
                            <Send size={13} /> SMS
                          </Button>
                        )}
                        {d.member.mobile && (
                          <a
                            href={whatsappUrl(
                              d.member.mobile,
                              renderTemplate(
                                appSettings,
                                hi
                                  ? "library_reminder_whatsapp_hi"
                                  : "library_reminder_whatsapp_en",
                                {
                                  name: d.member.name,
                                  due: formatINR(d.due),
                                  amount: formatINR(d.due),
                                  month: formatMonthLabel(month, lang),
                                  seat: d.member.seat_no || "",
                                }
                              )
                            )}
                            target="_blank"
                            rel="noreferrer"
                            className="min-h-[40px] sm:min-h-[36px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400"
                          >
                            <MessageCircle size={13} /> {hi ? "याद दिलाइए" : "Remind"}
                          </a>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          )}

          {tab === "books" && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <Card className="lg:col-span-6">
                <SectionHeader
                  title={hi ? "दी गई और विलंबित पुस्तकें" : "Issued & Overdue Books"}
                  subtitle={
                    hi
                      ? `${openIssues.filter((i) => i.due_date < today).length} विलंबित`
                      : `${openIssues.filter((i) => i.due_date < today).length} overdue`
                  }
                />
                {openIssues.length === 0 ? (
                  <EmptyState icon={<CheckCircle2 size={20} />} title={hi ? "अभी कोई पुस्तक बाहर नहीं है" : "No books currently out"} />
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
                    {openIssues.map((i) => {
                      const overdue = i.due_date < today;
                      const estFine = calcFine(i.due_date);
                      const bTitle = books.find((b) => b.id === i.book_id)?.title || (hi ? "पुस्तक" : "Book");
                      const m = members.find((x) => x.id === i.member_id);
                      return (
                        <div key={i.id} className="py-3 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-medium text-slate-900 dark:text-white truncate">{bTitle}</span>
                              {overdue && <StatusText tone="danger">{hi ? "विलंबित" : "Overdue"}</StatusText>}
                            </div>
                            <div className="text-xs text-slate-500 tabular-nums">
                              {m?.name || (hi ? "सदस्य" : "Member")} · {hi ? "वापसी तिथि" : "Due"} {formatDate(i.due_date, lang)}
                              {estFine > 0
                                ? hi
                                  ? ` · अनुमानित विलंब शुल्क ${formatINR(estFine)}`
                                  : ` · Estimated fine ${formatINR(estFine)}`
                                : ""}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {overdue && m?.mobile && (
                              <button
                                type="button"
                                disabled={remindingId === i.id}
                                onClick={() => void sendBookReturnSms(i, m, bTitle, estFine)}
                                aria-label={hi ? "SMS पर याद दिलाइए" : "Remind by SMS"}
                                title="SMS"
                                className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer disabled:opacity-50"
                              >
                                <Send size={13} />
                              </button>
                            )}
                            {overdue && m?.mobile && (
                              <a
                                href={whatsappUrl(
                                  m.mobile,
                                  renderTemplate(
                                    appSettings,
                                    hi
                                      ? "book_return_whatsapp_hi"
                                      : "book_return_whatsapp_en",
                                    {
                                      name: m.name,
                                      book: bTitle,
                                      due_date: formatDate(i.due_date, lang),
                                      fine: formatINR(estFine),
                                    }
                                  )
                                )}
                                target="_blank"
                                rel="noreferrer"
                                aria-label={hi ? "WhatsApp पर याद दिलाइए" : "Remind on WhatsApp"}
                                className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-emerald-700 dark:text-emerald-400"
                              >
                                <MessageCircle size={13} />
                              </a>
                            )}
                            {canManage && (
                              <Button size="sm" variant="secondary" onClick={() => startReturnBook(i)}>
                                <RotateCcw size={13} /> {hi ? "वापसी" : "Return"}
                              </Button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card>

              <Card className="lg:col-span-6">
                <SectionHeader
                  title={hi ? "पुस्तक सूची" : "Book Catalog"}
                  action={
                    canManage ? (
                      <Button size="sm" variant="secondary" onClick={() => setEditBook({ copies: 1, available: 1 })}>
                        <Plus size={13} /> {hi ? "पुस्तक जोड़िए" : "Add Book"}
                      </Button>
                    ) : undefined
                  }
                />
                {books.length === 0 ? (
                  <EmptyState icon={<BookOpen size={20} />} title={hi ? "पुस्तक सूची खाली है" : "Catalog is empty"} />
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
                    {books.map((b) => (
                      <div key={b.id} className="py-2.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-slate-900 dark:text-white truncate">{b.title}</div>
                          <div className="text-xs text-slate-500">{[b.author, b.category].filter(Boolean).join(" · ") || (hi ? "सामान्य" : "General")}</div>
                        </div>
                        <span className="font-mono text-xs font-semibold tabular-nums text-slate-700 dark:text-slate-300 shrink-0">
                          {b.available}/{b.copies} {hi ? "उपलब्ध" : "avail."}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>
          )}

          {tab === "fines" && (
            <Card>
              <SectionHeader
                title={hi ? "विलंब शुल्क सूची" : "Overdue Fine Ledger"}
                subtitle={
                  hi
                    ? `नियम: ${settings?.fine_grace_days ?? 0} दिन की छूट के बाद ${formatINR(settings?.fine_per_day ?? 5)}/दिन`
                    : `Rule: ${formatINR(settings?.fine_per_day ?? 5)}/day after ${settings?.fine_grace_days ?? 0} grace day(s)`
                }
              />
              {fineLedger.length === 0 ? (
                <EmptyState
                  icon={<AlertCircle size={20} />}
                  title={hi ? "कोई विलंबित पुस्तक या शुल्क नहीं है" : "No overdue books or fines"}
                />
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
                  {fineLedger.map((i) => {
                    const bTitle = books.find((b) => b.id === i.book_id)?.title || (hi ? "पुस्तक" : "Book");
                    const mName = members.find((m) => m.id === i.member_id)?.name || (hi ? "सदस्य" : "Member");
                    const fineAmount =
                      i.status === "issued" ? calcFine(i.due_date) : Number(i.fine_amount || 0);
                    const paid = Number(i.fine_paid || 0);
                    const waived = !!i.fine_waived;
                    const rem = waived ? 0 : Math.max(0, fineAmount - paid);
                    return (
                      <div key={i.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div>
                          <div className="text-sm font-medium text-slate-900 dark:text-white flex items-center gap-2">
                            {bTitle}
                            <StatusText tone={waived ? "neutral" : rem === 0 ? "success" : "danger"}>
                              {waived
                                ? hi
                                  ? "माफ़"
                                  : "Waived"
                                : rem === 0
                                  ? hi
                                    ? "जमा"
                                    : "Paid"
                                  : hi
                                    ? "बकाया"
                                    : "Unpaid"}
                            </StatusText>
                            {i.status === "issued" && (
                              <StatusText tone="warning">{hi ? "पुस्तक बाहर है" : "Book still out"}</StatusText>
                            )}
                          </div>
                          <div className="text-xs text-slate-500 tabular-nums">
                            {mName} · {hi ? "वापसी तिथि" : "Due"} {formatDate(i.due_date, lang)} ·{" "}
                            {hi ? "शुल्क" : "Fine"} {formatINR(fineAmount)}
                            {paid > 0 ? (hi ? ` · जमा ${formatINR(paid)}` : ` · Paid ${formatINR(paid)}`) : ""}
                          </div>
                        </div>
                        {!waived && rem > 0 && canManage && (
                          <div className="flex items-center gap-2 flex-wrap">
                            <Button
                              size="sm"
                              onClick={() => {
                                setFineAmt(String(rem));
                                setFineTarget({
                                  issue: i,
                                  computed: rem,
                                  returning: i.status === "issued",
                                });
                              }}
                            >
                              {hi ? `${formatINR(rem)} जमा कीजिए` : `Collect ${formatINR(rem)}`}
                            </Button>
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={saving}
                              onClick={() => finalizeReturn(i, fineAmount, false, true)}
                            >
                              {hi ? "माफ़ कीजिए" : "Waive"}
                            </Button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
          )}

          {tab === "history" && (
            <Card>
              <SectionHeader title={hi ? "लाइब्रेरी फीस और शुल्क की रसीदें" : "Library Fee & Fine Receipts"} />
              {payments.length === 0 ? (
                <EmptyState icon={<BookOpen size={20} />} title={hi ? "अभी कोई भुगतान नहीं है" : "No payments yet"} />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-[#1F2F47] text-left text-xs font-medium text-slate-500">
                        <th className="py-2 pr-3">{hi ? "रसीद" : "Receipt"}</th>
                        <th className="py-2 px-3">{hi ? "सदस्य" : "Member"}</th>
                        <th className="py-2 px-3">{hi ? "प्रकार" : "Type"}</th>
                        <th className="py-2 px-3">{hi ? "माह" : "Month"}</th>
                        <th className="py-2 px-3">{hi ? "तिथि" : "Date"}</th>
                        <th className="py-2 px-3 text-right">{hi ? "राशि" : "Amount"}</th>
                        <th className="py-2 pl-3 text-right">{hi ? "कार्य" : "Action"}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-[#1A2940]">
                      {payments.map((p) => (
                        <tr key={p.id}>
                          <td className="py-2.5 pr-3 font-mono text-xs tabular-nums">
                            {p.receipt_no || "—"}
                          </td>
                          <td className="py-2.5 px-3 font-medium">
                            {members.find((m) => m.id === p.member_id)?.name || (hi ? "सदस्य" : "Member")}
                          </td>
                          <td className="py-2.5 px-3 text-xs text-slate-500">
                            {(p.kind || "fees") === "fine"
                              ? hi
                                ? "विलंब शुल्क"
                                : "Fine"
                              : hi
                                ? "फीस"
                                : "Fees"}
                          </td>
                          <td className="py-2.5 px-3 text-xs text-slate-500 tabular-nums">
                            {formatMonthLabel(p.month, lang)}
                          </td>
                          <td className="py-2.5 px-3 text-xs text-slate-500 tabular-nums">
                            {formatDate(p.paid_on, lang)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums">
                            {formatINR(p.amount)}
                          </td>
                          <td className="py-2.5 pl-3 text-right">
                            <Button size="sm" variant="secondary" onClick={() => setReceipt(p)}>
                              <Printer size={13} /> {hi ? "रसीद देखिए" : "View Receipt"}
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

          {tab === "settings" && isAdmin && settings && (
            <Card className="max-w-md">
              <SectionHeader title={hi ? "लाइब्रेरी व्यवस्था और शुल्क नियम" : "Library Configuration & Fine Rules"} />
              <form onSubmit={saveSettings} className="space-y-4">
                <Field label={hi ? "कुल सीट" : "Total Seats"}>
                  <Input
                    type="number"
                    min="1"
                    value={settings.total_seats ?? 30}
                    onChange={(e) => setSettings({ ...settings, total_seats: Number(e.target.value) })}
                  />
                </Field>
                <Field label={hi ? "सामान्य मासिक फीस (₹)" : "Default Monthly Fee (₹)"}>
                  <Input
                    type="number"
                    value={settings.fee_amount ?? 500}
                    onChange={(e) => setSettings({ ...settings, fee_amount: Number(e.target.value) })}
                  />
                </Field>
                <Field label={hi ? "खुलने का समय" : "Operating Hours"}>
                  <Input
                    value={settings.timing ?? ""}
                    onChange={(e) => setSettings({ ...settings, timing: e.target.value })}
                  />
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label={hi ? "प्रति दिन विलंब शुल्क (₹)" : "Fine per Day (₹)"}>
                    <Input
                      type="number"
                      min="0"
                      value={settings.fine_per_day ?? 5}
                      onChange={(e) =>
                        setSettings({ ...settings, fine_per_day: Number(e.target.value) })
                      }
                    />
                  </Field>
                  <Field label={hi ? "छूट के दिन" : "Grace Days"}>
                    <Input
                      type="number"
                      min="0"
                      value={settings.fine_grace_days ?? 0}
                      onChange={(e) =>
                        setSettings({ ...settings, fine_grace_days: Number(e.target.value) })
                      }
                    />
                  </Field>
                </div>
                <Button type="submit" disabled={saving}>
                  <Settings2 size={14} /> {saving ? (hi ? "सहेज रहे हैं…" : "Saving...") : hi ? "व्यवस्था सहेजिए" : "Save Settings"}
                </Button>
              </form>
            </Card>
          )}
        </>
      )}

      {/* Member Sheet (academy ke vidyarthi se jodna) */}
      <Sheet
        open={!!editMember}
        onClose={() => setEditMember(null)}
        title={editMember?.id ? (hi ? "सदस्य बदलिए" : "Edit Member") : hi ? "लाइब्रेरी सदस्य जोड़िए" : "Add Library Member"}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditMember(null)}>{hi ? "रद्द कीजिए" : "Cancel"}</Button>
            <Button type="submit" form="lib-member-form" disabled={saving}>{hi ? "सहेजिए" : "Save"}</Button>
          </>
        }
      >
        {editMember && (
          <form id="lib-member-form" onSubmit={saveMember} className="space-y-3.5">
            <Field label={hi ? "अकादमी के विद्यार्थी से जोड़िए (इच्छानुसार)" : "Link Academy Student (optional)"}>
              <SearchSelect
                value={editMember.student_id || ""}
                onChange={(sid) => {
                  const st = students.find((s) => s.id === sid);
                  setEditMember({
                    ...editMember,
                    student_id: sid || null,
                    name: editMember.name || st?.name || "",
                    mobile: editMember.mobile || st?.mobile || "",
                  });
                }}
                placeholder={hi ? "विद्यार्थी खोजिए…" : "Search existing student..."}
                options={students
                  .filter((s) => s.active)
                  .map((s) => ({ id: s.id, label: s.name, sub: s.mobile || s.admission_no || "" }))}
              />
            </Field>
            <Field label={hi ? "सदस्य का नाम" : "Member Name"} required>
              <Input required value={editMember.name || ""} onChange={(e) => setEditMember({ ...editMember, name: e.target.value })} />
            </Field>
            <Field label={hi ? "मोबाइल नंबर" : "Mobile"}>
              <Input type="tel" value={editMember.mobile || ""} onChange={(e) => setEditMember({ ...editMember, mobile: e.target.value })} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label={hi ? "सीट क्रमांक" : "Seat Number"}>
                <Input type="number" value={editMember.seat_no ?? ""} onChange={(e) => setEditMember({ ...editMember, seat_no: Number(e.target.value) || null })} />
              </Field>
              <Field label={hi ? "मासिक फीस (₹)" : "Monthly Fee (₹)"}>
                <Input type="number" value={editMember.fee_amount ?? 500} onChange={(e) => setEditMember({ ...editMember, fee_amount: Number(e.target.value) })} />
              </Field>
            </div>
          </form>
        )}
      </Sheet>

      {/* Collect Fee Sheet */}
      <Sheet
        open={!!payMember}
        onClose={() => setPayMember(null)}
        title={hi ? "लाइब्रेरी फीस जमा कीजिए" : "Collect Library Fee"}
        subtitle={payMember?.name}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setPayMember(null)}>{hi ? "रद्द कीजिए" : "Cancel"}</Button>
            <Button type="submit" form="lib-pay-form" disabled={saving}>{hi ? "जमा सहेजिए" : "Save Payment"}</Button>
          </>
        }
      >
        <form id="lib-pay-form" onSubmit={collectLibFee} className="space-y-3.5">
          <Field label={hi ? "महीना" : "Month"} required>
            <Input
              type="month"
              required
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              className="tabular-nums"
            />
          </Field>
          <Field label={hi ? "राशि (₹)" : "Amount (₹)"} required>
            <Input type="number" required value={payAmount} onChange={(e) => setPayAmount(e.target.value)} className="font-mono" />
          </Field>
          <Field label={hi ? "भुगतान का तरीका" : "Method"}>
            <Select value={payMethod} onChange={(e) => setPayMethod(e.target.value as typeof payMethod)}>
              <option value="cash">{hi ? "नकद" : "Cash"}</option>
              <option value="upi">UPI</option>
              <option value="bank">{hi ? "बैंक से" : "Bank"}</option>
              <option value="other">{hi ? "अन्य" : "Other"}</option>
            </Select>
          </Field>
        </form>
      </Sheet>

      {/* Vilamb shulk sheet */}
      <Sheet
        open={!!fineTarget}
        onClose={() => setFineTarget(null)}
        title={hi ? "विलंबित पुस्तक का शुल्क" : "Overdue Book Fine"}
        subtitle={fineTarget ? books.find((b) => b.id === fineTarget.issue.book_id)?.title : undefined}
        size="sm"
        footer={
          fineTarget && (
            <>
              <Button
                variant="secondary"
                disabled={saving}
                onClick={() => finalizeReturn(fineTarget.issue, fineTarget.computed, false, true)}
              >
                {hi ? "शुल्क माफ़ कीजिए" : "Waive Fine"}
              </Button>
              <Button
                disabled={saving}
                onClick={() => finalizeReturn(fineTarget.issue, Number(fineAmt || 0), true, false)}
              >
                {hi
                  ? `${formatINR(Number(fineAmt || 0))} जमा कीजिए`
                  : `Collect ${formatINR(Number(fineAmt || 0))}`}
              </Button>
            </>
          )
        }
      >
        {fineTarget && (
          <div className="space-y-3.5">
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 text-xs text-rose-800 dark:text-rose-200 tabular-nums">
              {hi ? (
                <>
                  वापसी तिथि {formatDate(fineTarget.issue.due_date, "hi")} थी।{" "}
                  {fineTarget.returning ? "गणना किया गया शुल्क" : "बकाया शुल्क"}:{" "}
                  <strong>{formatINR(fineTarget.computed)}</strong>।
                  {fineTarget.returning ? " जमा या माफ़ करने पर पुस्तक वापसी भी दर्ज हो जाएगी।" : ""}
                </>
              ) : (
                <>
                  Due date was {formatDate(fineTarget.issue.due_date)}.{" "}
                  {fineTarget.returning ? "Calculated fine" : "Fine still due"}:{" "}
                  <strong>{formatINR(fineTarget.computed)}</strong>.
                  {fineTarget.returning ? " Collecting or waiving also records the book return." : ""}
                </>
              )}
            </div>
            <Field label={hi ? "शुल्क राशि (₹)" : "Fine Amount (₹)"}>
              <Input
                type="number"
                min="0"
                value={fineAmt}
                onChange={(e) => setFineAmt(e.target.value)}
                className="font-mono tabular-nums"
              />
            </Field>
            <Field label={hi ? "भुगतान का तरीका" : "Payment Method"}>
              <Select
                value={fineMethod}
                onChange={(e) => setFineMethod(e.target.value as typeof fineMethod)}
              >
                <option value="cash">{hi ? "नकद" : "Cash"}</option>
                <option value="upi">UPI</option>
                <option value="bank">{hi ? "बैंक से" : "Bank"}</option>
                <option value="other">{hi ? "अन्य" : "Other"}</option>
              </Select>
            </Field>
          </div>
        )}
      </Sheet>

      {/* Sadasya portal QR sheet */}
      <Sheet
        open={!!portalLink}
        onClose={() => setPortalLink(null)}
        title={hi ? "लाइब्रेरी सदस्य पोर्टल लिंक" : "Library Member Portal Link"}
        subtitle={portalLink?.member.name}
        size="sm"
      >
        {portalLink &&
          (() => {
            const st = computeSmsStats(portalLink.smsMessage);
            return (
              <div className="flex flex-col items-center text-center space-y-4">
                <img
                  src={portalLink.qr}
                  alt={hi ? "QR कोड" : "QR Code"}
                  referrerPolicy="no-referrer"
                  className="w-48 h-48 rounded-xl border border-slate-200 p-2 bg-white"
                />
                <div className="w-full p-2.5 rounded-lg bg-slate-50 dark:bg-[#0D1626] border border-slate-200 dark:border-[#1F2F47] text-xs font-mono break-all">
                  {portalLink.url}
                </div>
                <div className="w-full text-left space-y-1">
                  <div className="text-[11px] font-medium text-slate-500">
                    {hi ? "SMS पूर्वावलोकन" : "SMS preview"}: {st.chars}{" "}
                    {hi ? "अक्षर" : "chars"} · {st.segments} SMS ({st.encoding})
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-[#0D1626] border border-slate-200 dark:border-[#1F2F47] text-xs break-all">
                    {portalLink.smsMessage}
                  </div>
                </div>
                <div className="flex flex-wrap justify-center items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(portalLink.url);
                        toast(hi ? "लिंक नकल हो गया है।" : "Link copied", { tone: "success" });
                      } catch {
                        toast(hi ? "लिंक नकल नहीं हो सका।" : "Could not copy the link", {
                          tone: "error",
                        });
                      }
                    }}
                  >
                    <Copy size={14} /> {hi ? "नकल कीजिए" : "Copy"}
                  </Button>
                  {portalLink.member.mobile && (
                    <>
                      <Button size="sm" onClick={queueMemberLinkSms}>
                        <Send size={14} /> {hi ? "SMS भेजिए" : "Queue SMS"}
                      </Button>
                      <a
                        href={whatsappUrl(
                          portalLink.member.mobile,
                          renderTemplate(
                            appSettings,
                            hi
                              ? "library_link_whatsapp_hi"
                              : "library_link_whatsapp_en",
                            {
                              name: portalLink.member.name,
                              link: portalLink.url,
                              seat: portalLink.member.seat_no || "",
                            }
                          )
                        )}
                        target="_blank"
                        rel="noreferrer"
                        className="min-h-[40px] sm:min-h-[36px] px-3 rounded-lg bg-emerald-700 text-white text-xs font-medium inline-flex items-center gap-1.5"
                      >
                        <MessageCircle size={14} /> WhatsApp
                      </a>
                    </>
                  )}
                </div>
              </div>
            );
          })()}
      </Sheet>

      {/* Rasid sheet: rasid Devanagari me (dastavej niyam) */}
      <Sheet
        open={!!receipt}
        onClose={() => setReceipt(null)}
        title={hi ? "लाइब्रेरी रसीद" : "Library Receipt"}
        subtitle={receipt?.receipt_no || undefined}
        size="sm"
        footer={
          <>
            {receipt && members.find((m) => m.id === receipt.member_id)?.mobile && (
              <a
                href={whatsappUrl(
                  members.find((m) => m.id === receipt.member_id)?.mobile,
                  `लाइब्रेरी रसीद (${receipt.receipt_no || "—"}) — ${ACADEMY_INFO.nameHi}\nनाम: ${members.find((m) => m.id === receipt.member_id)?.name || ""}\nप्रकार: ${(receipt.kind || "fees") === "fine" ? "विलंब शुल्क" : "फीस"}\nमाह: ${formatMonthLabel(receipt.month, "hi")}\nजमा: ${formatINR(receipt.amount)}\nतिथि: ${formatDate(receipt.paid_on, "hi")}\n${renderTemplate(appSettings, "library_receipt_footer_hi", {
                    name: members.find((m) => m.id === receipt.member_id)?.name || "",
                    amount: formatINR(receipt.amount),
                    month: formatMonthLabel(receipt.month, "hi"),
                    receipt_no: receipt.receipt_no || "",
                    date: formatDate(receipt.paid_on, "hi"),
                    seat: members.find((m) => m.id === receipt.member_id)?.seat_no || "",
                  })}`
                )}
                target="_blank"
                rel="noreferrer"
                className="min-h-[40px] px-4 rounded-lg bg-emerald-700 text-white text-xs font-medium inline-flex items-center gap-1.5"
              >
                <MessageCircle size={14} /> WhatsApp
              </a>
            )}
            <Button onClick={() => window.print()}>
              <Printer size={14} /> {hi ? "छापिए" : "Print"}
            </Button>
          </>
        }
      >
        {receipt && (
          <div className="print-card print-area border border-slate-300 rounded-xl p-5 bg-white text-slate-900 space-y-3">
            <div className="flex items-center gap-3 pb-3 border-b border-slate-200">
              <img
                src={logoSrc}
                alt={hi ? "अकादमी का चिह्न" : "Academy logo"}
                referrerPolicy="no-referrer"
                className="w-10 h-10 rounded-lg object-cover"
              />
              <div>
                <div className="font-display font-bold text-navy-900">{ACADEMY_INFO.nameHi}</div>
                <div className="text-[11px] text-slate-600 tabular-nums">
                  लाइब्रेरी {(receipt.kind || "fees") === "fine" ? "विलंब शुल्क" : "फीस"} रसीद ·{" "}
                  {ACADEMY_INFO.phone}
                </div>
              </div>
            </div>
            <div className="space-y-1.5 text-xs tabular-nums">
              <div className="flex justify-between"><span className="text-slate-500">रसीद क्रमांक</span><span className="font-mono font-semibold">{receipt.receipt_no || "—"}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">नाम</span><span className="font-semibold">{members.find((m) => m.id === receipt.member_id)?.name || "—"}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">माह</span><span>{formatMonthLabel(receipt.month, "hi")}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">जमा तिथि</span><span>{formatDate(receipt.paid_on, "hi")}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">भुगतान का तरीका</span><span>{receipt.method === "upi" ? "UPI" : receipt.method === "bank" ? "बैंक से" : receipt.method === "other" ? "अन्य" : "नकद"}</span></div>
              <div className="flex justify-between pt-2 border-t border-slate-200 text-sm font-bold text-navy-900">
                <span>जमा राशि</span>
                <span className="font-mono">{formatINR(receipt.amount)}</span>
              </div>
            </div>
            <div className="pt-2.5 border-t border-slate-200 text-[11px] text-slate-600 whitespace-pre-line">
              {renderTemplate(appSettings, "library_receipt_footer_hi", {
                name: members.find((m) => m.id === receipt.member_id)?.name || "",
                amount: formatINR(receipt.amount),
                month: formatMonthLabel(receipt.month, "hi"),
                receipt_no: receipt.receipt_no || "",
                date: formatDate(receipt.paid_on, "hi"),
                seat: members.find((m) => m.id === receipt.member_id)?.seat_no || "",
              })}
            </div>
          </div>
        )}
      </Sheet>

      {/* Add Book Sheet */}
      <Sheet
        open={!!editBook}
        onClose={() => setEditBook(null)}
        title={hi ? "पुस्तक जोड़िए" : "Add Book"}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditBook(null)}>{hi ? "रद्द कीजिए" : "Cancel"}</Button>
            <Button type="submit" form="book-form" disabled={saving}>{hi ? "सहेजिए" : "Save"}</Button>
          </>
        }
      >
        {editBook && (
          <form id="book-form" onSubmit={saveBook} className="space-y-3.5">
            <Field label={hi ? "पुस्तक का नाम" : "Title"} required>
              <Input required value={editBook.title || ""} onChange={(e) => setEditBook({ ...editBook, title: e.target.value })} />
            </Field>
            <Field label={hi ? "लेखक" : "Author"}>
              <Input value={editBook.author || ""} onChange={(e) => setEditBook({ ...editBook, author: e.target.value })} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label={hi ? "श्रेणी" : "Category"}>
                <Input value={editBook.category || ""} onChange={(e) => setEditBook({ ...editBook, category: e.target.value })} />
              </Field>
              <Field label={hi ? "कुल प्रतियाँ" : "Total Copies"}>
                <Input type="number" min="1" value={editBook.copies ?? 1} onChange={(e) => setEditBook({ ...editBook, copies: Number(e.target.value) })} />
              </Field>
            </div>
          </form>
        )}
      </Sheet>

      {/* Issue Book Sheet */}
      <Sheet
        open={issueSheet}
        onClose={() => setIssueSheet(false)}
        title={hi ? "पुस्तक दीजिए" : "Issue Book"}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setIssueSheet(false)}>{hi ? "रद्द कीजिए" : "Cancel"}</Button>
            <Button type="submit" form="issue-form" disabled={saving}>{hi ? "पुस्तक दीजिए" : "Issue Book"}</Button>
          </>
        }
      >
        <form id="issue-form" onSubmit={issueBook} className="space-y-3.5">
          <Field label={hi ? "पुस्तक" : "Book"} required>
            <Select required value={issueBookId} onChange={(e) => setIssueBookId(e.target.value)}>
              <option value="">{hi ? "उपलब्ध पुस्तक चुनिए" : "Select available book"}</option>
              {books.filter((b) => b.available > 0).map((b) => (
                <option key={b.id} value={b.id}>{b.title} ({b.available} {hi ? "बची" : "left"})</option>
              ))}
            </Select>
          </Field>
          <Field label={hi ? "सदस्य" : "Member"} required>
            <Select required value={issueMemberId} onChange={(e) => setIssueMemberId(e.target.value)}>
              <option value="">{hi ? "सदस्य चुनिए" : "Select member"}</option>
              {activeMembers.map((m) => (
                <option key={m.id} value={m.id}>{m.name}</option>
              ))}
            </Select>
          </Field>
          <Field label={hi ? "वापसी तिथि" : "Due Date"} required>
            <Input type="date" required value={issueDue} onChange={(e) => setIssueDue(e.target.value)} />
          </Field>
        </form>
      </Sheet>

      {/* Sadasya dastavej sheet */}
      <Sheet
        open={!!docMember}
        onClose={() => setDocMember(null)}
        title={hi ? "सदस्य के दस्तावेज़" : "Member Documents"}
        subtitle={`${docMember?.name || ""} (${hi ? "प्रति फ़ाइल अधिकतम 300 KB" : "Max 300 KB per file"})`}
        size="md"
      >
        {docMember && (
          <div className="space-y-4">
            {docError && (
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 text-xs text-amber-800 dark:text-amber-200">
                {docError}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
              <Field label={hi ? "प्रकार" : "Type"}>
                <Select
                  value={docType}
                  onChange={(e) => setDocType(e.target.value as typeof docType)}
                >
                  <option value="aadhaar">{hi ? "आधार" : "Aadhaar"}</option>
                  <option value="photo">{hi ? "फ़ोटो" : "Photo"}</option>
                  <option value="certificate">{hi ? "प्रमाणपत्र" : "Certificate"}</option>
                  <option value="marksheet">{hi ? "अंकसूची" : "Marksheet"}</option>
                  <option value="other">{hi ? "अन्य" : "Other"}</option>
                </Select>
              </Field>
              <Field label={hi ? "शीर्षक (इच्छानुसार)" : "Title (optional)"}>
                <Input
                  value={docTitle}
                  onChange={(e) => setDocTitle(e.target.value)}
                  placeholder={hi ? "आगे का भाग, पहचान…" : "Front side, ID..."}
                />
              </Field>
              <label className="min-h-[42px] px-4 rounded-lg bg-navy-900 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer hover:bg-navy-800">
                <Plus size={14} />{" "}
                {docUploading
                  ? hi
                    ? "चढ़ रहा है…"
                    : "Uploading..."
                  : hi
                    ? "फ़ाइल चढ़ाइए"
                    : "Upload File"}
                <input
                  type="file"
                  accept="image/*,application/pdf"
                  className="hidden"
                  disabled={docUploading}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) uploadMemberDoc(f);
                    e.target.value = "";
                  }}
                />
              </label>
            </div>

            {memberDocs.length === 0 ? (
              <EmptyState
                icon={<FileText size={20} />}
                title={hi ? "अभी कोई दस्तावेज़ नहीं चढ़ा है" : "No documents uploaded yet"}
              />
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
                {memberDocs.map((d) => (
                  <div key={d.id} className="py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-medium truncate">
                        {d.title || d.doc_type}
                      </div>
                      <div className="text-xs text-slate-500 tabular-nums">
                        {d.doc_type === "aadhaar"
                          ? hi
                            ? "आधार"
                            : "Aadhaar"
                          : d.doc_type === "photo"
                            ? hi
                              ? "फ़ोटो"
                              : "Photo"
                            : d.doc_type === "certificate"
                              ? hi
                                ? "प्रमाणपत्र"
                                : "Certificate"
                              : d.doc_type === "marksheet"
                                ? hi
                                  ? "अंकसूची"
                                  : "Marksheet"
                                : hi
                                  ? "अन्य"
                                  : "Other"}{" "}
                        · {Math.round(d.file_size / 1024)} KB · {formatDate(d.created_at, lang)}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button size="sm" variant="secondary" onClick={() => viewMemberDoc(d.storage_path)}>
                        <ExternalLink size={13} /> {hi ? "देखिए" : "View"}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={hi ? "दस्तावेज़ हटाइए" : "Delete document"}
                        onClick={() => deleteMemberDoc(d)}
                      >
                        <Trash2 size={14} className="text-rose-600" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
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
export default LibraryView;
