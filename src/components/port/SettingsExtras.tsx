import React, { useCallback, useEffect, useState } from "react";
import { LogIn } from "lucide-react";
import { sb } from "../../lib/supabase";
import { useAppData } from "../../lib/appContext";
import { useI18n } from "../../lib/i18n";
import {
  DEFAULT_ADMISSION_TERMS_EN,
  DEFAULT_JOINING_TERMS_EN,
  formatDate,
} from "../../lib/utils";
import { ADMISSION_TERMS_HI } from "../Documents";
import { JOINING_TERMS_HI } from "../JoiningLetter";
import {
  Button,
  Card,
  EmptyState,
  Field,
  SectionHeader,
  TableSkeleton,
  Textarea,
  useToast,
} from "../ui/Primitives";

/*
 * Web system se, sirf Admin ke liye:
 * - Logins tab (login_history): haal ke sign-in. Table na ho to
 *   saaf suchna. (RLS me padhna super admin ka hai.)
 * - Pravesh / niyukti sharten badalna. Management ke niyam:
 *   pravesh-patra hamesha Devanagari, niyukti patra chuni bhasha
 *   me — isliye Hindi aur English dono sharten alag-alag.
 *   Save par purani kunji (admission_terms/joining_terms) me bhi
 *   Hindi sharten jati hain taaki doosra system bhi wahi padhe.
 */

interface LoginRow {
  id: string;
  name?: string | null;
  email?: string | null;
  role?: string | null;
  device?: string | null;
  created_at: string;
}

const roleLabel = (role: string | null | undefined, hi: boolean): string => {
  const map: Record<string, [string, string]> = {
    admin: ["Admin", "Admin"],
    principal: ["Principal", "Principal"],
    teacher: ["Teacher", "शिक्षक"],
    staff: ["Staff", "स्टाफ"],
  };
  const row = map[(role || "").toLowerCase()];
  return row ? (hi ? row[1] : row[0]) : role || (hi ? "उपयोगकर्ता" : "User");
};

