// The form on the canvas: sections of rows, each row holding up to 9 fields side by side.
// Pure functions, so the drag and drop rules can be tested without a browser.
import type { AlphaFieldSettings, AlphaRule, AlphaSection } from "../../../shared/types";

export const MAX_COLUMNS = 9;

export interface DField {
  id: string;
  /** Apricot's GUID for the field, chosen here so calculations can point at it. */
  guid: string;
  label: string;
  type: number;
  required: boolean;
  duplicate: boolean;
  options?: string[];
  settings: AlphaFieldSettings;
  /** The type's own settings that differ from Apricot's defaults. */
  props: Record<string, string | number>;
}

export interface DSection {
  id: string;
  name: string;
  rows: DField[][];
}

/** Everything on the canvas. Saved as it is in the toolkit (Forms page), so keep old saves readable. */
export interface Design {
  name: string;
  parentId: number;
  sections: DSection[];
  /** Form-level settings changed from Apricot's defaults, by form_data name (FORM_SETTINGS). */
  formProps?: Record<string, string | number>;
  /** Tier 2 chosen before its parent form (parentId 0), as in a sample. */
  tier2?: boolean;
  /** Form logic rules (the designer's Rules, under the form). Sending any turns form logic on. */
  rules?: DRule[];
}

/**
 * One form logic rule: when its conditions hold (combined by `logic`), its actions happen. Values are kept
 * the way Apricot stores them (rules.ts says how), so they go into form_data as they are.
 */
export interface DRule {
  name: string;
  /** The designer's Condition Logic: "1 and (2 or 3)". Empty: all conditions. */
  logic?: string;
  conditions: DRuleCondition[];
  actions: DRuleAction[];
}

export interface DRuleCondition {
  /** The field it tests, by GUID. */
  field: string;
  /** The designer's comparison: "=", ">", "<", "between", "begins", "ends", "contains", "empty", "in", "multi_in", "all", "today", "last"… */
  op: string;
  /** The designer's Inverse box: "does not equal", "is not empty"… */
  not?: boolean;
  /** As Apricot stores it: an option's label (a masked field's stored value), several joined by "|", a number, "1|5" for between. */
  value?: string;
}

export interface DRuleAction {
  /** A field by GUID, or a section by its design id. */
  field?: string;
  section?: string;
  /** The designer's action: unhide, require_field, lock_field, highlight (fields); unhide, expand, scroll, require_fields, lock_fields (sections). */
  action: string;
}

/** A Tier 2 form, with or without its parent picked. */
export const isTier2 = (d: Pick<Design, "parentId" | "tier2">) => d.parentId > 0 || !!d.tier2;

export interface FormSettingDef {
  key: string;
  label: string;
  kind: "flag" | "choice" | "number";
  default: string | number;
  choices?: { value: string; label: string }[];
  /** Only Tier 2 forms have it. */
  tier2?: boolean;
  /** Seen in Apricot's Form Properties panel, with this label. The others come from the designer's code. */
  verified?: boolean;
  note?: string;
}

/**
 * The designer's Form Properties (formdesign/formproperties). Description and Record Name Field have
 * their own controls. The server's list is alphaFormProps in alpha_forms.go.
 */
