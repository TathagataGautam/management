import React, { useState } from "react";
import {
  ShieldCheck,
  Mail,
  Lock,
  Eye,
  EyeOff,
  ArrowLeft,
  CheckCircle2,
  AlertCircle,
  Phone,
  MapPin,
  Globe,
  Languages,
} from "lucide-react";
import { sb, getAuthRedirectUrl } from "../lib/supabase";
import { ACADEMY_INFO } from "../lib/utils";
import { useI18n } from "../lib/i18n";
import { Button, Field, Input } from "./ui/Primitives";

type Mode = "login" | "signup" | "forgot" | "resend" | "reset";

export const AuthView: React.FC<{
  initialMode?: Mode;
  pendingNotice?: string | null;
  onSuccess: () => void;
}> = ({ initialMode = "login", pendingNotice, onSuccess }) => {
  const { lang, toggleLang, t } = useI18n();
  const [mode, setMode] = useState<Mode>(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [showPwd, setShowPwd] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    const redirectTo = getAuthRedirectUrl();

    try {
      if (mode === "login") {
        const { error: err } = await sb.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (err) throw err;
        onSuccess();
      } else if (mode === "signup") {
        if (password.length < 6) {
          throw new Error("Password must be at least 6 characters.");
        }
        const { error: err } = await sb.auth.signUp({
          email: email.trim(),
          password,
          options: { emailRedirectTo: redirectTo },
        });
        if (err) throw err;
        setNotice(
          "Account created. If confirmation email is enabled, verify your inbox before signing in. The Admin links your registered email automatically."
        );
      } else if (mode === "forgot") {
        const { error: err } = await sb.auth.resetPasswordForEmail(
          email.trim(),
          { redirectTo }
        );
        if (err) throw err;
        setNotice(
          "If this email exists in the system, a password reset link has been sent. Please check your spam folder as well."
        );
      } else if (mode === "resend") {
        const { error: err } = await sb.auth.resend({
          type: "signup",
          email: email.trim(),
          options: { emailRedirectTo: redirectTo },
        });
        if (err) throw err;
        setNotice(
          "Confirmation link sent again. Please check your inbox and spam folder."
        );
      } else if (mode === "reset") {
        if (newPassword.length < 6) {
          throw new Error("New password must be at least 6 characters.");
        }
        const { error: err } = await sb.auth.updateUser({
          password: newPassword,
        });
        if (err) throw err;
        setNotice("Password updated successfully.");
        onSuccess();
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : `Request failed. Please try again or contact ${ACADEMY_INFO.phone}.`
      );
    } finally {
      setLoading(false);
    }
  };

  const titleMap: Record<Mode, string> = {
    login: t("signInTitle"),
    signup: "Create Staff Account",
    forgot: "Reset your password",
    resend: "Resend verification link",
    reset: "Set a new password",
  };

  const subMap: Record<Mode, string> = {
    login: t("signInSub"),
    signup: "Use the exact email address registered by the Academy Admin.",
    forgot: "We will email you a secure link to reset your password.",
    resend: "Enter your signup email to receive a new confirmation link.",
    reset: "Choose a strong new password for your account.",
  };

  return (
    <div className="min-h-dvh grid grid-cols-1 lg:grid-cols-12 bg-[#F4F6FA] dark:bg-[#09111E]">
      {/* Left Institutional Navy Brand Panel */}
      <aside className="lg:col-span-5 xl:col-span-5 bg-navy-900 text-white px-6 py-8 sm:px-10 lg:px-12 lg:py-12 flex flex-col justify-between relative overflow-hidden">
        <div
          aria-hidden="true"
          className="absolute -right-24 -top-24 w-72 h-72 rounded-full border border-gold-500/15"
        />
        <div
          aria-hidden="true"
          className="absolute -left-20 -bottom-24 w-64 h-64 rounded-full border border-white/5"
        />

        <div className="relative flex items-center gap-3.5">
          <img
            src={ACADEMY_INFO.defaultLogo}
            alt="Tathagata PSC Academy Logo"
            className="w-12 h-12 rounded-xl object-cover ring-2 ring-gold-500/50 bg-white shrink-0"
          />
          <div>
            <div className="font-display text-lg font-bold tracking-tight leading-tight">
              {lang === "hi" ? ACADEMY_INFO.nameHi : ACADEMY_INFO.nameEn}
            </div>
            <div className="text-xs text-gold-300/90 mt-0.5">{t("appSub")}</div>
          </div>
        </div>

        <div className="relative my-8 lg:my-0 max-w-md">
          <h1 className="font-display text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-white leading-tight [text-wrap:balance]">
            Structured administration for modern coaching &amp; library operations.
          </h1>
          <p className="mt-4 text-sm text-slate-300 leading-relaxed">
            Manage admissions, batch attendance, fee receipts, library seating, exams, payroll, and institutional accounts from one fast workspace built for desktop and mobile.
          </p>

          <div className="mt-7 grid grid-cols-3 gap-4 pt-6 border-t border-white/10">
            <div>
              <div className="font-display text-lg font-bold text-gold-400 tabular-nums">49</div>
              <div className="text-[11px] text-slate-400 mt-0.5">Live tables</div>
            </div>
            <div>
              <div className="font-display text-lg font-bold text-gold-400">EN / HI</div>
              <div className="text-[11px] text-slate-400 mt-0.5">Bilingual UI</div>
            </div>
            <div>
              <div className="font-display text-lg font-bold text-gold-400">RLS</div>
              <div className="text-[11px] text-slate-400 mt-0.5">Role secured</div>
            </div>
          </div>
        </div>

        <div className="relative hidden lg:flex flex-col gap-2 text-xs text-slate-400">
          <span className="flex items-center gap-2">
            <MapPin size={13} className="text-gold-400 shrink-0" />
            {ACADEMY_INFO.addressEn}
          </span>
          <div className="flex items-center gap-5">
            <span className="flex items-center gap-2 tabular-nums">
              <Phone size={13} className="text-gold-400 shrink-0" />
              {ACADEMY_INFO.phone}
            </span>
            <span className="flex items-center gap-2">
              <Globe size={13} className="text-gold-400 shrink-0" />
              {ACADEMY_INFO.website}
            </span>
          </div>
        </div>
      </aside>

      {/* Right Form Panel */}
      <main className="lg:col-span-7 xl:col-span-7 flex flex-col justify-between p-6 sm:p-10 lg:p-12">
        <div className="flex justify-end">
          <button
            type="button"
            onClick={toggleLang}
            className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-lg text-xs font-medium bg-white dark:bg-[#101B2E] border border-slate-200 dark:border-[#1F2F47] text-slate-700 dark:text-slate-200 hover:bg-slate-50 cursor-pointer"
          >
            <Languages size={14} />
            {lang === "en" ? "हिंदी" : "English"}
          </button>
        </div>

        <div className="w-full max-w-md mx-auto my-8">
          {mode !== "login" && mode !== "reset" && (
            <button
              type="button"
              onClick={() => {
                setMode("login");
                setError(null);
                setNotice(null);
              }}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-navy-900 dark:hover:text-white mb-4 cursor-pointer"
            >
              <ArrowLeft size={14} />
              Back to sign in
            </button>
          )}

          <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            {titleMap[mode]}
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1.5">
            {subMap[mode]}
          </p>

          {pendingNotice && (
            <div className="mt-4 p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 text-amber-900 dark:text-amber-200 text-xs flex items-start gap-2.5">
              <AlertCircle size={16} className="shrink-0 mt-0.5 text-amber-600" />
              <span>{pendingNotice}</span>
            </div>
          )}

          {error && (
            <div className="mt-4 p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-rose-800 dark:text-rose-200 text-xs flex items-start gap-2.5">
              <AlertCircle size={16} className="shrink-0 mt-0.5 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          {notice && (
            <div className="mt-4 p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/60 text-emerald-900 dark:text-emerald-200 text-xs flex items-start gap-2.5">
              <CheckCircle2 size={16} className="shrink-0 mt-0.5 text-emerald-600" />
              <span>{notice}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            {mode !== "reset" && (
              <Field label={t("email")} required>
                <div className="relative">
                  <Mail
                    size={16}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                  />
                  <Input
                    type="email"
                    required
                    autoComplete="email"
                    placeholder="name@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="pl-9"
                  />
                </div>
              </Field>
            )}

            {(mode === "login" || mode === "signup") && (
              <Field label={t("password")} required>
                <div className="relative">
                  <Lock
                    size={16}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                  />
                  <Input
                    type={showPwd ? "text" : "password"}
                    required
                    autoComplete={
                      mode === "login" ? "current-password" : "new-password"
                    }
                    placeholder="Enter password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="pl-9 pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPwd((v) => !v)}
                    aria-label="Toggle password visibility"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    {showPwd ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </Field>
            )}

            {mode === "reset" && (
              <Field label="New Password" required>
                <div className="relative">
                  <Lock
                    size={16}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                  />
                  <Input
                    type={showPwd ? "text" : "password"}
                    required
                    placeholder="At least 6 characters"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="pl-9 pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPwd((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 cursor-pointer"
                  >
                    {showPwd ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </Field>
            )}

            {mode === "login" && (
              <div className="flex items-center justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setMode("forgot");
                    setError(null);
                    setNotice(null);
                  }}
                  className="text-xs font-medium text-navy-700 dark:text-gold-400 hover:underline cursor-pointer"
                >
                  {t("forgotPassword")}
                </button>
              </div>
            )}

            <Button type="submit" size="lg" disabled={loading} className="w-full">
              {loading
                ? "Please wait..."
                : mode === "login"
                  ? t("signInBtn")
                  : mode === "signup"
                    ? t("createAccount")
                    : mode === "forgot"
                      ? t("sendResetLink")
                      : mode === "resend"
                        ? "Resend Link"
                        : "Update Password"}
            </Button>
          </form>

          {mode === "login" && (
            <div className="mt-6 pt-5 border-t border-slate-200 dark:border-[#1F2F47] flex flex-col gap-2.5 text-center">
              <button
                type="button"
                onClick={() => {
                  setMode("signup");
                  setError(null);
                  setNotice(null);
                }}
                className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-navy-900 dark:hover:text-white cursor-pointer"
              >
                {t("newAccount")}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("resend");
                  setError(null);
                  setNotice(null);
                }}
                className="text-xs text-slate-500 hover:text-navy-900 dark:hover:text-white cursor-pointer"
              >
                {t("resendLink")}
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 max-w-md w-full mx-auto lg:max-w-none">
          <span className="flex items-center gap-1.5">
            <ShieldCheck size={13} className="text-emerald-600" />
            Secured with Supabase Auth
          </span>
          <span className="tabular-nums">Helpline: {ACADEMY_INFO.phone}</span>
        </div>
      </main>
    </div>
  );
};
