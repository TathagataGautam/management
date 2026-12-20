import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Download,
  Upload,
  Shield,
  History,
  Image as ImageIcon,
  CheckCircle2,
  Database,
  Cake,
  MessageSquareText,
  Link2Off,
  RefreshCw,
  TriangleAlert,
  Undo2,
  Redo2,
  Trash2,
} from "lucide-react";
import { sb } from "../lib/supabase";
import { useAppData } from "../lib/appContext";
import { useI18n } from "../lib/i18n";
import {
  compressImage,
  downloadBlob,
  downloadFile,
  formatDate,
  parseCSV,
  todayISO,
  toCSV,
} from "../lib/utils";
import type { ActivityLog, Profile, Role } from "../lib/types";
import {
  checkRedo,
  checkUndo,
  checkUndoCreate,
  redoActivity,
  redoBlockLabel,
  undoActivity,
  undoBlockLabel,
  undoCreate,
} from "../lib/undo";
import { logActivity } from "../lib/activity";
import { invalidateCache } from "../lib/cache";
import {
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  SectionHeader,
  SegmentedTabs,
  Select,
  StatusText,
  Textarea,
  useToast,
} from "../components/ui/Primitives";
import { UpiSettingsSection } from "./UpiSettingsSection";
import { AdminMfa } from "../components/AdminMfa";
import { LoginsPanel, TermsPanel } from "../components/port/SettingsExtras";
import { buildXlsx, parseXlsx, rowsToSheet } from "../lib/xlsx";
import { ACADEMY_INFO } from "../lib/utils";
import {
  AUTO_SMS_KEY,
  isAndroidApp,
  runPendingSms,
  sendSmsOneTap,
  sendSmsViaApp,
} from "../lib/smsBridge";

// Janmadin SMS template app_settings.birthday_sms_template me save hota
// hai; Dashboard par button dabane par hi SMS queue me jata hai
// (automatic nahi). {naam} ki jagah poora naam, jaise likha hai.
const DEFAULT_BIRTHDAY_TEMPLATE =
  "प्रिय {naam}, जन्मदिन की हार्दिक शुभकामनाएँ! -तथागत PSC Academy";
const SMS_CHAR_LIMIT = 70; // ek Unicode SMS = 70 akshar
const BIRTHDAY_PREVIEW_NAME = "आरव कुमार";

// Auto SMS ki koi server (app_settings) setting code me nahi hai;
// purane system me ye setting usi phone/browser me rehti thi, isliye
// yahan bhi localStorage me hai (kunji smsBridge se aati hai).
// Android app me pending SMS SIM se apne aap jate hain jab ye tick
// chalu ho; browser me neeche ki suchi se ek tap me bheje ja sakte
// hain.

// Backup me code ki saari tables (restore ke FK kram me), lekin
// sms_queue aur parent_links kabhi nahi — unme mobile number,
// sandesh aur link ke hash hote hain. families code me seedha
// from() se nahi aati, par students.family_id usi se juda hai,
// isliye schema.sql se lekar shaamil ki gayi hai, warna restore
// me family wale student ruk jayenge.
const BACKUP_TABLES = [
  "sessions",
  "batches",
  "profiles",
  "profile_batches",
  "profile_rights",
  "families",
  "students",
  "teachers",
  "staff",
  // Niji jaankari (vetan/bank/ID) — prati sirf Admin banata hai,
  // isliye ye bhi shaamil hai, warna restore me vetan kho jayega.
  "teacher_private",
  "staff_private",
  "fee_heads",
  "student_gaps",
  "student_batch_changes",
  "student_behaviour_notes",
  "attendance",
  "teacher_attendance",
  "staff_attendance",
  "leave_requests",
  "online_payment_requests",
  "fees_payments",
  "fee_installments",
  // Advance ledger staff_payments se pehle (advance_id ka FK)
  "employee_advances",
  "staff_payments",
  "payroll_heads",
  "library_settings",
  "library_members",
  "books",
  "book_issues",
  "library_payments",
  "income_entries",
  "recurring_expenses",
  "expenses",
  "notices",
  "enquiries",
  "visitors",
  "inventory_items",
  "inventory_moves",
  "tests",
  "test_marks",
  "exam_sheets",
  "timetable",
  "app_settings",
  "activity_log",
];
const BACKUP_EXCLUDED_TABLES = ["sms_queue", "parent_links"];
// Jin tables ki primary key "id" nahi hai, unka upsert conflict.
const BACKUP_CONFLICT: Record<string, string> = {
  app_settings: "key",
  profile_batches: "profile_id,batch_id",
  profile_rights: "profile_id,right_name",
  teacher_private: "teacher_id",
  staff_private: "staff_id",
};
// Ek-ek suchi ki CSV (sirf Admin): pramukh suchiyan aur report.
// sms_queue / parent_links jaan-boojh kar nahi hain — unme mobile
// number, sandesh aur link ke hash hote hain.
const CSV_TABLES: Array<{ table: string; en: string; hi: string }> = [
  { table: "students", en: "Students", hi: "विद्यार्थी" },
  { table: "batches", en: "Batches", hi: "बैच" },
  { table: "attendance", en: "Student attendance", hi: "विद्यार्थी उपस्थिति" },
  { table: "fees_payments", en: "Fee receipts", hi: "फीस रसीदें" },
  { table: "fee_installments", en: "Fee instalments", hi: "फीस किस्तें" },
  { table: "online_payment_requests", en: "Online payments", hi: "ऑनलाइन भुगतान" },
  { table: "teachers", en: "Teachers", hi: "शिक्षक" },
  { table: "staff", en: "Staff", hi: "स्टाफ" },
  { table: "staff_payments", en: "Salary payments", hi: "वेतन भुगतान" },
  { table: "library_members", en: "Library members", hi: "लाइब्रेरी सदस्य" },
  { table: "library_payments", en: "Library receipts", hi: "लाइब्रेरी रसीदें" },
  { table: "books", en: "Books", hi: "पुस्तकें" },
  { table: "book_issues", en: "Book issues", hi: "पुस्तक निर्गम" },
  { table: "enquiries", en: "Enquiries", hi: "पूछताछ" },
  { table: "notices", en: "Notices", hi: "सूचनाएँ" },
  { table: "inventory_items", en: "Inventory", hi: "सामान सूची" },
  { table: "income_entries", en: "Income", hi: "आय" },
  { table: "expenses", en: "Expenses", hi: "व्यय" },
  { table: "tests", en: "Tests", hi: "परीक्षाएँ" },
  { table: "timetable", en: "Timetable", hi: "समय-सारणी" },
  { table: "activity_log", en: "Activity log", hi: "गतिविधि विवरण" },
];
const LOG_PAGE = 100;
const EXPORT_PAGE = 1000; // Supabase ek baar me itne hi record deta hai
const RESTORE_CHUNK = 500;

interface SmsRow {
  id: string;
  kind: string;
  student_id?: string | null;
  library_member_id?: string | null;
  teacher_id?: string | null;
  staff_id?: string | null;
  mobile: string;
  message: string;
  month?: string | null;
  status: string;
  sent_at?: string | null;
  sent_via?: string | null;
  error?: string | null;
  created_at: string;
}

interface ParentLinkRow {
  id: string;
  student_id?: string | null;
  library_member_id?: string | null;
  family_id?: string | null;
  teacher_id?: string | null;
  staff_id?: string | null;
  label?: string | null;
  month?: string | null;
  expires_at: string;
  revoked_at?: string | null;
  view_count?: number | null;
  last_viewed_at?: string | null;
  created_at: string;
}

// SMS ke prakar ke naam, dono bhashaon me. Jo prakar yahan nahi
// hai, woh jaisa database me hai waisa hi dikhega.
const SMS_KIND_LABELS: Record<string, [string, string]> = {
  admission: ["Admission", "प्रवेश"],
  fees_paid: ["Fees paid", "फीस जमा"],
  fees_partial: ["Fees partly paid", "फीस आंशिक जमा"],
  fees_reminder: ["Fees reminder", "फीस स्मरण"],
  library_admission: ["Library admission", "लाइब्रेरी प्रवेश"],
  library_paid: ["Library fees paid", "लाइब्रेरी फीस जमा"],
  library_partial: ["Library fees partly paid", "लाइब्रेरी फीस आंशिक जमा"],
  library_reminder: ["Library fees reminder", "लाइब्रेरी फीस स्मरण"],
  library_link: ["Library link", "लाइब्रेरी लिंक"],
  parent_link: ["Parent link", "अभिभावक लिंक"],
  salary_paid: ["Salary paid", "वेतन दिया गया"],
  salary_partial: ["Salary partly paid", "वेतन आंशिक दिया गया"],
  advance_paid: ["Advance paid", "अग्रिम दिया गया"],
  birthday: ["Birthday wishes", "जन्मदिन शुभकामना"],
  absent_alert: ["Absent alert", "अनुपस्थित सूचना"],
  absent5: ["Absent for 5 days", "लगातार 5 दिन अनुपस्थित"],
  exam_sheet: ["Exam sheet", "परीक्षा पत्रक"],
  holiday: ["Holiday notice", "अवकाश सूचना"],
  book_return: ["Book return", "पुस्तक वापसी"],
  admit_card: ["Admit card", "प्रवेश-पत्र"],
  installment_reminder: ["Instalment reminder", "किस्त स्मरण"],
  behaviour_note: ["Behaviour note", "व्यवहार टिप्पणी"],
  merit_list: ["Merit list", "मेधा सूची"],
};

const smsCountOf = (message: string) =>
  Math.max(1, Math.ceil((message || "").length / SMS_CHAR_LIMIT));

type RightName = "library_manage" | "library_attendance" | "admission";
const RIGHT_NAMES: RightName[] = [
  "library_manage",
  "library_attendance",
  "admission",
];


const GUIDE_SECTIONS: Array<[[string, string], [string, string]]> = [
  [["1. प्रवेश", "1. Login"], ["अपना ईमेल और पासवर्ड डालिए। पासवर्ड भूल जाएँ तो ‘पासवर्ड भूल गए’ दबाइए, ईमेल पर link आएगा।", "Enter your email and password. If you forget it, tap Forgot Password and a link will come by email."]],
  [["2. विद्यार्थी और बैच", "2. Students and Batches"], ["विद्यार्थी सूची से नया प्रवेश कीजिए। बैच में मासिक फीस, शुरू/ख़त्म समय (घंटा, मिनट, AM/PM), दिन और विषय चुनिए। नाम दबाने पर विद्यार्थी की पूरी जानकारी खुलती है।", "Add new admissions from the student list. In a batch, choose monthly fee, start/end time (hour, minute, AM/PM), days and subjects. Tap a name to open the full student profile."]],
  [["3. उपस्थिति", "3. Attendance"], ["बैच खोलकर उपस्थित, अनुपस्थित या अवकाश लगाइए और सहेजिए। सहेजते ही बैच सिमट जाएगा और अगला बैच खुलेगा। नीचे अनुपस्थित सूची से अभिभावकों को SMS भेजिए।", "Open a batch, mark present, absent or leave, and save. The batch will collapse and the next will open. Send SMS to parents from the absent list below."]],
  [["4. फीस", "4. Fees"], ["विद्यार्थी चुनते ही रकम अपने आप भरेगी, पुराना बकाया भी जुड़ेगा। जमा करके रसीद WhatsApp पर भेजिए। किस्त, अग्रिम फीस और परिवार की एक साथ फीस भी यहीं है।", "Choose a student and the amount fills itself, including previous balance. Collect and send the receipt on WhatsApp. Instalments, advance fees and family payment are here too."]],
  [["5. अभिभावक link", "5. Parent Link"], ["विद्यार्थी सूची या profile से ‘Link भेजिए’ दबाइए। अभिभावक को SMS से link जाएगा, उसमें बच्चे की फीस, उपस्थिति और अंक दिखेंगे।", "Tap Send Link from the student list or profile. Parents get an SMS link showing fees, attendance and marks."]],
  [["6. लाइब्रेरी", "6. Library"], ["सदस्य, सीट, फीस और किताबें यहीं हैं। सदस्य को ‘Link भेजिए’ से उसका अपना dashboard जाएगा।", "Members, seats, fees and books are here. Send Link gives a member their own dashboard."]],
  [["7. हिसाब और वेतन", "7. Accounts and Salary"], ["आय, ख़र्च और बचत महीने-वार दिखते हैं। कुल संग्रह और वेतन केवल Admin को दिखता है।", "Income, expenses and savings show month-wise. Total collection and salary are visible only to Admin."]],
  [["8. हटाना और वापस लाना", "8. Delete and Restore"], ["निष्क्रिय या हटाने से पहले पूरा नाम लिखना होगा। ग़लती हो जाए तो Settings की गतिविधि विवरण से पूर्ववत कीजिए।", "Type the full name before making inactive or deleting. If something goes wrong, undo it from Activity Log in Settings."]],
  [["9. प्रति (Backup)", "9. Backup"], ["रोज़ रात 8 बजे Admin पूरी प्रति उतारकर Drive पर रखिए।", "Every night at 8, Admin should download the full backup and keep it on Drive."]],
];