export const FORM_SETTINGS: FormSettingDef[] = [
  { key: "is_hidden", label: "Hide from Navigation Menu", kind: "flag", default: 0, verified: true },
  { key: "use_linked_search", label: "Allow Search by Linked Forms", kind: "flag", default: 1, verified: true },
  { key: "can_copy", label: "Allow Copies", kind: "flag", default: 0, verified: true },
  { key: "is_reporting_data_source", label: "Enable In Apricot Results Reporting", kind: "flag", default: 0, verified: true },
  { key: "form_logic_enabled", label: "Enable Form Logic", kind: "flag", default: 0, verified: true, note: "Turns form logic on. A form with rules has it on." },
  { key: "allow_draft_records", label: "Allow Drafts", kind: "flag", default: 0, verified: true },
  { key: "is_visible_in_mobile", label: "Visible in Mobile (Beta)", kind: "flag", default: 0, verified: true, note: "Also allows drafts and shows every section in mobile, as Apricot does." },
  {
    key: "program_assignment_type", label: "Program Assignment Type", kind: "choice", default: "0", verified: true,
    choices: [
      { value: "0", label: "User selects program assignment" },
      { value: "1", label: "Assign records to form's associated programs" },
      { value: "2", label: "Assign records to user's active programs" },
    ],
  },
  { key: "is_bulk", label: "Allow Batch Records", kind: "flag", default: 0, tier2: true },
  { key: "record_limit", label: "Record Limit", kind: "number", default: 0, tier2: true, note: "0: no limit." },
  { key: "hide_from_docfolder", label: "Hide from Document Folder", kind: "flag", default: 0, tier2: true },
  { key: "is_qv_expanded", label: "Expand Quick View", kind: "flag", default: 0 },
  { key: "exclude_from_ai_snapshot", label: "Exclude from AI Snapshot", kind: "flag", default: 0 },
];

/** Field types that can't have a duplicate check on a Tier 2 form (form.js; tier2NoDuplicate in alpha_forms.go). */
export const TIER2_NO_DUPLICATE = [3, 4, 26, 27, 28, 29, 32, 40, 45, 46, 47, 48, 56, 57, 58, 61, 68, 69, 70, 72, 75, 93];
/** Whether the field can have a duplicate check, on a Tier 2 form or not. */
export const canDuplicate = (type: number, tier2: boolean) => holdsValue(type) && !(tier2 && TIER2_NO_DUPLICATE.includes(type));

/** Field types Apricot offers as the Record Name Field, when the field is required (form.js). */
export const RECORD_NAME_TYPES = [
  1, 2, 5, 7, 8, 9, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 24, 29, 30, 33, 34, 36, 37, 45, 46, 47, 48, 49, 50, 56, 57, 58, 60,
  61, 62, 64, 68, 72, 76, 77, 78, 79, 89, 91, 92, 93,
];
/** The system fields it can also name. "" is Record ID, Apricot's default. */
export const RECORD_NAME_SYSTEM = [
  { value: "", label: "Record ID" },
  { value: "system:creation_date", label: "Creation Date" },
  { value: "system:modification_date", label: "Modification Date" },
];

/** Where a dragged field lands: into an existing row at a column, or as a new row at a position. */
export type Drop =
  | { section: string; kind: "row"; row: number; col: number }
  | { section: string; kind: "newRow"; row: number };

let counter = 0;
export const newId = (p = "f") => `${p}${Date.now().toString(36)}${(counter++).toString(36)}`;

