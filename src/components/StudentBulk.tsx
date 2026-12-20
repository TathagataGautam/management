import React, { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Upload } from "lucide-react";
import { sb } from "../lib/supabase";
import { useAppData } from "../lib/appContext";
import { useI18n } from "../lib/i18n";
import { logActivity } from "../lib/activity";
import { formatDate, todayISO } from "../lib/utils";
import type { Student } from "../lib/types";
import { Avatar } from "./PhotoCrop";
import {
  Button,
  Field,
  Input,
  Select,
  Sheet,
  StatusText,
  Textarea,
  useToast,
} from "./ui/Primitives";

/**
 * एक साथ प्रवेश (bulk admission) और नया सत्र (bulk batch move)।
 * अधिकार वैसे ही: प्रवेश Manager या admission tick वाला; नया सत्र
 * बनाना सिर्फ़ Admin (sessions RLS), बैच बदलना Manager।
 * नाम जैसा लिखा है वैसा ही रहता है — कहीं बड़ा-छोटा अक्षर नहीं बदला जाता।
 */

/* ---------------- साझा छोटे नियम ---------------- */

const normKey = (v?: string | null): string =>
  (v || "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");

const normMobile = (v?: string | null): string => {
  let d = (v || "").replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return d;
};

const DEV_DIGITS = "०१२३४५६७८९";
const toArabicDigits = (s: string): string =>
  s.replace(/[०-९]/g, (ch) => String(DEV_DIGITS.indexOf(ch)));
const toDevDigits = (s: string): string =>
  s.replace(/[0-9]/g, (ch) => DEV_DIGITS[Number(ch)]);

/** "Class 5" -> "Class 6", "कक्षा ५" -> "कक्षा ६"; अंक न हो तो वैसा ही। */
export const classPlusOne = (value?: string | null): string | null => {
  const raw = (value || "").trim();
  if (!raw) return null;
  const m = raw.match(/[0-9]+|[०-९]+/);
  if (!m || m.index === undefined) return raw;
  const next = Number(toArabicDigits(m[0])) + 1;
  const replaced = /[०-९]/.test(m[0]) ? toDevDigits(String(next)) : String(next);
  return raw.slice(0, m.index) + replaced + raw.slice(m.index + m[0].length);
};

const firstNumber = (value?: string | null): number | null => {
  const m = (value || "").match(/[0-9]+|[०-९]+/);
  return m ? Number(toArabicDigits(m[0])) : null;
};

const isMissingTableError = (
  error: { code?: string; message?: string } | null | undefined
): boolean =>
  !!error &&
  (error.code === "42P01" ||
    error.code === "PGRST205" ||
    /does not exist|schema cache|could not find the table/i.test(
      error.message || ""
    ));

/* ---------------- एक साथ प्रवेश ---------------- */

type BulkField =
  | "name"
  | "mobile"
  | "father_name"
  | "mother_name"
  | "batch"
  | "class_name"
  | "admission_no"
  | "admission_date"
  | "dob"
  | "gender"
  | "fee_amount"
  | "discount"
  | "address";

const HEADER_ALIASES: Record<string, BulkField> = {};
const alias = (field: BulkField, names: string[]) =>
  names.forEach((n) => (HEADER_ALIASES[normKey(n).replace(/ /g, "")] = field));
alias("name", ["name", "student name", "student", "नाम", "विद्यार्थी का नाम", "विद्यार्थी"]);
alias("mobile", ["mobile", "phone", "mobile number", "contact", "मोबाइल", "फ़ोन", "फोन", "मोबाइल नंबर"]);
alias("father_name", ["father", "father name", "guardian", "parent", "parent name", "पिता का नाम", "पिता", "अभिभावक", "अभिभावक का नाम"]);
alias("mother_name", ["mother", "mother name", "माता का नाम", "माता"]);
alias("batch", ["batch", "batch name", "बैच"]);
alias("class_name", ["class", "class name", "कक्षा"]);
alias("admission_no", ["admission no", "admission number", "admission", "id", "प्रवेश क्रमांक", "प्रवेश संख्या"]);
alias("admission_date", ["admission date", "प्रवेश तिथि"]);
alias("dob", ["dob", "date of birth", "birth date", "जन्म तिथि"]);
alias("gender", ["gender", "sex", "लिंग"]);
alias("fee_amount", ["fee", "fees", "monthly fee", "fee amount", "फीस", "मासिक फीस"]);
alias("discount", ["discount", "छूट"]);
alias("address", ["address", "पता"]);

/** बिना शीर्षक के क्रम: नाम, मोबाइल, पिता/अभिभावक, बैच, कक्षा, प्रवेश क्रमांक */
const POSITIONAL: BulkField[] = [
  "name",
  "mobile",
  "father_name",
  "batch",
  "class_name",
  "admission_no",
];

/** चिपकाया/CSV पाठ -> पंक्तियाँ। Tab (Excel), अल्पविराम, ; या | अपने आप। */
function splitRows(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, "");
  const firstLine = clean.split(/\r?\n/).find((l) => l.trim()) || "";
  const counts: Array<[string, number]> = ["\t", ",", ";", "|"].map((d) => [
    d,
    firstLine.split(d).length - 1,
  ]);
  counts.sort((a, b) => b[1] - a[1]);
  const delim = counts[0][1] > 0 ? counts[0][0] : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') inQuotes = false;
      else cell += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === delim) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && next === "\n") i++;
      row.push(cell);
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((x) => x.trim())) rows.push(row);
  return rows.map((r) => r.map((c) => c.trim()));
}

