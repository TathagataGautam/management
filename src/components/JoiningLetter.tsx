import React, { useEffect, useState } from "react";
import { MessageCircle, Printer, Share2 } from "lucide-react";
import { useAppData } from "../lib/appContext";
import { useI18n } from "../lib/i18n";
import { shareText } from "../lib/smsBridge";
import {
  ACADEMY_INFO,
  formatDate,
  formatINR,
  todayISO,
  whatsappUrl,
} from "../lib/utils";
import { Button, Sheet } from "./ui/Primitives";
import { renderTemplate, templateLines } from "../lib/templates";

/* Niyukti patra — purane system jaisa: chuni bhasha me poora patra
   (Hindi chuna to poori Devanagari, English to poori English),
   sharten naram shabdon me, vetan sirf Admin ko dikhe/chhupe. */

export interface JoiningPerson {
  name: string;
  post?: string | null;
  mobile?: string | null;
  joining_date?: string | null;
  employment_type?: string | null;
  qualification?: string | null;
}

export const JoiningLetterSheet: React.FC<{
  person: JoiningPerson | null;
  salary?: number;
  onClose: () => void;
}> = ({ person, salary, onClose }) => {
  const { logoSrc, isAdmin, settings } = useAppData();
  const { lang } = useI18n();
  const hi = lang === "hi";
  const [showSalary, setShowSalary] = useState(false);
  // Har vyakti ke liye vetan band se shuru ho
  useEffect(() => {
    setShowSalary(false);
  }, [person?.name, person?.joining_date]);
  if (!person) return null;

  // Sharten aur patra ka path Settings ke Templates hisse se;
  // Hindi chuna to poora Devanagari, English to poora English.
  const terms = templateLines(
    settings,
    hi ? "joining_terms_hi" : "joining_terms_en"
  );
  const letterValues = {
    name: person.name,
    naam: person.name,
    post: person.post || (hi ? "शिक्षक" : "Teacher"),
    joining_date: person.joining_date
      ? formatDate(person.joining_date, lang)
      : "—",
    date: formatDate(todayISO(), lang),
    salary:
      isAdmin && showSalary && salary ? formatINR(salary) : "",
    amount: isAdmin && showSalary && salary ? formatINR(salary) : "",
  };
  const letterBody = renderTemplate(
    settings,
    hi ? "joining_letter_body_hi" : "joining_letter_body_en",
    letterValues
  );
  const letterFooter = renderTemplate(
    settings,
    hi ? "document_footer_hi" : "document_footer_en",
    letterValues
  );
  const rows: Array<[string, string]> = (
    [
      [hi ? "नाम" : "Name", person.name],
      [hi ? "पद" : "Post", person.post || (hi ? "शिक्षक" : "Teacher")],
      [
        hi ? "नियुक्ति तिथि" : "Joining Date",
        person.joining_date ? formatDate(person.joining_date, lang) : "—",
      ],
      [
        hi ? "प्रकार" : "Type",
        person.employment_type === "part_time" || person.employment_type === "part"
          ? hi
            ? "अंशकालिक"
            : "Part Time"
          : hi
            ? "पूर्णकालिक"
            : "Full Time",
      ],
      [hi ? "योग्यता" : "Qualification", person.qualification || ""],
      ...(isAdmin && showSalary && salary
        ? [[hi ? "मासिक वेतन" : "Monthly Salary", formatINR(salary)] as [string, string]]
        : []),
    ] as Array<[string, string]>
  ).filter(([, v]) => !!v);

  const text = [
    `${hi ? ACADEMY_INFO.nameHi : ACADEMY_INFO.nameEn} — ${hi ? "नियुक्ति पत्र" : "Joining Letter"}`,
    letterBody,
    ...rows.map(([k, v]) => `${k}: ${v}`),
    hi ? "नियम और शर्तें:" : "Terms:",
    ...terms.map((t, i) => `${i + 1}. ${t}`),
    letterFooter,
  ].join("\n");

  return (
    <Sheet
      open={!!person}
      onClose={onClose}
      title={hi ? "नियुक्ति पत्र" : "Joining Letter"}
      size="lg"
      footer={
        <>
          {isAdmin && !!salary && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setShowSalary(!showSalary)}
            >
              {showSalary
                ? hi
                  ? "वेतन छिपाइए"
                  : "Hide Salary"
                : hi
                  ? "वेतन दिखाइए"
                  : "Show Salary"}
            </Button>
          )}
          <Button size="sm" variant="secondary" onClick={() => shareText(text)}>
            <Share2 size={14} /> {hi ? "साझा कीजिए" : "Share"}
          </Button>
          {person.mobile && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => window.open(whatsappUrl(person.mobile, text), "_blank")}
            >
              <MessageCircle size={14} /> WhatsApp
            </Button>
          )}
          <Button size="sm" onClick={() => window.print()}>
            <Printer size={14} /> {hi ? "छापिए" : "Print"}
          </Button>
        </>
      }
    >
      <div className="bg-white text-[#1c2b1e] border border-[#d8e2d9] rounded-xl p-5 print-area">
        <div className="flex items-center gap-3 pb-2 border-b-[2.5px] border-[#c8a23a]">
          <img
            src={logoSrc}
            alt=""
            className="w-14 h-14 rounded-full object-cover border-2 border-[#c8a23a]"
          />
          <div>
            <div className="text-xl font-extrabold text-[#14532d] leading-tight">
              {hi ? ACADEMY_INFO.nameHi : ACADEMY_INFO.nameEn}
            </div>
            <div className="text-xs text-[#5f7266]">
              {hi ? ACADEMY_INFO.addressHi : ACADEMY_INFO.addressEn} ·{" "}
              {ACADEMY_INFO.phone}
            </div>
          </div>
        </div>
        <div className="flex justify-between items-baseline flex-wrap gap-2 mt-3">
          <div className="text-lg font-bold">
            {hi ? "नियुक्ति पत्र" : "Joining Letter"}
          </div>
          <div className="text-xs text-[#5f7266]">
            {hi ? "दिनांक" : "Date"}: {formatDate(todayISO(), lang)}
          </div>
        </div>
        {letterBody.split("\n").map((line, i) => (
          <p key={i} className="text-sm leading-relaxed mt-2">
            {line}
          </p>
        ))}
        <table className="w-full text-sm mt-2">
          <tbody>
            {rows.map(([k, v]) => (
              <tr key={k} className="border-b border-[#eef3ee]">
                <td className="py-1.5 pr-3 text-[#5f7266] w-40">{k}</td>
                <td className="py-1.5 font-medium">{v}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="font-bold mt-4 mb-1">
          {hi ? "नियम और शर्तें" : "Terms"}
        </div>
        <ol className="list-decimal pl-5 text-sm leading-relaxed space-y-1">
          {terms.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ol>
        <div className="flex justify-between gap-8 mt-10 text-sm">
          <div className="flex-1 border-t border-[#9db3a2] pt-1">
            {hi ? "कर्मचारी के हस्ताक्षर" : "Employee Signature"}
          </div>
          <div className="flex-1 border-t border-[#9db3a2] pt-1">
            {hi ? "प्राचार्य/निदेशक" : "Principal/Director"}
          </div>
        </div>
        <div className="mt-4 pt-2 border-t border-[#c8a23a] text-xs text-[#5f7266] text-center whitespace-pre-line">
          {letterFooter}
        </div>
      </div>
    </Sheet>
  );
};

export default JoiningLetterSheet;