export const FIELD_TYPES: { id: number; label: string; group: string }[] = [
  { id: 1, label: "Text", group: "Text and numbers" },
  { id: 4, label: "Multi-Line", group: "Text and numbers" },
  { id: 3, label: "Append Only", group: "Text and numbers" },
  { id: 2, label: "Numeric", group: "Text and numbers" },
  { id: 13, label: "Decimal", group: "Text and numbers" },
  { id: 14, label: "Currency", group: "Text and numbers" },
  { id: 11, label: "Email", group: "Text and numbers" },
  { id: 19, label: "Phone", group: "Text and numbers" },
  { id: 7, label: "Website", group: "Text and numbers" },
  { id: 16, label: "Social Security Number", group: "Text and numbers" },
  { id: 17, label: "Date", group: "Dates and places" },
  { id: 92, label: "Dropdown Date", group: "Dates and places" },
  { id: 30, label: "Time", group: "Dates and places" },
  { id: 32, label: "Scheduler", group: "Dates and places" },
  { id: 5, label: "Name", group: "Dates and places" },
  { id: 6, label: "Address", group: "Dates and places" },
  { id: 69, label: "Address Lookup", group: "Dates and places" },
  { id: 75, label: "Address Global Lookup", group: "Dates and places" },
  { id: 100, label: "Universal Address Lookup", group: "Dates and places" },
  { id: 8, label: "State", group: "Dates and places" },
  { id: 9, label: "Zip", group: "Dates and places" },
  { id: 22, label: "Dropdown", group: "Choices" },
  { id: 23, label: "Multi-Select Dropdown", group: "Choices" },
  { id: 24, label: "Radio Button", group: "Choices" },
  { id: 26, label: "Checkbox", group: "Choices" },
  { id: 76, label: "Masked Dropdown", group: "Choices" },
  { id: 77, label: "Masked Radio Button", group: "Choices" },
  { id: 62, label: "Likert Scale", group: "Choices" },
  { id: 31, label: "Milestones/Goals", group: "Choices" },
  { id: 88, label: "User List", group: "Choices" },
  { id: 101, label: "Smart List", group: "Choices" },
  { id: 45, label: "Calculation (+) Add", group: "Calculations" },
  { id: 46, label: "Calculation (-) Subtract", group: "Calculations" },
  { id: 47, label: "Calculation (×) Multiply", group: "Calculations" },
  { id: 48, label: "Calculation (÷) Divide", group: "Calculations" },
  { id: 68, label: "Calculation Round", group: "Calculations" },
  { id: 56, label: "Calculation Date After", group: "Calculations" },
  { id: 57, label: "Calculation Date Before", group: "Calculations" },
  { id: 58, label: "Calculation Date Difference", group: "Calculations" },
  { id: 93, label: "Calculation Time Difference", group: "Calculations" },
  { id: 38, label: "Link", group: "Links and automation" },
  { id: 64, label: "Auto Populate", group: "Links and automation" },
  { id: 49, label: "Dynamic Dropdown", group: "Links and automation" },
  { id: 50, label: "Dynamic Checkboxes", group: "Links and automation" },
  { id: 89, label: "Dynamic Number", group: "Links and automation" },
  { id: 91, label: "Dynamic Text", group: "Links and automation" },
  { id: 40, label: "Email Trigger", group: "Links and automation" },
  { id: 67, label: "User Creation", group: "Links and automation" },
  { id: 70, label: "Record Lock", group: "Links and automation" },
  { id: 27, label: "Label", group: "Other" },
  { id: 28, label: "Label (HTML)", group: "Other" },
  { id: 29, label: "Attach Doc", group: "Other" },
  { id: 102, label: "Attach Docs - Multiple", group: "Other" },
  { id: 72, label: "Image", group: "Other" },
  { id: 61, label: "Signature", group: "Other" },
];

/** How a type's options are written (alpha_forms.go alphaOptionStyle). */
export type OptionStyle = "plain" | "paired" | "milestones" | null;
export const optionStyle = (t: number): OptionStyle =>
  [22, 23, 24, 26].includes(t) ? "plain" : [62, 76, 77].includes(t) ? "paired" : t === 31 ? "milestones" : null;
export const hasOptions = (t: number) => optionStyle(t) !== null;
/** Labels, files, triggers and locks hold no value: they can't be required, searched or in Quick View. */
export const holdsValue = (t: number) => ![27, 28, 29, 40, 67, 70, 72, 102].includes(t);

/** What a calculation can read, by kind (calculations.js numeric_type_ids, date_type_ids, time_type_ids). */
export const REF_TYPES: Record<string, number[]> = {
  numeric: [2, 13, 14, 31, 45, 46, 47, 48, 49, 50, 58, 62, 68, 76, 77, 89, 93],
  date: [17, 56, 57, 92],
  time: [30],
  link: [38],
};
/** One input of a calculation: the setting that holds the field's GUID, and what kind of field it reads. */
export interface CalcSlot {
  key: string;
  ref: "numeric" | "date" | "time";
  label: string;
}
/**
 * Each calculation's inputs, as Apricot's panel names them (learned 2026-12-01). Used when no learned
 * settings say otherwise. Add and Multiply can take more fields (calc_field_2, calc_field_3 …).
 */
