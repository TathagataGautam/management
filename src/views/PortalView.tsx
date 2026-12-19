import React, { useEffect, useState } from "react";
import { ShieldCheck, Phone, AlertCircle } from "lucide-react";
import { sb } from "../lib/supabase";
import { ACADEMY_INFO, formatINR } from "../lib/utils";
import { Card, TableSkeleton } from "../components/ui/Primitives";

export const PortalView: React.FC<{ token: string }> = ({ token }) => {
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [kind, setKind] = useState<"parent" | "employee" | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const pRes = await sb.rpc("parent_view", { p_token: token });
        if (pRes.data && !pRes.error) {
          if (alive) {
            setData(pRes.data as Record<string, unknown>);
            setKind("parent");
          }
          return;
        }
        const eRes = await sb.rpc("employee_view", { p_token: token });
        if (eRes.data && !eRes.error) {
          if (alive) {
            setData(eRes.data as Record<string, unknown>);
            setKind("employee");
          }
          return;
        }
        throw new Error("This portal link is invalid or has expired.");
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : "Could not load portal.");
      } finally {
        if (alive) setLoading(false);
      }
    };
    load();
    return () => {
      alive = false;
    };
  }, [token]);

  return (
    <div className="min-h-dvh bg-[#F4F6FA] dark:bg-[#09111E] py-8 px-4">
      <div className="max-w-lg mx-auto space-y-4">
        <div className="bg-navy-900 text-white rounded-2xl p-5 flex items-center gap-3.5">
          <img src={ACADEMY_INFO.defaultLogo} alt="Logo" className="w-12 h-12 rounded-xl object-cover ring-2 ring-gold-500/50 bg-white" />
          <div>
            <div className="font-display text-lg font-bold">{ACADEMY_INFO.nameEn}</div>
            <div className="text-xs text-gold-300">
              {kind === "employee" ? "Employee Statement Portal" : "Parent & Student Portal"}
            </div>
          </div>
        </div>

        <Card>
          {loading ? (
            <TableSkeleton rows={5} />
          ) : error ? (
            <div className="flex items-start gap-2.5 text-sm text-rose-700 py-4">
              <AlertCircle size={18} className="shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold">{error}</div>
                <p className="text-xs text-slate-500 mt-1">Please contact the academy: {ACADEMY_INFO.phone}</p>
              </div>
            </div>
          ) : (
            <div className="space-y-3 text-sm">
              <div className="flex items-center gap-1.5 text-xs text-emerald-700 font-medium">
                <ShieldCheck size={14} /> Verified read-only statement
              </div>
              {Object.entries(data || {}).slice(0, 12).map(([k, v]) => {
                if (v === null || v === undefined || typeof v === "object") return null;
                return (
                  <div key={k} className="flex justify-between py-2 border-b border-slate-100 dark:border-[#1A2940]">
                    <span className="text-slate-500 capitalize">{k.replace(/_/g, " ")}</span>
                    <span className="font-medium font-mono tabular-nums">
                      {k.includes("amount") || k.includes("fee") || k.includes("salary")
                        ? formatINR(Number(v))
                        : String(v)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        <div className="text-center text-xs text-slate-500 flex items-center justify-center gap-2">
          <Phone size={12} /> Helpline: {ACADEMY_INFO.phone} · {ACADEMY_INFO.website}
        </div>
      </div>
    </div>
  );
};
export default PortalView;
