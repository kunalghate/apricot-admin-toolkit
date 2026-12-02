import type { FileItem } from "../../lib/files";
import type { Resolution, Sheet } from "../../lib/mapping";
import { fileExtension, fileTypeRisk, isImageFile, MAX_UPLOAD_BYTES, MAX_UPLOAD_LABEL } from "../../../shared/fields";
import type { AttachSetup, FileLocation, RecordMatch } from "../../../shared/types";
import type { PickedFiles } from "../../components/LocationPicker";

/** What the Files step hands to the Match step. */
export interface Source {
  mode: "names" | "sheet";
  location: FileLocation;
  locationLabel: string;
  /** names: the files to attach. sheet: the files found in the chosen location (may be empty for links). */
  files: FileItem[];
  sheet?: SheetSource;
  /** Every place files come from. location/locationLabel = locations[0]. */
  locations?: { location: FileLocation; label: string }[];
}

export interface SheetSource {
  sheet: Sheet;
  /** Which columns hold files, and which Apricot field each goes into. */
  fileCols: { col: number; fieldId: number }[];
  /** resolved[row][i] = what fileCols[i] on that row points to. */
  resolved: Resolution[][];
  /** colLocation[i] = index into Source.locations for fileCols[i]. */
  colLocation: number[];
  /** The Files step's own choices, so going Back keeps them. */
  pickState?: unknown;
}

/** What the Match step chose. Kept on the job, so another job can start from it. */
export interface MatchChoice {
  matchBy: "record_id" | "fields";
  identKeys: string[];
  identLabels: string[];
  /** File names: where each identifier comes from (PartSource ids). */
  nameSources?: string[];
  /** Mapping CSV: the column with each identifier. */
  identCols?: number[];
}

/** An earlier job's choices, for the steps to start from. */
export interface AttachPreset {
  saved?: AttachSetup;
  jobId: string;
  createdAt: string;
  /** The job's file locations, listed again. Null when they couldn't be: dropped files, or a folder that's gone. */
  places: (PickedFiles | null)[];
  labels: string[];
}

/** The setup to keep on a new job. */
export function attachSetupOf(fileFieldId: number, source: Source, choice: MatchChoice): AttachSetup {
  const sheet = source.sheet;
  return {
    fileFieldId,
    link: source.mode,
    matchBy: choice.matchBy,
    identKeys: choice.identKeys,
    identLabels: choice.identLabels,
    nameSources: source.mode === "names" ? choice.nameSources : undefined,
    fileColumns: sheet?.fileCols.map((c, j) => ({ column: sheet.sheet.header[c.col] ?? "", fieldId: c.fieldId, loc: sheet.colLocation[j] ?? -1 })),
    identColumns: sheet ? (choice.identCols ?? []).map((c) => sheet.sheet.header[c] ?? "") : undefined,
  };
}

/** One file going into one field on one record. */
export interface Row {
  id: string;
  file: FileItem | null;
  /** When the mapping CSV names a file that couldn't be found, or matches several. */
  fileIssue?: "missing" | "ambiguous";
  fileWanted?: string;
  fileCandidates?: FileItem[];
  fieldId: number;
  /** Which of Source.locations the file is in (default 0). */
  loc?: number;
  /** Mapping CSV row number (the header is row 1). */
  sheetRow?: number;
  key: string | null;
  lookup: "found" | "not_found" | "multiple" | "error" | "no_key";
  lookupMessage?: string;
  record: RecordMatch | null;
  candidates?: RecordMatch[];
  manual?: boolean;
  excluded?: boolean;
}

export type RowState =
  | "ready"
  | "replace"
  | "has_file"
  | "same_file"
  | "duplicate"
  | "no_key"
  | "not_found"
  | "multiple"
  | "error"
  | "file_missing"
  | "file_ambiguous"
  | "blocked_type"
  | "too_large"
  | "not_image"
  | "excluded";

export const ATTENTION_STATES: RowState[] = [
  "file_missing",
  "file_ambiguous",
  "no_key",
  "not_found",
  "multiple",
  "error",
  "duplicate",
  "blocked_type",
  "too_large",
  "not_image",
];

