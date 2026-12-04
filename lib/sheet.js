/** Reading a spreadsheet file in the browser, without sending it anywhere and without a library.
 *  .xlsx is a zip of XML files; .csv is text. Both come back as rows of cells (strings or numbers).
 *  Only what Google Sheets / Excel actually write is handled: stored or deflated zip entries,
 *  shared and inline strings, numbers, booleans. Formulas are read as their saved value. */

const enc = new TextDecoder("utf-8");

/** All entries of a zip archive: { name → Uint8Array }. Throws on anything that isn't a zip. */
export async function unzip(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  // the end-of-central-directory record sits in the last 64 KB
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("not a zip file");
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out = {};
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error("broken zip directory");
    const method = dv.getUint16(p + 10, true), size = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true), extraLen = dv.getUint16(p + 30, true), commentLen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = enc.decode(b.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith("/")) continue;
    const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    const data = b.subarray(start, start + size);
    if (method === 0) out[name] = data;
    else if (method === 8) out[name] = await inflate(data);
    // other methods never appear in spreadsheet files; skip rather than fail the whole file
  }
  return out;
}

async function inflate(data) {
  const ds = new DecompressionStream("deflate-raw");
  const stream = new Blob([data]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
export const xmlText = (s) => String(s).replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e) =>
  e[0] === "#" ? String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENT[e.toLowerCase()]);
const texts = (xml) => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => xmlText(m[1])).join("");
const attr = (tag, name) => (tag.match(new RegExp(`\\b${name}="([^"]*)"`)) || [])[1];
/** "BC12" → 54 (zero-based column) */
export const colIndex = (ref) => { let n = 0; for (const ch of ref.replace(/\d+$/, "")) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };

/** The first sheet of an .xlsx as rows of cells. Empty cells are "". */
export async function readXlsx(bytes) {
  const z = await unzip(bytes);
  const get = (n) => (z[n] ? enc.decode(z[n]) : null);
  const shared = [...(get("xl/sharedStrings.xml") || "").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => texts(m[1]));
  // the first sheet listed in the workbook, followed through its relationship; sheet1.xml if anything is missing
  let path = "xl/worksheets/sheet1.xml";
  const wb = get("xl/workbook.xml"), rels = get("xl/_rels/workbook.xml.rels");
  const first = wb && (wb.match(/<sheet\s[^>]*>/) || [])[0];
  const rid = first && attr(first, "r:id");
  if (rid && rels) {
    const rel = [...rels.matchAll(/<Relationship\s[^>]*>/g)].map((m) => m[0]).find((r) => attr(r, "Id") === rid);
    const target = rel && attr(rel, "Target");
    if (target) path = target.startsWith("/") ? target.slice(1) : "xl/" + target.replace(/^\.\//, "");
  }
  const sheet = get(path);
  if (!sheet) throw new Error("no sheet inside this file");
  const rows = [];
  for (const rm of sheet.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const r = Number(attr(rm[1], "r")) || rows.length + 1, row = [];
    for (const cm of (rm[2] || "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const a = cm[1], body = cm[2] || "", t = attr(a, "t"), ref = attr(a, "r");
      const i = ref ? colIndex(ref) : row.length;
      const v = (body.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
      let val = "";
      if (t === "s") val = v != null ? shared[Number(v)] ?? "" : "";
      else if (t === "inlineStr") val = texts(body);
      else if (t === "str" || t === "e") val = v != null ? xmlText(v) : "";
      else if (t === "b") val = v === "1";
      else if (v != null && v !== "") val = Number(v);
      while (row.length < i) row.push("");
      row[i] = val;
    }
    while (rows.length < r - 1) rows.push([]);
    rows.push(row);
  }
  return rows;
}

/** CSV (comma or semicolon, quotes, CRLF) as rows of strings. */
export function readCsv(text) {
  const s = String(text).replace(/^﻿/, "");
  const firstLine = s.split(/\r?\n/, 1)[0] || "";
  const sep = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ";" : ",";
  const rows = []; let row = [], cell = "", q = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) {
      if (ch === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === sep) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && s[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

/** A picked File → rows. Decides by the file's first bytes, not its name. */
export async function readSheetFile(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return readXlsx(bytes); // "PK": a zip, so .xlsx
  return readCsv(enc.decode(bytes));
}
