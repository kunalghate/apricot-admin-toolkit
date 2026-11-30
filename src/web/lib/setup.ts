// Starting a job from an earlier job's setup: shared by Attach files and Create or update records.
// A setup names spreadsheet columns by name, so it fits another file whose columns are in a
// different order. File locations are looked at again, because their files may have changed.
import { api, scanFiles } from "../api";
import { fromRef } from "./files";
import type { PickedFiles } from "../components/LocationPicker";
import type { Connection, FileLocation, FormSummary, JobSetup, LoadMapping } from "../../shared/types";

const loose = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * Finds a column of `to` by name: the same name first (the nth one when a name repeats), then the
 * one column whose name matches without case, spaces or punctuation. -1 when it isn't there.
 */
export function findColumn(to: string[], name: string, nth = 0): number {
  const exact = to.flatMap((c, i) => (c === name ? [i] : []));
  if (exact.length) return exact[Math.min(nth, exact.length - 1)]!;
  const k = loose(name);
  const close = k ? to.flatMap((c, i) => (loose(c) === k ? [i] : [])) : [];
  return close.length === 1 ? close[0]! : -1;
}

/** A function from a column number in `from` to the same column in `to`, and the names it couldn't find. */
export function columnMapper(from: string[], to: string[]) {
  const missing = new Set<string>();
  const map = (col: number): number => {
    const name = from[col];
    if (name === undefined) return -1;
    const nth = from.slice(0, col).filter((c) => c === name).length;
    const i = findColumn(to, name, nth);
    if (i < 0) missing.add(name);
    return i;
  };
  return { map, missing };
}

/** The mapping with each column moved to where the same column is in the new file. Fields left with no source are dropped. */
export function remapColumns(m: LoadMapping, from: string[], to: string[], fieldIds?: Set<number>) {
  const { map, missing } = columnMapper(from, to);
  const keep = (o: Record<string, number> | undefined) => {
    if (!o) return undefined;
    const out: Record<string, number> = {};
    for (const [k, c] of Object.entries(o)) {
      const i = map(c);
      if (i >= 0) out[k] = i;
    }
    return out;
  };
  const fields = m.fields
    .filter((fm) => !fieldIds || fieldIds.has(fm.fieldId))
    .flatMap((fm) => {
      if (fm.fixed !== undefined) return [fm];
      const next = { ...fm };
      if (fm.column !== undefined) {
        const i = map(fm.column);
        if (i < 0) return [];
        next.column = i;
      }
      if (fm.parts) {
        next.parts = keep(fm.parts);
        if (!Object.keys(next.parts!).length) return [];
      }
      if (fm.optionColumns) {
        next.optionColumns = keep(fm.optionColumns);
        if (!Object.keys(next.optionColumns!).length) return [];
      }
      return [next];
    });
  const recordId = m.recordId !== undefined ? map(m.recordId) : undefined;
  const dropped = m.fields.filter((fm) => fieldIds && !fieldIds.has(fm.fieldId)).length;
  return {
    mapping: { ...m, fields, recordId: recordId !== undefined && recordId >= 0 ? recordId : undefined },
    missingColumns: [...missing],
    /** Fields the setup filled that the form no longer has. */
    droppedFields: dropped,
  };
}

/** Can this place be looked at again? Dropped files lived only in that job's folder. */
export const canRescan = (l: FileLocation) => l.kind !== "dropped";

/** Lists a saved location's files again. Null for dropped files, which have to be dropped again. */
export async function rescan(l: { location: FileLocation; label: string }, onProgress?: (n: number) => void): Promise<PickedFiles | null> {
  if (!canRescan(l.location)) return null;
  if (l.location.kind === "web") return { location: l.location, label: l.label, files: [], truncated: false };
  const r = await scanFiles(l.location, onProgress ?? (() => {}));
  return { location: l.location, label: l.label, files: r.files.map(fromRef), truncated: r.truncated };
}

/** "28 Nov, 2:15 PM": a job's creation time, short enough for a line of text. */
export const jobWhen = (iso: string) => new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** The job's form in this connection: by ID, or by name when the ID isn't there (another organization). */
export async function findForm(connection: Connection, saved: JobSetup): Promise<FormSummary> {
  const forms = await api.forms(connection.id);
  const form = forms.find((f) => f.id === saved.formId) ?? forms.find((f) => f.name === saved.formName);
  if (!form) throw new Error(`${connection.name} has no form "${saved.formName}". Switch to the connection the job used, or start without the job.`);
  return form;
}
