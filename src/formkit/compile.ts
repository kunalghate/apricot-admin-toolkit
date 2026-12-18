// Checks a form spec and turns it into the toolkit's form designs (layout.ts Design), one per form.
// Every problem says where it is and how to fix it, so a model can fix its own spec in a loop:
//   error   the spec is wrong: fix it.
//   needs   something only the user can answer (unknown options, which Tier 1 form): ask, then fix.
//   warning the spec was adjusted or something needs a step in Apricot afterwards: tell the user.
// A script is made only when there are no errors and nothing is needed.
import { CALC_INPUTS, canDuplicate, defaultSettings, FORM_SETTINGS, MAX_COLUMNS, noRequiredParts, publishChecklist, RECORD_NAME_TYPES, REF_TYPES, type Design, type DField, type DRule, type DRuleAction, type DRuleCondition, type DSection } from "../web/pages/alpha/layout";
import { actionWord, cmpOf, own, FIELD_ACTION, findAction, findOp, joinLogic, normalizeLogic, opsFor, optionPairs, RULE_KIND, SECTION_ACTION, time24, type OpDef } from "./rules";
import { findType, holdsValue, loose, nearTypes, optionStyle, ORG_SETTINGS, typeInfo, typeSettings } from "./fieldtypes";
import type { Spec, SpecField, SpecForm, SpecOption } from "./spec";
import type { AlphaFieldSettings, AlphaPropDef } from "../shared/types";

export type Level = "error" | "needs" | "warning";

export interface Problem {
  level: Level;
  /** Where, as a path in the spec: forms[0].sections[1].rows[2][0]. */
  path: string;
  form?: string;
  field?: string;
  message: string;
  /** What to do about it. */
  fix?: string;
}

/** What the design format has no place for: where a field came from, and what's still open. */
export interface FieldMeta {
  ref: string;
  source?: string;
  note?: string;
  /** The options were proposed by the skill, from this list ("US states"). Someone must confirm them. */
  proposedFrom?: string;
  /** The options aren't known yet. */
  unknownOptions?: string;
  /** Link or Dynamic field: the form it uses, by name. Found in Apricot when the script runs. */
  linkToName?: string;
}

export type ParentRef = { form: number } | { id: number } | { name: string };

export interface CompiledForm {
  name: string;
  tier: 1 | 2;
  /** Tier 2: its Tier 1 form. { form } is a form in this spec (by position in `forms`). */
  parent?: ParentRef;
  design: Design;
  /** By the design field's id. */
  meta: Record<string, FieldMeta>;
}

export interface Compiled {
  forms: CompiledForm[];
  problems: Problem[];
  counts: Record<Level, number>;
}

export interface CompileOptions {
  newGuid?: () => string;
}

// Keys people and models write for the same thing.
const FIELD_KEYS: Record<string, keyof SpecField> = {
  label: "label", name: "label", title: "label", question: "label", text: "label",
  type: "type", fieldtype: "type", kind: "type",
  ref: "ref", id: "ref", key: "ref",
  required: "required", isrequired: "required", mandatory: "required",
  duplicate: "duplicate", duplicatecheck: "duplicate", unique: "duplicate",
  options: "options", choices: "options", values: "options", items: "options",
  inputs: "inputs", calcinputs: "inputs", fields: "inputs",
  linkto: "linkTo", link: "linkTo", form: "linkTo", targetform: "linkTo",
  hint: "hint", placeholder: "hint",
  tooltip: "tooltip", help: "tooltip", helptext: "tooltip", description: "tooltip",
  default: "default", defaultvalue: "default",
  min: "min", minimum: "min", max: "max", maximum: "max",
  charlimit: "charLimit", maxlength: "charLimit", characterlimit: "charLimit",
  besideprevious: "besidePrevious", sameRow: "besidePrevious", samerow: "besidePrevious",
  settings: "settings", properties: "settings", props: "settings",
  source: "source", note: "note", notes: "note",
};

export const RULE_KEYS: Record<string, string> = {
  name: "name", title: "name", label: "name",
  when: "when", if: "when", conditions: "when", condition: "when", criteria: "when",
  then: "then", do: "then", actions: "then", action: "then", effects: "then",
  match: "match", combine: "match", join: "match",
  logic: "logic", conditionlogic: "logic", conditionstatement: "logic", expression: "logic",
  note: "note", notes: "note", description: "note", source: "note",
};
export const CONDITION_KEYS: Record<string, string> = {
  field: "field", question: "field", ref: "field", label: "field",
  op: "op", operator: "op", comparison: "op", test: "op",
  value: "value", values: "value", answer: "value", answers: "value",
  is: "is", equals: "is", isnot: "isNot", not: "isNot", anyof: "anyOf", in: "anyOf", oneof: "anyOf", noneof: "noneOf", notin: "noneOf",
};
export const ACTION_KEYS: Record<string, string> = { action: "action", do: "action", verb: "action", type: "action", field: "field", fields: "field", section: "section", sections: "section" };
const CHOICE_KINDS = ["select", "multi", "masked"];
const secure = (f: DField) => f.props.secure_field === 1 || f.props.secure_field === "1";

const COMMON: Record<string, keyof AlphaFieldSettings> = {
  searchable: "searchable", quickview: "quickView", hidden: "hidden", readonly: "readOnly", clearoncopy: "clearOnCopy",
  restricted: "restricted", tooltip: "tooltip", referencetag: "referenceTag", externalid: "externalId",
};

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const yes = (v: unknown): boolean | undefined => {
  if (typeof v === "boolean") return v;
  if (v === 1 || v === "1") return true;
  if (v === 0 || v === "0") return false;
  if (typeof v === "string") {
    const k = loose(v);
    if (["yes", "true", "on", "y", "checked"].includes(k)) return true;
    if (["no", "false", "off", "n", "unchecked", ""].includes(k)) return false;
  }
  return undefined;
};
const str = (v: unknown) => (v === undefined || v === null ? "" : String(v)).trim();

/** A name a model wrote instead of asking: "REPLACE_WITH_TIER1_FORM", "<parent form>", "TBD". */
export const looksLikePlaceholder = (s: string) => /^(?:<.*>|\[.*\]|\{.*\}|\?+|tbd|todo|unknown|n\/?a|none|x{3,}|.*\b(?:replace|placeholder|fill in|tbd|tbc|todo|your (?:tier ?1 )?form|parent form|tier ?1 form|form name|the parent)\b.*)$/i.test(s.replace(/[_-]+/g, " ").trim());

