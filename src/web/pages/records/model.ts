// Shared state and helpers for "Create or update records".
import type { FieldInfo, FieldMap, FormSummary, LoadMapping, SheetInfo } from "../../../shared/types";
import type { PickedFiles } from "../../components/LocationPicker";
import type { FromJobNotes } from "./fromJob";

export type Mode = "create" | "update";

export interface Section {
  id: number;
  name: string;
  order: number;
}

export interface Program {
  id: number;
  name: string;
}

export interface Setup {
  mode: Mode;
  form: FormSummary;
  fields: FieldInfo[];
  sections: Section[];
  programs: Program[];
}

/** Everything chosen so far. */
export interface Draft {
  setup: Setup;
  sheet: SheetInfo;
  mapping: LoadMapping;
  /** Fields whose column was matched by name. */
  suggested: number[];
  /** Where each file field's files are, by field ID. */
  files?: Record<number, PickedFiles>;
  /** Choices for the last step, from an earlier job. */
  programs?: number[];
  replaceExisting?: boolean;
  /** Set when the choices came from an earlier job. */
  fromJob?: FromJobNotes;
}

/** The file locations as the server gets them: each place once, and which file field uses which. */
export function fileLocationsOf(draft: Draft) {
  const locations: PickedFiles[] = [];
  const byField: Record<string, number> = {};
  for (const fm of draft.mapping.fields) {
    const f = draft.setup.fields.find((x) => x.id === fm.fieldId);
    const p = draft.files?.[fm.fieldId];
    if (f?.kind !== "file" || fm.column === undefined || fm.column < 0 || !p) continue;
    let i = locations.findIndex((l) => JSON.stringify(l.location) === JSON.stringify(p.location));
    if (i < 0) i = locations.push(p) - 1;
    byField[String(fm.fieldId)] = i;
  }
  return { locations, byField };
}

/** Same rule as the server's looseKey: no case, spaces or punctuation. */
export const looseKey = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]/g, "");

export const fillable = (f: FieldInfo) => !!f.kind;
export const writableValue = (f: FieldInfo) => !!f.kind && f.kind !== "file";

export const mustHaveValue = (f: FieldInfo) => f.required || f.duplicateCheck;

export function cantFillReason(f: FieldInfo): string {
  switch (f.cantFill) {
    case "apricot":
      return "Filled in by Apricot";
    case "api":
      return "The Apricot API can't fill this field";
    case "locked":
      return "Locked on the form";
    case "hidden":
      return "Hidden on the form";
    case "inactive":
      return "Not active on the form";
    default:
      return "The toolkit can't fill this type of field yet";
  }
}

export const kindLabel: Record<string, string> = {
  text: "Text", longtext: "Text", name: "Name", number: "Number", date: "Date", time: "Time", email: "Email", phone: "Phone",
  url: "Web address", ssn: "Social Security number", zip: "Zip code", state: "State", address: "Address",
  choice: "Choice", multi: "Several choices", file: "File",
};

export const partLabel: Record<string, string> = {
  first: "First name", middle: "Middle name", last: "Last name",
  line1: "Address line 1", line2: "Address line 2", city: "City", state: "State", zip: "Zip code", county: "County", country: "Country",
};

export const separators: { value: string; label: string }[] = [
  { value: ",", label: "Comma" },
  { value: ";", label: "Semicolon" },
  { value: "|", label: "Vertical bar |" },
  { value: "\n", label: "New line" },
];

/** Sorts fields the way the form shows them: by section, then by position. */
export function inFormOrder(fields: FieldInfo[], sections: Section[]) {
  const pos = new Map(sections.map((s, i) => [s.id, i]));
  return [...fields].sort((a, b) => (pos.get(a.sectionId ?? -1) ?? 999) - (pos.get(b.sectionId ?? -1) ?? 999) || a.order - b.order);
}

export function fieldMapOf(mapping: LoadMapping, id: number) {
  return mapping.fields.find((f) => f.fieldId === id);
}