export const LoginsPanel: React.FC = () => {
  const { isAdmin } = useAppData();
  const { lang, tx } = useI18n();
  const hi = lang === "hi";
  const [rows, setRows] = useState<LoginRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await sb
      .from("login_history")
      .select("id,name,email,role,device,created_at")
      .order("created_at", { ascending: false })
      .limit(60);
    if (error) {
      setUnavailable(true);
      setRows([]);
    } else {
      setUnavailable(false);
      setRows((data as LoginRow[]) || []);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    if (isAdmin) void load();
  }, [isAdmin, load]);

  if (!isAdmin) return null;

  return (
    <Card>
      <SectionHeader
        title={tx("Login History", "लॉगिन इतिहास")}
        subtitle={tx(
          "Recent sign-ins across devices. Visible to the Admin only.",
          "विभिन्न उपकरणों से हाल के लॉगिन। केवल Admin को दिखता है।"
        )}
      />
      {unavailable ? (
        <p className="text-sm text-amber-700 dark:text-amber-400">
          {tx(
            "Login history is not available yet.",
            "लॉगिन इतिहास अभी उपलब्ध नहीं है।"
          )}
        </p>
      ) : loading ? (
        <TableSkeleton rows={5} />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={<LogIn size={20} />}
          title={tx("No login records yet", "अभी कोई लॉगिन अभिलेख नहीं है")}
        />
      ) : (
        <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
          {rows.map((r) => (
            <div
              key={r.id}
              className="py-2.5 flex items-center justify-between gap-3 text-sm"
            >
              <div className="min-w-0">
                <div className="font-medium text-slate-900 dark:text-white truncate">
                  {r.name || r.email || tx("User", "उपयोगकर्ता")}
                  <span className="text-slate-500 font-normal">
                    {" · "}
                    {roleLabel(r.role, hi)}
                  </span>
                </div>
                <div className="text-xs text-slate-500 truncate">
                  {[r.email, r.device].filter(Boolean).join(" · ") ||
                    tx("Web Browser", "वेब ब्राउज़र")}
                </div>
              </div>
              <span className="text-xs text-slate-500 tabular-nums shrink-0">
                {formatDate(r.created_at, lang)}
              </span>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
};

/* ---------------- Terms editing ---------------- */

const lines = (v: string | undefined, fallback: string[]): string =>
  v && v.trim() ? v : fallback.join("\n");

export const TermsPanel: React.FC = () => {
  const { settings, isAdmin, refreshCore } = useAppData();
  const { tx } = useI18n();
  const { toast } = useToast();
  const [admHi, setAdmHi] = useState(() =>
    lines(settings.admission_terms_hi, ADMISSION_TERMS_HI)
  );
  const [admEn, setAdmEn] = useState(() =>
    lines(settings.admission_terms_en, DEFAULT_ADMISSION_TERMS_EN)
  );
  const [joinHi, setJoinHi] = useState(() =>
    lines(settings.joining_terms_hi, JOINING_TERMS_HI)
  );
  const [joinEn, setJoinEn] = useState(() =>
    lines(settings.joining_terms_en, DEFAULT_JOINING_TERMS_EN)
  );
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);

  // Settings der se load hon to ek baar bhar dijiye; likhte samay
  // upar se overwrite nahi hoga.
  useEffect(() => {
    if (touched) return;
    setAdmHi(lines(settings.admission_terms_hi, ADMISSION_TERMS_HI));
    setAdmEn(lines(settings.admission_terms_en, DEFAULT_ADMISSION_TERMS_EN));
    setJoinHi(lines(settings.joining_terms_hi, JOINING_TERMS_HI));
    setJoinEn(lines(settings.joining_terms_en, DEFAULT_JOINING_TERMS_EN));
  }, [settings, touched]);

  if (!isAdmin) return null;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = (v: string) =>
      v
        .split("\n")
        .map((x) => x.trim())
        .filter(Boolean)
        .join("\n");
    const values = {
      admission_terms_hi: clean(admHi),
      admission_terms_en: clean(admEn),
      joining_terms_hi: clean(joinHi),
      joining_terms_en: clean(joinEn),
    };
    if (Object.values(values).some((v) => !v)) {
      return toast(
        tx(
          "Please write at least one line in each set of terms.",
          "कृपया हर शर्त-समूह में कम से कम एक पंक्ति लिखिए।"
        ),
        { tone: "error" }
      );
    }
    setBusy(true);
    try {
      const now = new Date().toISOString();
      const { error } = await sb.from("app_settings").upsert([
        { key: "admission_terms_hi", value: values.admission_terms_hi, updated_at: now },
        { key: "admission_terms", value: values.admission_terms_hi, updated_at: now },
        { key: "admission_terms_en", value: values.admission_terms_en, updated_at: now },
        { key: "joining_terms_hi", value: values.joining_terms_hi, updated_at: now },
        { key: "joining_terms", value: values.joining_terms_hi, updated_at: now },
        { key: "joining_terms_en", value: values.joining_terms_en, updated_at: now },
      ]);
      if (error) throw error;
      setTouched(false);
      toast(tx("Terms saved.", "शर्तें सहेज दी गई हैं।"), { tone: "success" });
      await refreshCore(true);
    } catch (err) {
      toast(
        tx("Terms could not be saved: ", "शर्तें सहेजी नहीं जा सकीं: ") +
          (err instanceof Error ? err.message : String(err)),
        { tone: "error" }
      );
    } finally {
      setBusy(false);
    }
  };

  const field = (
    label: string,
    value: string,
    setValue: (v: string) => void
  ) => (
    <Field label={label}>
      <Textarea
        value={value}
        rows={6}
        onChange={(e) => {
          setTouched(true);
          setValue(e.target.value);
        }}
      />
    </Field>
  );

  return (
    <Card>
      <SectionHeader
        title={tx("Admission & Joining Terms", "प्रवेश और नियुक्ति की शर्तें")}
        subtitle={tx(
          "One term per line. The admission letter always prints the Hindi terms in Devanagari; the joining letter follows the selected language.",
          "हर पंक्ति में एक शर्त लिखिए। प्रवेश-पत्र पर हमेशा हिंदी शर्तें देवनागरी में छपती हैं; नियुक्ति पत्र चुनी हुई भाषा में बनता है।"
        )}
      />
      <form onSubmit={save} className="space-y-4">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {field(
            tx("Admission Terms — Hindi (Devanagari)", "प्रवेश शर्तें — हिंदी (देवनागरी)"),
            admHi,
            setAdmHi
          )}
          {field(
            tx("Admission Terms — English", "प्रवेश शर्तें — English"),
            admEn,
            setAdmEn
          )}
          {field(
            tx("Joining Terms — Hindi (Devanagari)", "नियुक्ति शर्तें — हिंदी (देवनागरी)"),
            joinHi,
            setJoinHi
          )}
          {field(
            tx("Joining Terms — English", "नियुक्ति शर्तें — English"),
            joinEn,
            setJoinEn
          )}
        </div>
        <Button type="submit" disabled={busy}>
          {busy ? tx("Saving...", "सहेज रहे हैं...") : tx("Save Terms", "शर्तें सहेजिए")}
        </Button>
      </form>
    </Card>
  );
};
