import React, { useEffect, useState } from "react";
import { Download, WifiOff, Share, X } from "lucide-react";
import { useI18n } from "./i18n";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(standalone);
    setIsIOS(/iphone|ipad|ipod/.test(window.navigator.userAgent.toLowerCase()));

    const onPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === "accepted") {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return { isInstallable: !!deferredPrompt, isInstalled, isIOS, install };
}

export const PWAInstallButton: React.FC<{
  compact?: boolean;
  className?: string;
}> = ({ compact, className = "" }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOS, setShowIOS] = useState(false);
  const { t, lang } = useI18n();
  const hi = lang === "hi";
  // Website se "app install" karne par PWA banta hai, jisme SIM
  // se SMS bhejne ka bridge hi nahi hota — isliye Android par
  // asal APK utrega, jisse SMS Admin ke SIM se jata hai.
  const isAndroid =
    typeof navigator !== "undefined" &&
    /android/i.test(navigator.userAgent) &&
    !(window as unknown as { AndroidSms?: { sendSms?: unknown } }).AndroidSms?.sendSms;

  if (isInstalled && !isAndroid) return null;
  if (!isAndroid && !isInstallable && !isIOS) return null;

  return (
    <>
      <button
        type="button"
        onClick={() =>
          isAndroid
            ? (window.location.href =
                "/Tathagata-PSC-Academy-Manage.apk")
            : isInstallable
              ? install()
              : setShowIOS(true)
        }
        className={`flex items-center justify-center gap-2 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
          compact
            ? "p-2 text-slate-300 hover:bg-navy-800 hover:text-white"
            : "w-full px-3 py-2.5 bg-gold-500/15 text-gold-300 hover:bg-gold-500/25 border border-gold-500/30"
        } ${className}`}
        title={
          isAndroid
            ? hi
              ? "SMS वाला ऐप डाउनलोड कीजिए"
              : "Download the SMS app"
            : t("installApp")
        }
      >
        <Download size={15} className="shrink-0" />
        {!compact && (
          <span>
            {isAndroid
              ? hi
                ? "SMS वाला ऐप डाउनलोड कीजिए"
                : "Download the SMS app"
              : t("installApp")}
          </span>
        )}
      </button>

      {showIOS && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-navy-950/60 p-4"
          onClick={() => setShowIOS(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#101B2E] border border-slate-200 dark:border-[#1F2F47] p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                {hi ? "iPhone / iPad पर लगाइए" : "Install on iPhone / iPad"}
              </h3>
              <button
                type="button"
                onClick={() => setShowIOS(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed flex flex-col gap-2">
              <span className="flex items-center gap-2">
                <Share size={15} className="text-navy-700 dark:text-gold-400 shrink-0" />
                {hi ? "1. Safari में साझा करने के चिह्न पर दबाइए।" : "1. Tap the Share icon in Safari."}
              </span>
              <span>{hi ? "2. नीचे जाकर ‘होम स्क्रीन पर जोड़िए’ दबाइए।" : "2. Scroll down and tap Add to Home Screen."}</span>
            </p>
            <button
              type="button"
              onClick={() => setShowIOS(false)}
              className="mt-4 w-full min-h-[42px] rounded-lg bg-navy-900 text-white text-sm font-medium cursor-pointer"
            >
              {hi ? "समझ गया" : "Got it"}
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineBanner: React.FC = () => {
  const [online, setOnline] = useState(
    typeof navigator !== "undefined" ? navigator.onLine : true
  );
  const { t } = useI18n();

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);

  if (online) return null;

  return (
    <div className="bg-amber-600 text-white text-xs font-medium px-4 py-1.5 flex items-center justify-center gap-2 no-print">
      <WifiOff size={14} className="shrink-0" />
      <span>{t("offlineBanner")}</span>
    </div>
  );
};
