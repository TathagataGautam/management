import React, { useEffect, useRef, useState } from "react";
import { queueSmsBatch, shareText } from "../lib/smsBridge";
import { downloadElementImage, shareElementImage } from "../lib/docImage";
import { useI18n } from "../lib/i18n";
import { useAppData } from "../lib/appContext";
import {
  Award,
  Download,
  ImageDown,
  Medal,
  Send,
  FileText,
  IdCard,
  MessageCircle,
  Plus,
  Printer,
  Share2,
  Ticket,
  Trash2,
} from "lucide-react";
import { sb } from "../lib/supabase";
import { usePhotoUrl } from "../lib/photo";
import type { Batch, Student } from "../lib/types";
import {
  ACADEMY_INFO,
  downloadFile,
  formatDate,
  formatINR,
  formatMonthLabel,
  todayISO,
  whatsappUrl,
} from "../lib/utils";
import { Button, Field, Input, Select, Sheet, useToast } from "./ui/Primitives";
import { TimeSelect } from "./TimeSelect";
import {
  renderSmsTemplate,
  renderTemplate,
  renderTemplateText,
  smsFirstName,
  smsMobile,
  templateLines,
} from "../lib/templates";

/**
 * विद्यार्थी दस्तावेज़ — प्रवेश पत्र, प्रमाण-पत्र, पहचान-पत्र।
 * नियम (पुराने academy-manage से): दस्तावेज़ हमेशा देवनागरी, letterhead पर
 * logo + तथागत PSC Academy + पता/फ़ोन + सुनहरी रेखा, शर्तें हिंदी क्रमांकित,
 * नाम जैसा लिखा है वैसा ही, हस्ताक्षर रेखा, छपाई A4 एक पन्ना, बटन छोटे।
 */

export type StudentDocType = "letter" | "certificate" | "admit" | "id";

const DOC_TITLES: Record<StudentDocType, string> = {
  letter: "प्रवेश पत्र",
  certificate: "प्रमाण-पत्र",
  // प्रवेश पत्र (admission letter) से अलग साफ़ नाम
  admit: "परीक्षा प्रवेश-पत्र",
  id: "पहचान-पत्र",
};

export type DocLang = "hi" | "en";

const DOC_TITLES_EN: Record<StudentDocType, string> = {
  letter: "Admission Letter",
  certificate: "Certificate",
  admit: "Exam Admit Card",
  id: "Identity Card",
};

/* परीक्षा प्रवेश-पत्र की एक पंक्ति — विषय / तारीख़ / समय।
   स्रोत: exam_sheets (तिथि-पत्रक, rows jsonb) या tests (विषय + तारीख़),
   दोनों न हों तो हाथ से भरी पंक्तियाँ। */
export interface AdmitRow {
  subject: string;
  date: string;
  start_time: string;
  end_time: string;
}

interface AdmitSource {
  id: string;
  kind: "sheet" | "test";
  title: string;
  rows: AdmitRow[];
  note: string;
}

const emptyAdmitRow = (): AdmitRow => ({
  subject: "",
  date: todayISO(),
  start_time: "",
  end_time: "",
});

const asText = (v: unknown): string =>
  v === null || v === undefined ? "" : String(v);

/** "14:30" / "14:30:00" -> "2:30 अपराह्न"; पहले से लिखा समय वैसा ही। */
const formatTimeHi = (v?: string | null): string => {
  const raw = (v || "").trim();
  if (!raw) return "—";
  const m = raw.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (!m) return raw.replace(/\bAM\b/i, "पूर्वाह्न").replace(/\bPM\b/i, "अपराह्न");
  const h24 = Number(m[1]);
  const suffix = h24 < 12 ? "पूर्वाह्न" : "अपराह्न";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${m[2]} ${suffix}`;
};

/** तारीख़ + दिन, देवनागरी में — जैसे "05 जन॰ 2027, मंगलवार" */
const formatDateDayHi = (iso?: string | null): string => {
  if (!iso) return "—";
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
  if (Number.isNaN(d.getTime())) return iso;
  const day = d.toLocaleDateString("hi-IN", { weekday: "long" });
  return `${formatDate(iso, "hi")}, ${day}`;
};

const formatTimeDoc = (v: string | null | undefined, lang: DocLang): string => {
  if (lang === "hi") return formatTimeHi(v);
  const raw = (v || "").trim();
  if (!raw) return "—";
  const m = raw.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (!m) return raw;
  const h24 = Number(m[1]);
  return `${h24 % 12 === 0 ? 12 : h24 % 12}:${m[2]} ${h24 < 12 ? "AM" : "PM"}`;
};

const formatDateDayDoc = (iso: string | null | undefined, lang: DocLang): string => {
  if (lang === "hi") return formatDateDayHi(iso);
  if (!iso) return "—";
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${formatDate(iso, "en")}, ${d.toLocaleDateString("en-IN", { weekday: "long" })}`;
};

/** तिथि-पत्रक का समय ("10:00 AM" / "14:30:00") time-input के "HH:MM" में। */
const normalizeTimeInput = (v: unknown): string => {
  const raw = asText(v).trim();
  const m = raw.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/i);
  if (!m) return raw;
  let h = Number(m[1]);
  const ap = (m[3] || "").toUpperCase();
  if (ap === "PM" && h < 12) h += 12;
  if (ap === "AM" && h === 12) h = 0;
  return `${String(h).padStart(2, "0")}:${m[2]}`;
};

const escapeHtml = (v: string): string =>
  v.replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string
  );

export const CERT_TYPES = {
  merit: "योग्यता प्रमाण-पत्र",
  participation: "भागीदारी प्रमाण-पत्र",
  completion: "पाठ्यक्रम पूर्ण प्रमाण-पत्र",
  character: "चरित्र प्रमाण-पत्र",
  other: "प्रमाण-पत्र",
} as const;
export type CertType = keyof typeof CERT_TYPES;

export const CERT_TYPES_EN: Record<CertType, string> = {
  merit: "Merit Certificate",
  participation: "Participation Certificate",
  completion: "Course Completion Certificate",
  character: "Character Certificate",
  other: "Certificate",
};

/* Letterhead का ढाँचा — पर्दे, छपाई और डाउनलोड तीनों में यही CSS चलती है। */
const DOC_CSS = `
.tpa-doc{background:#fff;color:#1c2b1e;font-family:"Noto Sans Devanagari",system-ui,sans-serif;
  font-size:14px;line-height:1.6;border:1px solid #d8e2d9;border-radius:12px;padding:22px}
.tpa-doc .lh-head{display:flex;align-items:center;gap:12px;padding-bottom:8px;border-bottom:2.5px solid #c8a23a}
.tpa-doc .lh-logo{flex:0 0 auto;width:56px;height:56px;border-radius:50%;object-fit:cover;border:2px solid #c8a23a;background:#fff}
.tpa-doc .lh-name{font-size:21px;font-weight:800;color:#14532d;line-height:1.25}
.tpa-doc .lh-sub{font-size:12.5px;color:#5f7266;line-height:1.5}
.tpa-doc .lh-title{display:flex;justify-content:space-between;align-items:baseline;gap:10px;flex-wrap:wrap;margin:10px 0 4px}
.tpa-doc .lh-title h2{margin:0;font-size:18px;color:#14532d}
.tpa-doc .lh-meta{font-size:12.5px;color:#5f7266;text-align:right}
.tpa-doc .lh-cols{display:flex;gap:14px;align-items:flex-start}
.tpa-doc .lh-main{flex:1;min-width:0}
.tpa-doc .lh-photo{flex:0 0 auto;width:96px;height:118px;border:1.5px solid #14532d;border-radius:8px;overflow:hidden;
  display:flex;align-items:center;justify-content:center;color:#5f7266;font-size:13px;background:#f2f9f4}
.tpa-doc .lh-photo img{width:100%;height:100%;object-fit:cover;display:block}
.tpa-doc .lh-row{display:flex;justify-content:space-between;gap:16px;padding:5px 0;border-bottom:1px dotted #cbd5c9}
.tpa-doc .lh-row span{color:#5f7266}
.tpa-doc .lh-row b{text-align:right;overflow-wrap:anywhere}
.tpa-doc .lh-terms{font-size:13px;line-height:1.65;margin:6px 0 0;padding-left:20px}
.tpa-doc .lh-terms li{margin:2px 0}
.tpa-doc .lh-sign{display:flex;justify-content:space-between;gap:24px;margin-top:40px;font-size:13px}
.tpa-doc .lh-sign div{flex:1;border-top:1px solid #1c2b1e;padding-top:5px;text-align:center}
.tpa-doc .lh-foot{margin-top:14px;padding-top:8px;border-top:1.5px solid #c8a23a;font-size:12px;color:#5f7266;text-align:center;line-height:1.6}
.tpa-doc .lh-center{text-align:center}
.tpa-doc .lh-muted{color:#5f7266;font-size:12.5px}
.tpa-doc .lh-big{font-size:20px;font-weight:800;color:#14532d;margin:6px 0}
.tpa-doc .lh-table{width:100%;border-collapse:collapse;margin:10px 0;font-size:13.5px}
.tpa-doc .lh-table th,.tpa-doc .lh-table td{border:1px solid #cbd5c9;padding:6px 8px;text-align:left;vertical-align:top}
.tpa-doc .lh-table th{background:#f2f9f4;color:#14532d;font-weight:700}
.tpa-doc .lh-table td.num{text-align:center;width:34px}
.tpa-doc .id-box{max-width:340px;margin:14px auto 0;border:1.5px solid #14532d;border-radius:14px;padding:16px}
.tpa-doc .id-photo{width:96px;height:118px;margin:0 auto 8px;border:1.5px solid #14532d;border-radius:8px;overflow:hidden;
  display:flex;align-items:center;justify-content:center;color:#5f7266;font-size:13px;background:#f2f9f4}
.tpa-doc .id-photo img{width:100%;height:100%;object-fit:cover;display:block}
@media screen and (max-width:640px){
  .tpa-doc{padding:14px;font-size:13.5px}
  .tpa-doc .lh-head{gap:10px}
  .tpa-doc .lh-logo{width:44px;height:44px}
  .tpa-doc .lh-name{font-size:17px}
  .tpa-doc .lh-cols{flex-direction:column-reverse}
  .tpa-doc .lh-photo{margin:0 auto}
  .tpa-doc .lh-row{gap:10px}
  .tpa-doc .lh-sign{gap:12px}
  .tpa-doc .lh-table{font-size:12px}
  .tpa-doc .lh-table th,.tpa-doc .lh-table td{padding:5px}
  .tpa-doc .id-box{padding:12px}
}
@media print{
  @page{size:A4;margin:12mm}
  body{background:#fff}
  .tpa-doc{border:0;border-radius:0;padding:0;width:100%;max-width:186mm;margin:0 auto;
    break-inside:avoid;page-break-inside:avoid}
}
`;