export const SettingsView: React.FC<{ initialSub?: string }> = ({
  initialSub,
}) => {
  const {
    profile,
    isAdmin,
    isManager,
    logoSrc,
    refreshCore,
    settings,
    students,
    teachers,
    staff,
    batches,
  } = useAppData();
  const { lang } = useI18n();
  const hi = lang === "hi";
  const { toast } = useToast();

  // Backup sirf Admin ko hai; Principal SMS screen se shuru karega.
  // Notification/search se aane par seedha wahi tab khulta hai
  // (jaise #/settings/sms ya #/settings/history).
  const allowedTab = (sub?: string): string | null => {
    if (!sub) return null;
    if (sub === "history") return "history";
    if (sub === "guide") return "guide";
    if (sub === "sms" && isManager) return "sms";
    if (
      ["backup", "rights", "brand", "birthday", "security", "upi", "logins", "terms"].includes(sub) &&
      isAdmin
    )
      return sub;
    return null;
  };
  const [tab, setTab] = useState(
    allowedTab(initialSub) || (isAdmin ? "backup" : isManager ? "sms" : "guide")
  );
  useEffect(() => {
    const next = allowedTab(initialSub);
    if (next) setTab(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialSub]);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  // Har profile ke batch tick (profile_batches) aur adhikar tick
  // (profile_rights). Base = database se aayi sthiti; Save par sirf
  // badla hua hissa (joda/hataya) database me jata hai, poori suchi
  // mita kar dobara nahi likhi jati.
  const [profileBatches, setProfileBatches] = useState<Record<string, string[]>>({});
  const [profileBatchesBase, setProfileBatchesBase] = useState<Record<string, string[]>>({});
  const [profileRights, setProfileRights] = useState<Record<string, string[]>>({});
  const [profileRightsBase, setProfileRightsBase] = useState<Record<string, string[]>>({});
  const [rightsLoaded, setRightsLoaded] = useState(false);
  const [rightsError, setRightsError] = useState<string | null>(null);
  const [savingAccessId, setSavingAccessId] = useState<string | null>(null);
  const [logs, setLogs] = useState<ActivityLog[]>([]);
  const [logsHasMore, setLogsHasMore] = useState(false);
  const [logsLoadingMore, setLogsLoadingMore] = useState(false);
  const [logQuery, setLogQuery] = useState("");
  const [logAction, setLogAction] = useState("all");
  const [undoConfirmId, setUndoConfirmId] = useState<string | null>(null);
  const [undoingId, setUndoingId] = useState<string | null>(null);
  const [redoConfirmId, setRedoConfirmId] = useState<string | null>(null);
  // Kachra (trash): soft-delete hue record, Admin wapas la sakta hai
  const [trashRows, setTrashRows] = useState<
    Array<{ table: string; id: string; name: string; deleted_at?: string | null }>
  >([]);
  const [trashLoaded, setTrashLoaded] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [importPreview, setImportPreview] = useState<{
    table: string;
    rows: Record<string, unknown>[];
    counts: Array<{ table: string; count: number }>;
    skipped: string[];
  } | null>(null);
  // Restore ki dohri pushti: 0 = pehli, 1 = dusri ( antim ) pushti.
  const [restoreStep, setRestoreStep] = useState(0);
  const [restoreFailures, setRestoreFailures] = useState<string[]>([]);
  const [importTable, setImportTable] = useState("students");
  const [birthdayTemplate, setBirthdayTemplate] = useState(
    () => settings.birthday_sms_template || DEFAULT_BIRTHDAY_TEMPLATE
  );
  const [birthdaySaving, setBirthdaySaving] = useState(false);
  const birthdayLoadedRef = useRef(Boolean(settings.birthday_sms_template));

  // ---- SMS screen ki sthiti ----
  const [autoSms, setAutoSms] = useState<boolean>(() => {
    try {
      return localStorage.getItem(AUTO_SMS_KEY) !== "off";
    } catch {
      return true;
    }
  });
  const [smsLoaded, setSmsLoaded] = useState(false);
  const [smsLoading, setSmsLoading] = useState(false);
  const [smsError, setSmsError] = useState<string | null>(null);
  const [pendingSms, setPendingSms] = useState<SmsRow[]>([]);
  const [sendingSmsId, setSendingSmsId] = useState<string | null>(null);
  const inApp = isAndroidApp();
  const [pendingTotal, setPendingTotal] = useState(0);
  const [recentSms, setRecentSms] = useState<SmsRow[]>([]);
  const [parentLinks, setParentLinks] = useState<ParentLinkRow[]>([]);
  const [memberNames, setMemberNames] = useState<Record<string, string>>({});
  const [revokeConfirmId, setRevokeConfirmId] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  // Settings der se load hon to save kiya template ek baar bhar dijiye;
  // uske baad likhte samay upar se overwrite nahi hoga.
  useEffect(() => {
    if (!birthdayLoadedRef.current && settings.birthday_sms_template) {
      birthdayLoadedRef.current = true;
      setBirthdayTemplate(settings.birthday_sms_template);
    }
  }, [settings.birthday_sms_template]);

  const birthdayPreview = birthdayTemplate
    .split("{naam}")
    .join(BIRTHDAY_PREVIEW_NAME);
  const birthdaySmsCount = smsCountOf(birthdayPreview);
  const birthdayTooLong = birthdayPreview.length > SMS_CHAR_LIMIT;

  const saveBirthdayTemplate = async () => {
    const value = birthdayTemplate.trim();
    if (!value) {
      return toast(
        hi
          ? "कृपया संदेश लिखिए — खाली संदेश सहेजा नहीं जा सकता।"
          : "Please write a message — an empty template cannot be saved.",
        { tone: "error" }
      );
    }
    setBirthdaySaving(true);
    try {
      const { error } = await sb.from("app_settings").upsert({
        key: "birthday_sms_template",
        value,
        updated_at: new Date().toISOString(),
      });
      if (error) throw error;
      birthdayLoadedRef.current = true;
      setBirthdayTemplate(value);
      toast(
        hi
          ? "जन्मदिन संदेश सहेज दिया गया है।"
          : "Birthday message template saved.",
        { tone: "success" }
      );
      await refreshCore(true);
    } catch (err) {
      toast(
        (hi ? "संदेश सहेजा नहीं जा सका: " : "Could not save the template: ") +
          (err instanceof Error ? err.message : String(err)),
        { tone: "error" }
      );
    } finally {
      setBirthdaySaving(false);
    }
  };

  const loadAdminData = useCallback(async () => {
    const [pRes, pbRes, prRes, lRes] = await Promise.all([
      isAdmin
        ? sb.from("profiles").select("*").order("created_at", { ascending: false })
        : Promise.resolve({ data: [], error: null }),
      isAdmin
        ? sb.from("profile_batches").select("profile_id,batch_id")
        : Promise.resolve({ data: [], error: null }),
      isAdmin
        ? sb.from("profile_rights").select("profile_id,right_name")
        : Promise.resolve({ data: [], error: null }),
      sb.from("activity_log").select("*").order("created_at", { ascending: false }).limit(LOG_PAGE),
    ]);
    setProfiles((pRes.data as Profile[]) || []);
    setLogs((lRes.data as ActivityLog[]) || []);
    setLogsHasMore(((lRes.data as ActivityLog[]) || []).length >= LOG_PAGE);
    if (!isAdmin) return;
    const accessError = pbRes.error || prRes.error;
    if (accessError) {
      // Tick load na hon to Save band rahega, warna khali suchi
      // save hokar purane adhikar mit sakte hain.
      setRightsLoaded(false);
      setRightsError(accessError.message);
      return;
    }
    const batchMap: Record<string, string[]> = {};
    for (const row of (pbRes.data || []) as Array<{
      profile_id: string;
      batch_id: string;
    }>) {
      (batchMap[row.profile_id] ||= []).push(row.batch_id);
    }
    const rightMap: Record<string, string[]> = {};
    for (const row of (prRes.data || []) as Array<{
      profile_id: string;
      right_name: string;
    }>) {
      (rightMap[row.profile_id] ||= []).push(row.right_name);
    }
    setProfileBatches(batchMap);
    setProfileBatchesBase(batchMap);
    setProfileRights(rightMap);
    setProfileRightsBase(rightMap);
    setRightsError(null);
    setRightsLoaded(true);
  }, [isAdmin]);

  useEffect(() => {
    loadAdminData();
  }, [loadAdminData]);

  // ---- SMS screen ----
  const loadSms = useCallback(async () => {
    setSmsLoading(true);
    setSmsError(null);
    try {
      const [pendingRes, countRes, recentRes, linksRes, membersRes] =
        await Promise.all([
          sb
            .from("sms_queue")
            .select("*")
            .in("status", ["pending", "sending"])
            .order("created_at", { ascending: true })
            .limit(100),
          sb
            .from("sms_queue")
            .select("id", { count: "exact", head: true })
            .in("status", ["pending", "sending"]),
          sb
            .from("sms_queue")
            .select("*")
            .in("status", ["sent", "failed", "cancelled"])
            .order("created_at", { ascending: false })
            .limit(50),
          sb
            .from("parent_links")
            .select("*")
            .order("created_at", { ascending: false })
            .limit(100),
          sb.from("library_members").select("id,name"),
        ]);
      const firstError =
        pendingRes.error || recentRes.error || linksRes.error;
      if (firstError) throw firstError;
      setPendingSms((pendingRes.data as SmsRow[]) || []);
      setPendingTotal(countRes.count ?? (pendingRes.data || []).length);
      setRecentSms((recentRes.data as SmsRow[]) || []);
      setParentLinks((linksRes.data as ParentLinkRow[]) || []);
      const names: Record<string, string> = {};
      for (const m of (membersRes.data || []) as Array<{
        id: string;
        name: string;
      }>) {
        names[m.id] = m.name;
      }
      setMemberNames(names);
      setSmsLoaded(true);
    } catch (err) {
      setSmsError(err instanceof Error ? err.message : String(err));
      // Prayas ho chuka hai — galti par apne aap baar-baar nahi
      // chalega; "फिर से देखिए" dabane par hi dobara hoga.
      setSmsLoaded(true);
    } finally {
      setSmsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tab === "sms" && isManager && !smsLoaded && !smsLoading) {
      loadSms();
    }
  }, [tab, isManager, smsLoaded, smsLoading, loadSms]);

  const toggleAutoSms = (on: boolean) => {
    setAutoSms(on);
    try {
      localStorage.setItem(AUTO_SMS_KEY, on ? "on" : "off");
    } catch {
      // storage band ho to bhi screen par sthiti dikhegi
    }
    if (on && inApp) void runPendingSms();
    toast(
      hi
        ? on
          ? "इस फ़ोन पर स्वतः SMS चालू कर दिया गया है।"
          : "इस फ़ोन पर स्वतः SMS बंद कर दिया गया है। बाकी SMS सूची में रहेंगे।"
        : on
          ? "Automatic SMS is now on for this phone."
          : "Automatic SMS is now off for this phone. Pending messages will stay in the list.",
      { tone: "success" }
    );
  };

  // Ek SMS haath se bhejna: app me SIM se, browser me ek tap par
  // phone ka sandesh app khulta hai.
  const sendSmsRow = async (row: SmsRow) => {
    if (sendingSmsId) return;
    setSendingSmsId(row.id);
    try {
      if (inApp) {
        const outcome = await sendSmsViaApp(row, [row.status]);
        toast(
          outcome === "sent"
            ? hi
              ? "SMS भेज दिया गया है।"
              : "The SMS has been sent."
            : outcome === "failed"
              ? hi
                ? "SMS नहीं जा सका। कारण नीचे संदेश के साथ लिखा है।"
                : "The SMS could not be sent. The reason is shown with the message below."
              : outcome === "timeout"
                ? hi
                  ? "SMS का जवाब नहीं आया। कृपया कुछ देर बाद सूची फिर देखिए — दोबारा भेजने से पहले जाँच लीजिए कि संदेश गया तो नहीं।"
                  : "No reply came back for this SMS. Please check the list again after a while before resending."
                : hi
                  ? "यह SMS किसी और जगह से भेजा जा रहा है।"
                  : "This SMS is already being sent from somewhere else.",
          { tone: outcome === "sent" ? "success" : "error" }
        );
      } else {
        const ok = await sendSmsOneTap(row, [row.status]);
        toast(
          ok
            ? hi
              ? "संदेश ऐप खुल रहा है — वहाँ ‘भेजिए’ दबा दीजिए।"
              : "Your messaging app is opening — please tap Send there."
            : hi
              ? "यह SMS किसी और जगह से भेजा जा रहा है।"
              : "This SMS is already being sent from somewhere else.",
          { tone: ok ? "success" : "error" }
        );
      }
      await loadSms();
    } catch (err) {
      toast(
        (hi ? "SMS नहीं भेजा जा सका: " : "The SMS could not be sent: ") +
          (err instanceof Error ? err.message : String(err)),
        { tone: "error" }
      );
    } finally {
      setSendingSmsId(null);
    }
  };

  // App se SMS jaane par suchi apne aap taaza ho
  useEffect(() => {
    if (tab !== "sms" || !isManager) return;
    const onChanged = () => {
      void loadSms();
    };
    window.addEventListener("tpa:sms-queue-changed", onChanged);
    return () =>
      window.removeEventListener("tpa:sms-queue-changed", onChanged);
  }, [tab, isManager, loadSms]);

  const smsSubjectName = (row: SmsRow): string => {
    if (row.student_id)
      return students.find((s) => s.id === row.student_id)?.name || "";
    if (row.library_member_id) return memberNames[row.library_member_id] || "";
    if (row.teacher_id)
      return teachers.find((t) => t.id === row.teacher_id)?.name || "";
    if (row.staff_id)
      return staff.find((s) => s.id === row.staff_id)?.name || "";
    return "";
  };

  const linkSubject = (link: ParentLinkRow): string => {
    if (link.student_id)
      return (
        students.find((s) => s.id === link.student_id)?.name ||
        (hi ? "विद्यार्थी" : "Student")
      );
    if (link.library_member_id)
      return (
        memberNames[link.library_member_id] ||
        (hi ? "लाइब्रेरी सदस्य" : "Library member")
      );
    if (link.teacher_id)
      return (
        teachers.find((t) => t.id === link.teacher_id)?.name ||
        (hi ? "शिक्षक" : "Teacher")
      );
    if (link.staff_id)
      return (
        staff.find((s) => s.id === link.staff_id)?.name ||
        (hi ? "स्टाफ" : "Staff")
      );
    if (link.family_id) return hi ? "परिवार" : "Family";
    return hi ? "लिंक" : "Link";
  };

  const revokeLink = async (link: ParentLinkRow) => {
    if (revokingId) return;
    setRevokingId(link.id);
    try {
      const { data, error } = await sb
        .from("parent_links")
        .update({ revoked_at: new Date().toISOString() })
        .eq("id", link.id)
        .is("revoked_at", null)
        .select("id");
      if (error) throw error;
      if (!data || data.length === 0) {
        throw new Error(
          hi
            ? "यह लिंक बंद नहीं हो सका — संभव है कि यह पहले से बंद हो या आपको इसका अधिकार न हो।"
            : "This link could not be closed — it may already be closed, or you may not have permission."
        );
      }
      setParentLinks((prev) =>
        prev.map((l) =>
          l.id === link.id
            ? { ...l, revoked_at: new Date().toISOString() }
            : l
        )
      );
      setRevokeConfirmId(null);
      toast(
        hi
          ? `${linkSubject(link)} का लिंक बंद कर दिया गया है। अब यह लिंक नहीं खुलेगा।`
          : `The link for ${linkSubject(link)} has been closed. It will no longer open.`,
        { tone: "success" }
      );
    } catch (err) {
      toast(
        (hi ? "लिंक बंद नहीं हो सका: " : "Could not close the link: ") +
          (err instanceof Error ? err.message : String(err)),
        { tone: "error" }
      );
    } finally {
      setRevokingId(null);
    }
  };

  const smsStatusLabel = (status: string): string => {
    const labels: Record<string, [string, string]> = {
      pending: ["Pending", "बाकी है"],
      sending: ["Sending", "भेजा जा रहा है"],
      sent: ["Sent", "भेज दिया गया"],
      failed: ["Failed", "नहीं गया"],
      cancelled: ["Cancelled", "रद्द किया गया"],
    };
    const entry = labels[status];
    return entry ? (hi ? entry[1] : entry[0]) : status;
  };

  const renderSmsRow = (row: SmsRow) => {
    const count = smsCountOf(row.message);
    const kind = SMS_KIND_LABELS[row.kind];
    const name = smsSubjectName(row);
    return (
      <div key={row.id} className="py-3 first:pt-0 last:pb-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-sm font-medium text-slate-900 dark:text-white">
            {name || row.mobile}
          </span>
          <StatusText
            tone={
              row.status === "sent"
                ? "success"
                : row.status === "failed"
                  ? "danger"
                  : row.status === "cancelled"
                    ? "neutral"
                    : "warning"
            }
          >
            {smsStatusLabel(row.status)}
          </StatusText>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {kind ? (hi ? kind[1] : kind[0]) : row.kind}
            {name ? ` · ${row.mobile}` : ""} ·{" "}
            {formatDate(row.created_at, lang)}
          </span>
        </div>
        <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed break-words">
          {row.message}
        </p>
        <div
          className={`text-[11px] tabular-nums mt-1 ${
            count > 1
              ? "text-rose-600 dark:text-rose-400 font-medium"
              : "text-slate-500 dark:text-slate-400"
          }`}
        >
          {(row.message || "").length}/{SMS_CHAR_LIMIT}{" "}
          {hi ? "अक्षर" : "characters"} · {count} SMS
          {count > 1
            ? hi
              ? ` — यह संदेश ${count} SMS में जाएगा।`
              : ` — this message will be sent as ${count} SMS.`
            : hi
              ? " — एक SMS में जाएगा।"
              : " — fits in one SMS."}
          {row.error ? ` · ${row.error}` : ""}
          {row.status === "sent" && row.sent_via
            ? hi
              ? row.sent_via === "app"
                ? " · SIM से गया"
                : " · एक बार दबाकर भेजा गया"
              : row.sent_via === "app"
                ? " · Sent from SIM"
                : " · Sent with one tap"
            : ""}
        </div>
        {["pending", "sending", "failed"].includes(row.status) && (
          <div className="mt-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={sendingSmsId === row.id}
              onClick={() => sendSmsRow(row)}
            >
              {sendingSmsId === row.id
                ? hi
                  ? "भेज रहे हैं…"
                  : "Sending…"
                : row.status === "failed"
                  ? hi
                    ? "फिर भेजिए"
                    : "Send again"
                  : inApp
                    ? hi
                      ? "SIM से भेजिए"
                      : "Send from SIM"
                    : hi
                      ? "एक बार दबाकर SMS भेजिए"
                      : "Send SMS with one tap"}
            </Button>
          </div>
        )}
      </div>
    );
  };

  const pendingSmsUnits = pendingSms.reduce(
    (sum, row) => sum + smsCountOf(row.message),
    0
  );

  // ---- Backup / Restore (sirf Admin) ----
  // Saari table ek saath (JSON aur Excel dono isi se bante hain).
  // Koi table na mile to adhuri prati nahi di jati.
  const fetchAllBackupTables = async (): Promise<{
    tablesObj: Record<string, Record<string, unknown>[]>;
    counts: Record<string, number>;
    total: number;
  }> => {
    const tablesObj: Record<string, Record<string, unknown>[]> = {};
    const counts: Record<string, number> = {};
    for (const tbl of BACKUP_TABLES) {
      const rows: Record<string, unknown>[] = [];
      for (let from = 0; ; from += EXPORT_PAGE) {
        const orderCol = (BACKUP_CONFLICT[tbl] || "id").split(",")[0];
        const { data, error } = await sb
          .from(tbl)
          .select("*")
          .order(orderCol)
          .range(from, from + EXPORT_PAGE - 1);
        if (error) {
          throw new Error(
            hi
              ? `${tbl} की प्रति नहीं बन सकी: ${error.message} — अधूरी प्रति नहीं दी गई है।`
              : `Could not copy ${tbl}: ${error.message} — no incomplete backup was given.`
          );
        }
        rows.push(...((data as Record<string, unknown>[]) || []));
        if (!data || data.length < EXPORT_PAGE) break;
      }
      tablesObj[tbl] = rows;
      counts[tbl] = rows.length;
    }
    return {
      tablesObj,
      counts,
      total: Object.values(counts).reduce((sum, n) => sum + n, 0),
    };
  };

  const exportFullJsonBackup = async () => {
    if (!isAdmin) return;
    setBusy(true);
    try {
      const { tablesObj, counts, total } = await fetchAllBackupTables();
      downloadFile(
        `tathagata-backup-${todayISO()}.json`,
        JSON.stringify(
          {
            exported_at: new Date().toISOString(),
            version: 2,
            excluded_tables: BACKUP_EXCLUDED_TABLES,
            counts,
            tables: tablesObj,
          },
          null,
          2
        ),
        "application/json"
      );
      toast(
        hi
          ? `पूरी प्रति डाउनलोड हो गई है — ${BACKUP_TABLES.length} तालिकाएँ, कुल ${total} रिकॉर्ड। SMS सूची और अभिभावक लिंक इसमें नहीं हैं।`
          : `Full backup downloaded — ${BACKUP_TABLES.length} tables, ${total} records in total. The SMS list and parent links are not included.`,
        { tone: "success" }
      );
    } catch (err) {
      toast(
        err instanceof Error
          ? err.message
          : hi
            ? "प्रति नहीं बन सकी। कृपया फिर प्रयास कीजिए।"
            : "The backup could not be made. Please try again.",
        { tone: "error" }
      );
    } finally {
      setBusy(false);
    }
  };

  // Excel (xlsx) prati: pehli sheet saransh (tarikh + har table
  // ke record ki ginti), phir har table ki alag sheet.
  const exportFullXlsxBackup = async () => {
    if (!isAdmin) return;
    setBusy(true);
    try {
      const { tablesObj, counts, total } = await fetchAllBackupTables();
      const now = new Date();
      const summaryRows: Array<Array<string | number | null>> = [
        [
          hi
            ? `${ACADEMY_INFO.nameHi} — पूरी प्रति (Excel)`
            : `${ACADEMY_INFO.nameEn} — Full Backup (Excel)`,
          null,
        ],
        [
          hi ? "प्रति की तारीख़" : "Backup date",
          `${formatDate(todayISO(), hi ? "hi" : "en")} ${now.toLocaleTimeString(hi ? "hi-IN" : "en-IN")}`,
        ],
        [hi ? "कुल तालिकाएँ" : "Total tables", BACKUP_TABLES.length],
        [hi ? "कुल रिकॉर्ड" : "Total records", total],
        [
          hi ? "इसमें नहीं हैं" : "Not included",
          hi
            ? "SMS सूची और अभिभावक लिंक (मोबाइल नंबर और लिंक की जानकारी)"
            : "SMS list and parent links (mobile numbers and link details)",
        ],
        [
          hi ? "ध्यान दीजिए" : "Please note",
          hi
            ? "हर तालिका की अलग शीट है। json: से शुरू होने वाले खाने वैसे ही रहने दीजिए — पुनर्स्थापना में वे अपने आप सही हो जाते हैं।"
            : "Each table has its own sheet. Leave cells starting with json: as they are — restore converts them back automatically.",
        ],
        [null, null],
        [hi ? "तालिका" : "Table", hi ? "रिकॉर्ड" : "Records"],
        ...BACKUP_TABLES.map(
          (tbl) => [tbl, counts[tbl]] as Array<string | number | null>
        ),
      ];
      const blob = buildXlsx([
        { name: hi ? "सारांश" : "Summary", rows: summaryRows },
        ...BACKUP_TABLES.map((tbl) =>
          rowsToSheet(
            tbl,
            tbl === "app_settings"
              ? tablesObj[tbl].filter((r) => r.key !== "logo_data_url")
              : tablesObj[tbl]
          )
        ),
      ]);
      downloadBlob(`tathagata-backup-${todayISO()}.xlsx`, blob);
      toast(
        hi
          ? `Excel प्रति डाउनलोड हो गई है — ${BACKUP_TABLES.length} तालिकाएँ, कुल ${total} रिकॉर्ड। पहली शीट में तारीख़ और गिनती है।`
          : `Excel backup downloaded — ${BACKUP_TABLES.length} tables, ${total} records in total. The first sheet has the date and counts.`,
        { tone: "success" }
      );
    } catch (err) {
      toast(
        err instanceof Error
          ? err.message
          : hi
            ? "प्रति नहीं बन सकी। कृपया फिर प्रयास कीजिए।"
            : "The backup could not be made. Please try again.",
        { tone: "error" }
      );
    } finally {
      setBusy(false);
    }
  };

  const exportTableCSV = async (table: string) => {
    if (!isAdmin) return;
    const rows: Record<string, unknown>[] = [];
    for (let from = 0; ; from += EXPORT_PAGE) {
      const { data, error } = await sb
        .from(table)
        .select("*")
        .order((BACKUP_CONFLICT[table] || "id").split(",")[0])
        .range(from, from + EXPORT_PAGE - 1);
      if (error) return toast(error.message, { tone: "error" });
      rows.push(...((data as Record<string, unknown>[]) || []));
      if (!data || data.length < EXPORT_PAGE) break;
    }
    if (!rows.length)
      return toast(
        hi ? `${table} में कोई रिकॉर्ड नहीं है।` : `No records in ${table}.`
      );
    downloadFile(`${table}-${todayISO()}.csv`, toCSV(rows));
    toast(
      hi
        ? `${table} के ${rows.length} रिकॉर्ड डाउनलोड हो गए हैं।`
        : `Downloaded ${rows.length} records from ${table}.`,
      { tone: "success" }
    );
  };

  const handleImportFile = async (file: File) => {
    if (!isAdmin) return;
    setRestoreStep(0);
    setRestoreFailures([]);
    try {
      if (file.name.toLowerCase().endsWith(".xlsx")) {
        const sheets = await parseXlsx(file);
        const tables: Record<string, Record<string, unknown>[]> = {};
        const counts: Array<{ table: string; count: number }> = [];
        const skipped: string[] = [];
        for (const sheet of sheets) {
          if (BACKUP_TABLES.includes(sheet.name)) {
            tables[sheet.name] = sheet.rows;
            counts.push({ table: sheet.name, count: sheet.rows.length });
          } else {
            // Saransh wali pehli sheet aur ajnabi sheet chhod dijiye
            skipped.push(sheet.name);
          }
        }
        if (counts.length === 0)
          throw new Error(
            hi
              ? "इस Excel फ़ाइल में पुनर्स्थापित करने योग्य कोई तालिका नहीं है।"
              : "This Excel file has no table that can be restored."
          );
        counts.sort(
          (a, b) =>
            BACKUP_TABLES.indexOf(a.table) - BACKUP_TABLES.indexOf(b.table)
        );
        setImportPreview({
          table: "__full_xlsx__",
          rows: [{ raw: tables }],
          counts,
          skipped,
        });
        return;
      }
      const text = await file.text();
      if (file.name.toLowerCase().endsWith(".json")) {
        const parsed = JSON.parse(text) as {
          tables?: Record<string, Record<string, unknown>[]>;
        };
        if (!parsed.tables || typeof parsed.tables !== "object")
          throw new Error(
            hi
              ? "यह सही प्रति फ़ाइल नहीं है — इसमें तालिकाएँ नहीं मिलीं।"
              : "This is not a valid backup file — no tables were found in it."
          );
        const counts: Array<{ table: string; count: number }> = [];
        const skipped: string[] = [];
        for (const [tbl, rows] of Object.entries(parsed.tables)) {
          if (BACKUP_TABLES.includes(tbl) && Array.isArray(rows)) {
            counts.push({ table: tbl, count: rows.length });
          } else {
            skipped.push(tbl);
          }
        }
        if (counts.length === 0)
          throw new Error(
            hi
              ? "इस फ़ाइल में पुनर्स्थापित करने योग्य कोई तालिका नहीं है।"
              : "This file has no table that can be restored."
          );
        // Restore hamesha FK kram me hoga, file ke kram me nahi.
        counts.sort(
          (a, b) =>
            BACKUP_TABLES.indexOf(a.table) - BACKUP_TABLES.indexOf(b.table)
        );
        setImportPreview({
          table: "__full_json__",
          rows: [{ raw: parsed.tables }],
          counts,
          skipped,
        });
      } else {
        const rows = parseCSV(text).map((row) => {
          const clean: Record<string, unknown> = {};
          for (const [k, v] of Object.entries(row)) {
            clean[k] = v === "" ? null : v;
          }
          return clean;
        });
        if (!rows.length)
          throw new Error(
            hi
              ? "CSV फ़ाइल खाली है या पढ़ी नहीं जा सकी।"
              : "The CSV file is empty or could not be read."
          );
        setImportPreview({
          table: importTable,
          rows,
          counts: [{ table: importTable, count: rows.length }],
          skipped: [],
        });
      }
    } catch (err) {
      setImportPreview(null);
      toast(
        err instanceof Error
          ? err.message
          : hi
            ? "फ़ाइल पढ़ी नहीं जा सकी।"
            : "The file could not be read.",
        { tone: "error" }
      );
    }
  };

  const confirmImport = async () => {
    if (!importPreview || !isAdmin) return;
    setBusy(true);
    setRestoreFailures([]);
    const failures: string[] = [];
    let restored = 0;
    try {
      const jobs: Array<{
        table: string;
        rows: Record<string, unknown>[];
      }> =
        importPreview.table === "__full_json__" ||
          importPreview.table === "__full_xlsx__"
          ? importPreview.counts.map(({ table }) => ({
              table,
              rows:
                (importPreview.rows[0].raw as Record<
                  string,
                  Record<string, unknown>[]
                >)[table] || [],
            }))
          : [{ table: importPreview.table, rows: importPreview.rows }];

      const runJob = async (job: { table: string; rows: Record<string, unknown>[] }) => {
        let failedRows = 0;
        let firstError = "";
        const failed: Record<string, unknown>[] = [];
        for (let i = 0; i < job.rows.length; i += RESTORE_CHUNK) {
          const chunk = job.rows.slice(i, i + RESTORE_CHUNK);
          const { error } = await sb.from(job.table).upsert(chunk, {
            onConflict: BACKUP_CONFLICT[job.table] || "id",
          });
          if (!error) {
            restored += chunk.length;
            continue;
          }
          // Ek kharab record poora hissa na roke — ek-ek karke phir
          for (const row of chunk) {
            const { error: rowError } = await sb.from(job.table).upsert([row], {
              onConflict: BACKUP_CONFLICT[job.table] || "id",
            });
            if (rowError) {
              failedRows++;
              failed.push(row);
              if (!firstError) firstError = rowError.message;
            } else restored++;
          }
        }
        return { failedRows, firstError, failed };
      };
      const retryJobs: typeof jobs = [];
      for (const job of jobs) {
        const r = await runJob(job);
        if (r.failedRows > 0) retryJobs.push({ table: job.table, rows: r.failed });
        else if (r.firstError) failures.push(`${job.table}: ${r.firstError}`);
      }
      // FK kram ki wajah se ruke record dusre chakkar me phir
      for (const job of retryJobs) {
        const r = await runJob(job);
        if (r.failedRows > 0)
          failures.push(
            `${job.table}: ${r.failedRows} record nahi rakhe ja sake — ${r.firstError}`
          );
      }

      setRestoreFailures(failures);
      if (failures.length === 0) {
        toast(
          hi
            ? `पुनर्स्थापना पूरी हो गई है — कुल ${restored} रिकॉर्ड रख दिए गए हैं।`
            : `Restore complete — ${restored} records were put back.`,
          { tone: "success" }
        );
        setImportPreview(null);
        setRestoreStep(0);
      } else {
        toast(
          hi
            ? `${restored} रिकॉर्ड रख दिए गए हैं, पर ${failures.length} तालिका में समस्या आई है। नीचे विवरण देखिए।`
            : `${restored} records were put back, but ${failures.length} table(s) had a problem. Please see the details below.`,
          { tone: "error" }
        );
        setRestoreStep(0);
      }
      await refreshCore(true);
      await loadAdminData();
    } catch (err) {
      toast(
        (hi ? "पुनर्स्थापना नहीं हो सकी: " : "Restore failed: ") +
          (err instanceof Error ? err.message : String(err)),
        { tone: "error" }
      );
    } finally {
      setBusy(false);
    }
  };

  const updateUserRole = async (p: Profile, role: Role, active: boolean) => {
    if (p.id === profile?.id)
      return toast(
        hi
          ? "आप यहाँ अपनी ही भूमिका नहीं बदल सकते।"
          : "You cannot change your own role here.",
        { tone: "error" }
      );
    if (
      !window.confirm(
        hi
          ? `${p.name} की भूमिका/स्थिति बदल दी जाए?`
          : `Change role/status of ${p.name}?`
      )
    )
      return;
    const { data, error } = await sb
      .from("profiles")
      .update({ role, active })
      .eq("id", p.id)
      .select("id");
    if (error) return toast(error.message, { tone: "error" });
    if (!data || data.length === 0)
      return toast(
        hi ? "बदलाव नहीं हुआ। कृपया फिर प्रयास कीजिए।" : "Nothing was changed. Please try again.",
        { tone: "error" }
      );
    toast(
      hi ? `${p.name} की जानकारी बदल दी गई है।` : `Updated ${p.name}.`,
      { tone: "success" }
    );
    await loadAdminData();
  };

  const toggleInMap = (
    setter: React.Dispatch<React.SetStateAction<Record<string, string[]>>>,
    profileId: string,
    value: string,
    on: boolean
  ) =>
    setter((prev) => {
      const cur = prev[profileId] || [];
      const next = on
        ? cur.includes(value)
          ? cur
          : [...cur, value]
        : cur.filter((v) => v !== value);
      return { ...prev, [profileId]: next };
    });

  const accessDirty = (profileId: string): boolean => {
    const same = (a: string[] = [], b: string[] = []) =>
      a.length === b.length && a.every((v) => b.includes(v));
    return (
      !same(profileBatches[profileId], profileBatchesBase[profileId]) ||
      !same(profileRights[profileId], profileRightsBase[profileId])
    );
  };

  const rightLabel = (right: RightName): string => {
    const labels: Record<RightName, [string, string]> = {
      library_manage: ["Library management", "लाइब्रेरी प्रबंधन"],
      library_attendance: ["Library attendance", "लाइब्रेरी उपस्थिति"],
      admission: ["New admission", "नया प्रवेश"],
    };
    return hi ? labels[right][1] : labels[right][0];
  };

  // Tick Save: pehle naye tick jodiye, phir hataye hue mitaiye —
  // beech me galti ho to purane adhikar bane rahenge, aur screen
  // database ki asal sthiti se phir mil jayegi.
  const saveProfileAccess = async (p: Profile) => {
    if (!isAdmin || !rightsLoaded || savingAccessId) return;
    const nextBatches = profileBatches[p.id] || [];
    const baseBatches = profileBatchesBase[p.id] || [];
    const nextRights = profileRights[p.id] || [];
    const baseRights = profileRightsBase[p.id] || [];
    const addBatches = nextBatches.filter((id) => !baseBatches.includes(id));
    const removeBatches = baseBatches.filter((id) => !nextBatches.includes(id));
    const addRights = nextRights.filter((r) => !baseRights.includes(r));
    const removeRights = baseRights.filter((r) => !nextRights.includes(r));
    setSavingAccessId(p.id);
    try {
      if (addBatches.length > 0) {
        const { error } = await sb
          .from("profile_batches")
          .upsert(
            addBatches.map((batch_id) => ({ profile_id: p.id, batch_id })),
            { onConflict: "profile_id,batch_id", ignoreDuplicates: true }
          );
        if (error) throw error;
      }
      if (addRights.length > 0) {
        const { error } = await sb
          .from("profile_rights")
          .upsert(
            addRights.map((right_name) => ({ profile_id: p.id, right_name })),
            { onConflict: "profile_id,right_name", ignoreDuplicates: true }
          );
        if (error) throw error;
      }
      if (removeBatches.length > 0) {
        const { error } = await sb
          .from("profile_batches")
          .delete()
          .eq("profile_id", p.id)
          .in("batch_id", removeBatches);
        if (error) throw error;
      }
      if (removeRights.length > 0) {
        const { error } = await sb
          .from("profile_rights")
          .delete()
          .eq("profile_id", p.id)
          .in("right_name", removeRights);
        if (error) throw error;
      }
      setProfileBatchesBase((prev) => ({ ...prev, [p.id]: nextBatches }));
      setProfileRightsBase((prev) => ({ ...prev, [p.id]: nextRights }));
      toast(
        hi
          ? `${p.name} के बैच और अधिकार सहेज दिए गए हैं।`
          : `Batches and rights saved for ${p.name}.`,
        { tone: "success" }
      );
      if (p.id === profile?.id) await refreshCore(true);
    } catch (err) {
      toast(
        (hi
          ? "अधिकार सहेजे नहीं जा सके: "
          : "Could not save the rights: ") +
          (err instanceof Error ? err.message : String(err)),
        { tone: "error" }
      );
      await loadAdminData();
    } finally {
      setSavingAccessId(null);
    }
  };

  const handleLogoUpload = async (file: File) => {
    try {
      const { dataUrl } = await compressImage(file, 360, 0.85);
      const { error } = await sb
        .from("app_settings")
        .upsert({
          key: "logo_data_url",
          value: dataUrl,
          updated_at: new Date().toISOString(),
        });
      if (error) throw error;
      toast(
        hi ? "अकादमी का लोगो बदल दिया गया है।" : "Academy logo updated.",
        { tone: "success" }
      );
      await refreshCore(true);
    } catch (err) {
      toast(
        (hi ? "लोगो नहीं बदला जा सका: " : "Logo upload failed: ") +
          (err instanceof Error ? err.message : String(err)),
        { tone: "error" }
      );
    }
  };

  const roleLabel = (role: Role): string => {
    if (!hi) return role.charAt(0).toUpperCase() + role.slice(1);
    const labels: Record<string, string> = {
      admin: "एडमिन",
      principal: "प्रिंसिपल",
      teacher: "शिक्षक",
      staff: "स्टाफ",
      student: "विद्यार्थी",
    };
    return labels[role] || role;
  };


  // ---- Gatividhi vivaran: khoj, chhaant, CSV, undo ----
  const logActions = Array.from(new Set(logs.map((l) => l.action))).sort();
  const filteredLogs = logs.filter((l) => {
    if (logAction !== "all" && l.action !== logAction) return false;
    const q = logQuery.trim().toLowerCase();
    if (!q) return true;
    return [l.description, l.actor_name, l.action, l.table_name]
      .filter(Boolean)
      .some((v) => String(v).toLowerCase().includes(q));
  });

  const loadMoreLogs = async () => {
    if (logsLoadingMore) return;
    setLogsLoadingMore(true);
    try {
      const { data, error } = await sb
        .from("activity_log")
        .select("*")
        .order("created_at", { ascending: false })
        .range(logs.length, logs.length + LOG_PAGE - 1);
      if (error) throw error;
      const rows = (data as ActivityLog[]) || [];
      setLogs((prev) => [...prev, ...rows]);
      setLogsHasMore(rows.length >= LOG_PAGE);
    } catch (err) {
      toast(
        (hi ? "और गतिविधियाँ लोड नहीं हो सकीं: " : "Could not load more activity: ") +
          (err instanceof Error ? err.message : String(err)),
        { tone: "error" }
      );
    } finally {
      setLogsLoadingMore(false);
    }
  };

  const exportLogsCSV = () => {
    if (!filteredLogs.length)
      return toast(
        hi ? "डाउनलोड के लिए कोई गतिविधि नहीं है।" : "No activity to download."
      );
    downloadFile(
      `activity-log-${todayISO()}.csv`,
      toCSV(
        filteredLogs.map((l) => ({
          date_time: l.created_at,
          actor: l.actor_name || "",
          action: l.action,
          table: l.table_name || "",
          record_id: l.record_id || "",
          description: l.description || "",
          undone: l.undone ? "yes" : "no",
          has_before_data: l.before_data ? "yes" : "no",
        }))
      )
    );
  };

  // Undo sirf Admin ko, aur sirf tab jab before_data surakshit ho
  // (lib/undo.ts ke niyam). Do baar tap: pehle pushti, phir undo.
  const handleUndo = async (log: ActivityLog) => {
    if (undoingId) return;
    setUndoingId(log.id);
    try {
      const { currentBeforeUndo } =
        checkUndo(log).ok || !checkUndoCreate(log)
          ? await undoActivity(log)
          : await undoCreate(log);
      await logActivity({
        actor: profile,
        action: "restore",
        tableName: log.table_name || "",
        recordId: log.record_id,
        description: `Undo: ${log.description || `${log.action} ${log.table_name}`}`,
        beforeData: currentBeforeUndo,
      });
      setLogs((prev) =>
        prev.map((l) => (l.id === log.id ? { ...l, undone: true } : l))
      );
      setUndoConfirmId(null);
      invalidateCache("dash:");
      await refreshCore(true);
      toast(
        hi
          ? "रिकॉर्ड पहले जैसी स्थिति में वापस रख दिया गया है।"
          : "The record has been put back as it was.",
        { tone: "success" }
      );
    } catch (err) {
      toast(
        (hi ? "वापस नहीं लिया जा सका: " : "Could not undo: ") +
          (err instanceof Error ? err.message : String(err)),
        { tone: "error" }
      );
    } finally {
      setUndoingId(null);
    }
  };

  const handleRedo = async (log: ActivityLog) => {
    if (undoingId) return;
    setUndoingId(log.id);
    try {
      const { currentBeforeUndo } = await redoActivity(log);
      await logActivity({
        actor: profile,
        action: "restore",
        tableName: log.table_name || "",
        recordId: log.record_id,
        description: `Redo: ${log.description || `${log.action} ${log.table_name}`}`,
        beforeData: currentBeforeUndo,
      });
      setLogs((prev) =>
        prev.map((l) => (l.id === log.id ? { ...l, undone: false } : l))
      );
      setRedoConfirmId(null);
      invalidateCache("dash:");
      await refreshCore(true);
      toast(
        hi
          ? "बदलाव फिर से लगा दिया गया है।"
          : "The change has been applied again.",
        { tone: "success" }
      );
    } catch (err) {
      toast(
        (hi ? "फिर से नहीं लगाया जा सका: " : "Could not redo: ") +
          (err instanceof Error ? err.message : String(err)),
        { tone: "error" }
      );
    } finally {
      setUndoingId(null);
    }
  };

  const TRASH_TABLES: Array<[string, string, string]> = [
    ["students", "विद्यार्थी", "Student"],
    ["teachers", "शिक्षक", "Teacher"],
    ["staff", "स्टाफ", "Staff"],
    ["library_members", "लाइब्रेरी सदस्य", "Library member"],
  ];
  const loadTrash = async () => {
    if (!isAdmin) return;
    try {
      const rows: typeof trashRows = [];
      for (const [table] of TRASH_TABLES) {
        const { data } = await sb
          .from(table)
          .select("id,name,deleted_at")
          .not("deleted_at", "is", null)
          .order("deleted_at", { ascending: false })
          .limit(50);
        for (const r of (data || []) as Array<Record<string, unknown>>) {
          rows.push({
            table,
            id: String(r.id),
            name: String(r.name || ""),
            deleted_at: (r.deleted_at as string) || null,
          });
        }
      }
      setTrashRows(rows);
    } finally {
      setTrashLoaded(true);
    }
  };
  useEffect(() => {
    if (tab === "history" && isAdmin && !trashLoaded) void loadTrash();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, isAdmin, trashLoaded]);

  const restoreTrash = async (row: (typeof trashRows)[number]) => {
    if (restoringId) return;
    setRestoringId(row.id);
    try {
      const { error } = await sb
        .from(row.table)
        .update({ deleted_at: null })
        .eq("id", row.id);
      if (error) throw error;
      await logActivity({
        actor: profile,
        action: "restore",
        tableName: row.table,
        recordId: row.id,
        description: `Restored from trash: ${row.name}`,
        beforeData: { deleted_at: row.deleted_at || null },
      });
      setTrashRows((prev) => prev.filter((r) => r.id !== row.id));
      invalidateCache("dash:");
      await refreshCore(true);
      toast(
        hi ? `${row.name} वापस आ गए हैं।` : `${row.name} has been restored.`,
        { tone: "success" }
      );
    } catch (err) {
      toast(
        (hi ? "वापस नहीं लाया जा सका: " : "Could not restore: ") +
          (err instanceof Error ? err.message : String(err)),
        { tone: "error" }
      );
    } finally {
      setRestoringId(null);
    }
  };

  const importTotal = importPreview
    ? importPreview.counts.reduce((s, c) => s + c.count, 0)
    : 0;

  return (
    <div className="space-y-4">
      <SegmentedTabs
        active={tab}
        onChange={setTab}
        tabs={[
          ...(isAdmin
            ? [
                {
                  id: "backup",
                  label: hi ? "प्रति और पुनर्स्थापना" : "Backup & Restore",
                },
              ]
            : []),
          ...(isManager
            ? [
                {
                  id: "sms",
                  label: hi ? "SMS और अभिभावक लिंक" : "SMS & Parent Links",
                  count: pendingTotal || undefined,
                },
              ]
            : []),
          ...(isAdmin
            ? [
                {
                  id: "rights",
                  label: hi ? "उपयोगकर्ता और अधिकार" : "Users & Rights",
                  count: profiles.length,
                },
              ]
            : []),
          ...(isAdmin
            ? [
                {
                  id: "brand",
                  label: hi ? "अकादमी लोगो" : "Academy Logo",
                },
              ]
            : []),
          ...(isAdmin
            ? [
                {
                  id: "birthday",
                  label: hi ? "जन्मदिन संदेश" : "Birthday SMS",
                },
              ]
            : []),
          // Online UPI settings — alag section, sirf Admin
          ...(isAdmin
            ? [
                {
                  id: "upi",
                  label: hi ? "ऑनलाइन UPI" : "Online UPI",
                },
              ]
            : []),
          ...(isAdmin
            ? [
                {
                  id: "security",
                  label: hi ? "सुरक्षा (2FA)" : "Security (2FA)",
                },
                {
                  id: "terms",
                  label: hi ? "नियम और शर्तें" : "Terms",
                },
                {
                  id: "logins",
                  label: hi ? "लॉगिन" : "Logins",
                },
              ]
            : []),
          {
            id: "guide",
            label: hi ? "उपयोग मार्गदर्शिका" : "Usage Guide",
          },
          {
            id: "history",
            label: hi ? "गतिविधि विवरण" : "Activity Log",
            count: logs.length,
          },
        ]}
      />


      {tab === "guide" && (
        <Card>
          <SectionHeader
            title={hi ? "उपयोग मार्गदर्शिका" : "Usage Guide"}
            subtitle={
              hi
                ? "रोज़ का काम छोटे कदमों में।"
                : "Daily work in small steps."
            }
            action={
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  downloadFile(
                    "Tathagata-PSC-Academy-Guide.txt",
                    GUIDE_SECTIONS.map(
                      ([h, b]) => `${hi ? h[0] : h[1]}\n${hi ? b[0] : b[1]}`
                    ).join("\n\n")
                  )
                }
              >
                <Download size={14} /> {hi ? "डाउनलोड कीजिए" : "Download"}
              </Button>
            }
          />
          <div className="space-y-4">
            {GUIDE_SECTIONS.map(([h, b]) => (
              <div key={h[1]}>
                <div className="text-sm font-semibold text-slate-900 dark:text-white">
                  {hi ? h[0] : h[1]}
                </div>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed mt-0.5">
                  {hi ? b[0] : b[1]}
                </p>
              </div>
            ))}
          </div>
        </Card>
      )}

      {tab === "backup" && isAdmin && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card>
            <SectionHeader
              title={hi ? "पूरी प्रति डाउनलोड कीजिए" : "Download Full Backup"}
              subtitle={
                hi
                  ? `सभी ${BACKUP_TABLES.length} तालिकाओं की एक फ़ाइल — JSON या Excel। Excel में पहली शीट पर तारीख़ और गिनती, फिर हर तालिका की अलग शीट। SMS सूची और अभिभावक लिंक इसमें नहीं आते। यह सुविधा केवल एडमिन के लिए है।`
                  : `One file with all ${BACKUP_TABLES.length} tables — JSON or Excel. In Excel the first sheet has the date and counts, then each table has its own sheet. The SMS list and parent links are not included. This is for the Admin only.`
              }
            />
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2">
                <Button
                  disabled={busy}
                  onClick={exportFullJsonBackup}
                  className="w-full sm:w-auto"
                >
                  <Download size={15} />{" "}
                  {busy
                    ? hi
                      ? "प्रति बन रही है…"
                      : "Preparing backup…"
                    : hi
                      ? "पूरी JSON प्रति डाउनलोड कीजिए"
                      : "Download Full JSON Backup"}
                </Button>
                <Button
                  disabled={busy}
                  variant="secondary"
                  onClick={exportFullXlsxBackup}
                  className="w-full sm:w-auto"
                >
                  <Download size={15} />{" "}
                  {busy
                    ? hi
                      ? "प्रति बन रही है…"
                      : "Preparing backup…"
                    : hi
                      ? "पूरी Excel प्रति डाउनलोड कीजिए"
                      : "Download Full Excel Backup"}
                </Button>
              </div>
              <div className="pt-3 border-t border-slate-100 dark:border-[#1A2940]">
                <div className="text-xs font-medium text-slate-500 mb-2.5">
                  {hi
                    ? "एक तालिका की CSV प्रति"
                    : "Export a single table (CSV)"}
                </div>
                <div className="flex flex-wrap gap-2">
                  {CSV_TABLES.map((item) => (
                    <Button
                      key={item.table}
                      size="sm"
                      variant="secondary"
                      disabled={busy}
                      onClick={() => exportTableCSV(item.table)}
                    >
                      <Download size={13} /> {hi ? item.hi : item.en}
                    </Button>
                  ))}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-2">
                  {hi
                    ? "SMS सूची और अभिभावक लिंक CSV में नहीं दिए जाते — उनमें मोबाइल नंबर और लिंक की जानकारी होती है।"
                    : "The SMS list and parent links are not given as CSV — they hold mobile numbers and link details."}
                </div>
              </div>
            </div>
          </Card>

          <Card>
            <SectionHeader
              title={hi ? "प्रति से पुनर्स्थापना कीजिए" : "Restore from Backup"}
              subtitle={
                hi
                  ? "JSON, Excel (xlsx) प्रति या CSV फ़ाइल चुनिए। पहले विवरण दिखेगा, फिर दो बार पुष्टि करने पर ही रिकॉर्ड रखे जाएँगे।"
                  : "Choose a JSON or Excel (xlsx) backup, or a CSV file. You will see the details first, and records are put back only after you confirm twice."
              }
            />
            <div className="space-y-3.5">
              <Field
                label={
                  hi
                    ? "CSV फ़ाइल किस तालिका में रखी जाए"
                    : "Target table (for CSV uploads)"
                }
              >
                <Select
                  value={importTable}
                  onChange={(e) => setImportTable(e.target.value)}
                >
                  {BACKUP_TABLES.map((tbl) => (
                    <option key={tbl} value={tbl}>
                      {tbl}
                    </option>
                  ))}
                </Select>
              </Field>
              <label className="flex flex-col items-center justify-center p-6 rounded-xl border-2 border-dashed border-slate-200 dark:border-[#243651] hover:border-gold-500 transition-colors cursor-pointer text-center">
                <Upload
                  size={22}
                  className="text-navy-700 dark:text-gold-400 mb-2"
                />
                <span className="text-sm font-medium text-slate-800 dark:text-slate-100">
                  {hi
                    ? ".json, .xlsx या .csv प्रति फ़ाइल चुनिए"
                    : "Choose a .json, .xlsx or .csv backup file"}
                </span>
                <span className="text-xs text-slate-500 mt-0.5">
                  {hi
                    ? "रखने से पहले रिकॉर्ड का विवरण दिखेगा"
                    : "You will see the record details before anything is applied"}
                </span>
                <input
                  type="file"
                  accept=".json,.xlsx,.csv"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleImportFile(f);
                    e.target.value = "";
                  }}
                />
              </label>

              {restoreFailures.length > 0 && (
                <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 space-y-1.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-rose-800 dark:text-rose-200">
                    <TriangleAlert size={14} />
                    {hi
                      ? "इन तालिकाओं में समस्या आई है:"
                      : "These tables had a problem:"}
                  </div>
                  {restoreFailures.map((f) => (
                    <div
                      key={f}
                      className="text-xs text-rose-700 dark:text-rose-300 break-words"
                    >
                      {f}
                    </div>
                  ))}
                </div>
              )}

              {importPreview && (
                <div className="p-3.5 rounded-xl bg-gold-50 dark:bg-gold-500/10 border border-gold-200 dark:border-gold-500/30 space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-navy-900 dark:text-gold-300">
                    <Database size={14} />
                    {hi
                      ? `${importPreview.counts.length} तालिकाएँ, कुल ${importTotal} रिकॉर्ड रखे जाएँगे`
                      : `${importPreview.counts.length} table(s), ${importTotal} records in total will be put back`}
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed break-words">
                    {importPreview.counts
                      .map((c) => `${c.table}: ${c.count}`)
                      .join(" · ")}
                  </div>
                  {importPreview.skipped.length > 0 && (
                    <div className="text-[11px] text-slate-600 dark:text-slate-300">
                      {hi
                        ? `ये तालिकाएँ नहीं रखी जाएँगी: ${importPreview.skipped.join(", ")}`
                        : `These tables will not be restored: ${importPreview.skipped.join(", ")}`}
                    </div>
                  )}

                  {restoreStep === 0 && (
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        size="sm"
                        disabled={busy || importTotal === 0}
                        onClick={() => setRestoreStep(1)}
                      >
                        <CheckCircle2 size={13} />{" "}
                        {hi ? "पुनर्स्थापना कीजिए" : "Restore"}
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={busy}
                        onClick={() => setImportPreview(null)}
                      >
                        {hi ? "रद्द कीजिए" : "Cancel"}
                      </Button>
                    </div>
                  )}

                  {restoreStep === 1 && (
                    <div className="space-y-2.5">
                      <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                        {hi
                          ? "कृपया ध्यान दीजिए: फ़ाइल के रिकॉर्ड वर्तमान रिकॉर्ड पर रख दिए जाएँगे — जिन रिकॉर्ड की पहचान मिलेगी, उनकी जानकारी फ़ाइल वाली हो जाएगी। कोई रिकॉर्ड हटाया नहीं जाएगा। क्या आप निश्चित हैं?"
                          : "Please note: records from the file will be written over the current records — matching records will take the file's details. Nothing will be deleted. Are you sure?"}
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          size="sm"
                          variant="danger"
                          disabled={busy}
                          onClick={confirmImport}
                        >
                          <TriangleAlert size={13} />{" "}
                          {busy
                            ? hi
                              ? "पुनर्स्थापना हो रही है…"
                              : "Restoring…"
                            : hi
                              ? "हाँ, निश्चित हूँ — पुनर्स्थापना कीजिए"
                              : "Yes, I am sure — restore now"}
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={busy}
                          onClick={() => setRestoreStep(0)}
                        >
                          {hi ? "वापस जाइए" : "Go back"}
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </Card>
        </div>
      )}

      {tab === "security" && isAdmin && <AdminMfa />}

      {tab === "terms" && isAdmin && <TermsPanel />}

      {tab === "logins" && isAdmin && <LoginsPanel />}

      {tab === "sms" && isManager && (
        <div className="space-y-4">
          <Card>
            <SectionHeader
              title={hi ? "स्वतः SMS" : "Automatic SMS"}
              subtitle={
                hi
                  ? "यह व्यवस्था इसी फ़ोन/ब्राउज़र में रहती है। बंद करने पर इस फ़ोन से अपने आप SMS नहीं जाएगा — बाकी SMS नीचे सूची में रहेंगे।"
                  : "This setting stays on this phone/browser. When it is off, this phone will not send SMS automatically — pending messages will stay in the list below."
              }
              action={
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={smsLoading}
                  onClick={loadSms}
                >
                  <RefreshCw size={13} />{" "}
                  {smsLoading
                    ? hi
                      ? "देख रहे हैं…"
                      : "Refreshing…"
                    : hi
                      ? "फिर से देखिए"
                      : "Refresh"}
                </Button>
              }
            />
            <label className="flex items-center gap-3 cursor-pointer min-h-[44px]">
              <input
                type="checkbox"
                checked={autoSms}
                onChange={(e) => toggleAutoSms(e.target.checked)}
                className="w-5 h-5 accent-emerald-700 shrink-0"
              />
              <span className="text-sm font-medium text-slate-800 dark:text-slate-100">
                {hi
                  ? "इस फ़ोन के SIM से स्वतः SMS भेजिए"
                  : "Send SMS automatically from this phone's SIM"}
              </span>
              <StatusText tone={autoSms ? "success" : "neutral"}>
                {autoSms
                  ? hi
                    ? "चालू है"
                    : "On"
                  : hi
                    ? "बंद है"
                    : "Off"}
              </StatusText>
            </label>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-2 leading-relaxed">
              {inApp
                ? hi
                  ? "आप ऐप में हैं — बाकी SMS इस फ़ोन के SIM से अपने आप जाएँगे, जब ऊपर वाला विकल्प चालू हो।"
                  : "You are in the app — pending SMS will go automatically from this phone's SIM while the option above is on."
                : hi
                  ? "आप ब्राउज़र में हैं — ऐप खोलने पर बाकी SMS SIM से अपने आप जाएँगे। यहाँ नीचे की सूची से एक बार दबाकर भी SMS भेज सकते हैं; वहाँ संदेश ऐप खुलेगा और ‘भेजिए’ दबाना होगा।"
                  : "You are in the browser — pending SMS will go automatically from the SIM when you open the app. Here you can also send from the list below with one tap; your messaging app will open and you will tap Send there."}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-2 leading-relaxed">
              {hi
                ? `एक SMS में ${SMS_CHAR_LIMIT} अक्षर आते हैं। इससे लंबा संदेश दो या अधिक SMS में जाता है, इसलिए हर संदेश के नीचे अक्षर और SMS की संख्या लिखी है।`
                : `One SMS holds ${SMS_CHAR_LIMIT} characters. A longer message goes as two or more SMS, so the character and SMS count is shown under every message.`}
            </p>
          </Card>

          {smsError && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-rose-800 dark:text-rose-200 text-sm">
              <span className="break-words">
                {(hi
                  ? "SMS सूची नहीं खुल सकी: "
                  : "The SMS list could not be opened: ") + smsError}
              </span>
              <Button size="sm" variant="secondary" onClick={loadSms}>
                <RefreshCw size={13} />{" "}
                {hi ? "फिर से देखिए" : "Try again"}
              </Button>
            </div>
          )}

          <Card>
            <SectionHeader
              title={hi ? "बाकी SMS" : "Pending SMS"}
              subtitle={
                smsLoaded
                  ? hi
                    ? `कुल ${pendingTotal} संदेश बाकी हैं${pendingSms.length < pendingTotal ? ` — नीचे पहले ${pendingSms.length} दिख रहे हैं` : ""}। इनमें कुल ${pendingSmsUnits} SMS लगेंगे।`
                    : `${pendingTotal} message(s) are pending${pendingSms.length < pendingTotal ? ` — the first ${pendingSms.length} are shown below` : ""}. They will take ${pendingSmsUnits} SMS in total.`
                  : undefined
              }
            />
            {smsLoading && !smsLoaded ? (
              <p className="text-xs text-slate-500">
                {hi ? "सूची खुल रही है…" : "Loading the list…"}
              </p>
            ) : pendingSms.length === 0 ? (
              <EmptyState
                icon={<MessageSquareText size={20} />}
                title={hi ? "कोई SMS बाकी नहीं है" : "No SMS is pending"}
                description={
                  hi
                    ? "जब कोई संदेश भेजना बाकी होगा, वह यहाँ दिखेगा।"
                    : "When a message is waiting to be sent, it will appear here."
                }
              />
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
                {pendingSms.map(renderSmsRow)}
              </div>
            )}
          </Card>

          <Card>
            <SectionHeader
              title={hi ? "हाल के SMS" : "Recent SMS"}
              subtitle={
                hi
                  ? "भेजे गए, न गए और रद्द किए गए — हाल के 50 संदेश।"
                  : "The latest 50 messages — sent, failed and cancelled."
              }
            />
            {recentSms.length === 0 ? (
              <EmptyState
                icon={<MessageSquareText size={20} />}
                title={hi ? "अभी कोई SMS नहीं गया है" : "No SMS yet"}
              />
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
                {recentSms.map(renderSmsRow)}
              </div>
            )}
          </Card>

          <Card>
            <SectionHeader
              title={hi ? "अभिभावक लिंक" : "Parent Links"}
              subtitle={
                hi
                  ? "हाल के 100 लिंक। लिंक बंद करने पर वह फिर नहीं खुलेगा — नया लिंक भेजना होगा।"
                  : "The latest 100 links. Once a link is closed it will not open again — a new link will have to be sent."
              }
            />
            {parentLinks.length === 0 ? (
              <EmptyState
                icon={<Link2Off size={20} />}
                title={hi ? "अभी कोई लिंक नहीं बना है" : "No links yet"}
              />
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
                {parentLinks.map((link) => {
                  const expired =
                    !link.revoked_at &&
                    new Date(link.expires_at).getTime() < Date.now();
                  return (
                    <div
                      key={link.id}
                      className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="text-sm font-medium text-slate-900 dark:text-white">
                            {linkSubject(link)}
                          </span>
                          <StatusText
                            tone={
                              link.revoked_at
                                ? "danger"
                                : expired
                                  ? "neutral"
                                  : "success"
                            }
                          >
                            {link.revoked_at
                              ? hi
                                ? "बंद किया गया"
                                : "Closed"
                              : expired
                                ? hi
                                  ? "समय पूरा हो गया"
                                  : "Expired"
                                : hi
                                  ? "चालू है"
                                  : "Active"}
                          </StatusText>
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {[
                            link.label || "",
                            hi
                              ? `बना: ${formatDate(link.created_at, lang)}`
                              : `Created: ${formatDate(link.created_at, lang)}`,
                            hi
                              ? `समाप्ति: ${formatDate(link.expires_at, lang)}`
                              : `Expires: ${formatDate(link.expires_at, lang)}`,
                            hi
                              ? `${link.view_count || 0} बार खुला`
                              : `Opened ${link.view_count || 0} time(s)`,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </div>
                      </div>
                      {!link.revoked_at && !expired && (
                        <div className="flex items-center gap-2 shrink-0">
                          {revokeConfirmId === link.id ? (
                            <>
                              <Button
                                size="sm"
                                variant="danger"
                                disabled={revokingId === link.id}
                                onClick={() => revokeLink(link)}
                              >
                                {revokingId === link.id
                                  ? hi
                                    ? "बंद हो रहा है…"
                                    : "Closing…"
                                  : hi
                                    ? "हाँ, बंद कीजिए"
                                    : "Yes, close it"}
                              </Button>
                              <Button
                                size="sm"
                                variant="secondary"
                                disabled={revokingId === link.id}
                                onClick={() => setRevokeConfirmId(null)}
                              >
                                {hi ? "रद्द कीजिए" : "Cancel"}
                              </Button>
                            </>
                          ) : (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => setRevokeConfirmId(link.id)}
                            >
                              <Link2Off size={13} />{" "}
                              {hi ? "लिंक बंद कीजिए" : "Close link"}
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
      )}

      {tab === "rights" && isAdmin && (
        <Card>
          <SectionHeader
            title={hi ? "उपयोगकर्ता और अधिकार" : "Users & Access Control"}
            subtitle={
              hi
                ? "भूमिका, लॉगिन चालू/बंद, बैच और अधिकार यहाँ से तय होते हैं। Admin और Principal को सभी बैच अपने आप मिलते हैं — बैच के टिक शिक्षक/स्टाफ के लिए हैं। टिक बदलकर सहेजिए दबाइए।"
                : "Roles, active login, batches and rights are set here. Admin and Principal get every batch automatically — batch ticks are for teachers/staff. Change the ticks, then press Save."
            }
          />
          {rightsError && (
            <div className="mb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-rose-800 dark:text-rose-200 text-sm">
              <span className="break-words">
                {(hi
                  ? "बैच और अधिकार की सूची नहीं खुल सकी, इसलिए टिक सहेजना बंद है: "
                  : "The batch and rights list could not be loaded, so saving ticks is off: ") +
                  rightsError}
              </span>
              <Button size="sm" variant="secondary" onClick={loadAdminData}>
                <RefreshCw size={13} /> {hi ? "फिर से देखिए" : "Try again"}
              </Button>
            </div>
          )}
          <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
            {profiles.map((p) => (
              <div key={p.id} className="py-3.5 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div>
                    <div className="text-sm font-medium text-slate-900 dark:text-white">
                      {p.name}
                      {!p.active && (
                        <span className="ml-2">
                          <StatusText tone="danger">
                            {hi ? "बंद है" : "Disabled"}
                          </StatusText>
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500">{p.email || p.id}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Select
                      disabled={p.id === profile?.id}
                      value={p.role}
                      onChange={(e) =>
                        updateUserRole(p, e.target.value as Role, p.active)
                      }
                      className="w-36"
                    >
                      <option value="admin">{roleLabel("admin")}</option>
                      <option value="principal">{roleLabel("principal")}</option>
                      <option value="teacher">{roleLabel("teacher")}</option>
                      <option value="staff">{roleLabel("staff")}</option>
                      <option value="student">{roleLabel("student")}</option>
                    </Select>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={p.id === profile?.id}
                      onClick={() => updateUserRole(p, p.role, !p.active)}
                    >
                      <Shield size={13} />{" "}
                      {p.active
                        ? hi
                          ? "बंद कीजिए"
                          : "Disable"
                        : hi
                          ? "चालू कीजिए"
                          : "Enable"}
                    </Button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                      {hi ? "बैच" : "Batches"}
                    </div>
                    {batches.filter((b) => b.active).length === 0 ? (
                      <p className="text-xs text-slate-500">
                        {hi ? "कोई सक्रिय बैच नहीं है।" : "No active batches."}
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-x-4 gap-y-1">
                        {batches
                          .filter((b) => b.active)
                          .map((b) => (
                            <label
                              key={b.id}
                              className="flex items-center gap-2 cursor-pointer min-h-[36px] text-sm text-slate-800 dark:text-slate-100"
                            >
                              <input
                                type="checkbox"
                                disabled={!rightsLoaded || savingAccessId === p.id}
                                checked={(profileBatches[p.id] || []).includes(b.id)}
                                onChange={(e) =>
                                  toggleInMap(
                                    setProfileBatches,
                                    p.id,
                                    b.id,
                                    e.target.checked
                                  )
                                }
                                className="w-5 h-5 accent-emerald-700 shrink-0"
                              />
                              {b.name}
                            </label>
                          ))}
                      </div>
                    )}
                  </div>
                  <div>
                    <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                      {hi ? "अधिकार" : "Rights"}
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1">
                      {RIGHT_NAMES.map((right) => (
                        <label
                          key={right}
                          className="flex items-center gap-2 cursor-pointer min-h-[36px] text-sm text-slate-800 dark:text-slate-100"
                        >
                          <input
                            type="checkbox"
                            disabled={!rightsLoaded || savingAccessId === p.id}
                            checked={(profileRights[p.id] || []).includes(right)}
                            onChange={(e) =>
                              toggleInMap(
                                setProfileRights,
                                p.id,
                                right,
                                e.target.checked
                              )
                            }
                            className="w-5 h-5 accent-emerald-700 shrink-0"
                          />
                          {rightLabel(right)}
                        </label>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    disabled={
                      !rightsLoaded ||
                      savingAccessId === p.id ||
                      !accessDirty(p.id)
                    }
                    onClick={() => saveProfileAccess(p)}
                  >
                    {savingAccessId === p.id
                      ? hi
                        ? "सहेजा जा रहा है…"
                        : "Saving…"
                      : hi
                        ? "बैच और अधिकार सहेजिए"
                        : "Save batches & rights"}
                  </Button>
                  {rightsLoaded && accessDirty(p.id) && (
                    <span className="text-xs text-amber-700 dark:text-amber-400">
                      {hi
                        ? "बदलाव अभी सहेजा नहीं गया है।"
                        : "Changes are not saved yet."}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {tab === "upi" && isAdmin && <UpiSettingsSection />}

      {tab === "brand" && isAdmin && (
        <Card className="max-w-md">
          <SectionHeader
            title={hi ? "अकादमी लोगो" : "Academy Logo"}
            subtitle={
              hi
                ? "यह लोगो मेनू, लॉगिन, रसीद और पहचान-पत्र पर दिखता है।"
                : "Displayed across sidebar, login, receipts, and ID cards."
            }
          />
          <div className="flex items-center gap-4 mb-4">
            <img
              src={logoSrc}
              alt={hi ? "वर्तमान लोगो" : "Current logo"}
              className="w-16 h-16 rounded-xl object-cover border border-slate-200"
            />
            <label className="inline-flex items-center gap-2 px-4 py-2 min-h-[40px] rounded-lg bg-navy-900 text-white text-xs font-medium cursor-pointer">
              <ImageIcon size={14} />{" "}
              {hi ? "नया लोगो चुनिए" : "Upload New Logo"}
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleLogoUpload(f);
                }}
              />
            </label>
          </div>
        </Card>
      )}

      {tab === "birthday" && isAdmin && (
        <Card className="max-w-xl">
          <SectionHeader
            title={hi ? "जन्मदिन संदेश" : "Birthday SMS Template"}
            subtitle={
              hi
                ? "डैशबोर्ड पर आज के जन्मदिन पर शुभकामना भेजने का बटन दबाने पर ही यह संदेश SMS सूची में जाएगा — अपने आप नहीं जाता।"
                : "This message goes to the SMS list only when the birthday wishes button is pressed on the dashboard — it is not sent automatically."
            }
          />
          <div className="space-y-3.5">
            <Field
              label={hi ? "संदेश" : "Template"}
              hint={
                hi
                  ? "{naam} की जगह पूरा नाम, जैसा लिखा है, वैसा ही आएगा।"
                  : "The full name, exactly as written, will appear in place of {naam}."
              }
            >
              <Textarea
                value={birthdayTemplate}
                onChange={(e) => setBirthdayTemplate(e.target.value)}
                rows={3}
                placeholder={DEFAULT_BIRTHDAY_TEMPLATE}
              />
            </Field>
            {!birthdayTemplate.includes("{naam}") && (
              <div className="text-xs text-rose-600 dark:text-rose-400 font-medium">
                {hi
                  ? "चेतावनी: संदेश में {naam} नहीं है — संदेश में नाम नहीं आएगा।"
                  : "Warning: the template has no {naam} — the name will not appear in the message."}
              </div>
            )}
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-[#243651] space-y-1.5">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                {hi
                  ? `उदाहरण (${BIRTHDAY_PREVIEW_NAME} के नाम के साथ)`
                  : `Example (with the name ${BIRTHDAY_PREVIEW_NAME})`}
              </div>
              <div className="text-sm text-slate-800 dark:text-slate-100 break-words">
                {birthdayPreview || "—"}
              </div>
              <div
                className={`text-[11px] tabular-nums ${
                  birthdayTooLong
                    ? "text-rose-600 dark:text-rose-400 font-medium"
                    : "text-slate-500 dark:text-slate-400"
                }`}
              >
                {birthdayPreview.length}/{SMS_CHAR_LIMIT}{" "}
                {hi ? "अक्षर" : "characters"} · {birthdaySmsCount} SMS
                {birthdayTooLong
                  ? hi
                    ? ` — चेतावनी: ${SMS_CHAR_LIMIT} अक्षर से अधिक है, ${birthdaySmsCount} SMS लगेंगे। नाम लंबा हो तो संदेश और लंबा होगा।`
                    : ` — warning: longer than ${SMS_CHAR_LIMIT} characters, so ${birthdaySmsCount} SMS will be used. A longer name will make it longer still.`
                  : hi
                    ? " — एक SMS में जाएगा। नाम लंबा हो तो अक्षर बढ़ सकते हैं।"
                    : " — fits in one SMS. A longer name may add characters."}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button disabled={birthdaySaving} onClick={saveBirthdayTemplate}>
                <Cake size={14} />{" "}
                {birthdaySaving
                  ? hi
                    ? "सहेजा जा रहा है…"
                    : "Saving…"
                  : hi
                    ? "संदेश सहेजिए"
                    : "Save Template"}
              </Button>
              <Button
                variant="secondary"
                disabled={birthdaySaving}
                onClick={() => setBirthdayTemplate(DEFAULT_BIRTHDAY_TEMPLATE)}
              >
                {hi ? "मूल संदेश पर लाइए" : "Restore Default"}
              </Button>
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              {hi ? "मूल संदेश: " : "Default: "}
              {DEFAULT_BIRTHDAY_TEMPLATE}
              {hi
                ? " — मूल संदेश पर लाने के बाद सहेजना होगा।"
                : " — after restoring the default, please save."}
            </div>
          </div>
        </Card>
      )}

      {tab === "history" && (
        <Card>
          <SectionHeader
            title={hi ? "गतिविधि विवरण" : "Activity Audit Log"}
            subtitle={
              hi
                ? "किसने, कब, क्या बदला। जहाँ पहले की जानकारी सहेजी गई है, वहाँ एडमिन उस बदलाव को वापस ले सकता है और वापस लिए बदलाव को फिर से लगा सकता है।"
                : "Who changed what, and when. Where the earlier data was saved, the Admin can undo that change and redo an undone change."
            }
            action={
              <Button size="sm" variant="secondary" onClick={exportLogsCSV}>
                <Download size={14} /> CSV
              </Button>
            }
          />
          <div className="flex flex-col sm:flex-row gap-2 mb-3">
            <div className="flex-1">
              <Input
                value={logQuery}
                onChange={(e) => setLogQuery(e.target.value)}
                placeholder={
                  hi
                    ? "विवरण, नाम या तालिका खोजें…"
                    : "Search description, name, or table…"
                }
              />
            </div>
            <div className="sm:w-44">
              <Select
                value={logAction}
                onChange={(e) => setLogAction(e.target.value)}
                aria-label={hi ? "कार्रवाई छाँटें" : "Filter by action"}
              >
                <option value="all">
                  {hi ? "सभी कार्रवाइयाँ" : "All actions"}
                </option>
                {logActions.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mb-2 tabular-nums">
            {hi
              ? `${filteredLogs.length} गतिविधियाँ दिख रही हैं`
              : `Showing ${filteredLogs.length} activities`}
          </div>
          <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
            {filteredLogs.map((l) => {
              const check = checkUndo(l);
              const canUndo = check.ok || checkUndoCreate(l);
              const redoCheck = checkRedo(l);
              const confirming = undoConfirmId === l.id;
              const confirmingRedo = redoConfirmId === l.id;
              return (
                <div
                  key={l.id}
                  className="py-2.5 flex items-start justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-slate-800 dark:text-slate-100 break-words">
                      {l.description || `${l.action} ${l.table_name}`}
                    </div>
                    <div className="text-slate-500 mt-0.5 tabular-nums">
                      {l.actor_name || (hi ? "व्यवस्था" : "System")} ·{" "}
                      {formatDate(l.created_at, lang)} ·{" "}
                      {new Date(l.created_at).toLocaleTimeString(
                        hi ? "hi-IN" : "en-IN",
                        { hour: "2-digit", minute: "2-digit" }
                      )}
                      {l.table_name ? ` · ${l.table_name}` : ""}
                    </div>
                    {isAdmin && !canUndo && !l.undone && (
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {undoBlockLabel(check.reason, hi)}
                      </div>
                    )}
                    {confirming && (
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <span className="text-[11px] text-rose-700 dark:text-rose-300">
                          {hi
                            ? "रिकॉर्ड पहले जैसी स्थिति में रख दिया जाएगा। पक्का?"
                            : "The record will be put back as it was. Sure?"}
                        </span>
                        <Button
                          size="sm"
                          variant="danger"
                          disabled={undoingId === l.id}
                          onClick={() => handleUndo(l)}
                        >
                          {undoingId === l.id
                            ? hi
                              ? "वापस लिया जा रहा है…"
                              : "Undoing…"
                            : hi
                              ? "हाँ, वापस लीजिए"
                              : "Yes, undo"}
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={undoingId === l.id}
                          onClick={() => setUndoConfirmId(null)}
                        >
                          {hi ? "रद्द करें" : "Cancel"}
                        </Button>
                      </div>
                    )}
                    {confirmingRedo && (
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <span className="text-[11px] text-rose-700 dark:text-rose-300">
                          {hi
                            ? "वापस लिया बदलाव फिर से लग जाएगा। पक्का?"
                            : "The undone change will be applied again. Sure?"}
                        </span>
                        <Button
                          size="sm"
                          variant="danger"
                          disabled={undoingId === l.id}
                          onClick={() => handleRedo(l)}
                        >
                          {undoingId === l.id
                            ? hi
                              ? "फिर से लगाया जा रहा है…"
                              : "Redoing…"
                            : hi
                              ? "हाँ, फिर से लगाइए"
                              : "Yes, redo"}
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={undoingId === l.id}
                          onClick={() => setRedoConfirmId(null)}
                        >
                          {hi ? "रद्द करें" : "Cancel"}
                        </Button>
                      </div>
                    )}
                    {isAdmin && l.undone && !redoCheck.ok && (
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {redoBlockLabel(redoCheck.reason, hi)}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {l.undone ? (
                      <StatusText tone="warning">
                        {hi ? "वापस लिया गया" : "Undone"}
                      </StatusText>
                    ) : (
                      <StatusText tone="neutral">{l.action}</StatusText>
                    )}
                    {isAdmin && canUndo && !confirming && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => setUndoConfirmId(l.id)}
                      >
                        <Undo2 size={13} /> {hi ? "वापस लें" : "Undo"}
                      </Button>
                    )}
                    {isAdmin && l.undone && redoCheck.ok && !confirmingRedo && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => setRedoConfirmId(l.id)}
                      >
                        <Redo2 size={13} /> {hi ? "फिर से लगाइए" : "Redo"}
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
            {filteredLogs.length === 0 && (
              <div className="py-8 text-center text-xs text-slate-500 flex flex-col items-center gap-2">
                <History size={20} className="text-slate-400" />
                {logs.length === 0
                  ? hi
                    ? "अभी कोई गतिविधि दर्ज नहीं है"
                    : "No audit entries yet"
                  : hi
                    ? "इस खोज से कोई गतिविधि नहीं मिली"
                    : "No activity matches this search"}
              </div>
            )}
          </div>
          {isAdmin && (
            <div className="mt-5 pt-4 border-t border-slate-100 dark:border-[#1A2940]">
              <div className="text-sm font-semibold text-slate-900 dark:text-white inline-flex items-center gap-1.5">
                <Trash2 size={15} /> {hi ? "कचरा — हटाए गए रिकॉर्ड" : "Trash — Deleted Records"}
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {hi
                  ? "हटाया गया रिकॉर्ड यहाँ से वापस लाया जा सकता है। वापस लाना आसान रखा गया है।"
                  : "A deleted record can be brought back from here. Restoring is kept easy."}
              </p>
              {!trashLoaded ? (
                <p className="text-xs text-slate-500 mt-2">{hi ? "लोड हो रहा है…" : "Loading…"}</p>
              ) : trashRows.length === 0 ? (
                <p className="text-xs text-slate-500 mt-2">
                  {hi ? "कचरे में कुछ नहीं है।" : "The trash is empty."}
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-[#1A2940] mt-1">
                  {trashRows.map((row) => (
                    <div
                      key={`${row.table}-${row.id}`}
                      className="py-2.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-slate-800 dark:text-slate-100 truncate">
                          {row.name}
                        </div>
                        <div className="text-slate-500 tabular-nums">
                          {hi
                            ? TRASH_TABLES.find(([t]) => t === row.table)?.[1]
                            : TRASH_TABLES.find(([t]) => t === row.table)?.[2]}
                          {row.deleted_at
                            ? ` · ${formatDate(row.deleted_at, lang)}`
                            : ""}
                        </div>
                      </div>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={restoringId === row.id}
                        onClick={() => restoreTrash(row)}
                      >
                        <Undo2 size={13} />{" "}
                        {restoringId === row.id
                          ? hi
                            ? "वापस लाया जा रहा है…"
                            : "Restoring…"
                          : hi
                            ? "वापस लाइए"
                            : "Restore"}
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          {logsHasMore && (
            <div className="mt-3">
              <Button
                size="sm"
                variant="secondary"
                className="w-full"
                disabled={logsLoadingMore}
                onClick={loadMoreLogs}
              >
                {logsLoadingMore
                  ? hi
                    ? "लोड हो रहा है…"
                    : "Loading…"
                  : hi
                    ? "और पुरानी गतिविधियाँ दिखाइए"
                    : "Show older activity"}
              </Button>
            </div>
          )}
        </Card>
      )}
    </div>
  );
};
export default SettingsView;
