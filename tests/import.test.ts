import { describe, expect, test } from "bun:test";
import { importForm, type ExportedForm } from "../src/web/pages/alpha/import";

const G = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const field = (n: number, section: number, type: number, sort: number, label: string, extra: Record<string, unknown> = {}) => ({
  id: n, section_id: section, field_type_id: type, sort_order: sort, label, guid: G(n), active: 1, is_required: 0, is_duplicate: 0, is_searchable: 0,
  is_quick_view: 0, is_hidden: 0, is_readonly: 0, is_clear_on_copy: 0, is_restricted: 0, tooltip: "", reference_tag: "", external_id: "",
  field_options: [], field_properties: [], ...extra,
});

const form: ExportedForm = {
  id: 50,
  form: { name: "Visits", parent_id: 16, description: "Each visit", can_copy: 1, program_assignment_type: 2, is_hidden: 0, record_name_field_guid: G(91), form_logic_enabled: 0, external_id: "" },
  sections: [{ id: 2, name: "Second", order: 1 }, { id: 1, name: "First", order: 0 }, { id: 9, name: "System Fields", order: 2 }, { id: 3, name: "Linked", order: 3 }],
  fields: [
    field(1, 1, 1, 0, "Visit type", { is_required: 1, is_duplicate: 1, is_searchable: 1, tooltip: "Why they came" }),
    field(2, 1, 22, 0.01, "Outcome", { field_options: [{ value: "Done", sort_order: 1 }, { value: "Open", sort_order: 0 }] }),
    field(3, 1, 2, 1, "Hours"),
    field(4, 1, 2, 1.01, "Minutes"),
    field(5, 2, 45, 0, "Total", { field_properties: [{ type: "calc_field_0", value: G(3) }, { type: "calc_field_1", value: G(4) }, { type: "decimal_places", value: "2" }] }),
    field(6, 2, 64, 1, "Phone", { field_properties: [{ type: "linking_field_guid", value: G(77) }] }),
    field(7, 2, 999, 2, "Mystery"),
    field(8, 2, 1, 3, "Old", { active: 0 }),
    field(90, 9, 36, 0, "Record ID"),
    field(91, 9, 34, 0.03, "Creation Date"),
    field(30, 3, 39, 0, "Linked Things"),
    field(92, 9, 2, 0.04, "Divisor"),
    field(40, 1, 38, 2, "Visits link", { field_properties: [{ type: "link_to", value: "92" }, { type: "target_field_id", value: "1925" }, { type: "target_field_guid", value: G(500) }, { type: "page_limit", value: "5" }] }),
    field(31, 2, 64, 4, "Grade", { field_properties: [{ type: "linking_field_guid", value: G(30) }, { type: "linked_field_id", value: "5" }] }),
  ],
};

describe("importForm", () => {
  const { design, notes } = importForm(form);
  test("sections in order, without the system fields and sections left empty", () => {
    expect(design.sections.map((s) => s.name)).toEqual(["First", "Second"]);
  });
  test("rows and columns from sort_order", () => {
    expect(design.sections[0]!.rows.map((r) => r.map((f) => f.label))).toEqual([["Visit type", "Outcome"], ["Hours", "Minutes"], ["Visits link"]]);
    expect(design.sections[1]!.rows.map((r) => r.map((f) => f.label))).toEqual([["Total"], ["Phone"], ["Divisor"]]);
  });
  test("a field's rules, settings, options in order, and properties; GUIDs kept so references hold", () => {
    const [visit, outcome] = design.sections[0]!.rows[0]!;
    expect(visit!.required && visit!.duplicate && visit!.settings.searchable).toBe(true);
    expect(visit!.settings.tooltip).toBe("Why they came");
    expect(outcome!.options).toEqual(["Open", "Done"]);
    const total = design.sections[1]!.rows[0]![0]!;
    expect(total.props).toEqual({ calc_field_0: G(3), calc_field_1: G(4), decimal_places: "2" });
    expect(design.sections[0]!.rows[1]!.map((f) => f.guid)).toEqual([G(3), G(4)]);
  });
  test("a Link keeps its form, not the original link's list on that form", () => {
    const link = design.sections[0]!.rows[2]![0]!;
    expect(link.label).toBe("Visits link");
    expect(link.props).toEqual({ link_to: "92", page_limit: "5" });
  });
  test("form settings, parent and name", () => {
    expect(design.name).toBe("Copy of Visits");
    expect(design.parentId).toBe(16);
    expect(design.formProps).toEqual({ description: "Each visit", can_copy: 1, program_assignment_type: "2", record_name_field_guid: "system:creation_date" });
  });
  test("says what was left out or needs a look", () => {
    expect(notes.some((n) => n.includes("1 list of linked records"))).toBe(true);
    expect(notes.some((n) => n.includes("type 999"))).toBe(true);
    expect(notes.some((n) => n.startsWith("Phone points at a field that wasn't copied"))).toBe(true);
    // A field in the System Fields section moves to the end; Auto Populate through a linked list is left out.
    expect(notes.some((n) => n.startsWith("Divisor was in the System Fields section") && n.includes("end of Second"))).toBe(true);
    expect(notes.some((n) => n.startsWith("Grade left out: it copies through a list of linked records"))).toBe(true);
  });
});
