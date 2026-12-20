import React, { useEffect, useRef, useState } from "react";
import { Camera, Loader2, Trash2 } from "lucide-react";
import { uploadPhoto, usePhotoUrl, type PhotoKind } from "../lib/photo";
import { initials } from "../lib/utils";
import { Button, Sheet, useToast } from "./ui/Primitives";

/**
 * फ़ोटो चुनना + गोल काटना (crop)।
 * - उँगली/माउस से खींचकर (drag) जगह तय कीजिए, slider या दो उँगलियों
 *   से बड़ा-छोटा (scale) कीजिए।
 * - तैयार फ़ोटो हमेशा 300x300 JPEG और 30KB से कम होती है; सहेजने पर
 *   private `photos` bucket में जाती है (src/lib/photo.ts)।
 * - नया अभिलेख हो तो फ़ोटो फ़ॉर्म के साथ रहती है और अभिलेख बनते ही
 *   चढ़ती है, इसलिए यहाँ सिर्फ़ Blob लौटाया जाता है।
 */

export interface PhotoChange {
  blob: Blob | null;
  remove: boolean;
}

export const emptyPhotoChange: PhotoChange = { blob: null, remove: false };

/** गोल फ़ोटो; न हो तो नाम के पहले अक्षर। सूची/प्रोफ़ाइल हर जगह यही। */
export const Avatar: React.FC<{
  name: string;
  photoUrl?: string | null;
  className?: string;
  textClassName?: string;
}> = ({ name, photoUrl, className = "w-10 h-10", textClassName = "text-xs" }) => {
  const url = usePhotoUrl(photoUrl);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  if (url && url !== failedUrl) {
    return (
      <img
        src={url}
        alt={name}
        onError={() => setFailedUrl(url)}
        className={`${className} rounded-full object-cover shrink-0`}
      />
    );
  }
  return (
    <div
      aria-label={name}
      className={`${className} ${textClassName} rounded-full bg-navy-50 dark:bg-navy-800 text-navy-800 dark:text-gold-400 font-bold flex items-center justify-center shrink-0`}
    >
      {initials(name)}
    </div>
  );
};

const VIEW_MAX = 264; // काटने वाले गोले का अधिकतम आकार (पर्दे पर, px)
// छोटे phone पर गोला पर्दे से बड़ा न हो, वरना किनारा कट जाता है।
const cropViewSize = (): number =>
  Math.max(
    200,
    Math.min(
      VIEW_MAX,
      (typeof window !== "undefined" ? window.innerWidth : VIEW_MAX) - 72
    )
  );
const OUT = 300; // तैयार फ़ोटो 300x300
const MAX_BYTES = 30 * 1024; // 30KB से कम

interface CropState {
  url: string;
  img: HTMLImageElement;
  w: number;
  h: number;
  zoom: number;
  x: number;
  y: number;
}

const clampOffset = (c: CropState, view: number): CropState => {
  const base = view / Math.min(c.w, c.h);
  const dw = c.w * base * c.zoom;
  const dh = c.h * base * c.zoom;
  const maxX = Math.max(0, (dw - view) / 2);
  const maxY = Math.max(0, (dh - view) / 2);
  return {
    ...c,
    x: Math.min(maxX, Math.max(-maxX, c.x)),
    y: Math.min(maxY, Math.max(-maxY, c.y)),
  };
};

/** गोले के अंदर का हिस्सा 300x300 JPEG (<30KB) बनाता है। */
async function exportCrop(c: CropState, view: number): Promise<Blob> {
  const base = view / Math.min(c.w, c.h);
  const scale = base * c.zoom; // पर्दे के px / असली px
  const srcSize = view / scale;
  const cx = c.w / 2 - c.x / scale;
  const cy = c.h / 2 - c.y / scale;
  const canvas = document.createElement("canvas");
  canvas.width = OUT;
  canvas.height = OUT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, OUT, OUT);
  ctx.drawImage(
    c.img,
    cx - srcSize / 2,
    cy - srcSize / 2,
    srcSize,
    srcSize,
    0,
    0,
    OUT,
    OUT
  );
  for (const quality of [0.86, 0.78, 0.68, 0.58, 0.48, 0.38, 0.28, 0.2, 0.14]) {
    const blob = await new Promise<Blob | null>((res) =>
      canvas.toBlob(res, "image/jpeg", quality)
    );
    if (blob && blob.size < MAX_BYTES) return blob;
  }
  throw new Error("Photo could not be prepared");
}

