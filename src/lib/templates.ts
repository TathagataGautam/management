import {
  ACADEMY_INFO,
  DEFAULT_ADMISSION_TERMS_EN,
  DEFAULT_JOINING_TERMS_EN,
  formatDate,
  formatMonthLabel,
} from "./utils";

/*
 * Saare badle ja sakne wale template ek jagah.
 *
 * Settings -> Templates me sirf Admin inhe badalta hai. Value
 * app_settings me rehti hai; khali / na mili ho to neeche wala tay
 * sandesh chalta hai. Purani kunji (birthday_sms_template,
 * absent_sms_template, sms_tpl_absent, admission_terms,
 * joining_terms) bhi padhi jati hai, taaki pehle se save kiya
 * sandesh na khoye.
 *
 * Jagah-dharak (placeholder) {name} jaise likhe jate hain. SMS me
 * naam pehla naam hota hai (janmadin me poora naam), rakam bina
 * comma ke (₹1500), link kabhi kata nahi jata.
 */

export type TemplateCategory =
  | "sms_student"
  | "sms_library_salary"
  | "whatsapp"
  | "documents"
  | "terms";

export interface TemplateDef {
  id: string;
  /** app_settings ki mukhya kunji */
  key: string;
  /** purani kunji — save karte samay inme bhi wahi value jayegi */
  aliases?: string[];
  category: TemplateCategory;
  labelEn: string;
  labelHi: string;
  descEn: string;
  descHi: string;
  defaultValue: string;
  /** jhalak ke liye namuna value */
  sample: Record<string, string>;
  rows?: number;
  /** SMS hai to akshar ginati dikhegi aur 70 me samane ki koshish hogi */
  sms?: boolean;
  /** ye jagah-dharak na ho to chetaavni dikhegi */
  requiredTokens?: string[];
}

export const TEMPLATE_CATEGORIES: Array<{
  id: TemplateCategory;
  labelEn: string;
  labelHi: string;
}> = [
  { id: "sms_student", labelEn: "SMS — Student & Fees", labelHi: "SMS — विद्यार्थी और फीस" },
  {
    id: "sms_library_salary",
    labelEn: "SMS — Library & Salary",
    labelHi: "SMS — लाइब्रेरी और वेतन",
  },
  { id: "whatsapp", labelEn: "WhatsApp Messages", labelHi: "WhatsApp संदेश" },
  {
    id: "documents",
    labelEn: "Letters & Receipts",
    labelHi: "पत्र और रसीद",
  },
  { id: "terms", labelEn: "Terms", labelHi: "नियम और शर्तें" },
];

/** Pravesh-patra ki sharten — hamesha Hindi Devanagari. */
export const ADMISSION_TERMS_HI = [
  "फीस हर महीने की 7 तारीख़ तक जमा करनी होगी; उसके बाद ₹100 विलंब शुल्क लगेगा।",
  "बीच महीने में प्रवेश हो या विद्यार्थी बीच महीने में छोड़े, उस महीने की फीस दिन के हिसाब से लगेगी — पूरे महीने की नहीं।",
  "विद्यार्थी कुछ दिन न आए तो उन दिनों की फीस वापस नहीं होगी; लंबे समय के लिए बंद करना हो तो पहले अकादमी में बताएँ, तभी बंद दिनों की फीस नहीं लगेगी।",
  "बैच और कक्षा का समय अकादमी तय करेगी; समय बदले तो पहले बता दिया जाएगा।",
  "किताब, कॉपी और अपना सामान विद्यार्थी को साथ लाना होगा; अकादमी का सामान ख़राब हो तो उसकी भरपाई करनी होगी।",
  "विद्यार्थी का मोबाइल नंबर या पता बदले तो अकादमी में तुरंत बताएँ, ताकि फीस और ज़रूरी सूचना मिलती रहे।",
  "प्रवेश छोड़ना हो तो पहले अकादमी में बताएँ और बाकी फीस जमा करके जाएँ।",
];

/** Niyukti patra ki sharten (Hindi) — naram shabdon me. */
export const JOINING_TERMS_HI = [
  "कक्षा शुरू होने से थोड़ा पहले आ जाइए, ताकि पढ़ाई समय पर शुरू हो सके।",
  "अपने बैच की उपस्थिति रोज़ लगाइए और फीस के हिसाब में सहयोग कीजिए।",
  "छुट्टी चाहिए हो तो पहले बता दीजिए, ताकि उस दिन की व्यवस्था हो सके।",
  "विद्यार्थियों और अभिभावकों की जानकारी अकादमी के अंदर ही रखिए।",
  "अकादमी की किताबों, सामान और जगह का ध्यान रखिए।",
  "काम छोड़ना हो तो कम से कम 15 दिन पहले बता दीजिए, ताकि कक्षाएँ चलती रहें।",
  "वेतन हर महीने समय पर मिलेगा; कोई अग्रिम लिया हो तो वह अपने आप समायोजित हो जाएगा।",
];

const S = {
  name: "आरव",
  naam: "आरव कुमार",
  first_name: "आरव",
  batch: "Navodaya 2028",
  class_name: "कक्षा 5",
  admission_no: "101-26",
  fee: "₹1500",
  amount: "₹1500",
  due: "₹1500",
  balance: "₹500",
  month: "दिस॰ 2026",
  date: "20 दिस॰ 2026",
  due_date: "25 दिस॰ 2026",
  receipt_no: "TPA-2026-1234",
  link: "management.tathagatapsc.in/?aB3xY9kLm2",
  academy: ACADEMY_INFO.nameHi,
  phone: ACADEMY_INFO.phoneRaw,
  website: ACADEMY_INFO.website,
  days: "5",
  rank: "1",
  marks: "92",
  percent: "92",
  test: "गणित टेस्ट",
  book: "गणित भाग 1",
  fine: "₹25",
  seat: "12",
  post: "शिक्षक",
  from_date: "25 दिस॰ 2026",
  to_date: "27 दिस॰ 2026",
  time: "सुबह 8 बजे",
  kind: "अच्छा व्यवहार",
  note: "गृहकार्य समय पर पूरा किया",
  joining_date: "20 दिस॰ 2026",
  salary: "₹10000",
  type: "योग्यता प्रमाण-पत्र",
};

const SE = {
  ...S,
  name: "Aarav Kumar",
  naam: "Aarav Kumar",
  first_name: "Aarav",
  class_name: "Class 5",
  month: "Dec 2026",
  date: "20 Dec 2026",
  due_date: "25 Dec 2026",
  academy: ACADEMY_INFO.nameEn,
  post: "Teacher",
  joining_date: "20 Dec 2026",
  type: "Merit Certificate",
};

type DefInput = Omit<TemplateDef, "sample"> & {
  sample?: Record<string, string>;
};

const def = (d: DefInput): TemplateDef => ({
  sample: S,
  rows: 3,
  ...d,
});

