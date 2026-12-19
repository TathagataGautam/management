import React, { useEffect, useMemo, useState } from "react";
import { Plus, BookOpen, Users, Settings2, CheckCircle2, RotateCcw, Send, Edit3, Power, Trash2 } from "lucide-react";
import { sb } from "../lib/supabase";
import { useAppData } from "../lib/appContext";
import { useI18n } from "../lib/i18n";
import { logActivity } from "../lib/activity";
import {
  NameConfirmSheet,
  type NameConfirmRequest,
} from "../components/NameConfirm";
import { formatDate, formatINR, makeReceiptNo, monthISO, todayISO } from "../lib/utils";
import type { Book, BookIssue, LibraryMember, LibraryPayment, LibrarySettings } from "../lib/types";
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
  TableSkeleton,
  useToast,
} from "../components/ui/Primitives";

// --- Library sadasya link SMS (purane system ke niyam) ---
// Ek SMS = ek hi gine: Devanagari (UCS-2) 70 akshar ka ek hota hai.
// Sirf pehla naam (jaisa likha hai waisa, adhiktam 10 akshar-samooh),
// bina comma rakam, bina https link; hastakshar " -लाइब्रेरी" sirf
// jagah ho tabhi. Variants me se pehla jo 70 ke andar aaye wahi jayega.
const smsAmt = (n: number) => "₹" + Math.round(Number(n || 0));
const smsFirst = (name?: string | null) => {
  const first = String(name || "").trim().split(/\s+/)[0] || "";
  try {
    const seg = [...new Intl.Segmenter("hi", { granularity: "grapheme" }).segment(first)].map(
      (x) => x.segment
    );
    return seg.slice(0, 10).join("");
  } catch {
    return first.slice(0, 10);
  }
};
const smsTextLibrary = (variants: string[], link: string) => {
  const sign = " -लाइब्रेरी";
  // Pehle hastakshar ke saath wala variant, phir bina hastakshar wala
  for (const v of variants) {
    const base = v + " " + link;
    if (base.length + sign.length <= 70) return base + sign;
  }
  for (const v of variants) {
    const base = v + " " + link;
    if (base.length <= 70) return base;
  }
  const last = variants[variants.length - 1];
  const room = 70 - link.length - 1;
  return (room > 0 ? last.slice(0, room).trimEnd() : "") + " " + link;
};
const smsMobileOf = (mobile?: string | null) => {
  let mob = String(mobile || "").replace(/\D/g, "");
  if (mob.length === 12 && mob.startsWith("91")) mob = mob.slice(2);
  if (mob.length === 11 && mob.startsWith("0")) mob = mob.slice(1);
  return mob.length === 10 ? mob : "";
};

