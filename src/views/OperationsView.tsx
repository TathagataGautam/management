import React, { useEffect, useMemo, useState } from "react";
import {
  Plus, Megaphone, UserPlus, Package, MessageCircle, Phone, Pencil,
  Trash2, CalendarOff, DoorOpen, ArrowDownToLine, ArrowUpFromLine,
  Check, X, Search, History, Send,
  ChevronLeft, ChevronRight,
} from "lucide-react";
import { sb } from "../lib/supabase";
import { useAppData } from "../lib/appContext";
import { useI18n } from "../lib/i18n";
import { logActivity } from "../lib/activity";
import { formatDate, todayISO, whatsappUrl } from "../lib/utils";
import type {
  Enquiry, EnquiryStatus, InventoryItem, InventoryMove, LeaveRequest,
  Notice, Visitor,
} from "../lib/types";
import {
  Button, Card, EmptyState, ErrorBanner, Field, Input, SectionHeader,
  SegmentedTabs, Select, Sheet, StatusText, Textarea, useToast,
} from "../components/ui/Primitives";
import { DashboardLinkPanel } from "../components/port/OperationsExtras";
import {
  renderSmsTemplate,
  renderTemplate,
  smsMobile,
} from "../lib/templates";
import { queueSmsBatch } from "../lib/smsBridge";
import { TimeSelect } from "../components/TimeSelect";

/*
 * Operations: Notice/Event, Admission Enquiry, Leave, Visitor, Inventory.
 * Tables: schema_pro_features.sql. Rights RLS ke hisab se hi rakhe hain —
 * enquiry/visitor/stock sirf manager (Admin+Principal) ko dikhte hain,
 * notice sab login wale dekh sakte hain (likhna manager), leave apni
 * khud maang sakte hain aur manzoori manager deta hai.
 */

const ENQ_STATUSES: EnquiryStatus[] = [
  "new", "contacted", "visit", "admitted", "not_interested",
];

const nowTime = () =>
  new Date().toTimeString().slice(0, 5); // "HH:MM" for <input type=time>

const dayCount = (from?: string | null, to?: string | null) => {
  if (!from || !to) return 0;
  const d = Math.round(
    (new Date(`${to}T00:00:00`).getTime() -
      new Date(`${from}T00:00:00`).getTime()) / 86400000
  );
  return d >= 0 ? d + 1 : 0;
};

const fmtTime = (t?: string | null) => (t ? t.slice(0, 5) : "");