const parseDateCell = (v: string): string | null => {
  const s = toArabicDigits(v.trim());
  if (!s) return null;
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = s.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return null;
};

const parseGender = (v: string): string | null => {
  const s = v.trim().toLowerCase();
  if (!s) return null;
  if (["m", "male", "boy", "लड़का", "पुरुष"].includes(s)) return "male";
  if (["f", "female", "girl", "लड़की", "महिला"].includes(s)) return "female";
  if (["other", "अन्य"].includes(s)) return "other";
  return v.trim();
};

interface BulkRow {
  index: number;
  values: Partial<Record<BulkField, string>>;
  payload: Record<string, unknown> | null;
  batchName: string;
  errors: string[];
  warnings: string[];
  duplicateOf: string | null;
}

export const BulkAdmissionSheet: React.FC<{
  open: boolean;
  onClose: () => void;
}> = ({ open, onClose }) => {
  const { students, batches, profile, isManager, hasRight, refreshCore } =
    useAppData();
  const { lang } = useI18n();
  const hi = lang === "hi";
  const { toast } = useToast();
  const canAdd = isManager || hasRight("admission");

  const [text, setText] = useState("");
  const [defaultBatchId, setDefaultBatchId] = useState("");
  const [admissionDate, setAdmissionDate] = useState(todayISO());
  const [ticked, setTicked] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [failures, setFailures] = useState<string[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);

  const rows = useMemo<BulkRow[]>(() => {
    if (!text.trim()) return [];
    const grid = splitRows(text);
    if (!grid.length) return [];
    const headerFields = grid[0].map(
      (h) => HEADER_ALIASES[normKey(h).replace(/ /g, "")]
    );
    const hasHeader = headerFields.filter(Boolean).length >= 1 &&
      headerFields.includes("name");
    const fields: Array<BulkField | undefined> = hasHeader
      ? headerFields
      : POSITIONAL;
    const dataRows = hasHeader ? grid.slice(1) : grid;

    const batchByName = new Map(
      batches.map((b) => [normKey(b.name), b])
    );
    const existingByAdmission = new Map<string, Student>();
    const existingByNameMobile = new Map<string, Student>();
    const existingByNameFather = new Map<string, Student>();
    students.forEach((s) => {
      if (s.admission_no)
        existingByAdmission.set(normKey(s.admission_no), s);
      const mob = normMobile(s.mobile || s.father_mobile);
      if (mob) existingByNameMobile.set(`${normKey(s.name)}|${mob}`, s);
      const father = s.father_name || s.parent_name;
      if (father)
        existingByNameFather.set(`${normKey(s.name)}|${normKey(father)}`, s);
    });
    const seenInPaste = new Map<string, number>();

    return dataRows.map((cells, index) => {
      const values: Partial<Record<BulkField, string>> = {};
      fields.forEach((f, i) => {
        if (f && cells[i]) values[f] = cells[i];
      });
      const errors: string[] = [];
      const warnings: string[] = [];
      const name = (values.name || "").trim();
      if (!name)
        errors.push(hi ? "नाम नहीं है" : "Name is missing");

      const mobile = normMobile(values.mobile);
      if (values.mobile && mobile.length !== 10)
        warnings.push(
          hi
            ? `मोबाइल नंबर ठीक नहीं लगता: ${values.mobile}`
            : `Mobile number looks wrong: ${values.mobile}`
        );

      let batch = values.batch
        ? batchByName.get(normKey(values.batch))
        : batches.find((b) => b.id === defaultBatchId);
      if (values.batch && !batch) {
        errors.push(
          hi
            ? `बैच नहीं मिला: ${values.batch}`
            : `Batch not found: ${values.batch}`
        );
        batch = batches.find((b) => b.id === defaultBatchId);
      }
      if (!batch)
        warnings.push(hi ? "बैच नहीं चुना गया" : "No batch chosen");

      const dob = values.dob ? parseDateCell(values.dob) : null;
      if (values.dob && !dob)
        warnings.push(
          hi ? `जन्म तिथि समझ नहीं आई: ${values.dob}` : `Date of birth not understood: ${values.dob}`
        );
      const admDate = values.admission_date
        ? parseDateCell(values.admission_date)
        : null;
      if (values.admission_date && !admDate)
        warnings.push(
          hi
            ? `प्रवेश तिथि समझ नहीं आई: ${values.admission_date}`
            : `Admission date not understood: ${values.admission_date}`
        );

      // दोहराव की चेतावनी — पहले से दर्ज, या इसी सूची में दो बार
      let duplicateOf: string | null = null;
      const admissionNo = (values.admission_no || "").trim();
      if (admissionNo && existingByAdmission.has(normKey(admissionNo))) {
        const s = existingByAdmission.get(normKey(admissionNo))!;
        duplicateOf = s.name;
        errors.push(
          hi
            ? `प्रवेश क्रमांक ${admissionNo} पहले से ${s.name} का है`
            : `Admission No. ${admissionNo} already belongs to ${s.name}`
        );
      }
      if (name && mobile.length === 10) {
        const s = existingByNameMobile.get(`${normKey(name)}|${mobile}`);
        if (s && !duplicateOf) duplicateOf = s.name;
      }
      if (name && values.father_name && !duplicateOf) {
        const s = existingByNameFather.get(
          `${normKey(name)}|${normKey(values.father_name)}`
        );
        if (s) duplicateOf = s.name;
      }
      const pasteKey = `${normKey(name)}|${mobile || normKey(values.father_name)}`;
      if (name && seenInPaste.has(pasteKey) && !duplicateOf)
        duplicateOf = hi
          ? `इसी सूची की पंक्ति ${seenInPaste.get(pasteKey)! + 1}`
          : `row ${seenInPaste.get(pasteKey)! + 1} of this list`;
      if (name && !seenInPaste.has(pasteKey)) seenInPaste.set(pasteKey, index);
      if (duplicateOf && !errors.length)
        warnings.push(
          hi
            ? `दोहराव की आशंका — ${duplicateOf} पहले से दर्ज लगते हैं`
            : `Possible duplicate — ${duplicateOf} seems already recorded`
        );

      const fee = values.fee_amount
        ? Number(values.fee_amount.replace(/[₹,\s]/g, ""))
        : NaN;
      const discount = values.discount
        ? Number(values.discount.replace(/[₹,\s]/g, ""))
        : NaN;
      const payload =
        errors.length === 0
          ? {
              name,
              batch_id: batch?.id || null,
              class_name: values.class_name?.trim() || null,
              admission_no: admissionNo || null,
              admission_date: admDate || admissionDate || todayISO(),
              parent_name: values.father_name?.trim() || null,
              father_name: values.father_name?.trim() || null,
              mother_name: values.mother_name?.trim() || null,
              mobile: mobile || null,
              father_mobile: mobile || null,
              gender: parseGender(values.gender || ""),
              dob,
              fee_amount: Number.isFinite(fee) && fee > 0 ? fee : null,
              discount: Number.isFinite(discount) && discount > 0 ? discount : 0,
              address: values.address?.trim() || null,
              active: true,
            }
          : null;
      return {
        index,
        values,
        payload,
        batchName: batch?.name || values.batch || "",
        errors,
        warnings,
        duplicateOf,
      };
    });
  }, [text, batches, students, defaultBatchId, admissionDate, hi]);

  // नई सूची आते ही सही पंक्तियाँ tick, दोहराव/चेतावनी वाली बिना tick
  useEffect(() => {
    setTicked(
      new Set(
        rows
          .filter((r) => r.payload && !r.duplicateOf && r.warnings.length === 0)
          .map((r) => r.index)
      )
    );
    setFailures([]);
    // rows की पहचान पाठ/बैच बदलने से बदलती है; tick बदलने से नहीं
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, defaultBatchId, admissionDate]);

  const tickedRows = rows.filter((r) => ticked.has(r.index) && r.payload);
  const duplicateCount = rows.filter((r) => r.duplicateOf).length;

  const submit = async () => {
    if (!canAdd || busy || !tickedRows.length) return;
    setBusy(true);
    setFailures([]);
    const payloads = tickedRows.map((r) => r.payload!);
    let inserted = 0;
    const failed: string[] = [];
    try {
      // पहले एक साथ; एक पंक्ति अटके तो एक-एक करके, ताकि बाकी हो जाएँ
      for (let i = 0; i < payloads.length; i += 100) {
        const chunk = payloads.slice(i, i + 100);
        const { error } = await sb.from("students").insert(chunk);
        if (!error) {
          inserted += chunk.length;
          continue;
        }
        for (const p of chunk) {
          const { error: oneErr } = await sb.from("students").insert(p);
          if (oneErr) failed.push(`${String(p.name)}: ${oneErr.message}`);
          else inserted += 1;
        }
      }
      if (inserted > 0) {
        await logActivity({
          actor: profile,
          action: "create",
          tableName: "students",
          description: `Bulk admission: ${inserted} students`,
        });
        await refreshCore(true);
      }
      if (failed.length) {
        setFailures(failed);
        toast(
          hi
            ? `${inserted} विद्यार्थी जुड़ गए, ${failed.length} नहीं जुड़ सके — नीचे कारण देखिए।`
            : `${inserted} students added, ${failed.length} could not be added — see reasons below.`,
          { tone: "error" }
        );
      } else {
        toast(
          hi
            ? `${inserted} विद्यार्थियों का प्रवेश हो गया है।`
            : `${inserted} students admitted.`,
          { tone: "success" }
        );
        setText("");
        onClose();
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed", { tone: "error" });
    } finally {
      setBusy(false);
    }
  };

  const sample = hi
    ? "नाम, मोबाइल, पिता का नाम, बैच, कक्षा\nराम कुमार, 9876543210, श्याम कुमार, , कक्षा 5"
    : "Name, Mobile, Father Name, Batch, Class\nRam Kumar, 9876543210, Shyam Kumar, , Class 5";

  return (
    <Sheet
      open={open && canAdd}
      onClose={onClose}
      title={hi ? "एक साथ प्रवेश" : "Bulk Admission"}
      subtitle={
        hi
          ? "सूची चिपकाइए या CSV फ़ाइल चुनिए, झलक देखकर चुनिए, फिर प्रवेश कीजिए।"
          : "Paste a list or choose a CSV file, check the preview, tick rows, then admit."
      }
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {hi ? "रद्द कीजिए" : "Cancel"}
          </Button>
          <Button onClick={submit} disabled={busy || !tickedRows.length}>
            {busy
              ? hi
                ? "प्रवेश हो रहा है..."
                : "Admitting..."
              : hi
                ? `${tickedRows.length} विद्यार्थियों का प्रवेश कीजिए`
                : `Admit ${tickedRows.length} Students`}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field
            label={hi ? "सबके लिए बैच (पंक्ति में बैच न हो तो)" : "Batch for all (when a row has none)"}
          >
            <Select
              value={defaultBatchId}
              onChange={(e) => setDefaultBatchId(e.target.value)}
            >
              <option value="">{hi ? "बैच चुनिए" : "Select batch"}</option>
              {batches
                .filter((b) => b.active)
                .map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
            </Select>
          </Field>
          <Field label={hi ? "प्रवेश तिथि" : "Admission Date"}>
            <Input
              type="date"
              value={admissionDate}
              onChange={(e) => setAdmissionDate(e.target.value)}
            />
          </Field>
        </div>

        <Field
          label={hi ? "विद्यार्थियों की सूची" : "Student List"}
          hint={
            hi
              ? "Excel से नकल करके चिपका सकते हैं। पहली पंक्ति में शीर्षक हो तो वही क्रम चलेगा; शीर्षक न हो तो क्रम: नाम, मोबाइल, पिता/अभिभावक, बैच, कक्षा, प्रवेश क्रमांक।"
              : "You can copy from Excel and paste. With a header row that order is used; without one: Name, Mobile, Father/Guardian, Batch, Class, Admission No."
          }
        >
          <Textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={sample}
            className="min-h-[120px] font-mono text-xs"
          />
        </Field>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => fileRef.current?.click()}
          >
            <Upload size={14} />
            {hi ? "CSV फ़ाइल चुनिए" : "Choose CSV File"}
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,.txt,text/csv,text/plain"
            className="hidden"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) setText(await file.text());
            }}
          />
        </div>

        {rows.length > 0 && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-slate-700 dark:text-slate-200">
                {hi
                  ? `कुल ${rows.length} पंक्तियाँ · ${tickedRows.length} चुने गए हैं`
                  : `${rows.length} rows · ${tickedRows.length} ticked`}
                {duplicateCount > 0 &&
                  (hi
                    ? ` · ${duplicateCount} दोहराव की चेतावनी`
                    : ` · ${duplicateCount} duplicate warnings`)}
              </p>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    setTicked(
                      new Set(rows.filter((r) => r.payload).map((r) => r.index))
                    )
                  }
                >
                  {hi ? "सब चुनिए" : "Tick All"}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setTicked(new Set())}
                >
                  {hi ? "सब हटाइए" : "Untick All"}
                </Button>
              </div>
            </div>
            <div className="max-h-[46dvh] overflow-y-auto rounded-xl border border-slate-200 dark:border-[#1F2F47] divide-y divide-slate-100 dark:divide-[#1A2940]">
              {rows.map((r) => (
                <label
                  key={r.index}
                  className={`flex items-start gap-3 px-3 py-2.5 ${
                    r.payload ? "cursor-pointer" : "opacity-70"
                  }`}
                >
                  <input
                    type="checkbox"
                    disabled={!r.payload}
                    checked={ticked.has(r.index)}
                    onChange={(e) =>
                      setTicked((prev) => {
                        const next = new Set(prev);
                        if (e.target.checked) next.add(r.index);
                        else next.delete(r.index);
                        return next;
                      })
                    }
                    className="mt-1 w-4 h-4 accent-emerald-700 shrink-0"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-slate-900 dark:text-white truncate">
                      {r.values.name || (hi ? "(नाम नहीं है)" : "(No name)")}
                    </span>
                    <span className="block text-[11px] text-slate-500 truncate tabular-nums">
                      {[
                        r.values.mobile,
                        r.values.father_name,
                        r.batchName,
                        r.values.class_name,
                        r.values.admission_no,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                    {r.errors.map((msg) => (
                      <span
                        key={msg}
                        className="flex items-center gap-1 text-[11px] font-medium text-rose-700 dark:text-rose-400 mt-0.5"
                      >
                        <AlertTriangle size={11} /> {msg}
                      </span>
                    ))}
                    {r.warnings.map((msg) => (
                      <span
                        key={msg}
                        className="flex items-center gap-1 text-[11px] font-medium text-amber-700 dark:text-amber-400 mt-0.5"
                      >
                        <AlertTriangle size={11} /> {msg}
                      </span>
                    ))}
                  </span>
                </label>
              ))}
            </div>
            <p className="text-[11px] text-slate-500">
              {hi
                ? "दोहराव या चेतावनी वाली पंक्तियाँ पहले से चुनी नहीं हैं — देखकर ही चुनिए। नाम जैसा लिखा है वैसा ही दर्ज होगा।"
                : "Rows with duplicates or warnings start unticked — tick only after checking. Names are recorded exactly as written."}
            </p>
          </div>
        )}

        {failures.length > 0 && (
          <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 p-3 space-y-1">
            <p className="text-sm font-semibold text-rose-800 dark:text-rose-200">
              {hi ? "ये पंक्तियाँ नहीं जुड़ सकीं" : "These rows could not be added"}
            </p>
            {failures.map((f) => (
              <p key={f} className="text-xs text-rose-700 dark:text-rose-300">
                {f}
              </p>
            ))}
          </div>
        )}
      </div>
    </Sheet>
  );
};