export const TEMPLATE_DEFS: TemplateDef[] = [
  /* ---------------- SMS: vidyarthi / fees ---------------- */
  def({
    id: "admission_sms",
    key: "admission_sms_template",
    aliases: ["sms_tpl_admission"],
    category: "sms_student",
    labelEn: "Admission SMS",
    labelHi: "प्रवेश SMS",
    descEn: "Sent to the parent when a new student is admitted.",
    descHi: "नया प्रवेश होते ही अभिभावक को जाता है।",
    defaultValue: "नमस्ते, {name} का प्रवेश {academy} में हो गया है। फीस {fee}/माह।",
    sms: true,
    requiredTokens: ["name"],
  }),
  def({
    id: "fees_paid_sms",
    key: "fees_paid_sms_template",
    aliases: ["sms_tpl_fees_paid"],
    category: "sms_student",
    labelEn: "Fees Paid SMS",
    labelHi: "फीस जमा SMS",
    descEn: "Sent when fees are collected in full.",
    descHi: "फीस पूरी जमा होने पर जाता है।",
    defaultValue: "धन्यवाद! {name} की {month} फीस {amount} जमा हो गई है। -तथागत",
    sms: true,
    requiredTokens: ["name", "amount"],
  }),
  def({
    id: "fees_partial_sms",
    key: "fees_partial_sms_template",
    aliases: ["sms_tpl_fees_partial"],
    category: "sms_student",
    labelEn: "Fees Partly Paid SMS",
    labelHi: "फीस आंशिक जमा SMS",
    descEn: "Sent when part of the fees is collected and some balance remains.",
    descHi: "फीस का कुछ हिस्सा जमा हो और बाकी रहे तो जाता है।",
    defaultValue: "धन्यवाद! {name} की फीस {amount} जमा हुई, {balance} बाकी है। -तथागत",
    sms: true,
    requiredTokens: ["name", "amount", "balance"],
  }),
  def({
    id: "fees_reminder_sms",
    key: "fees_reminder_sms_template",
    aliases: ["sms_tpl_fees_reminder"],
    category: "sms_student",
    labelEn: "Fees Reminder SMS",
    labelHi: "फीस स्मरण SMS",
    descEn: "Sent from the defaulter list to remind parents about pending fees.",
    descHi: "बकायादार सूची से अभिभावक को फीस की याद दिलाने के लिए जाता है।",
    defaultValue: "नमस्ते, {name} की फीस {due} बाकी है। कृपया जमा कर दीजिए। -तथागत",
    sms: true,
    requiredTokens: ["name", "due"],
  }),
  def({
    id: "installment_reminder_sms",
    key: "installment_reminder_sms_template",
    aliases: ["sms_tpl_installment_reminder"],
    category: "sms_student",
    labelEn: "Instalment Reminder SMS",
    labelHi: "किस्त स्मरण SMS",
    descEn: "Sent to remind about a fee instalment that is due.",
    descHi: "फीस की किस्त की याद दिलाने के लिए जाता है।",
    defaultValue: "नमस्ते, {name} की किस्त {amount} {due_date} तक जमा कर दीजिए। -तथागत",
    sms: true,
    requiredTokens: ["name", "amount"],
  }),
  def({
    id: "absent_sms",
    key: "absent_sms_template",
    aliases: ["sms_tpl_absent"],
    category: "sms_student",
    labelEn: "Absent SMS (Today)",
    labelHi: "अनुपस्थिति SMS (आज)",
    descEn: "Sent to parents of students absent today, from the Attendance screen.",
    descHi: "उपस्थिति स्क्रीन से आज अनुपस्थित विद्यार्थियों के अभिभावकों को जाता है।",
    defaultValue:
      "नमस्ते, {name} आज कक्षा में अनुपस्थित रहे। कृपया कारण बताइए: {phone}",
    sms: true,
    requiredTokens: ["name"],
  }),
  def({
    id: "absent_streak_sms",
    key: "absent_streak_sms_template",
    aliases: ["sms_tpl_absent_streak"],
    category: "sms_student",
    labelEn: "Absent for Many Days SMS",
    labelHi: "लगातार अनुपस्थिति SMS",
    descEn: "Sent from the attendance report for students absent 5 or more days in a row.",
    descHi: "उपस्थिति रिपोर्ट से लगातार 5 या अधिक दिन अनुपस्थित विद्यार्थी के अभिभावक को जाता है।",
    defaultValue: "नमस्ते, {name} {days} दिन से अनुपस्थित हैं। कृपया बात कीजिए: {phone}",
    sms: true,
    requiredTokens: ["name", "days"],
  }),
  def({
    id: "birthday_sms",
    key: "birthday_sms_template",
    aliases: ["sms_tpl_birthday"],
    category: "sms_student",
    labelEn: "Birthday SMS",
    labelHi: "जन्मदिन SMS",
    descEn:
      "Sent only when the birthday wishes button is pressed on the dashboard — never automatically. {naam} is the full name, exactly as written.",
    descHi:
      "डैशबोर्ड पर शुभकामना बटन दबाने पर ही जाता है — अपने आप नहीं। {naam} में पूरा नाम जैसा लिखा है वैसा आएगा।",
    defaultValue: "प्रिय {naam}, जन्मदिन की हार्दिक शुभकामनाएँ! -{academy}",
    sms: true,
    requiredTokens: ["naam"],
  }),
  def({
    id: "parent_link_sms",
    key: "parent_link_sms_template",
    aliases: ["sms_tpl_parent_link"],
    category: "sms_student",
    labelEn: "Parent Dashboard Link SMS",
    labelHi: "अभिभावक लिंक SMS",
    descEn: "Sent with the parent dashboard link. The link is never cut.",
    descHi: "अभिभावक डैशबोर्ड लिंक के साथ जाता है। लिंक कभी कटा नहीं जाता।",
    defaultValue: "नमस्ते, {name} की जानकारी: {link} -तथागत",
    sms: true,
    requiredTokens: ["link"],
  }),
  def({
    id: "merit_sms",
    key: "merit_sms_template",
    aliases: ["sms_tpl_merit"],
    category: "sms_student",
    labelEn: "Merit List SMS",
    labelHi: "मेधा सूची SMS",
    descEn: "Sent with test marks and rank from the result screen.",
    descHi: "परिणाम स्क्रीन से अंक और स्थान के साथ जाता है।",
    defaultValue: "बधाई हो! {name} के अंक {marks} ({percent}%), स्थान {rank} रहा। -तथागत",
    sms: true,
    requiredTokens: ["name", "marks"],
  }),
  def({
    id: "admit_card_sms",
    key: "admit_card_sms_template",
    aliases: ["sms_tpl_admit_card"],
    category: "sms_student",
    labelEn: "Admit Card SMS",
    labelHi: "परीक्षा प्रवेश-पत्र SMS",
    descEn: "Sent to the batch when admit cards are ready.",
    descHi: "प्रवेश-पत्र तैयार होने पर बैच के अभिभावकों को जाता है।",
    defaultValue: "नमस्ते, {name} का परीक्षा प्रवेश-पत्र तैयार है, कृपया ले लीजिए। -तथागत",
    sms: true,
    requiredTokens: ["name"],
  }),

  def({
    id: "holiday_sms",
    key: "holiday_sms_template",
    aliases: ["sms_tpl_holiday"],
    category: "sms_student",
    labelEn: "Holiday SMS",
    labelHi: "अवकाश SMS",
    descEn: "Sent to parents when the academy is closed for a holiday.",
    descHi: "अकादमी में अवकाश होने पर अभिभावकों को जाता है।",
    defaultValue: "{academy} में {from_date} से {to_date} तक अवकाश रहेगा।",
    sms: true,
    requiredTokens: ["from_date"],
  }),
  def({
    id: "extra_class_sms",
    key: "extra_class_sms_template",
    aliases: ["sms_tpl_extra_class"],
    category: "sms_student",
    labelEn: "Extra Class SMS",
    labelHi: "अतिरिक्त कक्षा SMS",
    descEn: "Sent to parents when an extra class is held.",
    descHi: "अतिरिक्त कक्षा होने पर अभिभावकों को जाता है।",
    defaultValue: "नमस्ते, {batch} की अतिरिक्त कक्षा {date}, {time} होगी।",
    sms: true,
    requiredTokens: ["date"],
  }),
  def({
    id: "behaviour_sms",
    key: "behaviour_sms_template",
    aliases: ["sms_tpl_behaviour", "behaviour_note_sms_template"],
    category: "sms_student",
    labelEn: "Behaviour Note SMS",
    labelHi: "व्यवहार टिप्पणी SMS",
    descEn: "Sent to the parent when a behaviour note is shared.",
    descHi: "व्यवहार टिप्पणी अभिभावक को भेजने पर जाता है।",
    defaultValue: "नमस्ते, {name} के बारे में टिप्पणी: {kind} ({date})। -तथागत",
    sms: true,
    requiredTokens: ["name"],
  }),
  def({
    id: "exam_sheet_sms",
    key: "exam_sheet_sms_template",
    aliases: ["sms_tpl_exam_sheet"],
    category: "sms_student",
    labelEn: "Exam Date Sheet SMS",
    labelHi: "परीक्षा तिथि-पत्रक SMS",
    descEn: "Sent to parents when an exam date sheet is ready.",
    descHi: "परीक्षा तिथि-पत्रक तैयार होने पर अभिभावकों को जाता है।",
    defaultValue: "नमस्ते, {name} की परीक्षा तिथि-पत्रक तैयार है: {test}। -तथागत",
    sms: true,
    requiredTokens: ["name"],
  }),

  /* ---------------- SMS: library / vetan ---------------- */
  def({
    id: "library_admission_sms",
    key: "library_admission_sms_template",
    aliases: ["sms_tpl_library_admission"],
    category: "sms_library_salary",
    labelEn: "Library Admission SMS",
    labelHi: "लाइब्रेरी प्रवेश SMS",
    descEn: "Sent when a new library member is added.",
    descHi: "नया लाइब्रेरी सदस्य जुड़ने पर जाता है।",
    defaultValue: "नमस्ते {name}, लाइब्रेरी प्रवेश हो गया है। फीस {fee}/माह। -तथागत लाइब्रेरी",
    sms: true,
    requiredTokens: ["name"],
  }),
  def({
    id: "library_paid_sms",
    key: "library_paid_sms_template",
    aliases: ["sms_tpl_library_paid"],
    category: "sms_library_salary",
    labelEn: "Library Fees Paid SMS",
    labelHi: "लाइब्रेरी फीस जमा SMS",
    descEn: "Sent when library fees are collected in full.",
    descHi: "लाइब्रेरी फीस पूरी जमा होने पर जाता है।",
    defaultValue: "धन्यवाद {name}! {month} लाइब्रेरी फीस {amount} जमा हुई। -तथागत लाइब्रेरी",
    sms: true,
    requiredTokens: ["name", "amount"],
  }),
  def({
    id: "library_partial_sms",
    key: "library_partial_sms_template",
    aliases: ["sms_tpl_library_partial"],
    category: "sms_library_salary",
    labelEn: "Library Fees Partly Paid SMS",
    labelHi: "लाइब्रेरी फीस आंशिक जमा SMS",
    descEn: "Sent when part of the library fees is collected.",
    descHi: "लाइब्रेरी फीस का कुछ हिस्सा जमा होने पर जाता है।",
    defaultValue: "धन्यवाद {name}! लाइब्रेरी फीस {amount} जमा, {balance} बाकी। -तथागत लाइब्रेरी",
    sms: true,
    requiredTokens: ["name", "amount", "balance"],
  }),
  def({
    id: "library_reminder_sms",
    key: "library_reminder_sms_template",
    aliases: ["sms_tpl_library_reminder"],
    category: "sms_library_salary",
    labelEn: "Library Fees Reminder SMS",
    labelHi: "लाइब्रेरी फीस स्मरण SMS",
    descEn: "Sent from the library defaulter list.",
    descHi: "लाइब्रेरी बकायादार सूची से जाता है।",
    defaultValue: "नमस्ते {name}, {month} की लाइब्रेरी फीस {due} बाकी है। -तथागत लाइब्रेरी",
    sms: true,
    requiredTokens: ["name", "due"],
  }),
  def({
    id: "library_link_sms",
    key: "library_link_sms_template",
    aliases: ["sms_tpl_library_link"],
    category: "sms_library_salary",
    labelEn: "Library Dashboard Link SMS",
    labelHi: "लाइब्रेरी लिंक SMS",
    descEn: "Sent with the library member dashboard link. The link is never cut.",
    descHi: "लाइब्रेरी सदस्य के डैशबोर्ड लिंक के साथ जाता है। लिंक कभी कटा नहीं जाता।",
    defaultValue: "{name} जानकारी: {link} -तथागत लाइब्रेरी",
    sms: true,
    requiredTokens: ["link"],
  }),
  def({
    id: "book_return_sms",
    key: "book_return_sms_template",
    aliases: ["sms_tpl_book_return"],
    category: "sms_library_salary",
    labelEn: "Book Return Reminder SMS",
    labelHi: "पुस्तक वापसी स्मरण SMS",
    descEn: "Sent for an overdue library book.",
    descHi: "विलंबित लाइब्रेरी पुस्तक के लिए जाता है।",
    defaultValue: "{name}, किताब लौटाने का समय बीत गया। कृपया लौटा दीजिए। -तथागत लाइब्रेरी",
    sms: true,
    requiredTokens: ["name"],
  }),
  def({
    id: "salary_paid_sms",
    key: "salary_paid_sms_template",
    aliases: ["sms_tpl_salary_paid"],
    category: "sms_library_salary",
    labelEn: "Salary Paid SMS",
    labelHi: "वेतन दिया गया SMS",
    descEn: "Sent from the salary slip when salary is paid in full.",
    descHi: "वेतन पूरी तरह देने पर वेतन पर्ची से जाता है।",
    defaultValue: "नमस्ते {name}, {month} का वेतन {amount} दे दिया गया है। धन्यवाद! -तथागत",
    sms: true,
    requiredTokens: ["name", "amount"],
  }),
  def({
    id: "salary_partial_sms",
    key: "salary_partial_sms_template",
    aliases: ["sms_tpl_salary_partial"],
    category: "sms_library_salary",
    labelEn: "Salary Partly Paid SMS",
    labelHi: "वेतन आंशिक दिया गया SMS",
    descEn: "Sent from the salary slip when part of the salary remains due.",
    descHi: "वेतन का कुछ हिस्सा बाकी रहने पर वेतन पर्ची से जाता है।",
    defaultValue: "नमस्ते {name}, वेतन {amount} दिया गया, {balance} बाकी है। -तथागत",
    sms: true,
    requiredTokens: ["name", "amount", "balance"],
  }),
  def({
    id: "advance_paid_sms",
    key: "advance_paid_sms_template",
    aliases: ["sms_tpl_advance_paid"],
    category: "sms_library_salary",
    labelEn: "Advance Paid SMS",
    labelHi: "अग्रिम दिया गया SMS",
    descEn: "Sent from the advance slip.",
    descHi: "अग्रिम पर्ची से जाता है।",
    defaultValue: "नमस्ते {name}, आपको {amount} अग्रिम दे दिया गया है। -तथागत",
    sms: true,
    requiredTokens: ["name", "amount"],
  }),

  /* ---------------- WhatsApp ---------------- */
  def({
    id: "fees_reminder_whatsapp_hi",
    key: "fees_reminder_whatsapp_hi_template",
    category: "whatsapp",
    labelEn: "Fees Reminder WhatsApp — Hindi",
    labelHi: "फीस स्मरण WhatsApp — हिंदी",
    descEn: "WhatsApp reminder from the defaulter list (Hindi).",
    descHi: "बकायादार सूची से WhatsApp स्मरण (हिंदी)।",
    defaultValue:
      "नमस्ते, {name} की {month} की फीस {due} बाकी है। कृपया जमा कर दीजिए। — {academy}, {phone}",
    requiredTokens: ["name", "due"],
  }),
  def({
    id: "fees_reminder_whatsapp_en",
    key: "fees_reminder_whatsapp_en_template",
    category: "whatsapp",
    labelEn: "Fees Reminder WhatsApp — English",
    labelHi: "फीस स्मरण WhatsApp — English",
    descEn: "WhatsApp reminder from the defaulter list (English).",
    descHi: "बकायादार सूची से WhatsApp स्मरण (English)।",
    defaultValue:
      "Hello, fees of {due} for {name} are pending for {month}. Please pay soon. — {academy}, {phone}",
    sample: SE,
    requiredTokens: ["name", "due"],
  }),
  def({
    id: "installment_reminder_whatsapp_hi",
    key: "installment_reminder_whatsapp_hi_template",
    category: "whatsapp",
    labelEn: "Instalment Reminder WhatsApp — Hindi",
    labelHi: "किस्त स्मरण WhatsApp — हिंदी",
    descEn: "WhatsApp instalment reminder (Hindi).",
    descHi: "WhatsApp किस्त स्मरण (हिंदी)।",
    defaultValue:
      "नमस्ते, {academy} से स्मरण है — {name} की किस्त {amount} {due_date} तक जमा करनी है। कृपया समय पर जमा कीजिए। संपर्क: {phone}",
    requiredTokens: ["name", "amount"],
  }),
  def({
    id: "installment_reminder_whatsapp_en",
    key: "installment_reminder_whatsapp_en_template",
    category: "whatsapp",
    labelEn: "Instalment Reminder WhatsApp — English",
    labelHi: "किस्त स्मरण WhatsApp — English",
    descEn: "WhatsApp instalment reminder (English).",
    descHi: "WhatsApp किस्त स्मरण (English)।",
    defaultValue:
      "Hello, this is a reminder from {academy} — an instalment of {amount} for {name} is due by {due_date}. Please pay on time. Contact: {phone}",
    sample: SE,
    requiredTokens: ["name", "amount"],
  }),
  def({
    id: "library_reminder_whatsapp_hi",
    key: "library_reminder_whatsapp_hi_template",
    category: "whatsapp",
    labelEn: "Library Fees Reminder WhatsApp — Hindi",
    labelHi: "लाइब्रेरी फीस स्मरण WhatsApp — हिंदी",
    descEn: "WhatsApp library fee reminder (Hindi).",
    descHi: "WhatsApp लाइब्रेरी फीस स्मरण (हिंदी)।",
    defaultValue:
      "नमस्ते, {academy} लाइब्रेरी की {month} की फीस {due} बकाया है ({name})। कृपया जमा कर दीजिए। संपर्क: {phone}",
    requiredTokens: ["name", "due"],
  }),
  def({
    id: "library_reminder_whatsapp_en",
    key: "library_reminder_whatsapp_en_template",
    category: "whatsapp",
    labelEn: "Library Fees Reminder WhatsApp — English",
    labelHi: "लाइब्रेरी फीस स्मरण WhatsApp — English",
    descEn: "WhatsApp library fee reminder (English).",
    descHi: "WhatsApp लाइब्रेरी फीस स्मरण (English)।",
    defaultValue:
      "Library fee reminder from {academy}: {due} is pending for {month} ({name}). Helpline: {phone}",
    sample: SE,
    requiredTokens: ["name", "due"],
  }),
  def({
    id: "book_return_whatsapp_hi",
    key: "book_return_whatsapp_hi_template",
    category: "whatsapp",
    labelEn: "Book Return WhatsApp — Hindi",
    labelHi: "पुस्तक वापसी WhatsApp — हिंदी",
    descEn: "WhatsApp reminder for an overdue book (Hindi).",
    descHi: "विलंबित पुस्तक के लिए WhatsApp स्मरण (हिंदी)।",
    defaultValue:
      'नमस्ते, {academy} लाइब्रेरी की पुस्तक "{book}" की वापसी तिथि {due_date} थी। अनुमानित विलंब शुल्क {fine} है। कृपया पुस्तक लौटा दीजिए।',
    requiredTokens: ["book"],
  }),
  def({
    id: "book_return_whatsapp_en",
    key: "book_return_whatsapp_en_template",
    category: "whatsapp",
    labelEn: "Book Return WhatsApp — English",
    labelHi: "पुस्तक वापसी WhatsApp — English",
    descEn: "WhatsApp reminder for an overdue book (English).",
    descHi: "विलंबित पुस्तक के लिए WhatsApp स्मरण (English)।",
    defaultValue:
      'Book return reminder ({academy}): "{book}" was due on {due_date}. Estimated fine: {fine}.',
    sample: SE,
    requiredTokens: ["book"],
  }),
  def({
    id: "dashboard_link_whatsapp_hi",
    key: "dashboard_link_whatsapp_hi_template",
    category: "whatsapp",
    labelEn: "Dashboard Link WhatsApp — Hindi",
    labelHi: "डैशबोर्ड लिंक WhatsApp — हिंदी",
    descEn: "WhatsApp message with a student, family or library dashboard link (Hindi).",
    descHi: "विद्यार्थी, परिवार या लाइब्रेरी डैशबोर्ड लिंक के साथ WhatsApp संदेश (हिंदी)।",
    defaultValue: "नमस्ते, {academy} से {name} की जानकारी का लिंक है:\n{link}",
    requiredTokens: ["link"],
  }),
  def({
    id: "dashboard_link_whatsapp_en",
    key: "dashboard_link_whatsapp_en_template",
    category: "whatsapp",
    labelEn: "Dashboard Link WhatsApp — English",
    labelHi: "डैशबोर्ड लिंक WhatsApp — English",
    descEn: "WhatsApp message with a student, family or library dashboard link (English).",
    descHi: "विद्यार्थी, परिवार या लाइब्रेरी डैशबोर्ड लिंक के साथ WhatsApp संदेश (English)।",
    defaultValue: "Hello, here is the {academy} dashboard link for {name}:\n{link}",
    sample: SE,
    requiredTokens: ["link"],
  }),
  def({
    id: "library_link_whatsapp_hi",
    key: "library_link_whatsapp_hi_template",
    category: "whatsapp",
    labelEn: "Library Link WhatsApp — Hindi",
    labelHi: "लाइब्रेरी लिंक WhatsApp — हिंदी",
    descEn: "WhatsApp message with the library portal link (Hindi).",
    descHi: "लाइब्रेरी पोर्टल लिंक के साथ WhatsApp संदेश (हिंदी)।",
    defaultValue: "नमस्ते, {academy} लाइब्रेरी का आपका पोर्टल लिंक ({name}): {link}",
    requiredTokens: ["link"],
  }),
  def({
    id: "library_link_whatsapp_en",
    key: "library_link_whatsapp_en_template",
    category: "whatsapp",
    labelEn: "Library Link WhatsApp — English",
    labelHi: "लाइब्रेरी लिंक WhatsApp — English",
    descEn: "WhatsApp message with the library portal link (English).",
    descHi: "लाइब्रेरी पोर्टल लिंक के साथ WhatsApp संदेश (English)।",
    defaultValue: "{academy} Library Portal link for {name}: {link}",
    sample: SE,
    requiredTokens: ["link"],
  }),
  def({
    id: "salary_link_whatsapp_hi",
    key: "salary_link_whatsapp_hi_template",
    category: "whatsapp",
    labelEn: "Salary Slip Link WhatsApp — Hindi",
    labelHi: "वेतन पर्ची लिंक WhatsApp — हिंदी",
    descEn: "WhatsApp message with an employee salary slip link (Hindi).",
    descHi: "कर्मचारी की वेतन पर्ची लिंक के साथ WhatsApp संदेश (हिंदी)।",
    defaultValue: "नमस्ते {name}, {academy} से आपकी वेतन पर्ची का लिंक है:\n{link}",
    requiredTokens: ["link"],
  }),
  def({
    id: "salary_link_whatsapp_en",
    key: "salary_link_whatsapp_en_template",
    category: "whatsapp",
    labelEn: "Salary Slip Link WhatsApp — English",
    labelHi: "वेतन पर्ची लिंक WhatsApp — English",
    descEn: "WhatsApp message with an employee salary slip link (English).",
    descHi: "कर्मचारी की वेतन पर्ची लिंक के साथ WhatsApp संदेश (English)।",
    defaultValue: "Hello {name}, here is your {academy} salary slip link:\n{link}",
    sample: SE,
    requiredTokens: ["link"],
  }),
  def({
    id: "enquiry_whatsapp_hi",
    key: "enquiry_whatsapp_hi_template",
    category: "whatsapp",
    labelEn: "Admission Enquiry WhatsApp — Hindi",
    labelHi: "प्रवेश पूछताछ WhatsApp — हिंदी",
    descEn: "Follow-up WhatsApp for an admission enquiry (Hindi). {batch} includes the batch name when recorded.",
    descHi: "प्रवेश पूछताछ पर फिर संपर्क का WhatsApp (हिंदी)। बैच दर्ज हो तो {batch} में बैच का नाम आएगा।",
    defaultValue:
      "नमस्ते {name} जी, {academy} से बात कर रहे हैं। आपने {batch}प्रवेश की जानकारी मांगी थी। क्या आप आज बात कर सकेंगे?",
    sample: { ...S, batch: "Navodaya 2028 के लिए " },
    requiredTokens: ["name"],
  }),
  def({
    id: "enquiry_whatsapp_en",
    key: "enquiry_whatsapp_en_template",
    category: "whatsapp",
    labelEn: "Admission Enquiry WhatsApp — English",
    labelHi: "प्रवेश पूछताछ WhatsApp — English",
    descEn: "Follow-up WhatsApp for an admission enquiry (English).",
    descHi: "प्रवेश पूछताछ पर फिर संपर्क का WhatsApp (English)।",
    defaultValue:
      "Hello {name}, this is {academy}, following up on your admission enquiry{batch}. Could we speak today?",
    sample: { ...SE, batch: " for Navodaya 2028" },
    requiredTokens: ["name"],
  }),
  def({
    id: "student_whatsapp_hi",
    key: "student_whatsapp_hi_template",
    category: "whatsapp",
    labelEn: "Student WhatsApp Greeting — Hindi",
    labelHi: "विद्यार्थी WhatsApp अभिवादन — हिंदी",
    descEn: "Opening WhatsApp message from the student list and profile (Hindi).",
    descHi: "विद्यार्थी सूची और प्रोफ़ाइल से WhatsApp का पहला संदेश (हिंदी)।",
    defaultValue: "नमस्ते, {academy} से {name} के संबंध में संदेश है।",
    requiredTokens: ["name"],
  }),
  def({
    id: "student_whatsapp_en",
    key: "student_whatsapp_en_template",
    category: "whatsapp",
    labelEn: "Student WhatsApp Greeting — English",
    labelHi: "विद्यार्थी WhatsApp अभिवादन — English",
    descEn: "Opening WhatsApp message from the student list and profile (English).",
    descHi: "विद्यार्थी सूची और प्रोफ़ाइल से WhatsApp का पहला संदेश (English)।",
    defaultValue: "Hello, this is {academy} regarding {name}.",
    sample: SE,
    requiredTokens: ["name"],
  }),

  /* ---------------- Patra / rasid ---------------- */
  def({
    id: "document_footer_hi",
    key: "document_footer_hi_template",
    category: "documents",
    labelEn: "Document Footer — Hindi",
    labelHi: "दस्तावेज़ नीचे की पंक्ति — हिंदी",
    descEn: "Footer line on Hindi letters, certificates and admit cards.",
    descHi: "हिंदी पत्र, प्रमाण-पत्र और प्रवेश-पत्र के नीचे की पंक्ति।",
    defaultValue: "धन्यवाद! · {academy}, रामानुजगंज · फ़ोन {phone} · {website}",
  }),
  def({
    id: "document_footer_en",
    key: "document_footer_en_template",
    category: "documents",
    labelEn: "Document Footer — English",
    labelHi: "दस्तावेज़ नीचे की पंक्ति — English",
    descEn: "Footer line on English joining letters and salary slips.",
    descHi: "English नियुक्ति पत्र और वेतन पर्ची के नीचे की पंक्ति।",
    defaultValue: "Thank you. — {academy}, {phone} · {website}",
    sample: SE,
  }),
  def({
    id: "admission_letter_body_hi",
    key: "admission_letter_body_hi_template",
    category: "documents",
    labelEn: "Admission Letter Opening — Hindi",
    labelHi: "प्रवेश पत्र की शुरुआत — हिंदी",
    descEn: "Opening paragraph of the admission letter. Student details and terms follow below it.",
    descHi: "प्रवेश पत्र का पहला अनुच्छेद। इसके नीचे विद्यार्थी की जानकारी और शर्तें आती हैं।",
    defaultValue: "प्रिय अभिभावक,\n{name} का प्रवेश {academy} में हो गया है।",
    rows: 4,
    requiredTokens: ["name"],
  }),
  def({
    id: "admission_letter_closing_hi",
    key: "admission_letter_closing_hi_template",
    category: "documents",
    labelEn: "Admission Letter Closing — Hindi",
    labelHi: "प्रवेश पत्र का अंत — हिंदी",
    descEn: "Line after the admission terms, before the signatures.",
    descHi: "प्रवेश शर्तों के बाद, हस्ताक्षर से पहले की पंक्ति।",
    defaultValue: "ऊपर की शर्तें मानकर प्रवेश लिया गया है।",
  }),
  def({
    id: "certificate_body_hi",
    key: "certificate_body_hi_template",
    category: "documents",
    labelEn: "Certificate Body — Hindi",
    labelHi: "प्रमाण-पत्र का मुख्य पाठ — हिंदी",
    descEn: "Main certificate wording. {type} is the certificate type chosen on the document screen.",
    descHi: "प्रमाण-पत्र का मुख्य पाठ। {type} में दस्तावेज़ स्क्रीन पर चुना प्रमाण-पत्र प्रकार आएगा।",
    defaultValue: "यह प्रमाणित किया जाता है कि {name} को {type} दिया जाता है।",
    rows: 4,
    requiredTokens: ["name"],
  }),
  def({
    id: "admit_card_instructions_hi",
    key: "admit_card_instructions_hi_template",
    category: "documents",
    labelEn: "Admit Card Instructions — Hindi",
    labelHi: "परीक्षा प्रवेश-पत्र निर्देश — हिंदी",
    descEn: "One instruction per line on the exam admit card.",
    descHi: "परीक्षा प्रवेश-पत्र पर हर पंक्ति में एक निर्देश।",
    defaultValue:
      "परीक्षा से 15 मिनट पहले अकादमी पहुँचिए।\nयह प्रवेश-पत्र साथ लाइए।\nकलम और ज़रूरी सामान साथ लाइए; मोबाइल परीक्षा कक्ष में न लाएँ।",
    rows: 5,
  }),
  def({
    id: "id_card_footer_hi",
    key: "id_card_footer_hi_template",
    category: "documents",
    labelEn: "ID Card Footer — Hindi",
    labelHi: "पहचान-पत्र नीचे की पंक्ति — हिंदी",
    descEn: "Footer line on the student ID card.",
    descHi: "विद्यार्थी पहचान-पत्र के नीचे की पंक्ति।",
    defaultValue: "{academy}, रामानुजगंज · फ़ोन {phone}",
  }),
  def({
    id: "certificate_body_en",
    key: "certificate_body_en_template",
    category: "documents",
    labelEn: "Certificate Body — English",
    labelHi: "प्रमाण-पत्र का मुख्य पाठ — English",
    descEn: "Main certificate wording in English. {type} is the certificate type.",
    descHi: "प्रमाण-पत्र का मुख्य पाठ English में। {type} में प्रमाण-पत्र प्रकार आएगा।",
    defaultValue: "This is to certify that {name} is awarded this {type}.",
    sample: SE,
    rows: 4,
    requiredTokens: ["name"],
  }),
  def({
    id: "admit_card_instructions_en",
    key: "admit_card_instructions_en_template",
    category: "documents",
    labelEn: "Admit Card Instructions — English",
    labelHi: "परीक्षा प्रवेश-पत्र निर्देश — English",
    descEn: "One instruction per line on the English exam admit card.",
    descHi: "English परीक्षा प्रवेश-पत्र पर हर पंक्ति में एक निर्देश।",
    defaultValue:
      "Please reach the academy 15 minutes before the exam.\nBring this admit card with you.\nBring a pen and the things you need; do not bring a mobile phone into the exam room.",
    sample: SE,
    rows: 5,
  }),
  def({
    id: "id_card_footer_en",
    key: "id_card_footer_en_template",
    category: "documents",
    labelEn: "ID Card Footer — English",
    labelHi: "पहचान-पत्र नीचे की पंक्ति — English",
    descEn: "Footer line on the English student ID card.",
    descHi: "English विद्यार्थी पहचान-पत्र के नीचे की पंक्ति।",
    defaultValue: "{academy}, Ramanujganj · Phone {phone}",
    sample: SE,
  }),
  def({
    id: "fees_receipt_footer_en",
    key: "fees_receipt_footer_en_template",
    category: "documents",
    labelEn: "Fees Receipt Footer — English",
    labelHi: "फीस रसीद नीचे की पंक्ति — English",
    descEn: "Footer line on the English fees receipt.",
    descHi: "English फीस रसीद के नीचे की पंक्ति।",
    defaultValue: "Thank you. Please keep this receipt safe. — {academy}",
    sample: SE,
  }),
  def({
    id: "joining_letter_body_hi",
    key: "joining_letter_body_hi_template",
    category: "documents",
    labelEn: "Joining Letter Opening — Hindi",
    labelHi: "नियुक्ति पत्र की शुरुआत — हिंदी",
    descEn: "Opening paragraph of the Hindi joining letter.",
    descHi: "हिंदी नियुक्ति पत्र का पहला अनुच्छेद।",
    defaultValue:
      "प्रिय {name},\nआपकी नियुक्ति {academy} में {post} पद पर {joining_date} से की जाती है। हम आपके उज्ज्वल भविष्य की कामना करते हैं।",
    rows: 4,
    requiredTokens: ["name"],
  }),
  def({
    id: "joining_letter_body_en",
    key: "joining_letter_body_en_template",
    category: "documents",
    labelEn: "Joining Letter Opening — English",
    labelHi: "नियुक्ति पत्र की शुरुआत — English",
    descEn: "Opening paragraph of the English joining letter.",
    descHi: "English नियुक्ति पत्र का पहला अनुच्छेद।",
    defaultValue:
      "Dear {name},\nYou are appointed as {post} at {academy} from {joining_date}. We wish you a bright future with us.",
    sample: SE,
    rows: 4,
    requiredTokens: ["name"],
  }),
  def({
    id: "fees_receipt_footer_hi",
    key: "fees_receipt_footer_hi_template",
    category: "documents",
    labelEn: "Fee Receipt Footer — Hindi",
    labelHi: "फीस रसीद नीचे की पंक्ति — हिंदी",
    descEn: "Footer note on the printed fee receipt and its WhatsApp copy.",
    descHi: "छपी फीस रसीद और उसकी WhatsApp प्रति के नीचे की पंक्ति।",
    defaultValue: "धन्यवाद! · {academy} · फ़ोन {phone} · {website}",
  }),
  def({
    id: "library_receipt_footer_hi",
    key: "library_receipt_footer_hi_template",
    category: "documents",
    labelEn: "Library Receipt Footer — Hindi",
    labelHi: "लाइब्रेरी रसीद नीचे की पंक्ति — हिंदी",
    descEn: "Footer note on the printed library receipt and its WhatsApp copy.",
    descHi: "छपी लाइब्रेरी रसीद और उसकी WhatsApp प्रति के नीचे की पंक्ति।",
    defaultValue: "धन्यवाद! · {academy} लाइब्रेरी · फ़ोन {phone}",
  }),
  def({
    id: "salary_slip_footer_hi",
    key: "salary_slip_footer_hi_template",
    category: "documents",
    labelEn: "Salary Slip Footer — Hindi",
    labelHi: "वेतन पर्ची नीचे की पंक्ति — हिंदी",
    descEn: "Footer note on the Hindi salary or advance slip.",
    descHi: "हिंदी वेतन या अग्रिम पर्ची के नीचे की पंक्ति।",
    defaultValue: "धन्यवाद। — {academy}, {phone}",
  }),
  def({
    id: "salary_slip_footer_en",
    key: "salary_slip_footer_en_template",
    category: "documents",
    labelEn: "Salary Slip Footer — English",
    labelHi: "वेतन पर्ची नीचे की पंक्ति — English",
    descEn: "Footer note on the English salary or advance slip.",
    descHi: "English वेतन या अग्रिम पर्ची के नीचे की पंक्ति।",
    defaultValue: "Thank you. — {academy}, {phone}",
    sample: SE,
  }),

  /* ---------------- Sharten ---------------- */
  def({
    id: "admission_terms_hi",
    key: "admission_terms_hi",
    aliases: ["admission_terms"],
    category: "terms",
    labelEn: "Admission Terms — Hindi (Devanagari)",
    labelHi: "प्रवेश शर्तें — हिंदी (देवनागरी)",
    descEn:
      "One term per line. The admission letter always prints these Hindi terms in Devanagari.",
    descHi:
      "हर पंक्ति में एक शर्त लिखिए। प्रवेश-पत्र पर हमेशा यही हिंदी शर्तें देवनागरी में छपती हैं।",
    defaultValue: ADMISSION_TERMS_HI.join("\n"),
    rows: 8,
  }),
  def({
    id: "admission_terms_en",
    key: "admission_terms_en",
    category: "terms",
    labelEn: "Admission Terms — English",
    labelHi: "प्रवेश शर्तें — English",
    descEn: "One term per line, kept ready for English use.",
    descHi: "हर पंक्ति में एक शर्त, English उपयोग के लिए तैयार।",
    defaultValue: DEFAULT_ADMISSION_TERMS_EN.join("\n"),
    sample: SE,
    rows: 8,
  }),
  def({
    id: "joining_terms_hi",
    key: "joining_terms_hi",
    aliases: ["joining_terms"],
    category: "terms",
    labelEn: "Joining Terms — Hindi (Devanagari)",
    labelHi: "नियुक्ति शर्तें — हिंदी (देवनागरी)",
    descEn: "One term per line on the Hindi joining letter.",
    descHi: "हिंदी नियुक्ति पत्र पर हर पंक्ति में एक शर्त।",
    defaultValue: JOINING_TERMS_HI.join("\n"),
    rows: 8,
  }),
  def({
    id: "joining_terms_en",
    key: "joining_terms_en",
    category: "terms",
    labelEn: "Joining Terms — English",
    labelHi: "नियुक्ति शर्तें — English",
    descEn: "One term per line on the English joining letter.",
    descHi: "English नियुक्ति पत्र पर हर पंक्ति में एक शर्त।",
    defaultValue: DEFAULT_JOINING_TERMS_EN.join("\n"),
    sample: SE,
    rows: 8,
  }),
];