export const OperationsView: React.FC<{ initialSub?: string }> = ({ initialSub }) => {
  const { profile, batches, teachers, staff, students, isManager, refreshCore, settings } = useAppData();
  const { lang } = useI18n();
  const hi = lang === "hi";
  const { toast } = useToast();
  const today = todayISO();

  const L = {
    notices: hi ? "सूचनाएं" : "Notices",
    enquiries: hi ? "पूछताछ" : "Enquiries",
    leave: hi ? "अवकाश" : "Leave",
    visitors: hi ? "आगंतुक" : "Visitors",
    inventory: hi ? "स्टॉक" : "Inventory",
    noticeBoard: hi ? "अकादमी सूचना पट्ट" : "Academy Notice Board",
    newNotice: hi ? "नई सूचना" : "New Notice",
    editNotice: hi ? "सूचना बदलें" : "Edit Notice",
    publish: hi ? "प्रकाशित करें" : "Publish",
    title: hi ? "शीर्षक" : "Title",
    date: hi ? "तिथि" : "Date",
    details: hi ? "विवरण" : "Details",
    audience: hi ? "किनके लिए" : "Audience",
    audAll: hi ? "सभी" : "Everyone",
    audStudents: hi ? "विद्यार्थी" : "Students",
    audTeachers: hi ? "शिक्षक" : "Teachers",
    audStaff: hi ? "स्टाफ" : "Staff",
    upcoming: hi ? "आगामी" : "Upcoming",
    inactive: hi ? "बंद" : "Inactive",
    showInactive: hi ? "बंद सूचनाएं भी दिखाएं" : "Show inactive notices",
    deactivate: hi ? "बंद करें" : "Deactivate",
    reactivate: hi ? "फिर चालू करें" : "Reactivate",
    noNotices: hi ? "कोई सूचना नहीं है" : "No notices",
    share: hi ? "WhatsApp पर भेजें" : "Share on WhatsApp",
    enqTitle: hi ? "प्रवेश पूछताछ" : "Admission Enquiries",
    newEnq: hi ? "नई पूछताछ" : "New Enquiry",
    editEnq: hi ? "पूछताछ बदलें" : "Edit Enquiry",
    noEnq: hi ? "कोई पूछताछ दर्ज नहीं है" : "No enquiries recorded",
    name: hi ? "नाम" : "Name",
    mobile: hi ? "मोबाइल" : "Mobile",
    batchInterest: hi ? "किस बैच में रुचि है" : "Batch Interest",
    notDecided: hi ? "अभी तय नहीं" : "Not decided",
    followUp: hi ? "फिर संपर्क की तिथि" : "Follow-Up Date",
    status: hi ? "स्थिति" : "Status",
    note: hi ? "टिप्पणी" : "Note",
    save: hi ? "सहेजें" : "Save",
    saving: hi ? "सहेज रहे हैं..." : "Saving...",
    all: hi ? "सभी" : "All",
    search: hi ? "नाम या मोबाइल खोजें" : "Search name or mobile",
    dueToday: hi ? "आज संपर्क करना है" : "follow-ups due today",
    overdue: hi ? "समय निकल गया" : "overdue",
    admit: hi ? "प्रवेश दें" : "Admit",
    enqStatus: {
      new: hi ? "नई" : "New",
      contacted: hi ? "संपर्क हुआ" : "Contacted",
      visit: hi ? "आकर देखा" : "Visited",
      admitted: hi ? "प्रवेश हो गया" : "Admitted",
      not_interested: hi ? "रुचि नहीं" : "Not Interested",
    } as Record<string, string>,
    leaveTitle: hi ? "अवकाश आवेदन" : "Leave Applications",
    applyLeave: hi ? "अवकाश मांगें" : "Apply for Leave",
    noLeave: hi ? "कोई अवकाश आवेदन नहीं है" : "No leave applications",
    person: hi ? "किसके लिए" : "For",
    fromDate: hi ? "कब से" : "From",
    toDate: hi ? "कब तक" : "To",
    reason: hi ? "कारण" : "Reason",
    days: hi ? "दिन" : "days",
    approve: hi ? "मंज़ूर करें" : "Approve",
    reject: hi ? "नामंज़ूर करें" : "Reject",
    cancelReq: hi ? "आवेदन वापस लें" : "Withdraw",
    leaveStatus: {
      pending: hi ? "निर्णय बाकी" : "Pending",
      approved: hi ? "मंज़ूर" : "Approved",
      rejected: hi ? "नामंज़ूर" : "Rejected",
    } as Record<string, string>,
    noSelfRecord: hi
      ? "आपका शिक्षक/स्टाफ रिकॉर्ड आपके खाते से जुड़ा नहीं है। कृपया कार्यालय से जुड़वाएं, तब अवकाश मांग सकेंगे।"
      : "Your teacher/staff record is not linked to your account. Please get it linked from the office to apply for leave.",
    visitorTitle: hi ? "आगंतुक पंजी" : "Visitor Register",
    newVisitor: hi ? "आगंतुक दर्ज करें" : "Add Visitor",
    editVisitor: hi ? "आगंतुक बदलें" : "Edit Visitor",
    noVisitors: hi ? "कोई आगंतुक दर्ज नहीं है" : "No visitors recorded",
    purpose: hi ? "काम / कारण" : "Purpose",
    personToMeet: hi ? "किससे मिलना है" : "Person to Meet",
    inTime: hi ? "आने का समय" : "In Time",
    outTime: hi ? "जाने का समय" : "Out Time",
    checkOut: hi ? "गए — समय लिखें" : "Check Out",
    insideNow: hi ? "अभी परिसर में" : "inside now",
    todayOnly: hi ? "आज" : "Today",
    invTitle: hi ? "सामान और स्टॉक" : "Inventory & Stock",
    newItem: hi ? "नया सामान" : "New Item",
    editItem: hi ? "सामान बदलें" : "Edit Item",
    noItems: hi ? "कोई सामान दर्ज नहीं है" : "No inventory items tracked",
    category: hi ? "श्रेणी" : "Category",
    unit: hi ? "इकाई (जैसे नग, पैकेट)" : "Unit (e.g. pcs, packet)",
    openingStock: hi ? "शुरुआती स्टॉक" : "Opening Stock",
    lowAt: hi ? "इतना बचे तो चेतावनी" : "Warn when stock is at or below",
    low: hi ? "कम है" : "Low",
    lowOnly: hi ? "सिर्फ़ कम स्टॉक" : "Low stock only",
    stockIn: hi ? "स्टॉक आया" : "Stock In",
    stockOut: hi ? "स्टॉक गया" : "Stock Out",
    qty: hi ? "मात्रा" : "Quantity",
    history: hi ? "आना-जाना" : "History",
    noMoves: hi ? "अभी कोई आना-जाना दर्ज नहीं" : "No stock movement recorded yet",
    delete: hi ? "हटाएं" : "Delete",
    undo: hi ? "वापस लें" : "Undo",
    edit: hi ? "बदलें" : "Edit",
    loadError: hi
      ? "जानकारी लोड नहीं हो सकी। कृपया फिर प्रयास कीजिए।"
      : "Could not load data. Please try again.",
  };

  const tabFromSub = (sub?: string) => {
    if (sub === "enquiries" || sub === "enquiry") return "enquiries";
    if (sub === "leave" || sub === "leaves") return "leave";
    if (sub === "visitors" || sub === "visitor") return "visitors";
    if (sub === "inventory" || sub === "stock") return "inventory";
    if (sub === "sms" || sub === "links" || sub === "dashboard-link")
      return "smslinks";
    return "notices";
  };
  const [tab, setTab] = useState(tabFromSub(initialSub));
  useEffect(() => setTab(tabFromSub(initialSub)), [initialSub]);
  // Teacher/staff ko enquiry/visitor/stock RLS se milta hi nahi — tab chhupao.
  const visibleTab =
    !isManager &&
    ["enquiries", "visitors", "inventory", "smslinks"].includes(tab)
      ? "notices"
      : tab;

  const [enquiries, setEnquiries] = useState<Enquiry[]>([]);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [leaves, setLeaves] = useState<LeaveRequest[]>([]);
  const [visitors, setVisitors] = useState<Visitor[]>([]);
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [moves, setMoves] = useState<InventoryMove[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [noticeForm, setNoticeForm] = useState<Partial<Notice> | null>(null);
  const [showInactive, setShowInactive] = useState(false);
  const [enqForm, setEnqForm] = useState<Partial<Enquiry> | null>(null);
  const [enqFilter, setEnqFilter] = useState<string>("all");
  const [enqView, setEnqView] = useState<"list" | "board">("list");
  const [holiday, setHoliday] = useState({
    type: "holiday" as "holiday" | "extra",
    batch_id: "all",
    from_date: today,
    to_date: today,
    start_time: "10:00",
    end_time: "",
    note: "",
  });
  const [holidaySending, setHolidaySending] = useState(false);
  const [enqSearch, setEnqSearch] = useState("");
  const [leaveForm, setLeaveForm] = useState<{
    person: string; from_date: string; to_date: string; reason: string;
  } | null>(null);
  const [leaveFilter, setLeaveFilter] = useState<string>("all");
  const [visitorForm, setVisitorForm] = useState<Partial<Visitor> | null>(null);
  const [visitorScope, setVisitorScope] = useState<"today" | "all">("today");
  const [visitorSearch, setVisitorSearch] = useState("");
  const [itemForm, setItemForm] = useState<Partial<InventoryItem> | null>(null);
  const [moveForm, setMoveForm] = useState<{
    item: InventoryItem; type: "in" | "out"; qty: string;
    note: string; move_date: string;
  } | null>(null);
  const [historyItemId, setHistoryItemId] = useState<string | null>(null);
  const [invSearch, setInvSearch] = useState("");
  const [lowOnly, setLowOnly] = useState(false);

  const load = async () => {
    setLoading(true);
    const [eRes, nRes, lRes, vRes, iRes, mRes] = await Promise.all([
      isManager
        ? sb.from("enquiries").select("*").is("deleted_at", null)
            .order("follow_up_date", { ascending: true, nullsFirst: false })
        : Promise.resolve({ data: [], error: null }),
      sb.from("notices").select("*").is("deleted_at", null)
        .order("created_at", { ascending: false }),
      sb.from("leave_requests").select("*").is("deleted_at", null)
        .order("created_at", { ascending: false }),
      isManager
        ? sb.from("visitors").select("*").is("deleted_at", null)
            .order("visit_date", { ascending: false })
            .order("created_at", { ascending: false }).limit(300)
        : Promise.resolve({ data: [], error: null }),
      isManager
        ? sb.from("inventory_items").select("*").is("deleted_at", null).order("name")
        : Promise.resolve({ data: [], error: null }),
      isManager
        ? sb.from("inventory_moves").select("*").is("deleted_at", null)
            .order("move_date", { ascending: false })
            .order("created_at", { ascending: false }).limit(300)
        : Promise.resolve({ data: [], error: null }),
    ]);
    setEnquiries((eRes.data as Enquiry[]) || []);
    setNotices((nRes.data as Notice[]) || []);
    setLeaves((lRes.data as LeaveRequest[]) || []);
    setVisitors((vRes.data as Visitor[]) || []);
    setInventory((iRes.data as InventoryItem[]) || []);
    setMoves((mRes.data as InventoryMove[]) || []);
    const err =
      eRes.error || nRes.error || lRes.error || vRes.error || iRes.error || mRes.error;
    setLoadError(err ? `${L.loadError} (${err.message})` : null);
    setLoading(false);
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isManager]);

  const fail = (err: unknown, fallback: string) =>
    toast(err instanceof Error ? err.message : fallback, { tone: "error" });

  // Soft-delete + Undo (RLS me hard delete sirf super admin ka hai).
  const softDelete = async (table: string, id: string, label: string) => {
    if (!window.confirm(hi ? `${label} हटाएं?` : `Delete ${label}?`)) return;
    try {
      const { error } = await sb.from(table)
        .update({ deleted_at: new Date().toISOString() }).eq("id", id);
      if (error) throw error;
      logActivity({ actor: profile, action: "delete", tableName: table,
        recordId: id, description: `${label} deleted` });
      await load();
      toast(hi ? `${label} हटाया गया` : `${label} deleted`, {
        tone: "success", undoLabel: L.undo,
        onUndo: async () => {
          await sb.from(table).update({ deleted_at: null }).eq("id", id);
          load();
        },
      });
    } catch (err) {
      fail(err, hi ? "हटाया नहीं जा सका" : "Delete failed");
    }
  };

  /* ---------------- Notices ---------------- */
  const saveNotice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noticeForm?.title?.trim()) return;
    setSaving(true);
    try {
      const payload = {
        title: noticeForm.title.trim(),
        body: noticeForm.body?.trim() || null,
        event_date: noticeForm.event_date || today,
        audience: noticeForm.audience || "all",
        active: noticeForm.active !== false,
      };
      const { error } = noticeForm.id
        ? await sb.from("notices").update(payload).eq("id", noticeForm.id)
        : await sb.from("notices").insert(payload);
      if (error) throw error;
      toast(hi ? "सूचना सहेजी गई" : "Notice saved", { tone: "success" });
      setNoticeForm(null);
      await load();
    } catch (err) {
      fail(err, hi ? "सूचना सहेजी नहीं जा सकी" : "Failed to save notice");
    } finally {
      setSaving(false);
    }
  };

  const toggleNoticeActive = async (n: Notice) => {
    const { error } = await sb.from("notices")
      .update({ active: !n.active }).eq("id", n.id);
    if (error) return fail(error, "Failed");
    await load();
    toast(
      n.active
        ? hi ? "सूचना बंद कर दी गई है।" : "Notice deactivated."
        : hi ? "सूचना फिर चालू कर दी गई है।" : "Notice reactivated.",
      {
        tone: "success",
        undoLabel: L.undo,
        onUndo: async () => {
          const { error: undoError } = await sb.from("notices")
            .update({ active: n.active }).eq("id", n.id);
          if (undoError) return fail(undoError, "Failed");
          await load();
        },
      }
    );
  };

  /* ---------- Avakash / atirikt kaksha SMS ---------- */
  const holidayRecipients = useMemo(() => {
    const seen = new Map<string, (typeof students)[number]>();
    for (const st of students) {
      if (!st.active) continue;
      if (holiday.batch_id !== "all" && st.batch_id !== holiday.batch_id)
        continue;
      const mobile = smsMobile(st.father_mobile || st.mother_mobile || st.mobile);
      if (mobile.length !== 10 || seen.has(mobile)) continue;
      seen.set(mobile, st);
    }
    return Array.from(seen.entries()).map(([mobile, student]) => ({
      mobile,
      student,
    }));
  }, [students, holiday.batch_id]);

  const holidayTimeHi = (v: string): string => {
    const m = /^(\d{1,2}):(\d{2})/.exec(v || "");
    if (!m) return v || "";
    const h = Number(m[1]);
    return `${h % 12 || 12}:${m[2]} ${h >= 12 ? "अपराह्न" : "पूर्वाह्न"}`;
  };

  const holidayMessage = (): string => {
    const batchName =
      holiday.batch_id === "all"
        ? "सभी बैच"
        : batches.find((b) => b.id === holiday.batch_id)?.name || "";
    const base =
      holiday.type === "holiday"
        ? renderSmsTemplate(settings, "holiday_sms", {
            from_date: formatDate(holiday.from_date, "hi"),
            to_date: formatDate(holiday.to_date || holiday.from_date, "hi"),
            date: formatDate(holiday.from_date, "hi"),
            batch: batchName,
            note: holiday.note.trim(),
          })
        : renderSmsTemplate(settings, "extra_class_sms", {
            batch: batchName,
            date: formatDate(holiday.from_date, "hi"),
            time:
              holidayTimeHi(holiday.start_time) +
              (holiday.end_time
                ? ` से ${holidayTimeHi(holiday.end_time)}`
                : ""),
            note: holiday.note.trim(),
          });
    const note = holiday.note.trim();
    return note && !base.includes(note) ? `${base} ${note}` : base;
  };

  const sendHolidaySms = async () => {
    if (holidaySending) return;
    if (!holiday.from_date) {
      return toast(
        hi ? "कृपया तारीख़ चुनिए।" : "Please choose a date.",
        { tone: "error" }
      );
    }
    if (
      holiday.type === "holiday" &&
      holiday.to_date &&
      holiday.to_date < holiday.from_date
    ) {
      return toast(
        hi
          ? "अवकाश की अंतिम तारीख़ पहली तारीख़ से पहले नहीं हो सकती।"
          : "The last holiday date cannot be before the first date.",
        { tone: "error" }
      );
    }
    if (holidayRecipients.length === 0) {
      return toast(
        hi
          ? "मोबाइल नंबर वाले विद्यार्थी नहीं मिले।"
          : "No students with a mobile number were found.",
        { tone: "error" }
      );
    }
    const message = holidayMessage();
    if (
      !window.confirm(
        hi
          ? `${holidayRecipients.length} नंबरों पर यह SMS भेजा जाए?\n\n${message}`
          : `Send this SMS to ${holidayRecipients.length} number(s)?\n\n${message}`
      )
    )
      return;
    setHolidaySending(true);
    try {
      const batchName =
        holiday.batch_id === "all"
          ? hi ? "सभी बैच" : "All batches"
          : batches.find((b) => b.id === holiday.batch_id)?.name || "";
      const title =
        holiday.type === "holiday"
          ? hi ? "अवकाश की सूचना" : "Holiday Notice"
          : hi ? "अतिरिक्त कक्षा की सूचना" : "Extra Class Notice";
      // Suchna-patt par bhi ye baat aa jaye.
      const { error: noticeError } = await sb.from("notices").insert({
        title: `${title} — ${batchName}`,
        body: message,
        event_date: holiday.from_date,
        audience: "students",
        active: true,
      });
      if (noticeError) throw noticeError;
      const scope = holiday.batch_id;
      const tally = await queueSmsBatch(
        holidayRecipients.map(({ mobile, student }) => ({
          // Database me atirikt kaksha ka alag prakar nahi hai,
          // isliye dono ke liye 'holiday' prakar jata hai.
          kind: "holiday",
          mobile,
          message,
          studentId: student.id,
          dedupeKey:
            `holiday:${holiday.type}:${scope}:${holiday.from_date}:` +
            `${holiday.type === "holiday" ? holiday.to_date || holiday.from_date : holiday.start_time}:` +
            `${mobile}:${today}`,
          createdBy: profile?.id || null,
        }))
      );
      toast(
        hi
          ? `सूचना पट्ट पर लग गई है। ${tally.queued} SMS कतार में डाल दिए गए हैं${tally.already ? `, ${tally.already} पहले से कतार में हैं` : ""}${tally.failed ? `, ${tally.failed} नहीं जा सके` : ""}।`
          : `Posted on the notice board. ${tally.queued} SMS added to the queue${tally.already ? `, ${tally.already} already queued` : ""}${tally.failed ? `, ${tally.failed} failed` : ""}.`,
        { tone: tally.failed ? "error" : "success" }
      );
      await load();
    } catch (err) {
      fail(
        err,
        hi ? "SMS भेजा नहीं जा सका।" : "The SMS could not be sent."
      );
    } finally {
      setHolidaySending(false);
    }
  };

  const sortedNotices = useMemo(() => {
    const list = notices.filter((n) => n.active || (isManager && showInactive));
    const upcoming = list
      .filter((n) => n.active && (n.event_date || "") >= today)
      .sort((a, b) => (a.event_date || "").localeCompare(b.event_date || ""));
    const rest = list.filter((n) => !upcoming.includes(n));
    return [...upcoming, ...rest];
  }, [notices, isManager, showInactive, today]);

  const audienceLabel = (a?: string | null) =>
    a === "students" ? L.audStudents
    : a === "teachers" ? L.audTeachers
    : a === "staff" ? L.audStaff
    : L.audAll;

  /* ---------------- Enquiries ---------------- */
  const saveEnquiry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!enqForm?.name?.trim()) return;
    setSaving(true);
    try {
      const payload = {
        name: enqForm.name.trim(),
        mobile: enqForm.mobile?.trim() || null,
        batch_id: enqForm.batch_id || null,
        follow_up_date: enqForm.follow_up_date || today,
        status: enqForm.status || "new",
        note: enqForm.note?.trim() || null,
      };
      const { error } = enqForm.id
        ? await sb.from("enquiries").update(payload).eq("id", enqForm.id)
        : await sb.from("enquiries").insert(payload);
      if (error) throw error;
      toast(hi ? "पूछताछ सहेजी गई" : "Enquiry saved", { tone: "success" });
      setEnqForm(null);
      await load();
    } catch (err) {
      fail(err, hi ? "पूछताछ सहेजी नहीं जा सकी" : "Failed to save enquiry");
    } finally {
      setSaving(false);
    }
  };

  const setEnquiryStatus = async (enq: Enquiry, status: string) => {
    const previous = String(enq.status);
    if (previous === status) return;
    const { error } = await sb.from("enquiries")
      .update({ status }).eq("id", enq.id);
    if (error) return fail(error, "Failed");
    setEnquiries((cur) =>
      cur.map((x) => (x.id === enq.id ? { ...x, status } : x)));
    toast(
      hi
        ? `${enq.name} की स्थिति ‘${L.enqStatus[status] || status}’ कर दी गई है।`
        : `${enq.name} moved to ${L.enqStatus[status] || status}.`,
      {
        tone: "success",
        undoLabel: L.undo,
        onUndo: async () => {
          const { error: undoError } = await sb.from("enquiries")
            .update({ status: previous }).eq("id", enq.id);
          if (undoError) return fail(undoError, "Failed");
          setEnquiries((cur) =>
            cur.map((x) =>
              x.id === enq.id ? { ...x, status: previous } : x
            )
          );
        },
      }
    );
  };

  const convertToStudent = async (enq: Enquiry) => {
    if (!window.confirm(hi
      ? `${enq.name} का प्रवेश करके विद्यार्थी बना दें?`
      : `Admit ${enq.name} as a student?`)) return;
    try {
      const { data, error } = await sb.from("students").insert({
        name: enq.name, mobile: enq.mobile, batch_id: enq.batch_id,
        admission_date: today, active: true,
      }).select().single();
      if (error) throw error;
      await sb.from("enquiries")
        .update({ status: "admitted", student_id: data?.id }).eq("id", enq.id);
      logActivity({ actor: profile, action: "create", tableName: "students",
        recordId: data?.id, description: `${enq.name} admitted from enquiry` });
      toast(hi ? `${enq.name} का प्रवेश हो गया`
        : `${enq.name} converted to active student`, { tone: "success" });
      await refreshCore(true);
      await load();
    } catch (err) {
      fail(err, hi ? "प्रवेश नहीं हो सका" : "Conversion failed");
    }
  };

  const admittedEnquiries = enquiries.filter(
    (e) => e.status === "admitted"
  ).length;
  const admissionRate =
    enquiries.length > 0
      ? Math.round((admittedEnquiries / enquiries.length) * 100)
      : 0;
  const openEnquiries = enquiries.filter(
    (e) => e.status !== "admitted" && e.status !== "not_interested");
  const dueToday = openEnquiries.filter((e) => e.follow_up_date === today).length;
  const overdueCount = openEnquiries.filter(
    (e) => e.follow_up_date && e.follow_up_date < today).length;

  const visibleEnquiries = useMemo(() => {
    const q = enqSearch.trim().toLowerCase();
    const rank = (e: Enquiry) =>
      e.status === "admitted" || e.status === "not_interested" ? 2
      : e.follow_up_date && e.follow_up_date <= today ? 0 : 1;
    return enquiries
      .filter((e) => enqFilter === "all" || e.status === enqFilter)
      .filter((e) => !q || e.name.toLowerCase().includes(q) ||
        (e.mobile || "").includes(q))
      .sort((a, b) => rank(a) - rank(b) ||
        (a.follow_up_date || "9999").localeCompare(b.follow_up_date || "9999"));
  }, [enquiries, enqFilter, enqSearch, today]);

  const enqWhatsappText = (e: Enquiry) => {
    const batch = batches.find((b) => b.id === e.batch_id)?.name;
    return renderTemplate(
      settings,
      hi ? "enquiry_whatsapp_hi" : "enquiry_whatsapp_en",
      {
        name: e.name,
        // {batch} me batch ke saath jodne wale shabd bhi aate hain,
        // taaki batch na ho to vakya adhoora na lage.
        batch: batch ? (hi ? `${batch} के लिए ` : ` for ${batch}`) : "",
      }
    );
  };

  /* ---------------- Leave ---------------- */
  const myTeacher = teachers.find((t) => t.profile_id && t.profile_id === profile?.id);
  const myStaff = staff.find((s) => s.profile_id && s.profile_id === profile?.id);
  const myPersonValue = myTeacher ? `t:${myTeacher.id}` : myStaff ? `s:${myStaff.id}` : "";

  const leaveName = (lv: LeaveRequest) =>
    teachers.find((t) => t.id === lv.teacher_id)?.name ||
    staff.find((s) => s.id === lv.staff_id)?.name ||
    (lv.profile_id === profile?.id ? profile?.name : null) || "—";

  const pendingLeaves = leaves.filter((l) => l.status === "pending").length;
  const visibleLeaves = leaves.filter(
    (l) => leaveFilter === "all" || l.status === leaveFilter);

  const saveLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!leaveForm?.person || !leaveForm.from_date || !leaveForm.to_date) return;
    if (leaveForm.to_date < leaveForm.from_date) {
      toast(hi ? "अंतिम तिथि पहली तिथि से पहले नहीं हो सकती"
        : "End date cannot be before start date", { tone: "error" });
      return;
    }
    const [kind, personId] = leaveForm.person.split(":");
    const overlap = leaves.some((l) =>
      l.status !== "rejected" &&
      (kind === "t" ? l.teacher_id === personId : l.staff_id === personId) &&
      l.from_date <= leaveForm.to_date && l.to_date >= leaveForm.from_date);
    if (overlap && !window.confirm(hi
      ? "इसी समय का एक और अवकाश पहले से दर्ज है। फिर भी आवेदन करें?"
      : "A leave for the same dates already exists. Apply anyway?")) return;
    setSaving(true);
    try {
      const personProfileId = isManager
        ? (kind === "t"
            ? teachers.find((t) => t.id === personId)?.profile_id
            : staff.find((s) => s.id === personId)?.profile_id) || null
        : profile?.id;
      const { error } = await sb.from("leave_requests").insert({
        teacher_id: kind === "t" ? personId : null,
        staff_id: kind === "s" ? personId : null,
        profile_id: personProfileId,
        from_date: leaveForm.from_date,
        to_date: leaveForm.to_date,
        reason: leaveForm.reason.trim() || null,
        status: "pending",
      });
      if (error) throw error;
      toast(hi ? "अवकाश आवेदन भेज दिया गया" : "Leave application submitted",
        { tone: "success" });
      setLeaveForm(null);
      await load();
    } catch (err) {
      fail(err, hi ? "आवेदन नहीं भेजा जा सका" : "Failed to apply for leave");
    } finally {
      setSaving(false);
    }
  };

  const decideLeave = async (lv: LeaveRequest, status: "approved" | "rejected") => {
    const { data, error } = await sb.from("leave_requests").update({
      status, decided_by: profile?.id || null,
      decided_at: new Date().toISOString(),
    }).eq("id", lv.id).eq("status", "pending").select("id");
    if (error) return fail(error, "Failed");
    if (!data || data.length === 0) {
      toast(hi ? "यह अवकाश पहले से तय हो चुका है।" : "This leave was already decided.");
      load();
      return;
    }
    logActivity({ actor: profile, action: "update", tableName: "leave_requests",
      recordId: lv.id,
      description: `Leave ${status} for ${leaveName(lv)} (${lv.from_date} to ${lv.to_date})` });
    toast(hi
      ? (status === "approved" ? "अवकाश मंज़ूर किया गया" : "अवकाश नामंज़ूर किया गया")
      : `Leave ${status}`, { tone: "success" });
    load();
  };

  /* ---------------- Visitors ---------------- */
  const insideNow = visitors.filter(
    (v) => v.visit_date === today && !v.out_time).length;
  const visibleVisitors = useMemo(() => {
    const q = visitorSearch.trim().toLowerCase();
    return visitors
      .filter((v) => visitorScope === "all" || v.visit_date === today)
      .filter((v) => !q || v.name.toLowerCase().includes(q) ||
        (v.mobile || "").includes(q) ||
        (v.purpose || "").toLowerCase().includes(q));
  }, [visitors, visitorScope, visitorSearch, today]);

  const saveVisitor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!visitorForm?.name?.trim()) return;
    setSaving(true);
    try {
      const payload = {
        name: visitorForm.name.trim(),
        mobile: visitorForm.mobile?.trim() || null,
        purpose: visitorForm.purpose?.trim() || null,
        person_to_meet: visitorForm.person_to_meet?.trim() || null,
        visit_date: visitorForm.visit_date || today,
        in_time: visitorForm.in_time || null,
        out_time: visitorForm.out_time || null,
      };
      const { error } = visitorForm.id
        ? await sb.from("visitors").update(payload).eq("id", visitorForm.id)
        : await sb.from("visitors").insert(payload);
      if (error) throw error;
      toast(hi ? "आगंतुक दर्ज हो गया" : "Visitor saved", { tone: "success" });
      setVisitorForm(null);
      await load();
    } catch (err) {
      fail(err, hi ? "आगंतुक दर्ज नहीं हो सका" : "Failed to save visitor");
    } finally {
      setSaving(false);
    }
  };

  const checkOutVisitor = async (v: Visitor) => {
    const { error } = await sb.from("visitors")
      .update({ out_time: nowTime() }).eq("id", v.id);
    if (error) return fail(error, "Failed");
    load();
  };

  /* ---------------- Inventory ---------------- */
  const isLow = (i: InventoryItem) =>
    i.low_stock != null && Number(i.stock_qty) <= Number(i.low_stock);
  const lowCount = inventory.filter(isLow).length;
  const visibleInventory = useMemo(() => {
    const q = invSearch.trim().toLowerCase();
    return inventory
      .filter((i) => !lowOnly || isLow(i))
      .filter((i) => !q || i.name.toLowerCase().includes(q) ||
        (i.category || "").toLowerCase().includes(q));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inventory, invSearch, lowOnly]);

  const saveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!itemForm?.name?.trim()) return;
    setSaving(true);
    try {
      const base = {
        name: itemForm.name.trim(),
        category: itemForm.category?.trim() || null,
        unit: itemForm.unit?.trim() || null,
        low_stock: Number(itemForm.low_stock) || 0,
      };
      // Stock sirf moves se badle (trigger) — edit me stock_qty nahi chhedte.
      const { error } = itemForm.id
        ? await sb.from("inventory_items").update(base).eq("id", itemForm.id)
        : await sb.from("inventory_items").insert({
            ...base, stock_qty: Number(itemForm.stock_qty) || 0,
          });
      if (error) throw error;
      toast(hi ? "सामान सहेजा गया" : "Item saved", { tone: "success" });
      setItemForm(null);
      await load();
    } catch (err) {
      fail(err, hi ? "सामान सहेजा नहीं जा सका" : "Failed to save item");
    } finally {
      setSaving(false);
    }
  };

  const saveMove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!moveForm) return;
    const qty = Number(moveForm.qty);
    if (!qty || qty <= 0) {
      toast(hi ? "सही मात्रा लिखें" : "Enter a valid quantity", { tone: "error" });
      return;
    }
    if (moveForm.type === "out" && qty > Number(moveForm.item.stock_qty) &&
        !window.confirm(hi
          ? `स्टॉक में सिर्फ़ ${moveForm.item.stock_qty} है। फिर भी ${qty} निकालें? स्टॉक ऋण में चला जाएगा।`
          : `Only ${moveForm.item.stock_qty} in stock. Still take out ${qty}? Stock will go negative.`)) return;
    setSaving(true);
    try {
      const { error } = await sb.from("inventory_moves").insert({
        item_id: moveForm.item.id, type: moveForm.type, qty,
        note: moveForm.note.trim() || null,
        move_date: moveForm.move_date || today,
        created_by: profile?.id || null,
      });
      if (error) throw error;
      toast(hi ? "स्टॉक दर्ज हो गया" : "Stock updated", { tone: "success" });
      setMoveForm(null);
      await load();
    } catch (err) {
      fail(err, hi ? "स्टॉक दर्ज नहीं हो सका" : "Failed to update stock");
    } finally {
      setSaving(false);
    }
  };

  const iconBtn =
    "min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer";

  const tabs = [
    { id: "notices", label: L.notices, count: notices.filter((n) => n.active).length },
    ...(isManager
      ? [{ id: "enquiries", label: L.enquiries, count: openEnquiries.length }]
      : []),
    { id: "leave", label: L.leave, count: pendingLeaves },
    ...(isManager
      ? [
          { id: "visitors", label: L.visitors, count: insideNow },
          { id: "inventory", label: L.inventory, count: lowCount },
          {
            id: "smslinks",
            label: hi ? "SMS और लिंक" : "SMS & Links",
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <SegmentedTabs active={visibleTab} onChange={setTab} tabs={tabs} />
        {isManager && visibleTab === "notices" && (
          <Button size="sm" onClick={() =>
            setNoticeForm({ event_date: today, audience: "all", active: true })}>
            <Plus size={14} /> {L.newNotice}
          </Button>
        )}
        {isManager && visibleTab === "enquiries" && (
          <Button size="sm" onClick={() =>
            setEnqForm({ follow_up_date: today, status: "new" })}>
            <Plus size={14} /> {L.newEnq}
          </Button>
        )}
        {visibleTab === "leave" && (isManager || myPersonValue) && (
          <Button size="sm" onClick={() => setLeaveForm({
            person: isManager ? "" : myPersonValue,
            from_date: today, to_date: today, reason: "",
          })}>
            <Plus size={14} /> {L.applyLeave}
          </Button>
        )}
        {isManager && visibleTab === "visitors" && (
          <Button size="sm" onClick={() =>
            setVisitorForm({ visit_date: today, in_time: nowTime() })}>
            <Plus size={14} /> {L.newVisitor}
          </Button>
        )}
        {isManager && visibleTab === "inventory" && (
          <Button size="sm" onClick={() =>
            setItemForm({ stock_qty: 0, low_stock: 0 })}>
            <Plus size={14} /> {L.newItem}
          </Button>
        )}
      </div>

      {loadError && <ErrorBanner message={loadError} onRetry={load} />}

      {/* ---------- SMS & dashboard links (manager) ---------- */}
      {visibleTab === "smslinks" && isManager && <DashboardLinkPanel />}


      {/* ---------- Avakash / atirikt kaksha SMS (manager) ---------- */}
      {visibleTab === "notices" && isManager && (
        <Card>
          <SectionHeader
            title={hi ? "अवकाश / अतिरिक्त कक्षा SMS" : "Holiday / Extra Class SMS"}
            subtitle={
              hi
                ? "अभिभावकों को SMS जाएगा और सूचना पट्ट पर भी लग जाएगा। एक नंबर पर एक ही SMS जाएगा।"
                : "Parents get an SMS and it is also posted on the notice board. One SMS per number."
            }
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <Field label={hi ? "प्रकार" : "Type"}>
              <Select
                value={holiday.type}
                onChange={(e) =>
                  setHoliday({
                    ...holiday,
                    type: e.target.value as "holiday" | "extra",
                  })
                }
              >
                <option value="holiday">{hi ? "अवकाश" : "Holiday"}</option>
                <option value="extra">
                  {hi ? "अतिरिक्त कक्षा" : "Extra Class"}
                </option>
              </Select>
            </Field>
            <Field label={hi ? "किन्हें भेजें" : "Send To"}>
              <Select
                value={holiday.batch_id}
                onChange={(e) =>
                  setHoliday({ ...holiday, batch_id: e.target.value })
                }
              >
                <option value="all">
                  {hi ? "सभी बैच के अभिभावक" : "Parents of all batches"}
                </option>
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label={
                holiday.type === "holiday"
                  ? hi ? "अवकाश कब से" : "Holiday From"
                  : hi ? "कक्षा की तारीख़" : "Class Date"
              }
              required
            >
              <Input
                type="date"
                value={holiday.from_date}
                onChange={(e) =>
                  setHoliday({
                    ...holiday,
                    from_date: e.target.value,
                    to_date:
                      holiday.type === "holiday" &&
                      holiday.to_date < e.target.value
                        ? e.target.value
                        : holiday.to_date,
                  })
                }
              />
            </Field>
            {holiday.type === "holiday" ? (
              <Field label={hi ? "अवकाश कब तक" : "Holiday To"} required>
                <Input
                  type="date"
                  value={holiday.to_date}
                  min={holiday.from_date}
                  onChange={(e) =>
                    setHoliday({ ...holiday, to_date: e.target.value })
                  }
                />
              </Field>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <Field label={hi ? "आरंभ समय" : "Start Time"}>
                  <TimeSelect
                    hi={hi}
                    value={holiday.start_time}
                    onChange={(v) => setHoliday({ ...holiday, start_time: v })}
                    ariaLabel={hi ? "आरंभ समय" : "Start Time"}
                  />
                </Field>
                <Field label={hi ? "समाप्ति समय" : "End Time"}>
                  <TimeSelect
                    hi={hi}
                    value={holiday.end_time}
                    onChange={(v) => setHoliday({ ...holiday, end_time: v })}
                    ariaLabel={hi ? "समाप्ति समय" : "End Time"}
                  />
                </Field>
              </div>
            )}
          </div>
          <div className="mt-3">
            <Field label={hi ? "ख़ास बात (चाहें तो)" : "Special Note (optional)"}>
              <Input
                value={holiday.note}
                onChange={(e) =>
                  setHoliday({ ...holiday, note: e.target.value })
                }
                placeholder={
                  hi
                    ? "जैसे — सोमवार से कक्षाएँ सामान्य समय पर होंगी।"
                    : "e.g. Classes will run at the usual time from Monday."
                }
              />
            </Field>
          </div>
          <div className="mt-3 rounded-xl bg-slate-50 dark:bg-[#0D1626] border border-slate-200 dark:border-[#1F2F47] px-3.5 py-3">
            <div className="text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
              {hi ? "SMS इस प्रकार जाएगा:" : "The SMS will read:"}
            </div>
            <p className="text-sm text-slate-900 dark:text-white">
              {holidayMessage()}
            </p>
            <p className="text-xs text-slate-500 mt-1.5 tabular-nums">
              {hi
                ? `${holidayRecipients.length} नंबरों पर जाएगा (भाई-बहन हों तो भी एक ही SMS)।`
                : `Will go to ${holidayRecipients.length} number(s) (siblings still get one SMS).`}
            </p>
          </div>
          <div className="mt-3">
            <Button
              size="sm"
              disabled={holidaySending || holidayRecipients.length === 0}
              onClick={sendHolidaySms}
            >
              <Send size={14} />{" "}
              {holidaySending
                ? hi ? "भेजा जा रहा है…" : "Sending…"
                : hi ? "SMS भेजिए और सूचना लगाइए" : "Send SMS and Post Notice"}
            </Button>
          </div>
        </Card>
      )}

      {/* ---------- Notices ---------- */}
      {visibleTab === "notices" && (
        <Card>
          <SectionHeader title={L.noticeBoard}
            action={isManager ? (
              <label className="flex items-center gap-1.5 text-xs text-slate-500 cursor-pointer">
                <input type="checkbox" checked={showInactive}
                  onChange={(e) => setShowInactive(e.target.checked)} />
                {L.showInactive}
              </label>
            ) : undefined} />
          {sortedNotices.length === 0 ? (
            <EmptyState icon={<Megaphone size={20} />} title={L.noNotices} />
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
              {sortedNotices.map((n) => (
                <div key={n.id} className="py-3.5 first:pt-0 last:pb-0">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      {n.title}{" "}
                      {n.active && (n.event_date || "") >= today && (
                        <StatusText tone="gold">{L.upcoming}</StatusText>
                      )}{" "}
                      {!n.active && <StatusText tone="neutral">{L.inactive}</StatusText>}
                    </h3>
                    <span className="text-xs text-slate-500 tabular-nums shrink-0">
                      {formatDate(n.event_date, lang)}
                    </span>
                  </div>
                  {n.body && (
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed whitespace-pre-line">
                      {n.body}
                    </p>
                  )}
                  <div className="flex items-center gap-1 mt-1.5">
                    <span className="text-[11px] text-slate-400 mr-1">
                      {audienceLabel(n.audience)}
                    </span>
                    <a className={iconBtn} title={L.share} target="_blank" rel="noreferrer"
                      href={`https://wa.me/?text=${encodeURIComponent(
                        `${n.title}${n.body ? `\n${n.body}` : ""}\n${formatDate(n.event_date, lang)} — ${hi ? "तथागत PSC Academy" : "Tathagata PSC Academy"}`)}`}>
                      <MessageCircle size={15} className="text-emerald-600" />
                    </a>
                    {isManager && (
                      <>
                        <button type="button" className={iconBtn} title={L.edit}
                          onClick={() => setNoticeForm({ ...n })}>
                          <Pencil size={15} />
                        </button>
                        <Button size="sm" variant="ghost"
                          onClick={() => toggleNoticeActive(n)}>
                          {n.active ? L.deactivate : L.reactivate}
                        </Button>
                        <button type="button" className={iconBtn} title={L.delete}
                          onClick={() => softDelete("notices", n.id, n.title)}>
                          <Trash2 size={15} className="text-rose-600" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* ---------- Enquiries ---------- */}
      {visibleTab === "enquiries" && isManager && (
        <Card>
          <SectionHeader title={L.enqTitle}
            subtitle={`${dueToday} ${L.dueToday} · ${overdueCount} ${L.overdue} · ${
              hi
                ? `प्रवेश दर ${admissionRate}% (${enquiries.length} पूछताछ में से ${admittedEnquiries} का प्रवेश)`
                : `Admission rate ${admissionRate}% (${admittedEnquiries} of ${enquiries.length} enquiries admitted)`
            }`} />
          <div className="flex flex-col sm:flex-row gap-2 mb-3">
            <SegmentedTabs active={enqFilter} onChange={setEnqFilter}
              tabs={[
                { id: "all", label: L.all, count: enquiries.length },
                ...ENQ_STATUSES.map((s) => ({
                  id: s, label: L.enqStatus[s],
                  count: enquiries.filter((e) => e.status === s).length,
                })),
              ]} />
            <SegmentedTabs
              active={enqView}
              onChange={(id) => setEnqView(id as "list" | "board")}
              tabs={[
                { id: "list", label: hi ? "सूची" : "List" },
                { id: "board", label: hi ? "बोर्ड" : "Board" },
              ]}
            />
            <div className="relative sm:ml-auto sm:w-56">
              <Search size={15}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              <Input value={enqSearch} onChange={(e) => setEnqSearch(e.target.value)}
                placeholder={L.search} className="pl-9" />
            </div>
          </div>
          {enqView === "board" ? (
            <div className="flex flex-col md:flex-row gap-3 md:overflow-x-auto pb-2">
              {ENQ_STATUSES.map((status, colIdx) => {
                const q = enqSearch.trim().toLowerCase();
                const col = enquiries
                  .filter((e) => e.status === status)
                  .filter(
                    (e) =>
                      !q ||
                      e.name.toLowerCase().includes(q) ||
                      (e.mobile || "").includes(q)
                  )
                  .sort((a, b) =>
                    (a.follow_up_date || "9999").localeCompare(
                      b.follow_up_date || "9999"
                    )
                  );
                return (
                  <div
                    key={status}
                    className="w-full md:w-64 md:shrink-0 rounded-xl border border-slate-200 dark:border-[#1F2F47] bg-slate-50 dark:bg-[#0D1626] p-2.5"
                  >
                    <div className="flex items-center justify-between px-1 pb-2">
                      <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                        {L.enqStatus[status]}
                      </span>
                      <span className="text-xs text-slate-500 tabular-nums">
                        {col.length}
                      </span>
                    </div>
                    <div className="space-y-2">
                      {col.length === 0 ? (
                        <p className="text-xs text-slate-400 px-1 py-2">
                          {hi ? "कोई नहीं" : "None"}
                        </p>
                      ) : (
                        col.map((e) => {
                          const open =
                            e.status !== "admitted" &&
                            e.status !== "not_interested";
                          const due =
                            open &&
                            e.follow_up_date &&
                            e.follow_up_date <= today;
                          return (
                            <div
                              key={e.id}
                              className="rounded-lg bg-white dark:bg-[#101B2E] border border-slate-200 dark:border-[#1F2F47] p-2.5"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <span className="text-sm font-medium min-w-0">
                                  {e.name}
                                </span>
                                {due && (
                                  <StatusText
                                    tone={
                                      e.follow_up_date! < today
                                        ? "danger"
                                        : "warning"
                                    }
                                  >
                                    {e.follow_up_date! < today
                                      ? L.overdue
                                      : L.todayOnly}
                                  </StatusText>
                                )}
                              </div>
                              <div className="text-xs text-slate-500 tabular-nums mt-0.5">
                                {[
                                  e.mobile,
                                  batches.find((b) => b.id === e.batch_id)
                                    ?.name,
                                  e.follow_up_date
                                    ? `${hi ? "संपर्क" : "Follow-up"} ${formatDate(e.follow_up_date, lang)}`
                                    : "",
                                ]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </div>
                              {e.note && (
                                <div className="text-xs text-slate-500 mt-0.5">
                                  {e.note}
                                </div>
                              )}
                              <div className="flex items-center gap-1 mt-2 flex-wrap">
                                <button
                                  type="button"
                                  className={iconBtn}
                                  title={hi ? "पिछली स्थिति" : "Previous stage"}
                                  disabled={colIdx === 0}
                                  onClick={() =>
                                    setEnquiryStatus(
                                      e,
                                      ENQ_STATUSES[colIdx - 1]
                                    )
                                  }
                                >
                                  <ChevronLeft size={15} />
                                </button>
                                <button
                                  type="button"
                                  className={iconBtn}
                                  title={hi ? "अगली स्थिति" : "Next stage"}
                                  disabled={colIdx >= ENQ_STATUSES.length - 1}
                                  onClick={() =>
                                    setEnquiryStatus(
                                      e,
                                      ENQ_STATUSES[colIdx + 1]
                                    )
                                  }
                                >
                                  <ChevronRight size={15} />
                                </button>
                                {e.mobile && (
                                  <>
                                    <a
                                      className={iconBtn}
                                      title="WhatsApp"
                                      target="_blank"
                                      rel="noreferrer"
                                      href={whatsappUrl(
                                        e.mobile,
                                        enqWhatsappText(e)
                                      )}
                                    >
                                      <MessageCircle
                                        size={15}
                                        className="text-emerald-600"
                                      />
                                    </a>
                                    <a
                                      className={iconBtn}
                                      title={hi ? "कॉल" : "Call"}
                                      href={`tel:${e.mobile}`}
                                    >
                                      <Phone size={15} />
                                    </a>
                                  </>
                                )}
                                <button
                                  type="button"
                                  className={iconBtn}
                                  title={L.edit}
                                  onClick={() => setEnqForm({ ...e })}
                                >
                                  <Pencil size={15} />
                                </button>
                                {open && !e.student_id && (
                                  <Button
                                    size="sm"
                                    variant="secondary"
                                    onClick={() => convertToStudent(e)}
                                  >
                                    {L.admit}
                                  </Button>
                                )}
                                <button
                                  type="button"
                                  className={iconBtn}
                                  title={L.delete}
                                  onClick={() =>
                                    softDelete("enquiries", e.id, e.name)
                                  }
                                >
                                  <Trash2 size={15} className="text-rose-600" />
                                </button>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : visibleEnquiries.length === 0 ? (
            <EmptyState icon={<UserPlus size={20} />} title={L.noEnq} />
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
              {visibleEnquiries.map((e) => {
                const open = e.status !== "admitted" && e.status !== "not_interested";
                const due = open && e.follow_up_date && e.follow_up_date <= today;
                return (
                  <div key={e.id}
                    className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-medium">{e.name}</span>
                        {due && (
                          <StatusText tone={e.follow_up_date! < today ? "danger" : "warning"}>
                            {e.follow_up_date! < today ? L.overdue : L.todayOnly}
                          </StatusText>
                        )}
                      </div>
                      <div className="text-xs text-slate-500 tabular-nums">
                        {[e.mobile,
                          batches.find((b) => b.id === e.batch_id)?.name,
                          e.follow_up_date
                            ? `${hi ? "संपर्क" : "Follow-up"} ${formatDate(e.follow_up_date, lang)}`
                            : ""].filter(Boolean).join(" · ")}
                      </div>
                      {e.note && (
                        <div className="text-xs text-slate-500 mt-0.5">{e.note}</div>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                      <div className="w-36">
                        <Select value={e.status} aria-label={L.status}
                          onChange={(ev) => setEnquiryStatus(e, ev.target.value)}>
                          {ENQ_STATUSES.map((s) => (
                            <option key={s} value={s}>{L.enqStatus[s]}</option>
                          ))}
                        </Select>
                      </div>
                      {e.mobile && (
                        <>
                          <a className={iconBtn} title="WhatsApp" target="_blank"
                            rel="noreferrer"
                            href={whatsappUrl(e.mobile, enqWhatsappText(e))}>
                            <MessageCircle size={15} className="text-emerald-600" />
                          </a>
                          <a className={iconBtn} title={hi ? "कॉल" : "Call"}
                            href={`tel:${e.mobile}`}>
                            <Phone size={15} />
                          </a>
                        </>
                      )}
                      <button type="button" className={iconBtn} title={L.edit}
                        onClick={() => setEnqForm({ ...e })}>
                        <Pencil size={15} />
                      </button>
                      {open && !e.student_id && (
                        <Button size="sm" variant="secondary"
                          onClick={() => convertToStudent(e)}>
                          {L.admit}
                        </Button>
                      )}
                      <button type="button" className={iconBtn} title={L.delete}
                        onClick={() => softDelete("enquiries", e.id, e.name)}>
                        <Trash2 size={15} className="text-rose-600" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      )}

      {/* ---------- Leave ---------- */}
      {visibleTab === "leave" && (
        <Card>
          <SectionHeader title={L.leaveTitle}
            subtitle={pendingLeaves
              ? `${pendingLeaves} ${L.leaveStatus.pending}` : undefined} />
          {!isManager && !myPersonValue && (
            <p className="text-sm text-amber-700 dark:text-amber-400 mb-3">
              {L.noSelfRecord}
            </p>
          )}
          <div className="mb-3">
            <SegmentedTabs active={leaveFilter} onChange={setLeaveFilter}
              tabs={[
                { id: "all", label: L.all, count: leaves.length },
                ...["pending", "approved", "rejected"].map((s) => ({
                  id: s, label: L.leaveStatus[s],
                  count: leaves.filter((l) => l.status === s).length,
                })),
              ]} />
          </div>
          {visibleLeaves.length === 0 ? (
            <EmptyState icon={<CalendarOff size={20} />} title={L.noLeave} />
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
              {visibleLeaves.map((lv) => (
                <div key={lv.id}
                  className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-medium">{leaveName(lv)}</span>
                      <StatusText tone={
                        lv.status === "approved" ? "success"
                        : lv.status === "rejected" ? "danger" : "warning"}>
                        {L.leaveStatus[lv.status] || lv.status}
                      </StatusText>
                    </div>
                    <div className="text-xs text-slate-500 tabular-nums">
                      {formatDate(lv.from_date, lang)} – {formatDate(lv.to_date, lang)}
                      {" · "}{dayCount(lv.from_date, lv.to_date)} {L.days}
                      {lv.reason ? ` · ${lv.reason}` : ""}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {isManager && lv.status === "pending" && (
                      <>
                        <Button size="sm" onClick={() => decideLeave(lv, "approved")}>
                          <Check size={14} /> {L.approve}
                        </Button>
                        <Button size="sm" variant="danger"
                          onClick={() => decideLeave(lv, "rejected")}>
                          <X size={14} /> {L.reject}
                        </Button>
                      </>
                    )}
                    {!isManager && lv.status === "pending" &&
                      lv.profile_id === profile?.id && (
                        <Button size="sm" variant="secondary"
                          onClick={() => softDelete("leave_requests", lv.id,
                            hi ? "अवकाश आवेदन" : "Leave application")}>
                          {L.cancelReq}
                        </Button>
                      )}
                    {isManager && (
                      <button type="button" className={iconBtn} title={L.delete}
                        onClick={() => softDelete("leave_requests", lv.id,
                          `${leaveName(lv)} — ${L.leave}`)}>
                        <Trash2 size={15} className="text-rose-600" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* ---------- Visitors ---------- */}
      {visibleTab === "visitors" && isManager && (
        <Card>
          <SectionHeader title={L.visitorTitle}
            subtitle={`${insideNow} ${L.insideNow}`} />
          <div className="flex flex-col sm:flex-row gap-2 mb-3">
            <SegmentedTabs active={visitorScope}
              onChange={(v) => setVisitorScope(v as "today" | "all")}
              tabs={[
                { id: "today", label: L.todayOnly,
                  count: visitors.filter((v) => v.visit_date === today).length },
                { id: "all", label: L.all, count: visitors.length },
              ]} />
            <SegmentedTabs
              active={enqView}
              onChange={(id) => setEnqView(id as "list" | "board")}
              tabs={[
                { id: "list", label: hi ? "सूची" : "List" },
                { id: "board", label: hi ? "बोर्ड" : "Board" },
              ]}
            />
            <div className="relative sm:ml-auto sm:w-56">
              <Search size={15}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              <Input value={visitorSearch}
                onChange={(e) => setVisitorSearch(e.target.value)}
                placeholder={L.search} className="pl-9" />
            </div>
          </div>
          {visibleVisitors.length === 0 ? (
            <EmptyState icon={<DoorOpen size={20} />} title={L.noVisitors} />
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
              {visibleVisitors.map((v) => (
                <div key={v.id}
                  className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-medium">{v.name}</span>
                      {v.visit_date === today && !v.out_time && (
                        <StatusText tone="success">{L.insideNow}</StatusText>
                      )}
                    </div>
                    <div className="text-xs text-slate-500 tabular-nums">
                      {[formatDate(v.visit_date, lang),
                        v.in_time ? `${fmtTime(v.in_time)}${v.out_time ? `–${fmtTime(v.out_time)}` : ""}` : "",
                        v.mobile, v.purpose,
                        v.person_to_meet
                          ? `${hi ? "मिलना है" : "To meet"}: ${v.person_to_meet}` : "",
                      ].filter(Boolean).join(" · ")}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {!v.out_time && (
                      <Button size="sm" variant="secondary"
                        onClick={() => checkOutVisitor(v)}>
                        {L.checkOut}
                      </Button>
                    )}
                    {v.mobile && (
                      <a className={iconBtn} title={hi ? "कॉल" : "Call"}
                        href={`tel:${v.mobile}`}>
                        <Phone size={15} />
                      </a>
                    )}
                    <button type="button" className={iconBtn} title={L.edit}
                      onClick={() => setVisitorForm({
                        ...v, in_time: fmtTime(v.in_time), out_time: fmtTime(v.out_time),
                      })}>
                      <Pencil size={15} />
                    </button>
                    <button type="button" className={iconBtn} title={L.delete}
                      onClick={() => softDelete("visitors", v.id, v.name)}>
                      <Trash2 size={15} className="text-rose-600" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* ---------- Inventory ---------- */}
      {visibleTab === "inventory" && isManager && (
        <Card>
          <SectionHeader title={L.invTitle}
            subtitle={lowCount
              ? `${lowCount} ${hi ? "सामान का स्टॉक कम है" : "items low on stock"}`
              : undefined} />
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 mb-3">
            <div className="relative sm:w-56">
              <Search size={15}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              <Input value={invSearch} onChange={(e) => setInvSearch(e.target.value)}
                placeholder={L.search} className="pl-9" />
            </div>
            <label className="flex items-center gap-1.5 text-xs text-slate-500 cursor-pointer">
              <input type="checkbox" checked={lowOnly}
                onChange={(e) => setLowOnly(e.target.checked)} />
              {L.lowOnly}
            </label>
          </div>
          {visibleInventory.length === 0 ? (
            <EmptyState icon={<Package size={20} />} title={L.noItems} />
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
              {visibleInventory.map((i) => (
                <div key={i.id} className="py-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-medium">{i.name}</div>
                      <div className="text-xs text-slate-500">
                        {i.category || (hi ? "सामान्य" : "General")}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                      <StatusText tone={isLow(i) ? "danger" : "success"}>
                        {Number(i.stock_qty)} {i.unit || "pcs"}
                        {isLow(i) ? ` · ${L.low}` : ""}
                      </StatusText>
                      <Button size="sm" variant="secondary" onClick={() =>
                        setMoveForm({ item: i, type: "in", qty: "",
                          note: "", move_date: today })}>
                        <ArrowDownToLine size={14} /> {L.stockIn}
                      </Button>
                      <Button size="sm" variant="secondary" onClick={() =>
                        setMoveForm({ item: i, type: "out", qty: "",
                          note: "", move_date: today })}>
                        <ArrowUpFromLine size={14} /> {L.stockOut}
                      </Button>
                      <button type="button" className={iconBtn} title={L.history}
                        onClick={() =>
                          setHistoryItemId(historyItemId === i.id ? null : i.id)}>
                        <History size={15} />
                      </button>
                      <button type="button" className={iconBtn} title={L.edit}
                        onClick={() => setItemForm({ ...i })}>
                        <Pencil size={15} />
                      </button>
                      <button type="button" className={iconBtn} title={L.delete}
                        onClick={() => softDelete("inventory_items", i.id, i.name)}>
                        <Trash2 size={15} className="text-rose-600" />
                      </button>
                    </div>
                  </div>
                  {historyItemId === i.id && (
                    <div className="mt-2 ml-1 border-l-2 border-slate-100 dark:border-[#1A2940] pl-3 space-y-1">
                      {moves.filter((m) => m.item_id === i.id).length === 0 ? (
                        <p className="text-xs text-slate-500">{L.noMoves}</p>
                      ) : moves.filter((m) => m.item_id === i.id).map((m) => (
                        <div key={m.id}
                          className="flex items-center justify-between gap-2 text-xs">
                          <span className="text-slate-500 tabular-nums">
                            {formatDate(m.move_date, lang)}
                            {m.note ? ` · ${m.note}` : ""}
                          </span>
                          <span className="flex items-center gap-1.5">
                            <StatusText tone={m.type === "in" ? "success" : "warning"}>
                              {m.type === "in" ? "+" : "−"}{Number(m.qty)}{" "}
                              {i.unit || "pcs"}
                            </StatusText>
                            <button type="button" className={iconBtn} title={L.delete}
                              onClick={() => softDelete("inventory_moves", m.id,
                                `${i.name} ${m.type === "in" ? L.stockIn : L.stockOut}`)}>
                              <Trash2 size={13} className="text-rose-600" />
                            </button>
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {loading && (
        <p className="text-xs text-slate-500">{hi ? "लोड हो रहा है..." : "Loading..."}</p>
      )}

      {/* ---------- Sheets ---------- */}
      <Sheet open={!!noticeForm} onClose={() => setNoticeForm(null)}
        title={noticeForm?.id ? L.editNotice : L.newNotice} size="sm"
        footer={<Button type="submit" form="notice-form" disabled={saving}>
          {saving ? L.saving : L.publish}</Button>}>
        {noticeForm && (
          <form id="notice-form" onSubmit={saveNotice} className="space-y-3.5">
            <Field label={L.title} required>
              <Input required value={noticeForm.title || ""}
                onChange={(e) => setNoticeForm({ ...noticeForm, title: e.target.value })} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label={L.date}>
                <Input type="date" value={noticeForm.event_date || today}
                  onChange={(e) => setNoticeForm({ ...noticeForm, event_date: e.target.value })} />
              </Field>
              <Field label={L.audience}>
                <Select value={noticeForm.audience || "all"}
                  onChange={(e) => setNoticeForm({ ...noticeForm, audience: e.target.value })}>
                  <option value="all">{L.audAll}</option>
                  <option value="students">{L.audStudents}</option>
                  <option value="teachers">{L.audTeachers}</option>
                  <option value="staff">{L.audStaff}</option>
                </Select>
              </Field>
            </div>
            <Field label={L.details}>
              <Textarea value={noticeForm.body || ""}
                onChange={(e) => setNoticeForm({ ...noticeForm, body: e.target.value })} />
            </Field>
          </form>
        )}
      </Sheet>

      <Sheet open={!!enqForm} onClose={() => setEnqForm(null)}
        title={enqForm?.id ? L.editEnq : L.newEnq} size="sm"
        footer={<Button type="submit" form="enq-form" disabled={saving}>
          {saving ? L.saving : L.save}</Button>}>
        {enqForm && (
          <form id="enq-form" onSubmit={saveEnquiry} className="space-y-3.5">
            <Field label={L.name} required>
              <Input required value={enqForm.name || ""}
                onChange={(e) => setEnqForm({ ...enqForm, name: e.target.value })} />
            </Field>
            <Field label={L.mobile}>
              <Input type="tel" inputMode="tel" value={enqForm.mobile || ""}
                onChange={(e) => setEnqForm({ ...enqForm, mobile: e.target.value })} />
            </Field>
            <Field label={L.batchInterest}>
              <Select value={enqForm.batch_id || ""}
                onChange={(e) => setEnqForm({ ...enqForm, batch_id: e.target.value })}>
                <option value="">{L.notDecided}</option>
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </Select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label={L.followUp}>
                <Input type="date" value={enqForm.follow_up_date || today}
                  onChange={(e) => setEnqForm({ ...enqForm, follow_up_date: e.target.value })} />
              </Field>
              <Field label={L.status}>
                <Select value={enqForm.status || "new"}
                  onChange={(e) => setEnqForm({ ...enqForm, status: e.target.value })}>
                  {ENQ_STATUSES.map((s) => (
                    <option key={s} value={s}>{L.enqStatus[s]}</option>
                  ))}
                </Select>
              </Field>
            </div>
            <Field label={L.note}>
              <Textarea value={enqForm.note || ""}
                onChange={(e) => setEnqForm({ ...enqForm, note: e.target.value })} />
            </Field>
          </form>
        )}
      </Sheet>

      <Sheet open={!!leaveForm} onClose={() => setLeaveForm(null)}
        title={L.applyLeave} size="sm"
        footer={<Button type="submit" form="leave-form" disabled={saving}>
          {saving ? L.saving : L.save}</Button>}>
        {leaveForm && (
          <form id="leave-form" onSubmit={saveLeave} className="space-y-3.5">
            {isManager ? (
              <Field label={L.person} required>
                <Select required value={leaveForm.person}
                  onChange={(e) => setLeaveForm({ ...leaveForm, person: e.target.value })}>
                  <option value="">{hi ? "चुनें" : "Select"}</option>
                  {teachers.filter((t) => t.active).map((t) => (
                    <option key={t.id} value={`t:${t.id}`}>
                      {t.name} ({L.audTeachers})
                    </option>
                  ))}
                  {staff.filter((s) => s.active).map((s) => (
                    <option key={s.id} value={`s:${s.id}`}>
                      {s.name} ({s.post || L.audStaff})
                    </option>
                  ))}
                </Select>
              </Field>
            ) : (
              <p className="text-sm text-slate-600 dark:text-slate-300">
                {myTeacher?.name || myStaff?.name || profile?.name}
              </p>
            )}
            <div className="grid grid-cols-2 gap-3">
              <Field label={L.fromDate} required>
                <Input type="date" required value={leaveForm.from_date}
                  onChange={(e) => setLeaveForm({
                    ...leaveForm, from_date: e.target.value,
                    to_date: leaveForm.to_date < e.target.value
                      ? e.target.value : leaveForm.to_date,
                  })} />
              </Field>
              <Field label={L.toDate} required>
                <Input type="date" required value={leaveForm.to_date}
                  min={leaveForm.from_date}
                  onChange={(e) => setLeaveForm({ ...leaveForm, to_date: e.target.value })} />
              </Field>
            </div>
            <p className="text-xs text-slate-500 tabular-nums">
              {dayCount(leaveForm.from_date, leaveForm.to_date)} {L.days}
            </p>
            <Field label={L.reason}>
              <Textarea value={leaveForm.reason}
                onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })} />
            </Field>
          </form>
        )}
      </Sheet>

      <Sheet open={!!visitorForm} onClose={() => setVisitorForm(null)}
        title={visitorForm?.id ? L.editVisitor : L.newVisitor} size="sm"
        footer={<Button type="submit" form="visitor-form" disabled={saving}>
          {saving ? L.saving : L.save}</Button>}>
        {visitorForm && (
          <form id="visitor-form" onSubmit={saveVisitor} className="space-y-3.5">
            <Field label={L.name} required>
              <Input required value={visitorForm.name || ""}
                onChange={(e) => setVisitorForm({ ...visitorForm, name: e.target.value })} />
            </Field>
            <Field label={L.mobile}>
              <Input type="tel" inputMode="tel" value={visitorForm.mobile || ""}
                onChange={(e) => setVisitorForm({ ...visitorForm, mobile: e.target.value })} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label={L.purpose}>
                <Input value={visitorForm.purpose || ""}
                  onChange={(e) => setVisitorForm({ ...visitorForm, purpose: e.target.value })} />
              </Field>
              <Field label={L.personToMeet}>
                <Input value={visitorForm.person_to_meet || ""}
                  onChange={(e) => setVisitorForm({ ...visitorForm, person_to_meet: e.target.value })} />
              </Field>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Field label={L.date}>
                <Input type="date" value={visitorForm.visit_date || today}
                  onChange={(e) => setVisitorForm({ ...visitorForm, visit_date: e.target.value })} />
              </Field>
              <Field label={L.inTime}>
                <TimeSelect hi={hi} value={visitorForm.in_time || ""} onChange={(v) => setVisitorForm({ ...visitorForm, in_time: v })} ariaLabel={L.inTime} />
              </Field>
              <Field label={L.outTime}>
                <TimeSelect hi={hi} value={visitorForm.out_time || ""} onChange={(v) => setVisitorForm({ ...visitorForm, out_time: v })} ariaLabel={L.outTime} />
              </Field>
            </div>
          </form>
        )}
      </Sheet>

      <Sheet open={!!itemForm} onClose={() => setItemForm(null)}
        title={itemForm?.id ? L.editItem : L.newItem} size="sm"
        footer={<Button type="submit" form="item-form" disabled={saving}>
          {saving ? L.saving : L.save}</Button>}>
        {itemForm && (
          <form id="item-form" onSubmit={saveItem} className="space-y-3.5">
            <Field label={L.name} required>
              <Input required value={itemForm.name || ""}
                onChange={(e) => setItemForm({ ...itemForm, name: e.target.value })} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label={L.category}>
                <Input value={itemForm.category || ""}
                  onChange={(e) => setItemForm({ ...itemForm, category: e.target.value })} />
              </Field>
              <Field label={L.unit}>
                <Input value={itemForm.unit || ""}
                  onChange={(e) => setItemForm({ ...itemForm, unit: e.target.value })} />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {!itemForm.id && (
                <Field label={L.openingStock}>
                  <Input type="number" min="0" step="any"
                    value={itemForm.stock_qty ?? 0}
                    onChange={(e) => setItemForm({
                      ...itemForm, stock_qty: Number(e.target.value) })} />
                </Field>
              )}
              <Field label={L.lowAt}>
                <Input type="number" min="0" step="any"
                  value={itemForm.low_stock ?? 0}
                  onChange={(e) => setItemForm({
                    ...itemForm, low_stock: Number(e.target.value) })} />
              </Field>
            </div>
          </form>
        )}
      </Sheet>

      <Sheet open={!!moveForm} onClose={() => setMoveForm(null)}
        title={moveForm
          ? `${moveForm.type === "in" ? L.stockIn : L.stockOut} — ${moveForm.item.name}`
          : ""} size="sm"
        footer={<Button type="submit" form="move-form" disabled={saving}>
          {saving ? L.saving : L.save}</Button>}>
        {moveForm && (
          <form id="move-form" onSubmit={saveMove} className="space-y-3.5">
            <p className="text-xs text-slate-500 tabular-nums">
              {hi ? "अभी स्टॉक" : "Current stock"}:{" "}
              {Number(moveForm.item.stock_qty)} {moveForm.item.unit || "pcs"}
            </p>
            <div className="grid grid-cols-2 gap-3">
              <Field label={`${L.qty} (${moveForm.item.unit || "pcs"})`} required>
                <Input type="number" min="0" step="any" required autoFocus
                  value={moveForm.qty}
                  onChange={(e) => setMoveForm({ ...moveForm, qty: e.target.value })} />
              </Field>
              <Field label={L.date}>
                <Input type="date" value={moveForm.move_date}
                  onChange={(e) => setMoveForm({ ...moveForm, move_date: e.target.value })} />
              </Field>
            </div>
            <Field label={L.note}>
              <Textarea value={moveForm.note}
                onChange={(e) => setMoveForm({ ...moveForm, note: e.target.value })} />
            </Field>
          </form>
        )}
      </Sheet>
    </div>
  );
};
export default OperationsView;
