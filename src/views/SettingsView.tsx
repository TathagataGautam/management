import React, { useEffect, useRef, useState } from "react";
import {
  Download,
  Upload,
  Shield,
  History,
  Image as ImageIcon,
  CheckCircle2,
  Database,
  Cake,
} from "lucide-react";
import { sb } from "../lib/supabase";
import { useAppData } from "../lib/appContext";
import {
  compressImage,
  downloadFile,
  formatDate,
  parseCSV,
  todayISO,
  toCSV,
} from "../lib/utils";
import type { ActivityLog, Profile, Role } from "../lib/types";
import {
  Button,
  Card,
  Field,
  SectionHeader,
  SegmentedTabs,
  Select,
  StatusText,
  Textarea,
  useToast,
} from "../components/ui/Primitives";

// Janmadin SMS template app_settings.birthday_sms_template me save hota
// hai; Dashboard par button dabane par hi SMS queue me jata hai
// (automatic nahi). {naam} ki jagah poora naam, jaise likha hai.
const DEFAULT_BIRTHDAY_TEMPLATE =
  "प्रिय {naam}, जन्मदिन की हार्दिक शुभकामनाएँ! -तथागत अकादमी";
const SMS_CHAR_LIMIT = 70; // ek Unicode SMS = 70 akshar
const BIRTHDAY_PREVIEW_NAME = "आरव कुमार";

const BACKUP_TABLES = [
  "batches",
  "students",
  "teachers",
  "staff",
  "fees_payments",
  "attendance",
  "library_members",
  "library_payments",
  "books",
  "book_issues",
  "sessions",
  "income_entries",
  "expenses",
  "notices",
  "enquiries",
];

