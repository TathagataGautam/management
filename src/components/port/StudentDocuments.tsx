import React, { useCallback, useEffect, useState } from "react";
import { Eye, Paperclip, Trash2, Upload } from "lucide-react";
import { sb } from "../../lib/supabase";
import { useAppData } from "../../lib/appContext";
import { useI18n } from "../../lib/i18n";
import { formatDate } from "../../lib/utils";
import {
  Button,
  EmptyState,
  Field,
  Input,
  Select,
  useToast,
} from "../ui/Primitives";

/*
 * विद्यार्थी दस्तावेज़ (academy_documents + private 'documents' bucket) —
 * web system se liya gaya, management ke adhikar ke hisab se:
 * sirf Admin/Principal (isManager) ko dikhta hai, database RLS bhi
 * wahi hai. Table/bucket abhi na bana ho to profile tootta nahi —
 * saaf suchna aati hai aur baaki profile chalta rehta hai.
 */

interface DocRow {
  id: string;
  doc_type: string;
  title?: string | null;
  storage_path: string;
  file_size?: number | null;
  created_at: string;
}

const DOC_TYPES: Array<[string, string, string]> = [
  ["aadhaar", "Aadhaar Card", "आधार कार्ड"],
  ["photo", "Photo", "फ़ोटो"],
  ["certificate", "Certificate", "प्रमाण-पत्र"],
  ["marksheet", "Marksheet", "अंक-पत्र"],
  ["other", "Other Document", "अन्य दस्तावेज़"],
];

const MAX_BYTES = 307200; // 300 KB — bucket/database ki seema

