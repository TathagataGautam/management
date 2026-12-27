import React, { Suspense, lazy, useEffect, useRef, useState, useCallback } from "react";
import { sb } from "./lib/supabase";
import { invalidateCache } from "./lib/cache";
import { I18nProvider } from "./lib/i18n";
import { ThemeProvider } from "./lib/theme";
import { ToastProvider, Card, TableSkeleton } from "./components/ui/Primitives";
import { AppDataProvider } from "./lib/appContext";
import { AppShell } from "./components/AppShell";
import { AuthView } from "./components/AuthView";
import type { AppRoute, Profile } from "./lib/types";
import { ACADEMY_INFO } from "./lib/utils";
import { startSmsRunner } from "./lib/smsBridge";

// Lazy-loaded view chunks for blazing-fast startup on mobile & GitHub Pages
const DashboardView = lazy(() => import("./views/DashboardView"));
const StudentsView = lazy(() => import("./views/StudentsView"));
const AttendanceView = lazy(() => import("./views/AttendanceView"));
const FeesView = lazy(() => import("./views/FeesView"));
const LibraryView = lazy(() => import("./views/LibraryView"));
const AcademicsView = lazy(() => import("./views/AcademicsView"));
const StaffView = lazy(() => import("./views/StaffView"));
const AccountsView = lazy(() => import("./views/AccountsView"));
const OperationsView = lazy(() => import("./views/OperationsView"));
const ReportsView = lazy(() => import("./views/ReportsView"));
const SettingsView = lazy(() => import("./views/SettingsView"));
const PortalView = lazy(() => import("./views/PortalView"));

const VALID_IDS: AppRoute["id"][] = [
  "dashboard",
  "students",
  "attendance",
  "fees",
  "library",
  "academics",
  "staff",
  "accounts",
  "operations",
  "reports",
  "settings",
];

