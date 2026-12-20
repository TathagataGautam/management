import React, { useEffect, useState } from "react";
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
import { Button, Field, Input, Select } from "./ui/Primitives";

type Mode = "login" | "signup" | "forgot" | "resend" | "reset" | "mfa";

export const AuthView: React.FC<{
  initialMode?: Mode;
  pendingNotice?: string | null;
  onSuccess: () => void;
}> = ({ initialMode = "login", pendingNotice, onSuccess }) => {
  const { lang, toggleLang, t } = useI18n();
  const hi = lang === "hi";
  const [mode, setMode] = useState<Mode>(initialMode);
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [desiredRole, setDesiredRole] = useState<"teacher" | "staff" | "student">("teacher");
  const [password, setPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [showPwd, setShowPwd] = useState(false);
  const [loading, setLoading] = useState(false);
  const [mfaCode, setMfaCode] = useState("");
  const [mfaFactorId, setMfaFactorId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // 2FA chalu khate par password ke baad code manga jata hai.
  // currentLevel aal1 + nextLevel aal2 = code abhi baki hai.
  // MFA band khate par ye false deta hai, login aage badhta hai.
  const mfaChallengeNeeded = async (): Promise<boolean> => {
    try {
      const { data: aal, error: aalErr } =
        await sb.auth.mfa.getAuthenticatorAssuranceLevel();
      if (aalErr || !aal) return false;
      if (aal.currentLevel !== "aal1" || aal.nextLevel !== "aal2")
        return false;
      const { data: factors, error: fErr } = await sb.auth.mfa.listFactors();
      if (fErr) return false;
      const factor = (factors?.totp || []).find(
        (f) => f.status === "verified"
      );
      if (!factor) return false;
      setMfaFactorId(factor.id);
      setMfaCode("");
      setMode("mfa");
      return true;
    } catch {
      return false;
    }
  };

  // Session pehle se hai par code baki hai (App yahan bhejta hai)
  useEffect(() => {
    if (initialMode === "mfa") {
      mfaChallengeNeeded().then((needed) => {
        if (!needed) onSuccess();
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialMode]);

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
        // 2FA chalu ho to pehle code, phir andar
        if (await mfaChallengeNeeded()) return;
        onSuccess();
      } else if (mode === "mfa") {
        if (!mfaFactorId) {
          throw new Error(
            hi
              ? "कोड की जानकारी नहीं मिली। कृपया फिर लॉगिन कीजिए।"
              : "Code details were not found. Please sign in again."
          );
        }
        const { data: challenge, error: chErr } =
          await sb.auth.mfa.challenge({ factorId: mfaFactorId });
        if (chErr) throw chErr;
        const { error: err } = await sb.auth.mfa.verify({
          factorId: mfaFactorId,
          challengeId: challenge.id,
          code: mfaCode.trim(),
        });
        if (err) throw err;
        onSuccess();
      } else if (mode === "signup") {
        if (password.length < 6) {
          throw new Error(hi ? "पासवर्ड कम से कम 6 अक्षरों का होना चाहिए।" : "Password must be at least 6 characters.");
        }
        const { error: err } = await sb.auth.signUp({
          email: email.trim(),
          password,
          options: {
            emailRedirectTo: redirectTo,
            // Naam aur chuni bhoomika: database ka signup trigger
            // inhi se profile banata/jodta hai (desired_role).
            data: {
              name: fullName.trim(),
              desired_role: desiredRole,
            },
          },
        });
        if (err) throw err;
        setNotice(
          hi
            ? "खाता बन गया है। यदि पुष्टि ईमेल चालू है, तो साइन इन से पहले अपने ईमेल में पुष्टि कर लीजिए। आपका पंजीकृत ईमेल Admin अपने आप जोड़ देगा।"
            : "Account created. If confirmation email is enabled, verify your inbox before signing in. The Admin links your registered email automatically."
        );
      } else if (mode === "forgot") {
        const { error: err } = await sb.auth.resetPasswordForEmail(
          email.trim(),
          { redirectTo }
        );
        if (err) throw err;
        setNotice(
          hi
            ? "यदि यह ईमेल तंत्र में है, तो पासवर्ड बदलने का लिंक भेज दिया गया है। कृपया स्पैम फ़ोल्डर भी देख लीजिए।"
            : "If this email exists in the system, a password reset link has been sent. Please check your spam folder as well."
        );
      } else if (mode === "resend") {
        const { error: err } = await sb.auth.resend({
          type: "signup",
          email: email.trim(),
          options: { emailRedirectTo: redirectTo },
        });
        if (err) throw err;
        setNotice(
          hi
            ? "पुष्टि लिंक फिर भेज दिया गया है। कृपया अपना ईमेल और स्पैम फ़ोल्डर देख लीजिए।"
            : "Confirmation link sent again. Please check your inbox and spam folder."
        );
      } else if (mode === "reset") {
        if (newPassword.length < 6) {
          throw new Error(hi ? "नया पासवर्ड कम से कम 6 अक्षरों का होना चाहिए।" : "New password must be at least 6 characters.");
        }
        const { error: err } = await sb.auth.updateUser({
          password: newPassword,
        });
        if (err) throw err;
        setNotice(hi ? "पासवर्ड बदल दिया गया है।" : "Password updated successfully.");
        onSuccess();
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : hi
            ? `अनुरोध पूरा नहीं हो सका। कृपया फिर प्रयास कीजिए या ${ACADEMY_INFO.phone} पर संपर्क कीजिए।`
            : `Request failed. Please try again or contact ${ACADEMY_INFO.phone}.`
      );
    } finally {
      setLoading(false);
    }
  };

  const titleMap: Record<Mode, string> = {
    login: t("signInTitle"),
    signup: hi ? "नया खाता बनाइए" : "Create Account",
    forgot: hi ? "पासवर्ड बदलिए" : "Reset your password",
    resend: hi ? "पुष्टि लिंक फिर भेजिए" : "Resend verification link",
    reset: hi ? "नया पासवर्ड रखिए" : "Set a new password",
    mfa: hi ? "दो-चरणीय सुरक्षा कोड" : "Two-step security code",
  };

  const subMap: Record<Mode, string> = {
    login: t("signInSub"),
    signup: hi
      ? "अपना नाम और भूमिका चुनिए, और वही ईमेल पता डालिए जो अकादमी में दर्ज है। विद्यार्थी/अभिभावक के लिए वही ईमेल डालिए जो अकादमी ने विद्यार्थी के साथ दर्ज किया है।"
      : "Choose your name and role, and use the exact email address recorded at the academy. Students/parents: use the email the academy recorded with the student.",
    forgot: hi
      ? "पासवर्ड बदलने का सुरक्षित लिंक आपके ईमेल पर भेजा जाएगा।"
      : "We will email you a secure link to reset your password.",
    resend: hi
      ? "नया पुष्टि लिंक पाने के लिए अपना पंजीकृत ईमेल डालिए।"
      : "Enter your signup email to receive a new confirmation link.",
    reset: hi
      ? "अपने खाते के लिए मज़बूत नया पासवर्ड चुनिए।"
      : "Choose a strong new password for your account.",
    mfa: hi
      ? "Authenticator ऐप में दिख रहा 6 अंकों का कोड डालिए।"
      : "Enter the 6-digit code shown in your authenticator app.",
  };

  return (
    <div className="min-h-dvh grid grid-cols-1 lg:grid-cols-12 bg-[#F4F6FA] dark:bg-[#09111E]">
      {/* Left Institutional Navy Brand Panel */}
      <aside className="lg:col-span-5 xl:col-span-5 bg-navy-900 text-white px-5 py-5 sm:px-10 sm:py-8 lg:px-12 lg:py-12 flex flex-col justify-between relative overflow-hidden">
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
            alt={hi ? "तथागत PSC Academy का चिह्न" : "Tathagata PSC Academy Logo"}
            className="w-12 h-12 rounded-xl object-cover ring-2 ring-gold-500/50 bg-white shrink-0"
          />
          <div>
            <div className="font-display text-base sm:text-lg font-bold tracking-tight leading-tight">
              {lang === "hi" ? ACADEMY_INFO.nameHi : ACADEMY_INFO.nameEn}
            </div>
            <div className="text-xs text-gold-300/90 mt-0.5">{t("appSub")}</div>
          </div>
        </div>

        <div className="relative hidden sm:block my-8 lg:my-0 max-w-md">
          <h1 className="font-display text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-white leading-tight [text-wrap:balance]">
            {hi
              ? "कोचिंग और लाइब्रेरी का व्यवस्थित प्रबंधन।"
              : "Structured administration for modern coaching & library operations."}
          </h1>
          <p className="mt-4 text-sm text-slate-300 leading-relaxed">
            {hi
              ? "प्रवेश, बैच उपस्थिति, फीस रसीद, लाइब्रेरी सीट, परीक्षा, वेतन और हिसाब — सब एक ही तेज़ जगह से, कंप्यूटर और मोबाइल दोनों पर।"
              : "Manage admissions, batch attendance, fee receipts, library seating, exams, payroll, and institutional accounts from one fast workspace built for desktop and mobile."}
          </p>

          <div className="mt-7 grid grid-cols-3 gap-4 pt-6 border-t border-white/10">
            <div>
              <div className="font-display text-lg font-bold text-gold-400 tabular-nums">49</div>
              <div className="text-[11px] text-slate-400 mt-0.5">{hi ? "चालू तालिकाएँ" : "Live tables"}</div>
            </div>
            <div>
              <div className="font-display text-lg font-bold text-gold-400">EN / HI</div>
              <div className="text-[11px] text-slate-400 mt-0.5">{hi ? "दो भाषाएँ" : "Bilingual UI"}</div>
            </div>
            <div>
              <div className="font-display text-lg font-bold text-gold-400">RLS</div>
              <div className="text-[11px] text-slate-400 mt-0.5">{hi ? "भूमिका सुरक्षित" : "Role secured"}</div>
            </div>
          </div>
        </div>

        <div className="relative hidden lg:flex flex-col gap-2 text-xs text-slate-400">
          <span className="flex items-center gap-2">
            <MapPin size={13} className="text-gold-400 shrink-0" />
            {hi ? ACADEMY_INFO.addressHi : ACADEMY_INFO.addressEn}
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
      <main className="lg:col-span-7 xl:col-span-7 flex flex-col justify-between px-5 py-4 sm:p-10 lg:p-12 min-w-0">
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

        <div className="w-full max-w-md mx-auto my-5 sm:my-8 min-w-0">
          {mode !== "login" && mode !== "reset" && mode !== "mfa" && (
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
              {hi ? "साइन इन पर वापस जाइए" : "Back to sign in"}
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
            {mode === "signup" && (
              <>
                <Field label={hi ? "पूरा नाम" : "Full Name"} required>
                  <Input
                    required
                    autoComplete="name"
                    placeholder={hi ? "अपना पूरा नाम लिखिए" : "Enter your full name"}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                  />
                </Field>
                <Field label={hi ? "आप कौन हैं?" : "I am a"} required>
                  <Select
                    value={desiredRole}
                    onChange={(e) =>
                      setDesiredRole(
                        e.target.value as "teacher" | "staff" | "student"
                      )
                    }
                  >
                    <option value="teacher">{hi ? "शिक्षक" : "Teacher"}</option>
                    <option value="staff">{hi ? "स्टाफ" : "Staff"}</option>
                    <option value="student">
                      {hi ? "विद्यार्थी / अभिभावक" : "Student / Parent"}
                    </option>
                  </Select>
                </Field>
              </>
            )}
            {mode !== "reset" && mode !== "mfa" && (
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
                    placeholder={hi ? "पासवर्ड डालिए" : "Enter password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="pl-9 pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPwd((v) => !v)}
                    aria-label={hi ? "पासवर्ड दिखाइए या छिपाइए" : "Toggle password visibility"}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    {showPwd ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </Field>
            )}

            {mode === "reset" && (
              <Field label={hi ? "नया पासवर्ड" : "New Password"} required>
                <div className="relative">
                  <Lock
                    size={16}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                  />
                  <Input
                    type={showPwd ? "text" : "password"}
                    required
                    placeholder={hi ? "कम से कम 6 अक्षर" : "At least 6 characters"}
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

            {mode === "mfa" && (
              <Field
                label={hi ? "6 अंकों का कोड" : "6-digit code"}
                required
              >
                <div className="relative">
                  <ShieldCheck
                    size={16}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                  />
                  <Input
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    autoFocus
                    maxLength={6}
                    required
                    placeholder="123456"
                    value={mfaCode}
                    onChange={(e) =>
                      setMfaCode(e.target.value.replace(/\D/g, ""))
                    }
                    className="pl-9 font-mono tracking-[0.3em]"
                  />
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
                ? hi
                  ? "कृपया प्रतीक्षा कीजिए…"
                  : "Please wait..."
                : mode === "login"
                  ? t("signInBtn")
                  : mode === "signup"
                    ? t("createAccount")
                    : mode === "forgot"
                      ? t("sendResetLink")
                      : mode === "resend"
                        ? hi
                          ? "लिंक फिर भेजिए"
                          : "Resend Link"
                        : hi
                          ? "पासवर्ड बदलिए"
                          : "Update Password"}
            </Button>
          </form>

          {mode === "mfa" && (
            <div className="mt-6 pt-5 border-t border-slate-200 dark:border-[#1F2F47] text-center">
              <button
                type="button"
                onClick={async () => {
                  await sb.auth.signOut();
                  setMode("login");
                  setMfaCode("");
                  setMfaFactorId(null);
                  setError(null);
                  onSuccess();
                }}
                className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-navy-900 dark:hover:text-white cursor-pointer"
              >
                {hi
                  ? "कोड नहीं है? लॉग आउट करके वापस जाइए"
                  : "No code? Sign out and go back"}
              </button>
            </div>
          )}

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
            {hi ? "सुरक्षित लॉगिन व्यवस्था" : "Secured with Supabase Auth"}
          </span>
          <span className="tabular-nums">{hi ? "सहायता" : "Helpline"}: {ACADEMY_INFO.phone}</span>
        </div>
      </main>
    </div>
  );
};