/* ---------------- नया सत्र: bulk batch move ---------------- */

export const NewSessionSheet: React.FC<{
  open: boolean;
  onClose: () => void;
}> = ({ open, onClose }) => {
  const {
    students,
    batches,
    sessions,
    profile,
    isAdmin,
    isManager,
    refreshCore,
  } = useAppData();
  const { lang } = useI18n();
  const hi = lang === "hi";
  const { toast } = useToast();

  const currentSession =
    sessions.find((s) => s.is_current) || sessions[0] || null;

  const [sessionName, setSessionName] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [makeCurrent, setMakeCurrent] = useState(true);
  const [fromBatchId, setFromBatchId] = useState("");
  const [toBatchId, setToBatchId] = useState("");
  const [moveDate, setMoveDate] = useState(todayISO());
  const [feeFromMonth, setFeeFromMonth] = useState(todayISO().slice(0, 7));
  const [feeMonthTouched, setFeeMonthTouched] = useState(false);
  const [moveReason, setMoveReason] = useState("");
  const [classPlus, setClassPlus] = useState(true);
  const [untickedAlumni, setUntickedAlumni] = useState(false);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  // खुलते ही अगले सत्र का नाम/तिथि और पहला बैच भर दीजिए
  useEffect(() => {
    if (!open) return;
    const baseYear = currentSession?.start_date
      ? Number(currentSession.start_date.slice(0, 4)) + 1
      : new Date().getMonth() >= 3
        ? new Date().getFullYear() + 1
        : new Date().getFullYear();
    setSessionName(`${baseYear}-${String(baseYear + 1).slice(2)}`);
    setStartDate(`${baseYear}-04-01`);
    setEndDate(`${baseYear + 1}-03-31`);
    setMoveDate(`${baseYear}-04-01`);
    setFeeFromMonth(`${baseYear}-04`);
    setFeeMonthTouched(false);
    setMoveReason("");
    setMakeCurrent(true);
    setClassPlus(true);
    setUntickedAlumni(false);
    setConfirming(false);
    const first =
      batches.find(
        (b) =>
          b.active &&
          students.some((s) => s.active && !s.left_date && s.batch_id === b.id)
      ) || batches.find((b) => b.active);
    setFromBatchId(first?.id || "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const fromStudents = useMemo(
    () =>
      students.filter(
        (s) => s.active && !s.left_date && s.batch_id === fromBatchId
      ),
    [students, fromBatchId]
  );

  // बैच बदलते ही सब tick, और कक्षा+1 वाला बैच सुझाव में
  useEffect(() => {
    if (!open) return;
    setTicked(new Set(fromStudents.map((s) => s.id)));
    setConfirming(false);
    const from = batches.find((b) => b.id === fromBatchId);
    const n = firstNumber(from?.name);
    const suggested =
      n !== null
        ? batches.find(
            (b) => b.active && b.id !== fromBatchId && firstNumber(b.name) === n + 1
          )
        : undefined;
    setToBatchId(suggested?.id || "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fromBatchId, open]);

  const fromBatch = batches.find((b) => b.id === fromBatchId);
  const toBatch = batches.find((b) => b.id === toBatchId);
  const moving = fromStudents.filter((s) => ticked.has(s.id));
  const staying = fromStudents.filter((s) => !ticked.has(s.id));
  const sessionExists = sessions.some(
    (s) => normKey(s.name) === normKey(sessionName)
  );

  const createSession = async () => {
    if (!isAdmin || busy) return;
    if (!sessionName.trim() || !startDate || !endDate)
      return toast(
        hi ? "सत्र का नाम और तिथियाँ भरिए।" : "Fill the session name and dates.",
        { tone: "error" }
      );
    if (endDate < startDate)
      return toast(
        hi ? "समाप्ति तिथि शुरू तिथि के बाद होनी चाहिए।" : "The end date must be after the start date.",
        { tone: "error" }
      );
    if (sessionExists)
      return toast(
        hi
          ? `सत्र ${sessionName.trim()} पहले से बना है।`
          : `Session ${sessionName.trim()} already exists.`,
        { tone: "error" }
      );
    setBusy(true);
    try {
      const { data, error } = await sb
        .from("sessions")
        .insert({
          name: sessionName.trim(),
          start_date: startDate,
          end_date: endDate,
          is_current: false,
          active: true,
        })
        .select("id")
        .single();
      if (error) throw error;
      if (makeCurrent && data?.id) {
        const { error: offErr } = await sb
          .from("sessions")
          .update({ is_current: false })
          .eq("is_current", true)
          .neq("id", data.id);
        if (offErr) throw offErr;
        const { error: onErr } = await sb
          .from("sessions")
          .update({ is_current: true })
          .eq("id", data.id);
        if (onErr) throw onErr;
      }
      await logActivity({
        actor: profile,
        action: "create",
        tableName: "sessions",
        recordId: data?.id || null,
        description: `New session: ${sessionName.trim()} (${startDate} to ${endDate})${makeCurrent ? ", made current" : ""}`,
      });
      await refreshCore(true);
      toast(
        hi
          ? `नया सत्र ${sessionName.trim()} बन गया है${makeCurrent ? " और चालू सत्र यही है" : ""}।`
          : `New session ${sessionName.trim()} created${makeCurrent ? " and is now current" : ""}.`,
        { tone: "success" }
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed", { tone: "error" });
    } finally {
      setBusy(false);
    }
  };

  const applyMove = async () => {
    if (!isManager || busy) return;
    if (!fromBatch || !toBatch)
      return toast(
        hi ? "पुराना और नया बैच चुनिए।" : "Choose the old and new batch.",
        { tone: "error" }
      );
    if (fromBatch.id === toBatch.id)
      return toast(
        hi ? "नया बैच पुराने से अलग चुनिए।" : "Choose a new batch different from the old one.",
        { tone: "error" }
      );
    if (!moving.length && !(untickedAlumni && staying.length))
      return toast(
        hi ? "कम से कम एक विद्यार्थी चुनिए।" : "Tick at least one student.",
        { tone: "error" }
      );
    if (!confirming) {
      setConfirming(true);
      return;
    }
    setBusy(true);
    let historyIds: string[] = [];
    try {
      const feeMonth = /^\d{4}-\d{2}$/.test(feeFromMonth)
        ? feeFromMonth
        : (moveDate || todayISO()).slice(0, 7);
      const reasonText =
        moveReason.trim() ||
        (hi ? `नया सत्र ${sessionName.trim()}` : `New session ${sessionName.trim()}`);
      if (moving.length) {
        const { data, error } = await sb
          .from("student_batch_changes")
          .insert(
            moving.map((s) => ({
              student_id: s.id,
              from_batch_id: fromBatch.id,
              to_batch_id: toBatch.id,
              from_batch_name: fromBatch.name,
              to_batch_name: toBatch.name,
              change_date: moveDate || todayISO(),
              fee_from_month: feeMonth,
              reason: reasonText,
              created_by: profile?.id || null,
            }))
          )
          .select("id");
        if (error && !isMissingTableError(error)) throw error;
        historyIds = ((data || []) as Array<{ id: string }>).map((r) => r.id);

        // एक जैसी नई कक्षा वालों को एक साथ बदलिए
        const groups = new Map<string, string[]>();
        moving.forEach((s) => {
          const nextClass = classPlus
            ? classPlusOne(s.class_name)
            : s.class_name || null;
          const key = nextClass ?? "__keep__";
          groups.set(key, [...(groups.get(key) || []), s.id]);
        });
        for (const [key, ids] of groups) {
          const patch: Record<string, unknown> = { batch_id: toBatch.id };
          if (key !== "__keep__") patch.class_name = key;
          const { error: updErr } = await sb
            .from("students")
            .update(patch)
            .in("id", ids);
          if (updErr) throw updErr;
        }
      }
      let alumniCount = 0;
      if (untickedAlumni && staying.length) {
        const { error } = await sb
          .from("students")
          .update({
            active: false,
            left_date: moveDate || todayISO(),
            left_reason: hi
              ? `सत्र पूर्ण (${sessionName.trim()})`
              : `Session completed (${sessionName.trim()})`,
          })
          .in(
            "id",
            staying.map((s) => s.id)
          );
        if (error) throw error;
        alumniCount = staying.length;
      }
      await logActivity({
        actor: profile,
        action: "update",
        tableName: "students",
        description: `New session bulk move: ${moving.length} students ${fromBatch.name} -> ${toBatch.name} from ${moveDate}${classPlus ? ", class +1" : ""}${alumniCount ? `; ${alumniCount} made alumni` : ""}`,
      });
      await refreshCore(true);
      toast(
        hi
          ? `${moving.length} विद्यार्थी ${toBatch.name} में चले गए हैं${alumniCount ? ` और ${alumniCount} पूर्व विद्यार्थी (alumni) बन गए हैं` : ""}।`
          : `${moving.length} students moved to ${toBatch.name}${alumniCount ? ` and ${alumniCount} made alumni` : ""}.`,
        { tone: "success" }
      );
      setConfirming(false);
    } catch (err) {
      if (historyIds.length)
        await sb
          .from("student_batch_changes")
          .update({ deleted_at: new Date().toISOString() })
          .in("id", historyIds);
      toast(err instanceof Error ? err.message : "Failed", { tone: "error" });
      setConfirming(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      open={open && isManager}
      onClose={onClose}
      title={hi ? "नया सत्र" : "New Session"}
      subtitle={
        currentSession
          ? hi
            ? `अभी का सत्र: ${currentSession.name} (${formatDate(currentSession.start_date, lang)} – ${formatDate(currentSession.end_date, lang)})`
            : `Current session: ${currentSession.name} (${formatDate(currentSession.start_date, lang)} – ${formatDate(currentSession.end_date, lang)})`
          : hi
            ? "पहले नया सत्र बनाइए, फिर विद्यार्थियों को अगले बैच में भेजिए।"
            : "Create the new session, then move students to the next batch."
      }
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {hi ? "बंद कीजिए" : "Close"}
          </Button>
          <Button
            onClick={applyMove}
            disabled={busy || !fromBatch || !toBatch}
          >
            {busy
              ? hi
                ? "हो रहा है..."
                : "Working..."
              : confirming
                ? hi
                  ? `पक्का कीजिए — ${moving.length} विद्यार्थी भेजिए`
                  : `Confirm — Move ${moving.length} Students`
                : hi
                  ? "बैच बदलना जाँचिए"
                  : "Review Batch Move"}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        {isAdmin ? (
          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              {hi ? "1. नया सत्र बनाइए" : "1. Create the New Session"}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Field label={hi ? "सत्र का नाम" : "Session Name"} required>
                <Input
                  value={sessionName}
                  onChange={(e) => setSessionName(e.target.value)}
                  placeholder="2027-28"
                />
              </Field>
              <Field label={hi ? "शुरू तिथि" : "Start Date"} required>
                <Input
                  type="date"
                  value={startDate}
                  onChange={(e) => {
                    setStartDate(e.target.value);
                    setMoveDate(e.target.value);
                    if (!feeMonthTouched && e.target.value)
                      setFeeFromMonth(e.target.value.slice(0, 7));
                  }}
                />
              </Field>
              <Field label={hi ? "समाप्ति तिथि" : "End Date"} required>
                <Input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                />
              </Field>
            </div>
            {sessionExists && (
              <p className="flex items-center gap-1.5 text-sm text-amber-700 dark:text-amber-400">
                <AlertTriangle size={14} />
                {hi
                  ? `सत्र ${sessionName.trim()} पहले से बना है — दोबारा नहीं बनेगा। नीचे बैच बदल सकते हैं।`
                  : `Session ${sessionName.trim()} already exists — it will not be created again. You can still move batches below.`}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={makeCurrent}
                  onChange={(e) => setMakeCurrent(e.target.checked)}
                  className="w-4 h-4 accent-emerald-700"
                />
                {hi ? "यही चालू सत्र रहे" : "Make this the current session"}
              </label>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={createSession}
                disabled={busy || sessionExists}
              >
                {hi ? "नया सत्र बनाइए" : "Create Session"}
              </Button>
            </div>
          </section>
        ) : (
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {hi
              ? "नया सत्र बनाना केवल Admin का काम है। आप नीचे विद्यार्थियों का बैच बदल सकते हैं।"
              : "Creating a session is for the Admin only. You can move students to the next batch below."}
          </p>
        )}

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            {hi
              ? "2. विद्यार्थियों को अगले बैच में भेजिए"
              : "2. Move Students to the Next Batch"}
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label={hi ? "पुराना बैच" : "Old Batch"} required>
              <Select
                value={fromBatchId}
                onChange={(e) => setFromBatchId(e.target.value)}
              >
                <option value="">{hi ? "बैच चुनिए" : "Select batch"}</option>
                {batches
                  .filter((b) => b.active)
                  .map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} (
                      {
                        students.filter(
                          (s) => s.active && !s.left_date && s.batch_id === b.id
                        ).length
                      }
                      )
                    </option>
                  ))}
              </Select>
            </Field>
            <Field
              label={hi ? "नया बैच" : "New Batch"}
              required
              hint={
                hi
                  ? "कक्षा से एक आगे वाला बैच अपने आप सुझाया गया है, बदल सकते हैं।"
                  : "The next-class batch is suggested automatically; you can change it."
              }
            >
              <Select
                value={toBatchId}
                onChange={(e) => {
                  setToBatchId(e.target.value);
                  setConfirming(false);
                }}
              >
                <option value="">{hi ? "नया बैच चुनिए" : "Select new batch"}</option>
                {batches
                  .filter((b) => b.active && b.id !== fromBatchId)
                  .map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
              </Select>
            </Field>
            <Field
              label={hi ? "किस तिथि से नया बैच" : "New Batch From"}
              hint={
                hi
                  ? "इस तिथि से उपस्थिति नए बैच की लगेगी। फीस का महीना नीचे अलग से चुनिए।"
                  : "Attendance applies to the new batch from this date. Choose the fee month separately below."
              }
            >
              <Input
                type="date"
                value={moveDate}
                onChange={(e) => {
                  setMoveDate(e.target.value);
                  if (!feeMonthTouched && e.target.value)
                    setFeeFromMonth(e.target.value.slice(0, 7));
                  setConfirming(false);
                }}
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field
              label={hi ? "नए बैच की फीस किस महीने से" : "New Batch Fee From Month"}
              hint={
                hi
                  ? "इस महीने से नए बैच की फीस लगेगी।"
                  : "The new batch fee applies from this month."
              }
            >
              <Input
                type="month"
                value={feeFromMonth}
                onChange={(e) => {
                  setFeeFromMonth(e.target.value);
                  setFeeMonthTouched(true);
                  setConfirming(false);
                }}
              />
            </Field>
            <Field label={hi ? "कारण (चाहें तो)" : "Reason (optional)"}>
              <Input
                value={moveReason}
                onChange={(e) => {
                  setMoveReason(e.target.value);
                  setConfirming(false);
                }}
                placeholder={
                  hi
                    ? "खाली छोड़ने पर नया सत्र लिखा जाएगा"
                    : "Leave blank to record the new session"
                }
              />
            </Field>
          </div>

          <div className="flex flex-wrap gap-x-5 gap-y-2">
            <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={classPlus}
                onChange={(e) => {
                  setClassPlus(e.target.checked);
                  setConfirming(false);
                }}
                className="w-4 h-4 accent-emerald-700"
              />
              {hi ? "कक्षा एक आगे बढ़ाइए" : "Move class one ahead (class +1)"}
            </label>
            <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={untickedAlumni}
                onChange={(e) => {
                  setUntickedAlumni(e.target.checked);
                  setConfirming(false);
                }}
                className="w-4 h-4 accent-emerald-700"
              />
              {hi
                ? "जो नहीं चुने गए, उन्हें पूर्व विद्यार्थी कीजिए"
                : "Make unticked students alumni"}
            </label>
          </div>

          {fromBatch && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-slate-700 dark:text-slate-200">
                  {hi
                    ? `${fromBatch.name} के ${fromStudents.length} विद्यार्थी · ${moving.length} चुने गए हैं`
                    : `${fromStudents.length} students in ${fromBatch.name} · ${moving.length} ticked`}
                </p>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setTicked(new Set(fromStudents.map((s) => s.id)));
                      setConfirming(false);
                    }}
                  >
                    {hi ? "सब चुनिए" : "Tick All"}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setTicked(new Set());
                      setConfirming(false);
                    }}
                  >
                    {hi ? "सब हटाइए" : "Untick All"}
                  </Button>
                </div>
              </div>
              {fromStudents.length === 0 ? (
                <p className="text-sm text-slate-500">
                  {hi
                    ? "इस बैच में कोई सक्रिय विद्यार्थी नहीं है।"
                    : "No active students in this batch."}
                </p>
              ) : (
                <div className="max-h-[40dvh] overflow-y-auto rounded-xl border border-slate-200 dark:border-[#1F2F47] divide-y divide-slate-100 dark:divide-[#1A2940]">
                  {fromStudents.map((s) => {
                    const nextClass = classPlus
                      ? classPlusOne(s.class_name)
                      : s.class_name;
                    return (
                      <label
                        key={s.id}
                        className="flex items-center gap-3 px-3 py-2.5 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={ticked.has(s.id)}
                          onChange={(e) => {
                            setTicked((prev) => {
                              const next = new Set(prev);
                              if (e.target.checked) next.add(s.id);
                              else next.delete(s.id);
                              return next;
                            });
                            setConfirming(false);
                          }}
                          className="w-4 h-4 accent-emerald-700 shrink-0"
                        />
                        <Avatar name={s.name} photoUrl={s.photo_url} className="w-8 h-8" />
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-medium text-slate-900 dark:text-white truncate">
                            {s.name}
                          </span>
                          <span className="block text-[11px] text-slate-500 truncate tabular-nums">
                            {[s.admission_no, s.class_name]
                              .filter(Boolean)
                              .join(" · ")}
                            {classPlus &&
                              s.class_name &&
                              nextClass !== s.class_name &&
                              ` → ${nextClass}`}
                          </span>
                        </span>
                        {!ticked.has(s.id) && untickedAlumni && (
                          <StatusText tone="warning">
                            {hi ? "पूर्व विद्यार्थी" : "Alumni"}
                          </StatusText>
                        )}
                      </label>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {confirming && fromBatch && toBatch && (
            <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 p-3 text-sm text-amber-900 dark:text-amber-200 space-y-1">
              <p className="font-semibold">
                {hi ? "अंतिम जाँच" : "Final Check"}
              </p>
              <p>
                {hi
                  ? `${moving.length} विद्यार्थी ${fromBatch.name} से ${toBatch.name} में जाएँगे, ${formatDate(moveDate, lang)} से${classPlus ? ", कक्षा एक आगे बढ़ेगी" : ""}। नए बैच की फीस ${feeFromMonth} से लगेगी${moveReason.trim() ? ` · कारण: ${moveReason.trim()}` : ""}। पुरानी उपस्थिति/फीस पुराने बैच में ही रहेगी।`
                  : `${moving.length} students will move from ${fromBatch.name} to ${toBatch.name} from ${formatDate(moveDate, lang)}${classPlus ? ", with class moved one ahead" : ""}. The new batch fee applies from ${feeFromMonth}${moveReason.trim() ? ` · Reason: ${moveReason.trim()}` : ""}. Past attendance/fees stay with the old batch.`}
              </p>
              {untickedAlumni && staying.length > 0 && (
                <p>
                  {hi
                    ? `${staying.length} विद्यार्थी पूर्व विद्यार्थी बन जाएँगे — अभिलेख सुरक्षित रहेगा, सूची से हट जाएँगे।`
                    : `${staying.length} students will become alumni — records stay safe, they leave the active list.`}
                </p>
              )}
              {!untickedAlumni && staying.length > 0 && (
                <p>
                  {hi
                    ? `${staying.length} विद्यार्थी ${fromBatch.name} में ही रहेंगे।`
                    : `${staying.length} students will stay in ${fromBatch.name}.`}
                </p>
              )}
            </div>
          )}
        </section>
      </div>
    </Sheet>
  );
};
