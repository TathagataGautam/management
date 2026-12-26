// Document ki branded JPEG chhavi — purane manage system jaisi.
// Screen par dikhne wale document hisse ko SVG foreignObject se
// canvas par utaarkar JPEG banata hai; page ki CSS saath jati hai
// taaki rang/roop waisa hi rahe. Koi nayi library nahi.
//
// Mobile par share/download rukne ki wajah (21 Dec 2026 jaanch):
// SVG ko <img> me daalne par browser bahari tasveerein (logo/photo
// ke URL) load hi nahi karta, aur aisi SVG canvas ko "taint" kar
// deti hai — phir canvas.toBlob SecurityError deta hai, isliye
// share aur download dono chup-chaap fail ho jate the.
// Ilaaj: har tasveer ko pehle data-URL me badlo (na bane to hata
// do), CSS se bahari url()/@font-face hatao, aur phir bhi fail
// ho to bina tasveer ke ek baar aur koshish karo.
//
// Doosri wajah (23 Dec 2026 jaanch): SVG <img> me XML ki tarah
// padha jata hai. Page ki CSS me kachche & aur < hote hain
// (jaise .[\&\>\*] selector aur @media (width<=767px)) —
// <style> me seedha daalne se poora SVG kharab ho jata tha aur
// img load hi nahi hota tha, dono koshish fail. Ilaaj: CSS ko
// CDATA me lapeto.

const TRANSPARENT_PIXEL =
  "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==";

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
  // Bahari font/image ke url() SVG ke andar load nahi hote aur
  // canvas ko taint karte hain — hata dijiye. Data-URL wale rahen.
  css = css
    .replace(/@font-face\s*\{[^}]*\}/g, "")
    .replace(/url\(\s*(?!data:)['"]?[^)'"]*['"]?\s*\)/g, "none");
  return css;
};

const blobToDataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

const blobToBase64 = async (blob: Blob): Promise<string> =>
  (await blobToDataUrl(blob)).split(",")[1] || "";

/** Tasveer ko data-URL me badlo; na bane to pardarshi pixel. */
const inlineImageSrc = async (src: string): Promise<string> => {
  if (!src || src.startsWith("data:")) return src || TRANSPARENT_PIXEL;
  try {
    const res = await fetch(src, { mode: "cors", credentials: "omit" });
    if (!res.ok) throw new Error(`image ${res.status}`);
    return await blobToDataUrl(await res.blob());
  } catch {
    return TRANSPARENT_PIXEL;
  }
};

/** Clone ki saari tasveerein data-URL karo (ya hatao). */
const prepareClone = async (
  el: HTMLElement,
  width: number,
  stripImages: boolean
): Promise<HTMLElement> => {
  const clone = el.cloneNode(true) as HTMLElement;
  clone.setAttribute("xmlns", "http://www.w3.org/1999/xhtml");
  clone.style.width = `${width}px`;
  clone.style.margin = "0";
  // Button/script chhavi me nahi chahiye
  clone
    .querySelectorAll("button, script, .no-print")
    .forEach((n) => n.remove());
  const imgs = Array.from(clone.querySelectorAll("img"));
  await Promise.all(
    imgs.map(async (img) => {
      const src = img.getAttribute("src") || "";
      img.removeAttribute("srcset");
      img.setAttribute(
        "src",
        stripImages ? TRANSPARENT_PIXEL : await inlineImageSrc(src)
      );
    })
  );
  // Inline style me bahari background-image bhi taint karta hai
  clone.querySelectorAll<HTMLElement>("[style]").forEach((n) => {
    const style = n.getAttribute("style") || "";
    if (/url\(\s*(?!data:)/.test(style)) {
      n.setAttribute(
        "style",
        style.replace(/url\(\s*(?!data:)['"]?[^)'"]*['"]?\s*\)/g, "none")
      );
    }
  });
  return clone;
};

const renderJpeg = async (
  el: HTMLElement,
  stripImages: boolean,
  stripCss = false
): Promise<Blob> => {
  const width = Math.max(320, Math.ceil(el.scrollWidth || el.clientWidth || 794));
  const height = Math.max(200, Math.ceil(el.scrollHeight || el.clientHeight || 600));
  const clone = await prepareClone(el, width, stripImages);
  const css = stripCss ? "" : collectCss();
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">` +
    `<foreignObject x="0" y="0" width="${width}" height="${height}">` +
    `<div xmlns="http://www.w3.org/1999/xhtml" style="background:#ffffff;width:${width}px">` +
    // CSS CDATA me: uske & aur < SVG ke XML ko na todein
    `<style><![CDATA[${css.replace(/]]>/g, "")}]]></style>` +
    new XMLSerializer().serializeToString(clone) +
    `</div></foreignObject></svg>`;
  const url = URL.createObjectURL(
    new Blob([svg], { type: "image/svg+xml;charset=utf-8" })
  );
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(
        () => reject(new Error("image render timeout")),
        15000
      );
      img.onload = () => {
        window.clearTimeout(timer);
        resolve();
      };
      img.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error("image render failed"));
      };
      img.src = url;
    });
    // Canvas phone ki seema me rakho (badi chhavi = fail)
    let scale = Math.min(2, 1080 / width);
    const maxSide = 3200;
    if (width * scale > maxSide) scale = maxSide / width;
    if (height * scale > maxSide) scale = Math.min(scale, maxSide / height);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("canvas unavailable");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => {
      try {
        canvas.toBlob(resolve, "image/jpeg", 0.86);
      } catch {
        resolve(null);
      }
    });
    if (!blob) throw new Error("jpeg failed");
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
};