/**
 * फ़ोटो चुनना (camera/gallery) + गोल crop — साझा हिस्सा।
 * फ़ाइल चुनते ही crop खुलता है; तैयार 300x300 (<30KB) Blob onBlob को
 * जाता है। onBlob false लौटाए तो crop खुला रहता है (फिर प्रयास के लिए)।
 */
function usePhotoCropPicker(
  hi: boolean,
  onBlob: (blob: Blob) => Promise<boolean> | boolean
) {
  const { toast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [crop, setCrop] = useState<CropState | null>(null);
  const [view, setView] = useState<number>(VIEW_MAX);
  const [busy, setBusy] = useState(false);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinchDist = useRef<number | null>(null);


  useEffect(
    () => () => {
      if (crop) URL.revokeObjectURL(crop.url);
    },
    // सिर्फ़ बंद होने पर; crop बदलने पर नीचे स्वयं संभाला जाता है
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );


  const pickFile = (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast(
        hi ? "कृपया फ़ोटो वाली फ़ाइल चुनिए।" : "Please choose an image file.",
        { tone: "error" }
      );
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      toast(
        hi
          ? "फ़ोटो बहुत बड़ी है — 20 MB से छोटी फ़ोटो चुनिए।"
          : "The photo is too large — please choose one under 20 MB.",
        { tone: "error" }
      );
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const v = cropViewSize();
      setView(v);
      setCrop(
        clampOffset(
          {
            url,
            img,
            w: img.naturalWidth,
            h: img.naturalHeight,
            zoom: 1,
            x: 0,
            y: 0,
          },
          v
        )
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      toast(
        hi ? "यह फ़ोटो खुल नहीं सकी। दूसरी चुनिए।" : "This photo could not be opened. Please choose another.",
        { tone: "error" }
      );
    };
    img.src = url;
  };

  const closeCrop = () => {
    if (crop) URL.revokeObjectURL(crop.url);
    pointers.current.clear();
    pinchDist.current = null;
    setCrop(null);
  };

  const confirmCrop = async () => {
    if (!crop || busy) return;
    setBusy(true);
    try {
      const blob = await exportCrop(crop, view);
      if ((await onBlob(blob)) !== false) closeCrop();
    } catch {
      toast(
        hi ? "फ़ोटो तैयार नहीं हो सकी। फिर प्रयास कीजिए।" : "The photo could not be prepared. Please try again.",
        { tone: "error" }
      );
    } finally {
      setBusy(false);
    }
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = Array.from(pointers.current.values());
      pinchDist.current = Math.hypot(a.x - b.x, a.y - b.y);
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev || !crop) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = Array.from(pointers.current.values());
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinchDist.current && dist > 0) {
        const zoom = Math.min(
          4,
          Math.max(1, crop.zoom * (dist / pinchDist.current))
        );
        setCrop(clampOffset({ ...crop, zoom }, view));
      }
      pinchDist.current = dist;
      return;
    }
    setCrop(
      clampOffset(
        {
          ...crop,
          x: crop.x + (e.clientX - prev.x),
          y: crop.y + (e.clientY - prev.y),
        },
        view
      )
    );
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinchDist.current = null;
  };

  const base = crop ? view / Math.min(crop.w, crop.h) : 1;
  const dispW = crop ? crop.w * base * crop.zoom : 0;
  const dispH = crop ? crop.h * base * crop.zoom : 0;

  const openPicker = () => fileRef.current?.click();

  const fileInput = (
    <input
      ref={fileRef}
      type="file"
      accept="image/*"
      className="hidden"
      onChange={(e) => {
        pickFile(e.target.files?.[0]);
        e.target.value = "";
      }}
    />
  );

  const cropSheet = (
      <Sheet
        open={!!crop}
        onClose={closeCrop}
        title={hi ? "फ़ोटो काटिए" : "Crop Photo"}
        subtitle={
          hi
            ? "उँगली से खींचकर चेहरा गोले में लाइए, नीचे से बड़ा-छोटा कीजिए।"
            : "Drag to bring the face into the circle; use the slider to zoom."
        }
        size="sm"
        footer={
          <>
            <Button type="button" variant="secondary" onClick={closeCrop}>
              {hi ? "रद्द कीजिए" : "Cancel"}
            </Button>
            <Button type="button" onClick={confirmCrop} disabled={busy}>
              {busy
                ? hi
                  ? "तैयार हो रही है..."
                  : "Preparing..."
                : hi
                  ? "यही फ़ोटो रखिए"
                  : "Use This Photo"}
            </Button>
          </>
        }
      >
        {crop && (
          <div className="space-y-4">
            <div
              className="relative mx-auto overflow-hidden rounded-full bg-slate-900 touch-none select-none cursor-grab active:cursor-grabbing"
              style={{ width: view, height: view, maxWidth: "100%" }}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              onWheel={(e) =>
                setCrop(
                  clampOffset(
                    {
                      ...crop,
                      zoom: Math.min(
                        4,
                        Math.max(1, crop.zoom * (e.deltaY < 0 ? 1.08 : 0.92))
                      ),
                    },
                    view
                  )
                )
              }
            >
              <img
                src={crop.url}
                alt=""
                draggable={false}
                className="absolute pointer-events-none"
                style={{
                  width: dispW,
                  height: dispH,
                  left: view / 2 - dispW / 2 + crop.x,
                  top: view / 2 - dispH / 2 + crop.y,
                  maxWidth: "none",
                }}
              />
              <div className="absolute inset-0 rounded-full ring-2 ring-white/70 pointer-events-none" />
            </div>
            <label className="block">
              <span className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                {hi ? "बड़ा — छोटा" : "Zoom"}
              </span>
              <input
                type="range"
                min={1}
                max={4}
                step={0.01}
                value={crop.zoom}
                onChange={(e) =>
                  setCrop(
                    clampOffset(
                      { ...crop, zoom: Number(e.target.value) },
                      view
                    )
                  )
                }
                className="w-full accent-emerald-700"
                aria-label={hi ? "फ़ोटो बड़ा-छोटा कीजिए" : "Zoom photo"}
              />
            </label>
          </div>
        )}
      </Sheet>
  );

  return { openPicker, fileInput, cropSheet, busy };
}