export function setFieldMap(mapping: LoadMapping, fm: FieldMap | null, id: number): LoadMapping {
  const rest = mapping.fields.filter((f) => f.fieldId !== id);
  return { ...mapping, fields: fm ? [...rest, fm] : rest };
}

/** Does this field map have a source? A column or part at -1 means "chosen how, no column picked yet". */
export const hasSource = (fm?: FieldMap) =>
  !!fm &&
  ((fm.column !== undefined && fm.column >= 0) || fm.fixed !== undefined || Object.values(fm.parts ?? {}).some((c) => c >= 0) || Object.keys(fm.optionColumns ?? {}).length > 0);

/** The mapping as the server gets it: without the page's placeholders and without fields that have no source. */
export function cleanMapping(m: LoadMapping): LoadMapping {
  return {
    ...m,
    fields: m.fields
      .map((fm) => (fm.parts ? { ...fm, parts: Object.fromEntries(Object.entries(fm.parts).filter(([, c]) => c >= 0)) } : fm))
      .map((fm) => (fm.column !== undefined && fm.column < 0 ? { ...fm, column: undefined } : fm))
      .filter(hasSource),
  };
}

// ── Suggestions ─────────────────────────────────────────────────────────────

const PART_HEADERS: Record<string, string[]> = {
  first: ["first", "firstname", "fname", "givenname", "forename"],
  middle: ["middle", "middlename", "mi", "middleinitial"],
  last: ["last", "lastname", "lname", "surname", "familyname"],
  line1: ["address", "address1", "addressline1", "street", "streetaddress", "line1"],
  line2: ["address2", "addressline2", "apt", "unit", "suite", "line2"],
  city: ["city", "town"],
  state: ["state", "province"],
  zip: ["zip", "zipcode", "postalcode", "postcode", "postal"],
  county: ["county"],
  country: ["country"],
};

const RECORD_ID_HEADERS = ["recordid", "apricotrecordid", "apricotid", "record"];

/** Guesses where each field's value comes from, by column names and sample values. */
export function suggestMapping(setup: Setup, sheet: SheetInfo): { mapping: LoadMapping; suggested: number[] } {
  const headers = sheet.columns.map(looseKey);
  const used = new Set<number>();
  const fields: FieldMap[] = [];
  const suggested: number[] = [];
  const sample = sheet.sample ?? [];
  const values = (col: number) => sample.map((r) => (r[col] ?? "").trim()).filter(Boolean);
  const find = (names: string[]) => {
    for (const n of names) {
      const i = headers.findIndex((h, idx) => h === n && !used.has(idx));
      if (i >= 0) return i;
    }
    return -1;
  };
  const byLabel = (f: FieldInfo) => {
    const label = looseKey(f.label);
    if (!label) return -1;
    let i = headers.findIndex((h, idx) => h === label && !used.has(idx));
    if (i < 0 && label.length >= 4) i = headers.findIndex((h, idx) => !used.has(idx) && h.length >= 4 && (h.includes(label) || label.includes(h)));
    return i;
  };

  let recordId: number | undefined;
  if (setup.mode === "update") {
    const i = find(RECORD_ID_HEADERS);
    if (i >= 0) {
      recordId = i;
      used.add(i);
    }
  }

  for (const f of inFormOrder(setup.fields.filter(fillable), setup.sections)) {
    if (f.kind === "name" || f.kind === "address") {
      const parts: Record<string, number> = {};
      // With several name or address fields, a header like "Veterinarian First Name" belongs to the
      // field whose label shares the most words with it ("Veterinarian").
      const several = setup.fields.filter((x) => x.kind === f.kind).length > 1;
      const words = f.label.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && w !== "name" && w !== "address");
      for (const p of f.parts ?? []) {
        let i = several ? -1 : find(PART_HEADERS[p] ?? []);
        if (i < 0) {
          let best = -1;
          let bestScore = 0;
          let tie = false;
          headers.forEach((h, idx) => {
            if (used.has(idx) || !(PART_HEADERS[p] ?? []).some((k) => k.length >= 4 && h.includes(k))) return;
            const score = words.filter((w) => h.includes(w)).length;
            if (score > bestScore) [best, bestScore, tie] = [idx, score, false];
            else if (score === bestScore && score > 0) tie = true;
          });
          if (best >= 0 && !tie) i = best;
        }
        if (i >= 0) {
          parts[p] = i;
          used.add(i);
        }
      }
      if (Object.keys(parts).length > 0) {
        fields.push({ fieldId: f.id, parts });
        suggested.push(f.id);
        continue;
      }
      if (f.kind === "name") {
        const i = byLabel(f);
        if (i >= 0) {
          used.add(i);
          fields.push({ fieldId: f.id, column: i, nameOrder: values(i).some((v) => v.includes(",")) ? "last_first" : "first_last" });
          suggested.push(f.id);
        }
      }
      continue;
    }
    const i = byLabel(f);
    if (i < 0) continue;
    used.add(i);
    const fm: FieldMap = { fieldId: f.id, column: i };
    if (f.kind === "multi") fm.separator = guessSeparator(values(i));
    if (f.kind === "date") {
      const order = guessDateOrder(values(i));
      if (order) fm.dateOrder = order;
    }
    fields.push(fm);
    suggested.push(f.id);
  }
  return { mapping: { mode: setup.mode, fields, recordId, emptyValues: [] }, suggested };
}

