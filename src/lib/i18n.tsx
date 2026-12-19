import React, { createContext, useContext, useState, useEffect, useCallback } from "react";

export type Lang = "en" | "hi";

const DICT: Record<string, [string, string]> = {
  // Brand & Common
  appName: ["Tathagata PSC Academy", "तथागत PSC Academy"],
  appSub: ["Management Portal", "प्रबंधन पोर्टल"],
  searchPlaceholder: ["Search students, staff, or phone (Ctrl+K)", "विद्यार्थी, स्टाफ या मोबाइल खोजें (Ctrl+K)"],
  save: ["Save", "सहेजें"],
  saving: ["Saving...", "सहेज रहे हैं..."],
  cancel: ["Cancel", "रद्द करें"],
  close: ["Close", "बंद करें"],
  edit: ["Edit", "बदलें"],
  delete: ["Delete", "हटाएँ"],
  restore: ["Restore", "पुनर्स्थापित करें"],
  add: ["Add", "जोड़ें"],
  actions: ["Actions", "कार्रवाई"],
  filter: ["Filter", "छाँटें"],
  all: ["All", "सभी"],
  active: ["Active", "सक्रिय"],
  inactive: ["Inactive", "निष्क्रिय"],
  loading: ["Loading...", "लोड हो रहा है..."],
  retry: ["Retry", "पुनः प्रयास करें"],
  print: ["Print", "प्रिंट"],
  downloadCsv: ["Export CSV", "CSV डाउनलोड"],
  whatsapp: ["WhatsApp", "व्हाट्सएप"],
  call: ["Call", "कॉल"],
  undo: ["Undo", "वापस लें"],
  logout: ["Sign Out", "लॉग आउट"],
  installApp: ["Install App", "ऐप इंस्टॉल करें"],
  offlineBanner: ["You are offline — showing cached data where available.", "आप ऑफ़लाइन हैं — उपलब्ध सहेजा डेटा दिखाया जा रहा है।"],
  back: ["Back", "वापस"],
  yes: ["Yes", "हाँ"],
  no: ["No", "नहीं"],
  confirm: ["Confirm", "पुष्टि करें"],
  menu: ["Menu", "मेनू"],
  darkMode: ["Dark Mode", "डार्क मोड"],
  lightMode: ["Light Mode", "लाइट मोड"],
  today: ["Today", "आज"],
  month: ["Month", "माह"],
  status: ["Status", "स्थिति"],
  date: ["Date", "तिथि"],
  amount: ["Amount", "राशि"],
  total: ["Total", "कुल"],
  balance: ["Balance", "बकाया"],
  paid: ["Paid", "जमा"],
  pending: ["Pending", "बाकी"],
  partial: ["Partial", "आंशिक"],
  overdue: ["Overdue", "विलंबित"],
  present: ["Present", "उपस्थित"],
  absent: ["Absent", "अनुपस्थित"],
  leave: ["Leave", "अवकाश"],
  halfDay: ["Half Day", "आधा दिन"],
  notes: ["Notes", "टिप्पणी"],
  noData: ["No records found yet", "अभी कोई रिकॉर्ड नहीं मिला"],

  // Navigation Groups & Items
  navDashboard: ["Dashboard", "डैशबोर्ड"],
  navGroupCore: ["Academics & People", "अकादमी और सदस्य"],
  navGroupFinance: ["Fees & Accounts", "फीस और हिसाब"],
  navGroupCampus: ["Library & Campus", "लाइब्रेरी और परिसर"],
  navGroupAdmin: ["Administration", "प्रशासन"],

  navStudents: ["Students", "विद्यार्थी"],
  navBatches: ["Batches", "बैच"],
  navAttendance: ["Attendance", "उपस्थिति"],
  navAcademics: ["Exams & Timetable", "परीक्षा और समय-सारणी"],
  navFees: ["Fee Collection", "फीस संग्रह"],
  navAccounts: ["Income & Expenses", "आय और व्यय"],
  navLibrary: ["Library", "लाइब्रेरी"],
  navStaff: ["Staff & Payroll", "स्टाफ और वेतन"],
  navOperations: ["Enquiries & Notices", "पूछताछ और सूचनाएं"],
  navReports: ["Reports", "रिपोर्ट"],
  navSettings: ["Settings & Backup", "सेटिंग्स और बैकअप"],

  // Auth
  signInTitle: ["Sign in to your account", "अपने खाते में साइन इन करें"],
  signInSub: ["Enter your registered academy email and password.", "अपना पंजीकृत ईमेल और पासवर्ड दर्ज करें।"],
  email: ["Email Address", "ईमेल पता"],
  password: ["Password", "पासवर्ड"],
  signInBtn: ["Sign In", "साइन इन करें"],
  forgotPassword: ["Forgot password?", "पासवर्ड भूल गए?"],
  newAccount: ["New teacher or staff? Create account", "नए शिक्षक या स्टाफ? खाता बनाएं"],
  resendLink: ["Resend confirmation email", "पुष्टि ईमेल पुनः भेजें"],
  sendResetLink: ["Send Reset Link", "रीसेट लिंक भेजें"],
  createAccount: ["Create Account", "खाता बनाएं"],

  // Dashboard
  welcomeBack: ["Overview", "सारांश"],
  kpiStudents: ["Active Students", "सक्रिय विद्यार्थी"],
  kpiAttendance: ["Today's Attendance", "आज की उपस्थिति"],
  kpiFeesCollected: ["Fees Collected", "इस माह प्राप्त फीस"],
  kpiStaff: ["Active Staff", "सक्रिय स्टाफ"],
  pendingDues: ["pending dues", "बकाया फीस"],
  absentToday: ["absent today", "आज अनुपस्थित"],
  quickActions: ["Quick Actions", "त्वरित कार्य"],
  collectFee: ["Collect Fee", "फीस जमा करें"],
  markAttendance: ["Mark Attendance", "उपस्थिति लगाएं"],
  newStudent: ["New Student", "नया विद्यार्थी"],
  openLibrary: ["Library Desk", "लाइब्रेरी"],
  chartFeesTitle: ["Monthly Fee Collection", "मासिक फीस संग्रह"],
  chartFeesSub: ["Last 6 months received tuition", "पिछले 6 महीनों की प्राप्त फीस"],
  chartAttTitle: ["Attendance Trend", "उपस्थिति रुझान"],
  chartAttSub: ["Last 7 recorded days", "पिछले 7 दर्ज दिन"],
  batchCollection: ["Batch Fee Progress", "बैच-वार फीस प्रगति"],
  recentActivity: ["Recent Activity", "हाल की गतिविधि"],
  attentionNeeded: ["Needs Attention", "ध्यान देने योग्य"],
  upcomingBirthdays: ["Upcoming Birthdays", "आगामी जन्मदिन"],
  todaysClasses: ["Today's Schedule", "आज की कक्षाएं"],
};