export const PhotoField: React.FC<{
  name: string;
  photoUrl?: string | null;
  change: PhotoChange;
  onChange: (change: PhotoChange) => void;
  hi: boolean;
  canEdit?: boolean;
}> = ({ name, photoUrl, change, onChange, hi, canEdit = true }) => {
  const [pendingUrl, setPendingUrl] = useState<string | null>(null);
  const [failedPreview, setFailedPreview] = useState<string | null>(null);
  const existingUrl = usePhotoUrl(change.remove ? null : photoUrl);
  const { openPicker, fileInput, cropSheet } = usePhotoCropPicker(hi, (blob) => {
    onChange({ blob, remove: false });
    return true;
  });

  useEffect(() => {
    if (!change.blob) {
      setPendingUrl(null);
      return;
    }
    const url = URL.createObjectURL(change.blob);
    setPendingUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [change.blob]);

  const previewUrl = pendingUrl || existingUrl;

  return (
    <div>
      <span className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
        {hi ? "फ़ोटो" : "Photo"}
      </span>
      <div className="flex items-center gap-3">
        <button
          type="button"
          disabled={!canEdit}
          onClick={openPicker}
          title={
            canEdit
              ? hi
                ? "फ़ोटो पर दबाकर camera/gallery से बदलिए"
                : "Tap the photo to change it from camera/gallery"
              : undefined
          }
          aria-label={
            canEdit
              ? hi
                ? "फ़ोटो बदलिए"
                : "Change photo"
              : name
          }
          className={`relative shrink-0 rounded-full ${
            canEdit ? "cursor-pointer" : "cursor-default"
          }`}
        >
          {previewUrl && previewUrl !== failedPreview ? (
            <img
              src={previewUrl}
              alt={name}
              onError={() => setFailedPreview(previewUrl)}
              className="w-16 h-16 rounded-full object-cover shrink-0"
            />
          ) : (
            <div className="w-16 h-16 rounded-full bg-navy-50 dark:bg-navy-800 text-navy-800 dark:text-gold-400 text-base font-bold flex items-center justify-center shrink-0">
              {initials(name || "?")}
            </div>
          )}
          {canEdit && (
            <span className="absolute bottom-0 right-0 w-6 h-6 rounded-full bg-emerald-700 text-white ring-2 ring-white dark:ring-slate-900 flex items-center justify-center">
              <Camera size={13} />
            </span>
          )}
        </button>
        {canEdit && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={openPicker}
            >
              <Camera size={14} />
              {previewUrl
                ? hi
                  ? "फ़ोटो बदलिए"
                  : "Change Photo"
                : hi
                  ? "फ़ोटो लगाइए"
                  : "Add Photo"}
            </Button>
            {(previewUrl || change.blob) && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => onChange({ blob: null, remove: !!photoUrl })}
              >
                <Trash2 size={14} />
                {hi ? "फ़ोटो हटाइए" : "Remove Photo"}
              </Button>
            )}
            <span className="text-[11px] text-slate-500">
              {hi
                ? "फ़ोटो पर दबाइए — camera/gallery से चुनकर गोल कटेगी, 300×300, 30KB से कम।"
                : "Tap the photo — pick from camera/gallery; cropped in a circle to 300×300, under 30 KB."}
            </span>
          </div>
        )}
      </div>
      {fileInput}
      {cropSheet}
    </div>
  );
};

