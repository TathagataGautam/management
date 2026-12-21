import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from "react";
import { X, AlertCircle, RotateCcw, Search, ChevronDown } from "lucide-react";
import { cn } from "../../lib/utils";
import { useI18n } from "../../lib/i18n";

/* -------------------- Button -------------------- */
interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "gold" | "ghost" | "danger";
  size?: "sm" | "md" | "lg";
}

export const Button: React.FC<ButtonProps> = ({
  variant = "primary",
  size = "md",
  className,
  ...props
}) => {
  const variants = {
    primary:
      "bg-navy-900 text-white hover:bg-navy-800 dark:bg-gold-500 dark:text-navy-950 dark:hover:bg-gold-400",
    gold: "bg-gold-500 text-navy-950 hover:bg-gold-400 font-semibold",
    secondary:
      "bg-white text-slate-900 border border-slate-200 hover:bg-slate-50 dark:bg-slate-800 dark:text-slate-100 dark:border-slate-700 dark:hover:bg-slate-700",
    ghost:
      "bg-transparent text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800",
    danger:
      "bg-red-700 text-white hover:bg-red-800 dark:bg-red-600 dark:hover:bg-red-500",
  };
  const sizes = {
    sm: "min-h-[40px] px-3 py-1.5 text-xs gap-1.5",
    md: "min-h-[44px] px-4 py-2 text-sm gap-2",
    lg: "min-h-[48px] px-5 py-2.5 text-sm gap-2",
  };
  return (
    <button
      {...props}
      className={cn(
        "inline-flex items-center justify-center rounded-lg font-medium whitespace-normal break-normal [overflow-wrap:normal] text-center leading-snug max-w-full transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.99] [&>svg]:shrink-0",
        variants[variant],
        sizes[size],
        className
      )}
    />
  );
};

/* -------------------- Card -------------------- */
export const Card: React.FC<{
  children: React.ReactNode;
  className?: string;
  padded?: boolean;
}> = ({ children, className, padded = true }) => (
  <div
    className={cn(
      "bg-white dark:bg-[#101B2E] border border-slate-200 dark:border-[#1F2F47] rounded-xl min-w-0 max-w-full",
      padded && "p-3.5 sm:p-5",
      className
    )}
  >
    {children}
  </div>
);

/* -------------------- Section Header -------------------- */
export const SectionHeader: React.FC<{
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
}> = ({ title, subtitle, action }) => (
  <div className="flex flex-col min-[520px]:flex-row min-[520px]:items-start min-[520px]:justify-between gap-3 mb-4">
    <div className="min-w-0">
      <h2 className="font-display text-base sm:text-lg font-semibold text-slate-900 dark:text-slate-100 leading-tight">
        {title}
      </h2>
      {subtitle && (
        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
          {subtitle}
        </p>
      )}
    </div>
    {action && <div className="grid grid-cols-2 items-stretch gap-2 [&>*]:w-full [&>*]:justify-center [&>*:last-child:nth-child(odd)]:col-span-2 min-[520px]:flex min-[520px]:flex-wrap min-[520px]:items-center min-[520px]:[&>*]:w-auto min-[520px]:[&>*:last-child:nth-child(odd)]:col-span-1">{action}</div>}
  </div>
);

/* -------------------- Action Row -------------------- */
/* Page-top action buttons: mobile par barabar 2-column grid (aakhiri
   akela button poori chaudaai), desktop par pehle jaisi ek line.
   Button kabhi dabte nahi, label beech shabd se nahi tootta. */
export const ActionRow: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className }) => (
  <div
    className={cn(
      "grid grid-cols-2 items-stretch gap-2 [&>*]:w-full [&>*]:justify-center [&>*:last-child:nth-child(odd)]:col-span-2 sm:flex sm:flex-wrap sm:items-center sm:[&>*]:w-auto sm:[&>*:last-child:nth-child(odd)]:col-span-1",
      className
    )}
  >
    {children}
  </div>
);