export const SettingsView: React.FC = () => {
  const { profile, isAdmin, logoSrc, refreshCore, settings } = useAppData();
  const { toast } = useToast();

  const [tab, setTab] = useState("backup");
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [logs, setLogs] = useState<ActivityLog[]>([]);
  const [busy, setBusy] = useState(false);
  const [importPreview, setImportPreview] = useState<{
    table: string;
    rows: Record<string, unknown>[];
  } | null>(null);
  const [importTable, setImportTable] = useState("students");
  const [birthdayTemplate, setBirthdayTemplate] = useState(
    () => settings.birthday_sms_template || DEFAULT_BIRTHDAY_TEMPLATE
  );
  const [birthdaySaving, setBirthdaySaving] = useState(false);
  const birthdayLoadedRef = useRef(Boolean(settings.birthday_sms_template));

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
  const birthdaySmsCount = Math.max(
    1,
    Math.ceil(birthdayPreview.length / SMS_CHAR_LIMIT)
  );
  const birthdayTooLong = birthdayPreview.length > SMS_CHAR_LIMIT;

  const saveBirthdayTemplate = async () => {
    const value = birthdayTemplate.trim();
    if (!value) {
      return toast("Template khaali nahi ho sakta — kuch likhiye.", {
        tone: "error",
      });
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
      toast("🎂 Janmadin SMS template save ho gaya", { tone: "success" });
      await refreshCore(true);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Template save nahi hua", {
        tone: "error",
      });
    } finally {
      setBirthdaySaving(false);
    }
  };

  const loadAdminData = async () => {
    const [pRes, lRes] = await Promise.all([
      isAdmin ? sb.from("profiles").select("*").order("created_at", { ascending: false }) : Promise.resolve({ data: [] }),
      sb.from("activity_log").select("*").order("created_at", { ascending: false }).limit(50),
    ]);
    setProfiles((pRes.data as Profile[]) || []);
    setLogs((lRes.data as ActivityLog[]) || []);
  };

  useEffect(() => {
    loadAdminData();
  }, [isAdmin]);

  const exportFullJsonBackup = async () => {
    setBusy(true);
    try {
      const backup: Record<string, unknown> = {
        exported_at: new Date().toISOString(),
        version: 1,
        tables: {},
      };
      const tablesObj: Record<string, unknown[]> = {};
      await Promise.all(
        BACKUP_TABLES.map(async (tbl) => {
          const { data } = await sb.from(tbl).select("*");
          tablesObj[tbl] = (data as unknown[]) || [];
        })
      );
      backup.tables = tablesObj;
      downloadFile(
        `tathagata-backup-${todayISO()}.json`,
        JSON.stringify(backup, null, 2),
        "application/json"
      );
      toast("Full JSON backup downloaded", { tone: "success" });
    } catch (err) {
      toast(err instanceof Error ? err.message : "Export failed", { tone: "error" });
    } finally {
      setBusy(false);
    }
  };

  const exportTableCSV = async (table: string) => {
    const { data, error } = await sb.from(table).select("*").is("deleted_at", null);
    if (error) return toast(error.message, { tone: "error" });
    const rows = (data as Record<string, unknown>[]) || [];
    if (!rows.length) return toast(`No rows in ${table}`);
    downloadFile(`${table}-${todayISO()}.csv`, toCSV(rows));
    toast(`Exported ${rows.length} rows from ${table}`, { tone: "success" });
  };

  const handleImportFile = async (file: File) => {
    const text = await file.text();
    try {
      if (file.name.endsWith(".json")) {
        const parsed = JSON.parse(text) as { tables?: Record<string, Record<string, unknown>[]> };
        if (!parsed.tables) throw new Error("Invalid backup JSON structure");
        const count = Object.values(parsed.tables).reduce((s, arr) => s + (Array.isArray(arr) ? arr.length : 0), 0);
        setImportPreview({
          table: "__full_json__",
          rows: [{ summary: `${Object.keys(parsed.tables).length} tables, ${count} total records`, raw: parsed.tables }],
        });
      } else {
        const rows = parseCSV(text);
        if (!rows.length) throw new Error("CSV file is empty or unreadable");
        setImportPreview({ table: importTable, rows });
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not parse backup file", { tone: "error" });
    }
  };

  const confirmImport = async () => {
    if (!importPreview) return;
    setBusy(true);
    try {
      if (importPreview.table === "__full_json__") {
        const raw = importPreview.rows[0].raw as Record<string, Record<string, unknown>[]>;
        let inserted = 0;
        for (const tbl of BACKUP_TABLES) {
          const rows = raw[tbl];
          if (Array.isArray(rows) && rows.length > 0) {
            const { error } = await sb.from(tbl).upsert(rows, { onConflict: "id" });
            if (!error) inserted += rows.length;
          }
        }
        toast(`Restored up to ${inserted} records`, { tone: "success" });
      } else {
        const { error } = await sb.from(importPreview.table).upsert(importPreview.rows);
        if (error) throw error;
        toast(`Imported ${importPreview.rows.length} rows into ${importPreview.table}`, { tone: "success" });
      }
      setImportPreview(null);
      await refreshCore(true);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Import failed", { tone: "error" });
    } finally {
      setBusy(false);
    }
  };

  const updateUserRole = async (p: Profile, role: Role, active: boolean) => {
    if (p.id === profile?.id) return toast("You cannot modify your own role here", { tone: "error" });
    const { error } = await sb.from("profiles").update({ role, active }).eq("id", p.id);
    if (error) return toast(error.message, { tone: "error" });
    toast(`Updated ${p.name}`, { tone: "success" });
    await loadAdminData();
  };

  const handleLogoUpload = async (file: File) => {
    try {
      const { dataUrl } = await compressImage(file, 360, 0.85);
      const { error } = await sb
        .from("app_settings")
        .upsert({ key: "logo_data_url", value: dataUrl, updated_at: new Date().toISOString() });
      if (error) throw error;
      toast("Academy logo updated", { tone: "success" });
      await refreshCore(true);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Logo upload failed", { tone: "error" });
    }
  };

  return (
    <div className="space-y-4">
      <SegmentedTabs
        active={tab}
        onChange={setTab}
        tabs={[
          { id: "backup", label: "Backup & Restore" },
          ...(isAdmin ? [{ id: "rights", label: "Users & Rights", count: profiles.length }] : []),
          ...(isAdmin ? [{ id: "brand", label: "Academy Logo" }] : []),
          ...(isAdmin ? [{ id: "birthday", label: "🎂 Birthday SMS" }] : []),
          { id: "history", label: "Activity Log", count: logs.length },
        ]}
      />

      {tab === "backup" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card>
            <SectionHeader
              title="Export Backup"
              subtitle="Download a full snapshot or individual CSV tables"
            />
            <div className="space-y-4">
              <Button disabled={busy} onClick={exportFullJsonBackup} className="w-full sm:w-auto">
                <Download size={15} /> {busy ? "Exporting..." : "Download Full JSON Backup"}
              </Button>
              <div className="pt-3 border-t border-slate-100 dark:border-[#1A2940]">
                <div className="text-xs font-medium text-slate-500 mb-2.5">Export single table (CSV)</div>
                <div className="flex flex-wrap gap-2">
                  {["students", "batches", "fees_payments", "attendance", "teachers", "staff", "library_members", "expenses"].map((tbl) => (
                    <Button key={tbl} size="sm" variant="secondary" onClick={() => exportTableCSV(tbl)}>
                      {tbl}
                    </Button>
                  ))}
                </div>
              </div>
            </div>
          </Card>

          <Card>
            <SectionHeader
              title="Upload / Restore Backup"
              subtitle="Import a JSON backup or CSV from your previous site"
            />
            <div className="space-y-3.5">
              <Field label="Target Table (for CSV uploads)">
                <Select value={importTable} onChange={(e) => setImportTable(e.target.value)}>
                  {BACKUP_TABLES.map((tbl) => (
                    <option key={tbl} value={tbl}>{tbl}</option>
                  ))}
                </Select>
              </Field>
              <label className="flex flex-col items-center justify-center p-6 rounded-xl border-2 border-dashed border-slate-200 dark:border-[#243651] hover:border-gold-500 transition-colors cursor-pointer text-center">
                <Upload size={22} className="text-navy-700 dark:text-gold-400 mb-2" />
                <span className="text-sm font-medium text-slate-800 dark:text-slate-100">
                  Choose .json or .csv backup file
                </span>
                <span className="text-xs text-slate-500 mt-0.5">
                  Preview records before applying changes
                </span>
                <input
                  type="file"
                  accept=".json,.csv"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleImportFile(f);
                  }}
                />
              </label>

              {importPreview && (
                <div className="p-3.5 rounded-xl bg-gold-50 dark:bg-gold-500/10 border border-gold-200 dark:border-gold-500/30 space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-navy-900 dark:text-gold-300">
                    <Database size={14} />
                    {importPreview.table === "__full_json__"
                      ? String(importPreview.rows[0].summary)
                      : `${importPreview.rows.length} rows ready for ${importPreview.table}`}
                  </div>
                  <div className="flex items-center gap-2">
                    <Button size="sm" disabled={busy} onClick={confirmImport}>
                      <CheckCircle2 size={13} /> {busy ? "Restoring..." : "Confirm Upload"}
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => setImportPreview(null)}>
                      Cancel
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </Card>
        </div>
      )}

      {tab === "rights" && isAdmin && (
        <Card>
          <SectionHeader title="Users & Access Control" subtitle="Manage roles and active login status" />
          <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
            {profiles.map((p) => (
              <div key={p.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div>
                  <div className="text-sm font-medium text-slate-900 dark:text-white">{p.name}</div>
                  <div className="text-xs text-slate-500">{p.email || p.id}</div>
                </div>
                <div className="flex items-center gap-2">
                  <Select
                    disabled={p.id === profile?.id}
                    value={p.role}
                    onChange={(e) => updateUserRole(p, e.target.value as Role, p.active)}
                    className="w-36"
                  >
                    <option value="admin">Admin</option>
                    <option value="principal">Principal</option>
                    <option value="teacher">Teacher</option>
                    <option value="staff">Staff</option>
                    <option value="student">Student</option>
                  </Select>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={p.id === profile?.id}
                    onClick={() => updateUserRole(p, p.role, !p.active)}
                  >
                    <Shield size={13} /> {p.active ? "Disable" : "Enable"}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {tab === "brand" && isAdmin && (
        <Card className="max-w-md">
          <SectionHeader title="Academy Logo" subtitle="Displayed across sidebar, login, receipts, and ID cards" />
          <div className="flex items-center gap-4 mb-4">
            <img src={logoSrc} alt="Current logo" className="w-16 h-16 rounded-xl object-cover border border-slate-200" />
            <label className="inline-flex items-center gap-2 px-4 py-2 min-h-[40px] rounded-lg bg-navy-900 text-white text-xs font-medium cursor-pointer">
              <ImageIcon size={14} /> Upload New Logo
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
            title="🎂 Birthday SMS Template"
            subtitle="Dashboard par aaj ke janmadin par '🎂 शुभकामना भेजिए' button dabane par hi yahi sandesh SMS queue me jayega — automatic SMS nahi jata."
          />
          <div className="space-y-3.5">
            <Field
              label="Template"
              hint="{naam} ki jagah poora naam, jaise likha hai, waisa hi aayega."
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
                चेतावनी: Template me {"{naam}"} nahi hai — sandesh me naam
                nahi aayega.
              </div>
            )}
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-[#243651] space-y-1.5">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                उदाहरण ({BIRTHDAY_PREVIEW_NAME} ke naam ke saath)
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
                {birthdayPreview.length}/{SMS_CHAR_LIMIT} अक्षर ·{" "}
                {birthdaySmsCount} SMS
                {birthdayTooLong
                  ? ` — चेतावनी: ${SMS_CHAR_LIMIT} अक्षर se adhik hai, ${birthdaySmsCount} SMS lagenge. Naam lamba ho to sandesh aur lamba hoga.`
                  : " — ek SMS me jayega. Naam lamba ho to akshar badh sakte hain."}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button disabled={birthdaySaving} onClick={saveBirthdayTemplate}>
                <Cake size={14} />{" "}
                {birthdaySaving ? "Save ho raha hai…" : "Template Save Kijiye"}
              </Button>
              <Button
                variant="secondary"
                disabled={birthdaySaving}
                onClick={() => setBirthdayTemplate(DEFAULT_BIRTHDAY_TEMPLATE)}
              >
                Default par laayein
              </Button>
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Default: {DEFAULT_BIRTHDAY_TEMPLATE} — "Default par laayein" ke
              baad Save dabana hoga.
            </div>
          </div>
        </Card>
      )}

      {tab === "history" && (
        <Card>
          <SectionHeader title="Activity Audit Log" />
          <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
            {logs.map((l) => (
              <div key={l.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                <div>
                  <div className="font-medium text-slate-800 dark:text-slate-100">{l.description || `${l.action} ${l.table_name}`}</div>
                  <div className="text-slate-500 mt-0.5">{l.actor_name || "System"} · {formatDate(l.created_at)}</div>
                </div>
                <StatusText tone="neutral">{l.action}</StatusText>
              </div>
            ))}
            {logs.length === 0 && (
              <div className="py-8 text-center text-xs text-slate-500 flex flex-col items-center gap-2">
                <History size={20} className="text-slate-400" />
                No audit entries yet
              </div>
            )}
          </div>
        </Card>
      )}
    </div>
  );
};
export default SettingsView;