export const CALC_INPUTS: Record<number, { slots: CalcSlot[]; more?: boolean }> = {
  45: { slots: [{ key: "calc_field_0", ref: "numeric", label: "Field 1" }, { key: "calc_field_1", ref: "numeric", label: "Field 2" }], more: true },
  46: { slots: [{ key: "calc_field_0", ref: "numeric", label: "Field 1" }, { key: "calc_field_1", ref: "numeric", label: "Minus" }] },
  47: { slots: [{ key: "calc_field_0", ref: "numeric", label: "Field 1" }, { key: "calc_field_1", ref: "numeric", label: "Field 2" }], more: true },
  48: { slots: [{ key: "calc_field_0", ref: "numeric", label: "Field 1" }, { key: "calc_field_1", ref: "numeric", label: "Divided by" }] },
  68: { slots: [{ key: "calc_field", ref: "numeric", label: "Input" }] },
  56: { slots: [{ key: "calc_field_date", ref: "date", label: "Initial Date" }, { key: "calc_field_span", ref: "numeric", label: "Time Span" }] },
  57: { slots: [{ key: "calc_field_date", ref: "date", label: "Initial Date" }, { key: "calc_field_span", ref: "numeric", label: "Time Span" }] },
  58: { slots: [{ key: "calc_field_0", ref: "date", label: "Initial Date" }, { key: "calc_field_1", ref: "date", label: "Follow-up Date" }] },
  93: { slots: [{ key: "calc_field_0", ref: "time", label: "Initial Time" }, { key: "calc_field_1", ref: "time", label: "Follow-up Time" }] },
};

/** A calculation's inputs: from its learned settings when they name them, otherwise the ones above. */
export function calcSlots(type: number, defs?: { property: string; kind: string; ref?: string; label: string }[]): CalcSlot[] {
  const learned = (defs ?? []).filter((d) => d.kind === "field" && d.property.startsWith("calc_field") && ["numeric", "date", "time"].includes(d.ref ?? ""));
  if (learned.length) {
    const fallback = CALC_INPUTS[type]?.slots ?? [];
    // The panel's labels for numbered inputs are raw ("calc field 0"); keep the friendlier ones.
    return learned.map((d) => ({ key: d.property, ref: d.ref as CalcSlot["ref"], label: /^calc field \d+$/i.test(d.label) ? fallback.find((x) => x.key === d.property)?.label ?? d.label : d.label }));
  }
  return CALC_INPUTS[type]?.slots ?? [];
}

/** Is this a calculation input (any calc_field setting)? */
export const isCalcInput = (prop: string) => prop.startsWith("calc_field");

const newGuid = () => crypto.randomUUID();

export const typeName = (t: number) => FIELD_TYPES.find((x) => x.id === t)?.label ?? `Type ${t}`;

export const defaultSettings = (type: number): AlphaFieldSettings => ({
  searchable: holdsValue(type),
  quickView: false,
  hidden: false,
  readOnly: false,
  clearOnCopy: false,
  restricted: false,
  tooltip: "",
  referenceTag: "",
  externalId: "",
});

/** Address Lookup's parts that can be required. */
export const LOOKUP_PARTS = ["line1", "line2", "city", "state", "county", "zip", "country", "neighborhood"];

/**
 * What a field that isn't required asks of its parts: none required. (Apricot's panel starts
 * Address Lookup with line 1, city and zip required even when the field isn't.)
 */
export const noRequiredParts = (type: number): Record<string, number> =>
  type === 69 ? Object.fromEntries(LOOKUP_PARTS.map((p) => [`require_${p}`, 0])) : {};

/** The options a new field of this type starts with. */
export function startOptions(type: number): string[] | undefined {
  switch (optionStyle(type)) {
    case "plain":
      return ["Option 1", "Option 2"];
    case "paired":
      return type === 62 ? ["Disagree|1", "Neutral|2", "Agree|3"] : ["Option 1|1", "Option 2|2"];
    case "milestones":
      // Values 10 down to 1, as Apricot stores them; the defaults match Apricot's own example.
      return ["", "", "", "", "", "", "No Progress Made", "On Hold", "Fallen Behind", "On Track"];
  }
  return undefined;
}

export function newField(type: number): DField {
  return {
    id: newId(),
    guid: newGuid(),
    label: type === 28 ? "<p>Label text</p>" : typeName(type),
    type,
    required: false,
    duplicate: false,
    options: startOptions(type),
    settings: defaultSettings(type),
    props: noRequiredParts(type),
  };
}