export const StudentDocumentsPanel: React.FC<{ studentId: string }> = ({
  studentId,
}) => {
  const { profile, isManager } = useAppData();
  const { lang, tx } = useI18n();
  const hi = lang === "hi";
  const { toast } = useToast();
  const [docs, setDocs] = useState<DocRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  const [docType, setDocType] = useState("aadhaar");
  const [docTitle, setDocTitle] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await sb
      .from("academy_documents")
      .select("id,doc_type,title,storage_path,file_size,created_at")
      .eq("student_id", studentId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false });
    if (error) {
      // Table abhi na bani ho / adhikar na ho — chupchaap suchna.
      setUnavailable(true);
      setDocs([]);
    } else {
      setUnavailable(false);
      setDocs((data as DocRow[]) || []);
    }
    setLoading(false);
  }, [studentId]);

  useEffect(() => {
    if (isManager) void load();
  }, [isManager, load]);

  if (!isManager) return null;

  const upload = async (file: File) => {
    if (file.size > MAX_BYTES) {
      return toast(
        tx(
          "Please choose a file of 300 KB or smaller.",
          "कृपया 300 KB या उससे छोटी फ़ाइल चुनिए।"
        ),
        { tone: "error" }
      );
    }
    const okTypes = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
    if (file.type && !okTypes.includes(file.type)) {
      return toast(
        tx(
          "Only JPG, PNG, WebP or PDF files can be uploaded.",
          "केवल JPG, PNG, WebP या PDF फ़ाइल ही चढ़ाई जा सकती है।"
        ),
        { tone: "error" }
      );
    }
    setBusy(true);
    try {
      const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
      const path = `students/${studentId}/${Date.now()}_${safe}`;
      const { error: upErr } = await sb.storage
        .from("documents")
        .upload(path, file, { contentType: file.type || undefined });
      if (upErr) throw upErr;
      const { error } = await sb.from("academy_documents").insert({
        student_id: studentId,
        doc_type: docType,
        title: docTitle.trim() || file.name,
        storage_path: path,
        file_size: file.size,
        mime_type: file.type || null,
        uploaded_by: profile?.id || null,
      });
      if (error) {
        // Record na bane to file bhi hata dijiye, kachra na bache.
        await sb.storage.from("documents").remove([path]);
        throw error;
      }
      toast(tx("Document uploaded.", "दस्तावेज़ चढ़ा दिया गया है।"), {
        tone: "success",
      });
      setDocTitle("");
      await load();
    } catch (err) {
      toast(
        tx("Document could not be uploaded: ", "दस्तावेज़ चढ़ाया नहीं जा सका: ") +
          (err instanceof Error ? err.message : String(err)),
        { tone: "error" }
      );
    } finally {
      setBusy(false);
    }
  };

  const open = async (doc: DocRow) => {
    const { data, error } = await sb.storage
      .from("documents")
      .createSignedUrl(doc.storage_path, 300);
    if (error || !data?.signedUrl) {
      return toast(
        tx("This document could not be opened.", "यह दस्तावेज़ खोला नहीं जा सका।"),
        { tone: "error" }
      );
    }
    window.open(data.signedUrl, "_blank", "noreferrer");
  };

  const remove = async (doc: DocRow) => {
    if (
      !window.confirm(
        tx(
          `Delete "${doc.title || doc.doc_type}"?`,
          `क्या "${doc.title || doc.doc_type}" हटाया जाए?`
        )
      )
    )
      return;
    setBusy(true);
    try {
      const { error } = await sb
        .from("academy_documents")
        .update({ deleted_at: new Date().toISOString() })
        .eq("id", doc.id);
      if (error) throw error;
      await sb.storage.from("documents").remove([doc.storage_path]);
      toast(tx("Document deleted.", "दस्तावेज़ हटा दिया गया है।"), {
        tone: "success",
      });
      await load();
    } catch (err) {
      toast(
        tx("Document could not be deleted: ", "दस्तावेज़ हटाया नहीं जा सका: ") +
          (err instanceof Error ? err.message : String(err)),
        { tone: "error" }
      );
    } finally {
      setBusy(false);
    }
  };

  const typeLabel = (v: string) => {
    const row = DOC_TYPES.find(([k]) => k === v);
    return row ? (hi ? row[2] : row[1]) : v;
  };

  return (
    <div>
      <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-2">
        {tx("Student Documents", "विद्यार्थी के दस्तावेज़")}
      </h3>
      {unavailable ? (
        <p className="text-sm text-amber-700 dark:text-amber-400">
          {tx(
            "Documents are not available yet. Please ask the Admin to enable them; the rest of the profile works as usual.",
            "दस्तावेज़ सुविधा अभी उपलब्ध नहीं है। कृपया Admin से इसे चालू करवाइए; प्रोफ़ाइल का बाकी हिस्सा सामान्य रूप से चलता रहेगा।"
          )}
        </p>
      ) : (
        <>
          {loading ? (
            <p className="text-sm text-slate-500">
              {tx("Loading documents...", "दस्तावेज़ लोड हो रहे हैं...")}
            </p>
          ) : docs.length === 0 ? (
            <EmptyState
              icon={<Paperclip size={20} />}
              title={tx("No documents uploaded yet", "अभी कोई दस्तावेज़ नहीं चढ़ाया गया है")}
            />
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
              {docs.map((d) => (
                <div
                  key={d.id}
                  className="py-2.5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 dark:text-white truncate">
                      {d.title || typeLabel(d.doc_type)}
                    </div>
                    <div className="text-xs text-slate-500 tabular-nums">
                      {typeLabel(d.doc_type)} · {formatDate(d.created_at, lang)}
                      {d.file_size
                        ? ` · ${Math.max(1, Math.round(d.file_size / 1024))} KB`
                        : ""}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button size="sm" variant="secondary" onClick={() => open(d)}>
                      <Eye size={13} /> {tx("Open", "खोलिए")}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => remove(d)}
                      aria-label={tx("Delete document", "दस्तावेज़ हटाइए")}
                    >
                      <Trash2 size={14} className="text-rose-600" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-3 items-end">
            <Field label={tx("Document Type", "दस्तावेज़ का प्रकार")}>
              <Select value={docType} onChange={(e) => setDocType(e.target.value)}>
                {DOC_TYPES.map(([v, en, hiLabel]) => (
                  <option key={v} value={v}>
                    {hi ? hiLabel : en}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={tx("Title (optional)", "शीर्षक (चाहें तो)")}>
              <Input
                value={docTitle}
                onChange={(e) => setDocTitle(e.target.value)}
                placeholder={tx("e.g. Aadhaar copy", "जैसे आधार की प्रति")}
              />
            </Field>
            <label
              className={`inline-flex items-center justify-center gap-1.5 min-h-[42px] px-4 rounded-lg bg-navy-900 text-white text-sm font-medium cursor-pointer dark:bg-gold-500 dark:text-navy-950 ${
                busy ? "opacity-50 pointer-events-none" : ""
              }`}
            >
              <Upload size={14} />
              {busy
                ? tx("Uploading...", "चढ़ाया जा रहा है...")
                : tx("Upload (max 300 KB)", "चढ़ाइए (अधिकतम 300 KB)")}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,application/pdf"
                className="hidden"
                disabled={busy}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) void upload(f);
                }}
              />
            </label>
          </div>
        </>
      )}
    </div>
  );
};
