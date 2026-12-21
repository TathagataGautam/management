export const ACADEMY_INFO = {
  nameEn: "Tathagata PSC Academy",
  nameHi: "तथागत PSC Academy",
  shortName: "TPA Manage",
  addressEn:
    "Ward No. 04, Durga Mandap, Jail Road, Ramanujganj, District Balrampur (Chhattisgarh)",
  addressHi:
    "वार्ड नंबर 04, दुर्गा मंडप, जेल रोड, रामानुजगंज, ज़िला बलरामपुर (छत्तीसगढ़)",
  phone: "89594 83233",
  phoneRaw: "8959483233",
  website: "academy.tathagatapsc.in",
  defaultLogo: "./academy-logo.jpg",
};

export const DEFAULT_ADMISSION_TERMS_EN = [
  "Fees are due by the 7th of every month; a late fee of ₹100 applies thereafter.",
  "For mid-month admissions or exits, tuition is prorated for active days only.",
  "Short absences are non-refundable; please notify the academy in advance for extended breaks.",
  "Batch schedules and timings are managed by the academy with advance notice for changes.",
  "Students are responsible for their own study supplies and academy property.",
  "Notify the office immediately if mobile number or residential address changes.",
  "Clear pending dues and inform the office before formally discontinuing enrollment.",
];

export const DEFAULT_JOINING_TERMS_EN = [
  "Please arrive slightly before scheduled class hours so sessions begin on time.",
  "Mark batch attendance daily and help maintain accurate fee records.",
  "Request leave in advance whenever possible so alternate coverage can be arranged.",
  "Keep student and parent details strictly confidential within the academy.",
  "Handle academy books, equipment, and premises responsibly.",
  "Provide at least 15 days notice prior to stepping down so classes continue smoothly.",
  "Salary is disbursed monthly on schedule; any active advance adjusts automatically.",
];

export const todayISO = (): string =>
  new Date().toLocaleDateString("en-CA");

export const monthISO = (offsetMonths = 0): string => {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() + offsetMonths);
  return d.toLocaleDateString("en-CA").slice(0, 7);
};

export const formatINR = (amount: number | string | null | undefined): string => {
  const n = Number(amount || 0);
  if (!Number.isFinite(n)) return "₹0";
  return `₹${Math.round(n).toLocaleString("en-IN")}`;
};

export const formatDate = (iso?: string | null, lang: "en" | "hi" = "en"): string => {
  if (!iso) return "—";
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(lang === "hi" ? "hi-IN" : "en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

export const formatMonthLabel = (ym: string, lang: "en" | "hi" = "en"): string => {
  if (!ym || ym.length < 7) return ym || "—";
  const d = new Date(`${ym.slice(0, 7)}-01T00:00:00`);
  if (Number.isNaN(d.getTime())) return ym;
  return d.toLocaleDateString(lang === "hi" ? "hi-IN" : "en-IN", {
    month: "short",
    year: "numeric",
  });
};

export const makeReceiptNo = (prefix = "TPA"): string => {
  const yr = new Date().getFullYear();
  const rnd = Math.floor(1000 + Math.random() * 9000);
  return `${prefix}-${yr}-${rnd}`;
};

export const initials = (name?: string | null): string => {
  if (!name) return "TP";
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return (parts[0]?.[0] || "") + (parts[1]?.[0] || parts[0]?.[1] || "");
};

// Student/parent/library/salary portal link hamesha canonical
// domain par https ke saath — SMS/WhatsApp me bina https wala
// link kai phone par tappable nahi banta, aur Admin ne jis
// domain (manage/web) se khola ho wahi link me chala jata tha.
export const portalLinkUrl = (token: string): string =>
  `https://management.tathagatapsc.in/?${token}`;

export const whatsappUrl = (mobile?: string | null, text?: string): string => {
  const digits = String(mobile || "").replace(/\D/g, "");
  const phone = digits.length === 10 ? `91${digits}` : digits;
  const msg = encodeURIComponent(text || "");
  return `https://wa.me/${phone}?text=${msg}`;
};

export const cleanCSVCell = (v: unknown): string => {
  let s = v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
  // Excel formula injection rok: = + - @ se shuru cell ko text banao
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
};

export const toCSV = (rows: Record<string, unknown>[]): string => {
  if (!rows.length) return "";
  const headers = Array.from(
    rows.reduce((set, row) => {
      Object.keys(row).forEach((k) => set.add(k));
      return set;
    }, new Set<string>())
  );
  const lines = [
    headers.map(cleanCSVCell).join(","),
    ...rows.map((r) => headers.map((h) => cleanCSVCell(r[h])).join(",")),
  ];
  return "\uFEFF" + lines.join("\r\n");
};

export const downloadBlob = (filename: string, blob: Blob): void => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export const downloadFile = (filename: string, content: string, mime = "text/csv;charset=utf-8"): void => {
  downloadBlob(filename, new Blob([content], { type: mime }));
};

export const parseCSV = (text: string): Record<string, string>[] => {
  const clean = text.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && next === "\n") i++;
      row.push(cell);
      if (row.some((x) => x !== "")) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  row.push(cell);
  if (row.some((x) => x !== "")) rows.push(row);
  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => h.trim());
  return rows.slice(1).map((r) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      if (h) obj[h] = r[idx] ?? "";
    });
    return obj;
  });
};

export async function compressImage(
  file: File,
  maxDim = 320,
  quality = 0.78
): Promise<{ blob: Blob; dataUrl: string }> {
  const img = new Image();
  const objUrl = URL.createObjectURL(file);
  await new Promise<void>((res, rej) => {
    img.onload = () => res();
    img.onerror = () => rej(new Error("Could not read image"));
    img.src = objUrl;
  });
  URL.revokeObjectURL(objUrl);

  const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  ctx.drawImage(img, 0, 0, w, h);

  const dataUrl = canvas.toDataURL("image/jpeg", quality);
  const blob = await new Promise<Blob>((res, rej) =>
    canvas.toBlob(
      (b) => (b ? res(b) : rej(new Error("Compression failed"))),
      "image/jpeg",
      quality
    )
  );
  return { blob, dataUrl };
}

export const cn = (...classes: Array<string | false | null | undefined>): string =>
  classes.filter(Boolean).join(" ");

// SMS ginati: Devanagari (Unicode/UCS-2) 70 akshar = 1 SMS, uske baad
// har 67 par ek aur; English (GSM) 160 = 1 SMS, uske baad har 153 par ek aur.
export const computeSmsStats = (
  text: string
): { chars: number; segments: number; encoding: "GSM" | "Unicode"; limit: number } => {
  const s = text || "";
  const isUnicode = /[^\u0000-\u007F]/.test(s);
  const chars = s.length;
  if (chars === 0) {
    return { chars: 0, segments: 0, encoding: isUnicode ? "Unicode" : "GSM", limit: isUnicode ? 70 : 160 };
  }
  if (isUnicode) {
    const segments = chars <= 70 ? 1 : Math.ceil(chars / 67);
    return { chars, segments, encoding: "Unicode", limit: chars <= 70 ? 70 : segments * 67 };
  }
  const segments = chars <= 160 ? 1 : Math.ceil(chars / 153);
  return { chars, segments, encoding: "GSM", limit: chars <= 160 ? 160 : segments * 153 };
};
