import React, { useEffect, useMemo, useRef, useState } from "react";
import { RotateCcw, Save, Search } from "lucide-react";
import { sb } from "../lib/supabase";
import { useAppData } from "../lib/appContext";
import { useI18n } from "../lib/i18n";
import {
  TEMPLATE_CATEGORIES,
  TEMPLATE_DEFS,
  getTemplate,
  renderTemplateText,
  type TemplateCategory,
  type TemplateDef,
} from "../lib/templates";
import {
  Button,
  Card,
  EmptyState,
  Input,
  SectionHeader,
  Select,
  StatusText,
  Textarea,
  useToast,
} from "./ui/Primitives";

/*
 * Saare template ek jagah — sirf Admin badal sakta hai.
 * SMS, WhatsApp, patra/rasid aur sharten yahin se badalte hain;
 * save karte hi har jagah naya sandesh chalne lagta hai.
 */

const TOKEN_LABELS: Record<string, [string, string]> = {
  name: ["Name", "नाम"],
  naam: ["Full name", "पूरा नाम"],
  first_name: ["First name", "पहला नाम"],
  batch: ["Batch", "बैच"],
  class_name: ["Class", "कक्षा"],
  admission_no: ["Admission number", "प्रवेश संख्या"],
  fee: ["Monthly fee", "मासिक फीस"],
  amount: ["Amount", "रकम"],
  due: ["Due amount", "बकाया रकम"],
  balance: ["Balance left", "बाकी रकम"],
  month: ["Month", "महीना"],
  date: ["Date", "तिथि"],
  due_date: ["Due date", "अंतिम तिथि"],
  receipt_no: ["Receipt number", "रसीद संख्या"],
  link: ["Link", "लिंक"],
  academy: ["Academy name", "अकादमी का नाम"],
  phone: ["Academy phone", "अकादमी फ़ोन"],
  website: ["Website", "वेबसाइट"],
  days: ["Days", "दिन"],
  rank: ["Rank", "स्थान"],
  marks: ["Marks", "अंक"],
  percent: ["Percentage", "प्रतिशत"],
  test: ["Test", "परीक्षा"],
  book: ["Book", "पुस्तक"],
  fine: ["Fine", "विलंब शुल्क"],
  seat: ["Seat number", "सीट संख्या"],
  post: ["Post", "पद"],
  joining_date: ["Joining date", "नियुक्ति तिथि"],
  salary: ["Salary", "वेतन"],
  type: ["Certificate type", "प्रमाण-पत्र प्रकार"],
};

const tokensFor = (defn: TemplateDef): string[] => {
  if (defn.category === "terms") return [];
  const found = new Set<string>();
  for (const m of defn.defaultValue.matchAll(/\{([a-z_]+)\}/g))
    found.add(m[1]);
  for (const t of defn.requiredTokens || []) found.add(t);
  for (const t of ["name", "academy", "phone", "website"]) found.add(t);
  if (defn.category === "documents") {
    found.add("date");
    found.add("batch");
  }
  return [...found].filter((t) => TOKEN_LABELS[t]);
};