interface I18nValue {
  lang: Lang;
  setLang: (l: Lang) => void;
  toggleLang: () => void;
  t: (key: string, fallback?: string) => string;
  tx: (en: string, hi: string) => string;
}

const I18nContext = createContext<I18nValue>({
  lang: "en",
  setLang: () => {},
  toggleLang: () => {},
  t: (k, f) => f || DICT[k]?.[0] || k,
  tx: (en) => en,
});

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [lang, setLangState] = useState<Lang>(() => {
    try {
      const saved = localStorage.getItem("tpa_lang");
      return saved === "hi" ? "hi" : "en";
    } catch {
      return "en";
    }
  });

  useEffect(() => {
    document.documentElement.lang = lang;
    try {
      localStorage.setItem("tpa_lang", lang);
    } catch {
      // ignore
    }
  }, [lang]);

  const setLang = useCallback((l: Lang) => setLangState(l), []);
  const toggleLang = useCallback(() => setLangState((prev) => (prev === "en" ? "hi" : "en")), []);

  const t = useCallback(
    (key: string, fallback?: string) => {
      const entry = DICT[key];
      if (!entry) return fallback || key;
      return lang === "hi" ? entry[1] : entry[0];
    },
    [lang]
  );

  const tx = useCallback((en: string, hi: string) => (lang === "hi" ? hi : en), [lang]);

  return (
    <I18nContext.Provider value={{ lang, setLang, toggleLang, t, tx }}>
      {children}
    </I18nContext.Provider>
  );
};

export const useI18n = () => useContext(I18nContext);
