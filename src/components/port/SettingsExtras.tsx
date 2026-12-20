import React, { useCallback, useEffect, useState } from "react";
import { LogIn } from "lucide-react";
import { sb } from "../../lib/supabase";
import { useAppData } from "../../lib/appContext";
import { useI18n } from "../../lib/i18n";
import { formatDate } from "../../lib/utils";
import {
  Card,
  EmptyState,
  SectionHeader,
  TableSkeleton,
} from "../ui/Primitives";

/*
 * Web system se, sirf Admin ke liye:
 * - Logins tab (login_history): haal ke sign-in. Table na ho to
 *   saaf suchna. (RLS me padhna super admin ka hai.)
 * Pravesh / niyukti sharten aur baaki saare template ab Settings
 * ke Templates hisse me ek jagah badalte hain
 * (src/components/TemplatesPanel.tsx).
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
    student: ["Student / Parent", "विद्यार्थी-अभिभावक"],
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
              <span className="text-xs text-slate-500 tabular-nums shrink-0 text-right">
                {formatDate(r.created_at, lang)}
                <span className="block">
                  {new Date(r.created_at).toLocaleTimeString(
                    hi ? "hi-IN" : "en-IN",
                    { hour: "2-digit", minute: "2-digit" }
                  )}
                </span>
              </span>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
};