export const TemplatesPanel: React.FC = () => {
  const { settings, refreshCore, isAdmin } = useAppData();
  const { lang } = useI18n();
  const hi = lang === "hi";
  const { toast } = useToast();

  const [category, setCategory] = useState<"all" | TemplateCategory>("all");
  const [query, setQuery] = useState("");
  const [drafts, setDrafts] = useState<Record<string, string>>(() =>
    Object.fromEntries(TEMPLATE_DEFS.map((d) => [d.id, getTemplate(settings, d.id)]))
  );
  const [saving, setSaving] = useState(false);
  const dirtyRef = useRef<Set<string>>(new Set());

  // Settings der se aayein to jo haath se nahi badla gaya, woh
  // save ki hui value se bhar jayega; likha hua nahi mitega.
  useEffect(() => {
    setDrafts((prev) => {
      const next = { ...prev };
      for (const d of TEMPLATE_DEFS) {
        if (!dirtyRef.current.has(d.id)) next[d.id] = getTemplate(settings, d.id);
      }
      return next;
    });
  }, [settings]);

  const changed = useMemo(
    () =>
      TEMPLATE_DEFS.filter(
        (d) => (drafts[d.id] ?? "").trim() !== getTemplate(settings, d.id).trim()
      ),
    [drafts, settings]
  );

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return TEMPLATE_DEFS.filter((d) => {
      if (category !== "all" && d.category !== category) return false;
      if (!q) return true;
      return [d.labelEn, d.labelHi, d.descEn, d.descHi, drafts[d.id] || ""]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [category, query, drafts]);

  if (!isAdmin) {
    return (
      <Card>
        <EmptyState
          icon={<Search size={20} />}
          title={hi ? "यह हिस्सा केवल Admin के लिए है" : "This section is for Admin only"}
        />
      </Card>
    );
  }

  const setDraft = (id: string, value: string) => {
    dirtyRef.current.add(id);
    setDrafts((prev) => ({ ...prev, [id]: value }));
  };

  const insertToken = (defn: TemplateDef, token: string) => {
    const current = drafts[defn.id] || "";
    const piece = `{${token}}`;
    if (current.includes(piece)) return;
    const sep = current && !/\s$/.test(current) ? " " : "";
    setDraft(defn.id, current + sep + piece);
  };

  const saveAll = async () => {
    if (changed.length === 0) return;
    for (const d of changed) {
      const value = (drafts[d.id] || "").trim();
      if (!value) {
        toast(
          hi
            ? `कृपया “${d.labelHi}” में कुछ लिखिए — खाली नहीं सहेजा जा सकता।`
            : `Please write something in “${d.labelEn}” — it cannot be saved empty.`,
          { tone: "error" }
        );
        return;
      }
      // Link wale sandesh me {link} na ho to link kabhi jayega hi
      // nahi — ye ek chetaavni nahi, rok hai.
      if ((d.requiredTokens || []).includes("link") && !value.includes("{link}")) {
        toast(
          hi
            ? `“${d.labelHi}” में {link} ज़रूर रखिए, वरना लिंक नहीं जाएगा।`
            : `Please keep {link} in “${d.labelEn}”, otherwise no link will be sent.`,
          { tone: "error" }
        );
        return;
      }
    }
    setSaving(true);
    try {
      const now = new Date().toISOString();
      const rows: Array<{ key: string; value: string; updated_at: string }> = [];
      for (const d of changed) {
        const value = (drafts[d.id] || "").trim();
        rows.push({ key: d.key, value, updated_at: now });
        for (const alias of d.aliases || [])
          rows.push({ key: alias, value, updated_at: now });
      }
      const { error } = await sb.from("app_settings").upsert(rows);
      if (error) throw error;
      dirtyRef.current.clear();
      await refreshCore(true);
      toast(
        hi
          ? `${changed.length} संदेश सहेज दिए गए हैं। अब हर जगह यही चलेंगे।`
          : `${changed.length} template(s) saved. They will now be used everywhere.`,
        { tone: "success" }
      );
    } catch (err) {
      toast(
        (hi ? "संदेश सहेजे नहीं जा सके: " : "Could not save the templates: ") +
          (err instanceof Error ? err.message : String(err)),
        { tone: "error" }
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <SectionHeader
          title={hi ? "SMS Template — संदेश और पत्र" : "SMS Template — Messages & Letters"}
          subtitle={
            hi
              ? "SMS, WhatsApp, प्रवेश/नियुक्ति पत्र, रसीद और शर्तें — सब यहीं से बदलिए। {name} जैसी जगह पर असली नाम, रकम और तिथि अपने आप आएगी।"
              : "Change every SMS, WhatsApp message, admission/joining letter, receipt note and terms here. Places like {name} fill themselves with the real name, amount and date."
          }
        />
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_240px] gap-2.5">
          <div className="relative">
            <Search
              size={15}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
            />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={hi ? "संदेश खोजिए — जैसे फीस, जन्मदिन, रसीद…" : "Search templates — fees, birthday, receipt…"}
              className="pl-9"
              aria-label={hi ? "संदेश खोजिए" : "Search templates"}
            />
          </div>
          <Select
            value={category}
            onChange={(e) => setCategory(e.target.value as "all" | TemplateCategory)}
            aria-label={hi ? "श्रेणी चुनिए" : "Choose a category"}
          >
            <option value="all">{hi ? "सभी श्रेणियाँ" : "All Categories"}</option>
            {TEMPLATE_CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {hi ? c.labelHi : c.labelEn}
              </option>
            ))}
          </Select>
        </div>
        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-2.5 leading-relaxed">
          {hi
            ? "SMS एक ही गिना जाए, इसलिए 70 अक्षर तक रखिए। लंबा हो जाए तो नाम छोटा करके भेजा जाएगा और लिंक कभी कटा नहीं जाएगा; जन्मदिन संदेश जैसा लिखा है वैसा ही जाएगा।"
            : "Keep SMS within 70 characters so it counts as one SMS. If it runs longer, the name is shortened before sending and links are never cut; the birthday message goes exactly as written."}
        </p>
      </Card>

      {visible.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Search size={20} />}
            title={hi ? "कोई संदेश नहीं मिला" : "No template found"}
            description={
              hi ? "कृपया खोज का शब्द बदलकर देखिए।" : "Please try a different search word."
            }
          />
        </Card>
      ) : (
        TEMPLATE_CATEGORIES.filter(
          (c) => category === "all" || c.id === category
        ).map((cat) => {
          const items = visible.filter((d) => d.category === cat.id);
          if (items.length === 0) return null;
          return (
            <div key={cat.id} className="space-y-3">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white px-0.5">
                {hi ? cat.labelHi : cat.labelEn}
              </h3>
              {items.map((defn) => {
                const value = drafts[defn.id] ?? "";
                const preview = renderTemplateText(value, defn.sample);
                const isChanged = changed.some((d) => d.id === defn.id);
                const missing = (defn.requiredTokens || []).filter(
                  (t) => !value.includes(`{${t}}`)
                );
                const smsCount = Math.max(1, Math.ceil(preview.length / 70));
                return (
                  <Card key={defn.id}>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900 dark:text-white">
                          {hi ? defn.labelHi : defn.labelEn}
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                          {hi ? defn.descHi : defn.descEn}
                        </p>
                      </div>
                      {isChanged && (
                        <StatusText tone="warning">
                          {hi ? "बदला हुआ — सहेजना बाकी" : "Changed — not saved yet"}
                        </StatusText>
                      )}
                    </div>

                    <Textarea
                      value={value}
                      onChange={(e) => setDraft(defn.id, e.target.value)}
                      rows={defn.rows || 3}
                      className="mt-3"
                      aria-label={hi ? defn.labelHi : defn.labelEn}
                    />

                    {tokensFor(defn).length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        {tokensFor(defn).map((token) => (
                          <button
                            key={token}
                            type="button"
                            onClick={() => insertToken(defn, token)}
                            className="min-h-[32px] px-2.5 rounded-full border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:border-emerald-400 hover:text-emerald-700 dark:hover:text-emerald-400 cursor-pointer"
                            title={
                              hi
                                ? `${TOKEN_LABELS[token][1]} यहाँ आएगा`
                                : `${TOKEN_LABELS[token][0]} will appear here`
                            }
                          >
                            {`{${token}}`} · {hi ? TOKEN_LABELS[token][1] : TOKEN_LABELS[token][0]}
                          </button>
                        ))}
                      </div>
                    )}

                    {missing.length > 0 && (
                      <div className="text-xs text-rose-600 dark:text-rose-400 font-medium mt-2">
                        {hi
                          ? `चेतावनी: संदेश में ${missing
                              .map((t) => `{${t}}`)
                              .join(", ")} नहीं है — वह जानकारी संदेश में नहीं आएगी।`
                          : `Warning: the template has no ${missing
                              .map((t) => `{${t}}`)
                              .join(", ")} — that detail will not appear.`}
                      </div>
                    )}

                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-[#243651] mt-3 space-y-1.5">
                      <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        {hi ? "उदाहरण" : "Example"}
                      </div>
                      <div className="text-sm text-slate-800 dark:text-slate-100 whitespace-pre-line break-words">
                        {preview || "—"}
                      </div>
                      {defn.sms && (
                        <div
                          className={`text-[11px] tabular-nums ${
                            preview.length > 70
                              ? "text-rose-600 dark:text-rose-400 font-medium"
                              : "text-slate-500 dark:text-slate-400"
                          }`}
                        >
                          {preview.length}/70 {hi ? "अक्षर" : "characters"} · {smsCount} SMS
                          {preview.length > 70
                            ? defn.id === "birthday_sms"
                              ? hi
                                ? " — यह जैसा लिखा है वैसा जाएगा, इसलिए इतने SMS लगेंगे।"
                                : " — this goes exactly as written, so this many SMS will be used."
                              : hi
                                ? " — भेजते समय नाम छोटा करके एक SMS में लाया जाएगा।"
                                : " — the name will be shortened at sending time to fit one SMS."
                            : hi
                              ? " — एक SMS में जाएगा। नाम लंबा हो तो अक्षर बढ़ सकते हैं।"
                              : " — fits in one SMS. A longer name may add characters."}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 mt-3">
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={saving || value.trim() === defn.defaultValue.trim()}
                        onClick={() => setDraft(defn.id, defn.defaultValue)}
                      >
                        <RotateCcw size={13} />{" "}
                        {hi ? "मूल संदेश पर लाइए" : "Restore Default"}
                      </Button>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        {hi
                          ? "मूल संदेश पर लाने के बाद नीचे सहेजना होगा।"
                          : "After restoring the default, please save below."}
                      </span>
                    </div>
                  </Card>
                );
              })}
            </div>
          );
        })
      )}

      <div className="sticky bottom-20 lg:bottom-3 z-10">
        <Card className="flex flex-wrap items-center justify-between gap-2.5 shadow-lg">
          <span className="text-sm text-slate-700 dark:text-slate-200">
            {changed.length > 0
              ? hi
                ? `${changed.length} संदेश बदले हुए हैं।`
                : `${changed.length} template(s) changed.`
              : hi
                ? "कोई बदलाव नहीं है।"
                : "No changes yet."}
          </span>
          <Button disabled={saving || changed.length === 0} onClick={saveAll}>
            <Save size={14} />{" "}
            {saving
              ? hi
                ? "सहेजा जा रहा है…"
                : "Saving…"
              : hi
                ? "सभी बदलाव सहेजिए"
                : "Save All Changes"}
          </Button>
        </Card>
      </div>
    </div>
  );
};