/* -------------------- Stat Card (Executive KPI) -------------------- */
export const StatCard: React.FC<{
  label: string;
  value: string | number;
  meta?: string;
  icon: React.ReactNode;
  tone?: "navy" | "gold" | "emerald" | "amber" | "rose";
  onClick?: () => void;
}> = ({ label, value, meta, icon, tone = "navy", onClick }) => {
  const iconTones = {
    navy: "bg-navy-50 text-navy-800 dark:bg-navy-800/70 dark:text-slate-200",
    gold: "bg-gold-50 text-gold-600 dark:bg-gold-500/15 dark:text-gold-400",
    emerald: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400",
    amber: "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-400",
    rose: "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-400",
  };
  const Comp = onClick ? "button" : "div";
  return (
    <Comp
      type={onClick ? "button" : undefined}
      onClick={onClick}
      className={cn(
        "w-full min-w-0 text-left bg-white dark:bg-[#101B2E] border border-slate-200 dark:border-[#1F2F47] rounded-xl p-3.5 sm:p-4 transition-colors",
        onClick && "hover:border-slate-300 dark:hover:border-slate-600 cursor-pointer"
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-xs font-medium text-slate-500 dark:text-slate-400 leading-snug">
          {label}
        </span>
        <span
          className={cn(
            "w-8 h-8 rounded-lg flex items-center justify-center shrink-0",
            iconTones[tone]
          )}
        >
          {icon}
        </span>
      </div>
      <div className="mt-2 font-display text-[1.35rem] sm:text-2xl font-bold text-slate-900 dark:text-white tabular-nums leading-tight break-words">
        {value}
      </div>
      {meta && (
        <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums leading-snug">
          {meta}
        </div>
      )}
    </Comp>
  );
};

/* -------------------- Clean Status Label (Zero-Pill) -------------------- */
export const StatusText: React.FC<{
  tone: "success" | "warning" | "danger" | "neutral" | "gold";
  children: React.ReactNode;
}> = ({ tone, children }) => {
  const styles = {
    success: "text-emerald-700 dark:text-emerald-400",
    warning: "text-amber-700 dark:text-amber-400",
    danger: "text-rose-700 dark:text-rose-400",
    neutral: "text-slate-600 dark:text-slate-400",
    gold: "text-gold-600 dark:text-gold-400",
  };
  return (
    <span className={cn("text-xs font-semibold whitespace-nowrap", styles[tone])}>
      {children}
    </span>
  );
};

/* -------------------- Form Controls -------------------- */
const fieldBase =
  "w-full min-w-0 min-h-[44px] px-3 py-2 rounded-lg text-sm bg-white dark:bg-[#0D1626] border border-slate-200 dark:border-[#243651] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-gold-500 focus:ring-2 focus:ring-gold-500/20 transition-colors";

export const Field: React.FC<{
  label: string;
  hint?: string;
  required?: boolean;
  children: React.ReactNode;
}> = ({ label, hint, required, children }) => (
  <label className="block min-w-0">
    <span className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
      {label}
      {required && <span className="text-rose-600 ml-0.5">*</span>}
    </span>
    {children}
    {hint && (
      <span className="block text-[11px] text-slate-500 dark:text-slate-400 mt-1">
        {hint}
      </span>
    )}
  </label>
);

/* Numeric fields: never show a leading zero ("020" / "01000").
   - Typing after a displayed 0 replaces it instead of appending.
   - Clearing the field stays empty while typing (no stuck 0); on blur
     it falls back to the saved value, so empty still saves as 0.
   - Focus selects the current value so typing replaces it. */
const stripLeadingZeros = (raw: string): string =>
  raw.replace(/^(-?)0+(?=\d)/, "$1");

export const Input: React.FC<React.InputHTMLAttributes<HTMLInputElement>> = ({
  className,
  type,
  value,
  onChange,
  onFocus,
  onBlur,
  ...props
}) => {
  const isNumber = type === "number";
  // Text being typed in a numeric field; null = follow the value prop.
  const [typed, setTyped] = useState<string | null>(null);
  // If the parent changes the value to something other than what was
  // typed (clamp, auto-calc, reset), follow the parent again.
  useEffect(() => {
    if (typed === null) return;
    const shown = value === undefined || value === null ? "" : String(value);
    if (shown !== typed && Number(shown || 0) !== Number(typed || 0)) {
      setTyped(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  // A width class in className (w-24, w-20...) must win over w-full;
  // cn() is a plain join, so drop w-full in that case.
  const base =
    className && /(^|\s)w-/.test(className)
      ? fieldBase.replace("w-full ", "")
      : fieldBase;
  if (!isNumber) {
    return (
      <input
        {...props}
        type={type}
        value={value}
        onChange={onChange}
        onFocus={onFocus}
        onBlur={onBlur}
        className={cn(base, className)}
      />
    );
  }
  const display =
    typed !== null
      ? typed
      : value === undefined || value === null
        ? value
        : stripLeadingZeros(String(value));
  return (
    <input
      {...props}
      type={type}
      value={display}
      onChange={(e) => {
        const clean = stripLeadingZeros(e.target.value);
        if (clean !== e.target.value) e.target.value = clean;
        setTyped(clean);
        onChange?.(e);
      }}
      onFocus={(e) => {
        e.target.select();
        onFocus?.(e);
      }}
      onBlur={(e) => {
        setTyped(null);
        onBlur?.(e);
      }}
      className={cn(base, className)}
    />
  );
};

export const Select: React.FC<React.SelectHTMLAttributes<HTMLSelectElement>> = ({
  className,
  children,
  ...props
}) => (
  <div className="relative">
    <select {...props} className={cn(fieldBase, "appearance-none pr-8", className)}>
      {children}
    </select>
    <ChevronDown
      size={15}
      className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400"
    />
  </div>
);

export const Textarea: React.FC<React.TextareaHTMLAttributes<HTMLTextAreaElement>> = ({
  className,
  ...props
}) => <textarea {...props} className={cn(fieldBase, "min-h-[84px] resize-y", className)} />;

/* -------------------- Empty / Loading / Error -------------------- */
export const EmptyState: React.FC<{
  icon: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
}> = ({ icon, title, description, action }) => (
  <div className="py-10 px-4 text-center flex flex-col items-center justify-center">
    <div className="w-11 h-11 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center mb-3">
      {icon}
    </div>
    <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">{title}</p>
    {description && (
      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-sm">{description}</p>
    )}
    {action && <div className="mt-4">{action}</div>}
  </div>
);

export const TableSkeleton: React.FC<{ rows?: number }> = ({ rows = 5 }) => (
  <div className="space-y-2.5 py-2">
    {Array.from({ length: rows }).map((_, i) => (
      <div key={i} className="skeleton h-10 rounded-lg w-full" />
    ))}
  </div>
);

export const ErrorBanner: React.FC<{
  message: string;
  onRetry?: () => void;
}> = ({ message, onRetry }) => {
  const { lang } = useI18n();
  const hi = lang === "hi";
  return (
  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-rose-800 dark:text-rose-200 text-sm">
    <div className="flex items-start gap-2.5">
      <AlertCircle size={18} className="shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
      <span>{message}</span>
    </div>
    {onRetry && (
      <Button size="sm" variant="secondary" onClick={onRetry}>
        <RotateCcw size={13} />
        {hi ? "फिर प्रयास कीजिए" : "Retry"}
      </Button>
    )}
  </div>
  );
};

/* -------------------- Bottom Sheet (Mobile) / Modal (Desktop) -------------------- */
export const Sheet: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  size?: "sm" | "md" | "lg";
  footer?: React.ReactNode;
  children: React.ReactNode;
}> = ({ open, onClose, title, subtitle, size = "md", footer, children }) => {
  const { lang } = useI18n();
  const hi = lang === "hi";
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  const maxW =
    size === "sm" ? "sm:max-w-md" : size === "lg" ? "sm:max-w-3xl" : "sm:max-w-xl";

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-navy-950/55 backdrop-blur-[2px] animate-fade-in no-print"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        className={cn(
          "w-full bg-white dark:bg-[#101B2E] border border-slate-200 dark:border-[#1F2F47] rounded-t-2xl sm:rounded-2xl max-h-[92dvh] flex flex-col shadow-xl animate-sheet-in sm:animate-fade-in",
          maxW
        )}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile drag handle */}
        <div className="sm:hidden pt-2.5 pb-1 flex justify-center">
          <span className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>
        <div className="flex items-start justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-[#1F2F47]">
          <div className="min-w-0">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white leading-snug break-words">
              {title}
            </h3>
            {subtitle && (
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={hi ? "बंद कीजिए" : "Close"}
            className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>
        <div className="p-4 sm:p-5 overflow-y-auto overflow-x-hidden flex-1 min-w-0">{children}</div>
        {footer && (
          <div className="px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-[#1F2F47] grid grid-cols-2 items-center gap-2 bg-slate-50/70 dark:bg-[#0D1626] rounded-b-none sm:rounded-b-2xl safe-pb [&>*]:w-full [&>*]:justify-center [&>*:last-child:nth-child(odd)]:col-span-2 sm:flex sm:flex-wrap sm:justify-end sm:[&>*]:w-auto sm:[&>*:last-child:nth-child(odd)]:col-span-1">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};

/* -------------------- Type-Ahead Search Select -------------------- */
export interface PickerOption {
  id: string;
  label: string;
  sub?: string;
}

export const SearchSelect: React.FC<{
  options: PickerOption[];
  value: string;
  onChange: (id: string) => void;
  placeholder?: string;
}> = ({ options, value, onChange, placeholder }) => {
  const { lang } = useI18n();
  const hi = lang === "hi";
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);

  const selected = options.find((o) => o.id === value);
  const q = query.trim().toLowerCase();
  const filtered = q
    ? options
        .filter(
          (o) =>
            o.label.toLowerCase().includes(q) ||
            (o.sub || "").toLowerCase().includes(q)
        )
        .slice(0, 12)
    : options.slice(0, 10);

  return (
    <div className="relative">
      {selected && !open ? (
        <div className="flex items-center justify-between gap-2 min-h-[42px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-[#243651] bg-slate-50 dark:bg-[#0D1626]">
          <div className="min-w-0">
            <div className="text-sm font-medium text-slate-900 dark:text-white truncate">
              {selected.label}
            </div>
            {selected.sub && (
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {selected.sub}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              onChange("");
              setQuery("");
              setOpen(true);
            }}
            className="text-xs font-medium text-navy-700 dark:text-gold-400 hover:underline px-2 py-1 cursor-pointer shrink-0"
          >
            {hi ? "बदलिए" : "Change"}
          </button>
        </div>
      ) : (
        <>
          <div className="relative">
            <Search
              size={15}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
            />
            <Input
              value={query}
              onFocus={() => setOpen(true)}
              onBlur={() => setTimeout(() => setOpen(false), 180)}
              onChange={(e) => {
                setQuery(e.target.value);
                setOpen(true);
              }}
              placeholder={placeholder || (hi ? "नाम, मोबाइल या क्रमांक लिखिए…" : "Type name, phone, or ID...")}
              className="pl-9"
            />
          </div>
          {open && (
            <div className="absolute left-0 right-0 mt-1 z-40 max-h-60 overflow-y-auto rounded-xl bg-white dark:bg-[#101B2E] border border-slate-200 dark:border-[#1F2F47] shadow-lg divide-y divide-slate-100 dark:divide-[#1A2940]">
              {filtered.length === 0 ? (
                <div className="px-3.5 py-3 text-xs text-slate-500">{hi ? "कोई मेल नहीं मिला" : "No matches found"}</div>
              ) : (
                filtered.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      onChange(opt.id);
                      setQuery("");
                      setOpen(false);
                    }}
                    className="w-full text-left px-3.5 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
                  >
                    <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                      {opt.label}
                    </div>
                    {opt.sub && (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {opt.sub}
                      </div>
                    )}
                  </button>
                ))
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
};

/* -------------------- Segmented Tabs -------------------- */
/* Mobile: ek hi line — 2-3 tab barabar bante hain, zyada tab label ke
   hisaab se aakaar lekar side me scroll hote hain (Material 3 scrollable
   tabs). Tab kabhi dusri line me nahi girta, label nahi tootta.
   Desktop (sm+): pehle jaisa hi. */
export const SegmentedTabs: React.FC<{
  tabs: Array<{ id: string; label: string; count?: number }>;
  active: string;
  onChange: (id: string) => void;
}> = ({ tabs, active, onChange }) => {
  const barRef = useRef<HTMLDivElement>(null);
  /* Sirf tab ginti nahi, label ki lambai bhi: lambe label wale 3 tab
     (jaise Exams) barabar hisso me dabkar count ko pill ke bahar
     dhakel dete the — ve scroll wale bante hain. */
  const few =
    tabs.length <= 3 &&
    tabs.reduce((n, t) => n + t.label.length + (typeof t.count === "number" ? 3 : 0), 0) <= 34;
  useEffect(() => {
    const bar = barRef.current;
    if (!bar || window.innerWidth >= 640) return;
    const el = bar.querySelector<HTMLElement>('[data-active="true"]');
    if (!el) return;
    bar.scrollTo({
      left: el.offsetLeft - bar.clientWidth / 2 + el.clientWidth / 2,
      behavior: "smooth",
    });
  }, [active]);
  return (
    <div
      ref={barRef}
      className="flex gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#0D1626] border border-slate-200/80 dark:border-[#1F2F47] max-w-full overflow-x-auto no-scrollbar sm:flex-wrap sm:overflow-visible"
    >
      {tabs.map((tab) => {
        const isActive = tab.id === active;
        return (
          <button
            key={tab.id}
            type="button"
            data-active={isActive}
            onClick={() => onChange(tab.id)}
            className={cn(
              "inline-flex items-center justify-center gap-1.5 px-3.5 py-1 min-h-[40px] sm:px-2.5 sm:py-1.5 sm:min-h-[44px] rounded-md text-xs font-medium whitespace-nowrap sm:whitespace-normal leading-snug text-center sm:w-auto sm:flex-1 transition-colors cursor-pointer tabular-nums",
              few ? "flex-1" : "shrink-0 sm:shrink",
              isActive
                ? "bg-white dark:bg-[#192842] text-navy-900 dark:text-white shadow-xs"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
            )}
          >
            <span>{tab.label}</span>
            {typeof tab.count === "number" && (
              <span
                className={cn(
                  "inline-flex shrink-0 items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full text-[10px] leading-none font-semibold",
                  isActive
                    ? "bg-slate-200/80 text-slate-700 dark:bg-white/15 dark:text-slate-100"
                    : "bg-slate-200/60 text-slate-500 dark:bg-white/10 dark:text-slate-400"
                )}
              >
                {tab.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
};

/* -------------------- Toast Context -------------------- */
interface ToastItem {
  id: number;
  message: string;
  tone?: "info" | "success" | "error";
  undoLabel?: string;
  onUndo?: () => void;
}

const ToastCtx = createContext<{
  toast: (message: string, opts?: Omit<ToastItem, "id" | "message">) => void;
}>({ toast: () => {} });

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { lang } = useI18n();
  const hi = lang === "hi";
  const [item, setItem] = useState<ToastItem | null>(null);

  const toast = useCallback(
    (message: string, opts?: Omit<ToastItem, "id" | "message">) => {
      const id = Date.now();
      setItem({ id, message, ...opts });
      setTimeout(() => {
        setItem((cur) => (cur?.id === id ? null : cur));
      }, opts?.onUndo ? 6000 : 3200);
    },
    []
  );

  return (
    <ToastCtx.Provider value={{ toast }}>
      {children}
      {item && (
        <div
          role="status"
          className={cn(
            "fixed bottom-20 lg:bottom-6 left-1/2 -translate-x-1/2 z-[60] w-[calc(100vw-1.5rem)] sm:w-auto max-w-[92vw] flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm font-medium shadow-lg no-print animate-fade-in",
            item.tone === "error"
              ? "bg-rose-900 text-white"
              : item.tone === "success"
                ? "bg-navy-900 text-white border border-gold-500/40"
                : "bg-slate-900 text-white"
          )}
        >
          <span className="min-w-0 flex-1 leading-snug">{item.message}</span>
          {item.onUndo && (
            <button
              type="button"
              onClick={() => {
                item.onUndo?.();
                setItem(null);
              }}
              className="px-2.5 py-1 rounded-md bg-gold-500 text-navy-950 text-xs font-semibold cursor-pointer hover:bg-gold-400 whitespace-nowrap"
            >
              {item.undoLabel || (hi ? "वापस लीजिए" : "Undo")}
            </button>
          )}
          <button
            type="button"
            onClick={() => setItem(null)}
            aria-label={hi ? "हटाइए" : "Dismiss"}
            className="text-slate-300 hover:text-white cursor-pointer"
          >
            <X size={15} />
          </button>
        </div>
      )}
    </ToastCtx.Provider>
  );
};

export const useToast = () => useContext(ToastCtx);
