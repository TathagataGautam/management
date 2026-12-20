import React, { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { QrCode, Save } from "lucide-react";
import { sb } from "../lib/supabase";
import { useAppData } from "../lib/appContext";
import { useI18n } from "../lib/i18n";
import {
  Button,
  Card,
  Field,
  Input,
  SectionHeader,
  useToast,
} from "../components/ui/Primitives";

// Online UPI settings — alag section (Settings ke rights hisse se
// alag rakha gaya hai). app_settings ki teen key:
// academy_upi_id / academy_upi_name / academy_upi_mobile.
// Yahi jaankari parent portal par QR ke saath dikhti hai.
// Badalna sirf Admin sakta hai (RLS: app_settings super policy);
// ye section bhi sirf Admin ko dikhta hai.
export const UpiSettingsSection: React.FC = () => {
  const { settings, refreshCore, isAdmin } = useAppData();
  const { lang } = useI18n();
  const hi = lang === "hi";
  const { toast } = useToast();

  const [upiId, setUpiId] = useState("");
  const [upiName, setUpiName] = useState("");
  const [upiMobile, setUpiMobile] = useState("");
  const [saving, setSaving] = useState(false);
  const [qrSrc, setQrSrc] = useState<string | null>(null);
  const loadedRef = useRef(false);

  // Settings der se load hon to ek baar bhar dijiye; likhte samay
  // upar se overwrite nahi hoga.
  useEffect(() => {
    if (loadedRef.current) return;
    if (
      settings.academy_upi_id === undefined &&
      settings.academy_upi_name === undefined &&
      settings.academy_upi_mobile === undefined
    ) {
      return;
    }
    loadedRef.current = true;
    setUpiId(settings.academy_upi_id || "");
    setUpiName(settings.academy_upi_name || "");
    setUpiMobile(settings.academy_upi_mobile || "");
  }, [settings]);

  const cleanId = upiId.trim();
  const upiUrl = cleanId
    ? `upi://pay?pa=${encodeURIComponent(cleanId)}&pn=${encodeURIComponent(
        upiName.trim() || "Tathagata PSC Academy"
      )}&cu=INR`
    : "";

  useEffect(() => {
    let alive = true;
    if (!upiUrl) {
      setQrSrc(null);
      return;
    }
    QRCode.toDataURL(upiUrl, { width: 220, margin: 1 })
      .then((src) => {
        if (alive) setQrSrc(src);
      })
      .catch(() => {
        if (alive) setQrSrc(null);
      });
    return () => {
      alive = false;
    };
  }, [upiUrl]);

  if (!isAdmin) return null;

  const save = async () => {
    const id = upiId.trim();
    const name = upiName.trim();
    const mobile = upiMobile.replace(/\D/g, "").slice(-10);
    if (id && !/^[\w.\-]{2,}@[a-zA-Z]{2,}$/.test(id)) {
      return toast(
        hi
          ? "कृपया सही UPI ID भरिए — जैसे naam@okhdfcbank।"
          : "Please enter a valid UPI ID, e.g. name@okhdfcbank.",
        { tone: "error" }
      );
    }
    if (upiMobile.trim() && mobile.length !== 10) {
      return toast(
        hi
          ? "कृपया 10 अंकों का मोबाइल नंबर भरिए।"
          : "Please enter a 10-digit mobile number.",
        { tone: "error" }
      );
    }
    setSaving(true);
    try {
      const now = new Date().toISOString();
      const { error } = await sb.from("app_settings").upsert([
        { key: "academy_upi_id", value: id, updated_at: now },
        { key: "academy_upi_name", value: name, updated_at: now },
        { key: "academy_upi_mobile", value: mobile, updated_at: now },
      ]);
      if (error) throw error;
      setUpiMobile(mobile);
      toast(
        hi
          ? "UPI जानकारी सहेज दी गई है। यही अभिभावक पोर्टल पर दिखेगी।"
          : "UPI details saved. These will show on the parent portal.",
        { tone: "success" }
      );
      await refreshCore(true);
    } catch (err) {
      toast(
        (hi ? "UPI जानकारी सहेजी नहीं जा सकी: " : "Could not save UPI details: ") +
          (err instanceof Error ? err.message : String(err)),
        { tone: "error" }
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="max-w-xl">
      <SectionHeader
        title={hi ? "ऑनलाइन UPI फीस" : "Online UPI Fees"}
        subtitle={
          hi
            ? "यह UPI ID, नाम और मोबाइल अभिभावक पोर्टल पर QR कोड के साथ दिखेगा। अभिभावक भुगतान करके UTR भरेगा; पुष्टि केवल Admin करेगा।"
            : "This UPI ID, name and mobile show on the parent portal with a QR code. Parents pay and enter the UTR; only the Admin confirms."
        }
      />
      <div className="space-y-4">
        <Field label={hi ? "UPI ID" : "UPI ID"}>
          <Input
            value={upiId}
            onChange={(e) => setUpiId(e.target.value)}
            placeholder="tathagata@okhdfcbank"
            autoCapitalize="none"
            autoCorrect="off"
            className="font-mono"
          />
        </Field>
        <Field label={hi ? "UPI पर दिखने वाला नाम" : "Name shown on UPI"}>
          <Input
            value={upiName}
            onChange={(e) => setUpiName(e.target.value)}
            placeholder="Tathagata PSC Academy"
          />
        </Field>
        <Field label={hi ? "UPI मोबाइल नंबर (वैकल्पिक)" : "UPI mobile number (optional)"}>
          <Input
            value={upiMobile}
            onChange={(e) => setUpiMobile(e.target.value)}
            placeholder="10 अंकों का नंबर"
            inputMode="numeric"
            className="font-mono tabular-nums"
          />
        </Field>

        {qrSrc ? (
          <div className="flex items-center gap-4">
            <img
              src={qrSrc}
              alt={hi ? "UPI QR कोड" : "UPI QR code"}
              className="w-28 h-28 aspect-square object-contain shrink-0 rounded-xl border border-slate-200 bg-white p-1"
            />
            <p className="text-xs text-slate-500 leading-relaxed flex-1 min-w-0">
              {hi
                ? "पोर्टल पर ऐसा ही QR दिखेगा। रकम अभिभावक के चुने हिस्से के अनुसार अपने आप भर जाएगी।"
                : "The portal shows a QR like this; the amount fills in from the parent's selected shares."}
            </p>
          </div>
        ) : (
          <p className="text-xs text-slate-500 flex items-center gap-1.5">
            <QrCode size={14} />
            {hi
              ? "UPI ID भरते ही QR कोड यहाँ दिखेगा। जब तक ID खाली है, पोर्टल पर ऑनलाइन भुगतान नहीं दिखेगा।"
              : "The QR appears here once a UPI ID is entered. While it is empty, the portal shows no online payment option."}
          </p>
        )}

        <Button onClick={save} disabled={saving}>
          <Save size={14} />
          {saving
            ? hi
              ? "सहेजा जा रहा है…"
              : "Saving…"
            : hi
              ? "UPI जानकारी सहेजिए"
              : "Save UPI details"}
        </Button>
      </div>
    </Card>
  );
};

export default UpiSettingsSection;
