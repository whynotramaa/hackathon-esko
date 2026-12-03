import ExcelJS from "exceljs";
import { z } from "zod";
import { config } from "../config";

export const SpecField = z.object({ id: z.string(), section: z.string(), field: z.string(), value: z.string(), note: z.string().nullable(), cell: z.string() });
export type SpecField = z.infer<typeof SpecField>;
export const Spec = z.object({ fileName: z.string(), sheet: z.string(), fields: z.array(SpecField) });
export type Spec = z.infer<typeof Spec>;

function cellText(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "object") {
    if ("richText" in v) return v.richText.map((t) => t.text).join("");
    if ("result" in v) return cellText(v.result as ExcelJS.CellValue);
    if ("text" in v) return String(v.text);
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    return "";
  }
  return String(v);
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cur = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") {
      row.push(cur);
      cur = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cur);
      rows.push(row);
      row = [];
      cur = "";
    } else cur += ch;
  }
  if (cur || row.length) rows.push([...row, cur]);
  return rows;
}

function toFields(grid: { r: number; c: number; v: string }[][], fileName: string, sheet: string): Spec {
  const ignore = config().vocabulary.specFields.ignore.map((s) => s.toLowerCase());
  const fields: SpecField[] = [];
  let section = "";
  for (const row of grid) {
    const cells = row.filter((x) => x.v.trim());
    if (!cells.length) continue;
    if (cells.length >= 2 && cells.every((x) => x.v === cells[0].v)) {
      section = cells[0].v;
      continue;
    }
    if (cells.length >= 2 && /^(field|nutrient composition)$/i.test(cells[0].v.trim())) continue;
    let i = 0;
    while (i < cells.length) {
      const f = cells[i], val = cells[i + 1];
      if (!val || val.c !== f.c + 1) {
        i++;
        continue;
      }
      const noteCell = cells[i + 2] && cells[i + 2].c === val.c + 1 && cells[i + 2].v.length > 30 ? cells[i + 2] : null;
      const field = f.v.trim();
      if (!ignore.some((x) => field.toLowerCase().startsWith(x)) && !/^n\/a$/i.test(val.v.trim()))
        fields.push({ id: `s${fields.length + 1}`, section, field, value: val.v.trim(), note: noteCell?.v.trim() ?? null, cell: `${String.fromCharCode(64 + val.c)}${val.r}` });
      i += noteCell ? 3 : 2;
    }
  }
  return { fileName, sheet, fields };
}

export async function parseSpec(bytes: Uint8Array, fileName: string): Promise<Spec> {
  if (/\.csv$/i.test(fileName)) {
    const rows = parseCsv(new TextDecoder().decode(bytes));
    return toFields(rows.map((r, ri) => r.map((v, ci) => ({ r: ri + 1, c: ci + 1, v }))), fileName, "csv");
  }
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
  const ws = wb.worksheets[0];
  if (!ws) throw new Error("The specification workbook has no sheets.");
  const grid: { r: number; c: number; v: string }[][] = [];
  ws.eachRow({ includeEmpty: false }, (row, r) => {
    const cells: { r: number; c: number; v: string }[] = [];
    row.eachCell({ includeEmpty: false }, (cell, c) => cells.push({ r, c, v: cellText(cell.value) }));
    grid.push(cells);
  });
  return toFields(grid, fileName, ws.name);
}

export function specValue(spec: Spec | null, key: keyof ReturnType<typeof config>["vocabulary"]["specFields"]) {
  if (!spec) return null;
  const aliases = config().vocabulary.specFields[key].map((a) => a.toLowerCase());
  return spec.fields.find((f) => aliases.some((a) => f.field.toLowerCase().includes(a))) ?? null;
}
