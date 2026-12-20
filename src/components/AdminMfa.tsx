import React, { useCallback, useEffect, useState } from "react";
import { ShieldCheck, ShieldOff, Copy, KeyRound, TriangleAlert } from "lucide-react";
import { sb } from "../lib/supabase";
import { useAppData } from "../lib/appContext";
import { useI18n } from "../lib/i18n";
import {
  Button,
  Card,
  Field,
  Input,
  SectionHeader,
  StatusText,
  useToast,
} from "./ui/Primitives";

// Admin 2FA (Supabase MFA TOTP) — sirf Admin apne khate ke liye.
// Enroll: QR/secret authenticator app me jodiye, phir 6-ank ka
// code dal kar pushti kijiye. Uske baad har login par password ke
// baad code manga jayega (AuthView + App dono par rok hai).
// Supabase project me MFA (TOTP) chalu hona chahiye:
// Dashboard → Authentication → Multi-Factor Auth.

interface TotpFactor {
  id: string;
  friendly_name?: string;
  factor_type: string;
  status: string;
  created_at?: string;
}

interface EnrollData {
  factorId: string;
  qrCode: string;
  secret: string;
}

export const AdminMfa: React.FC = () => {
  const { isAdmin, profile } = useAppData();
  const { lang } = useI18n();
  const hi = lang === "hi";
  const { toast } = useToast();
  const [factors, setFactors] = useState<TotpFactor[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [enroll, setEnroll] = useState<EnrollData | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [removeConfirmId, setRemoveConfirmId] = useState<string | null>(null);

  const loadFactors = useCallback(async () => {
    const { data, error } = await sb.auth.mfa.listFactors();
    if (error) {
      setLoadError(error.message);
    } else {
      setLoadError(null);
      setFactors(
        ((data?.totp || []) as TotpFactor[]).filter(
          (f) => f.factor_type === "totp"
        )
      );
    }
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (isAdmin) loadFactors();
  }, [isAdmin, loadFactors]);

  if (!isAdmin) return null;

  const verified = factors.filter((f) => f.status === "verified");

  const startEnroll = async () => {
    setBusy(true);
    try {
      // Aadha-adhoora purana enroll pada ho to pehle use hatayein,
      // warna Supabase dusra factor banane se rok sakta hai.
      for (const f of factors.filter((x) => x.status !== "verified")) {
        await sb.auth.mfa.unenroll({ factorId: f.id });
      }
      const { data, error } = await sb.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: hi ? "तथागत PSC Academy Admin" : "Tathagata PSC Academy Admin",
      });
      if (error) throw error;
      setEnroll({
        factorId: data.id,
        qrCode: data.totp.qr_code,
        secret: data.totp.secret,
      });
      setCode("");
    } catch (err) {
      toast(
        (hi
          ? "2FA शुरू नहीं हो सका: "
          : "Could not start 2FA setup: ") +
          (err instanceof Error ? err.message : String(err)) +
          (hi
            ? " — Supabase में MFA (TOTP) चालू है या नहीं, यह देख लीजिए।"
            : " — please check that MFA (TOTP) is enabled in Supabase."),
        { tone: "error" }
      );
    } finally {
      setBusy(false);
    }
  };

  const confirmEnroll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!enroll || code.trim().length < 6) return;
    setBusy(true);
    try {
      const { data: challenge, error: chErr } = await sb.auth.mfa.challenge({
        factorId: enroll.factorId,
      });
      if (chErr) throw chErr;
      const { error } = await sb.auth.mfa.verify({
        factorId: enroll.factorId,
        challengeId: challenge.id,
        code: code.trim(),
      });
      if (error) throw error;
      setEnroll(null);
      setCode("");
      await loadFactors();
      toast(
        hi
          ? "दो-चरणीय सुरक्षा चालू हो गई है। अब हर लॉगिन पर कोड लगेगा।"
          : "Two-step security is on. A code will be asked at every login.",
        { tone: "success" }
      );
    } catch (err) {
      toast(
        (hi ? "कोड सही नहीं है: " : "The code did not match: ") +
          (err instanceof Error ? err.message : String(err)),
        { tone: "error" }
      );
    } finally {
      setBusy(false);
    }
  };

  const cancelEnroll = async () => {
    if (enroll) {
      // Aadha enroll chhodne par factor hata dijiye, taaki
      // bina pushti wala factor khate par na pada rahe.
      await sb.auth.mfa.unenroll({ factorId: enroll.factorId });
    }
    setEnroll(null);
    setCode("");
    await loadFactors();
  };

  const removeFactor = async (factorId: string) => {
    setBusy(true);
    try {
      const { error } = await sb.auth.mfa.unenroll({ factorId });
      if (error) throw error;
      setRemoveConfirmId(null);
      await loadFactors();
      toast(
        hi
          ? "दो-चरणीय सुरक्षा बंद कर दी गई है।"
          : "Two-step security has been turned off.",
        { tone: "success" }
      );
    } catch (err) {
      toast(
        (hi ? "बंद नहीं हो सका: " : "Could not turn it off: ") +
          (err instanceof Error ? err.message : String(err)) +
          (hi
            ? " — पहले कोड डालकर लॉगिन कीजिए, फिर बंद कीजिए।"
            : " — please log in with the code first, then turn it off."),
        { tone: "error" }
      );
    } finally {
      setBusy(false);
    }
  };

  const copySecret = async () => {
    if (!enroll) return;
    try {
      await navigator.clipboard.writeText(enroll.secret);
      toast(hi ? "गुप्त कुंजी कॉपी हो गई है।" : "Secret key copied.", {
        tone: "success",
      });
    } catch {
      toast(
        hi
          ? "कॉपी नहीं हो सकी — कुंजी देखकर लिख लीजिए।"
          : "Could not copy — please note the key down.",
        { tone: "error" }
      );
    }
  };

  return (
    <Card>
      <SectionHeader
        title={
          hi
            ? "Admin दो-चरणीय सुरक्षा (2FA)"
            : "Admin Two-Step Security (2FA)"
        }
        subtitle={
          hi
            ? `यह केवल आपके Admin खाते (${profile?.email || ""}) के लिए है। चालू होने पर पासवर्ड के बाद Authenticator ऐप का 6 अंकों का कोड भी लगेगा।`
            : `This is only for your Admin account (${profile?.email || ""}). When it is on, a 6-digit code from your authenticator app will be asked after the password.`
        }
      />

      {loadError && (
        <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-rose-800 dark:text-rose-200 text-xs flex items-start gap-2.5 mb-4">
          <TriangleAlert size={16} className="shrink-0 mt-0.5" />
          <span>
            {hi
              ? `2FA की स्थिति नहीं देखी जा सकी: ${loadError} — Supabase में MFA (TOTP) चालू कीजिए (Authentication → Multi-Factor Auth)।`
              : `Could not read the 2FA status: ${loadError} — please enable MFA (TOTP) in Supabase (Authentication → Multi-Factor Auth).`}
          </span>
        </div>
      )}

      {!loaded ? (
        <p className="text-sm text-slate-500">
          {hi ? "देख रहे हैं…" : "Checking…"}
        </p>
      ) : enroll ? (
        <form onSubmit={confirmEnroll} className="space-y-4">
          <ol className="text-sm text-slate-700 dark:text-slate-200 space-y-1.5 list-decimal pl-5 leading-relaxed">
            <li>
              {hi
                ? "फ़ोन में Google Authenticator (या कोई Authenticator ऐप) खोलिए।"
                : "Open Google Authenticator (or any authenticator app) on your phone."}
            </li>
            <li>
              {hi
                ? "नीचे दिया QR कोड स्कैन कीजिए। स्कैन न हो तो गुप्त कुंजी हाथ से डालिए।"
                : "Scan the QR code below. If scanning fails, type the secret key by hand."}
            </li>
            <li>
              {hi
                ? "ऐप में दिख रहा 6 अंकों का कोड यहाँ डालकर चालू कीजिए।"
                : "Enter the 6-digit code shown in the app here to turn it on."}
            </li>
          </ol>
          <div className="flex flex-col sm:flex-row gap-4 sm:items-start">
            <img
              src={enroll.qrCode}
              alt={hi ? "2FA QR कोड" : "2FA QR code"}
              className="w-44 h-44 aspect-square object-contain rounded-xl border border-slate-200 bg-white p-2 shrink-0"
            />
            <div className="space-y-3 min-w-0">
              <div>
                <div className="text-xs font-medium text-slate-500 mb-1">
                  {hi ? "गुप्त कुंजी (हाथ से डालने के लिए)" : "Secret key (for typing by hand)"}
                </div>
                <div className="flex items-center gap-2">
                  <code className="text-xs font-mono break-all bg-slate-100 dark:bg-[#1A2940] rounded-lg px-2.5 py-2">
                    {enroll.secret}
                  </code>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={copySecret}
                  >
                    <Copy size={13} /> {hi ? "कॉपी" : "Copy"}
                  </Button>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
                  {hi
                    ? "यह कुंजी किसी को न दीजिए। फ़ोन बदलने पर यही काम आएगी, इसलिए सुरक्षित जगह लिखकर रखिए।"
                    : "Do not share this key with anyone. Keep it written down safely — it helps when you change phones."}
                </p>
              </div>
              <Field
                label={hi ? "6 अंकों का कोड" : "6-digit code"}
                required
              >
                <Input
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  required
                  value={code}
                  onChange={(e) =>
                    setCode(e.target.value.replace(/\D/g, ""))
                  }
                  placeholder="123456"
                  className="font-mono tracking-[0.3em] max-w-[180px]"
                />
              </Field>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy || code.length < 6}>
              <ShieldCheck size={15} />{" "}
              {busy
                ? hi
                  ? "जाँच रहे हैं…"
                  : "Checking…"
                : hi
                  ? "कोड जाँचकर चालू कीजिए"
                  : "Verify code and turn on"}
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={cancelEnroll}
            >
              {hi ? "रद्द कीजिए" : "Cancel"}
            </Button>
          </div>
        </form>
      ) : verified.length > 0 ? (
        <div className="space-y-3">
          {verified.map((f) => (
            <div
              key={f.id}
              className="flex flex-wrap items-center justify-between gap-3 py-1"
            >
              <div className="flex items-center gap-2.5">
                <ShieldCheck size={18} className="text-emerald-600" />
                <div>
                  <div className="text-sm font-medium text-slate-900 dark:text-white">
                    {f.friendly_name ||
                      (hi ? "Authenticator ऐप" : "Authenticator app")}
                  </div>
                  <StatusText tone="success">
                    {hi ? "चालू है" : "On"}
                  </StatusText>
                </div>
              </div>
              {removeConfirmId === f.id ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-slate-600 dark:text-slate-300">
                    {hi
                      ? "निश्चित हैं? फिर केवल पासवर्ड से लॉगिन होगा।"
                      : "Are you sure? Login will then need only the password."}
                  </span>
                  <Button
                    size="sm"
                    variant="danger"
                    disabled={busy}
                    onClick={() => removeFactor(f.id)}
                  >
                    <ShieldOff size={13} />{" "}
                    {hi ? "हाँ, बंद कीजिए" : "Yes, turn off"}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => setRemoveConfirmId(null)}
                  >
                    {hi ? "रहने दीजिए" : "Keep it"}
                  </Button>
                </div>
              ) : (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => setRemoveConfirmId(f.id)}
                >
                  <ShieldOff size={13} />{" "}
                  {hi ? "बंद कीजिए" : "Turn off"}
                </Button>
              )}
            </div>
          ))}
          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
            {hi
              ? "फ़ोन खो जाए तो Authenticator की गुप्त कुंजी से नया फ़ोन जोड़िए, या Supabase से factor हटाइए।"
              : "If you lose your phone, add a new phone with the secret key, or remove the factor from Supabase."}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            {hi
              ? "अभी दो-चरणीय सुरक्षा बंद है — केवल पासवर्ड से लॉगिन होता है। चालू करने पर पासवर्ड चोरी हो जाने पर भी कोई अंदर नहीं आ सकेगा।"
              : "Two-step security is off — login needs only the password. Turning it on keeps others out even if the password leaks."}
          </p>
          <Button disabled={busy} onClick={startEnroll}>
            <KeyRound size={15} />{" "}
            {busy
              ? hi
                ? "शुरू कर रहे हैं…"
                : "Starting…"
              : hi
                ? "2FA चालू कीजिए"
                : "Turn on 2FA"}
          </Button>
        </div>
      )}
    </Card>
  );
};
