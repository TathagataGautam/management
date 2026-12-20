import React, { useState, useEffect } from "react";
import {
  LayoutDashboard,
  GraduationCap,
  CalendarCheck,
  BookOpen,
  Wallet,
  ReceiptIndianRupee,
  Library,
  Users,
  Megaphone,
  BarChart3,
  Settings,
  Search,
  Menu,
  X,
  PanelLeftClose,
  PanelLeftOpen,
  LogOut,
  Moon,
  Sun,
  Languages,
  ChevronRight,
} from "lucide-react";
import { useI18n } from "../lib/i18n";
import { useTheme } from "../lib/theme";
import { useAppData } from "../lib/appContext";
import { OfflineBanner, PWAInstallButton } from "../lib/pwa";
import { ACADEMY_INFO, cn, initials } from "../lib/utils";
import type { AppRoute } from "../lib/types";
import { QuickSearchModal } from "./QuickSearchModal";
import { NotificationCentre } from "./NotificationCentre";

interface NavItem {
  id: AppRoute["id"];
  labelKey: string;
  icon: React.FC<{ size?: number; className?: string }>;
  visible: boolean;
}

interface NavGroup {
  labelKey: string;
  items: NavItem[];
}

export const AppShell: React.FC<{
  route: AppRoute;
  onNavigate: (route: AppRoute) => void;
  onSignOut: () => void;
  children: React.ReactNode;
}> = ({ route, onNavigate, onSignOut, children }) => {
  const { lang, toggleLang, t } = useI18n();
  const { theme, toggleTheme } = useTheme();
  const { profile, logoSrc, sessions, isAdmin, isManager, hasRight, coreError } = useAppData();

  const [collapsed, setCollapsed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);

  const canLibrary = hasRight("library_manage") || hasRight("library_attendance");
  const currentSession = sessions.find((s) => s.is_current) || sessions[0];

  const rawGroups: NavGroup[] = [
    {
      labelKey: "navGroupCore",
      items: [
        { id: "dashboard", labelKey: "navDashboard", icon: LayoutDashboard, visible: true },
        { id: "students", labelKey: "navStudents", icon: GraduationCap, visible: true },
        { id: "attendance", labelKey: "navAttendance", icon: CalendarCheck, visible: true },
        { id: "academics", labelKey: "navAcademics", icon: BookOpen, visible: true },
        {
          id: "reports",
          labelKey: "navReports",
          icon: BarChart3,
          visible: isManager || profile?.role === "teacher",
        },
      ],
    },
    {
      labelKey: "navGroupFinance",
      items: [
        { id: "fees", labelKey: "navFees", icon: Wallet, visible: isManager },
        { id: "accounts", labelKey: "navAccounts", icon: ReceiptIndianRupee, visible: isManager },
      ],
    },
    {
      labelKey: "navGroupCampus",
      items: [
        { id: "library", labelKey: "navLibrary", icon: Library, visible: canLibrary },
        { id: "staff", labelKey: "navStaff", icon: Users, visible: isManager },
        { id: "operations", labelKey: "navOperations", icon: Megaphone, visible: true },
      ],
    },
    {
      labelKey: "navGroupAdmin",
      items: [
        { id: "settings", labelKey: "navSettings", icon: Settings, visible: isAdmin || isManager },
      ],
    },
  ];
  const groups: NavGroup[] = rawGroups
    .map((g) => ({ ...g, items: g.items.filter((i) => i.visible) }))
    .filter((g) => g.items.length > 0);

  const allItems = groups.flatMap((g) => g.items);
  const activeItem = allItems.find((i) => i.id === route.id) || allItems[0];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const handleSelect = (id: AppRoute["id"]) => {
    onNavigate({ id });
    setDrawerOpen(false);
  };

  const bottomTabs: Array<{
    id: AppRoute["id"] | "__menu";
    label: string;
    icon: React.FC<{ size?: number; className?: string }>;
  }> = [
    { id: "dashboard", label: lang === "hi" ? "होम" : "Home", icon: LayoutDashboard },
    { id: "attendance", label: lang === "hi" ? "उपस्थिति" : "Attend.", icon: CalendarCheck },
    {
      id: isManager ? "fees" : "library",
      label:
        isManager || profile?.role === "teacher"
          ? lang === "hi"
            ? "फीस"
            : "Fees"
          : lang === "hi"
            ? "लाइब्रेरी"
            : "Library",
      icon: isManager || profile?.role === "teacher" ? Wallet : Library,
    },
    { id: "students", label: lang === "hi" ? "विद्यार्थी" : "Students", icon: GraduationCap },
    { id: "__menu", label: t("menu"), icon: Menu },
  ];

  const roleLabel =
    profile?.role === "admin"
      ? "Administrator"
      : profile?.role === "principal"
        ? "Principal"
        : profile?.role === "teacher"
          ? "Faculty"
          : "Staff";

  const renderSidebarNav = (isMobileDrawer = false) => (
    <div className="flex flex-col h-full bg-navy-900 dark:bg-[#071120] text-slate-200 select-none">
      {/* Brand Lockup */}
      <div
        className={cn(
          "h-16 px-4 flex items-center gap-3 border-b border-white/10 shrink-0",
          collapsed && !isMobileDrawer && "justify-center px-2"
        )}
      >
        <img
          src={logoSrc}
          alt={ACADEMY_INFO.nameEn}
          className="w-9 h-9 rounded-lg object-cover ring-1 ring-gold-500/60 bg-white shrink-0"
        />
        {(!collapsed || isMobileDrawer) && (
          <div className="min-w-0 flex-1">
            <div className="font-display text-sm font-bold text-white truncate leading-tight">
              {lang === "hi" ? ACADEMY_INFO.nameHi : ACADEMY_INFO.nameEn}
            </div>
            <div className="text-[11px] text-gold-400/90 truncate">
              {currentSession ? `Session ${currentSession.name}` : t("appSub")}
            </div>
          </div>
        )}
        {isMobileDrawer && (
          <button
            type="button"
            onClick={() => setDrawerOpen(false)}
            aria-label={lang === "hi" ? "सूची बंद कीजिए" : "Close navigation"}
            className="p-2 rounded-lg text-slate-300 hover:bg-white/10 cursor-pointer"
          >
            <X size={20} />
          </button>
        )}
      </div>

      {/* Navigation Groups */}
      <nav className="flex-1 overflow-y-auto px-2.5 py-4 space-y-5">
        {groups.map((group) => (
          <div key={group.labelKey}>
            {(!collapsed || isMobileDrawer) && (
              <div className="px-3 mb-1.5 text-[11px] font-medium text-slate-400">
                {t(group.labelKey)}
              </div>
            )}
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = route.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelect(item.id)}
                    title={collapsed && !isMobileDrawer ? t(item.labelKey) : undefined}
                    className={cn(
                      "w-full flex items-center gap-3 rounded-lg min-h-[42px] px-3 py-2 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap",
                      collapsed && !isMobileDrawer && "justify-center px-0",
                      active
                        ? "bg-navy-800 dark:bg-navy-900 text-gold-400"
                        : "text-slate-300 hover:bg-white/5 hover:text-white"
                    )}
                  >
                    <Icon
                      size={18}
                      className={cn(
                        "shrink-0",
                        active ? "text-gold-400" : "text-slate-400"
                      )}
                    />
                    {(!collapsed || isMobileDrawer) && (
                      <span className="truncate flex-1 text-left">
                        {t(item.labelKey)}
                      </span>
                    )}
                    {(!collapsed || isMobileDrawer) && active && (
                      <ChevronRight size={14} className="text-gold-400/80 shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Bottom Dock */}
      <div className="p-3 border-t border-white/10 space-y-2 shrink-0 safe-pb">
        <PWAInstallButton compact={collapsed && !isMobileDrawer} />
        <button
          type="button"
          onClick={onSignOut}
          title={collapsed && !isMobileDrawer ? t("logout") : undefined}
          className={cn(
            "w-full flex items-center gap-3 rounded-lg min-h-[40px] px-3 py-2 text-xs font-medium text-slate-300 hover:bg-white/5 hover:text-white transition-colors cursor-pointer",
            collapsed && !isMobileDrawer && "justify-center px-0"
          )}
        >
          <LogOut size={16} className="shrink-0 text-slate-400" />
          {(!collapsed || isMobileDrawer) && <span>{t("logout")}</span>}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh flex bg-[#F4F6FA] dark:bg-[#09111E] text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside
        className={cn(
          "hidden lg:block fixed inset-y-0 left-0 z-30 transition-[width] duration-200 no-print",
          collapsed ? "w-[72px]" : "w-64"
        )}
      >
        {renderSidebarNav(false)}
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {drawerOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-navy-950/60 backdrop-blur-[2px] animate-fade-in no-print"
          onClick={() => setDrawerOpen(false)}
        >
          <div
            className="w-[min(320px,88vw)] h-full shadow-2xl animate-drawer-in"
            onClick={(e) => e.stopPropagation()}
          >
            {renderSidebarNav(true)}
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div
        className={cn(
          "flex-1 flex flex-col min-w-0 transition-[padding] duration-200",
          collapsed ? "lg:pl-[72px]" : "lg:pl-64"
        )}
      >
        <OfflineBanner />

        {/* Compact Top Header (<= 56px on mobile, 64px on desktop) */}
        <header className="sticky top-0 z-20 min-h-[54px] lg:h-16 px-2.5 sm:px-6 bg-white/95 dark:bg-[#101B2E]/95 backdrop-blur-md border-b border-slate-200 dark:border-[#1F2F47] flex items-center justify-between gap-3 no-print safe-pt">
          <div className="flex items-center gap-1.5 sm:gap-3 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label={lang === "hi" ? "सूची खोलिए" : "Open menu"}
              className="lg:hidden min-h-[40px] min-w-[40px] rounded-lg flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Menu size={20} />
            </button>
            <button
              type="button"
              onClick={() => setCollapsed((c) => !c)}
              aria-label={lang === "hi" ? "पार्श्व सूची खोलिए या बंद कीजिए" : "Toggle sidebar"}
              className="hidden lg:flex min-h-[38px] min-w-[38px] rounded-lg items-center justify-center text-slate-500 hover:text-navy-900 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-800 cursor-pointer"
            >
              {collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
            </button>

            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-sm sm:text-base font-display font-semibold text-slate-900 dark:text-white truncate">
                <span className="hidden sm:inline text-slate-400 font-normal text-sm">
                  Academy /
                </span>
                <span className="truncate">{t(activeItem?.labelKey || "navDashboard")}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-0.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="hidden md:flex items-center gap-2 min-h-[36px] px-3 rounded-lg bg-slate-100 dark:bg-[#0D1626] border border-slate-200 dark:border-[#1F2F47] text-xs text-slate-500 dark:text-slate-400 hover:border-slate-300 cursor-pointer w-56 lg:w-64"
            >
              <Search size={14} className="shrink-0" />
              <span className="truncate flex-1 text-left">
                {lang === "hi"
                  ? "नाम, मोबाइल, रसीद खोजें…"
                  : "Search name, mobile, receipt…"}
              </span>
              <span className="font-mono text-[10px] text-slate-400">⌘K</span>
            </button>

            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label={lang === "hi" ? "खोजिए" : "Search"}
              className="md:hidden min-h-[40px] min-w-[40px] rounded-lg flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Search size={19} />
            </button>

            <NotificationCentre onNavigate={onNavigate} />

            <button
              type="button"
              onClick={toggleLang}
              aria-label={lang === "hi" ? "भाषा बदलिए" : "Switch language"}
              className="inline-flex items-center gap-1 min-h-[38px] px-2.5 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
            >
              <Languages size={15} />
              <span className="hidden sm:inline">{lang === "en" ? "हिंदी" : "EN"}</span>
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={lang === "hi" ? "रंग-रूप बदलिए" : "Toggle theme"}
              className="min-h-[38px] min-w-[38px] rounded-lg flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              {theme === "light" ? <Moon size={18} /> : <Sun size={18} />}
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setProfileMenuOpen((v) => !v)}
                className="flex items-center gap-2 pl-1.5 pr-2 py-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <span className="w-8 h-8 rounded-lg bg-navy-900 dark:bg-gold-500 text-gold-400 dark:text-navy-950 text-xs font-bold flex items-center justify-center shrink-0">
                  {initials(profile?.name)}
                </span>
                <span className="hidden sm:block text-left leading-tight">
                  <span className="block text-xs font-semibold text-slate-900 dark:text-white max-w-[110px] truncate">
                    {profile?.name}
                  </span>
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                    {roleLabel}
                  </span>
                </span>
              </button>

              {profileMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-30"
                    onClick={() => setProfileMenuOpen(false)}
                  />
                  <div className="absolute right-0 mt-1.5 w-52 rounded-xl bg-white dark:bg-[#101B2E] border border-slate-200 dark:border-[#1F2F47] shadow-xl py-1.5 z-40">
                    <div className="px-3.5 py-2 border-b border-slate-100 dark:border-[#1F2F47]">
                      <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                        {profile?.name}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">
                        {profile?.email || roleLabel}
                      </div>
                    </div>
                    {isManager && (
                      <button
                        type="button"
                        onClick={() => {
                          setProfileMenuOpen(false);
                          handleSelect("settings");
                        }}
                        className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Settings size={14} />
                        {t("navSettings")}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        onSignOut();
                      }}
                      className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                    >
                      <LogOut size={14} />
                      {t("logout")}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        {/* Scrollable Workspace Content */}
        <main className="flex-1 w-full min-w-0 max-w-[1400px] mx-auto px-3 sm:px-6 py-3.5 sm:py-6 pb-24 lg:pb-8">
          {coreError && (
            <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200">
              {lang === "hi"
                ? "जानकारी ताज़ा नहीं हो सकी — पुरानी जानकारी दिख रही है। कृपया पृष्ठ फिर खोलिए।"
                : "Data could not be refreshed — older data is being shown. Please reload the page."}
            </div>
          )}
          {children}
        </main>

        {/* Mobile Fixed Bottom Tab Bar (<= 60px + safe area) */}
        <nav
          aria-label={lang === "hi" ? "मुख्य सूची" : "Primary mobile navigation"}
          className="lg:hidden fixed bottom-0 left-0 right-0 z-30 min-h-[62px] bg-white/95 dark:bg-[#101B2E]/95 backdrop-blur-md border-t border-slate-200 dark:border-[#1F2F47] grid grid-cols-5 items-center safe-pb no-print"
        >
          {bottomTabs.map((tab) => {
            const Icon = tab.icon;
            const active = tab.id !== "__menu" && route.id === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() =>
                  tab.id === "__menu"
                    ? setDrawerOpen(true)
                    : handleSelect(tab.id)
                }
                className={cn(
                  "flex flex-col items-center justify-center gap-0.5 h-full min-h-[52px] min-w-0 px-0.5 cursor-pointer transition-colors",
                  active
                    ? "text-navy-900 dark:text-gold-400"
                    : "text-slate-500 dark:text-slate-400"
                )}
              >
                <Icon
                  size={20}
                  className={cn(active && "text-gold-600 dark:text-gold-400")}
                />
                <span className="text-[10px] font-medium leading-tight tracking-tight max-w-full truncate">
                  {tab.label}
                </span>
              </button>
            );
          })}
        </nav>
      </div>

      <QuickSearchModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        onNavigate={onNavigate}
      />
    </div>
  );
};