/** A copy of a field, with its own ids. */
export const copyField = (f: DField, label: string): DField => ({ ...f, id: newId(), guid: newGuid(), label });

export function findField(sections: DSection[], id: string) {
  for (const s of sections)
    for (let r = 0; r < s.rows.length; r++) {
      const c = s.rows[r]!.findIndex((f) => f.id === id);
      if (c >= 0) return { section: s, row: r, col: c, field: s.rows[r]![c]! };
    }
  return null;
}

/** Can this drop happen? A row holds at most 9 fields (moving within the same row is always fine). */
export function canDrop(sections: DSection[], drop: Drop, movingId?: string) {
  if (drop.kind === "newRow") return true;
  const row = sections.find((s) => s.id === drop.section)?.rows[drop.row];
  if (!row) return false;
  return row.some((f) => f.id === movingId) || row.length < MAX_COLUMNS;
}

const without = (sections: DSection[], id: string) => sections.map((s) => ({ ...s, rows: s.rows.map((r) => r.filter((f) => f.id !== id)) }));
const tidy = (sections: DSection[]) => sections.map((s) => ({ ...s, rows: s.rows.filter((r) => r.length > 0) }));

/**
 * Puts a field at a drop. A moved field leaves its old place first; the drop's row and column
 * are adjusted for that, so dropping a field next to itself leaves it where it was.
 */
export function place(sections: DSection[], field: DField, drop: Drop): DSection[] {
  const from = findField(sections, field.id);
  let next = from ? without(sections, field.id) : sections.map((s) => ({ ...s, rows: s.rows.map((r) => [...r]) }));
  let { row } = drop;
  let col = drop.kind === "row" ? drop.col : 0;
  if (from && from.section.id === drop.section) {
    const oldRowEmptied = from.section.rows[from.row]!.length === 1;
    if (drop.kind === "row" && from.row === drop.row && from.col < col) col--;
    // The old row disappears when its only field leaves, so later rows move up one.
    if (oldRowEmptied && from.row < row) row--;
    next = tidy(next);
    if (oldRowEmptied && drop.kind === "row" && from.row === drop.row) return insertNewRow(next, drop.section, row, field);
  } else {
    next = tidy(next);
  }
  if (drop.kind === "newRow") return insertNewRow(next, drop.section, row, field);
  return next.map((s) => {
    if (s.id !== drop.section) return s;
    const rows = s.rows.map((r) => [...r]);
    if (!rows[row]) rows.splice(row, 0, []);
    rows[row]!.splice(Math.min(col, rows[row]!.length), 0, field);
    return { ...s, rows };
  });
}

function insertNewRow(sections: DSection[], sectionId: string, row: number, field: DField) {
  return sections.map((s) => {
    if (s.id !== sectionId) return s;
    const rows = s.rows.map((r) => [...r]);
    rows.splice(Math.max(0, Math.min(row, rows.length)), 0, [field]);
    return { ...s, rows };
  });
}

export function removeField(sections: DSection[], id: string) {
  return tidy(without(sections, id));
}

export function updateField(sections: DSection[], id: string, patch: Partial<DField>) {
  return sections.map((s) => ({ ...s, rows: s.rows.map((r) => r.map((f) => (f.id === id ? { ...f, ...patch } : f))) }));
}

/** The sections as the server gets them: each field with its row and column. */
export function toRequestSections(sections: DSection[]): AlphaSection[] {
  return sections.map((s) => ({
    name: s.name,
    fields: s.rows.flatMap((r, row) =>
      r.map((f, col) => ({
        label: f.label,
        type: f.type,
        required: f.required,
        duplicate: f.duplicate,
        options: f.options,
        row,
        col,
        settings: f.settings,
        // An input added to a calculation but not picked yet isn't sent.
        props: Object.fromEntries(Object.entries(f.props).filter(([k, v]) => !(isCalcInput(k) && v === ""))),
        guid: f.guid,
      })),
    ),
  }));
}

/**
 * The rules as the server gets them: sections by name (form_data gives sections new GUIDs). Rules that point
 * at a field or section the design no longer has are left out; `liveRules` says which.
 */