function parseHashRoute(): AppRoute {
  const raw = window.location.hash.replace(/^#\/?/, "");
  const [id, sub] = raw.split("/");
  if (VALID_IDS.includes(id as AppRoute["id"])) {
    return { id: id as AppRoute["id"], sub };
  }
  return { id: "dashboard" };
}

function detectPortalToken(): string | null {
  const fromQuery = (q: string): string | null => {
    const s = q.replace(/^\?/, "").trim();
    if (!s) return null;
    // Naye token 10 akshar ke hain (sms_short_token), purane 32 ke.
    // Pehle yahan 16+ ki shart thi, isliye naya parent link token
    // pehchana hi nahi jata tha aur Login khul jata tha (27 Dec fix).
    if (!s.includes("=")) return /^[A-Za-z0-9_-]{8,64}$/.test(s) ? s : null;
    const params = new URLSearchParams(s);
    const named = params.get("token") || params.get("p");
    return named && /^[A-Za-z0-9_-]{8,64}$/.test(named) ? named : null;
  };
  // Aam link: /?token — kuchh phone/WhatsApp hash jod dete hain,
  // isliye #/?token aur #token bhi padho.
  const direct = fromQuery(window.location.search);
  if (direct) return direct;
  const hash = window.location.hash.replace(/^#\/?/, "");
  if (hash.includes("?")) return fromQuery(hash.slice(hash.indexOf("?")));
  // App ke apne route (#/students, #/settings/...) token nahi hain —
  // 8 akshar ki nayi shart me ye bhi aa jate, isliye pehle chhodo.
  if (VALID_IDS.includes(hash.split("/")[0] as AppRoute["id"])) return null;
  return fromQuery(hash);
}

const ViewLoader: React.FC = () => (
  <Card>
    <TableSkeleton rows={6} />
  </Card>
);

const AuthenticatedApp: React.FC<{
  profile: Profile;
  onSignOut: () => void;
}> = ({ profile, onSignOut }) => {
  const [route, setRoute] = useState<AppRoute>(() => parseHashRoute());

  const navigate = useCallback((next: AppRoute) => {
    setRoute(next);
    window.location.hash = next.sub ? `#/${next.id}/${next.sub}` : `#/${next.id}`;
    window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
  }, []);

  // Android app me khule hon to pending SMS SIM se apne aap jayen
  // (sirf Admin/Principal ke phone se; aam browser me kuchh nahi).
  useEffect(() => {
    if (profile.role !== "admin" && profile.role !== "principal") return;
    return startSmsRunner();
  }, [profile.role]);

  useEffect(() => {
    const onHash = () => setRoute(parseHashRoute());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const renderView = () => {
    switch (route.id) {
      case "students":
        return <StudentsView initialSub={route.sub} />;
      case "attendance":
        return <AttendanceView initialSub={route.sub} />;
      case "fees":
        return <FeesView initialSub={route.sub} />;
      case "library":
        return <LibraryView initialSub={route.sub} />;
      case "academics":
        return <AcademicsView initialSub={route.sub} />;
      case "staff":
        return <StaffView initialSub={route.sub} />;
      case "accounts":
        return <AccountsView initialSub={route.sub} />;
      case "operations":
        return <OperationsView initialSub={route.sub} />;
      case "reports":
        return <ReportsView initialSub={route.sub} />;
      case "settings":
        return <SettingsView initialSub={route.sub} />;
      default:
        return <DashboardView onNavigate={navigate} />;
    }
  };

  return (
    <AppDataProvider profile={profile}>
      <AppShell route={route} onNavigate={navigate} onSignOut={onSignOut}>
        <Suspense fallback={<ViewLoader />}>{renderView()}</Suspense>
      </AppShell>
    </AppDataProvider>
  );
};

export function App() {
  const portalToken = detectPortalToken();
  const [booting, setBooting] = useState(!portalToken);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [pendingNotice, setPendingNotice] = useState<string | null>(null);
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [mfaRequired, setMfaRequired] = useState(false);
  const loginLoggedRef = useRef<string | null>(null);

  const loadProfile = useCallback(async () => {
    const {
      data: { session },
    } = await sb.auth.getSession();
    if (!session?.user) {
      setProfile(null);
      setPendingNotice(null);
      setMfaRequired(false);
      setBooting(false);
      return;
    }

    // 2FA chalu khata: session milne par bhi code baki ho to
    // andar nahi — pehle AuthView ka code wala hissa.
    try {
      const { data: aal } =
        await sb.auth.mfa.getAuthenticatorAssuranceLevel();
      if (aal && aal.currentLevel === "aal1" && aal.nextLevel === "aal2") {
        setProfile(null);
        setMfaRequired(true);
        setBooting(false);
        return;
      }
    } catch {
      // MFA jaankari na mile to aam login rasta chale
    }
    setMfaRequired(false);

    let { data: prof } = await sb
      .from("profiles")
      .select("*")
      .eq("id", session.user.id)
      .maybeSingle();

    if (!prof || !prof.active) {
      try {
        await sb.rpc("claim_signup");
        const retry = await sb
          .from("profiles")
          .select("*")
          .eq("id", session.user.id)
          .maybeSingle();
        prof = retry.data;
      } catch {
        // ignore if RPC missing or pending approval
      }
    }

    if (!prof || !prof.active) {
      setProfile(null);
      setPendingNotice(
        `Your account (${session.user.email}) is awaiting Admin activation. Please contact ${ACADEMY_INFO.phone}.`
      );
      setBooting(false);
      return;
    }

    setProfile(prof as Profile);
    setPendingNotice(null);
    setBooting(false);

    // Login itihaas: har naye session par ek panti (Settings ->
    // Logins, sirf Admin dekhta hai). Table na ho to chup-chaap
    // chhod dijiye — login isse kabhi nahi rukega.
    const sessionKey = `${session.user.id}:${session.access_token.slice(-12)}`;
    if (loginLoggedRef.current !== sessionKey) {
      loginLoggedRef.current = sessionKey;
      const ua = navigator.userAgent || "";
      const device = /Android/i.test(ua)
        ? "Android"
        : /iPhone|iPad/i.test(ua)
          ? "iPhone/iPad"
          : /Windows/i.test(ua)
            ? "Windows"
            : /Mac/i.test(ua)
              ? "Mac"
              : "Web";
      void sb
        .from("login_history")
        .insert({
          profile_id: session.user.id,
          name: (prof as Profile).name || session.user.email || null,
          email: session.user.email || null,
          role: (prof as Profile).role || null,
          device,
        })
        .then(
          () => undefined,
          () => undefined
        );
    }
  }, []);

  useEffect(() => {
    if (portalToken) return;
    loadProfile();
    const {
      data: { subscription },
    } = sb.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") {
        setRecoveryMode(true);
        setBooting(false);
        return;
      }
      if (event === "SIGNED_IN" || event === "SIGNED_OUT" || event === "TOKEN_REFRESHED") {
        loadProfile();
      }
    });
    return () => subscription.unsubscribe();
  }, [loadProfile, portalToken]);

  const handleSignOut = async () => {
    invalidateCache();
    await sb.auth.signOut();
    setProfile(null);
    setMfaRequired(false);
    window.location.hash = "";
  };

  if (portalToken) {
    return (
      <ThemeProvider>
        <I18nProvider>
          <Suspense fallback={<div className="p-6"><ViewLoader /></div>}>
            <PortalView token={portalToken} />
          </Suspense>
        </I18nProvider>
      </ThemeProvider>
    );
  }

  return (
    <ThemeProvider>
      <I18nProvider>
        <ToastProvider>
          {booting ? (
            <div className="min-h-dvh bg-navy-900 flex flex-col items-center justify-center gap-4 text-white">
              <img
                src={ACADEMY_INFO.defaultLogo}
                alt={ACADEMY_INFO.nameEn}
                className="w-16 h-16 rounded-2xl object-cover ring-2 ring-gold-500/60 bg-white"
              />
              <div className="font-display text-lg font-bold tracking-tight">
                {ACADEMY_INFO.nameEn}
              </div>
              <div className="w-40 h-1 rounded-full bg-white/15 overflow-hidden">
                <div className="h-full w-1/2 bg-gold-500 rounded-full animate-pulse" />
              </div>
            </div>
          ) : recoveryMode ? (
            <AuthView
              initialMode="reset"
              onSuccess={() => {
                setRecoveryMode(false);
                loadProfile();
              }}
            />
          ) : mfaRequired ? (
            <AuthView
              initialMode="mfa"
              onSuccess={() => loadProfile()}
            />
          ) : !profile ? (
            <AuthView
              pendingNotice={pendingNotice}
              onSuccess={() => loadProfile()}
            />
          ) : profile.role === "student" ? (
            // Vidyarthi/abhibhavak login: admin shell nahi, seedha
            // apna portal (bhai-behen samet).
            <Suspense fallback={<div className="p-6"><ViewLoader /></div>}>
              <PortalView
                profile={profile}
                onSignOut={handleSignOut}
              />
            </Suspense>
          ) : (
            <AuthenticatedApp profile={profile} onSignOut={handleSignOut} />
          )}
        </ToastProvider>
      </I18nProvider>
    </ThemeProvider>
  );
}

export default App;
