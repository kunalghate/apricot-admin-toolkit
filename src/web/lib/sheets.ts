// Reading and writing CSV files in the browser. The toolkit takes CSV only, no Excel.
import Papa from "papaparse";

export type Cell = string | number | boolean | Date | null;

/** Read a CSV file as rows of text. Empty rows are left out. */
export async function readCsv(file: File): Promise<string[][]> {
  const text = await file.text();
  const rows = Papa.parse<string[]>(text, { skipEmptyLines: true }).data;
  return rows.map((r) => r.map((v) => (v == null ? "" : String(v).trim()))).filter((r) => r.some((c) => c !== ""));
}

const cellText = (v: Cell) => (v == null ? "" : v instanceof Date ? v.toISOString().slice(0, 10) : String(v));

/** Download a CSV with a header row. UTF-8 with a byte-order mark, so Excel opens accents correctly. */
export function downloadCsv(filename: string, headers: string[], rows: Cell[][]) {
  const text = Papa.unparse([headers, ...rows.map((r) => r.map(cellText))]);
  const url = URL.createObjectURL(new Blob(["﻿" + text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
