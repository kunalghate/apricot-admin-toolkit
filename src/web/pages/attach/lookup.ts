// Finding the record for each file: the values that identify a record (the Apricot record ID, or one or
// more fields), read from the mapping CSV or from the file names, then looked up in Apricot in batches.
import { api } from "../../api";
import { extractValue, sourceId, type PartSource } from "../../lib/files";
import { sheetRowNumber } from "../../lib/mapping";
import { displayKey, identifierOptions, joinKey, normalizeValue, type IdentifierOption } from "../../../shared/identifiers";
import type { Connection, FieldInfo, MatchBy, MatchResult } from "../../../shared/types";
import type { Target } from "./AttachFiles";
import type { MatchChoice, Row, Source } from "./model";

/** One value that identifies a record: the record ID, or the value of one field. */
export interface Ident {
  key: string;
  label: string;
  kind: "text" | "date" | "record_id";
  fieldId?: number;
}

export const RECORD_ID: Ident = { key: "record_id", label: "Apricot record ID", kind: "record_id" };
export const MAX_IDENTS = 4;
export const identOf = (o: IdentifierOption): Ident => ({ key: o.key, label: o.label, kind: o.kind, fieldId: o.fieldId });

/**
 * The fields a record can be found by, with the form's duplicate-check fields first: Apricot uses those to
 * tell records apart, so they're the natural choice when there's no record ID.
 */
export function recordFields(fields: FieldInfo[]): (IdentifierOption & { duplicateCheck: boolean })[] {
  const dup = new Set(fields.filter((f) => f.duplicateCheck).map((f) => f.id));
  const all = identifierOptions(fields).map((o) => ({ ...o, duplicateCheck: dup.has(o.fieldId) }));
  return [...all.filter((o) => o.duplicateCheck), ...all.filter((o) => !o.duplicateCheck)];
}

export function normalizeIdent(v: string | null, id: Ident): string | null {
  if (v == null) return null;
  if (id.kind === "record_id") {
    const t = v.trim().replace(/\.0+$/, ""); // spreadsheets sometimes write "25698.0"
    return /^\d+$/.test(t) ? t : null;
  }
  return normalizeValue(v, id.kind);
}

/** A row's or a file's identifying values, as written and as looked up. */
export interface Keyed {
  raw: (string | null)[];
  norm: (string | null)[];
}

export const keyedOf = (raw: (string | null)[], idents: Ident[]): Keyed => ({ raw, norm: raw.map((v, i) => normalizeIdent(v, idents[i]!)) });

/** Each CSV row's values, from the columns chosen for them. */
export const keyedRows = (rows: string[][], cols: number[], idents: Ident[]) => rows.map((r) => keyedOf(idents.map((_, i) => r[cols[i] ?? -1]?.trim() || null), idents));

/** Each file's values, from the parts of its name chosen for them. */
export const keyedFiles = (source: Source, parts: PartSource[], idents: Ident[]) =>
  source.files.map((f) => keyedOf(idents.map((_, i) => extractValue(f, parts[i] ?? { type: "whole" })), idents));

export const isComplete = (k: Keyed) => k.norm.length > 0 && k.norm.every((v) => v != null);

const CHUNK = 100;
const PARALLEL = 3;

export type Progress = { done: number; total: number; startedAt: number };

/**
 * Looks the records up in Apricot and returns the rows for the Check step, and the choice to keep on the job.
 * `how` says where the values came from: the CSV's columns, or the parts of the file names.
 */