export function guessSeparator(values: string[]) {
  if (values.some((v) => v.includes(";"))) return ";";
  if (values.some((v) => v.includes("|"))) return "|";
  if (values.some((v) => /\r|\n/.test(v))) return "\n";
  return ",";
}

/** "mdy" or "dmy" when the sample values show it, undefined when they could be either. */
export function guessDateOrder(values: string[]): "mdy" | "dmy" | undefined {
  let mdy = false;
  let dmy = false;
  for (const v of values) {
    const m = v.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/);
    if (!m) continue;
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (a > 12 && b <= 12) dmy = true;
    if (b > 12 && a <= 12) mdy = true;
  }
  if (mdy && !dmy) return "mdy";
  if (dmy && !mdy) return "dmy";
  return undefined;
}

/** True when a date column has values like 03/04/2010, whose order the sample doesn't settle. */
export function datesNeedOrder(values: string[]) {
  return values.some((v) => /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/.test(v)) && guessDateOrder(values) === undefined;
}

/** Fields whose spreadsheet values need matching to the field's options. */
export function fieldsNeedingValues(setup: Setup, mapping: LoadMapping) {
  return setup.fields.filter((f) => {
    if (f.kind !== "choice" && f.kind !== "multi") return false;
    const fm = fieldMapOf(mapping, f.id);
    return fm?.column !== undefined && fm.column >= 0;
  });
}

/** How a spreadsheet value relates to a field's options. */
export function optionFor(f: FieldInfo, value: string): { option: string; how: "exact" | "close" } | null {
  const exact = f.options.find((o) => o.value === value) ?? f.options.find((o) => looseKey(o.value) === looseKey(value));
  if (exact) return { option: exact.value, how: "exact" };
  const v = looseKey(value);
  if (v.length < 2) return null;
  let best: { option: string; d: number } | null = null;
  for (const o of f.options) {
    const k = looseKey(o.value);
    const d = k.startsWith(v) || v.startsWith(k) ? Math.abs(k.length - v.length) / 2 : distance(k, v);
    if (d <= Math.max(1, Math.floor(Math.min(k.length, v.length) / 5)) && (!best || d < best.d)) best = { option: o.value, d };
  }
  return best ? { option: best.option, how: "close" } : null;
}

function distance(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 3) return 99;
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cur = row[j]!;
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
  }
  return row[b.length]!;
}