const absUrl = (src?: string | null): string => {
  if (!src) return "";
  try {
    return new URL(src, window.location.href).href;
  } catch {
    return src;
  }
};

const parentMobileOf = (s: Student): string =>
  s.father_mobile || s.mother_mobile || s.mobile || "";

/** महीने की फीस साफ़: अपनी तय फीस हो तो वही, वरना बैच की फीस − छूट। */
const feeRowsOf = (
  s: Student,
  batch?: Batch,
  lang: DocLang = "hi"
): Array<[string, string]> => {
  const own = s.fee_amount != null && Number(s.fee_amount) > 0;
  const base = own
    ? Number(s.fee_amount)
    : Number(batch?.monthly_fee ?? batch?.fee_amount ?? 0);
  const discount = Number(s.discount || 0);
  if (base <= 0)
    return [
      lang === "hi"
        ? ["मासिक फीस", "अकादमी में तय करके बता दी जाएगी"]
        : ["Monthly Fee", "To be decided at the academy"],
    ];
  const rows: Array<[string, string]> = [];
  if (!own)
    rows.push([
      lang === "hi" ? "बैच की मासिक फीस" : "Batch Monthly Fee",
      formatINR(base),
    ]);
  if (discount > 0)
    rows.push([lang === "hi" ? "छूट" : "Discount", formatINR(discount)]);
  rows.push([
    lang === "hi" ? "मासिक फीस (देय)" : "Monthly Fee (Payable)",
    formatINR(Math.max(0, base - discount)),
  ]);
  return rows;
};

const Letterhead: React.FC<{
  logoSrc: string;
  title: string;
  meta: string;
  lang?: DocLang;
}> = ({ logoSrc, title, meta, lang = "hi" }) => (
  <>
    <div className="lh-head">
      <img className="lh-logo" src={absUrl(logoSrc)} alt="" />
      <div>
        <div className="lh-name">
          {lang === "hi" ? ACADEMY_INFO.nameHi : ACADEMY_INFO.nameEn}
        </div>
        <div className="lh-sub">
          {lang === "hi" ? ACADEMY_INFO.addressHi : ACADEMY_INFO.addressEn} ·{" "}
          {lang === "hi" ? "फ़ोन" : "Phone"} {ACADEMY_INFO.phone}
        </div>
      </div>
    </div>
    <div className="lh-title">
      <h2>{title}</h2>
      <div className="lh-meta">{meta}</div>
    </div>
  </>
);

const DocFoot: React.FC<{ text: string }> = ({ text }) => (
  <div className="lh-foot" style={{ whiteSpace: "pre-line" }}>
    {text}
  </div>
);

const Rows: React.FC<{ rows: Array<[string, string]> }> = ({ rows }) => (
  <>
    {rows
      .filter(([, v]) => !!v)
      .map(([label, value]) => (
        <div className="lh-row" key={label}>
          <span>{label}</span>
          <b>{value}</b>
        </div>
      ))}
  </>
);


/** Dastavej ki bhasha chunav — pravesh patra hamesha Hindi. */
export const DocLangToggle: React.FC<{
  value: DocLang;
  onChange: (v: DocLang) => void;
  hi: boolean;
  disabled?: boolean;
}> = ({ value, onChange, hi, disabled }) => (
  <div className="flex items-center gap-2 w-full sm:w-auto">
    <span className="text-xs text-slate-500 shrink-0">
      {hi ? "दस्तावेज़ की भाषा:" : "Document language:"}
    </span>
    {(["hi", "en"] as DocLang[]).map((l) => (
      <Button
        key={l}
        size="sm"
        className="flex-1 sm:flex-none"
        variant={value === l ? "primary" : "secondary"}
        disabled={disabled}
        onClick={() => onChange(l)}
      >
        {l === "hi" ? "हिंदी" : "English"}
      </Button>
    ))}
  </div>
);

/**
 * Dastavej ki chhavi sajha/utaarna (docImage) + chhapai.
 * Sajha na ho sake to chhavi utaar di jati hai.
 */
