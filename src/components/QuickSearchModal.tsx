import React, { useEffect, useState } from "react";
import {
  Search,
  Users,
  GraduationCap,
  Briefcase,
  ArrowRight,
  X,
} from "lucide-react";
import { useAppData } from "../lib/appContext";
import type { AppRoute } from "../lib/types";

export const QuickSearchModal: React.FC<{
  open: boolean;
  onClose: () => void;
  onNavigate: (route: AppRoute) => void;
}> = ({ open, onClose, onNavigate }) => {
  const { students, teachers, staff, batches } = useAppData();
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const q = query.trim().toLowerCase();
  const batchName = (id?: string | null) =>
    batches.find((b) => b.id === id)?.name || "";

  const matchedStudents = students
    .filter((s) =>
      !q
        ? s.active
        : s.name.toLowerCase().includes(q) ||
          (s.mobile || "").includes(q) ||
          (s.admission_no || "").toLowerCase().includes(q) ||
          (s.parent_name || "").toLowerCase().includes(q)
    )
    .slice(0, 6);

  const matchedTeachers = teachers
    .filter((t) =>
      q
        ? t.name.toLowerCase().includes(q) || (t.mobile || "").includes(q)
        : false
    )
    .slice(0, 4);

  const matchedStaff = staff
    .filter((s) =>
      q
        ? s.name.toLowerCase().includes(q) ||
          (s.post || "").toLowerCase().includes(q) ||
          (s.mobile || "").includes(q)
        : false
    )
    .slice(0, 4);

  return (
    <div
      className="fixed inset-0 z-[65] flex items-start justify-center pt-14 sm:pt-20 px-4 bg-navy-950/60 backdrop-blur-[2px] animate-fade-in no-print"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-2xl bg-white dark:bg-[#101B2E] border border-slate-200 dark:border-[#1F2F47] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-200 dark:border-[#1F2F47]">
          <Search size={18} className="text-slate-400 shrink-0" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search students, admission no., phone, or staff..."
            className="flex-1 bg-transparent text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        <div className="max-h-[60dvh] overflow-y-auto divide-y divide-slate-100 dark:divide-[#1A2940]">
          {matchedStudents.length > 0 && (
            <div className="p-2">
              <div className="px-2.5 py-1 text-[11px] font-semibold text-slate-400">
                Students
              </div>
              {matchedStudents.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    onNavigate({ id: "students", sub: s.id });
                    onClose();
                  }}
                  className="w-full flex items-center gap-3 px-2.5 py-2.5 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/70 text-left cursor-pointer"
                >
                  <GraduationCap size={16} className="text-navy-700 dark:text-gold-400 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-slate-900 dark:text-white truncate">
                      {s.name}
                    </div>
                    <div className="text-[11px] text-slate-500 truncate tabular-nums">
                      {[batchName(s.batch_id), s.admission_no, s.mobile]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                  </div>
                  <ArrowRight size={14} className="text-slate-400 shrink-0" />
                </button>
              ))}
            </div>
          )}

          {matchedTeachers.length > 0 && (
            <div className="p-2">
              <div className="px-2.5 py-1 text-[11px] font-semibold text-slate-400">
                Teachers
              </div>
              {matchedTeachers.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    onNavigate({ id: "staff", sub: "teachers" });
                    onClose();
                  }}
                  className="w-full flex items-center gap-3 px-2.5 py-2.5 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/70 text-left cursor-pointer"
                >
                  <Users size={16} className="text-emerald-700 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-slate-900 dark:text-white truncate">
                      {t.name}
                    </div>
                    <div className="text-[11px] text-slate-500 truncate tabular-nums">
                      {t.mobile || "Faculty"}
                    </div>
                  </div>
                  <ArrowRight size={14} className="text-slate-400 shrink-0" />
                </button>
              ))}
            </div>
          )}

          {matchedStaff.length > 0 && (
            <div className="p-2">
              <div className="px-2.5 py-1 text-[11px] font-semibold text-slate-400">
                Non-Teaching Staff
              </div>
              {matchedStaff.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    onNavigate({ id: "staff", sub: "staff" });
                    onClose();
                  }}
                  className="w-full flex items-center gap-3 px-2.5 py-2.5 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/70 text-left cursor-pointer"
                >
                  <Briefcase size={16} className="text-amber-700 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-slate-900 dark:text-white truncate">
                      {s.name}
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">
                      {[s.post, s.mobile].filter(Boolean).join(" · ")}
                    </div>
                  </div>
                  <ArrowRight size={14} className="text-slate-400 shrink-0" />
                </button>
              ))}
            </div>
          )}

          {matchedStudents.length === 0 &&
            matchedTeachers.length === 0 &&
            matchedStaff.length === 0 && (
              <div className="p-8 text-center text-sm text-slate-500">
                No matching records for &ldquo;{query}&rdquo;
              </div>
            )}
        </div>
      </div>
    </div>
  );
};
