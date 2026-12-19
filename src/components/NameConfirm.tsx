import React, { useEffect, useState } from "react";
import { Button, Field, Input, Sheet } from "./ui/Primitives";

// Delete / Inactive jaisi kathin karwai se pehle poora naam likhna
// padega (purane system ka niyam). Naam jaise likha hai waisa hi
// milan hoga; bade-chhote akshar aur beech ki khali jagah ka fark
// nahi padega. Active karna aasan rakha gaya hai — wahan ye nahi lagta.
export const normalizeName = (s: string): string =>
  String(s || "")
    .normalize("NFC")
    .trim()
    .replace(/\s+/g, " ")
    .toLocaleLowerCase("hi-IN");

export const nameMatches = (typed: string, expected: string): boolean =>
  normalizeName(typed).length > 0 &&
  normalizeName(typed) === normalizeName(expected);

export interface NameConfirmRequest {
  /** Jiska naam likhna hai, jaise record me likha hai. */
  name: string;
  /** Karwai ka naam, jaise "निष्क्रिय कीजिए" / "Make inactive". */
  actionLabel: string;
  /** Upar samjhane wali line (chahe to). */
  description?: string;
  onConfirm: () => void | Promise<void>;
}

export const NameConfirmSheet: React.FC<{
  request: NameConfirmRequest | null;
  hi: boolean;
  busy?: boolean;
  onClose: () => void;
}> = ({ request, hi, busy, onClose }) => {
  const [typed, setTyped] = useState("");
  const [tried, setTried] = useState(false);

  useEffect(() => {
    setTyped("");
    setTried(false);
  }, [request]);

  if (!request) return null;
  const ok = nameMatches(typed, request.name);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ok) {
      setTried(true);
      return;
    }
    await request.onConfirm();
  };

  return (
    <Sheet
      open
      onClose={onClose}
      title={request.actionLabel}
      subtitle={request.name}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {hi ? "रद्द कीजिए" : "Cancel"}
          </Button>
          <Button
            type="submit"
            form="name-confirm-form"
            variant="danger"
            disabled={busy || !ok}
          >
            {busy
              ? hi
                ? "हो रहा है…"
                : "Working…"
              : request.actionLabel}
          </Button>
        </>
      }
    >
      <form id="name-confirm-form" onSubmit={submit} className="space-y-3.5">
        <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          {request.description ||
            (hi
              ? "गलती से न हो जाए, इसलिए पहले इनका पूरा नाम लिखिए। नाम सही लिखने पर ही यह काम होगा।"
              : "To avoid mistakes, type the full name first. This will happen only when the name matches.")}
        </p>
        <Field
          label={
            hi
              ? `पूरा नाम लिखिए: ${request.name}`
              : `Type the full name: ${request.name}`
          }
          required
        >
          <Input
            autoFocus
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value);
              setTried(false);
            }}
            placeholder={request.name}
            autoComplete="off"
            aria-invalid={tried && !ok}
          />
        </Field>
        {tried && !ok && (
          <p className="text-xs text-rose-700 dark:text-rose-400">
            {hi
              ? "नाम मेल नहीं खाया — कुछ नहीं बदला।"
              : "The name did not match — nothing was changed."}
          </p>
        )}
        {ok && (
          <p className="text-xs text-emerald-700 dark:text-emerald-400">
            {hi ? "नाम मिल गया ✓" : "Name matches ✓"}
          </p>
        )}
      </form>
    </Sheet>
  );
};
