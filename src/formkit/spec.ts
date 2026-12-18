// The form spec: what the skill (or a person) writes to describe Apricot forms. It is forgiving on
// purpose (type names in plain words, fields found by label) because models of every size write it.
// compile.ts checks it and turns it into the toolkit's form designs.

/** One file can hold several forms: a Tier 1 form and the Tier 2 forms under it. */
export interface Spec {
  forms: SpecForm[];
}

export interface SpecForm {
  name: string;
  /** 1 (default) or 2. A form with a parent is Tier 2. */
  tier?: 1 | 2 | "1" | "2";
  /**
   * Tier 2 only: the Tier 1 form it goes under. The name of a form in this spec, or of a form already in
   * Apricot ({ "name": "Client Profile" }), or an Apricot form ID ({ "id": 130 } or 130).
   */
  parent?: string | number | { name?: string; id?: number };
  description?: string;
  /** Form settings by name or label: "Allow Drafts": true, "record_limit": 1 … */
  settings?: Record<string, unknown>;
  /** The field shown as each record's name (its label or ref). It must be required. */
  recordName?: string;
  sections: SpecSection[];
  /** Form logic: what shows, requires or locks fields and sections, by the answers on the form. */
  rules?: SpecRule[];
}

export interface SpecRule {
  /** Unique on the form. Defaults to "Rule 1", "Rule 2"… */
  name?: string;
  /** The conditions, numbered 1, 2, 3… in this order for "logic". */
  when: SpecCondition[];
  /** "all" (default) or "any" of the conditions. */
  match?: "all" | "any";
  /** Or the designer's Condition Logic: "1 and (2 or 3)". */
  logic?: string;
  then: SpecAction[];
}

export interface SpecCondition {
  /** The field it tests: its label or ref. */
  field: string;
  /** equals, not equals, any of, none of, contains, is empty, is not empty, greater than, between… (references/rules.md). */
  op: string;
  /** An option's label, text or a number; a list for "any of"; [low, high] for "between"; days for "within the last". */
  value?: string | number | (string | number)[];
}

export interface SpecAction {
  /** show, require, lock, highlight (fields); show, expand, scroll to, require, lock (sections). */
  action: string;
  field?: string;
  section?: string;
}

export interface SpecSection {
  name: string;
  /** Each row holds 1 to 9 fields, shown side by side. */
  rows?: SpecField[][];
  /** Or: a list of fields, each on its own row unless it says "besidePrevious": true. */
  fields?: SpecField[];
}

export type SpecOption = string | number | { label: string; value?: string | number };

export interface SpecField {
  label: string;
  /** An Apricot type name, another name for it ("short text", "select", "yes/no"), or its ID. */
  type: string | number;
  /** A short name other fields use to point at this one (calculations, recordName). Defaults to the label. */
  ref?: string;
  required?: boolean;
  /** Part of the form's duplicate check. */
  duplicate?: boolean;
  /**
   * Choice fields. A list of labels; for scored types (Likert, masked) "Label|Value" or { label, value }.
   * "unknown" (or { "unknown": true, "note": "…" }) when the source doesn't show them.
   * { "proposed": [...], "from": "US states" } when the skill suggests a list for someone to confirm.
   */
  options?: SpecOption[] | "unknown" | { unknown: true; note?: string } | { proposed: SpecOption[]; from?: string };
  /** Calculations: the fields they read, by ref or label, in order. */
  inputs?: string[];
  /** Link, Dynamic Dropdown, Dynamic Checkboxes: the form it uses, by name or Apricot form ID. */
  linkTo?: string | number;
  /** Shortcuts for common settings. */
  hint?: string;
  tooltip?: string;
  default?: string | number;
  min?: number | string;
  max?: number | string;
  charLimit?: number;
  /** In a fields list: on the same row as the field before it. */
  besidePrevious?: boolean;
  /** Any other setting, by name or label: "Searchable": false, "char_limit": 50, "phone_type": "US". */
  settings?: Record<string, unknown>;
  /** What the field was in the source (for example "star rating, 5 stars"). Shown to the reviewer. */
  source?: string;
  /** Why it maps the way it does, when it isn't exact. Shown to the reviewer. */
  note?: string;
}
