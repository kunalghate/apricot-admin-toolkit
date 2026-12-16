import { expect, test } from "bun:test";
import { SAMPLE_FORMS } from "../src/web/pages/alpha/samples";
import { FIELD_TYPES, MAX_COLUMNS, optionStyle, publishChecklist, toRequestSections } from "../src/web/pages/alpha/layout";

// Settings that point at one organization's forms, fields, lists, sites or queries. Samples work anywhere.
const ORG_SETTINGS = ["lookuplist_guid", "lookuplist_id", "link_to", "target_form_guid", "target_field_guid", "target_field_id", "linked_field_guid",
  "linked_field_id", "linked_field_type_id", "allowed_programs", "allowed_sites", "query_id", "base_field_id", "base_form_guid", "base_field_guid"];

for (const sample of SAMPLE_FORMS) {
  test(`sample ${sample.name} works in any organization`, () => {
    const d = sample.design;
    const fields = d.sections.flatMap((s) => s.rows.flat());
    expect(d.name).toBe(sample.name);
    expect(d.parentId).toBe(0);
    expect(fields.length).toBeGreaterThan(0);
    const guids = new Set(fields.map((f) => f.guid));
    expect(guids.size).toBe(fields.length);
    expect(new Set(fields.map((f) => f.id)).size).toBe(fields.length);
    for (const s of d.sections) for (const r of s.rows) expect(r.length).toBeLessThanOrEqual(MAX_COLUMNS);
    for (const f of fields) {
      expect(f.label.trim()).not.toBe("");
      expect(FIELD_TYPES.some((t) => t.id === f.type)).toBe(true);
      for (const k of ORG_SETTINGS) expect(f.props[k]).toBeUndefined();
      expect(f.settings.referenceTag + f.settings.externalId).toBe("");
      for (const [k, v] of Object.entries(f.props)) if (k.startsWith("calc_field") || k === "linking_field_guid") expect(guids.has(String(v))).toBe(true);
      if (optionStyle(f.type) === "plain" || optionStyle(f.type) === "paired") expect((f.options ?? []).length).toBeGreaterThan(0);
    }
    const name = d.formProps?.record_name_field_guid;
    if (name) expect(guids.has(String(name)) || String(name).startsWith("system:")).toBe(true);
    expect(toRequestSections(d.sections).flatMap((s) => s.fields).length).toBe(fields.length);
  });
}

test("sample IDs are unique", () => {
  expect(new Set(SAMPLE_FORMS.map((s) => s.id)).size).toBe(SAMPLE_FORMS.length);
});

for (const sample of SAMPLE_FORMS) {
  test(`sample ${sample.name} passes Apricot's publish checklist as it is`, () => {
    const d = structuredClone(sample.design);
    const { items, changes } = publishChecklist(d.sections, !!d.tier2);
    expect(items.map((i) => i.message)).toEqual([]);
    expect(changes.map((c) => c.message)).toEqual([]);
  });
}