export function compile(input: unknown, opts: CompileOptions = {}): Compiled {
  const newGuid = opts.newGuid ?? (() => crypto.randomUUID());
  const problems: Problem[] = [];
  const add = (level: Level, path: string, message: string, fix?: string, form?: string, field?: string) =>
    problems.push({ level, path, message, ...(fix ? { fix } : {}), ...(form ? { form } : {}), ...(field ? { field } : {}) });
  const done = (forms: CompiledForm[]): Compiled => {
    const counts = { error: 0, needs: 0, warning: 0 };
    for (const p of problems) counts[p.level]++;
    return { forms, problems, counts };
  };

  // A single form without the "forms" list is fine too.
  const spec: Spec | null = isObj(input) && Array.isArray(input.forms) ? (input as unknown as Spec) : isObj(input) && Array.isArray(input.sections) ? { forms: [input as unknown as SpecForm] } : null;
  if (!spec) {
    add("error", "", "The spec must be an object with a \"forms\" list.", 'Write { "forms": [ { "name": …, "sections": [ … ] } ] }.');
    return done([]);
  }
  if (spec.forms.length === 0) add("error", "forms", "The spec has no forms.", "Add at least one form.");

  const names = spec.forms.map((f) => (isObj(f) ? str(f.name) : ""));
  const compiled: CompiledForm[] = [];

  spec.forms.forEach((form, fi) => {
    const fp = `forms[${fi}]`;
    if (!isObj(form)) {
      add("error", fp, "Each form must be an object.");
      return;
    }
    const name = str(form.name);
    if (!name) add("error", `${fp}.name`, "The form has no name.", "Give it the name people will see in Apricot.");
    else if (names.filter((n) => loose(n) === loose(name)).length > 1) add("error", `${fp}.name`, `Two forms are named "${name}".`, "Give each form its own name.", name);
    if (name.length > 100) add("warning", `${fp}.name`, `The form name is ${name.length} characters long.`, "Use a shorter name.", name);

    // Tier and parent.
    const tierIn = form.tier === undefined ? undefined : Number(form.tier);
    if (tierIn !== undefined && tierIn !== 1 && tierIn !== 2) add("error", `${fp}.tier`, `Tier must be 1 or 2, not ${JSON.stringify(form.tier)}.`, undefined, name);
    let tier: 1 | 2 = tierIn === 2 || (tierIn === undefined && form.parent !== undefined && form.parent !== null && form.parent !== "") ? 2 : 1;
    let parent: ParentRef | undefined;
    if (tier === 1 && form.parent !== undefined && form.parent !== null && form.parent !== "") {
      add("error", `${fp}.parent`, "A Tier 1 form has no parent.", 'Remove "parent", or set "tier": 2.', name);
    }
    if (tier === 2) {
      const p = form.parent;
      const pName = typeof p === "string" ? p.trim() : isObj(p) ? str(p.name) : "";
      const pId = typeof p === "number" ? p : isObj(p) && p.id !== undefined ? Number(p.id) : typeof p === "string" && /^\d+$/.test(p.trim()) ? Number(p) : NaN;
      if (Number.isInteger(pId) && pId > 0) parent = { id: pId };
      else if (pName && looksLikePlaceholder(pName))
        add("needs", `${fp}.parent`, `"${pName}" looks like a placeholder, not the name of a form.`, 'Ask the user which Tier 1 form it goes under. Then set "parent" to the form\'s name (in this spec or in Apricot) or its Apricot form ID.', name);
      else if (pName) {
        const local = names.findIndex((n, i) => i !== fi && loose(n) === loose(pName));
        if (local >= 0) {
          const pf = spec.forms[local]!;
          if (Number(pf.tier ?? 1) === 2 || (pf.tier === undefined && pf.parent)) add("error", `${fp}.parent`, `"${pName}" is a Tier 2 form. A Tier 2 form goes under a Tier 1 form.`, undefined, name);
          parent = { form: local };
        } else parent = { name: pName };
      } else {
        add("needs", `${fp}.parent`, "This Tier 2 form doesn't say which Tier 1 form it goes under.", 'Ask the user. Then set "parent" to the form\'s name (in this spec or in Apricot) or its Apricot form ID.', name);
      }
    }

    const meta: Record<string, FieldMeta> = {};
    const sections: DSection[] = [];
    const refs = new Map<string, DField[]>();
    // Settings that point at other fields, filled in once every field has its GUID.
    const later: (() => void)[] = [];
    const paths = new Map<string, string>();
    let fieldN = 0;

    const sectionsIn = Array.isArray(form.sections) ? form.sections : [];
    if (sectionsIn.length === 0) add("error", `${fp}.sections`, "The form has no sections.", 'Add "sections": [ { "name": "Main", "rows": [ … ] } ].', name);

    sectionsIn.forEach((sec, si) => {
      const sp = `${fp}.sections[${si}]`;
      if (!isObj(sec)) return add("error", sp, "Each section must be an object.", undefined, name);
      let secName = str(sec.name);
      if (!secName) {
        secName = si === 0 ? "Main" : `Section ${si + 1}`;
        add("warning", `${sp}.name`, `A section has no name. It's called "${secName}".`, undefined, name);
      }
      // Rows as given, or a fields list with each field on its own row.
      const rowsIn: { f: unknown; path: string }[][] = [];
      if (Array.isArray(sec.rows)) {
        sec.rows.forEach((r: unknown, ri: number) => {
          if (Array.isArray(r)) rowsIn.push(r.map((f, ci) => ({ f, path: `${sp}.rows[${ri}][${ci}]` })));
          else if (isObj(r)) rowsIn.push([{ f: r, path: `${sp}.rows[${ri}]` }]); // a row written as one field
          else add("error", `${sp}.rows[${ri}]`, "Each row must be a list of fields.", undefined, name);
        });
      }
      if (Array.isArray(sec.fields)) {
        sec.fields.forEach((f: unknown, i: number) => {
          const path = `${sp}.fields[${i}]`;
          const beside = isObj(f) && Object.entries(f).some(([k, v]) => FIELD_KEYS[loose(k)] === "besidePrevious" && yes(v));
          if (beside && rowsIn.length > 0) rowsIn[rowsIn.length - 1]!.push({ f, path });
          else rowsIn.push([{ f, path }]);
        });
      }
      if (!Array.isArray(sec.rows) && !Array.isArray(sec.fields)) add("error", sp, `Section "${secName}" has no rows.`, 'Add "rows": [ [ field, field ], [ field ] ].', name);

      const rows: DField[][] = [];
      for (const row of rowsIn) {
        const out: DField[] = [];
        for (const { f, path } of row) {
          const field = makeField(f, path);
          if (field) out.push(field);
        }
        // A row holds up to 9 fields: the rest go on the next rows.
        for (let i = 0; i < out.length; i += MAX_COLUMNS) rows.push(out.slice(i, i + MAX_COLUMNS));
        if (out.length > MAX_COLUMNS) add("warning", row[0]!.path.replace(/\[\d+\]$/, ""), `A row had ${out.length} fields. Apricot shows up to ${MAX_COLUMNS} side by side, so it's split into ${Math.ceil(out.length / MAX_COLUMNS)} rows.`, undefined, name);
      }
      if (rows.length === 0 && (Array.isArray(sec.rows) || Array.isArray(sec.fields))) add("warning", sp, `Section "${secName}" has no fields, so it's left out.`, undefined, name);
      else if (rows.length) sections.push({ id: `s${si + 1}`, name: secName, rows });
    });

    function makeField(raw: unknown, path: string): DField | null {
      if (!isObj(raw)) {
        add("error", path, "Each field must be an object with a label and a type.", undefined, name);
        return null;
      }
      // Known keys, whatever way they're written.
      const f: Partial<Record<keyof SpecField, unknown>> = {};
      for (const [k, v] of Object.entries(raw)) {
        const key = FIELD_KEYS[loose(k)] ?? FIELD_KEYS[k];
        if (key) {
          if (f[key] === undefined) f[key] = v;
        } else add("warning", `${path}.${k}`, `"${k}" isn't a field key, so it's ignored.`, `Put type settings in "settings". Field keys: label, type, required, duplicate, options, ref, inputs, linkTo, hint, tooltip, default, min, max, charLimit, settings, source, note.`, name, str(raw.label));
      }
      const label = str(f.label);
      if (!label) {
        add("error", `${path}.label`, "A field has no label.", "Give it the label people will see.", name);
        return null;
      }
      const t = findType(typeof f.type === "string" && /^\d+$/.test(f.type.trim()) ? Number(f.type) : f.type);
      if (!t) {
        const near = typeof f.type === "string" ? nearTypes(f.type) : [];
        add("error", `${path}.type`, `"${label}": ${f.type === undefined ? "no type" : `the type ${JSON.stringify(f.type)} isn't an Apricot field type`}.`, near.length ? `Did you mean ${near.map((n) => `"${n}"`).join(", ")}? Run the types command for the full list.` : "Run the types command for the full list.", name, label);
        return null;
      }
      const type = t.id;
      fieldN++;
      const id = `f${fi + 1}_${fieldN}`;
      const holds = holdsValue(type);
      const field: DField = {
        id,
        guid: newGuid(),
        label,
        type,
        required: false,
        duplicate: false,
        settings: defaultSettings(type),
        props: noRequiredParts(type),
      };
      const m: FieldMeta = { ref: str(f.ref) || label };
      if (f.source !== undefined) m.source = str(f.source);
      if (f.note !== undefined) m.note = str(f.note);
      meta[id] = m;
      for (const key of new Set([loose(m.ref), loose(label)])) refs.set(key, [...(refs.get(key) ?? []), field]);

      const req = f.required === undefined ? false : yes(f.required);
      if (req === undefined) add("error", `${path}.required`, `"${label}": required must be true or false.`, undefined, name, label);
      else if (req && !holds) add("warning", `${path}.required`, `"${label}" is a ${t.label} field, which holds no value, so it can't be required.`, undefined, name, label);
      else field.required = !!req;
      // A required Address Lookup has its main parts required, as in the Forms page (CreateForm.tsx).
      if (field.required) for (const k of Object.keys(field.props)) if (k.startsWith("require_")) delete field.props[k];

      const dup = f.duplicate === undefined ? false : yes(f.duplicate);
      if (dup === undefined) add("error", `${path}.duplicate`, `"${label}": duplicate must be true or false.`, undefined, name, label);
      else if (dup && !canDuplicate(type, tier === 2)) {
        add("warning", `${path}.duplicate`, `Apricot doesn't allow a duplicate check on a ${t.label} field${holds ? " on a Tier 2 form" : ""}. "${label}" isn't part of it.`, undefined, name, label);
      } else field.duplicate = !!dup;

      // Options.
      const style = optionStyle(type);
      if (style) {
        const o = f.options;
        if (o === undefined || o === null || (Array.isArray(o) && o.length === 0)) {
          if (style !== "milestones") {
            m.unknownOptions = "";
            add("needs", `${path}.options`, `"${label}" has no options.`, 'Ask the user for them, or set "options": "unknown" until you know.', name, label);
          }
        } else if (o === "unknown" || (isObj(o) && o.unknown)) {
          m.unknownOptions = isObj(o) ? str(o.note) : "";
          add("needs", `${path}.options`, `The options of "${label}" aren't known.${m.unknownOptions ? ` ${m.unknownOptions}` : ""}`, "Ask the user for them. Then write them as a list.", name, label);
        } else if (isObj(o) && Array.isArray(o.proposed)) {
          m.proposedFrom = str(o.from);
          field.options = options(o.proposed as SpecOption[], style, `${path}.options.proposed`, label);
          add("needs", `${path}.options`, `The options of "${label}" are proposed${m.proposedFrom ? ` (${m.proposedFrom})` : ""}, not taken from the source.`, "Ask the user to confirm them. Then write them as a plain list.", name, label);
        } else if (Array.isArray(o)) {
          field.options = options(o as SpecOption[], style, `${path}.options`, label);
        } else add("error", `${path}.options`, `"${label}": options must be a list, "unknown", or { "proposed": [ … ] }.`, undefined, name, label);
      } else if (f.options !== undefined && !(Array.isArray(f.options) && f.options.length === 0)) {
        add("warning", `${path}.options`, `"${label}" is a ${t.label} field, which has no options, so they're left out.`, "Use a Dropdown, Radio Button or Checkbox for a list of options.", name, label);
      }

      // Settings: the shortcuts, then "settings".
      const defs = typeSettings(type);
      const want: [string, unknown, string][] = [];
      const shortcut = (key: keyof SpecField, props: string[], fallbackCommon?: keyof AlphaFieldSettings) => {
        if (f[key] === undefined) return;
        const prop = props.find((p) => defs.some((d) => d.property === p));
        if (prop) want.push([prop, f[key], `${path}.${key}`]);
        else if (fallbackCommon) want.push([fallbackCommon, f[key], `${path}.${key}`]);
        else add("warning", `${path}.${key}`, `A ${t.label} field has no "${key}" setting, so it's left out.`, undefined, name, label);
      };
      shortcut("hint", ["hint"], "tooltip");
      shortcut("tooltip", [], "tooltip");
      shortcut("default", ["default_value"]);
      shortcut("min", ["minimum_value"]);
      shortcut("max", ["maximum_value"]);
      shortcut("charLimit", ["char_limit"]);
      if (f.settings !== undefined) {
        if (!isObj(f.settings)) add("error", `${path}.settings`, `"${label}": settings must be an object.`, undefined, name, label);
        else for (const [k, v] of Object.entries(f.settings)) want.push([k, v, `${path}.settings.${k}`]);
      }
      for (const [k, v, p] of want) setSetting(field, defs, k, v, p, t.label);

      // Calculations: their inputs point at fields by GUID once every field is made.
      const calc = CALC_INPUTS[type];
      if (calc) {
        const ins = Array.isArray(f.inputs) ? f.inputs.map(str) : [];
        if (!Array.isArray(f.inputs)) add("error", `${path}.inputs`, `"${label}" is a calculation, so it needs "inputs": the fields it reads.`, `Write "inputs": [${calc.slots.map((s) => `"<${s.ref} field>"`).join(", ")}].`, name, label);
        else if (ins.length < calc.slots.length || (!calc.more && ins.length > calc.slots.length)) {
          add("error", `${path}.inputs`, `"${label}" reads ${calc.more ? `${calc.slots.length} or more fields` : `${calc.slots.length} field${calc.slots.length > 1 ? "s" : ""}`} (${calc.slots.map((s) => s.label).join(", ")}), not ${ins.length}.`, undefined, name, label);
        } else {
          later.push(() => {
            ins.forEach((ref, i) => {
              const slot = calc.slots[i] ?? { key: `calc_field_${i}`, ref: calc.slots[0]!.ref, label: `Field ${i + 1}` };
              const target = findRef(ref, `${path}.inputs[${i}]`, label);
              if (!target) return;
              if (target === field) return add("error", `${path}.inputs[${i}]`, `"${label}" can't read itself.`, undefined, name, label);
              if (!REF_TYPES[slot.ref]!.includes(target.type)) {
                return add("error", `${path}.inputs[${i}]`, `"${label}": ${slot.label} must be a ${slot.ref} field. "${target.label}" is a ${typeInfo(target.type)?.label} field.`, undefined, name, label);
              }
              field.props[slot.key] = target.guid;
            });
          });
        }
      } else if (f.inputs !== undefined) add("warning", `${path}.inputs`, `"${label}" isn't a calculation, so "inputs" is left out.`, undefined, name, label);

      // Link and Dynamic fields: the form they use.
      if ([38, 49, 50].includes(type)) {
        const to = f.linkTo;
        if (to === undefined || str(to) === "") add("needs", `${path}.linkTo`, `"${label}" doesn't say which form it ${type === 38 ? "links to" : "reads from"}.`, 'Ask the user. Then set "linkTo" to the form\'s name or Apricot form ID.', name, label);
        else if (/^\d+$/.test(str(to))) field.props.link_to = str(to);
        else if (looksLikePlaceholder(str(to))) add("needs", `${path}.linkTo`, `"${label}": "${str(to)}" looks like a placeholder, not the name of a form.`, 'Ask the user. Then set "linkTo" to the form\'s name or Apricot form ID.', name, label);
        else m.linkToName = str(to);
      } else if (f.linkTo !== undefined) add("warning", `${path}.linkTo`, `"${label}" isn't a Link, so "linkTo" is left out.`, undefined, name, label);
      if (type === 64) later.push(() => autoPopulate(field, path));

      if (t.setup) add("warning", path, `"${label}" (${t.label}): ${t.setup}`, undefined, name, label);
      paths.set(id, path);
      return field;
    }

    function options(list: SpecOption[], style: string, path: string, label: string): string[] {
      const out: string[] = [];
      let numbered = false;
      list.forEach((o, i) => {
        let l = "", v = "";
        if (isObj(o)) {
          l = str(o.label);
          v = str(o.value);
        } else {
          const s = str(o);
          const cut = s.lastIndexOf("|");
          if (style === "paired" && cut > 0) [l, v] = [s.slice(0, cut).trim(), s.slice(cut + 1).trim()];
          else l = s;
        }
        if (l.includes("|")) {
          add("warning", `${path}[${i}]`, `"${label}": an option can't contain "|", so it's replaced with a space.`, undefined, name, label);
          l = l.replaceAll("|", " ").replace(/\s+/g, " ").trim();
        }
        if (!l) return;
        if (/^(…|\.{2,}|etc\.?|and so on|more|other options|tbd|todo|\?+)$/i.test(l)) {
          add("error", `${path}[${i}]`, `"${label}": "${l}" isn't an option. It stands for options left out.`, 'Write every option, or use "unknown" if you don\'t know them.', name, label);
          return;
        }
        if (style === "paired") {
          if (!v) {
            v = String(i + 1);
            numbered = true;
          }
          out.push(`${l}|${v}`);
        } else out.push(l);
      });
      if (numbered) add("warning", path, `"${label}": options without a value are numbered 1, 2, 3… in order. Apricot stores these numbers.`, 'If the scores differ, write "Label|Value".', name, label);
      if (style === "milestones") {
        if (out.length > 10) add("error", path, `"${label}" has ${out.length} levels. Milestones/Goals has up to 10.`, undefined, name, label);
        return out.slice(0, 10).concat(Array(Math.max(0, 10 - out.length)).fill(""));
      }
      const seen = new Set<string>();
      for (const o of out) {
        const key = loose(o.split("|")[0]!);
        if (seen.has(key)) add("warning", path, `"${label}" has the option "${o.split("|")[0]}" twice.`, undefined, name, label);
        seen.add(key);
      }
      if (out.length === 0 && style !== "milestones") add("needs", path, `"${label}" has no options.`, "Ask the user for them.", name, label);
      return out;
    }

    function setSetting(field: DField, defs: AlphaPropDef[], key: string, value: unknown, path: string, typeLabel: string) {
      const k = loose(key);
      const common = COMMON[k];
      if (common) {
        if (common === "tooltip" || common === "referenceTag" || common === "externalId") (field.settings[common] as string) = str(value);
        else {
          const b = yes(value);
          if (b === undefined) return add("error", path, `"${field.label}": ${key} must be true or false.`, undefined, name, field.label);
          (field.settings[common] as boolean) = b;
        }
        return;
      }
      const def = defs.find((d) => d.property === key) ?? defs.find((d) => loose(d.property) === k) ?? defs.find((d) => loose(d.label) === k) ?? defs.find((d) => loose(d.label).startsWith(k) && k.length >= 4);
      if (!def) {
        const known = defs.filter((d) => !ORG_SETTINGS.has(d.property) && d.kind !== "hidden" && d.kind !== "field" && d.property !== "restricted_description").map((d) => d.property);
        return add("error", path, `A ${typeLabel} field has no setting "${key}".`, `Its settings: ${[...known, "searchable", "quickView", "hidden", "readOnly", "clearOnCopy", "restricted", "tooltip"].join(", ")}.`, name, field.label);
      }
      if (ORG_SETTINGS.has(def.property) || def.kind === "hidden" || def.kind === "field") {
        return add("error", path, `"${field.label}": "${def.property}" is set another way.`, def.property === "link_to" ? 'Use "linkTo".' : def.kind === "field" ? 'Use "inputs".' : "It depends on the organization: set it in Apricot after creating the form.", name, field.label);
      }
      if (def.kind === "checkbox") {
        const b = yes(value);
        if (b === undefined) return add("error", path, `"${field.label}": ${def.label} must be true or false.`, undefined, name, field.label);
        field.props[def.property] = b ? 1 : 0;
      } else if (def.kind === "select" || def.kind === "radio") {
        const v = str(value);
        const c = (def.choices ?? []).find((c) => c.value === v) ?? (def.choices ?? []).find((c) => loose(c.label) === loose(v) || loose(c.value) === loose(v));
        if (!c) return add("error", path, `"${field.label}": ${def.label} can't be ${JSON.stringify(value)}.`, `Use one of: ${(def.choices ?? []).map((c) => `"${c.value}" (${c.label})`).join(", ")}.`, name, field.label);
        field.props[def.property] = c.value;
      } else if (def.kind === "number") {
        if (str(value) !== "" && !/^-?\d+(\.\d+)?$/.test(str(value))) return add("error", path, `"${field.label}": ${def.label} must be a number.`, undefined, name, field.label);
        field.props[def.property] = str(value);
      } else field.props[def.property] = str(value);
    }

    function findRef(ref: string, path: string, from: string): DField | undefined {
      const hits = refs.get(loose(ref)) ?? [];
      if (hits.length === 1) return hits[0];
      if (hits.length > 1) add("error", path, `"${from}": more than one field is called "${ref}".`, 'Give one of them a "ref" and use that.', name, from);
      else add("error", path, `"${from}": no field on this form is called "${ref}".`, "Use the label or ref of a field on the same form.", name, from);
      return undefined;
    }

    function autoPopulate(field: DField, path: string) {
      const links = sections.flatMap((s) => s.rows.flat()).filter((x) => x.type === 38);
      if (links.length === 1) field.props.linking_field_guid = links[0]!.guid;
      if (links.length === 0) add("error", path, `"${field.label}" is an Auto Populate field, which copies through a Link on the same form. This form has no Link.`, "Add a Link field, or use another type.", name, field.label);
      add("warning", path, `"${field.label}" (Auto Populate): pick the field it copies in Apricot after creating the form.`, undefined, name, field.label);
    }

    for (const fn of later) fn();

    // Form settings.
    const formProps: Record<string, string | number> = {};
    if (form.description !== undefined) formProps.description = str(form.description);
    if (form.settings !== undefined) {
      if (!isObj(form.settings)) add("error", `${fp}.settings`, "Form settings must be an object.", undefined, name);
      else
        for (const [k, v] of Object.entries(form.settings)) {
          const p = `${fp}.settings.${k}`;
          if (loose(k) === "description") {
            formProps.description = str(v);
            continue;
          }
          const def = FORM_SETTINGS.find((d) => d.key === k || loose(d.key) === loose(k) || loose(d.label) === loose(k));
          if (!def) {
            add("error", p, `"${k}" isn't a form setting.`, `Form settings: description, ${FORM_SETTINGS.map((d) => `${d.key} (${d.label})`).join(", ")}.`, name);
            continue;
          }
          if (def.tier2 && tier !== 2) {
            add("warning", p, `${def.label} is a Tier 2 setting, so it's left out of this Tier 1 form.`, undefined, name);
            continue;
          }
          if (def.kind === "flag") {
            const b = yes(v);
            if (b === undefined) add("error", p, `${def.label} must be true or false.`, undefined, name);
            else formProps[def.key] = b ? 1 : 0;
          } else if (def.kind === "number") {
            const n = Number(v);
            if (!Number.isInteger(n) || n < 0) add("error", p, `${def.label} must be a whole number, 0 or more.`, undefined, name);
            else formProps[def.key] = n;
          } else {
            const c = def.choices?.find((c) => c.value === str(v) || loose(c.label) === loose(str(v)));
            if (!c) add("error", p, `${def.label} can't be ${JSON.stringify(v)}.`, `Use one of: ${def.choices?.map((c) => `"${c.value}" (${c.label})`).join(", ")}.`, name);
            else formProps[def.key] = c.value;
          }
        }
    }
    if (form.recordName !== undefined && str(form.recordName) !== "") {
      const r = str(form.recordName);
      const sys = { recordid: "", creationdate: "system:creation_date", modificationdate: "system:modification_date" }[loose(r)];
      if (sys !== undefined) {
        if (sys) formProps.record_name_field_guid = sys;
      } else {
        const target = findRef(r, `${fp}.recordName`, "recordName");
        if (target) {
          if (!RECORD_NAME_TYPES.includes(target.type)) add("error", `${fp}.recordName`, `"${target.label}" can't be the record name: Apricot doesn't offer a ${typeInfo(target.type)?.label} field for it.`, undefined, name);
          else if (!target.required) add("error", `${fp}.recordName`, `"${target.label}" can be the record name only if it's required.`, `Set "required": true on "${target.label}", or pick another field.`, name);
          else formProps.record_name_field_guid = target.guid;
        }
      }
    }
    // Form logic rules.
    const rules: DRule[] = [];
    if (form.rules !== undefined && form.rules !== null) {
      if (!Array.isArray(form.rules)) add("error", `${fp}.rules`, "Rules must be a list.", 'Write "rules": [ { "when": [ … ], "then": [ … ] } ].', name);
      else {
        const rulePaths: string[] = [];
        form.rules.forEach((r: unknown, ri: number) => {
          const rule = makeRule(r, `${fp}.rules[${ri}]`, ri);
          if (rule) {
            rules.push(rule);
            rulePaths.push(`${fp}.rules[${ri}]`);
          }
        });
        // Rules without a name are named after what they do first: "Show Branch".
        const key = (n: string) => n.replace(/\s+/g, " ").trim().toLowerCase();
        const seen = new Set<string>();
        rules.forEach((r, i) => {
          if (!r.name) return;
          if (seen.has(key(r.name))) add("error", `${rulePaths[i]}.name`, `Two rules are named "${r.name}".`, "Give each rule its own name.", name);
          seen.add(key(r.name));
        });
        for (const r of rules) {
          if (r.name) continue;
          const a = r.actions[0]!;
          const word = actionWord(a.action, a.section !== undefined);
          const what = a.section !== undefined ? sections.find((s) => s.id === a.section)!.name : sections.flatMap((s) => s.rows.flat()).find((f) => f.guid === a.field)!.label;
          const base = `${word[0]!.toUpperCase()}${word.slice(1)} ${what}`;
          let n = base;
          for (let k = 2; seen.has(key(n)); k++) n = `${base} (${k})`;
          r.name = n;
          seen.add(key(n));
        }
      }
    }

    function ruleRef(ref: string, path: string, rname: string): DField | undefined {
      const hits = refs.get(loose(ref)) ?? [];
      if (hits.length === 1) return hits[0];
      if (hits.length > 1) add("error", path, `Rule "${rname}": more than one field is called "${ref}".`, 'Give one of them a "ref" and use that.', name);
      else add("error", path, `Rule "${rname}": no field on this form is called "${ref}".`, "Use the label or ref of a field on the same form.", name);
      return undefined;
    }

    function makeRule(raw: unknown, rp: string, ri: number): DRule | null {
      if (!isObj(raw)) {
        add("error", rp, 'Each rule must be an object with "when" and "then".', undefined, name);
        return null;
      }
      const r: Partial<Record<string, unknown>> = {};
      for (const [k, v] of Object.entries(raw)) {
        const key = own(RULE_KEYS, loose(k));
        if (key) {
          if (r[key] === undefined) r[key] = v;
        } else add("warning", `${rp}.${k}`, `"${k}" isn't a rule key, so it's ignored.`, "Rule keys: name, when, match, logic, then.", name);
      }
      const rname = str(r.name) || `Rule ${ri + 1}`;
      let ok = true;
      const conds = Array.isArray(r.when) ? r.when : isObj(r.when) ? [r.when] : [];
      if (!conds.length) {
        add("error", `${rp}.when`, `Rule "${rname}" has no conditions.`, 'Add "when": [ { "field": "<field>", "op": "equals", "value": "<answer>" } ].', name);
        ok = false;
      }
      const acts = Array.isArray(r.then) ? r.then : isObj(r.then) ? [r.then] : [];
      if (!acts.length) {
        add("error", `${rp}.then`, `Rule "${rname}" does nothing.`, 'Add "then": [ { "action": "show", "field": "<field>" } ].', name);
        ok = false;
      }
      const conditions: DRuleCondition[] = [];
      conds.forEach((c, ci) => {
        const x = makeCondition(c, `${rp}.when[${ci}]`, rname);
        if (x) conditions.push(x);
        else ok = false;
      });
      const actions: DRuleAction[] = [];
      acts.forEach((a, ai) => {
        const x = makeActions(a, `${rp}.then[${ai}]`, rname);
        if (x) actions.push(...x);
        else ok = false;
      });
      const match = r.match === undefined ? "all" : loose(str(r.match));
      if (!["all", "any", "and", "or"].includes(match)) {
        add("error", `${rp}.match`, `Rule "${rname}": match must be "all" or "any".`, undefined, name);
        ok = false;
      }
      let logic = joinLogic(conds.length, match === "any" || match === "or");
      if (r.logic !== undefined && str(r.logic) !== "") {
        const l = normalizeLogic(str(r.logic), conds.length);
        if (l === null) {
          add("error", `${rp}.logic`, `Rule "${rname}": the logic "${str(r.logic)}" isn't valid.`, `Number the conditions 1 to ${conds.length} in the order of "when", use each number, join them with "and" or "or", and use brackets when mixing the two: "1 and (2 or 3)".`, name);
          ok = false;
        } else logic = l;
      }
      if (!ok) return null;
      return { name: str(r.name), logic, conditions, actions };
    }

    function makeCondition(raw: unknown, cp: string, rname: string): DRuleCondition | null {
      if (!isObj(raw)) {
        add("error", cp, `Rule "${rname}": each condition must be an object: { "field": …, "op": …, "value": … }.`, undefined, name);
        return null;
      }
      const c: Partial<Record<string, unknown>> = {};
      for (const [k, v] of Object.entries(raw)) {
        const key = own(CONDITION_KEYS, loose(k));
        if (key) {
          if (c[key] === undefined) c[key] = v;
        } else add("warning", `${cp}.${k}`, `"${k}" isn't a condition key, so it's ignored.`, "Condition keys: field, op, value.", name);
      }
      let word = "", value: unknown;
      if (c.op !== undefined) [word, value] = [str(c.op), c.value];
      else if (c.is !== undefined) [word, value] = ["equals", c.is];
      else if (c.isNot !== undefined) [word, value] = ["not equals", c.isNot];
      else if (c.anyOf !== undefined) [word, value] = ["any of", c.anyOf];
      else if (c.noneOf !== undefined) [word, value] = ["none of", c.noneOf];
      const fref = str(c.field);
      if (!fref) {
        add("error", `${cp}.field`, `Rule "${rname}": a condition doesn't say which field it tests.`, 'Write { "field": "<label or ref>", "op": "equals", "value": "<answer>" }.', name);
        return null;
      }
      const target = ruleRef(fref, `${cp}.field`, rname);
      if (!target) return null;
      const kind = own(RULE_KIND, String(target.type));
      const tl = typeInfo(target.type)?.label ?? `type ${target.type}`;
      if (!kind) {
        add("error", `${cp}.field`, `Rule "${rname}": rules made here can't test a ${tl} field ("${target.label}").`, "Leave the rule out, and note on the field what shows it, to set up in Apricot.", name, target.label);
        return null;
      }
      if (secure(target)) return add("error", `${cp}.field`, `Rule "${rname}": "${target.label}" is a secure field. Apricot doesn't allow secure fields in form logic.`, undefined, name, target.label), null;
      if (!word) {
        add("error", `${cp}.op`, `Rule "${rname}": the condition on "${target.label}" has no "op".`, `Use one of: ${opsFor(kind).join(", ")}.`, name, target.label);
        return null;
      }
      const o = findOp(word);
      if (!o) {
        add("error", `${cp}.op`, `Rule "${rname}": "${word}" isn't an operator.`, `Use one of: ${opsFor(kind).join(", ")}.`, name, target.label);
        return null;
      }
      if (!o.kinds.includes(kind)) {
        add("error", `${cp}.op`, `Rule "${rname}": a ${tl} field can't be tested with "${o.name}".`, `Use one of: ${opsFor(kind).join(", ")}.${kind === "date" ? " Rules made here compare dates only with today or a number of days; set other date rules in Apricot." : ""}`, name, target.label);
        return null;
      }
      const v = conditionValue(o, kind, target, value, cp, rname);
      if (v === null) return null;
      return { field: target.guid, op: cmpOf(o, kind), ...(o.not ? { not: true } : {}), ...(v !== "" ? { value: v } : {}) };
    }

    function conditionValue(o: OpDef, kind: string, target: DField, raw: unknown, cp: string, rname: string): string | null {
      const known = meta[target.id]?.unknownOptions === undefined;
      const opts = optionPairs(target);
      const fail = (message: string, fix?: string) => (add("error", `${cp}.value`, `Rule "${rname}": ${message}`, fix, name, target.label), null);
      const choice = (x: unknown): string | null => {
        const s = str(x);
        const hit = opts.find((p) => p.label === s) ?? opts.find((p) => loose(p.label) === loose(s)) ?? (kind === "masked" ? opts.find((p) => p.value === s) : undefined);
        if (hit) return hit.value;
        if (!known) return s;
        return fail(`"${target.label}" has no option "${s}".`, `Its options: ${opts.map((p) => `"${p.label}"`).join(", ")}.`);
      };
      const number = (x: unknown): string | null => (/^-?\d+(\.\d+)?$/.test(str(x)) ? str(x) : fail(`"${o.name}" needs a number, not ${JSON.stringify(x ?? null)}.`));
      const clock = (x: unknown): string | null => time24(str(x)) ?? fail(`${JSON.stringify(x ?? null)} isn't a time.`, 'Write it like "14:30" or "2:30 PM".');
      switch (o.value) {
        case "none":
          return "";
        case "checked":
          if (opts.length !== 1) return fail(`"checked" is for a single tick box. "${target.label}" has ${opts.length} options.`, 'Use "any of" with the options that count.');
          return opts[0]!.value;
        case "days": {
          if (!/^\d+$/.test(str(raw)) || Number(str(raw)) < 1) return fail(`"${o.name}" needs a number of days, 1 or more.`);
          return String(Number(str(raw)));
        }
        case "one": {
          let x = raw;
          if (Array.isArray(x)) {
            if (x.length !== 1) return fail(`"${o.name}" takes one value.`, CHOICE_KINDS.includes(kind) ? 'Use "any of" for several.' : undefined);
            x = x[0];
          }
          if (x === undefined || x === null || str(x) === "") return fail(`"${o.name}" needs a value.`, o.cmp === "=" ? 'Write "value", or use "is empty".' : 'Write "value".');
          if (kind === "time") return clock(x);
          if (o.cmp === "=" && CHOICE_KINDS.includes(kind)) return choice(x);
          if (kind === "number" || kind === "masked") return number(x);
          return str(x);
        }
        case "list": {
          const list = Array.isArray(raw) ? raw : raw === undefined || raw === null || str(raw) === "" ? [] : [raw];
          if (!list.length) return fail(`"${o.name}" needs a list of options.`, 'Write "value": [ "<option>", … ].');
          const out: string[] = [];
          for (const x of list) {
            const v = choice(x);
            if (v === null) return null;
            if (!out.includes(v)) out.push(v);
          }
          return out.join("|");
        }
        case "two": {
          const pair = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(/\s*(?:\||\band\b|,)\s*/i) : [];
          if (pair.length !== 2) return fail(`"${o.name}" needs two values: [low, high].`);
          const a = kind === "time" ? clock(pair[0]) : number(pair[0]);
          if (a === null) return null;
          const b = kind === "time" ? clock(pair[1]) : number(pair[1]);
          if (b === null) return null;
          return `${a}|${b}`;
        }
      }
    }

    function makeActions(raw: unknown, ap: string, rname: string): DRuleAction[] | null {
      const fail = (message: string, fix?: string) => (add("error", ap, `Rule "${rname}": ${message}`, fix, name), null);
      if (!isObj(raw)) return fail('each action must be an object: { "action": "show", "field": … }.');
      const names = (v: unknown) => (Array.isArray(v) ? v.map(str) : [str(v)]).filter(Boolean);
      const hide = () => fail("Apricot's rules can't hide anything, only show. A field or section that a rule shows starts hidden.", 'Turn the rule round: "show" it when it should be seen.');
      let word: string | undefined, targets: { on: "field" | "section" | "either"; name: string }[] = [];
      const entries = Object.entries(raw);
      const key = (k: string) => own(ACTION_KEYS, loose(k));
      const actionV = entries.find(([k]) => key(k) === "action")?.[1];
      if (actionV !== undefined) {
        if (loose(str(actionV)) === "hide") return hide();
        word = findAction(str(actionV));
        if (!word) return fail(`"${str(actionV)}" isn't an action.`, "Use show, require, lock or highlight on a field; show, expand, scroll to, require or lock on a section.");
        for (const [k, v] of entries) {
          if (key(k) === "field") targets.push(...names(v).map((n) => ({ on: "field" as const, name: n })));
          else if (key(k) === "section") targets.push(...names(v).map((n) => ({ on: "section" as const, name: n })));
          else if (key(k) !== "action") add("warning", `${ap}.${k}`, `"${k}" isn't an action key, so it's ignored.`, "Action keys: action, field, section.", name);
        }
        if (!targets.length) return fail(`the action "${word}" doesn't say which field or section.`, `Write { "action": "${word}", "field": "<label or ref>" } or { "action": "${word}", "section": "<section name>" }.`);
      } else {
        const short = entries.find(([k]) => loose(k) === "hide" || findAction(k));
        if (!short) return fail('an action has no "action".', 'Write { "action": "show", "field": "<label or ref>" }.');
        if (loose(short[0]) === "hide") return hide();
        word = findAction(short[0])!;
        targets = names(short[1]).map((n) => ({ on: "either" as const, name: n }));
        if (!targets.length) return fail(`the action "${word}" doesn't say which field or section.`);
      }
      const out: DRuleAction[] = [];
      for (const t of targets) {
        let field: DField | undefined, section: DSection | undefined;
        if (t.on === "section" || (t.on === "either" && !refs.has(loose(t.name)))) {
          section = sections.find((s) => loose(s.name) === loose(t.name));
          if (!section) return fail(`no ${t.on === "either" ? "field or section" : "section"} on this form is called "${t.name}".`, t.on === "either" ? "Use the label or ref of a field, or the name of a section." : "Use a section's name.");
        } else {
          field = ruleRef(t.name, ap, rname);
          if (!field) return null;
        }
        if (field) {
          const action = own(FIELD_ACTION, word);
          if (!action) return fail(`"${word}" works on sections, not fields.`, `Use show, require, lock or highlight on "${field.label}".`);
          if (secure(field)) return fail(`"${field.label}" is a secure field. Apricot doesn't allow secure fields in form logic.`);
          if (action === "unhide") field.settings.hidden = true;
          out.push({ field: field.guid, action });
        } else {
          const action = own(SECTION_ACTION, word);
          if (!action) return fail(`"${word}" works on fields, not sections.`, `Use show, expand, scroll to, require or lock on "${section!.name}".`);
          out.push({ section: section!.id, action });
        }
      }
      return out;
    }

    if (tier === 2 && (formProps.can_copy === 1 || formProps.is_bulk === 1) && sections.some((s) => s.rows.flat().some((f) => f.duplicate))) {
      add("warning", fp, "A Tier 2 form that allows copies or batch records has no duplicate check, so Apricot turns it off.", undefined, name);
      for (const s of sections) for (const r of s.rows) for (const f of r) f.duplicate = false;
    }

    // A person's first and last name as separate text fields: Apricot has one Name field for that, which its
    // duplicate check, record names and searches use.
    const all = sections.flatMap((s) => s.rows.flat());
    const part = (f: DField, re: RegExp) => {
      if (f.type === 5) return null;
      const m = re.exec(f.label.trim().toLowerCase());
      return m ? (m[1] || m[2] || "").trim() : null;
    };
    for (const first of all) {
      const who = part(first, /^(.*?)\s*(?:first|given)\s*name$/);
      if (who === null) continue;
      const last = all.find((f) => part(f, /^(.*?)\s*(?:last|family|sur)\s*name$|^(.*?)\s*surname$/) === who);
      if (!last) continue;
      add("error", paths.get(first.id) ?? fp, `"${first.label}" and "${last.label}" are separate fields. Apricot keeps a person's name in one Name field, with first, middle and last parts.`, `Replace them (and any middle name field) with one field: { "label": "${who ? who.replace(/\b\w/g, (c) => c.toUpperCase()) + " Name" : "Name"}", "type": "Name" }, required if either was. Note the change in "note".`, name, first.label);
    }

    // Apricot's publish checklist: what the Form Designer needs before it publishes the form.
    const checklist = publishChecklist(sections, tier === 2);
    for (const it of checklist.items) {
      const at = it.field ? `${paths.get(it.field.id) ?? fp}.${it.key}` : it.section ? `${fp}.sections[${Number(it.section.id.slice(1)) - 1}].name` : `${fp}.${it.key}`;
      add(it.level, at, it.message, it.fix, name, it.field?.label);
    }
    for (const c of checklist.changes) add("warning", paths.get(c.field.id) ?? fp, c.message, undefined, name, c.field.label);

    compiled.push({
      name,
      tier,
      ...(parent ? { parent } : {}),
      design: { name, parentId: parent && "id" in parent ? parent.id : 0, sections, ...(Object.keys(formProps).length ? { formProps } : {}), ...(tier === 2 ? { tier2: true } : {}), ...(rules.length ? { rules } : {}) },
      meta,
    });
  });

  // A Tier 2 form under a form in this spec is created after it.
  compiled.forEach((c, i) => {
    if (c.parent && "form" in c.parent && c.parent.form === i) add("error", `forms[${i}].parent`, `"${c.name}" can't be its own parent.`, undefined, c.name);
  });
  return done(compiled);
}

/** The forms in the order the script creates them: every Tier 1 form before the Tier 2 forms under it. */
export function creationOrder(forms: CompiledForm[]): number[] {
  const first = forms.map((_, i) => i).filter((i) => !(forms[i]!.parent && "form" in forms[i]!.parent!));
  const rest = forms.map((_, i) => i).filter((i) => !first.includes(i));
  return [...first, ...rest];
}