export const pairKey = (r: Row) => (r.record ? `${r.record.id}:${r.fieldId}` : "");

/** Rows (after the first) that send a file to a record + field another row already targets. */
export function duplicateIds(rows: Row[]): Set<string> {
  const seen = new Set<string>();
  const dupes = new Set<string>();
  for (const r of rows) {
    if (r.excluded || !r.record || !r.file) continue;
    const k = pairKey(r);
    if (seen.has(k)) dupes.add(r.id);
    else seen.add(k);
  }
  return dupes;
}

export const existingFile = (r: Row) => r.record?.files[r.fieldId] ?? null;

/**
 * The record already has this very file: the same name (ignoring case and punctuation) and, when both are
 * known, the same size. The upload engine uses the same rule (sameFile in jobs.go) and doesn't upload it again.
 */
const simplify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
export function sameAsExisting(r: Row): boolean {
  const e = existingFile(r);
  if (!e || !r.file) return false;
  if (simplify(e.filename) !== simplify(r.file.name)) return false;
  return e.size == null || r.file.size == null || e.size === r.file.size;
}

export function rowState(r: Row, replaceExisting: boolean, dupes: Set<string>, imageFields: Set<number>): RowState {
  if (r.excluded) return "excluded";
  if (!r.file) return r.fileIssue === "ambiguous" ? "file_ambiguous" : "file_missing";
  if (fileTypeRisk(r.file.name) === "blocked") return "blocked_type";
  if (imageFields.has(r.fieldId) && !isImageFile(r.file.name)) return "not_image";
  if (r.file.size != null && r.file.size > MAX_UPLOAD_BYTES) return "too_large";
  if (!r.record) {
    if (r.lookup === "multiple") return "multiple";
    if (r.lookup === "error") return "error";
    if (r.lookup === "no_key") return "no_key";
    return "not_found";
  }
  if (dupes.has(r.id)) return "duplicate";
  if (sameAsExisting(r)) return "same_file";
  if (existingFile(r)) return replaceExisting ? "replace" : "has_file";
  return "ready";
}

export const STATE_COPY: Record<RowState, { label: string; tone: "green" | "amber" | "red" | "neutral" | "blue"; help: string }> = {
  ready: { label: "Ready", tone: "green", help: "This file will be attached." },
  replace: { label: "Will replace", tone: "amber", help: "This record already has a file here. It will be replaced, and the old file can't be restored." },
  has_file: { label: "Already has a file", tone: "neutral", help: "Skipped so the existing file is kept." },
  same_file: { label: "Already there", tone: "neutral", help: "The record already has this exact file (same name and size), so it won't be uploaded again." },
  duplicate: { label: "Duplicate", tone: "amber", help: "Another file is going into this field on this record. A field holds one file, so remove one of them." },
  no_key: { label: "Details missing", tone: "red", help: "Nothing identifies the record. Enter the record ID." },
  not_found: { label: "Record not found", tone: "red", help: "No record matches. Check the details, or enter the record ID." },
  multiple: { label: "Several records", tone: "amber", help: "More than one record matches. Select the right one." },
  error: { label: "Search failed", tone: "red", help: "Something went wrong while finding the record." },
  file_missing: { label: "File not found", tone: "red", help: "The mapping CSV lists a file that isn't in the chosen folder." },
  file_ambiguous: { label: "Several files", tone: "amber", help: "More than one file matches the mapping CSV. Choose the right one." },
  blocked_type: { label: "Unsafe file type", tone: "red", help: "Program files like .exe can't be attached." },
  too_large: { label: "File too large", tone: "red", help: `The Apricot API accepts files up to ${MAX_UPLOAD_LABEL}. Make it smaller, or attach it in Apricot.` },
  not_image: { label: "Not an image", tone: "red", help: "This is an image field, so only images (.jpg, .png, .gif…) can go here." },
  excluded: { label: "Removed", tone: "neutral", help: "You removed this row from the upload." },
};

export const willUpload = (s: RowState) => s === "ready" || s === "replace";

export { fileExtension };
