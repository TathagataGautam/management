// Document ki branded JPEG chhavi — purane manage system jaisi.
// Screen par dikhne wale document hisse ko SVG foreignObject se
// canvas par utaarkar JPEG banata hai; page ki CSS saath jati hai
// taaki rang/roop waisa hi rahe. Koi nayi library nahi.

const collectCss = (): string => {
  let css = "";
  try {
    for (const sheet of Array.from(document.styleSheets)) {
      try {
        for (const rule of Array.from(sheet.cssRules)) css += rule.cssText + "\n";
      } catch {
        // dusre origin ki sheet chhod dijiye
      }
    }
  } catch {
    // CSS na mile to bhi inline style se kaam chalega
  }
  return css;
};

const blobToBase64 = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || "").split(",")[1] || "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

/** Diye gaye hisse ki JPEG chhavi (lagbhag 1080px chaudi). */
export async function elementToJpegBlob(el: HTMLElement): Promise<Blob> {
  const width = Math.max(320, Math.ceil(el.scrollWidth || el.clientWidth || 794));
  const height = Math.max(200, Math.ceil(el.scrollHeight || el.clientHeight || 600));
  const clone = el.cloneNode(true) as HTMLElement;
  clone.setAttribute("xmlns", "http://www.w3.org/1999/xhtml");
  clone.style.width = `${width}px`;
  clone.style.margin = "0";
  const css = collectCss();
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">` +
    `<foreignObject x="0" y="0" width="${width}" height="${height}">` +
    `<div xmlns="http://www.w3.org/1999/xhtml" style="background:#ffffff;width:${width}px">` +
    `<style>${css.replace(/]]>/g, "")}</style>` +
    new XMLSerializer().serializeToString(clone) +
    `</div></foreignObject></svg>`;
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("image render failed"));
      img.src = url;
    });
    const scale = Math.min(2, 1080 / width);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("canvas unavailable");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.86)
    );
    if (!blob) throw new Error("jpeg failed");
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Chhavi sajha kijiye: Android app me shareFile bridge, browser me
 * navigator.share (file ke saath). Na ho to false — bulane wala
 * download ka rasta de.
 */
export async function shareElementImage(
  el: HTMLElement,
  filename: string,
  title: string
): Promise<boolean> {
  const blob = await elementToJpegBlob(el);
  try {
    if (window.AndroidSms?.shareFile) {
      const b64 = await blobToBase64(blob);
      if (window.AndroidSms.shareFile(b64, filename, "image/jpeg")) return true;
    }
  } catch {
    // bridge fail ho to neeche wala rasta
  }
  try {
    const file = new File([blob], filename, { type: "image/jpeg" });
    const nav = navigator as Navigator & {
      canShare?: (data: { files: File[] }) => boolean;
    };
    if (nav.share && (!nav.canShare || nav.canShare({ files: [file] }))) {
      await nav.share({ files: [file], title });
      return true;
    }
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") return true;
  }
  return false;
}

/** Chhavi seedha download kijiye. */
export async function downloadElementImage(
  el: HTMLElement,
  filename: string
): Promise<void> {
  const blob = await elementToJpegBlob(el);
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