export function toRequestRules(design: Pick<Design, "sections" | "rules">): AlphaRule[] {
  const names = new Map(design.sections.map((s) => [s.id, s.name]));
  return liveRules(design).live.map((r) => ({
    name: r.name,
    ...(r.logic ? { logic: r.logic } : {}),
    conditions: r.conditions.map((c) => ({ field: c.field, op: c.op, ...(c.not ? { not: true } : {}), ...(c.value !== undefined && c.value !== "" ? { value: c.value } : {}) })),
    actions: r.actions.map((a) => (a.section !== undefined ? { section: names.get(a.section)!, action: a.action } : { field: a.field!, action: a.action })),
  }));
}

/** The design's rules split by whether every field and section they name is still on the form. */
export function liveRules(design: Pick<Design, "sections" | "rules">): { live: DRule[]; broken: DRule[] } {
  const guids = new Set(design.sections.flatMap((s) => s.rows.flat().map((f) => f.guid)));
  const ids = new Set(design.sections.map((s) => s.id));
  const ok = (r: DRule) => r.conditions.every((c) => guids.has(c.field)) && r.actions.every((a) => (a.section !== undefined ? ids.has(a.section) : guids.has(a.field ?? "")));
  const rules = design.rules ?? [];
  return { live: rules.filter(ok), broken: rules.filter((r) => !ok(r)) };
}

/**
 * The same sections with a new GUID for every field, and the settings that point at a field (calculation
 * inputs, Auto Populate's Link) pointing at the new GUID. A saved form can be created in Apricot again
 * and again, so each form gets fields of its own.
 */
export function withNewGuids(sections: AlphaSection[], formProps?: Record<string, string | number>, rules?: AlphaRule[]): { sections: AlphaSection[]; formProps?: Record<string, string | number>; rules?: AlphaRule[] } {
  const map = new Map<string, string>();
  for (const s of sections) for (const f of s.fields) if (f.guid) map.set(f.guid, newGuid());
  const name = formProps?.record_name_field_guid;
  const to = (g: string | undefined) => (g && map.has(g) ? map.get(g)! : g);
  return {
    formProps: formProps && { ...formProps, ...(typeof name === "string" && map.has(name) ? { record_name_field_guid: map.get(name)! } : {}) },
    ...(rules ? { rules: rules.map((r) => ({ ...r, conditions: r.conditions.map((c) => ({ ...c, field: to(c.field)! })), actions: r.actions.map((a) => (a.field ? { ...a, field: to(a.field) } : a)) })) } : {}),
    sections: sections.map((s) => ({
    ...s,
    fields: s.fields.map((f) => ({
      ...f,
      guid: f.guid ? map.get(f.guid) : f.guid,
      props: f.props && Object.fromEntries(Object.entries(f.props).map(([k, v]) => [k, (isCalcInput(k) || k === "linking_field_guid") && typeof v === "string" && map.has(v) ? map.get(v)! : v])),
    })),
    })),
  };
}

/** A part of Apricot's publish checklist that a form fails and that needs a person to decide. */
export interface ChecklistItem {
  level: "error" | "needs";
  /** What's wrong, for people. */
  message: string;
  /** What to change in a spec, for Claude. */
  fix: string;
  /** Where: a field, a section, or the form itself. */
  field?: DField;
  section?: DSection;
  key: "label" | "name" | "options" | "duplicate" | "required";
}

/** A setting the checklist turned on by itself. */
export interface ChecklistChange {
  field: DField;
  message: string;
}

/** How the Form Designer compares names (common.js getDuplicates: MooTools clean() and lower case). */
const designerName = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

/**
 * Apricot's publish checklist (the Form Designer's validation.js). The designer's Publish button refuses a
 * form that fails it. Apricot's server doesn't check it, so a form published directly (by the toolkit or
 * the skill's script) could fail it, and then can't be published again from the designer.
 *
 * Quick View and Searchable are turned on here when a field fits: this changes the fields' settings in
 * place, so pass a copy if the sections must stay as they are. Everything else is returned for a person.
 * Not covered because the toolkit can't make them: Check-In and secure fields, grant form types, form logic.
 * Email Trigger recipients and messages are set in Apricot afterwards (the type's setup note).
 */
