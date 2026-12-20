import React, { useEffect, useRef, useState } from "react";
import { shareText } from "../lib/smsBridge";
import { useI18n } from "../lib/i18n";
import { useAppData } from "../lib/appContext";
import {
  Award,
  Download,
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
  todayISO,
  whatsappUrl,
} from "../lib/utils";
import { Button, Field, Input, Select, Sheet, useToast } from "./ui/Primitives";
import { TimeSelect } from "./TimeSelect";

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

/** प्रवेश पत्र की शर्तें — हमेशा हिंदी देवनागरी (पुराने app की तय शर्तें)। */
export const ADMISSION_TERMS_HI = [
  "फीस हर महीने की 7 तारीख़ तक जमा करनी होगी; उसके बाद ₹100 विलंब शुल्क लगेगा।",
  "बीच महीने में प्रवेश हो या विद्यार्थी बीच महीने में छोड़े, उस महीने की फीस दिन के हिसाब से लगेगी — पूरे महीने की नहीं।",
  "विद्यार्थी कुछ दिन न आए तो उन दिनों की फीस वापस नहीं होगी; लंबे समय के लिए बंद करना हो तो पहले अकादमी में बताएँ, तभी बंद दिनों की फीस नहीं लगेगी।",
  "बैच और कक्षा का समय अकादमी तय करेगी; समय बदले तो पहले बता दिया जाएगा।",
  "किताब, कॉपी और अपना सामान विद्यार्थी को साथ लाना होगा; अकादमी का सामान ख़राब हो तो उसकी भरपाई करनी होगी।",
  "विद्यार्थी का मोबाइल नंबर या पता बदले तो अकादमी में तुरंत बताएँ, ताकि फीस और ज़रूरी सूचना मिलती रहे।",
  "प्रवेश छोड़ना हो तो पहले अकादमी में बताएँ और बाकी फीस जमा करके जाएँ।",
];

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
const feeRowsOf = (s: Student, batch?: Batch): Array<[string, string]> => {
  const own = s.fee_amount != null && Number(s.fee_amount) > 0;
  const base = own
    ? Number(s.fee_amount)
    : Number(batch?.monthly_fee ?? batch?.fee_amount ?? 0);
  const discount = Number(s.discount || 0);
  if (base <= 0) return [["मासिक फीस", "अकादमी में तय करके बता दी जाएगी"]];
  const rows: Array<[string, string]> = [];
  if (!own) rows.push(["बैच की मासिक फीस", formatINR(base)]);
  if (discount > 0) rows.push(["छूट", formatINR(discount)]);
  rows.push(["मासिक फीस (देय)", formatINR(Math.max(0, base - discount))]);
  return rows;
};

const Letterhead: React.FC<{ logoSrc: string; title: string; meta: string }> = ({
  logoSrc,
  title,
  meta,
}) => (
  <>
    <div className="lh-head">
      <img className="lh-logo" src={absUrl(logoSrc)} alt="" />
      <div>
        <div className="lh-name">{ACADEMY_INFO.nameHi}</div>
        <div className="lh-sub">
          {ACADEMY_INFO.addressHi} · फ़ोन {ACADEMY_INFO.phone}
        </div>
      </div>
    </div>
    <div className="lh-title">
      <h2>{title}</h2>
      <div className="lh-meta">{meta}</div>
    </div>
  </>
);