/** Diye gaye hisse ki JPEG chhavi (lagbhag 1080px chaudi). */
export async function elementToJpegBlob(el: HTMLElement): Promise<Blob> {
  try {
    return await renderJpeg(el, false);
  } catch {
    // Tasveer ki wajah se ruka ho to bina tasveer ke phir koshish —
    // raseed ka hisaab har haal me jana chahiye.
    try {
      return await renderJpeg(el, true);
    } catch {
      // Aakhri koshish: bina page-CSS ke (sirf inline style) —
      // sajawat kam ho sakti hai, par chhavi banegi zaroor.
      return renderJpeg(el, true, true);
    }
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
    // User-activation khatm / share band — bulane wala download dega
  }
  return false;
}


/** Bani hui chhavi screen par dikhao — download ruk jaye to yahi pakka rasta hai. */
const showImagePreview = (url: string, filename: string): void => {
  document.getElementById("doc-image-preview")?.remove();
  const box = document.createElement("div");
  box.id = "doc-image-preview";
  box.style.cssText =
    "position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.85);overflow:auto;padding:16px;text-align:center";
  const bar = document.createElement("div");
  bar.style.cssText = "display:flex;gap:10px;justify-content:center;margin-bottom:12px;flex-wrap:wrap";
  const save = document.createElement("a");
  save.href = url; save.download = filename; save.textContent = "छवि सहेजिए";
  save.style.cssText = "background:#15803d;color:#fff;padding:12px 20px;border-radius:10px;font-weight:700;text-decoration:none";
  const close = document.createElement("button");
  close.textContent = "बंद कीजिए";
  close.style.cssText = "background:#fff;color:#111;padding:12px 20px;border-radius:10px;font-weight:700;border:0";
  close.onclick = () => box.remove();
  const hint = document.createElement("p");
  hint.textContent = "छवि पर देर तक दबाकर भी सहेज सकते हैं।";
  hint.style.cssText = "color:#fff;margin:0 0 12px";
  const img = document.createElement("img");
  img.src = url; img.alt = filename;
  img.style.cssText = "max-width:100%;height:auto;background:#fff;border-radius:8px";
  bar.append(save, close);
  box.append(bar, hint, img);
  document.body.appendChild(box);
};

/** Chhavi seedha download kijiye (app me bridge se sajha bhi chalega). */
export async function downloadElementImage(
  el: HTMLElement,
  filename: string
): Promise<void> {
  const blob = await elementToJpegBlob(el);
  // Android app (WebView) me a[download] aksar chup-chaap rukta hai.
  // Naye app me saveFile seedha Downloads me sahajta hai; purane
  // app me shareFile (share sheet) hi pakka rasta hai.
  try {
    if (window.AndroidSms?.saveFile) {
      const b64 = await blobToBase64(blob);
      if (window.AndroidSms.saveFile(b64, filename, "image/jpeg")) return;
    }
    if (window.AndroidSms?.shareFile) {
      const b64 = await blobToBase64(blob);
      if (window.AndroidSms.shareFile(b64, filename, "image/jpeg")) return;
    }
  } catch {
    // bridge fail ho to neeche wala rasta
  }
  const url = URL.createObjectURL(blob);
  // Browser me download chup-chaap ruk sakta hai — chhavi screen
  // par bhi khol do taaki lamba dabakar / button se sahaj sakein.
  showImagePreview(url, filename);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Kuch Android browser download shuru hone me samay lete hain;
  // URL jaldi band karne se file adhoori reh jati hai.
  setTimeout(() => URL.revokeObjectURL(url), 600000);
}
