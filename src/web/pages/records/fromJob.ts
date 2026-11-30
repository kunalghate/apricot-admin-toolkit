// Create or update records, started from an earlier job: its form, field choices and file locations.
import { api } from "../../api";
import { remapColumns, rescan } from "../../lib/setup";
export { findForm } from "../../lib/setup";
import type { PickedFiles } from "../../components/LocationPicker";
import type { Connection, FormSummary, JobSetup, SheetInfo } from "../../../shared/types";
import type { Draft, Mode, Setup } from "./model";

/** A form's fields, sections and programs: what the steps need to know about it. */
export async function loadSetup(connection: Connection, form: FormSummary, mode: Mode): Promise<Setup> {
  const [fields, sections, programs] = await Promise.all([
    api.fields(connection.id, form.id),
    api.sections(connection.id, form.id).catch(() => []),
    api.programs(connection.id, form.id).catch(() => []),
  ]);
  return { mode, form, fields, sections, programs };
}

/** What changed between the job and now, shown on the Fields step. */
export interface FromJobNotes {
  jobId: string;
  createdAt: string;
  /** Columns the job used that this file doesn't have. */
  missingColumns: string[];
  /** Fields the job filled that the form no longer has. */
  droppedFields: number;
  /** File fields whose files were dropped on the page, so they have to be selected again. */
  filesAgain: string[];
}

/**
 * A draft with the job's choices, fitted to this file: columns by name, file locations listed again.
 * onStatus tells the page what it's doing, for big folders that take a while to list.
 */
export async function draftFromJob(
  setup: Setup,
  sheet: SheetInfo,
  saved: JobSetup,
  job: { id: string; createdAt: string },
  onStatus: (s: string) => void,
): Promise<Draft> {
  const fieldIds = new Set(setup.fields.filter((f) => !!f.kind).map((f) => f.id));
  const { mapping, missingColumns, droppedFields } = remapColumns(saved.mapping ?? { fields: [] }, saved.columns ?? [], sheet.columns, fieldIds);
  mapping.mode = setup.mode;

  const files: Record<number, PickedFiles> = {};
  const filesAgain: string[] = [];
  const listed = new Map<number, PickedFiles | null>();
  for (const fm of mapping.fields) {
    const f = setup.fields.find((x) => x.id === fm.fieldId);
    const at = saved.fileLocations?.[String(fm.fieldId)];
    if (f?.kind !== "file" || at === undefined || !saved.locations[at]) continue;
    if (!listed.has(at)) {
      const loc = saved.locations[at]!;
      onStatus(`Finding the files in ${loc.label}…`);
      listed.set(at, await rescan(loc, (n) => onStatus(`Finding the files in ${loc.label}… ${n.toLocaleString()}`)).catch(() => null));
    }
    const p = listed.get(at);
    if (p) files[f.id] = p;
    else filesAgain.push(f.label);
  }
  const programs = (saved.programs ?? []).filter((id) => setup.programs.some((p) => p.id === id));
  return {
    setup,
    sheet,
    mapping,
    suggested: [],
    files,
    programs,
    replaceExisting: saved.replaceExisting,
    fromJob: { jobId: job.id, createdAt: job.createdAt, missingColumns, droppedFields, filesAgain },
  };
}