export const TEMPLATE_DEF_BY_ID: Record<string, TemplateDef> =
  Object.fromEntries(TEMPLATE_DEFS.map((d) => [d.id, d]));

/** Purane tay SMS shabd — Settings me yahi save hon to naye shisht
 *  shabd chalenge. Admin ke khud badle hue shabd nahi badlenge. */
const OLD_SMS_DEFAULTS: Record<string, string> = {
  admission_sms: "{name} का प्रवेश {academy} में हो गया है। फीस {fee}/माह।",
  fees_paid_sms: "{name} की {month} फीस {amount} जमा हो गई है। -{academy}",
  fees_partial_sms: "{name} की फीस {amount} जमा, {balance} बाकी है। -{academy}",
  fees_reminder_sms: "नमस्ते, {name} की फीस {due} बाकी है। कृपया जमा कीजिए। {academy}",
  installment_reminder_sms: "{name} की किस्त {amount} {due_date} तक जमा कीजिए। -{academy}",
  absent_sms: "{name} आज अनुपस्थित रहे। कृपया कारण बताएँ: {phone}। -{academy}",
  absent_streak_sms: "{name} {days} दिन से अनुपस्थित हैं। कृपया कॉल कीजिए: {phone}।",
  parent_link_sms: "{name} की जानकारी देखें। {link} -तथागत",
  merit_sms: "{name} के अंक {marks} ({percent}%), स्थान {rank}। -{academy}",
  admit_card_sms: "{name} का परीक्षा प्रवेश-पत्र तैयार है, ले लीजिए। -{academy}",
  extra_class_sms: "{batch} की अतिरिक्त कक्षा {date} को {time} होगी। -{academy}",
  behaviour_sms: "{name}: {kind} ({date})। विवरण पोर्टल पर देखें। -{academy}",
  exam_sheet_sms: "{name} की परीक्षा तिथि-पत्रक तैयार है: {test}। -{academy}",
  library_admission_sms: "{name} का लाइब्रेरी प्रवेश हो गया है। फीस {fee}/माह। -लाइब्रेरी",
  library_paid_sms: "{name} की {month} लाइब्रेरी फीस {amount} जमा। -लाइब्रेरी",
  library_partial_sms: "{name} की लाइब्रेरी फीस {amount} जमा, {balance} बाकी। -लाइब्रेरी",
  library_reminder_sms: "नमस्ते {name}, {month} की लाइब्रेरी फीस {due} बाकी है। -लाइब्रेरी",
  library_link_sms: "{name} जानकारी देखें। {link} -लाइब्रेरी",
  book_return_sms: "{name}, किताब लौटाने का समय बीत गया है। कृपया लौटा दीजिए। -लाइब्रेरी",
  salary_paid_sms: "नमस्ते {name}, {month} का वेतन {amount} दिया गया है। {academy}",
  salary_partial_sms: "नमस्ते {name}, वेतन {amount} दिया गया, {balance} बाकी है। {academy}",
  advance_paid_sms: "नमस्ते {name}, आपको {amount} अग्रिम दिया गया है। {academy}",
};