export const DocImageButtons: React.FC<{
  targetRef: React.RefObject<HTMLDivElement | null>;
  filename: string;
  title: string;
  hi: boolean;
  onBefore?: () => boolean;
}> = ({ targetRef, filename, title, hi, onBefore }) => {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const run = async (mode: "share" | "download") => {
    if (onBefore && !onBefore()) return;
    const el = targetRef.current;
    if (!el || busy) return;
    setBusy(true);
    try {
      if (mode === "share") {
        const ok = await shareElementImage(el, filename, title);
        if (!ok) {
          await downloadElementImage(el, filename);
          toast(
            hi
              ? "साझा नहीं हो सका, इसलिए छवि उतार दी गई है।"
              : "Sharing was not available, so the image has been downloaded.",
            { tone: "success" }
          );
        }
      } else {
        await downloadElementImage(el, filename);
        toast(hi ? "छवि उतार दी गई है।" : "Image downloaded.", {
          tone: "success",
        });
      }
    } catch {
      toast(
        hi
          ? "छवि नहीं बन सकी। कृपया छापिए या डाउनलोड कीजिए।"
          : "The image could not be made. Please print or download instead.",
        { tone: "error" }
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button size="sm" variant="secondary" disabled={busy} onClick={() => run("share")}>
        <Share2 size={13} />{" "}
        {busy
          ? hi ? "छवि बन रही है…" : "Making image…"
          : hi ? "छवि साझा कीजिए" : "Share Image"}
      </Button>
      <Button size="sm" variant="secondary" disabled={busy} onClick={() => run("download")}>
        <ImageDown size={13} /> {hi ? "छवि उतारिए" : "Download Image"}
      </Button>
    </>
  );
};

/** Chhapai ke liye swatantra panna (ek ya kai dastavej, har ek alag panna). */
export const printDocHtml = (
  title: string,
  bodyHtml: string,
  hi: boolean,
  onBlocked: () => void
): void => {
  const w = window.open("", "_blank");
  if (!w) {
    onBlocked();
    return;
  }
  w.document.write(
    `<!doctype html><html lang="${hi ? "hi" : "en"}"><head><meta charset="utf-8">` +
      `<meta name="viewport" content="width=device-width, initial-scale=1">` +
      `<title>${escapeHtml(title)}</title><style>body{margin:16px;background:#fff}${DOC_CSS}` +
      `.tpa-page{break-after:page;page-break-after:always}.tpa-page:last-child{break-after:auto;page-break-after:auto}` +
      `</style></head><body>${bodyHtml}</body></html>`
  );
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 350);
};

const parentSmsRows = (
  students: Student[],
  make: (s: Student) => { message: string; dedupeKey: string } | null,
  kind: string,
  createdBy?: string | null
) =>
  students
    .filter((st) => st.active)
    .map((st) => {
      const mobile = smsMobile(parentMobileOf(st));
      const made = mobile ? make(st) : null;
      if (!mobile || !made) return null;
      return {
        kind,
        mobile,
        message: made.message,
        studentId: st.id,
        dedupeKey: made.dedupeKey,
        createdBy: createdBy || null,
      };
    })
    .filter(Boolean) as Array<{
    kind: string;
    mobile: string;
    message: string;
    studentId: string;
    dedupeKey: string;
    createdBy: string | null;
  }>;

export const StudentDocumentSheet: React.FC<{
  student: Student | null;
  batch?: Batch;
  logoSrc: string;
  initialType: StudentDocType;
  onClose: () => void;
}> = ({ student: s, batch, logoSrc, initialType, onClose }) => {
  const { toast } = useToast();
  const { lang } = useI18n();
  const { settings } = useAppData();
  // Sharten Settings ke Templates hisse se — pravesh-patra par
  // hamesha Hindi Devanagari.
  const admissionTerms = templateLines(settings, "admission_terms_hi");
  const hi = lang === "hi";
  const docRef = useRef<HTMLDivElement>(null);
  const [type, setType] = useState<StudentDocType>(initialType);
  // Dastavej ki bhasha alag se chuni jati hai; pravesh patra
  // (admission letter) hamesha Hindi Devanagari rahega.
  const [docLang, setDocLang] = useState<DocLang>("hi");
  const dl: DocLang = type === "letter" ? "hi" : docLang;
  const dhi = dl === "hi";
  const [certType, setCertType] = useState<CertType>("merit");
  const [certReason, setCertReason] = useState("");
  const [certDate, setCertDate] = useState(todayISO());
  // फ़ोटो private bucket में है — signed URL से आएगी (ID/पत्र में वही)
  const rawPhotoSrc = usePhotoUrl(s?.photo_url);
  const [failedPhotoSrc, setFailedPhotoSrc] = useState<string | null>(null);
  const photoSrc = rawPhotoSrc && rawPhotoSrc !== failedPhotoSrc ? rawPhotoSrc : null;

  /* परीक्षा प्रवेश-पत्र */
  const [admitSources, setAdmitSources] = useState<AdmitSource[]>([]);
  const [admitSourceId, setAdmitSourceId] = useState("manual");
  const [admitTitle, setAdmitTitle] = useState("");
  const [admitRows, setAdmitRows] = useState<AdmitRow[]>([emptyAdmitRow()]);
  const [admitNote, setAdmitNote] = useState("");
  const [admitLoading, setAdmitLoading] = useState(false);
  const [admitMsg, setAdmitMsg] = useState("");
  const admitLoadedFor = useRef<string | null>(null);

  useEffect(() => {
    if (s) {
      setType(initialType);
      setCertType("merit");
      setCertReason("");
      setCertDate(todayISO());
      setAdmitSources([]);
      setAdmitSourceId("manual");
      setAdmitTitle("");
      setAdmitRows([emptyAdmitRow()]);
      setAdmitNote("");
      setAdmitMsg("");
      admitLoadedFor.current = null;
    }
  }, [s, initialType]);

  const applyAdmitSource = (src: AdmitSource | null) => {
    if (!src) {
      setAdmitSourceId("manual");
      return;
    }
    setAdmitSourceId(src.id);
    setAdmitTitle(src.title);
    setAdmitRows(src.rows.length ? src.rows.map((r) => ({ ...r })) : [emptyAdmitRow()]);
    setAdmitNote(src.note || "");
  };

  /* तिथि-पत्रक (exam_sheets) पहले, फिर टेस्ट (tests) — विद्यार्थी के बैच के।
     कोई table/migration न हो तो हाथ से भरने का रास्ता रहता है, app नहीं टूटता।
     एक विद्यार्थी के लिए एक ही बार लोड होता है, ताकि हाथ के बदलाव न मिटें। */
  useEffect(() => {
    if (!s || type !== "admit") return;
    if (admitLoadedFor.current === s.id) return;
    admitLoadedFor.current = s.id;
    if (!s.batch_id) {
      setAdmitMsg(hi ? "विद्यार्थी का बैच दर्ज नहीं है — विषय और तारीख़ हाथ से भरिए।" : "The student has no batch recorded — please fill in the subjects and dates by hand.");
      return;
    }
    let cancelled = false;
    setAdmitLoading(true);
    (async () => {
      const [sheetRes, testRes] = await Promise.all([
        sb
          .from("exam_sheets")
          .select("id,title,rows,note,created_at")
          .eq("batch_id", s.batch_id)
          .is("deleted_at", null)
          .order("created_at", { ascending: false })
          .limit(10),
        sb
          .from("tests")
          .select("id,title,test_date,subjects,note")
          .eq("batch_id", s.batch_id)
          .is("deleted_at", null)
          .order("test_date", { ascending: false })
          .limit(10),
      ]);
      if (cancelled) return;
      const sources: AdmitSource[] = [];
      for (const row of (sheetRes.data || []) as Array<Record<string, unknown>>) {
        const rawRows = Array.isArray(row.rows) ? row.rows : [];
        sources.push({
          id: `sheet:${asText(row.id)}`,
          kind: "sheet",
          title: asText(row.title),
          note: asText(row.note),
          rows: rawRows.map((r) => {
            const o = (r || {}) as Record<string, unknown>;
            return {
              subject: asText(o.subject ?? o.name),
              date: asText(o.date).slice(0, 10),
              start_time: normalizeTimeInput(o.start_time ?? o.time),
              end_time: normalizeTimeInput(o.end_time),
            };
          }),
        });
      }
      for (const row of (testRes.data || []) as Array<Record<string, unknown>>) {
        const rawSubjects = Array.isArray(row.subjects) ? row.subjects : [];
        const testDate = asText(row.test_date).slice(0, 10);
        sources.push({
          id: `test:${asText(row.id)}`,
          kind: "test",
          title: asText(row.title),
          note: asText(row.note),
          rows: rawSubjects.length
            ? rawSubjects.map((sub) => ({
                subject:
                  typeof sub === "string"
                    ? sub
                    : asText((sub as Record<string, unknown>)?.name),
                date: testDate,
                start_time: "",
                end_time: "",
              }))
            : [{ subject: asText(row.title), date: testDate, start_time: "", end_time: "" }],
        });
      }
      setAdmitSources(sources);
      setAdmitLoading(false);
      if (sources.length) {
        applyAdmitSource(sources[0]);
        setAdmitMsg("");
      } else {
        setAdmitMsg(
          hi
            ? "इस बैच का तिथि-पत्रक या टेस्ट दर्ज नहीं मिला — विषय, तारीख़ और समय हाथ से भरिए।"
            : "No date sheet or test was found for this batch — please fill in the subjects, dates and times by hand."
        );
      }
    })().catch(() => {
      if (cancelled) return;
      setAdmitLoading(false);
      setAdmitMsg(hi ? "तिथि-पत्रक नहीं आ सका — विषय, तारीख़ और समय हाथ से भरिए।" : "The date sheet could not be loaded — please fill in the subjects, dates and times by hand.");
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s, type]);

  if (!s) return null;

  const batchName = batch?.name || "—";
  const certTitle = dhi ? CERT_TYPES[certType] : CERT_TYPES_EN[certType];
  const title =
    type === "certificate"
      ? certTitle
      : dhi
        ? DOC_TITLES[type]
        : DOC_TITLES_EN[type];
  const meta =
    (s.admission_no
      ? `${dhi ? "क्रमांक" : "No."}: ${s.admission_no} · `
      : "") +
    `${dhi ? "दिनांक" : "Date"}: ${formatDate(
      type === "certificate" ? certDate : todayISO(),
      dl
    )}`;

  const feePayable = Math.max(
    0,
    Number(s.fee_amount ?? batch?.monthly_fee ?? batch?.fee_amount ?? 0) -
      Number(s.discount || 0)
  );
  const docValues = {
    name: s.name,
    naam: s.name,
    batch: batchName === "—" ? "" : batchName,
    class_name: s.class_name || "",
    admission_no: s.admission_no || "",
    fee: formatINR(feePayable),
    amount: formatINR(feePayable),
    date:
      type === "certificate"
        ? formatDate(certDate, dl)
        : formatDate(s.admission_date || todayISO(), dl),
    type: certTitle,
    test: admitTitle.trim(),
  };
  const docFooter = renderTemplate(
    settings,
    dhi ? "document_footer_hi" : "document_footer_en",
    docValues
  );
  const admitInstructions = templateLines(
    settings,
    dhi ? "admit_card_instructions_hi" : "admit_card_instructions_en"
  ).map((line) => renderTemplateText(line, docValues));

  const validAdmitRows = admitRows.filter((r) => r.subject.trim());
  const admitReady = (): boolean => {
    if (type !== "admit" || validAdmitRows.length > 0) return true;
    toast(hi ? "पहले कम से कम एक विषय जोड़िए, फिर प्रवेश-पत्र छापिए या भेजिए।" : "Please add at least one subject before printing or sending the admit card.", {
      tone: "error",
    });
    return false;
  };

  /* साझा / WhatsApp के लिए वही दस्तावेज़ सादे अक्षरों में */
  const docText = (): string => {
    const head = [
      dhi
        ? `${ACADEMY_INFO.nameHi}, रामानुजगंज`
        : `${ACADEMY_INFO.nameEn}, Ramanujganj`,
      title,
      "",
    ];
    const foot = ["", docFooter];
    if (type === "letter") {
      return [
        ...head,
        renderTemplate(settings, "admission_letter_body_hi", docValues),
        "",
        `नाम: ${s.name}`,
        ...(s.father_name || s.parent_name
          ? [`पिता का नाम: ${s.father_name || s.parent_name}`]
          : []),
        ...(s.class_name ? [`कक्षा: ${s.class_name}`] : []),
        `बैच: ${batchName}`,
        ...(s.admission_no ? [`प्रवेश क्रमांक: ${s.admission_no}`] : []),
        `प्रवेश तारीख़: ${formatDate(s.admission_date || todayISO(), "hi")}`,
        ...feeRowsOf(s, batch).map(([k, v]) => `${k}: ${v}`),
        "",
        "नियम और शर्तें:",
        ...admissionTerms.map((x, i) => `${i + 1}. ${x}`),
        "",
        renderTemplate(settings, "admission_letter_closing_hi", docValues),
        ...foot,
      ].join("\n");
    }
    if (type === "certificate") {
      return [
        ...head,
        renderTemplate(
          settings,
          dhi ? "certificate_body_hi" : "certificate_body_en",
          docValues
        ),
        `${dhi ? "बैच" : "Batch"}: ${batchName}`,
        ...(s.class_name
          ? [`${dhi ? "कक्षा" : "Class"}: ${s.class_name}`]
          : []),
        `${dhi ? "प्रवेश क्रमांक" : "Admission No."}: ${s.admission_no || "—"}`,
        ...(certReason.trim() ? ["", certReason.trim()] : []),
        "",
        `${dhi ? "तारीख़" : "Date"}: ${formatDate(certDate, dl)}`,
        `${dhi ? "हस्ताक्षर" : "Signature"}: ${dhi ? ACADEMY_INFO.nameHi : ACADEMY_INFO.nameEn}`,
        ...foot,
      ].join("\n");
    }
    if (type === "admit") {
      return [
        ...head,
        ...(admitTitle.trim() ? [admitTitle.trim(), ""] : []),
        `${dhi ? "नाम" : "Name"}: ${s.name}`,
        ...(s.father_name || s.parent_name
          ? [
              `${dhi ? "पिता का नाम" : "Father's Name"}: ${s.father_name || s.parent_name}`,
            ]
          : []),
        `${dhi ? "बैच" : "Batch"}: ${batchName}`,
        ...(s.class_name
          ? [`${dhi ? "कक्षा" : "Class"}: ${s.class_name}`]
          : []),
        `${dhi ? "प्रवेश क्रमांक" : "Admission No."}: ${s.admission_no || "—"}`,
        "",
        dhi ? "परीक्षा का कार्यक्रम:" : "Exam Schedule:",
        ...validAdmitRows.map(
          (r, i) =>
            `${i + 1}. ${r.subject.trim()} — ${formatDateDayDoc(r.date, dl)} — ${formatTimeDoc(r.start_time, dl)}${r.end_time ? ` ${dhi ? "से" : "to"} ${formatTimeDoc(r.end_time, dl)}` : ""}`
        ),
        ...(admitNote.trim() ? ["", admitNote.trim()] : []),
        "",
        dhi ? "निर्देश:" : "Instructions:",
        ...admitInstructions.map((line, i) => `${i + 1}. ${line}`),
        ...foot,
      ].join("\n");
    }
    return [
      dhi
        ? `${ACADEMY_INFO.nameHi}, रामानुजगंज`
        : `${ACADEMY_INFO.nameEn}, Ramanujganj`,
      dhi ? "विद्यार्थी पहचान-पत्र" : "Student Identity Card",
      `${dhi ? "नाम" : "Name"}: ${s.name}`,
      `${dhi ? "बैच" : "Batch"}: ${batchName}`,
      `${dhi ? "प्रवेश क्रमांक" : "Admission No."}: ${s.admission_no || "—"}`,
      `${dhi ? "मोबाइल" : "Mobile"}: ${parentMobileOf(s) || "—"}`,
      renderTemplate(
        settings,
        dhi ? "id_card_footer_hi" : "id_card_footer_en",
        docValues
      ),
    ].join("\n");
  };

  /* छपाई/डाउनलोड के लिए पूरा स्वतंत्र पन्ना (A4, एक पन्ना) */
  const standaloneHtml = (): string =>
    `<!doctype html><html lang="${dl}"><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width, initial-scale=1">` +
    `<title>${escapeHtml(title)} — ${escapeHtml(s.name)}</title><style>body{margin:16px;background:#fff}${DOC_CSS}</style></head>` +
    `<body>${docRef.current?.outerHTML || ""}</body></html>`;

  const printDoc = () => {
    if (!admitReady()) return;
    const w = window.open("", "_blank");
    if (!w) {
      toast(hi ? "छपाई का पन्ना नहीं खुल सका — डाउनलोड कीजिए, फिर वहाँ से छापिए।" : "The print page could not be opened — please download the document and print it from there.", {
        tone: "error",
      });
      return;
    }
    w.document.write(standaloneHtml());
    w.document.close();
    w.focus();
    // logo/photo आने का थोड़ा समय, फिर छपाई
    setTimeout(() => w.print(), 350);
  };

  const downloadDoc = () => {
    if (!admitReady()) return;
    const slug =
      type === "letter"
        ? "pravesh-patra"
        : type === "certificate"
          ? "praman-patra"
          : type === "admit"
            ? "pariksha-pravesh-patra"
            : "pahchan-patra";
    const safeName = s.name.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "");
    downloadFile(
      `${slug}-${safeName || "vidyarthi"}.html`,
      standaloneHtml(),
      "text/html;charset=utf-8"
    );
  };

  const shareDoc = async () => {
    if (!admitReady()) return;
    const text = docText();
    try {
      // App ke andar AndroidSms.shareText, browser me navigator.share
      if (await shareText(`${title} — ${s.name}\n${text}`)) return;
      throw new Error("share unavailable");
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;
      try {
        await navigator.clipboard.writeText(text);
        toast(hi ? "दस्तावेज़ की प्रति बन गई है — जहाँ चाहें चिपका दीजिए।" : "The document has been copied — paste it wherever you like.", { tone: "success" });
      } catch {
        toast(hi ? "साझा नहीं हो सका — WhatsApp पर भेजिए या डाउनलोड कीजिए।" : "Sharing did not work — please send it on WhatsApp or download it.", {
          tone: "error",
        });
      }
    }
  };

  const whatsappDoc = () => {
    if (!admitReady()) return;
    const mobile = parentMobileOf(s);
    const url = mobile
      ? whatsappUrl(mobile, docText())
      : `https://wa.me/?text=${encodeURIComponent(docText())}`;
    window.open(url, "_blank", "noreferrer");
  };

  const letterRows: Array<[string, string]> = [
    ["विद्यार्थी का नाम", s.name],
    ["पिता का नाम", s.father_name || s.parent_name || ""],
    ["बैच", batchName === "—" ? "" : batchName],
    ["कक्षा", s.class_name || ""],
    ["प्रवेश क्रमांक", s.admission_no || ""],
    ["प्रवेश तारीख़", formatDate(s.admission_date || todayISO(), "hi")],
    ...feeRowsOf(s, batch),
  ];

  return (
    <Sheet
      open
      onClose={onClose}
      title={title}
      subtitle={s.name}
      size="lg"
      footer={
        <>
          <Button variant="secondary" size="sm" onClick={onClose}>
            {hi ? "बंद कीजिए" : "Close"}
          </Button>
          <Button size="sm" onClick={printDoc}>
            <Printer size={13} /> {hi ? "छापिए" : "Print"}
          </Button>
          <Button variant="secondary" size="sm" onClick={shareDoc}>
            <Share2 size={13} /> {hi ? "साझा कीजिए" : "Share"}
          </Button>
          <Button variant="secondary" size="sm" onClick={whatsappDoc}>
            <MessageCircle size={13} /> {hi ? "WhatsApp पर भेजिए" : "Send on WhatsApp"}
          </Button>
          <DocImageButtons
            targetRef={docRef}
            filename={`${type}-${s.name.replace(/[^\p{L}\p{N}]+/gu, "-") || "document"}.jpg`}
            title={`${title} — ${s.name}`}
            hi={hi}
            onBefore={admitReady}
          />
          <Button variant="secondary" size="sm" onClick={downloadDoc}>
            <Download size={13} /> {hi ? "डाउनलोड कीजिए" : "Download"}
          </Button>
        </>
      }
    >
      <style>{DOC_CSS}</style>

      {/* दस्तावेज़ चुनिए */}
      <div className="grid grid-cols-2 gap-2 mb-4 [&>button]:w-full sm:flex sm:flex-wrap sm:[&>button]:w-auto">
        <Button
          size="sm"
          variant={type === "letter" ? "primary" : "secondary"}
          onClick={() => setType("letter")}
        >
          <FileText size={13} /> {hi ? "प्रवेश पत्र" : "Admission letter"}
        </Button>
        <Button
          size="sm"
          variant={type === "certificate" ? "primary" : "secondary"}
          onClick={() => setType("certificate")}
        >
          <Award size={13} /> {hi ? "प्रमाण-पत्र" : "Certificate"}
        </Button>
        <Button
          size="sm"
          variant={type === "admit" ? "primary" : "secondary"}
          onClick={() => setType("admit")}
        >
          <Ticket size={13} /> {hi ? "परीक्षा प्रवेश-पत्र" : "Exam admit card"}
        </Button>
        <Button
          size="sm"
          variant={type === "id" ? "primary" : "secondary"}
          onClick={() => setType("id")}
        >
          <IdCard size={13} /> {hi ? "पहचान-पत्र" : "ID card"}
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-4">
        <DocLangToggle
          value={dl}
          onChange={setDocLang}
          hi={hi}
          disabled={type === "letter"}
        />
        {type === "letter" && (
          <span className="text-xs text-slate-500">
            {hi
              ? "प्रवेश पत्र हमेशा हिंदी में रहेगा।"
              : "The admission letter always stays in Hindi."}
          </span>
        )}
      </div>

      {type === "certificate" && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
          <Field label={hi ? "प्रमाण-पत्र का प्रकार" : "Certificate type"}>
            <Select
              value={certType}
              onChange={(e) => setCertType(e.target.value as CertType)}
            >
              {(Object.keys(CERT_TYPES) as CertType[]).map((k) => (
                <option key={k} value={k}>
                  {dhi ? CERT_TYPES[k] : CERT_TYPES_EN[k]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={hi ? "कारण (चाहें तो)" : "Reason (optional)"}>
            <Input
              value={certReason}
              onChange={(e) => setCertReason(e.target.value)}
              placeholder={hi ? "जैसे टेस्ट में प्रथम स्थान" : "e.g. First place in the test"}
            />
          </Field>
          <Field label={hi ? "तारीख़" : "Date"}>
            <Input
              type="date"
              value={certDate}
              onChange={(e) => setCertDate(e.target.value || todayISO())}
            />
          </Field>
        </div>
      )}

      {type === "admit" && (
        <div className="space-y-3 mb-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label={hi ? "तिथि-पत्रक / टेस्ट चुनिए" : "Choose date sheet / test"}>
              <Select
                value={admitSourceId}
                onChange={(e) => {
                  const src = admitSources.find((x) => x.id === e.target.value);
                  if (src) applyAdmitSource(src);
                  else setAdmitSourceId("manual");
                }}
              >
                <option value="manual">{hi ? "हाथ से भरिए" : "Fill in by hand"}</option>
                {admitSources.map((src) => (
                  <option key={src.id} value={src.id}>
                    {src.kind === "sheet" ? (hi ? "तिथि-पत्रक" : "Date sheet") : hi ? "टेस्ट" : "Test"}: {src.title}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={hi ? "परीक्षा का नाम" : "Exam name"}>
              <Input
                value={admitTitle}
                onChange={(e) => setAdmitTitle(e.target.value)}
                placeholder={hi ? "जैसे मासिक टेस्ट — दिसंबर" : "e.g. Monthly test — December"}
              />
            </Field>
          </div>

          {admitLoading && (
            <p className="text-sm text-slate-500">{hi ? "तिथि-पत्रक आ रहा है…" : "Loading the date sheet…"}</p>
          )}
          {!admitLoading && admitMsg && (
            <p className="text-sm text-amber-700 dark:text-amber-400">{admitMsg}</p>
          )}

          <div className="space-y-2">
            {admitRows.map((row, i) => (
              <div
                key={i}
                className="grid grid-cols-1 sm:grid-cols-[1fr_150px_190px_190px_auto] gap-2 items-end"
              >
                <Field label={i === 0 ? (hi ? "विषय" : "Subject") : ""}>
                  <Input
                    value={row.subject}
                    onChange={(e) =>
                      setAdmitRows((rows) =>
                        rows.map((r, j) =>
                          j === i ? { ...r, subject: e.target.value } : r
                        )
                      )
                    }
                    placeholder={hi ? "विषय" : "Subject"}
                  />
                </Field>
                <Field label={i === 0 ? (hi ? "तारीख़" : "Date") : ""}>
                  <Input
                    type="date"
                    value={row.date}
                    onChange={(e) =>
                      setAdmitRows((rows) =>
                        rows.map((r, j) =>
                          j === i ? { ...r, date: e.target.value } : r
                        )
                      )
                    }
                  />
                </Field>
                <Field label={i === 0 ? (hi ? "शुरू समय" : "Start time") : ""}>
                  <TimeSelect
                    hi={hi}
                    value={row.start_time}
                    onChange={(v) =>
                      setAdmitRows((rows) =>
                        rows.map((r, j) => (j === i ? { ...r, start_time: v } : r))
                      )
                    }
                  />
                </Field>
                <Field label={i === 0 ? (hi ? "समाप्ति समय" : "End time") : ""}>
                  <TimeSelect
                    hi={hi}
                    value={row.end_time}
                    onChange={(v) =>
                      setAdmitRows((rows) =>
                        rows.map((r, j) => (j === i ? { ...r, end_time: v } : r))
                      )
                    }
                  />
                </Field>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={hi ? "पंक्ति हटाइए" : "Remove row"}
                  disabled={admitRows.length <= 1}
                  onClick={() =>
                    setAdmitRows((rows) => rows.filter((_, j) => j !== i))
                  }
                >
                  <Trash2 size={14} />
                </Button>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setAdmitRows((rows) => [...rows, emptyAdmitRow()])}
            >
              <Plus size={13} /> {hi ? "विषय जोड़िए" : "Add subject"}
            </Button>
          </div>

          <Field label={hi ? "विशेष सूचना (चाहें तो)" : "Special note (optional)"}>
            <Input
              value={admitNote}
              onChange={(e) => setAdmitNote(e.target.value)}
              placeholder={hi ? "जैसे परीक्षा अकादमी परिसर में ही होगी" : "e.g. The exam will be held at the academy"}
            />
          </Field>
        </div>
      )}

      <div className="tpa-doc" ref={docRef}>
        <Letterhead logoSrc={logoSrc} title={title} meta={meta} lang={dl} />

        {type === "letter" && (
          <>
            {renderTemplate(settings, "admission_letter_body_hi", docValues)
              .split("\n")
              .map((line, i) => (
                <p key={i}>{line}</p>
              ))}
            <div className="lh-cols">
              <div className="lh-main">
                <Rows rows={letterRows} />
              </div>
              <div className="lh-photo">
                {photoSrc ? <img src={photoSrc} alt="" onError={() => setFailedPhotoSrc(photoSrc)} /> : dhi ? "फ़ोटो" : "Photo"}
              </div>
            </div>
            <h3 style={{ margin: "14px 0 2px", color: "#14532d" }}>नियम और शर्तें</h3>
            <ol className="lh-terms">
              {admissionTerms.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ol>
            <p style={{ marginTop: 12, whiteSpace: "pre-line" }}>
              {renderTemplate(settings, "admission_letter_closing_hi", docValues)}
            </p>
            <div className="lh-sign">
              <div>अभिभावक के हस्ताक्षर</div>
              <div>प्राचार्य / निदेशक</div>
            </div>
          </>
        )}

        {type === "certificate" && (
          <>
            <div className="lh-center">
              {renderTemplate(
                settings,
                dhi ? "certificate_body_hi" : "certificate_body_en",
                docValues
              )
                .split("\n")
                .map((line, i) => (
                  <p key={i} style={{ fontSize: 16 }}>
                    {line}
                  </p>
                ))}
              <p className="lh-muted">
                {batchName}
                {s.class_name ? ` · ${s.class_name}` : ""} ·{" "}
                {dhi ? "प्रवेश क्रमांक" : "Admission No."}:{" "}
                {s.admission_no || "—"}
              </p>
              {certReason.trim() && <p>{certReason.trim()}</p>}
            </div>
            <div className="lh-sign">
              <div>
                {dhi ? "तारीख़" : "Date"}: {formatDate(certDate, dl)}
              </div>
              <div>{dhi ? "प्राचार्य / निदेशक" : "Principal / Director"}</div>
            </div>
          </>
        )}

        {type === "admit" && (
          <>
            {admitTitle.trim() && (
              <div className="lh-center lh-big" style={{ fontSize: 17 }}>
                {admitTitle.trim()}
              </div>
            )}
            <div className="lh-cols">
              <div className="lh-main">
                <Rows
                  rows={[
                    [dhi ? "विद्यार्थी का नाम" : "Student Name", s.name],
                    [
                      dhi ? "पिता का नाम" : "Father's Name",
                      s.father_name || s.parent_name || "",
                    ],
                    [dhi ? "बैच" : "Batch", batchName === "—" ? "" : batchName],
                    [dhi ? "कक्षा" : "Class", s.class_name || ""],
                    [
                      dhi ? "प्रवेश क्रमांक" : "Admission No.",
                      s.admission_no || "—",
                    ],
                  ]}
                />
              </div>
              <div className="lh-photo">
                {photoSrc ? <img src={photoSrc} alt="" onError={() => setFailedPhotoSrc(photoSrc)} /> : dhi ? "फ़ोटो" : "Photo"}
              </div>
            </div>

            <h3 style={{ margin: "14px 0 2px", color: "#14532d" }}>
              {dhi ? "परीक्षा का कार्यक्रम" : "Exam Schedule"}
            </h3>
            {validAdmitRows.length ? (
              <table className="lh-table">
                <thead>
                  <tr>
                    <th style={{ textAlign: "center" }}>{dhi ? "क्र." : "No."}</th>
                    <th>{dhi ? "विषय" : "Subject"}</th>
                    <th>{dhi ? "तारीख़ और दिन" : "Date and Day"}</th>
                    <th>{dhi ? "समय" : "Time"}</th>
                  </tr>
                </thead>
                <tbody>
                  {validAdmitRows.map((r, i) => (
                    <tr key={`${r.subject}-${r.date}-${i}`}>
                      <td className="num">{i + 1}</td>
                      <td>
                        <b>{r.subject.trim()}</b>
                      </td>
                      <td>{formatDateDayDoc(r.date, dl)}</td>
                      <td>
                        {formatTimeDoc(r.start_time, dl)}
                        {r.end_time
                          ? ` ${dhi ? "से" : "to"} ${formatTimeDoc(r.end_time, dl)}`
                          : ""}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="lh-muted">
                {dhi
                  ? "विषय और तारीख़ ऊपर भरिए, कार्यक्रम यहाँ आएगा।"
                  : "Fill in the subjects and dates above; the schedule will appear here."}
              </p>
            )}

            {admitNote.trim() && <p>{admitNote.trim()}</p>}

            <h3 style={{ margin: "12px 0 2px", color: "#14532d" }}>
              {dhi ? "निर्देश" : "Instructions"}
            </h3>
            <ol className="lh-terms">
              {admitInstructions.map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ol>

            <div className="lh-sign">
              <div>{dhi ? "विद्यार्थी के हस्ताक्षर" : "Student Signature"}</div>
              <div>{dhi ? "प्राचार्य / निदेशक" : "Principal / Director"}</div>
            </div>
          </>
        )}

        {type === "id" && (
          <div className="id-box">
            <div className="lh-center lh-muted">
              {dhi
                ? "रामानुजगंज · विद्यार्थी पहचान-पत्र"
                : "Ramanujganj · Student Identity Card"}
            </div>
            <div className="id-photo" style={{ marginTop: 10 }}>
              {photoSrc ? <img src={photoSrc} alt="" onError={() => setFailedPhotoSrc(photoSrc)} /> : dhi ? "फ़ोटो" : "Photo"}
            </div>
            <Rows
              rows={[
                [dhi ? "नाम" : "Name", s.name],
                [dhi ? "बैच" : "Batch", batchName],
                [
                  dhi ? "प्रवेश क्रमांक" : "Admission No.",
                  s.admission_no || "—",
                ],
                [dhi ? "मोबाइल" : "Mobile", parentMobileOf(s) || "—"],
              ]}
            />
            <div className="lh-sign" style={{ marginTop: 34 }}>
              <div>{dhi ? "प्राचार्य / निदेशक" : "Principal / Director"}</div>
            </div>
            <p
              className="lh-muted lh-center"
              style={{ marginTop: 10, whiteSpace: "pre-line" }}
            >
              {renderTemplate(
                settings,
                dhi ? "id_card_footer_hi" : "id_card_footer_en",
                docValues
              )}
            </p>
          </div>
        )}

        <DocFoot text={docFooter} />
      </div>
    </Sheet>
  );
};

export default StudentDocumentSheet;

/* ================================================================== */
/* Fees raseed — bhasha chunav ke saath (Hindi/English)                */
/* ================================================================== */

export interface ReceiptPayment {
  month: string;
  amount_paid: number;
  amount_due?: number | null;
  late_fee?: number | null;
  previous_balance?: number | null;
  paid_on: string;
  method?: string | null;
  receipt_no?: string | null;
  note?: string | null;
}

export const FeeReceiptSheet: React.FC<{
  student: Student | null;
  batch?: Batch;
  logoSrc: string;
  payment: ReceiptPayment | null;
  balanceAfter?: number | null;
  onClose: () => void;
}> = ({ student: s, batch, logoSrc, payment, balanceAfter, onClose }) => {
  const { lang } = useI18n();
  const { settings } = useAppData();
  const hi = lang === "hi";
  const [docLang, setDocLang] = useState<DocLang>("hi");
  const dhi = docLang === "hi";
  const docRef = useRef<HTMLDivElement>(null);
  if (!s || !payment) return null;
  const title = dhi ? "फीस रसीद" : "Fee Receipt";
  const values = {
    name: s.name,
    naam: s.name,
    batch: batch?.name || "",
    month: formatMonthLabel(payment.month, docLang),
    amount: formatINR(payment.amount_paid),
    receipt_no: payment.receipt_no || "",
    date: formatDate(payment.paid_on, docLang),
  };
  const rows: Array<[string, string]> = [
    [dhi ? "विद्यार्थी का नाम" : "Student Name", s.name],
    [dhi ? "बैच" : "Batch", batch?.name || ""],
    [dhi ? "कक्षा" : "Class", s.class_name || ""],
    [dhi ? "प्रवेश क्रमांक" : "Admission No.", s.admission_no || ""],
    [dhi ? "महीना" : "Month", formatMonthLabel(payment.month, docLang)],
    ...(Number(payment.amount_due || 0) > 0
      ? [[dhi ? "देय रकम" : "Amount Due", formatINR(payment.amount_due)] as [string, string]]
      : []),
    ...(Number(payment.previous_balance || 0) > 0
      ? [[dhi ? "पिछला बकाया" : "Previous Balance", formatINR(payment.previous_balance)] as [string, string]]
      : []),
    ...(Number(payment.late_fee || 0) > 0
      ? [[dhi ? "विलंब शुल्क" : "Late Fee", formatINR(payment.late_fee)] as [string, string]]
      : []),
    [dhi ? "जमा तारीख़" : "Paid On", formatDate(payment.paid_on, docLang)],
    [dhi ? "माध्यम" : "Method", (payment.method || "").toUpperCase()],
    ...(balanceAfter != null
      ? [[dhi ? "शेष बकाया" : "Balance Remaining", formatINR(Math.max(0, balanceAfter))] as [string, string]]
      : []),
  ];
  const text = [
    dhi ? `${ACADEMY_INFO.nameHi}, रामानुजगंज` : `${ACADEMY_INFO.nameEn}, Ramanujganj`,
    `${title}${payment.receipt_no ? ` · ${payment.receipt_no}` : ""}`,
    ...rows.filter(([, v]) => !!v).map(([k, v]) => `${k}: ${v}`),
    `${dhi ? "जमा रकम" : "Amount Paid"}: ${formatINR(payment.amount_paid)}`,
  ].join("\n");
  return (
    <Sheet
      open
      onClose={onClose}
      title={title}
      subtitle={s.name}
      size="md"
      footer={
        <>
          <Button variant="secondary" size="sm" onClick={onClose}>
            {hi ? "बंद कीजिए" : "Close"}
          </Button>
          <DocImageButtons
            targetRef={docRef}
            filename={`fees-receipt-${payment.receipt_no || payment.month}.jpg`}
            title={`${title} — ${s.name}`}
            hi={hi}
          />
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              const mobile = parentMobileOf(s);
              window.open(
                mobile ? whatsappUrl(mobile, text) : `https://wa.me/?text=${encodeURIComponent(text)}`,
                "_blank",
                "noreferrer"
              );
            }}
          >
            <MessageCircle size={13} /> WhatsApp
          </Button>
          <Button
            size="sm"
            onClick={() =>
              printDocHtml(title, docRef.current?.outerHTML || "", dhi, () => undefined)
            }
          >
            <Printer size={13} /> {hi ? "छापिए" : "Print"}
          </Button>
        </>
      }
    >
      <style>{DOC_CSS}</style>
      <div className="mb-4">
        <DocLangToggle value={docLang} onChange={setDocLang} hi={hi} />
      </div>
      <div className="tpa-doc" ref={docRef}>
        <Letterhead
          logoSrc={logoSrc}
          title={title}
          lang={docLang}
          meta={`${payment.receipt_no ? `${dhi ? "रसीद क्रमांक" : "Receipt No."}: ${payment.receipt_no} · ` : ""}${dhi ? "दिनांक" : "Date"}: ${formatDate(payment.paid_on, docLang)}`}
        />
        <Rows rows={rows} />
        <div className="lh-row" style={{ fontSize: 16 }}>
          <span>{dhi ? "जमा रकम" : "Amount Paid"}</span>
          <b style={{ color: "#14532d" }}>{formatINR(payment.amount_paid)}</b>
        </div>
        {payment.note && <p className="lh-muted">{payment.note}</p>}
        <div className="lh-sign">
          <div>{dhi ? "जमा करने वाले के हस्ताक्षर" : "Received By"}</div>
          <div>{dhi ? "प्राचार्य / निदेशक" : "Principal / Director"}</div>
        </div>
        <DocFoot
          text={renderTemplate(
            settings,
            dhi ? "fees_receipt_footer_hi" : "fees_receipt_footer_en",
            values
          )}
        />
      </div>
    </Sheet>
  );
};

/* ================================================================== */
/* Medha suchi — poora dastavej                                       */
/* ================================================================== */

export interface MeritDocRow {
  student: Student;
  rank: number;
  total: number;
  pct: number;
  absent?: boolean;
}

export const MeritListSheet: React.FC<{
  testId: string;
  testTitle: string;
  testDate: string;
  batchName: string;
  maxTotal: number;
  rows: MeritDocRow[];
  absent: Student[];
  logoSrc: string;
  onClose: () => void;
}> = ({ testId, testTitle, testDate, batchName, maxTotal, rows, absent, logoSrc, onClose }) => {
  const { lang } = useI18n();
  const { settings, profile } = useAppData();
  const hi = lang === "hi";
  const { toast } = useToast();
  const docRef = useRef<HTMLDivElement>(null);
  const [sending, setSending] = useState(false);
  const top3 = rows.filter((r) => r.rank <= 3);
  const medal = (rank: number) =>
    rank === 1 ? "#c8a23a" : rank === 2 ? "#94a3b8" : "#b45309";

  const sendSmsAll = async () => {
    if (sending) return;
    setSending(true);
    try {
      const today = todayISO();
      const smsRows = parentSmsRows(
        rows.map((r) => r.student),
        (st) => {
          const r = rows.find((x) => x.student.id === st.id);
          if (!r) return null;
          return {
            message: renderSmsTemplate(settings, "merit_sms", {
              name: smsFirstName(st.name),
              naam: st.name,
              marks: r.total,
              percent: Math.round(r.pct),
              rank: r.rank,
              test: testTitle,
              date: formatDate(testDate, "hi"),
            }),
            // Ek din me ek test ka sandesh dobara nahi jayega.
            dedupeKey: `merit:${testId}:${st.id}:${today}`,
          };
        },
        "merit_list",
        profile?.id
      );
      if (smsRows.length === 0) {
        toast(
          hi
            ? "मोबाइल नंबर वाले विद्यार्थी नहीं मिले।"
            : "No students with a mobile number were found.",
          { tone: "error" }
        );
        return;
      }
      const tally = await queueSmsBatch(smsRows);
      toast(
        hi
          ? `${tally.queued} संदेश SMS कतार में डाल दिए गए हैं${tally.already ? `, ${tally.already} पहले से कतार में हैं` : ""}${tally.failed ? `, ${tally.failed} नहीं जा सके` : ""}।`
          : `${tally.queued} message(s) added to the SMS queue${tally.already ? `, ${tally.already} already queued` : ""}${tally.failed ? `, ${tally.failed} failed` : ""}.`,
        { tone: tally.failed ? "error" : "success" }
      );
    } finally {
      setSending(false);
    }
  };

  return (
    <Sheet
      open
      onClose={onClose}
      title={hi ? "मेधा सूची" : "Merit List"}
      subtitle={`${testTitle} · ${batchName}`}
      size="lg"
      footer={
        <>
          <Button variant="secondary" size="sm" onClick={onClose}>
            {hi ? "बंद कीजिए" : "Close"}
          </Button>
          <DocImageButtons
            targetRef={docRef}
            filename={`merit-list-${testDate}.jpg`}
            title={`${hi ? "मेधा सूची" : "Merit List"} — ${testTitle}`}
            hi={hi}
          />
          <Button size="sm" variant="secondary" disabled={sending || rows.length === 0} onClick={sendSmsAll}>
            <Send size={13} />{" "}
            {sending
              ? hi ? "भेजा जा रहा है…" : "Sending…"
              : hi ? "सभी को SMS भेजिए" : "SMS to All"}
          </Button>
          <Button
            size="sm"
            onClick={() =>
              printDocHtml(
                hi ? "मेधा सूची" : "Merit List",
                docRef.current?.outerHTML || "",
                hi,
                () =>
                  toast(
                    hi
                      ? "छपाई का पन्ना नहीं खुल सका — छवि उतारकर छापिए।"
                      : "The print page could not be opened — please download the image and print it.",
                    { tone: "error" }
                  )
              )
            }
          >
            <Printer size={13} /> {hi ? "छापिए" : "Print"}
          </Button>
        </>
      }
    >
      <style>{DOC_CSS}</style>
      <div className="tpa-doc" ref={docRef}>
        <Letterhead
          logoSrc={logoSrc}
          title={hi ? "मेधा सूची" : "Merit List"}
          lang={hi ? "hi" : "en"}
          meta={`${batchName} · ${formatDate(testDate, lang)}`}
        />
        <div className="lh-center lh-big" style={{ fontSize: 17 }}>
          {testTitle}
        </div>
        <p className="lh-center lh-muted">
          {hi ? "पूर्णांक" : "Maximum marks"}: {maxTotal}
        </p>

        {top3.length > 0 && (
          <div
            style={{
              display: "flex",
              gap: 10,
              flexWrap: "wrap",
              justifyContent: "center",
              margin: "12px 0",
            }}
          >
            {top3.map((r) => (
              <div
                key={r.student.id}
                style={{
                  flex: "1 1 140px",
                  maxWidth: 200,
                  border: `2px solid ${medal(r.rank)}`,
                  borderRadius: 12,
                  padding: "10px 8px",
                  textAlign: "center",
                  background: "#fdfaf0",
                }}
              >
                <Medal size={26} color={medal(r.rank)} style={{ margin: "0 auto" }} />
                <div style={{ fontWeight: 800, color: "#14532d" }}>
                  {hi ? `स्थान ${r.rank}` : `Rank ${r.rank}`}
                </div>
                <div style={{ fontWeight: 700 }}>{r.student.name}</div>
                <div className="lh-muted">
                  {r.total} / {maxTotal} · {Math.round(r.pct)}%
                </div>
              </div>
            ))}
          </div>
        )}

        <table className="lh-table">
          <thead>
            <tr>
              <th style={{ textAlign: "center" }}>{hi ? "स्थान" : "Rank"}</th>
              <th>{hi ? "विद्यार्थी" : "Student"}</th>
              <th>{hi ? "प्रवेश क्रमांक" : "Admission No."}</th>
              <th style={{ textAlign: "right" }}>{hi ? "अंक" : "Marks"}</th>
              <th style={{ textAlign: "right" }}>{hi ? "प्रतिशत" : "Percentage"}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.student.id}>
                <td className="num">
                  <b>{r.rank}</b>
                </td>
                <td>
                  <b>{r.student.name}</b>
                </td>
                <td>{r.student.admission_no || "—"}</td>
                <td style={{ textAlign: "right" }}>
                  {r.total} / {maxTotal}
                </td>
                <td style={{ textAlign: "right" }}>{Math.round(r.pct)}%</td>
              </tr>
            ))}
          </tbody>
        </table>

        {absent.length > 0 && (
          <>
            <h3 style={{ margin: "14px 0 2px", color: "#14532d" }}>
              {hi ? "अनुपस्थित विद्यार्थी" : "Absent Students"}
            </h3>
            <p>{absent.map((st) => st.name).join(", ")}</p>
          </>
        )}

        <div className="lh-sign">
          <div>{hi ? "कक्षा शिक्षक" : "Class Teacher"}</div>
          <div>{hi ? "प्राचार्य / निदेशक" : "Principal / Director"}</div>
        </div>
        <DocFoot
          text={renderTemplate(settings, hi ? "document_footer_hi" : "document_footer_en", {
            test: testTitle,
          })}
        />
      </div>
    </Sheet>
  );
};

/* ================================================================== */
/* Parinaam patra — ek vidyarthi, ek test                             */
/* ================================================================== */

export const ResultCardSheet: React.FC<{
  student: Student | null;
  batchName: string;
  testTitle: string;
  testDate: string;
  subjects: Array<{ name: string; max: number }>;
  marks: Record<string, number> | null;
  total: number;
  pct: number;
  rank?: number | null;
  absent?: boolean;
  logoSrc: string;
  onClose: () => void;
}> = ({ student: s, batchName, testTitle, testDate, subjects, marks, total, pct, rank, absent, logoSrc, onClose }) => {
  const { lang } = useI18n();
  const { settings } = useAppData();
  const hi = lang === "hi";
  const [docLang, setDocLang] = useState<DocLang>("hi");
  const dhi = docLang === "hi";
  const docRef = useRef<HTMLDivElement>(null);
  if (!s) return null;
  const maxTotal = subjects.reduce((sum, x) => sum + Number(x.max || 0), 0);
  const title = dhi ? "परिणाम पत्र" : "Result Card";
  return (
    <Sheet
      open
      onClose={onClose}
      title={title}
      subtitle={`${s.name} · ${testTitle}`}
      size="md"
      footer={
        <>
          <Button variant="secondary" size="sm" onClick={onClose}>
            {hi ? "बंद कीजिए" : "Close"}
          </Button>
          <DocImageButtons
            targetRef={docRef}
            filename={`result-card-${s.name.replace(/[^\p{L}\p{N}]+/gu, "-")}.jpg`}
            title={`${title} — ${s.name}`}
            hi={hi}
          />
          <Button
            size="sm"
            onClick={() =>
              printDocHtml(title, docRef.current?.outerHTML || "", dhi, () => undefined)
            }
          >
            <Printer size={13} /> {hi ? "छापिए" : "Print"}
          </Button>
        </>
      }
    >
      <style>{DOC_CSS}</style>
      <div className="mb-4">
        <DocLangToggle value={docLang} onChange={setDocLang} hi={hi} />
      </div>
      <div className="tpa-doc" ref={docRef}>
        <Letterhead
          logoSrc={logoSrc}
          title={title}
          lang={docLang}
          meta={`${dhi ? "दिनांक" : "Date"}: ${formatDate(testDate, docLang)}`}
        />
        <div className="lh-center lh-big" style={{ fontSize: 17 }}>
          {testTitle}
        </div>
        <Rows
          rows={[
            [dhi ? "विद्यार्थी का नाम" : "Student Name", s.name],
            [dhi ? "बैच" : "Batch", batchName],
            [dhi ? "कक्षा" : "Class", s.class_name || ""],
            [dhi ? "प्रवेश क्रमांक" : "Admission No.", s.admission_no || ""],
            ...(rank
              ? [[dhi ? "स्थान" : "Rank", String(rank)] as [string, string]]
              : []),
          ]}
        />
        {absent ? (
          <p style={{ marginTop: 12, fontWeight: 700, color: "#b91c1c" }}>
            {dhi ? "इस टेस्ट में अनुपस्थित रहे।" : "Absent in this test."}
          </p>
        ) : (
          <>
            <table className="lh-table">
              <thead>
                <tr>
                  <th style={{ textAlign: "center" }}>{dhi ? "क्र." : "No."}</th>
                  <th>{dhi ? "विषय" : "Subject"}</th>
                  <th style={{ textAlign: "right" }}>{dhi ? "प्राप्तांक" : "Marks Obtained"}</th>
                  <th style={{ textAlign: "right" }}>{dhi ? "पूर्णांक" : "Max Marks"}</th>
                </tr>
              </thead>
              <tbody>
                {subjects.map((sub, i) => (
                  <tr key={sub.name}>
                    <td className="num">{i + 1}</td>
                    <td>
                      <b>{sub.name}</b>
                    </td>
                    <td style={{ textAlign: "right" }}>{marks?.[sub.name] ?? "—"}</td>
                    <td style={{ textAlign: "right" }}>{sub.max}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="lh-row" style={{ fontSize: 16 }}>
              <span>{dhi ? "कुल अंक" : "Total"}</span>
              <b style={{ color: "#14532d" }}>
                {total} / {maxTotal} · {Math.round(pct)}%
              </b>
            </div>
          </>
        )}
        <div className="lh-sign">
          <div>{dhi ? "अभिभावक के हस्ताक्षर" : "Parent Signature"}</div>
          <div>{dhi ? "प्राचार्य / निदेशक" : "Principal / Director"}</div>
        </div>
        <DocFoot
          text={renderTemplate(settings, dhi ? "document_footer_hi" : "document_footer_en", {
            name: s.name,
            test: testTitle,
          })}
        />
      </div>
    </Sheet>
  );
};

/* ================================================================== */
/* Pariksha tithi-patrak dastavej + bhejna                            */
/* ================================================================== */

export interface DateSheetDoc {
  id: string;
  title: string;
  rows: AdmitRow[];
  note?: string | null;
}

export const ExamDateSheetDocSheet: React.FC<{
  sheet: DateSheetDoc | null;
  batchName: string;
  students: Student[];
  logoSrc: string;
  onClose: () => void;
}> = ({ sheet, batchName, students, logoSrc, onClose }) => {
  const { lang } = useI18n();
  const { settings, profile } = useAppData();
  const hi = lang === "hi";
  const { toast } = useToast();
  const docRef = useRef<HTMLDivElement>(null);
  const [sending, setSending] = useState(false);
  const [showWhatsapp, setShowWhatsapp] = useState(false);
  if (!sheet) return null;
  const title = hi ? "परीक्षा तिथि-पत्रक" : "Exam Date Sheet";
  const text = [
    hi ? `${ACADEMY_INFO.nameHi}, रामानुजगंज` : `${ACADEMY_INFO.nameEn}, Ramanujganj`,
    `${title} — ${sheet.title}`,
    `${hi ? "बैच" : "Batch"}: ${batchName}`,
    ...sheet.rows
      .filter((r) => r.subject.trim())
      .map(
        (r, i) =>
          `${i + 1}. ${r.subject.trim()} — ${formatDateDayDoc(r.date, hi ? "hi" : "en")} — ${formatTimeDoc(r.start_time, hi ? "hi" : "en")}${r.end_time ? ` ${hi ? "से" : "to"} ${formatTimeDoc(r.end_time, hi ? "hi" : "en")}` : ""}`
      ),
    ...(sheet.note ? [sheet.note] : []),
  ].join("\n");

  const sendSmsAll = async () => {
    if (sending) return;
    setSending(true);
    try {
      const today = todayISO();
      const smsRows = parentSmsRows(
        students,
        (st) => ({
          message: renderSmsTemplate(settings, "exam_sheet_sms", {
            name: smsFirstName(st.name),
            naam: st.name,
            test: sheet.title,
            batch: batchName,
            date: formatDate(today, "hi"),
          }),
          dedupeKey: `exam-sheet:${sheet.id}:${st.id}:${today}`,
        }),
        "exam_sheet",
        profile?.id
      );
      if (smsRows.length === 0) {
        toast(
          hi
            ? "मोबाइल नंबर वाले विद्यार्थी नहीं मिले।"
            : "No students with a mobile number were found.",
          { tone: "error" }
        );
        return;
      }
      const tally = await queueSmsBatch(smsRows);
      toast(
        hi
          ? `${tally.queued} संदेश SMS कतार में डाल दिए गए हैं${tally.already ? `, ${tally.already} पहले से कतार में हैं` : ""}${tally.failed ? `, ${tally.failed} नहीं जा सके` : ""}।`
          : `${tally.queued} message(s) added to the SMS queue${tally.already ? `, ${tally.already} already queued` : ""}${tally.failed ? `, ${tally.failed} failed` : ""}.`,
        { tone: tally.failed ? "error" : "success" }
      );
    } finally {
      setSending(false);
    }
  };

  const whatsappList = students
    .filter((st) => st.active && smsMobile(parentMobileOf(st)))
    .filter(
      (st, i, arr) =>
        arr.findIndex(
          (x) => smsMobile(parentMobileOf(x)) === smsMobile(parentMobileOf(st))
        ) === i
    );

  return (
    <Sheet
      open
      onClose={onClose}
      title={title}
      subtitle={`${sheet.title} · ${batchName}`}
      size="lg"
      footer={
        <>
          <Button variant="secondary" size="sm" onClick={onClose}>
            {hi ? "बंद कीजिए" : "Close"}
          </Button>
          <DocImageButtons
            targetRef={docRef}
            filename={`exam-date-sheet-${todayISO()}.jpg`}
            title={`${title} — ${sheet.title}`}
            hi={hi}
          />
          <Button size="sm" variant="secondary" onClick={() => setShowWhatsapp((v) => !v)}>
            <MessageCircle size={13} /> WhatsApp
          </Button>
          <Button size="sm" variant="secondary" disabled={sending} onClick={sendSmsAll}>
            <Send size={13} />{" "}
            {sending
              ? hi ? "भेजा जा रहा है…" : "Sending…"
              : hi ? "सभी अभिभावकों को SMS" : "SMS to All Parents"}
          </Button>
          <Button
            size="sm"
            onClick={() =>
              printDocHtml(title, docRef.current?.outerHTML || "", hi, () => undefined)
            }
          >
            <Printer size={13} /> {hi ? "छापिए" : "Print"}
          </Button>
        </>
      }
    >
      <style>{DOC_CSS}</style>
      {showWhatsapp && (
        <div className="mb-4 space-y-1.5">
          <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
            {hi
              ? "WhatsApp पर एक-एक करके भेजिए (एक नंबर पर एक ही बार):"
              : "Send on WhatsApp one by one (once per number):"}
          </div>
          {whatsappList.length === 0 ? (
            <p className="text-xs text-slate-500">
              {hi ? "मोबाइल नंबर वाले विद्यार्थी नहीं मिले।" : "No students with a mobile number."}
            </p>
          ) : (
            whatsappList.map((st) => (
              <a
                key={st.id}
                href={whatsappUrl(parentMobileOf(st), text)}
                target="_blank"
                rel="noreferrer"
                className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-[#1F2F47] px-3 py-2 text-sm hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <span className="font-medium">{st.name}</span>
                <span className="inline-flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                  <MessageCircle size={13} /> WhatsApp
                </span>
              </a>
            ))
          )}
        </div>
      )}
      <div className="tpa-doc" ref={docRef}>
        <Letterhead
          logoSrc={logoSrc}
          title={title}
          lang={hi ? "hi" : "en"}
          meta={`${batchName} · ${formatDate(todayISO(), lang)}`}
        />
        <div className="lh-center lh-big" style={{ fontSize: 17 }}>
          {sheet.title}
        </div>
        <table className="lh-table">
          <thead>
            <tr>
              <th style={{ textAlign: "center" }}>{hi ? "क्र." : "No."}</th>
              <th>{hi ? "विषय" : "Subject"}</th>
              <th>{hi ? "तारीख़ और दिन" : "Date and Day"}</th>
              <th>{hi ? "समय" : "Time"}</th>
            </tr>
          </thead>
          <tbody>
            {sheet.rows
              .filter((r) => r.subject.trim())
              .map((r, i) => (
                <tr key={`${r.subject}-${r.date}-${i}`}>
                  <td className="num">{i + 1}</td>
                  <td>
                    <b>{r.subject.trim()}</b>
                  </td>
                  <td>{formatDateDayDoc(r.date, hi ? "hi" : "en")}</td>
                  <td>
                    {formatTimeDoc(r.start_time, hi ? "hi" : "en")}
                    {r.end_time
                      ? ` ${hi ? "से" : "to"} ${formatTimeDoc(r.end_time, hi ? "hi" : "en")}`
                      : ""}
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
        {sheet.note && <p>{sheet.note}</p>}
        <div className="lh-sign">
          <div>{hi ? "कक्षा शिक्षक" : "Class Teacher"}</div>
          <div>{hi ? "प्राचार्य / निदेशक" : "Principal / Director"}</div>
        </div>
        <DocFoot
          text={renderTemplate(settings, hi ? "document_footer_hi" : "document_footer_en", {
            test: sheet.title,
          })}
        />
      </div>
    </Sheet>
  );
};

/* ================================================================== */
/* Pravesh-patra (admit card) — poora batch                           */
/* ================================================================== */

export const AdmitBatchSheet: React.FC<{
  sourceId: string;
  examTitle: string;
  rows: AdmitRow[];
  note?: string | null;
  batchName: string;
  students: Student[];
  logoSrc: string;
  onClose: () => void;
}> = ({ sourceId, examTitle, rows, note, batchName, students, logoSrc, onClose }) => {
  const { lang } = useI18n();
  const { settings, profile } = useAppData();
  const hi = lang === "hi";
  const { toast } = useToast();
  const [docLang, setDocLang] = useState<DocLang>("hi");
  const dhi = docLang === "hi";
  const [sending, setSending] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const active = students
    .filter((st) => st.active)
    .sort((a, b) => a.name.localeCompare(b.name));
  const validRows = rows.filter((r) => r.subject.trim());
  const instructions = templateLines(
    settings,
    dhi ? "admit_card_instructions_hi" : "admit_card_instructions_en"
  );

  const cardHtml = (st: Student): string => {
    const esc = escapeHtml;
    const rowsHtml = validRows
      .map(
        (r, i) =>
          `<tr><td class="num">${i + 1}</td><td><b>${esc(r.subject.trim())}</b></td>` +
          `<td>${esc(formatDateDayDoc(r.date, docLang))}</td>` +
          `<td>${esc(formatTimeDoc(r.start_time, docLang))}${r.end_time ? ` ${dhi ? "से" : "to"} ${esc(formatTimeDoc(r.end_time, docLang))}` : ""}</td></tr>`
      )
      .join("");
    return (
      `<div class="tpa-doc tpa-page">` +
      `<div class="lh-head"><img class="lh-logo" src="${esc(absUrl(logoSrc))}" alt="" />` +
      `<div><div class="lh-name">${esc(dhi ? ACADEMY_INFO.nameHi : ACADEMY_INFO.nameEn)}</div>` +
      `<div class="lh-sub">${esc(dhi ? ACADEMY_INFO.addressHi : ACADEMY_INFO.addressEn)} · ${dhi ? "फ़ोन" : "Phone"} ${ACADEMY_INFO.phone}</div></div></div>` +
      `<div class="lh-title"><h2>${dhi ? "परीक्षा प्रवेश-पत्र" : "Exam Admit Card"}</h2>` +
      `<div class="lh-meta">${esc(batchName)} · ${formatDate(todayISO(), docLang)}</div></div>` +
      (examTitle.trim()
        ? `<div class="lh-center lh-big" style="font-size:17px">${esc(examTitle.trim())}</div>`
        : "") +
      `<div class="lh-row"><span>${dhi ? "विद्यार्थी का नाम" : "Student Name"}</span><b>${esc(st.name)}</b></div>` +
      (st.father_name || st.parent_name
        ? `<div class="lh-row"><span>${dhi ? "पिता का नाम" : "Father's Name"}</span><b>${esc(st.father_name || st.parent_name || "")}</b></div>`
        : "") +
      `<div class="lh-row"><span>${dhi ? "बैच" : "Batch"}</span><b>${esc(batchName)}</b></div>` +
      (st.class_name
        ? `<div class="lh-row"><span>${dhi ? "कक्षा" : "Class"}</span><b>${esc(st.class_name)}</b></div>`
        : "") +
      `<div class="lh-row"><span>${dhi ? "प्रवेश क्रमांक" : "Admission No."}</span><b>${esc(st.admission_no || "—")}</b></div>` +
      `<h3 style="margin:14px 0 2px;color:#14532d">${dhi ? "परीक्षा का कार्यक्रम" : "Exam Schedule"}</h3>` +
      `<table class="lh-table"><thead><tr><th style="text-align:center">${dhi ? "क्र." : "No."}</th>` +
      `<th>${dhi ? "विषय" : "Subject"}</th><th>${dhi ? "तारीख़ और दिन" : "Date and Day"}</th>` +
      `<th>${dhi ? "समय" : "Time"}</th></tr></thead><tbody>${rowsHtml}</tbody></table>` +
      (note?.trim() ? `<p>${esc(note.trim())}</p>` : "") +
      `<h3 style="margin:12px 0 2px;color:#14532d">${dhi ? "निर्देश" : "Instructions"}</h3>` +
      `<ol class="lh-terms">${instructions.map((x) => `<li>${esc(x)}</li>`).join("")}</ol>` +
      `<div class="lh-sign"><div>${dhi ? "विद्यार्थी के हस्ताक्षर" : "Student Signature"}</div>` +
      `<div>${dhi ? "प्राचार्य / निदेशक" : "Principal / Director"}</div></div>` +
      `</div>`
    );
  };

  const printAll = () => {
    if (validRows.length === 0) {
      toast(
        hi
          ? "पहले कम से कम एक विषय जोड़िए।"
          : "Please add at least one subject first.",
        { tone: "error" }
      );
      return;
    }
    printDocHtml(
      dhi ? "परीक्षा प्रवेश-पत्र" : "Exam Admit Cards",
      active.map(cardHtml).join(""),
      dhi,
      () =>
        toast(
          hi
            ? "छपाई का पन्ना नहीं खुल सका।"
            : "The print page could not be opened.",
          { tone: "error" }
        )
    );
  };

  const sendSmsAll = async () => {
    if (sending) return;
    setSending(true);
    try {
      const today = todayISO();
      const smsRows = parentSmsRows(
        active,
        (st) => ({
          message: renderSmsTemplate(settings, "admit_card_sms", {
            name: smsFirstName(st.name),
            naam: st.name,
            test: examTitle,
            class_name: st.class_name || "",
            admission_no: st.admission_no || "",
          }),
          // Dedupe me tithi-patrak/test ki pehchan bhi hai —
          // do alag parikshaon ka sandesh alag-alag jayega.
          dedupeKey: `admit:${sourceId}:${st.id}:${today}`,
        }),
        "admit_card",
        profile?.id
      );
      if (smsRows.length === 0) {
        toast(
          hi
            ? "मोबाइल नंबर वाले विद्यार्थी नहीं मिले।"
            : "No students with a mobile number were found.",
          { tone: "error" }
        );
        return;
      }
      const tally = await queueSmsBatch(smsRows);
      toast(
        hi
          ? `${tally.queued} संदेश SMS कतार में डाल दिए गए हैं${tally.already ? `, ${tally.already} पहले से कतार में हैं` : ""}${tally.failed ? `, ${tally.failed} नहीं जा सके` : ""}।`
          : `${tally.queued} message(s) added to the SMS queue${tally.already ? `, ${tally.already} already queued` : ""}${tally.failed ? `, ${tally.failed} failed` : ""}.`,
        { tone: tally.failed ? "error" : "success" }
      );
    } finally {
      setSending(false);
    }
  };

  return (
    <Sheet
      open
      onClose={onClose}
      title={hi ? "परीक्षा प्रवेश-पत्र — पूरा बैच" : "Exam Admit Cards — Whole Batch"}
      subtitle={`${examTitle} · ${batchName} · ${active.length} ${hi ? "विद्यार्थी" : "students"}`}
      size="lg"
      footer={
        <>
          <Button variant="secondary" size="sm" onClick={onClose}>
            {hi ? "बंद कीजिए" : "Close"}
          </Button>
          <Button size="sm" variant="secondary" disabled={sending || active.length === 0} onClick={sendSmsAll}>
            <Send size={13} />{" "}
            {sending
              ? hi ? "भेजा जा रहा है…" : "Sending…"
              : hi ? "सभी अभिभावकों को SMS" : "SMS to All Parents"}
          </Button>
          <Button size="sm" disabled={active.length === 0} onClick={printAll}>
            <Printer size={13} />{" "}
            {hi ? "सभी छापिए (हर एक अलग पन्ना)" : "Print All (one per page)"}
          </Button>
        </>
      }
    >
      <style>{DOC_CSS}</style>
      <div className="mb-4">
        <DocLangToggle value={docLang} onChange={setDocLang} hi={hi} />
      </div>
      <div ref={listRef} className="divide-y divide-slate-100 dark:divide-[#1A2940]">
        {active.length === 0 ? (
          <p className="text-sm text-slate-500 py-4">
            {hi ? "इस बैच में कोई सक्रिय विद्यार्थी नहीं है।" : "No active students in this batch."}
          </p>
        ) : (
          active.map((st, i) => (
            <div key={st.id} className="py-2.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-medium text-slate-900 dark:text-white">
                  {i + 1}. {st.name}
                </div>
                <div className="text-xs text-slate-500 tabular-nums">
                  {[st.admission_no, st.class_name, parentMobileOf(st)]
                    .filter(Boolean)
                    .join(" · ")}
                </div>
              </div>
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  printDocHtml(
                    dhi ? "परीक्षा प्रवेश-पत्र" : "Exam Admit Card",
                    cardHtml(st),
                    dhi,
                    () => undefined
                  )
                }
              >
                <Printer size={13} /> {hi ? "छापिए" : "Print"}
              </Button>
            </div>
          ))
        )}
      </div>
    </Sheet>
  );
};
