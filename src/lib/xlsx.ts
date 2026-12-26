// Halki XLSX (Excel) likhai/padhai — koi bahari library nahi.
// XLSX asal me zip ke andar XML hota hai; yahan zip "store"
// (bina compression) likha jata hai aur padhte samay store +
// deflate dono chalte hain (browser ka DecompressionStream),
// taaki Excel me kholkar save ki gayi file bhi restore ho sake.
//
// Cell ke niyam (backup/restore dono taraf ek jaise):
// - number/boolean apne asal roop me, khali = khali cell
// - object/array (jsonb) "json:{...}" likha jata hai, restore par
//   wapas object ban jata hai — aam text se takrao nahi hota
// - baaki sab text jaisa hai waisa

export type XlsxCell = string | number | boolean | null;
export interface XlsxSheet {
  name: string;
  rows: XlsxCell[][];
}

const JSON_PREFIX = "json:";

const escXml = (s: string): string =>
  s
    // XML me na chalne wale control akshar hata dijiye (tab/newline bachein)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const colName = (idx: number): string => {
  let n = idx + 1;
  let out = "";
  while (n > 0) {
    const r = (n - 1) % 26;
    out = String.fromCharCode(65 + r) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
};

const colIndex = (ref: string): number => {
  let n = 0;
  for (const ch of ref) {
    if (ch >= "A" && ch <= "Z") n = n * 26 + (ch.charCodeAt(0) - 64);
    else break;
  }
  return n - 1;
};

// Sheet ka naam: 31 akshar tak, []:*?/\ nahi chalega
const safeSheetName = (name: string, used: Set<string>): string => {
  let base = name.replace(/[[\]:*?/\\]/g, "_").trim().slice(0, 31) || "Sheet";
  let out = base;
  let i = 2;
  while (used.has(out.toLowerCase())) {
    const suffix = ` (${i++})`;
    out = base.slice(0, 31 - suffix.length) + suffix;
  }
  used.add(out.toLowerCase());
  return out;
};

const cellXml = (value: XlsxCell, ref: string): string => {
  if (value === null || value === undefined || value === "") return "";
  if (typeof value === "number") {
    return Number.isFinite(value)
      ? `<c r="${ref}"><v>${value}</v></c>`
      : `<c r="${ref}" t="inlineStr"><is><t>${escXml(String(value))}</t></is></c>`;
  }
  if (typeof value === "boolean")
    return `<c r="${ref}" t="b"><v>${value ? 1 : 0}</v></c>`;
  return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escXml(value)}</t></is></c>`;
};

const sheetXml = (rows: XlsxCell[][]): string => {
  // Column ki chaudai sabse lambe cell ke hisab se, taaki Excel
  // kholte hi naam/rashi kate bina padhi ja sake.
  const widths: number[] = [];
  for (const row of rows)
    row.forEach((v, c) => {
      if (v === null || v === undefined) return;
      const len = String(v).length;
      if (len > (widths[c] || 0)) widths[c] = len;
    });
  const cols = widths.length
    ? `<cols>${widths
        .map(
          (w, c) =>
            `<col min="${c + 1}" max="${c + 1}" width="${Math.min(44, Math.max(10, w + 2))}" customWidth="1"/>`
        )
        .join("")}</cols>`
    : "";
  const body = rows
    .map((row, r) => {
      const cells = row
        .map((v, c) => cellXml(v, `${colName(c)}${r + 1}`))
        .filter(Boolean)
        .join("");
      return cells ? `<row r="${r + 1}">${cells}</row>` : "";
    })
    .filter(Boolean)
    .join("");
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` +
    `${cols}<sheetData>${body}</sheetData></worksheet>`
  );
};

// ---- Zip likhna (store, CRC32 ke saath) ----
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