export async function findRecords(
  connection: Connection,
  target: Target,
  source: Source,
  idents: Ident[],
  how: { cols: number[] } | { parts: PartSource[] },
  onProgress: (p: Progress) => void,
): Promise<{ rows: Row[]; choice: MatchChoice }> {
  const sheet = source.sheet?.sheet;
  const keyed = sheet && "cols" in how ? keyedRows(sheet.rows, how.cols, idents) : keyedFiles(source, "parts" in how ? how.parts : [], idents);
  const byRecordId = idents.length === 1 && idents[0]!.kind === "record_id";
  const matchBy: MatchBy = byRecordId ? { kind: "record_id" } : { kind: "fields", keys: idents.map((i) => ({ key: i.key, kind: i.kind === "date" ? "date" : "text" })) };
  const fileFieldIds = sheet ? [...new Set(source.sheet!.fileCols.map((c) => c.fieldId))] : [target.fileField.id];

  const tuples = new Map<string, string[]>();
  for (const k of keyed) if (isComplete(k)) tuples.set(joinKey(k.norm as string[]), k.norm as string[]);
  const all = [...tuples.values()];
  const chunks: string[][][] = [];
  for (let i = 0; i < all.length; i += CHUNK) chunks.push(all.slice(i, i + CHUNK));
  const results = new Map<string, MatchResult>();
  const startedAt = Date.now();
  onProgress({ done: 0, total: all.length, startedAt });
  let next = 0;
  let done = 0;
  await Promise.all(
    Array.from({ length: Math.min(PARALLEL, chunks.length) }, async () => {
      while (next < chunks.length) {
        const part = chunks[next++]!;
        let res: MatchResult[] | null = null;
        for (let attempt = 0; !res; attempt++) {
          try {
            res = await api.match(connection.id, { formId: target.form.id, fileFieldIds, matchBy, keys: part });
          } catch (e) {
            if (attempt >= 2) throw e;
            await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
          }
        }
        for (const r of res) results.set(r.key, r);
        done += part.length;
        onProgress({ done, total: all.length, startedAt });
      }
    }),
  );

  const where = sheet ? "mapping CSV" : "file name";
  const lookup = (k: Keyed): Pick<Row, "key" | "lookup" | "lookupMessage" | "record" | "candidates"> => {
    const missing = k.norm.findIndex((v) => v == null);
    if (missing >= 0) {
      const id = idents[missing]!;
      const msg = k.raw[missing] == null ? `The ${where} has no ${id.label}` : `"${k.raw[missing]}" isn't a correct ${id.kind === "date" ? "date" : id.label}`;
      return { key: null, lookup: "no_key", lookupMessage: msg, record: null };
    }
    const values = k.norm as string[];
    const key = displayKey(values);
    const r = results.get(joinKey(values));
    if (r?.status === "found") return { key, lookup: "found", record: r.record };
    if (r?.status === "multiple") return { key, lookup: "multiple", record: null, candidates: r.records };
    if (r?.status === "error") return { key, lookup: "error", lookupMessage: r.message, record: null };
    return { key, lookup: "not_found", record: null };
  };

  const rows: Row[] = [];
  if (!sheet) {
    source.files.forEach((f, i) => rows.push({ id: f.id, file: f, fieldId: target.fileField.id, ...lookup(keyed[i]!) }));
  } else {
    const { fileCols, resolved, colLocation } = source.sheet!;
    keyed.forEach((k, i) => {
      const l = lookup(k);
      fileCols.forEach((c, j) => {
        const res = resolved[i]![j]!;
        if (res.status === "empty") return;
        rows.push({
          id: `r${i}:${j}`,
          file: res.status === "found" ? res.file : null,
          fileIssue: res.status === "missing" ? "missing" : res.status === "ambiguous" ? "ambiguous" : undefined,
          fileWanted: sheet.rows[i]![c.col] ?? "",
          fileCandidates: res.status === "ambiguous" ? res.candidates : undefined,
          fieldId: c.fieldId,
          loc: colLocation[j] ?? 0,
          sheetRow: sheetRowNumber(i),
          ...l,
        });
      });
    });
  }
  return {
    rows,
    choice: {
      matchBy: byRecordId ? "record_id" : "fields",
      identKeys: byRecordId ? [] : idents.map((i) => i.key),
      identLabels: idents.map((i) => i.label),
      nameSources: sheet ? undefined : idents.map((_, i) => sourceId(("parts" in how ? how.parts[i] : undefined) ?? { type: "whole" })),
      identCols: sheet && "cols" in how ? how.cols : undefined,
    },
  };
}
