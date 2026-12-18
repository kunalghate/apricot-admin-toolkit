// The Form Designer's form_data for a design, built the same way as the toolkit's server does it
// (alpha_forms.go: cleanSections, cleanOptions, buildFormData, applyFormProps). The skill's script needs
// it without a server. tests/formkit-parity.test.ts and TestFormkitParity keep the two in step.
import { FORM_SETTINGS, MAX_COLUMNS, RECORD_NAME_TYPES, TIER2_NO_DUPLICATE, toRequestRules, toRequestSections, type Design } from "../web/pages/alpha/layout";
import { holdsValue, optionStyle } from "./fieldtypes";
import { COMPARISONS, FIELD_ACTIONS, normalizeLogic, SECTION_ACTIONS } from "./rules";
import type { AlphaFieldMatch, AlphaFormField, AlphaRule, AlphaSection } from "../shared/types";

const GUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const isFieldRef = (p: string) => p.startsWith("calc_field") || p === "linking_field_guid";

export class FormDataError extends Error {}

export interface Definition {
  formData: Record<string, any>;
  formGuid: string;
  fields: AlphaFieldMatch[];
  parentId: number;
}

/** cleanSections: named fields only, rows and columns renumbered, GUIDs kept or made, references checked. */
export function cleanSections(input: AlphaSection[], newGuid: () => string): AlphaSection[] {
  const out: AlphaSection[] = [];
  for (const s of input) {
    let fields: AlphaFormField[] = [];
    for (const f0 of s.fields) {
      const f = { ...f0, label: f0.label.trim() };
      if (!f.label) continue;
      if (!f.type) f.type = 1;
      f.options = cleanOptions(f);
      if (!holdsValue(f.type)) [f.required, f.duplicate] = [false, false];
      fields.push(f);
    }
    if (fields.length === 0) continue;
    fields = fields.map((f, i) => ({ f, i })).sort((a, b) => a.f.row - b.f.row || a.f.col - b.f.col || a.i - b.i).map((x) => x.f);
    let row = -1, col = 0, last = Number.MIN_SAFE_INTEGER;
    for (const f of fields) {
      if (f.row !== last) [row, col, last] = [row + 1, 0, f.row];
      else col++;
      if (col >= MAX_COLUMNS) throw new FormDataError(`A row can have up to ${MAX_COLUMNS} fields.`);
      [f.row, f.col] = [row, col];
    }
    out.push({ ...s, name: s.name.trim() || "Main", fields });
  }
  if (out.length === 0) throw new FormDataError("Add at least one field.");
  const seen = new Set<string>();
  for (const s of out)
    for (const f of s.fields) {
      if (!f.guid || !GUID.test(f.guid) || seen.has(f.guid.toLowerCase())) f.guid = newGuid();
      seen.add(f.guid.toLowerCase());
    }
  for (const s of out)
    for (const f of s.fields)
      for (const [k, v] of Object.entries(f.props ?? {}))
        if (isFieldRef(k) && typeof v === "string" && v !== "" && !seen.has(v.toLowerCase())) throw new FormDataError(`${f.label} points at a field that isn't on the form.`);
  return out;
}

/** cleanOptions: plain labels, "label|value" pairs, or Milestones/Goals' ten labels valued 10 down to 1. */
export function cleanOptions(f: AlphaFormField): string[] | undefined {
  const noPipe = (s: string) => s.replaceAll("|", " ").trim();
  const opts = f.options ?? [];
  switch (optionStyle(f.type)) {
    case "plain": {
      const out = opts.map(noPipe).filter(Boolean);
      if (out.length === 0) throw new FormDataError(`${f.label} needs at least one option.`);
      return out;
    }
    case "paired": {
      const out: string[] = [];
      for (const o of opts) {
        const i = o.indexOf("|");
        const [l, v] = i < 0 ? [noPipe(o), ""] : [noPipe(o.slice(0, i)), noPipe(o.slice(i + 1))];
        if (!l && !v) continue;
        if (!l || !v) throw new FormDataError(`Each option of ${f.label} needs a label and a value.`);
        out.push(`${l}|${v}`);
      }
      if (out.length === 0) throw new FormDataError(`${f.label} needs at least one option.`);
      return out;
    }
    case "milestones":
      return Array.from({ length: 10 }, (_, i) => `${i < opts.length ? noPipe(opts[i]!) : ""}|${10 - i}`);
  }
  return undefined;
}