/** Settings se template ki value; na ho to tay sandesh. */
export const getTemplate = (
  settings: Record<string, string> | undefined,
  id: string
): string => {
  const defn = TEMPLATE_DEF_BY_ID[id];
  if (!defn) return "";
  const keys = [defn.key, ...(defn.aliases || [])];
  for (const key of keys) {
    const value = settings?.[key];
    if (value && value.trim()) {
      if (OLD_SMS_DEFAULTS[id] === value.trim()) return defn.defaultValue;
      return value;
    }
  }
  return defn.defaultValue;
};

export type TemplateValues = Record<string, string | number | null | undefined>;

/** {name} jaise jagah-dharak asal value se badalna. */
export const renderTemplateText = (
  text: string,
  values: TemplateValues
): string => {
  const merged: Record<string, string> = {
    academy: ACADEMY_INFO.nameHi,
    phone: ACADEMY_INFO.phoneRaw,
    website: ACADEMY_INFO.website,
  };
  for (const [k, v] of Object.entries(values)) {
    if (v !== null && v !== undefined) merged[k] = String(v);
  }
  // {naam} aur {name} ek dusre ke badle bhi chalein (purana janmadin
  // template {naam} use karta hai).
  if (merged.name && !merged.naam) merged.naam = merged.name;
  if (merged.naam && !merged.name) merged.name = merged.naam;
  if (merged.name && !merged.first_name)
    merged.first_name = merged.name.trim().split(/\s+/)[0] || merged.name;
  return text.replace(/\{([a-z_]+)\}/g, (whole, token: string) =>
    merged[token] !== undefined ? merged[token] : whole
  );
};

