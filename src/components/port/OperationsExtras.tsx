import React, { useEffect, useMemo, useState } from "react";
import { Check, Copy, Link2, MessageCircle, Send } from "lucide-react";
import QRCode from "qrcode";
import { sb } from "../../lib/supabase";
import { useAppData } from "../../lib/appContext";
import { useI18n } from "../../lib/i18n";
import { ACADEMY_INFO, formatDate, todayISO, whatsappUrl } from "../../lib/utils";
import {
  Button,
  Card,
  Field,
  Input,
  SearchSelect,
  SectionHeader,
  Select,
  Textarea,
  useToast,
} from "../ui/Primitives";

/*
 * Web system ke Operations > SMS hisse se, management ke hisab se:
 * - Dashboard link bhejna: vidyarthi / parivaar (bhai-behen) /
 *   library sadasya — link banana, QR, SMS katār, WhatsApp.
 * - parent_link_days: naye link ki aam vaidhata (din). Badalna
 *   sirf Admin (app_settings RLS), link banana Admin/Principal.
 * - Anupasthiti SMS sandesh badalna: absent_sms_template +
 *   sms_tpl_absent dono kunji me save (web se milan rahe);
 *   Attendance ka SMS yahi sandesh use karta hai.
 * Sandesh ek SMS (70 akshar) me rahe — link kabhi kata nahi jata.
 */

export const DEFAULT_ABSENT_TEMPLATE =
  "{name} आज अनुपस्थित रहे। कृपया कारण बताएँ: 8959483233। -तथागत PSC Academy";

export const renderAbsentTemplate = (
  template: string,
  name: string,
  date: string
): string =>
  template
    .split("{name}")
    .join(name)
    .split("{naam}")
    .join(name)
    .split("{date}")
    .join(formatDate(date, "hi"))
    .split("{academy}")
    .join(ACADEMY_INFO.nameHi);

interface FamilyOpt {
  id: string;
  name?: string | null;
  parent_name?: string | null;
  mobile?: string | null;
}
interface MemberOpt {
  id: string;
  name: string;
  seat_no?: number | null;
  mobile?: string | null;
}

type LinkKind = "student" | "family" | "member";