const textProps = (index: number): { field_id: string; type: string; value: unknown }[] =>
  ([["restricted_description", ""], ["secure_field", 0], ["field-width", ""], ["default_value", ""], ["char_limit", ""], ["hint", ""]] as [string, unknown][]).map(([type, value]) => ({ field_id: String(index), type, value }));

const isOne = (v: unknown) => v === 1 || v === "1" || v === true;

/** applyProps: a required field's parts required, the chosen settings over the panel's, required parts shown. */
export function applyProps(props: { field_id: string; type: string; value: unknown }[], f: Pick<AlphaFieldMatch, "requireParts" | "props" | "index">) {
  if (f.requireParts) for (const p of props) if (p.type.startsWith("require_")) p.value = ["require_country", "require_neighborhood", "require_line2"].includes(p.type) ? 0 : 1;
  for (const [k, v] of Object.entries(f.props ?? {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    const hit = props.filter((p) => p.type === k);
    if (hit.length) hit.forEach((p) => (p.value = v));
    else props.push({ field_id: String(f.index), type: k, value: v });
  }
  for (const p of props) if (p.type.startsWith("require_") && isOne(p.value)) for (const q of props) if (q.type === "show_" + p.type.slice(8)) q.value = 1;
  return props;
}

/** buildFormData: the designer's form_data, with the value types it sends. System fields are 0–5; the form's own start at 6. */
/**
 * Section numbers as the designer gives them. A new draft already has section 1 (Main Section) and section 2
 * (System Fields); each section added after that takes the next free number (form.js addSection, getMaxId),
 * which `/formdesign/addsection` must be sent. A number the draft already has makes Apricot drop the request
 * (seen 2026-12-16: ERR_HTTP2_PROTOCOL_ERROR on addsection with section_id 2).
 */
export const SYSTEM_SECTION_ID = 2;
export const sectionId = (si: number) => (si === 0 ? 1 : si + 2);
/** The sections to send to `/formdesign/addsection`, in order: every one after the first, apart from System Fields. */
export const addedSectionIds = (formData: { sections?: { index_id: string }[] }) => (formData.sections ?? []).slice(1, -1).map((s) => s.index_id);

export function buildFormData(name: string, stateId: string, parentId: number, parentGuid: string, sortOrder: number, sections: AlphaSection[], newGuid: () => string) {
  const b = (v: boolean | undefined) => (v ? 1 : 0);
  const field = (index: number, section: number, typeId: number, sort: string, label: string, extra: Record<string, unknown> | null, props: unknown[]) => ({
    index_id: String(index), section_id: String(section), field_type_id: String(typeId), sort_order: sort, label,
    active: 1, is_required: 0, is_searchable: 0, is_duplicate: 0, is_quick_view: 0, is_hidden: 0, is_readonly: 0,
    is_clear_on_copy: 0, is_restricted: 0, tooltip: "", guid: newGuid(), reference_tag: "", external_id: "",
    designer_restriction: "0", is_ds_field: false, is_ds_locked: false, is_ds_lock_bypassed: false,
    field_options: [] as unknown[], special_properties: props, field_filters: [] as unknown[],
    ...(extra ?? {}),
  });
  const section = (index: number, sName: string, sort: unknown, folded: number, fields: unknown[]) => ({
    index_id: String(index), form_id: "", name: sName, sort_order: sort, start_folded: folded, is_hidden: 0,
    is_visible_in_mobile: 0, active: 1, display_style: "1", reference_tag: "", external_id: "",
    designer_restriction: "0", is_registration: "", guid: newGuid(), fields,
  });

  const matches: AlphaFieldMatch[] = [];
  const out: any[] = [];
  let index = 6, optionIndex = 1, first = true;
  sections.forEach((s, si) => {
    const sectionIndex = sectionId(si);
    const fields: any[] = [];
    for (const f of s.fields) {
      const props = f.type === 1 ? textProps(index) : [];
      const holds = holdsValue(f.type);
      const dupe = !!f.duplicate && !(parentId > 0 && TIER2_NO_DUPLICATE.includes(f.type));
      const flags: Record<string, unknown> = { is_required: b(f.required), is_duplicate: b(dupe), is_searchable: b(holds), is_quick_view: b(first && holds) };
      const st = f.settings;
      if (st) {
        Object.assign(flags, {
          is_searchable: b(st.searchable && holds), is_quick_view: b(st.quickView && holds), is_hidden: b(st.hidden), is_readonly: b(st.readOnly),
          is_clear_on_copy: b(st.clearOnCopy), is_restricted: b(st.restricted), tooltip: st.tooltip, reference_tag: st.referenceTag, external_id: st.externalId,
        });
      }
      const match: AlphaFieldMatch = { label: f.label, section: s.name, type: f.type, guid: "", index, ...(f.required && f.type === 69 ? { requireParts: true } : {}), ...(f.props && Object.keys(f.props).length ? { props: f.props } : {}) };
      const x: any = field(index, sectionIndex, f.type, `${f.row}.${String(f.col).padStart(2, "0")}`, f.label, flags, applyProps(props, match));
      if (f.guid) x.guid = f.guid;
      if (holds) first = false;
      x.field_options = (f.options ?? []).map((o, oi) => ({ index_id: String(optionIndex++), field_id: String(index), value: o, sort_order: oi, external_id: null }));
      fields.push(x);
      match.guid = x.guid;
      matches.push(match);
      index++;
    }
    out.push(section(sectionIndex, s.name, String(si), 0, fields));
  });

  const system: [number, string][] = [[36, "Record ID"], [34, "Modification Date"], [35, "Modified By"], [34, "Creation Date"], [35, "Created By"], [95, "Assigned Programs"]];
  const systemIndex = SYSTEM_SECTION_ID;
  const sysFields = system.map(([t, l], i) => field(i, systemIndex, t, `0.${String(i).padStart(2, "0")}`, l, null, [{ field_id: String(i), type: "restricted_description", value: "" }]));
  out.push(section(systemIndex, "System Fields", sections.length, 1, sysFields));

  const formData: Record<string, any> = {
    id: "", parent_id: String(parentId), name, description: "", active: "1", is_bulk: 0, restricted: "0",
    sort_order: String(sortOrder), state_id: stateId, is_qv_expanded: 0, reference_tag: "", is_hidden: 0,
    use_linked_search: 1, can_copy: 0, form_logic_enabled: 0, aff_type: "", record_limit: 0, guest_access: "0",
    hide_from_docfolder: 0, program_assignment_type: "0", record_name_field_guid: sysFields[0]!.guid, is_reporting_data_source: 0,
    designer_restriction: "0", external_id: "", manually_mapped: "0", max_fields: "0", guid: newGuid(), parent_guid: parentGuid,
    allow_draft_records: 0, is_visible_in_mobile: 0, exclude_from_ai_snapshot: 0,
    sections: out,
    rules: [],
  };
  return { formData, matches };
}

// alphaFormProps in alpha_forms.go: what each form setting is sent as.
const FORM_PROP_KIND: Record<string, { kind: "text" | "flag" | "number" | "choice" | "field"; tier2?: boolean; choices?: string[] }> = {
  description: { kind: "text" },
  record_name_field_guid: { kind: "field" },
  ...Object.fromEntries(FORM_SETTINGS.map((d) => [d.key, { kind: d.kind, tier2: d.tier2, choices: d.choices?.map((c) => c.value) }])),
};

/** applyFormProps: the form settings, and what the designer does along with them. */
export function applyFormProps(fd: Record<string, any>, props: Record<string, unknown> | undefined, tier2: boolean, fields: AlphaFieldMatch[]) {
  for (const [key, v] of Object.entries(props ?? {})) {
    const def = FORM_PROP_KIND[key];
    if (!def) throw new FormDataError(`The form setting "${key}" isn't offered.`);
    if (def.tier2 && !tier2) continue;
    const n = typeof v === "boolean" ? (v ? 1 : 0) : Number(typeof v === "string" ? v.trim() : v);
    switch (def.kind) {
      case "text":
        fd[key] = String(v ?? "").trim();
        break;
      case "flag":
        if (n !== 0 && n !== 1) throw new FormDataError(`The form setting "${key}" must be on or off.`);
        fd[key] = n;
        break;
      case "number":
        if (!Number.isInteger(n) || n < 0) throw new FormDataError(`The form setting "${key}" must be 0 or more.`);
        fd[key] = String(n);
        break;
      case "choice":
        if (!def.choices!.includes(String(v))) throw new FormDataError(`The form setting "${key}" can't be "${v}".`);
        fd[key] = String(v);
        break;
      case "field": {
        const guid = String(v ?? "");
        if (!guid) break;
        const sys = systemFieldGuid(fd, guid);
        if (sys) {
          fd[key] = sys;
          break;
        }
        const f = fields.find((x) => x.guid === guid);
        if (!f) throw new FormDataError("The Record Name Field isn't on the form.");
        if (!RECORD_NAME_TYPES.includes(f.type)) throw new FormDataError(`${f.label} can't be the Record Name Field: Apricot doesn't offer that field type.`);
        if (fieldByGuid(fd, guid)?.is_required !== 1) throw new FormDataError(`${f.label} can be the Record Name Field only if it's required.`);
        fd[key] = guid;
      }
    }
  }
  const sections: any[] = fd.sections ?? [];
  if (tier2 && (fd.can_copy === 1 || fd.is_bulk === 1)) for (const s of sections) for (const f of s.fields) f.is_duplicate = 0;
  if (fd.is_visible_in_mobile === 1) {
    fd.allow_draft_records = 1;
    for (const s of sections) s.is_visible_in_mobile = 1;
  }
}

function systemFieldGuid(fd: Record<string, any>, name: string) {
  const label = ({ "system:record_id": "Record ID", "system:creation_date": "Creation Date", "system:modification_date": "Modification Date" } as Record<string, string>)[name];
  if (!label) return "";
  const sections: any[] = fd.sections ?? [];
  return sections.at(-1)?.fields.find((f: any) => f.label === label)?.guid ?? "";
}

const ANY_COMPARISON = new Set(Object.values(COMPARISONS).flat());

/**
 * applyRules: the form logic rules, as the designer's rule.js, rulecondition.js and ruleaction.js send them
 * for a new form (index_id, not id). Conditions and actions are numbered across the whole form, as the
 * designer's elements are. A field or section a rule shows starts hidden, and form logic is turned on.
 */
export function applyRules(fd: Record<string, any>, rules: AlphaRule[] | undefined) {
  if (!rules?.length) return;
  const sections: any[] = fd.sections ?? [];
  const own = sections.slice(0, -1);
  const fields = new Map<string, any>();
  for (const s of own) for (const f of s.fields) fields.set(String(f.guid).toLowerCase(), f);
  const byName = (n: string) => own.filter((s) => designerName(s.name) === designerName(n));
  const names = new Set<string>();
  let condN = 0, actN = 0;
  fd.rules = rules.map((r, ri) => {
    const name = (r.name ?? "").trim();
    if (!name) throw new FormDataError("A rule has no name.");
    if (names.has(designerName(name))) throw new FormDataError(`Two rules are named "${name}".`);
    names.add(designerName(name));
    if (!r.conditions?.length) throw new FormDataError(`Rule "${name}" has no conditions.`);
    if (!r.actions?.length) throw new FormDataError(`Rule "${name}" does nothing.`);
    const logic = normalizeLogic(r.logic || r.conditions.map((_, i) => String(i + 1)).join(" and "), r.conditions.length);
    if (logic === null) throw new FormDataError(`Rule "${name}": the logic "${r.logic}" isn't valid.`);
    const ruleId = String(ri + 1);
    const field = (guid: string | undefined) => {
      const f = fields.get(String(guid ?? "").toLowerCase());
      if (!f) throw new FormDataError(`Rule "${name}" points at a field that isn't on the form.`);
      if (f.special_properties?.some((p: any) => p.type === "secure_field" && isOne(p.value))) throw new FormDataError(`Rule "${name}": ${f.label} is a secure field. Apricot doesn't allow secure fields in form logic.`);
      return f;
    };
    return {
      index_id: ruleId, name, desc: "", show_on_palette: 1, condition_statement: logic, form_id: String(fd.id ?? ""), sort_order: ri + 1,
      rule_conditions: r.conditions.map((c, ci) => {
        const f = field(c.field);
        if (!ANY_COMPARISON.has(c.op)) throw new FormDataError(`Rule "${name}": "${c.op}" isn't a comparison Apricot offers.`);
        return { index_id: String(++condN), mouse_column: null, inverse: c.not ? 1 : 0, comparison: c.op, condition_value: c.value ?? "", field_guid: f.guid, type: "field", sort_order: ci + 1, rule_id: ruleId, form_id: String(fd.id ?? "") };
      }),
      rule_actions: r.actions.map((a, ai) => {
        let type = "field", guid = "";
        if (a.section !== undefined) {
          const hits = byName(a.section);
          if (hits.length !== 1) throw new FormDataError(`Rule "${name}" points at a section that isn't on the form.`);
          if (!SECTION_ACTIONS.includes(a.action)) throw new FormDataError(`Rule "${name}": "${a.action}" isn't an action on a section.`);
          [type, guid] = ["section", hits[0].guid];
          if (a.action === "unhide") hits[0].is_hidden = 1;
        } else {
          const f = field(a.field);
          if (!FIELD_ACTIONS.includes(a.action)) throw new FormDataError(`Rule "${name}": "${a.action}" isn't an action on a field.`);
          guid = f.guid;
          if (a.action === "unhide") f.is_hidden = 1;
        }
        return { index_id: String(++actN), rule_id: ruleId, type, item_guid: guid, mouse_column: null, item_action: a.action, sort_order: ai + 1, lookuplist_id: "", lookuplist_guid: "", field_value: "", set_value_field_id: null };
      }),
    };
  });
  fd.form_logic_enabled = 1;
}

/** How the Form Designer compares names (common.js getDuplicates). */
const designerName = (s: string) => String(s ?? "").replace(/\s+/g, " ").trim().toLowerCase();

export function fieldByGuid(fd: Record<string, any>, guid: string): any {
  for (const s of fd.sections ?? []) for (const f of s.fields) if (f.guid === guid) return f;
}

/**
 * The definition for a design, as alphaDefinition makes it. stateId, sortOrder and parentGuid come from
 * the designer page when the script runs; the script fills them in.
 */
export function definition(design: Design, opts: { parentId?: number; parentGuid?: string; sortOrder?: number; newGuid?: () => string } = {}): Definition {
  const newGuid = opts.newGuid ?? (() => crypto.randomUUID());
  const name = design.name.trim();
  if (!name) throw new FormDataError("Enter a name for the form.");
  const parentId = opts.parentId ?? design.parentId ?? 0;
  const sections = cleanSections(toRequestSections(design.sections), newGuid);
  const { formData, matches } = buildFormData(name, "", parentId, opts.parentGuid ?? "", opts.sortOrder ?? 0, sections, newGuid);
  applyFormProps(formData, design.formProps, parentId > 0 || !!design.tier2, matches);
  applyRules(formData, toRequestRules(design));
  return { formData, formGuid: formData.guid, fields: matches, parentId };
}
