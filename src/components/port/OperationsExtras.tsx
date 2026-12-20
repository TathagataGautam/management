import React, { useEffect, useMemo, useState } from "react";
import { Check, Copy, Link2, MessageCircle, Send } from "lucide-react";
import QRCode from "qrcode";
import { sb } from "../../lib/supabase";
import { useAppData } from "../../lib/appContext";
import { useI18n } from "../../lib/i18n";
import { todayISO, whatsappUrl } from "../../lib/utils";
import { renderTemplate, smsFirstName } from "../../lib/templates";
import { queueTemplateSms } from "../../lib/smsBridge";
import {
  Button,
  Card,
  Field,
  Input,
  SearchSelect,
  SectionHeader,
  Select,
  useToast,
} from "../ui/Primitives";

/*
 * Web system ke Operations > SMS hisse se, management ke hisab se:
 * - Dashboard link bhejna: vidyarthi / parivaar (bhai-behen) /
 *   library sadasya — link banana, QR, SMS katār, WhatsApp.
 * - parent_link_days: naye link ki aam vaidhata (din). Badalna
 *   sirf Admin (app_settings RLS), link banana Admin/Principal.
 * Saare sandesh (anupasthiti samet) Settings ke Templates hisse
 * me ek jagah badalte hain; yahan sirf link banta aur jata hai.
 * Sandesh ek SMS (70 akshar) me rahe — link kabhi kata nahi jata.
 */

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
    const ok = await queueTemplateSms(settings, "parent_link_sms", {
      kind: created.kind === "member" ? "library_link" : "parent_link",
      mobile: created.mobile,
      studentId: created.kind === "student" ? created.targetId : null,
      familyId: created.kind === "family" ? created.targetId : null,
      libraryMemberId: created.kind === "member" ? created.targetId : null,
      parentLinkId: created.id || null,
      dedupeKey: `dashboard-link:${created.kind}:${created.targetId}:${todayISO()}`,
      createdBy: profile?.id || null,
      values: {
        name: smsFirstName(created.label),
        naam: created.label,
        link: created.shortUrl,
      },
    });
    toast(
      ok
        ? tx("Dashboard link SMS queued.", "डैशबोर्ड लिंक का SMS कतार में डाल दिया गया है।")
        : tx(
            "Link SMS could not be queued — please check the mobile number, or it may already be queued today.",
            "लिंक का SMS कतार में नहीं गया — कृपया मोबाइल नंबर देखिए, या आज पहले से कतार में हो सकता है।"
          ),
      { tone: ok ? "success" : "error" }
    );
  };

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
              className="w-32 h-32 aspect-square object-contain rounded-lg border border-slate-200 bg-white p-1.5 shrink-0"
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
                      renderTemplate(
                        settings,
                        created.kind === "member"
                          ? hi
                            ? "library_link_whatsapp_hi"
                            : "library_link_whatsapp_en"
                          : hi
                            ? "dashboard_link_whatsapp_hi"
                            : "dashboard_link_whatsapp_en",
                        { name: created.label, link: created.url }
                      )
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

      <p className="text-xs text-slate-500 dark:text-slate-400 px-0.5">
        {tx(
          "Absent, fees, birthday and every other message can be changed in Settings → SMS Template (Admin only).",
          "अनुपस्थिति, फीस, जन्मदिन और बाकी सारे संदेश Settings के ‘SMS Template’ में बदले जा सकते हैं (केवल Admin)।"
        )}
      </p>
    </div>
  );
};