export const LibraryView: React.FC<{ initialSub?: string }> = ({ initialSub }) => {
  const { profile, isAdmin, isManager, hasRight } = useAppData();
  const canManage = isManager || hasRight("library_manage");
  const { lang } = useI18n();
  const hi = lang === "hi";
  const { toast } = useToast();

  const [tab, setTab] = useState(initialSub === "issues" ? "books" : "seats");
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
  const [nameConfirm, setNameConfirm] = useState<NameConfirmRequest | null>(null);
  const [nameConfirmBusy, setNameConfirmBusy] = useState(false);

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
      setSettings((sRes.data as LibrarySettings) || { id: 1, total_seats: 30, fee_amount: 500, timing: "6 AM - 1 AM" });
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
        seat_no: editMember.seat_no ? Number(editMember.seat_no) : null,
        fee_amount:
          editMember.fee_amount === null || editMember.fee_amount === undefined
            ? Number(settings?.fee_amount || 500)
            : Number(editMember.fee_amount),
        start_date: editMember.start_date || todayISO(),
        active: editMember.active ?? true,
      };
      if (editMember.id) {
        const { error } = await sb.from("library_members").update(payload).eq("id", editMember.id);
        if (error) throw error;
      } else {
        const { error } = await sb.from("library_members").insert(payload);
        if (error) throw error;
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
    const alreadyThisMonth = payments.some(
      (pay) =>
        pay.member_id === payMember.id &&
        (pay.month || "").slice(0, 7) === monthISO(0) &&
        (pay.kind || "fees") === "fees"
    );
    if (
      alreadyThisMonth &&
      !window.confirm(
        hi
          ? "इस महीने की फीस पहले से दर्ज है। फिर भी जमा कीजिए?"
          : "This month's fee is already recorded. Collect again?"
      )
    )
      return;
    setSaving(true);
    try {
      const { error } = await sb.from("library_payments").insert({
        member_id: payMember.id,
        month: monthISO(0),
        amount: Number(payAmount || 0),
        paid_on: todayISO(),
        method: payMethod,
        receipt_no: makeReceiptNo("LIB"),
        collected_by: profile?.id || null,
      });
      if (error) throw error;
      toast(hi ? "लाइब्रेरी फीस जमा हो गई है।" : "Library fee collected", { tone: "success" });
      setPayMember(null);
      await loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : hi ? "फीस जमा नहीं हो सकी।" : "Failed to collect fee", { tone: "error" });
    } finally {
      setSaving(false);
    }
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
      const { data: link, error: linkErr } = await sb.rpc("create_parent_link", {
        p_student: null,
        p_member: m.id,
        p_family: null,
        p_days: 180,
        p_label: "library_link",
      });
      if (linkErr || !link?.token) throw linkErr || new Error(hi ? "लिंक नहीं बना" : "The link could not be made");
      const paid = payments
        .filter(
          (pay) =>
            pay.member_id === m.id &&
            (pay.month || "").slice(0, 7) === monthISO(0) &&
            (pay.kind || "fees") === "fees"
        )
        .reduce((a, pay) => a + Number(pay.amount || 0), 0);
      const baki = Math.max(Number(m.fee_amount ?? settings?.fee_amount ?? 500) - paid, 0);
      const url = `${window.location.host}/?${link.token}`;
      const message = smsTextLibrary(
        baki > 0
          ? [
              `${smsFirst(m.name)} फीस ${smsAmt(baki)} बाकी।`,
              `${smsFirst(m.name)} बाकी ${smsAmt(baki)}`,
            ]
          : [
              `${smsFirst(m.name)} फीस पूरी जमा।`,
              `${smsFirst(m.name)} फीस जमा।`,
            ],
        url
      );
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

  const returnBook = async (issue: BookIssue) => {
    if (!canManage) return;
    try {
      const { data, error } = await sb
        .from("book_issues")
        .update({ status: "returned", return_date: todayISO() })
        .eq("id", issue.id)
        .eq("status", "issued")
        .select("id");
      if (error) throw error;
      if (!data || data.length === 0) {
        toast(hi ? "यह पुस्तक पहले से वापसी दर्ज है।" : "This book is already marked returned.");
        await loadAll();
        return;
      }
      const b = books.find((x) => x.id === issue.book_id);
      if (b) {
        await sb.from("books").update({ available: Math.min(b.copies, b.available + 1) }).eq("id", b.id);
      }
      toast(hi ? "पुस्तक वापसी दर्ज हो गई है।" : "Book marked returned", { tone: "success" });
      await loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : hi ? "पुस्तक वापसी दर्ज नहीं हो सकी।" : "Could not return book", { tone: "error" });
    }
  };

  const saveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    try {
      const { error } = await sb
        .from("library_settings")
        .upsert({
          id: 1,
          total_seats: Number(settings.total_seats || 30),
          fee_amount: Number(settings.fee_amount || 500),
          timing: settings.timing || "6 AM - 1 AM",
        });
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
            { id: "books", label: hi ? "पुस्तकें और निर्गम" : "Books & Issues", count: openIssues.length },
            ...(isAdmin ? [{ id: "settings", label: hi ? "व्यवस्था" : "Settings" }] : []),
          ]}
        />
        <div className="flex items-center gap-2">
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
                    ? `${activeMembers.filter((m) => m.seat_no).length} सीट भरी / कुल ${totalSeats} सीट · ${settings?.timing || "6 AM - 1 AM"}`
                    : `${activeMembers.filter((m) => m.seat_no).length} occupied / ${totalSeats} total seats · ${settings?.timing || "6 AM - 1 AM"}`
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
                        if (occupant) {
                          setPayMember(occupant);
                          setPayAmount(
                            String(occupant.fee_amount ?? settings?.fee_amount ?? 500)
                          );
                        } else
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
                    ? `इस महीने ${payments.filter((p) => (p.month || "").slice(0, 7) === monthISO(0)).length} फीस जमा हुई`
                    : `${payments.filter((p) => (p.month || "").slice(0, 7) === monthISO(0)).length} fees paid this month`
                }
              />
              {members.length === 0 ? (
                <EmptyState icon={<Users size={20} />} title={hi ? "अभी कोई सदस्य नहीं है" : "No members yet"} />
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
                  {members.map((m) => (
                    <div key={m.id} className="py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-slate-900 dark:text-white truncate">
                          {m.name}
                        </div>
                        <div className="text-xs text-slate-500 tabular-nums">
                          {m.seat_no ? (hi ? `सीट ${m.seat_no}` : `Seat ${m.seat_no}`) : hi ? "सीट नहीं" : "No seat"} · {formatINR(m.fee_amount ?? settings?.fee_amount ?? 500)}{hi ? "/माह" : "/mo"}
                          {m.mobile ? ` · ${m.mobile}` : ""}
                          {!m.active ? (hi ? " · निष्क्रिय" : " · Inactive") : ""}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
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
                        {m.active && canManage && (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              setPayMember(m);
                              setPayAmount(String(m.fee_amount ?? settings?.fee_amount ?? 500));
                            }}
                          >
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
                      const bTitle = books.find((b) => b.id === i.book_id)?.title || (hi ? "पुस्तक" : "Book");
                      const mName = members.find((m) => m.id === i.member_id)?.name || (hi ? "सदस्य" : "Member");
                      return (
                        <div key={i.id} className="py-3 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-medium text-slate-900 dark:text-white truncate">{bTitle}</span>
                              {overdue && <StatusText tone="danger">{hi ? "विलंबित" : "Overdue"}</StatusText>}
                            </div>
                            <div className="text-xs text-slate-500 tabular-nums">
                              {mName} · {hi ? "वापसी तिथि" : "Due"} {formatDate(i.due_date, lang)}
                            </div>
                          </div>
                          <Button size="sm" variant="secondary" onClick={() => returnBook(i)}>
                            <RotateCcw size={13} /> {hi ? "वापसी" : "Return"}
                          </Button>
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

          {tab === "settings" && isAdmin && settings && (
            <Card className="max-w-md">
              <SectionHeader title={hi ? "लाइब्रेरी व्यवस्था" : "Library Configuration"} />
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
                <Button type="submit" disabled={saving}>
                  <Settings2 size={14} /> {saving ? (hi ? "सहेज रहे हैं…" : "Saving...") : hi ? "व्यवस्था सहेजिए" : "Save Settings"}
                </Button>
              </form>
            </Card>
          )}
        </>
      )}

      {/* Member Sheet */}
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
          <Field label={hi ? "राशि (₹)" : "Amount (₹)"} required>
            <Input type="number" required value={payAmount} onChange={(e) => setPayAmount(e.target.value)} className="font-mono" />
          </Field>
          <Field label={hi ? "भुगतान का तरीका" : "Method"}>
            <Select value={payMethod} onChange={(e) => setPayMethod(e.target.value as typeof payMethod)}>
              <option value="cash">{hi ? "नकद" : "Cash"}</option>
              <option value="upi">UPI</option>
              <option value="bank">{hi ? "बैंक से" : "Bank"}</option>
            </Select>
          </Field>
        </form>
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