export const DashboardLinkPanel: React.FC = () => {
  const { students, settings, profile, isAdmin, isManager, refreshCore } =
    useAppData();
  const { lang, tx } = useI18n();
  const hi = lang === "hi";
  const { toast } = useToast();

  const [kind, setKind] = useState<LinkKind>("family");
  const [targetId, setTargetId] = useState("");
  const [families, setFamilies] = useState<FamilyOpt[]>([]);
  const [members, setMembers] = useState<MemberOpt[]>([]);
  const [days, setDays] = useState(String(settings.parent_link_days || "180"));
  const [daysTouched, setDaysTouched] = useState(false);
  const [template, setTemplate] = useState(
    settings.absent_sms_template || settings.sms_tpl_absent || DEFAULT_ABSENT_TEMPLATE
  );
  const [templateTouched, setTemplateTouched] = useState(false);
  const [created, setCreated] = useState<{
    id?: string | null;
    label: string;
    mobile?: string | null;
    url: string;
    shortUrl: string;
    qr: string;
    kind: LinkKind;
    targetId: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!daysTouched && settings.parent_link_days)
      setDays(String(settings.parent_link_days));
  }, [settings.parent_link_days, daysTouched]);
  useEffect(() => {
    const saved = settings.absent_sms_template || settings.sms_tpl_absent;
    if (!templateTouched && saved) setTemplate(saved);
  }, [settings.absent_sms_template, settings.sms_tpl_absent, templateTouched]);

  useEffect(() => {
    if (!isManager) return;
    void (async () => {
      const [famRes, memRes] = await Promise.all([
        sb.from("families").select("id,name,parent_name,mobile").is("deleted_at", null).order("name"),
        sb
          .from("library_members")
          .select("id,name,seat_no,mobile")
          .eq("active", true)
          .is("deleted_at", null)
          .order("name"),
      ]);
      setFamilies((famRes.data as FamilyOpt[]) || []);
      setMembers((memRes.data as MemberOpt[]) || []);
    })();
  }, [isManager]);

  const options = useMemo(() => {
    if (kind === "student")
      return students
        .filter((s) => s.active)
        .map((s) => ({
          id: s.id,
          label: s.name,
          sub: [s.admission_no, s.father_mobile || s.mobile]
            .filter(Boolean)
            .join(" · "),
        }));
    if (kind === "family")
      return families.map((f) => ({
        id: f.id,
        label: f.name || f.parent_name || tx("Family", "परिवार"),
        sub: [f.parent_name, f.mobile].filter(Boolean).join(" · "),
      }));
    return members.map((m) => ({
      id: m.id,
      label: m.name,
      sub: [m.seat_no ? (hi ? `सीट ${m.seat_no}` : `Seat ${m.seat_no}`) : null, m.mobile]
        .filter(Boolean)
        .join(" · "),
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, students, families, members, hi]);

  if (!isManager) return null;

  const clampDays = () => Math.max(1, Math.min(730, Number(days || 180) || 180));

  const saveDays = async () => {
    if (!isAdmin) return;
    const value = clampDays();
    setDays(String(value));
    const { error } = await sb.from("app_settings").upsert({
      key: "parent_link_days",
      value: String(value),
      updated_at: new Date().toISOString(),
    });
    if (error) return toast(error.message, { tone: "error" });
    setDaysTouched(false);
    toast(
      hi
        ? `नए लिंक की वैधता ${value} दिन तय कर दी गई है।`
        : `Default link validity set to ${value} days.`,
      { tone: "success" }
    );
    await refreshCore(true);
  };

  const saveTemplate = async () => {
    if (!isAdmin) return;
    const value = template.trim();
    if (!value) {
      return toast(
        tx(
          "Please write a message — an empty template cannot be saved.",
          "कृपया संदेश लिखिए — खाली संदेश सहेजा नहीं जा सकता।"
        ),
        { tone: "error" }
      );
    }
    setBusy(true);
    try {
      const now = new Date().toISOString();
      const { error } = await sb.from("app_settings").upsert([
        { key: "absent_sms_template", value, updated_at: now },
        { key: "sms_tpl_absent", value, updated_at: now },
      ]);
      if (error) throw error;
      setTemplateTouched(false);
      toast(tx("Absent SMS message saved.", "अनुपस्थिति SMS संदेश सहेज दिया गया है।"), {
        tone: "success",
      });
      await refreshCore(true);
    } catch (err) {
      toast(
        tx("Message could not be saved: ", "संदेश सहेजा नहीं जा सका: ") +
          (err instanceof Error ? err.message : String(err)),
        { tone: "error" }
      );
    } finally {
      setBusy(false);
    }
  };

  const generate = async () => {
    if (!targetId) {
      return toast(
        tx(
          "Please choose a student, family or member first.",
          "कृपया पहले विद्यार्थी, परिवार या सदस्य चुनिए।"
        ),
        { tone: "error" }
      );
    }
    let label = "";
    let mobile: string | null | undefined = null;
    if (kind === "student") {
      const s = students.find((x) => x.id === targetId);
      label = s?.name || tx("Student", "विद्यार्थी");
      mobile = s?.father_mobile || s?.mother_mobile || s?.mobile;
    } else if (kind === "family") {
      const f = families.find((x) => x.id === targetId);
      label = f?.name || f?.parent_name || tx("Family", "परिवार");
      mobile = f?.mobile;
      if (!mobile) {
        const child = students.find((s) => s.active && s.family_id === targetId);
        mobile = child?.father_mobile || child?.mother_mobile || child?.mobile;
      }
    } else {
      const m = members.find((x) => x.id === targetId);
      label = m?.name || tx("Library Member", "लाइब्रेरी सदस्य");
      mobile = m?.mobile;
    }
    setBusy(true);
    try {
      const validDays = clampDays();
      const { data, error } = await sb.rpc("create_parent_link", {
        p_student: kind === "student" ? targetId : null,
        p_member: kind === "member" ? targetId : null,
        p_family: kind === "family" ? targetId : null,
        p_days: validDays,
        p_label: label,
      });
      if (error) throw error;
      const res = data as { id?: string; token?: string };
      if (!res?.token) throw new Error(tx("Link was not created", "लिंक नहीं बना"));
      const url = `${window.location.origin}${window.location.pathname}?${res.token}`;
      const shortUrl = `${window.location.host}${window.location.pathname}?${res.token}`;
      const qr = await QRCode.toDataURL(url, { width: 200, margin: 2 });
      setCreated({
        id: res.id || null,
        label,
        mobile: mobile || null,
        url,
        shortUrl,
        qr,
        kind,
        targetId,
      });
      toast(
        hi
          ? `डैशबोर्ड लिंक तैयार है (${validDays} दिन मान्य)।`
          : `Dashboard link created (valid ${validDays} days).`,
        { tone: "success" }
      );
    } catch (err) {
      toast(
        tx("Link could not be created: ", "लिंक बनाया नहीं जा सका: ") +
          (err instanceof Error ? err.message : String(err)),
        { tone: "error" }
      );
    } finally {
      setBusy(false);
    }
  };

  const queueSms = async () => {
    if (!created) return;
    const mobile = (created.mobile || "").replace(/\D/g, "").slice(-10);
    if (mobile.length !== 10) {
      return toast(
        tx("No mobile number is recorded for this record.", "इस अभिलेख का मोबाइल नंबर दर्ज नहीं है।"),
        { tone: "error" }
      );
    }
    // Ek SMS: chhota sandesh, link poora — kabhi kata nahi jata.
    const variants = [
      `${created.label} की जानकारी देखें। ${created.shortUrl} -तथागत`,
      `जानकारी देखें। ${created.shortUrl} -तथागत`,
      created.shortUrl,
    ];
    const message = variants.find((v) => v.length <= 70) || created.shortUrl;
    const row = {
      student_id: created.kind === "student" ? created.targetId : null,
      family_id: created.kind === "family" ? created.targetId : null,
      library_member_id: created.kind === "member" ? created.targetId : null,
      parent_link_id: created.id || null,
      mobile,
      message,
      dedupe_key: `dashboard-link:${created.kind}:${created.targetId}:${todayISO()}`,
      status: "pending",
      created_by: profile?.id || null,
    };
    let { error } = await sb.from("sms_queue").insert({
      ...row,
      kind: created.kind === "member" ? "library_link" : "parent_link",
    });
    if (error && error.code === "23514") {
      ({ error } = await sb.from("sms_queue").insert({ ...row, kind: "fees_reminder" }));
    }
    if (error) {
      return toast(
        error.code === "23505"
          ? tx("Link SMS was already queued today.", "आज लिंक का SMS पहले से कतार में है।")
          : error.message,
        { tone: error.code === "23505" ? "success" : "error" }
      );
    }
    toast(tx("Dashboard link SMS queued.", "डैशबोर्ड लिंक का SMS कतार में डाल दिया गया है।"), {
      tone: "success",
    });
  };

  const preview = renderAbsentTemplate(
    template || DEFAULT_ABSENT_TEMPLATE,
    hi ? "आरव" : "Aarav",
    todayISO()
  );

  return (
    <div className="space-y-4">
      <Card>
        <SectionHeader
          title={tx("Send Dashboard Link", "डैशबोर्ड लिंक भेजिए")}
          subtitle={tx(
            "Create a secure read-only link for a student, a family (siblings together) or a library member, then send it by SMS or WhatsApp.",
            "विद्यार्थी, परिवार (भाई-बहन एक साथ) या लाइब्रेरी सदस्य के लिए सुरक्षित लिंक बनाइए और SMS या WhatsApp पर भेजिए।"
          )}
        />
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-3">
            <Field label={tx("Recipient Type", "किसके लिए")}>
              <Select
                value={kind}
                onChange={(e) => {
                  setKind(e.target.value as LinkKind);
                  setTargetId("");
                  setCreated(null);
                }}
              >
                <option value="family">{tx("Family (Siblings)", "परिवार (भाई-बहन)")}</option>
                <option value="student">{tx("Student / Parent", "विद्यार्थी / अभिभावक")}</option>
                <option value="member">{tx("Library Member", "लाइब्रेरी सदस्य")}</option>
              </Select>
            </Field>
          </div>
          <div className="md:col-span-5">
            <Field
              label={
                kind === "family"
                  ? tx("Select Family", "परिवार चुनिए")
                  : kind === "student"
                    ? tx("Select Student", "विद्यार्थी चुनिए")
                    : tx("Select Member", "सदस्य चुनिए")
              }
            >
              <SearchSelect
                value={targetId}
                onChange={setTargetId}
                placeholder={tx("Search by name or mobile...", "नाम या मोबाइल खोजिए...")}
                options={options}
              />
            </Field>
          </div>
          <div className="md:col-span-2">
            <Field label={tx("Validity (Days)", "वैधता (दिन)")}>
              <div className="flex gap-1.5">
                <Input
                  type="number"
                  min="1"
                  max="730"
                  value={days}
                  onChange={(e) => {
                    setDays(e.target.value);
                    setDaysTouched(true);
                  }}
                  className="font-mono tabular-nums"
                />
                {isAdmin && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={saveDays}
                    title={tx("Save as default validity", "आम वैधता के रूप में सहेजिए")}
                    aria-label={tx("Save as default validity", "आम वैधता के रूप में सहेजिए")}
                  >
                    <Check size={13} />
                  </Button>
                )}
              </div>
            </Field>
          </div>
          <div className="md:col-span-2">
            <Button className="w-full" onClick={generate} disabled={busy}>
              <Link2 size={14} /> {tx("Create Link", "लिंक बनाइए")}
            </Button>
          </div>
        </div>
        {!isAdmin && (
          <p className="text-xs text-slate-500 mt-2">
            {tx(
              "The default validity (parent_link_days) can be changed by the Admin only; you can still choose days for this link.",
              "आम वैधता (parent_link_days) केवल Admin बदल सकता है; इस लिंक के दिन आप यहाँ चुन सकते हैं।"
            )}
          </p>
        )}

        {created && (
          <div className="mt-4 p-3.5 rounded-xl bg-slate-50 dark:bg-[#0D1626] border border-slate-200 dark:border-[#1F2F47] flex flex-col sm:flex-row gap-4">
            <img
              src={created.qr}
              alt={tx("Dashboard link QR code", "डैशबोर्ड लिंक का QR कोड")}
              className="w-32 h-32 rounded-lg border border-slate-200 bg-white p-1.5 shrink-0"
            />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-slate-900 dark:text-white">
                {created.label}
                {created.kind === "family"
                  ? tx(" (Family Dashboard)", " (परिवार डैशबोर्ड)")
                  : created.kind === "member"
                    ? tx(" (Library Dashboard)", " (लाइब्रेरी डैशबोर्ड)")
                    : tx(" (Student Dashboard)", " (विद्यार्थी डैशबोर्ड)")}
              </div>
              <div className="text-xs font-mono break-all text-navy-900 dark:text-gold-300 mt-1">
                {created.url}
              </div>
              <div className="flex items-center gap-2 flex-wrap mt-3">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    void navigator.clipboard.writeText(created.url);
                    toast(tx("Link copied.", "लिंक की प्रति बन गई है।"), {
                      tone: "success",
                    });
                  }}
                >
                  <Copy size={13} /> {tx("Copy Link", "लिंक की प्रति कीजिए")}
                </Button>
                <Button size="sm" onClick={queueSms}>
                  <Send size={13} /> {tx("Send by SMS", "SMS से भेजिए")}
                </Button>
                {created.mobile && (
                  <a
                    href={whatsappUrl(
                      created.mobile,
                      hi
                        ? `नमस्ते, तथागत PSC Academy से ${created.label} की जानकारी का लिंक है:\n${created.url}`
                        : `Hello, here is the Tathagata PSC Academy dashboard link for ${created.label}:\n${created.url}`
                    )}
                    target="_blank"
                    rel="noreferrer"
                    className="min-h-[36px] px-3 rounded-lg bg-emerald-700 text-white text-xs font-medium inline-flex items-center gap-1.5"
                  >
                    <MessageCircle size={13} /> WhatsApp
                  </a>
                )}
              </div>
              {!created.mobile && (
                <p className="text-xs text-amber-700 dark:text-amber-400 mt-2">
                  {tx(
                    "No mobile number is recorded — please copy the link or add the number first.",
                    "मोबाइल नंबर दर्ज नहीं है — कृपया लिंक की प्रति कीजिए या पहले नंबर डालिए।"
                  )}
                </p>
              )}
            </div>
          </div>
        )}
      </Card>

      <Card>
        <SectionHeader
          title={tx("Absent SMS Message", "अनुपस्थिति SMS संदेश")}
          subtitle={tx(
            "This message is queued for parents from the Attendance screen. Use {name} for the student's first name, {date} for the date and {academy} for तथागत PSC Academy.",
            "यह संदेश उपस्थिति स्क्रीन से अभिभावकों को जाता है। विद्यार्थी के नाम के लिए {name}, तारीख़ के लिए {date} और तथागत PSC Academy के लिए {academy} लिखिए।"
          )}
        />
        <Field
          label={tx("Message", "संदेश")}
          hint={
            hi
              ? `${preview.length}/70 अक्षर · ${Math.max(1, Math.ceil(preview.length / 70))} SMS${preview.length > 70 ? " — चेतावनी: 70 अक्षर से अधिक है, अधिक SMS लगेंगे।" : ""}`
              : `${preview.length}/70 characters · ${Math.max(1, Math.ceil(preview.length / 70))} SMS${preview.length > 70 ? " — warning: longer than 70 characters, so more SMS will be used." : ""}`
          }
        >
          <Textarea
            value={template}
            disabled={!isAdmin}
            onChange={(e) => {
              setTemplate(e.target.value);
              setTemplateTouched(true);
            }}
            rows={3}
          />
        </Field>
        <p className="text-sm text-slate-600 dark:text-slate-300 mt-2">
          {tx("Preview: ", "झलक: ")}
          {preview}
        </p>
        {isAdmin ? (
          <Button className="mt-3" disabled={busy} onClick={saveTemplate}>
            {busy ? tx("Saving...", "सहेज रहे हैं...") : tx("Save Message", "संदेश सहेजिए")}
          </Button>
        ) : (
          <p className="text-xs text-slate-500 mt-2">
            {tx(
              "Only the Admin can change this message.",
              "यह संदेश केवल Admin बदल सकता है।"
            )}
          </p>
        )}
      </Card>
    </div>
  );
};