const DocFoot: React.FC = () => (
  <div className="lh-foot">
    धन्यवाद! · {ACADEMY_INFO.nameHi}, रामानुजगंज · फ़ोन {ACADEMY_INFO.phone} ·{" "}
    {ACADEMY_INFO.website}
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
  // Settings se badli sharten (Admin) — na hon to tay Devanagari sharten.
  const admissionTerms =
    settings.admission_terms_hi && settings.admission_terms_hi.trim()
      ? settings.admission_terms_hi.split("\n").map((x) => x.trim()).filter(Boolean)
      : ADMISSION_TERMS_HI;
  const hi = lang === "hi";
  const docRef = useRef<HTMLDivElement>(null);
  const [type, setType] = useState<StudentDocType>(initialType);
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
  const todayHi = formatDate(todayISO(), "hi");
  const certTitle = CERT_TYPES[certType];
  const title = type === "certificate" ? certTitle : DOC_TITLES[type];
  const meta =
    (s.admission_no ? `क्रमांक: ${s.admission_no} · ` : "") +
    `दिनांक: ${type === "certificate" ? formatDate(certDate, "hi") : todayHi}`;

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
    const head = [`${ACADEMY_INFO.nameHi}, रामानुजगंज`, title, ""];
    const foot = [
      "",
      "धन्यवाद!",
      `${ACADEMY_INFO.nameHi} · संपर्क: ${ACADEMY_INFO.phone}`,
    ];
    if (type === "letter") {
      return [
        ...head,
        "प्रिय अभिभावक,",
        "",
        `${s.name} का प्रवेश ${ACADEMY_INFO.nameHi} में हो गया है।`,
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
        "ऊपर की शर्तें मानकर प्रवेश लिया गया है।",
        ...foot,
      ].join("\n");
    }
    if (type === "certificate") {
      return [
        ...head,
        "यह प्रमाणित किया जाता है कि",
        `नाम: ${s.name}`,
        `बैच: ${batchName}`,
        ...(s.class_name ? [`कक्षा: ${s.class_name}`] : []),
        `प्रवेश क्रमांक: ${s.admission_no || "—"}`,
        "",
        `को ${certTitle} दिया जाता है।`,
        ...(certReason.trim() ? ["", certReason.trim()] : []),
        "",
        `तारीख़: ${formatDate(certDate, "hi")}`,
        `हस्ताक्षर: ${ACADEMY_INFO.nameHi}`,
        ...foot,
      ].join("\n");
    }
    if (type === "admit") {
      return [
        ...head,
        ...(admitTitle.trim() ? [admitTitle.trim(), ""] : []),
        `नाम: ${s.name}`,
        ...(s.father_name || s.parent_name
          ? [`पिता का नाम: ${s.father_name || s.parent_name}`]
          : []),
        `बैच: ${batchName}`,
        ...(s.class_name ? [`कक्षा: ${s.class_name}`] : []),
        `प्रवेश क्रमांक: ${s.admission_no || "—"}`,
        "",
        "परीक्षा का कार्यक्रम:",
        ...validAdmitRows.map(
          (r, i) =>
            `${i + 1}. ${r.subject.trim()} — ${formatDateDayHi(r.date)} — ${formatTimeHi(r.start_time)}${r.end_time ? ` से ${formatTimeHi(r.end_time)}` : ""}`
        ),
        ...(admitNote.trim() ? ["", admitNote.trim()] : []),
        "",
        "निर्देश:",
        "1. परीक्षा से 15 मिनट पहले अकादमी पहुँचिए।",
        "2. यह प्रवेश-पत्र साथ लाइए।",
        "3. कलम और ज़रूरी सामान साथ लाइए; मोबाइल परीक्षा कक्ष में न लाएँ।",
        ...foot,
      ].join("\n");
    }
    return [
      `${ACADEMY_INFO.nameHi}, रामानुजगंज`,
      "विद्यार्थी पहचान-पत्र",
      `नाम: ${s.name}`,
      `बैच: ${batchName}`,
      `प्रवेश क्रमांक: ${s.admission_no || "—"}`,
      `मोबाइल: ${parentMobileOf(s) || "—"}`,
    ].join("\n");
  };

  /* छपाई/डाउनलोड के लिए पूरा स्वतंत्र पन्ना (A4, एक पन्ना) */
  const standaloneHtml = (): string =>
    `<!doctype html><html lang="hi"><head><meta charset="utf-8">` +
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
          <Button variant="secondary" size="sm" onClick={downloadDoc}>
            <Download size={13} /> {hi ? "डाउनलोड कीजिए" : "Download"}
          </Button>
        </>
      }
    >
      <style>{DOC_CSS}</style>

      {/* दस्तावेज़ चुनिए */}
      <div className="flex flex-wrap gap-2 mb-4">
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

      {type === "certificate" && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
          <Field label={hi ? "प्रमाण-पत्र का प्रकार" : "Certificate type"}>
            <Select
              value={certType}
              onChange={(e) => setCertType(e.target.value as CertType)}
            >
              {(Object.keys(CERT_TYPES) as CertType[]).map((k) => (
                <option key={k} value={k}>
                  {CERT_TYPES[k]}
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
        <Letterhead logoSrc={logoSrc} title={title} meta={meta} />

        {type === "letter" && (
          <>
            <p>प्रिय अभिभावक,</p>
            <p>
              {s.name} का प्रवेश {ACADEMY_INFO.nameHi} में हो गया है।
            </p>
            <div className="lh-cols">
              <div className="lh-main">
                <Rows rows={letterRows} />
              </div>
              <div className="lh-photo">
                {photoSrc ? <img src={photoSrc} alt="" onError={() => setFailedPhotoSrc(photoSrc)} /> : "फ़ोटो"}
              </div>
            </div>
            <h3 style={{ margin: "14px 0 2px", color: "#14532d" }}>नियम और शर्तें</h3>
            <ol className="lh-terms">
              {admissionTerms.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ol>
            <p style={{ marginTop: 12 }}>ऊपर की शर्तें मानकर प्रवेश लिया गया है।</p>
            <div className="lh-sign">
              <div>अभिभावक के हस्ताक्षर</div>
              <div>प्राचार्य / निदेशक</div>
            </div>
          </>
        )}

        {type === "certificate" && (
          <>
            <div className="lh-center">
              <p>यह प्रमाणित किया जाता है कि</p>
              <div className="lh-big">{s.name}</div>
              <p className="lh-muted">
                {batchName}
                {s.class_name ? ` · ${s.class_name}` : ""} · प्रवेश क्रमांक:{" "}
                {s.admission_no || "—"}
              </p>
              <p>को {certTitle} दिया जाता है।</p>
              {certReason.trim() && <p>{certReason.trim()}</p>}
            </div>
            <div className="lh-sign">
              <div>तारीख़: {formatDate(certDate, "hi")}</div>
              <div>प्राचार्य / निदेशक</div>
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
                    ["विद्यार्थी का नाम", s.name],
                    ["पिता का नाम", s.father_name || s.parent_name || ""],
                    ["बैच", batchName === "—" ? "" : batchName],
                    ["कक्षा", s.class_name || ""],
                    ["प्रवेश क्रमांक", s.admission_no || "—"],
                  ]}
                />
              </div>
              <div className="lh-photo">
                {photoSrc ? <img src={photoSrc} alt="" onError={() => setFailedPhotoSrc(photoSrc)} /> : "फ़ोटो"}
              </div>
            </div>

            <h3 style={{ margin: "14px 0 2px", color: "#14532d" }}>
              परीक्षा का कार्यक्रम
            </h3>
            {validAdmitRows.length ? (
              <table className="lh-table">
                <thead>
                  <tr>
                    <th style={{ textAlign: "center" }}>क्र.</th>
                    <th>विषय</th>
                    <th>तारीख़ और दिन</th>
                    <th>समय</th>
                  </tr>
                </thead>
                <tbody>
                  {validAdmitRows.map((r, i) => (
                    <tr key={`${r.subject}-${r.date}-${i}`}>
                      <td className="num">{i + 1}</td>
                      <td>
                        <b>{r.subject.trim()}</b>
                      </td>
                      <td>{formatDateDayHi(r.date)}</td>
                      <td>
                        {formatTimeHi(r.start_time)}
                        {r.end_time ? ` से ${formatTimeHi(r.end_time)}` : ""}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="lh-muted">विषय और तारीख़ ऊपर भरिए, कार्यक्रम यहाँ आएगा।</p>
            )}

            {admitNote.trim() && <p>{admitNote.trim()}</p>}

            <h3 style={{ margin: "12px 0 2px", color: "#14532d" }}>निर्देश</h3>
            <ol className="lh-terms">
              <li>परीक्षा से 15 मिनट पहले अकादमी पहुँचिए।</li>
              <li>यह प्रवेश-पत्र साथ लाइए।</li>
              <li>कलम और ज़रूरी सामान साथ लाइए; मोबाइल परीक्षा कक्ष में न लाएँ।</li>
            </ol>

            <div className="lh-sign">
              <div>विद्यार्थी के हस्ताक्षर</div>
              <div>प्राचार्य / निदेशक</div>
            </div>
          </>
        )}

        {type === "id" && (
          <div className="id-box">
            <div className="lh-center lh-muted">रामानुजगंज · विद्यार्थी पहचान-पत्र</div>
            <div className="id-photo" style={{ marginTop: 10 }}>
              {photoSrc ? <img src={photoSrc} alt="" onError={() => setFailedPhotoSrc(photoSrc)} /> : "फ़ोटो"}
            </div>
            <Rows
              rows={[
                ["नाम", s.name],
                ["बैच", batchName],
                ["प्रवेश क्रमांक", s.admission_no || "—"],
                ["मोबाइल", parentMobileOf(s) || "—"],
              ]}
            />
            <div className="lh-sign" style={{ marginTop: 34 }}>
              <div>प्राचार्य / निदेशक</div>
            </div>
            <p className="lh-muted lh-center" style={{ marginTop: 10 }}>
              {ACADEMY_INFO.addressHi} · {ACADEMY_INFO.phone}
            </p>
          </div>
        )}

        <DocFoot />
      </div>
    </Sheet>
  );
};

export default StudentDocumentSheet;