const crc32 = (bytes: Uint8Array): number => {
  let crc = 0xffffffff;
  for (const b of bytes) crc = CRC_TABLE[(crc ^ b) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
};

export const buildZip = (files: Array<{ name: string; data: Uint8Array }>, mime = "application/zip"): Blob => zipStore(files, mime);
const zipStore = (files: Array<{ name: string; data: Uint8Array }>, mime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"): Blob => {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  // DOS samay: 1980-01-01 (asal tarikh summary sheet me likhi hoti hai)
  const dosTime = 0;
  const dosDate = 0x21;
  for (const f of files) {
    const nameBytes = enc.encode(f.name);
    const crc = crc32(f.data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // UTF-8 naam
    local.setUint16(8, 0, true); // store
    local.setUint16(10, dosTime, true);
    local.setUint16(12, dosDate, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, f.data.length, true);
    local.setUint32(22, f.data.length, true);
    local.setUint16(26, nameBytes.length, true);
    chunks.push(new Uint8Array(local.buffer), nameBytes, f.data);

    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true);
    cen.setUint16(4, 20, true);
    cen.setUint16(6, 20, true);
    cen.setUint16(8, 0x0800, true);
    cen.setUint16(10, 0, true);
    cen.setUint16(12, dosTime, true);
    cen.setUint16(14, dosDate, true);
    cen.setUint32(16, crc, true);
    cen.setUint32(20, f.data.length, true);
    cen.setUint32(24, f.data.length, true);
    cen.setUint16(28, nameBytes.length, true);
    cen.setUint32(42, offset, true);
    central.push(new Uint8Array(cen.buffer), nameBytes);
    offset += 30 + nameBytes.length + f.data.length;
  }
  const centralSize = central.reduce((s, c) => s + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);
  return new Blob(
    [...chunks, ...central, new Uint8Array(end.buffer)] as BlobPart[],
    {
      type: mime,
    }
  );
};

export const buildXlsx = (sheets: XlsxSheet[]): Blob => {
  const used = new Set<string>();
  const named = sheets.map((s) => ({
    name: safeSheetName(s.name, used),
    rows: s.rows,
  }));
  const enc = new TextEncoder();
  const contentTypes =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
    named
      .map(
        (_, i) =>
          `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
      )
      .join("") +
    `</Types>`;
  const rels =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
    `</Relationships>`;
  const workbook =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ` +
    `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>` +
    named
      .map(
        (s, i) =>
          `<sheet name="${escXml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`
      )
      .join("") +
    `</sheets></workbook>`;
  const workbookRels =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    named
      .map(
        (_, i) =>
          `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`
      )
      .join("") +
    `</Relationships>`;
  return zipStore([
    { name: "[Content_Types].xml", data: enc.encode(contentTypes) },
    { name: "_rels/.rels", data: enc.encode(rels) },
    { name: "xl/workbook.xml", data: enc.encode(workbook) },
    { name: "xl/_rels/workbook.xml.rels", data: enc.encode(workbookRels) },
    ...named.map((s, i) => ({
      name: `xl/worksheets/sheet${i + 1}.xml`,
      data: enc.encode(sheetXml(s.rows)),
    })),
  ]);
};

// Table ke record -> sheet ki panktiyaan (pehli pankti = khane ke naam)
export const rowsToSheet = (
  name: string,
  rows: Record<string, unknown>[]
): XlsxSheet => {
  const headers: string[] = [];
  for (const row of rows)
    for (const k of Object.keys(row)) if (!headers.includes(k)) headers.push(k);
  return {
    name,
    rows: [
      headers,
      ...rows.map((row) =>
        headers.map((h) => {
          const v = row[h];
          if (v === null || v === undefined) return null;
          if (typeof v === "number" || typeof v === "boolean") return v;
          if (typeof v === "object") return JSON_PREFIX + JSON.stringify(v);
          return String(v);
        })
      ),
    ],
  };
};

// ---- Zip / XLSX padhna (restore ke liye) ----
const inflateRaw = async (bytes: Uint8Array): Promise<Uint8Array> => {
  const stream = new Blob([bytes as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
};

export const unzip = async (
  buf: ArrayBuffer
): Promise<Map<string, Uint8Array>> => {
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);
  // End of central directory peeche se khojiye
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("not-a-zip");
  const count = view.getUint16(eocd + 10, true);
  let pos = view.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const out = new Map<string, Uint8Array>();
  for (let n = 0; n < count; n++) {
    if (view.getUint32(pos, true) !== 0x02014b50) break;
    const method = view.getUint16(pos + 10, true);
    const compSize = view.getUint32(pos + 20, true);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const localOffset = view.getUint32(pos + 42, true);
    const name = dec.decode(bytes.subarray(pos + 46, pos + 46 + nameLen));
    // Local header se asal data ki jagah
    const lNameLen = view.getUint16(localOffset + 26, true);
    const lExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const comp = bytes.subarray(dataStart, dataStart + compSize);
    if (method === 0) out.set(name, comp.slice());
    else if (method === 8) out.set(name, await inflateRaw(comp.slice()));
    pos += 46 + nameLen + extraLen + commentLen;
  }
  return out;
};

const parseXml = (text: string): Document =>
  new DOMParser().parseFromString(text, "application/xml");

const cellValue = (
  cell: Element,
  shared: string[]
): string | number | boolean | null => {
  const type = cell.getAttribute("t");
  if (type === "inlineStr") {
    const t = cell.getElementsByTagName("t")[0];
    return t ? t.textContent ?? "" : "";
  }
  const v = cell.getElementsByTagName("v")[0]?.textContent;
  if (v === null || v === undefined || v === "") return null;
  if (type === "s") return shared[Number(v)] ?? "";
  if (type === "b") return v === "1" || v.toLowerCase() === "true";
  if (type === "str" || type === "e") return v;
  const num = Number(v);
  return Number.isFinite(num) ? num : v;
};

export interface ParsedXlsxSheet {
  name: string;
  rows: Record<string, unknown>[];
}

// XLSX file -> har sheet ke record (pehli pankti khane ke naam).
// "json:{...}" wale cell wapas object ban jate hain, khali = null.
export const parseXlsx = async (
  file: File | ArrayBuffer
): Promise<ParsedXlsxSheet[]> => {
  const files = await unzip(file instanceof ArrayBuffer ? file : await file.arrayBuffer());
  const dec = new TextDecoder();
  const workbookBytes = files.get("xl/workbook.xml");
  if (!workbookBytes) throw new Error("not-xlsx");
  const workbook = parseXml(dec.decode(workbookBytes));

  const relTargets = new Map<string, string>();
  const relBytes = files.get("xl/_rels/workbook.xml.rels");
  if (relBytes) {
    const rels = parseXml(dec.decode(relBytes));
    for (const rel of Array.from(rels.getElementsByTagName("Relationship"))) {
      const id = rel.getAttribute("Id");
      let target = rel.getAttribute("Target") || "";
      if (target.startsWith("/")) target = target.slice(1);
      else if (!target.startsWith("xl/")) target = `xl/${target}`;
      if (id) relTargets.set(id, target);
    }
  }

  const shared: string[] = [];
  const sharedBytes = files.get("xl/sharedStrings.xml");
  if (sharedBytes) {
    const doc = parseXml(dec.decode(sharedBytes));
    for (const si of Array.from(doc.getElementsByTagName("si"))) {
      shared.push(
        Array.from(si.getElementsByTagName("t"))
          .map((t) => t.textContent ?? "")
          .join("")
      );
    }
  }

  const sheets: ParsedXlsxSheet[] = [];
  const sheetEls = Array.from(workbook.getElementsByTagName("sheet"));
  for (let i = 0; i < sheetEls.length; i++) {
    const el = sheetEls[i];
    const name = el.getAttribute("name") || `Sheet${i + 1}`;
    const rid =
      el.getAttribute("r:id") ||
      el.getAttributeNS(
        "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
        "id"
      );
    const path =
      (rid && relTargets.get(rid)) || `xl/worksheets/sheet${i + 1}.xml`;
    const sheetBytes = files.get(path);
    if (!sheetBytes) {
      sheets.push({ name, rows: [] });
      continue;
    }
    const doc = parseXml(dec.decode(sheetBytes));
    const grid: Array<Array<string | number | boolean | null>> = [];
    for (const rowEl of Array.from(doc.getElementsByTagName("row"))) {
      const row: Array<string | number | boolean | null> = [];
      for (const cell of Array.from(rowEl.getElementsByTagName("c"))) {
        const ref = cell.getAttribute("r") || "";
        const idx = ref ? colIndex(ref) : row.length;
        while (row.length < idx) row.push(null);
        row[idx] = cellValue(cell, shared);
      }
      grid.push(row);
    }
    const headers = (grid[0] || []).map((h) =>
      h === null ? "" : String(h).trim()
    );
    const rows: Record<string, unknown>[] = [];
    for (const line of grid.slice(1)) {
      if (line.every((v) => v === null || v === "")) continue;
      const obj: Record<string, unknown> = {};
      headers.forEach((h, idx) => {
        if (!h) return;
        let v: unknown = line[idx] ?? null;
        if (v === "") v = null;
        if (typeof v === "string" && v.startsWith(JSON_PREFIX)) {
          try {
            v = JSON.parse(v.slice(JSON_PREFIX.length));
          } catch {
            // jaisa hai waisa rehne dijiye
          }
        }
        obj[h] = v;
      });
      rows.push(obj);
    }
    sheets.push({ name, rows });
  }
  return sheets;
};
