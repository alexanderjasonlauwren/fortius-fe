/**
 * Client-side file export.
 *
 * A real backend would stream these from a reporting endpoint; here we build
 * them in the browser so every "Unduh" button in the console actually produces
 * a file the user can open.
 */
import { strToU8, zipSync } from "fflate";

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Give Safari a beat to start the download before revoking.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function escapeCell(value: unknown): string {
  if (value == null) return "";
  const text = String(value);
  return /[",;\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function timestampSuffix(date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}`;
}

/**
 * Exports rows as CSV. Uses `;` — Excel on Indonesian locales splits on
 * semicolons, and comma-separated files open as a single column.
 */
export function exportCsv(
  filename: string,
  headers: string[],
  rows: (string | number | null | undefined)[][],
) {
  const lines = [
    headers.map(escapeCell).join(";"),
    ...rows.map((row) => row.map(escapeCell).join(";")),
  ];
  // BOM so Excel reads UTF-8 (Indonesian names carry accents).
  const blob = new Blob(["﻿" + lines.join("\r\n")], {
    type: "text/csv;charset=utf-8;",
  });
  download(blob, filename.endsWith(".csv") ? filename : `${filename}.csv`);
}

/* ── Excel ─────────────────────────────────────────────────────────────── */

export type ExcelValue = string | number | Date | null | undefined;

export interface ExcelColumn<T> {
  header: string;
  value: (row: T) => ExcelValue;
  /** Drives the cell type, so numbers stay summable and dates stay sortable. */
  type?: "text" | "number" | "currency" | "date";
  /** Column width in characters. */
  width?: number;
}

/** Excel refuses to open a workbook containing raw control characters. */
function stripControlChars(text: string): string {
  let out = "";
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    const isControl = code < 0x20 || (code >= 0x7f && code <= 0x9f);
    const isAllowedWhitespace = code === 0x09 || code === 0x0a || code === 0x0d;
    if (isControl && !isAllowedWhitespace) continue;
    out += ch;
  }
  return out;
}

function xmlEscape(value: string): string {
  return stripControlChars(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

// Cell formats, by their position in STYLES' cellXfs.
const STYLE = { header: 1, number: 2, currency: 3, date: 4 };

const STYLES = `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="3"><numFmt numFmtId="164" formatCode="#,##0"/><numFmt numFmtId="165" formatCode="&quot;Rp&quot;\\ #,##0"/><numFmt numFmtId="166" formatCode="dd/mm/yyyy"/></numFmts>
<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF171A16"/></patternFill></fill></fills>
<borders count="1"><border/></borders>
<cellStyleXfs count="1"><xf/></cellStyleXfs>
<cellXfs count="5">
<xf applyAlignment="1"><alignment vertical="top"/></xf>
<xf fontId="1" fillId="2" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center"/></xf>
<xf numFmtId="164" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top"/></xf>
<xf numFmtId="165" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top"/></xf>
<xf numFmtId="166" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top"/></xf>
</cellXfs>
</styleSheet>`;

/** A, B, … Z, AA, AB: the letters a spreadsheet names a column by. */
function columnName(index: number): string {
  const letter = String.fromCharCode(65 + (index % 26));
  return index < 26 ? letter : columnName(Math.floor(index / 26) - 1) + letter;
}

/** Days since 30 December 1899, read off the local calendar and clock. */
function excelSerial(d: Date): number {
  const local = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes());
  return local / 86_400_000 + 25_569;
}

function textCell(ref: string, text: string, style?: number): string {
  const s = style ? ` s="${style}"` : "";
  return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${xmlEscape(text)}</t></is></c>`;
}

function excelCell(ref: string, value: ExcelValue, type: ExcelColumn<unknown>["type"]): string {
  if (value == null || value === "") return "";

  if (type === "number" || type === "currency") {
    const n = typeof value === "number" ? value : Number(value);
    if (!Number.isFinite(n)) return textCell(ref, String(value));
    return `<c r="${ref}" s="${STYLE[type]}"><v>${n}</v></c>`;
  }

  if (type === "date") {
    const d = value instanceof Date ? value : new Date(String(value));
    if (Number.isNaN(d.getTime())) return textCell(ref, String(value));
    return `<c r="${ref}" s="${STYLE.date}"><v>${excelSerial(d)}</v></c>`;
  }

  return textCell(ref, String(value));
}

const RELS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const SHEET_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml";

/** A workbook of one sheet: the parts an .xlsx file is zipped from. */
function workbook(sheetName: string, sheet: string): Record<string, string> {
  return {
    "[Content_Types].xml": `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${SHEET_TYPE}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${SHEET_TYPE}.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${SHEET_TYPE}.styles+xml"/></Types>`,
    "_rels/.rels": `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${RELS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/_rels/workbook.xml.rels": `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${RELS}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${RELS}/styles" Target="styles.xml"/></Relationships>`,
    "xl/workbook.xml": `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${RELS}"><sheets><sheet name="${xmlEscape(sheetName)}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    "xl/styles.xml": STYLES,
    "xl/worksheets/sheet1.xml": sheet,
  };
}

/**
 * Writes a real spreadsheet rather than a CSV: numbers arrive as numbers and
 * dates as dates, so the recipient can sum a column or pivot it without
 * re-typing anything.
 */
export function exportExcel<T>(
  filename: string,
  sheetName: string,
  columns: ExcelColumn<T>[],
  rows: T[],
) {
  const header = columns.map((c, i) => textCell(`${columnName(i)}1`, c.header, STYLE.header)).join("");
  const body = rows
    .map((row, r) => {
      const cells = columns.map((c, i) => excelCell(`${columnName(i)}${r + 2}`, c.value(row), c.type));
      return `<row r="${r + 2}">${cells.join("")}</row>`;
    })
    .join("");
  const cols = columns
    .map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width ?? 16}" customWidth="1"/>`)
    .join("");

  const sheet = `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${cols}</cols><sheetData><row r="1" ht="20" customHeight="1">${header}</row>${body}</sheetData></worksheet>`;

  // Excel refuses these characters in a sheet name, and more than 31.
  const name = sheetName.replace(/[[\]:*?/\\]/g, "").slice(0, 31) || "Sheet1";
  const parts = Object.fromEntries(Object.entries(workbook(name, sheet)).map(([path, xml]) => [path, strToU8(xml)]));

  download(new Blob([new Uint8Array(zipSync(parts))], { type: `${SHEET_TYPE}.sheet` }),
    filename.endsWith(".xlsx") ? filename : `${filename}.xlsx`);
}

