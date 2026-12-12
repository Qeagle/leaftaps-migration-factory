import { strFromU8, unzipSync } from "fflate";

/** What the legacy `DataInputProvider` would see in the first sheet of a workbook. */
export interface SheetData {
  sheetName: string;
  /** Header row (row 1) as strings. */
  columns: string[];
  /** Data rows (row 2..N), string cells only; blanks are "". */
  rows: string[][];
  /** 1-based number of the last row present in the sheet XML. */
  lastRowNumber: number;
  /** Cells that are not text (numbers, booleans, dates). Legacy `getStringCellValue()` fails on these. */
  nonStringCells: Array<{ cell: string; type: string }>;
}

const MAX_ENTRY_BYTES = 8 * 1024 * 1024;

function decodeXml(s: string): string {
  return s
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function attr(tag: string, name: string): string | undefined {
  return new RegExp(`\\b${name}="([^"]*)"`).exec(tag)?.[1];
}

function textOf(xml: string): string {
  const cleaned = xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "");
  return [...cleaned.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((m) => decodeXml(m[1]!)).join("");
}

function colIndex(ref: string): number {
  const letters = /^[A-Z]+/.exec(ref)?.[0] ?? "A";
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

export function readXlsx(bytes: Uint8Array): SheetData {
  const wanted = (name: string) =>
    name === "xl/workbook.xml" ||
    name === "xl/_rels/workbook.xml.rels" ||
    name === "xl/sharedStrings.xml" ||
    /^xl\/worksheets\/[^/]+\.xml$/.test(name);
  const files = unzipSync(bytes, {
    filter: (f) => wanted(f.name) && f.originalSize <= MAX_ENTRY_BYTES,
  });
  const get = (name: string): string | undefined => {
    const entry = files[name];
    return entry ? strFromU8(entry) : undefined;
  };

  const workbook = get("xl/workbook.xml");
  if (!workbook) throw new Error("not an .xlsx workbook (xl/workbook.xml missing)");
  const firstSheet = /<sheet\b[^>]*>/.exec(workbook)?.[0];
  if (!firstSheet) throw new Error("workbook has no sheets");
  const sheetName = decodeXml(attr(firstSheet, "name") ?? "Sheet1");
  const relId = /\br:id="([^"]*)"/.exec(firstSheet)?.[1];

  let sheetPath = "xl/worksheets/sheet1.xml";
  const rels = get("xl/_rels/workbook.xml.rels");
  if (rels && relId) {
    for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) {
      if (attr(m[0], "Id") === relId) {
        const target = attr(m[0], "Target") ?? "";
        sheetPath = target.startsWith("/") ? target.slice(1) : `xl/${target}`;
      }
    }
  }
  const sheetXml = get(sheetPath);
  if (!sheetXml) throw new Error(`sheet part ${sheetPath} not found`);

  const shared: string[] = [];
  const sst = get("xl/sharedStrings.xml");
  if (sst) for (const m of sst.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)) shared.push(textOf(m[1]!));

  const grid: string[][] = [];
  const nonStringCells: SheetData["nonStringCells"] = [];
  let lastRowNumber = 0;
  for (const rowMatch of sheetXml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const rowNumber = Number(attr(rowMatch[1]!, "r") ?? grid.length + 1);
    lastRowNumber = Math.max(lastRowNumber, rowNumber);
    const cells: string[] = [];
    for (const c of (rowMatch[2] ?? "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = attr(c[1]!, "r") ?? "";
      const type = attr(c[1]!, "t") ?? "n";
      const inner = c[2] ?? "";
      const v = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1];
      let value = "";
      if (type === "s" && v !== undefined) value = shared[Number(v)] ?? "";
      else if (type === "inlineStr") value = textOf(inner);
      else if (type === "str" && v !== undefined) value = decodeXml(v);
      else if (v !== undefined) {
        value = decodeXml(v);
        nonStringCells.push({ cell: ref, type: type === "n" ? "number" : type === "b" ? "boolean" : type });
      }
      cells[colIndex(ref)] = value;
    }
    for (let i = 0; i < cells.length; i++) cells[i] ??= "";
    grid[rowNumber - 1] = cells;
  }
  for (let i = 0; i < grid.length; i++) grid[i] ??= [];

  const columns = (grid[0] ?? []).map((c) => c ?? "");
  const rows = grid.slice(1).map((r) => columns.map((_, i) => r[i] ?? ""));
  return { sheetName, columns, rows, lastRowNumber, nonStringCells };
}
