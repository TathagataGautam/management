import React, { useEffect, useMemo, useState } from "react";
import {
  Search,
  Users,
  GraduationCap,
  Briefcase,
  ArrowRight,
  X,
  ReceiptText,
  Zap,
} from "lucide-react";
import { sb } from "../lib/supabase";
import { useAppData } from "../lib/appContext";
import { useI18n } from "../lib/i18n";
import { formatINR } from "../lib/utils";
import type { AppRoute } from "../lib/types";

// ------------------------------------------------------------------
// Global search (Ctrl+K): naam / mobile / admission no. se
// विद्यार्थी, शिक्षक, स्टाफ; rasid number se fees aur library ki
// rasid; aur seedhe kaam (actions) — fees jama, upasthiti, nayi
// poochhtaachh aadi. Hindi/English dono me.
// ------------------------------------------------------------------

interface ReceiptHit {
  key: string;
  receiptNo: string;
  title: string;
  detail: string;
  route: AppRoute;
}

interface ActionHit {
  key: string;
  label: string;
  keywords: string;
  route: AppRoute;
}

const digitsOnly = (v?: string | null) => (v || "").replace(/\D/g, "");

export const QuickSearchModal: React.FC<{
  open: boolean;
  onClose: () => void;
  onNavigate: (route: AppRoute) => void;
}> = ({ open, onClose, onNavigate }) => {
  const { students, teachers, staff, batches, profile, isManager, hasRight } =
    useAppData();
  const { lang } = useI18n();
  const hi = lang === "hi";
  const L = (en: string, hiText: string) => (hi ? hiText : en);
  const [query, setQuery] = useState("");
  const [receipts, setReceipts] = useState<ReceiptHit[]>([]);
  const [receiptLoading, setReceiptLoading] = useState(false);

  const canFees = isManager || profile?.role === "teacher";
  const canLibrary = hasRight("library_manage") || hasRight("library_attendance");

  useEffect(() => {
    if (!open) {
      setQuery("");
      setReceipts([]);
    }
  }, [open ]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const q = query.trim().toLowerCase();
  const qDigits = digitsOnly(query);

  // Rasid khoj: kam se kam 3 akshar, thoda ruk kar (debounce).
  useEffect(() => {
    if (!open || q.length < 3 || (!canFees && !canLibrary)) {
      setReceipts([]);
      setReceiptLoading(false);
      return;
    }
    let alive = true;
    setReceiptLoading(true);
    const timer = setTimeout(async () => {
      const pattern = `%${q.replace(/[%_]/g, "")}%`;
      const studentName = new Map(students.map((s) => [s.id, s.name]));
      const hits: ReceiptHit[] = [];
      try {
        const [feeRes, libRes] = await Promise.all([
          canFees
            ? sb
                .from("fees_payments")
                .select("id,receipt_no,student_id,month,amount_paid,paid_on")
                .ilike("receipt_no", pattern)
                .is("deleted_at", null)
                .order("paid_on", { ascending: false })
                .limit(6)
            : Promise.resolve({ data: [], error: null }),
          canLibrary
            ? sb
                .from("library_payments")
                .select("id,receipt_no,member_id,month,amount,paid_on")
                .ilike("receipt_no", pattern)
                .is("deleted_at", null)
                .order("paid_on", { ascending: false })
                .limit(4)
            : Promise.resolve({ data: [], error: null }),
        ]);
        ((feeRes.data || []) as Array<Record<string, unknown>>).forEach((r) => {
          hits.push({
            key: `fee-${r.id}`,
            receiptNo: String(r.receipt_no || ""),
            title: `${L("Fee receipt", "फीस रसीद")} ${r.receipt_no || ""}`,
            detail: [
              studentName.get(String(r.student_id)) || "",
              String(r.month || "").slice(0, 7),
              formatINR(Number(r.amount_paid || 0)),
            ]
              .filter(Boolean)
              .join(" · "),
            route: { id: "fees", sub: "history" },
          });
        });
        ((libRes.data || []) as Array<Record<string, unknown>>).forEach((r) => {
          hits.push({
            key: `lib-${r.id}`,
            receiptNo: String(r.receipt_no || ""),
            title: `${L("Library receipt", "लाइब्रेरी रसीद")} ${r.receipt_no || ""}`,
            detail: [
              String(r.month || "").slice(0, 7),
              formatINR(Number(r.amount || 0)),
            ]
              .filter(Boolean)
              .join(" · "),
            route: { id: "library", sub: "members" },
          });
        });
      } catch {
        // Rasid na mile to baaki khoj chalti rahegi.
      }
      if (alive) {
        setReceipts(hits);
        setReceiptLoading(false);
      }
    }, 300);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, q, canFees, canLibrary]);

  const actions = useMemo<ActionHit[]>(() => {
    const list: ActionHit[] = [
      ...(canFees
        ? [
            {
              key: "collect",
              label: L("Collect fee", "फीस जमा करें"),
              keywords: "collect fee fees payment jama फीस जमा किस्त instalment installment",
              route: { id: "fees" as const },
            },
            {
              key: "defaulters",
              label: L("Fee defaulters / dues", "फीस बकाया सूची"),
              keywords: "defaulter dues pending bakaya बकाया",
              route: { id: "fees" as const, sub: "defaulters" },
            },
            {
              key: "receipts",
              label: L("Fee receipts", "फीस रसीदें"),
              keywords: "receipt rasid रसीद",
              route: { id: "fees" as const, sub: "history" },
            },
            {
              key: "online",
              label: L("Online payment requests", "ऑनलाइन भुगतान अनुरोध"),
              keywords: "online payment upi confirm ऑनलाइन",
              route: { id: "fees" as const, sub: "online" },
            },
          ]
        : []),
      {
        key: "attendance",
        label: L("Mark attendance", "उपस्थिति लगाएँ"),
        keywords: "attendance present absent upasthiti उपस्थिति हाजिरी",
        route: { id: "attendance" },
      },
      ...(isManager || hasRight("admission")
        ? [
            {
              key: "new-student",
              label: L("New admission", "नया प्रवेश"),
              keywords: "new student admission pravesh प्रवेश नया विद्यार्थी",
              route: { id: "students" as const, sub: "new" },
            },
          ]
        : []),
      {
        key: "enquiries",
        label: L("Admission enquiries", "प्रवेश पूछताछ"),
        keywords: "enquiry inquiry poochhtaachh पूछताछ",
        route: { id: "operations", sub: "enquiries" },
      },
      ...(canLibrary
        ? [
            {
              key: "library",
              label: L("Library desk / overdue books", "लाइब्रेरी / विलंबित पुस्तकें"),
              keywords: "library book issue overdue pustak लाइब्रेरी पुस्तक",
              route: { id: "library" as const, sub: "issues" },
            },
          ]
        : []),
      ...(isManager || profile?.role === "teacher"
        ? [
            {
              key: "reports",
              label: L("Reports & CSV export", "रिपोर्ट और CSV"),
              keywords: "report csv export download रिपोर्ट",
              route: { id: "reports" as const },
            },
          ]
        : []),
      ...(isManager
        ? [
            {
              key: "sms",
              label: L("Pending SMS & parent links", "बाकी SMS और अभिभावक लिंक"),
              keywords: "sms message parent link संदेश",
              route: { id: "settings" as const, sub: "sms" },
            },
            {
              key: "history",
              label: L("Activity history & undo", "गतिविधि विवरण और वापस लें"),
              keywords: "history activity undo audit गतिविधि वापस",
              route: { id: "settings" as const, sub: "history" },
            },
          ]
        : []),
      ...(profile?.role === "admin"
        ? [
            {
              key: "backup",
              label: L("Backup & CSV export", "प्रति और CSV डाउनलोड"),
              keywords: "backup csv export restore प्रति बैकअप",
              route: { id: "settings" as const, sub: "backup" },
            },
          ]
        : []),
    ];
    if (!q) return list.slice(0, 6);
    return list
      .filter(
        (a) =>
          a.label.toLowerCase().includes(q) ||
          a.keywords.toLowerCase().includes(q)
      )
      .slice(0, 6);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, canFees, canLibrary, isManager, profile?.role, hi]);

  if (!open) return null;

  const batchName = (id?: string | null) =>
    batches.find((b) => b.id === id)?.name || "";

  const phoneMatch = (mobile?: string | null) =>
    qDigits.length >= 3 && digitsOnly(mobile).includes(qDigits);

  const matchedStudents = students
    .filter((s) =>
      !q
        ? s.active
        : s.name.toLowerCase().includes(q) ||
          (s.admission_no || "").toLowerCase().includes(q) ||
          (s.parent_name || "").toLowerCase().includes(q) ||
          (s.father_name || "").toLowerCase().includes(q) ||
          (s.mother_name || "").toLowerCase().includes(q) ||
          (s.class_name || "").toLowerCase().includes(q) ||
          batchName(s.batch_id).toLowerCase().includes(q) ||
          phoneMatch(s.mobile) ||
          phoneMatch(s.father_mobile) ||
          phoneMatch(s.mother_mobile)
    )
    .slice(0, 6);

  const matchedTeachers = teachers
    .filter(
      (t) =>
        q &&
        (t.name.toLowerCase().includes(q) ||
          (t.email || "").toLowerCase().includes(q) ||
          phoneMatch(t.mobile))
    )
    .slice(0, 4);

  const matchedStaff = staff
    .filter(
      (s) =>
        q &&
        (s.name.toLowerCase().includes(q) ||
          (s.post || "").toLowerCase().includes(q) ||
          (s.email || "").toLowerCase().includes(q) ||
          phoneMatch(s.mobile))
    )
    .slice(0, 4);

  const go = (route: AppRoute) => {
    onNavigate(route);
    onClose();
  };

  const firstRoute: AppRoute | null =
    matchedStudents[0]
      ? { id: "students", sub: matchedStudents[0].id }
      : receipts[0]?.route ||
        actions[0]?.route ||
        (matchedTeachers[0]
          ? { id: "staff", sub: "teachers" }
          : matchedStaff[0]
            ? { id: "staff", sub: "staff" }
            : null);

  const nothing =
    matchedStudents.length === 0 &&
    matchedTeachers.length === 0 &&
    matchedStaff.length === 0 &&
    receipts.length === 0 &&
    actions.length === 0 &&
    !receiptLoading;

  const sectionLabel = "px-2.5 py-1 text-[11px] font-semibold text-slate-400";
  const rowCls =
    "w-full flex items-center gap-3 px-2.5 py-2.5 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/70 text-left cursor-pointer";

  return (
    <div
      className="fixed inset-0 z-[65] flex items-start justify-center pt-10 sm:pt-20 px-3 sm:px-4 bg-navy-950/60 backdrop-blur-[2px] animate-fade-in no-print"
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
            onKeyDown={(e) => {
              if (e.key === "Enter" && firstRoute) go(firstRoute);
            }}
            placeholder={L(
              "Search name, mobile, admission no., receipt, or action…",
              "नाम, मोबाइल, प्रवेश संख्या, रसीद या कार्य खोजें…"
            )}
            className="flex-1 bg-transparent text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none min-w-0"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label={L("Close", "बंद करें")}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        <div className="max-h-[60dvh] overflow-y-auto divide-y divide-slate-100 dark:divide-[#1A2940]">
          {actions.length > 0 && (
            <div className="p-2">
              <div className={sectionLabel}>{L("Actions", "कार्य")}</div>
              {actions.map((a) => (
                <button
                  key={a.key}
                  type="button"
                  onClick={() => go(a.route)}
                  className={rowCls}
                >
                  <Zap size={16} className="text-gold-600 dark:text-gold-400 shrink-0" />
                  <span className="flex-1 min-w-0 text-sm font-medium text-slate-900 dark:text-white truncate">
                    {a.label}
                  </span>
                  <ArrowRight size={14} className="text-slate-400 shrink-0" />
                </button>
              ))}
            </div>
          )}

          {matchedStudents.length > 0 && (
            <div className="p-2">
              <div className={sectionLabel}>{L("Students", "विद्यार्थी")}</div>
              {matchedStudents.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => go({ id: "students", sub: s.id })}
                  className={rowCls}
                >
                  <GraduationCap size={16} className="text-navy-700 dark:text-gold-400 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-slate-900 dark:text-white truncate">
                      {s.name}
                      {!s.active && (
                        <span className="ml-2 text-[11px] text-slate-400">
                          {L("Inactive", "निष्क्रिय")}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 truncate tabular-nums">
                      {[
                        batchName(s.batch_id),
                        s.admission_no,
                        s.mobile || s.father_mobile || s.mother_mobile,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                  </div>
                  <ArrowRight size={14} className="text-slate-400 shrink-0" />
                </button>
              ))}
            </div>
          )}

          {(receipts.length > 0 || receiptLoading) && q.length >= 3 && (
            <div className="p-2">
              <div className={sectionLabel}>{L("Receipts", "रसीदें")}</div>
              {receiptLoading && receipts.length === 0 && (
                <div className="px-2.5 py-2 text-xs text-slate-500">
                  {L("Searching receipts…", "रसीदें खोजी जा रही हैं…")}
                </div>
              )}
              {receipts.map((r) => (
                <button
                  key={r.key}
                  type="button"
                  onClick={() => go(r.route)}
                  className={rowCls}
                >
                  <ReceiptText size={16} className="text-emerald-700 dark:text-emerald-400 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-slate-900 dark:text-white truncate tabular-nums">
                      {r.title}
                    </div>
                    <div className="text-[11px] text-slate-500 truncate tabular-nums">
                      {r.detail}
                    </div>
                  </div>
                  <ArrowRight size={14} className="text-slate-400 shrink-0" />
                </button>
              ))}
            </div>
          )}

          {matchedTeachers.length > 0 && (
            <div className="p-2">
              <div className={sectionLabel}>{L("Teachers", "शिक्षक")}</div>
              {matchedTeachers.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => go({ id: "staff", sub: "teachers" })}
                  className={rowCls}
                >
                  <Users size={16} className="text-emerald-700 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-slate-900 dark:text-white truncate">
                      {t.name}
                    </div>
                    <div className="text-[11px] text-slate-500 truncate tabular-nums">
                      {t.mobile || L("Faculty", "शिक्षक")}
                    </div>
                  </div>
                  <ArrowRight size={14} className="text-slate-400 shrink-0" />
                </button>
              ))}
            </div>
          )}

          {matchedStaff.length > 0 && (
            <div className="p-2">
              <div className={sectionLabel}>
                {L("Non-Teaching Staff", "गैर-शिक्षण स्टाफ")}
              </div>
              {matchedStaff.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => go({ id: "staff", sub: "staff" })}
                  className={rowCls}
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

          {nothing && (
            <div className="p-8 text-center text-sm text-slate-500">
              {L(
                `No matching records for "${query}"`,
                `"${query}" से मेल खाता कोई रिकॉर्ड नहीं मिला`
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