export function exportJson(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: "application/json",
  });
  download(blob, filename.endsWith(".json") ? filename : `${filename}.json`);
}

/**
 * Escapes text for a printDocument body. Everything a user typed --
 * descriptions, names, references -- goes through this: the print frame
 * shares this origin, so unescaped markup there would run as the console.
 */
export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Opens the browser print dialog against a standalone document, which is how
 * the console produces a PDF (surat jalan, monthly recap) without a server.
 */
export function printDocument(title: string, bodyHtml: string) {
  const frame = document.createElement("iframe");
  frame.style.position = "fixed";
  frame.style.right = "0";
  frame.style.bottom = "0";
  frame.style.width = "0";
  frame.style.height = "0";
  frame.style.border = "0";
  document.body.appendChild(frame);

  const doc = frame.contentDocument;
  if (!doc) {
    frame.remove();
    return;
  }

  doc.open();
  doc.write(`<!doctype html><html lang="id"><head><meta charset="utf-8" />
<title>${escapeHtml(title)}</title>
<style>
  @page { size: A4; margin: 18mm 16mm; }
  * { box-sizing: border-box; }
  body { font-family: "Archivo", Helvetica, Arial, sans-serif; color: #171a16; font-size: 11px; }
  h1 { font-size: 18px; letter-spacing: -0.02em; margin: 0 0 2px; }
  .eyebrow { font-size: 9px; letter-spacing: .12em; text-transform: uppercase; color: #676b62; }
  .rule { border: 0; border-top: 2px solid #171a16; margin: 10px 0 14px; }
  table { width: 100%; border-collapse: collapse; margin-top: 10px; }
  th { text-align: left; font-size: 9px; letter-spacing: .09em; text-transform: uppercase;
       color: #676b62; border-bottom: 1px solid #171a16; padding: 6px 8px; }
  td { padding: 6px 8px; border-bottom: 1px solid #e1e3dc; vertical-align: top; }
  .num { font-family: "IBM Plex Mono", ui-monospace, monospace; text-align: right; font-variant-numeric: tabular-nums; }
  .code { font-family: "IBM Plex Mono", ui-monospace, monospace; }
  tfoot td { font-weight: 700; border-top: 2px solid #171a16; border-bottom: 0; }
  .meta { display: flex; gap: 28px; margin-top: 6px; }
  .meta div { font-size: 10px; color: #676b62; }
  .meta strong { display: block; color: #171a16; font-size: 11px; }
  .sign { margin-top: 42px; display: flex; justify-content: space-between; }
  .sign div { width: 40%; font-size: 10px; color: #676b62; }
  .sign span { display: block; margin-top: 46px; border-top: 1px solid #171a16; padding-top: 4px; color: #171a16; }
</style></head><body>${bodyHtml}</body></html>`);
  doc.close();

  const run = () => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    setTimeout(() => frame.remove(), 1000);
  };

  if (doc.readyState === "complete") setTimeout(run, 250);
  else frame.onload = () => setTimeout(run, 250);
}
