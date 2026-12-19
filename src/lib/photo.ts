import { useEffect, useState } from "react";
import { sb } from "./supabase";

/**
 * फ़ोटो — private storage bucket `photos` (schema_signup_photo.sql).
 * students/teachers/staff.photo_url में storage का रास्ता रहता है
 * (जैसे `students/<id>-<समय>.jpg`); दिखाने के लिए signed URL बनता है।
 * पुराना पूरा URL (http/data:) हो तो वही सीधा चलता है।
 * Upload/बदलना: Admin+Principal, और admission tick वाला विद्यार्थी की
 * फ़ोटो चढ़ा सकता है (schema_admission_right.sql)। हटाना सिर्फ़
 * Admin+Principal — database (RLS) यही रोकता है, यहाँ भी वही अधिकार।
 */

export type PhotoKind = "students" | "teachers" | "staff";

const BUCKET = "photos";
const SIGNED_TTL_SECONDS = 60 * 60; // 1 घंटा
const REFRESH_BEFORE_MS = 5 * 60_000;

const cache = new Map<string, { url: string; expiresAt: number }>();
const pending = new Map<string, Promise<string | null>>();

export const isStoragePath = (value?: string | null): value is string =>
  !!value && !/^(https?:|data:|blob:)/i.test(value.trim());

/** photo_url (रास्ता या पुराना URL) -> दिखाने लायक URL। न मिले तो null। */
export async function resolvePhotoUrl(
  value?: string | null
): Promise<string | null> {
  const raw = (value || "").trim();
  if (!raw) return null;
  if (!isStoragePath(raw)) return raw;
  const hit = cache.get(raw);
  if (hit && hit.expiresAt - REFRESH_BEFORE_MS > Date.now()) return hit.url;
  const running = pending.get(raw);
  if (running) return running;
  const task = (async (): Promise<string | null> => {
    try {
      const { data, error } = await sb.storage
        .from(BUCKET)
        .createSignedUrl(raw, SIGNED_TTL_SECONDS);
      if (error || !data?.signedUrl) return null;
      cache.set(raw, {
        url: data.signedUrl,
        expiresAt: Date.now() + SIGNED_TTL_SECONDS * 1000,
      });
      return data.signedUrl;
    } catch {
      return null;
    } finally {
      pending.delete(raw);
    }
  })();
  pending.set(raw, task);
  return task;
}

/** React hook — photo_url बदलते ही नया signed URL लाता है। */
export function usePhotoUrl(value?: string | null): string | null {
  const [url, setUrl] = useState<string | null>(() =>
    value && !isStoragePath(value) ? value : null
  );
  useEffect(() => {
    let alive = true;
    if (!value) {
      setUrl(null);
      return;
    }
    if (!isStoragePath(value)) {
      setUrl(value);
      return;
    }
    const hit = cache.get(value);
    setUrl(
      hit && hit.expiresAt - REFRESH_BEFORE_MS > Date.now() ? hit.url : null
    );
    resolvePhotoUrl(value).then((u) => {
      if (alive) setUrl(u);
    });
    return () => {
      alive = false;
    };
  }, [value]);
  return url;
}

/**
 * कटी हुई फ़ोटो (300x300 JPEG, 30KB से कम) bucket में चढ़ाकर
 * तालिका के photo_url में नया रास्ता लिखता है। पुरानी फ़ाइल हटाने का
 * प्रयास होता है — अधिकार न हो (admission tick) तो चुपचाप छोड़ देता है।
 * लौटाता है: नया रास्ता।
 */
export async function uploadPhoto(
  kind: PhotoKind,
  recordId: string,
  blob: Blob,
  oldValue?: string | null
): Promise<string> {
  const path = `${kind}/${recordId}-${Date.now()}.jpg`;
  const { error: upErr } = await sb.storage
    .from(BUCKET)
    .upload(path, blob, { contentType: "image/jpeg", upsert: false });
  if (upErr) throw upErr;
  const { error: updErr } = await sb
    .from(kind)
    .update({ photo_url: path })
    .eq("id", recordId);
  if (updErr) {
    // तालिका में नहीं लिखा गया तो चढ़ी फ़ाइल भी वापस लो
    await sb.storage.from(BUCKET).remove([path]).catch(() => undefined);
    throw updErr;
  }
  cache.delete(path);
  if (isStoragePath(oldValue) && oldValue !== path) {
    cache.delete(oldValue);
    await sb.storage.from(BUCKET).remove([oldValue]).catch(() => undefined);
  }
  return path;
}

/** फ़ोटो हटाना — photo_url खाली, फ़ाइल भी हटाने का प्रयास। */
export async function removePhoto(
  kind: PhotoKind,
  recordId: string,
  oldValue?: string | null
): Promise<void> {
  const { error } = await sb
    .from(kind)
    .update({ photo_url: null })
    .eq("id", recordId);
  if (error) throw error;
  if (isStoragePath(oldValue)) {
    cache.delete(oldValue);
    await sb.storage.from(BUCKET).remove([oldValue]).catch(() => undefined);
  }
}

/**
 * फ़ॉर्म सहेजने के बाद फ़ोटो का बदलाव लागू करता है।
 * pendingBlob हो तो चढ़ाता है, remove हो तो हटाता है, वरना कुछ नहीं।
 * ग़लती पर error फेंकता है — बुलाने वाला साफ़ संदेश दिखाएगा;
 * अभिलेख (विद्यार्थी/शिक्षक/स्टाफ) पहले ही सहेजा जा चुका होता है।
 */
export async function applyPhotoChange(
  kind: PhotoKind,
  recordId: string,
  change: { blob?: Blob | null; remove?: boolean },
  oldValue?: string | null
): Promise<void> {
  if (change.blob) {
    await uploadPhoto(kind, recordId, change.blob, oldValue);
  } else if (change.remove && oldValue) {
    await removePhoto(kind, recordId, oldValue);
  }
}