export const renderTemplate = (
  settings: Record<string, string> | undefined,
  id: string,
  values: TemplateValues
): string =>
  renderTemplateText(getTemplate(settings, id), {
    // English template me academy ka naam English me aaye.
    ...(id.endsWith("_en") ? { academy: ACADEMY_INFO.nameEn } : {}),
    ...values,
  });

/** Sharten jaisi panktivaar value ko saaf suchi me badalna. */
export const templateLines = (
  settings: Record<string, string> | undefined,
  id: string
): string[] =>
  getTemplate(settings, id)
    .split("\n")
    .map((x) => x.trim())
    .filter(Boolean);

const firstNameOf = (name: string): string =>
  name.trim().split(/\s+/)[0] || name;

/**
 * SMS ek hi gine (70 akshar) isliye: pehle poora sandesh, lamba ho
 * to pehla naam, phir chhota hastakshar, phir tay sandesh. Link
 * wala sandesh lamba ho to sirf link jayega — link kabhi kata
 * nahi jata. Janmadin jaisa poora-naam wala sandesh
 * respectLength se jaisa likha hai waisa jata hai.
 */
export const renderSmsTemplate = (
  settings: Record<string, string> | undefined,
  id: string,
  values: TemplateValues,
  opts?: { respectLength?: boolean }
): string => {
  const defn = TEMPLATE_DEF_BY_ID[id];
  const custom = getTemplate(settings, id);
  const rendered = renderTemplateText(custom, values);
  if (opts?.respectLength || rendered.length <= 70) return rendered;

  const shortValues: TemplateValues = { ...values };
  if (typeof shortValues.name === "string")
    shortValues.name = firstNameOf(shortValues.name);
  if (typeof shortValues.naam === "string")
    shortValues.naam = firstNameOf(shortValues.naam);
  const withFirst = renderTemplateText(custom, shortValues);
  if (withFirst.length <= 70) return withFirst;

  const shortSign = withFirst
    .replaceAll(ACADEMY_INFO.nameHi, "तथागत")
    .replaceAll(ACADEMY_INFO.nameEn, "Tathagata");
  if (shortSign.length <= 70) return shortSign;

  if (defn) {
    const fallback = renderTemplateText(defn.defaultValue, shortValues);
    if (fallback.length <= 70) return fallback;
    const fallbackShort = fallback
      .replaceAll(ACADEMY_INFO.nameHi, "तथागत")
      .replaceAll(ACADEMY_INFO.nameEn, "Tathagata");
    if (fallbackShort.length <= 70) return fallbackShort;
  }

  const link = typeof values.link === "string" ? values.link : "";
  if (link) return link;
  return shortSign.slice(0, 70).trimEnd();
};

/** SMS rakam: bina comma, jaise ₹1500 (akshar bachte hain). */
export const smsAmount = (n: number | string | null | undefined): string =>
  "₹" + Math.round(Number(n || 0));

/** SMS ke liye pehla naam, jaisa likha hai waisa. */
export const smsFirstName = (name?: string | null): string =>
  firstNameOf(String(name || ""));

/** Mobile number ke aakhiri 10 ank; na ho to khali. */
export const smsMobile = (mobile?: string | null): string => {
  let d = String(mobile || "").replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return d.length === 10 ? d : "";
};

/** Mahina Hindi me chhota, jaise दिस॰ 2026. */
export const smsMonth = (ym?: string | null): string =>
  ym ? formatMonthLabel(ym.slice(0, 7), "hi") : "";

/** Tithi Hindi me, jaise 20 दिस॰ 2026. */
export const smsDate = (iso?: string | null): string =>
  iso ? formatDate(iso, "hi") : "";