export function publishChecklist(sections: DSection[], tier2: boolean): { items: ChecklistItem[]; changes: ChecklistChange[] } {
  const items: ChecklistItem[] = [];
  const changes: ChecklistChange[] = [];
  const fields = sections.flatMap((s) => s.rows.flat());
  if (!fields.length) return { items, changes };
  const sectionOf = (f: DField) => sections.find((s) => s.rows.some((r) => r.includes(f)))!;

  // Every field label differs, apart from Labels (types 27 and 28).
  const labels = new Set<string>();
  for (const f of fields) {
    if (f.type === 27 || f.type === 28) continue;
    const k = designerName(f.label);
    if (labels.has(k)) items.push({ level: "error", key: "label", field: f, message: `Two fields are labeled "${f.label.trim()}". Apricot needs each label on a form to be different.`, fix: `Give one of them its own label, for example "${f.label.trim()} (${sectionOf(f).name})".` });
    labels.add(k);
  }
  // Every section name differs.
  const names = new Set<string>();
  for (const s of sections) {
    const k = designerName(s.name);
    if (names.has(k)) items.push({ level: "error", key: "name", section: s, message: `Two sections are called "${s.name.trim()}". Apricot needs each section name on a form to be different.`, fix: "Give one of them its own name." });
    names.add(k);
  }
  // A masked field's options have different values.
  for (const f of fields) {
    if (![76, 77, 78, 79].includes(f.type)) continue;
    const values = new Set<string>();
    for (const o of f.options ?? []) {
      const raw = o.lastIndexOf("|") < 0 ? "" : o.slice(o.lastIndexOf("|") + 1).trim();
      const v = designerName(raw);
      if (!v) continue;
      if (values.has(v)) {
        items.push({ level: "error", key: "options", field: f, message: `"${f.label}" has the value "${raw}" on more than one option. Apricot needs each value of a masked field to be different.`, fix: 'Give each option its own value, as "Label|Value".' });
        break;
      }
      values.add(v);
    }
  }
  // Tier 1: from 1 to 10 fields in the duplicate check.
  const dupes = fields.filter((f) => f.duplicate).length;
  if (!tier2 && dupes > 10) items.push({ level: "error", key: "duplicate", message: `${dupes} fields are in the duplicate check. Apricot allows up to 10 on a form.`, fix: 'Keep "duplicate": true only on the fields that identify a record.' });
  if (!tier2 && dupes === 0) items.push({ level: "needs", key: "duplicate", message: "No field is in the duplicate check. Apricot publishes a Tier 1 form only when at least one is.", fix: 'Ask the user which fields identify a record (for example Name and Date of Birth). Then set "duplicate": true on them.' });

  // A required field in Quick View. The designer counts any active field in a section that isn't hidden.
  const values = fields.filter((f) => holdsValue(f.type));
  let quick = values.find((f) => f.required && f.settings.quickView);
  if (!quick) {
    const req = values.filter((f) => f.required);
    const shown = req.filter((f) => !f.settings.hidden);
    quick = shown.find((f) => f.duplicate && f.type === 5) ?? shown.find((f) => f.duplicate) ?? shown.find((f) => f.type === 5) ?? shown[0] ?? req[0];
    if (quick) {
      quick.settings.quickView = true;
      changes.push({ field: quick, message: `"${quick.label}" is in Quick View, because Apricot publishes a form only when a required field is in Quick View.` });
    } else {
      items.push({ level: "needs", key: "required", message: "No field is required. Apricot publishes a form only when a required field is in Quick View.", fix: 'Ask the user which field must be filled in on every record (usually the name). Then set "required": true on it.' });
    }
  }
  // Tier 1: a searchable field.
  if (!tier2 && values.length && !values.some((f) => f.settings.searchable)) {
    const f = quick ?? values[0]!;
    f.settings.searchable = true;
    changes.push({ field: f, message: `"${f.label}" is searchable, because Apricot needs a searchable field on a Tier 1 form.` });
  }
  return { items, changes };
}