/**
 * सूची/प्रोफ़ाइल की फ़ोटो पर सीधा दबाकर बदलना — पुराने system जैसा।
 * दबाते ही camera/gallery खुलता है, चुनते ही गोल crop, फिर 300x300
 * (<30KB) होकर सीधे सहेज जाती है; form खोलना नहीं पड़ता।
 * canEdit न हो तो सिर्फ़ फ़ोटो दिखती है।
 */
export const EditableAvatar: React.FC<{
  name: string;
  photoUrl?: string | null;
  kind: PhotoKind;
  recordId?: string | null;
  hi: boolean;
  canEdit?: boolean;
  className?: string;
  textClassName?: string;
  onSaved?: (path: string) => void | Promise<void>;
}> = ({
  name,
  photoUrl,
  kind,
  recordId,
  hi,
  canEdit = false,
  className = "w-10 h-10",
  textClassName = "text-xs",
  onSaved,
}) => {
  const { toast } = useToast();
  const [saved, setSaved] = useState<{ id: string; path: string } | null>(null);
  const editable = canEdit && !!recordId;

  // सूची ताज़ा होकर नई फ़ोटो आ जाए तो स्थानीय प्रति छोड़ दीजिए
  useEffect(() => {
    if (saved && photoUrl === saved.path) setSaved(null);
  }, [photoUrl, saved]);

  const { openPicker, fileInput, cropSheet, busy } = usePhotoCropPicker(
    hi,
    async (blob) => {
      if (!recordId) return false;
      try {
        const path = await uploadPhoto(kind, recordId, blob, photoUrl);
        setSaved({ id: recordId, path });
        toast(hi ? "फ़ोटो सहेज गई।" : "Photo saved.");
        await onSaved?.(path);
        return true;
      } catch {
        toast(
          hi
            ? "फ़ोटो सहेज नहीं सकी। फिर प्रयास कीजिए।"
            : "The photo could not be saved. Please try again.",
          { tone: "error" }
        );
        return false;
      }
    }
  );

  const effectiveUrl =
    saved && recordId && saved.id === recordId ? saved.path : photoUrl;

  if (!editable) {
    return (
      <Avatar
        name={name}
        photoUrl={effectiveUrl}
        className={className}
        textClassName={textClassName}
      />
    );
  }

  return (
    <>
      <button
        type="button"
        disabled={busy}
        onClick={(e) => {
          e.stopPropagation();
          openPicker();
        }}
        title={
          hi
            ? "फ़ोटो पर दबाकर camera/gallery से बदलिए"
            : "Tap the photo to change it from camera/gallery"
        }
        aria-label={hi ? `${name} की फ़ोटो बदलिए` : `Change photo of ${name}`}
        className="relative shrink-0 rounded-full cursor-pointer disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-emerald-600"
      >
        <Avatar
          name={name}
          photoUrl={effectiveUrl}
          className={className}
          textClassName={textClassName}
        />
        <span className="absolute -bottom-0.5 -right-0.5 w-[18px] h-[18px] rounded-full bg-emerald-700 text-white ring-2 ring-white dark:ring-slate-900 flex items-center justify-center pointer-events-none">
          {busy ? (
            <Loader2 size={10} className="animate-spin" />
          ) : (
            <Camera size={10} />
          )}
        </span>
      </button>
      {fileInput}
      {cropSheet}
    </>
  );
};
