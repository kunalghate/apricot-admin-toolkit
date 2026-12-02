import { describe, expect, test } from "bun:test";
import { canDrop, copyField, MAX_COLUMNS, newField, place, removeField, toRequestSections, withNewGuids, type DField, type DSection } from "../src/web/pages/alpha/layout";

const f = (id: string): DField => ({ ...newField(1), id, label: id });
const grid = (s: DSection[]) => s.map((x) => x.rows.map((r) => r.map((y) => y.id).join(" ")).join(" | "));
const start = (): DSection[] => [
  { id: "s1", name: "Main", rows: [[f("a"), f("b")], [f("c")], [f("d")]] },
  { id: "s2", name: "Other", rows: [[f("e")]] },
];

describe("place", () => {
  test("a new field goes into a row, beside the others", () => {
    expect(grid(place(start(), f("n"), { section: "s1", kind: "row", row: 1, col: 1 }))).toEqual(["a b | c n | d", "e"]);
  });
  test("a new field as its own row", () => {
    expect(grid(place(start(), f("n"), { section: "s1", kind: "newRow", row: 1 }))).toEqual(["a b | n | c | d", "e"]);
  });
  test("moving within a row", () => {
    expect(grid(place(start(), f("a"), { section: "s1", kind: "row", row: 0, col: 2 }))).toEqual(["b a | c | d", "e"]);
    expect(grid(place(start(), f("b"), { section: "s1", kind: "row", row: 0, col: 0 }))).toEqual(["b a | c | d", "e"]);
  });
  test("dropping a field next to itself leaves it where it was", () => {
    expect(grid(place(start(), f("a"), { section: "s1", kind: "row", row: 0, col: 1 }))).toEqual(["a b | c | d", "e"]);
    expect(grid(place(start(), f("c"), { section: "s1", kind: "row", row: 1, col: 0 }))).toEqual(["a b | c | d", "e"]);
  });
  test("moving the only field of a row up next to another: the empty row goes", () => {
    expect(grid(place(start(), f("d"), { section: "s1", kind: "row", row: 0, col: 1 }))).toEqual(["a d b | c", "e"]);
  });
  test("moving a field down into a later row, after its own row empties", () => {
    expect(grid(place(start(), f("c"), { section: "s1", kind: "row", row: 2, col: 1 }))).toEqual(["a b | d c", "e"]);
  });
  test("taking a field out of a row into a new row below", () => {
    expect(grid(place(start(), f("a"), { section: "s1", kind: "newRow", row: 3 }))).toEqual(["b | c | d | a", "e"]);
  });
  test("a lone field dropped as a new row just below itself stays put", () => {
    expect(grid(place(start(), f("c"), { section: "s1", kind: "newRow", row: 2 }))).toEqual(["a b | c | d", "e"]);
  });
  test("moving to another section", () => {
    expect(grid(place(start(), f("b"), { section: "s2", kind: "row", row: 0, col: 0 }))).toEqual(["a | c | d", "b e"]);
    expect(grid(place(start(), f("e"), { section: "s1", kind: "newRow", row: 0 }))).toEqual(["e | a b | c | d", ""]);
  });
});

test("a full row takes no more fields, but its own fields can move within it", () => {
  const full: DSection[] = [{ id: "s", name: "M", rows: [Array.from({ length: MAX_COLUMNS }, (_, i) => f(`x${i}`)), [f("y")]] }];
  expect(canDrop(full, { section: "s", kind: "row", row: 0, col: 0 }, "y")).toBe(false);
  expect(canDrop(full, { section: "s", kind: "row", row: 0, col: 0 }, "x3")).toBe(true);
  expect(canDrop(full, { section: "s", kind: "newRow", row: 0 }, "y")).toBe(true);
});

test("removing a field drops an emptied row; the request has rows and columns", () => {
  const s = removeField(start(), "c");
  expect(grid(s)).toEqual(["a b | d", "e"]);
  expect(toRequestSections(s)[0]!.fields.map((x) => `${x.label}@${x.row}.${x.col}`)).toEqual(["a@0.0", "b@0.1", "d@1.0"]);
});

test("each new field gets its own GUID, kept in the request; copies get new ones; empty calculation inputs aren't sent", () => {
  const a = newField(2);
  const b = newField(45);
  expect(a.guid).toMatch(/^[0-9a-f-]{36}$/);
  expect(a.guid).not.toBe(b.guid);
  b.props = { calc_field_0: a.guid, calc_field_1: "" };
  const req = toRequestSections([{ id: "s", name: "Main", rows: [[a, b]] }]);
  expect(req[0]!.fields[0]!.guid).toBe(a.guid);
  expect(req[0]!.fields[1]!.props).toEqual({ calc_field_0: a.guid });
  const c = copyField(a, "copy");
  expect(c.guid).not.toBe(a.guid);
  expect(c.id).not.toBe(a.id);
});

test("new fields start with options in their type's style", () => {
  expect(newField(22).options).toEqual(["Option 1", "Option 2"]);
  expect(newField(76).options!.every((o) => /^.+\|.+$/.test(o))).toBe(true);
  expect(newField(31).options).toHaveLength(10);
  expect(newField(31).options![9]).toBe("On Track");
  expect(newField(2).options).toBeUndefined();
  expect(newField(28).label).toBe("<p>Label text</p>");
  expect(newField(69).props.require_line1).toBe(0);
});

describe("withNewGuids", () => {
  test("gives every field a new GUID and keeps references pointing at the same field", () => {
    const a = { label: "A", type: 2, required: false, duplicate: false, row: 0, col: 0, guid: "11111111-1111-4111-8111-111111111111", props: {} };
    const b = { label: "B", type: 2, required: false, duplicate: false, row: 0, col: 1, guid: "22222222-2222-4222-8222-222222222222", props: {} };
    const sum = {
      label: "Sum", type: 45, required: false, duplicate: false, row: 1, col: 0, guid: "33333333-3333-4333-8333-333333333333",
      props: { calc_field_0: a.guid as string, calc_field_1: b.guid as string, linked_field_guid: "elsewhere", decimals: 2 },
    };
    const out = withNewGuids([{ name: "Main", fields: [a, b, sum] }], { record_name_field_guid: a.guid, is_hidden: 1 });
    const [s] = out.sections;
    const [na, nb, ns] = s!.fields;
    for (const f of [na, nb, ns]) expect(f!.guid).toMatch(/^[0-9a-f-]{36}$/);
    expect(new Set([na!.guid, nb!.guid, ns!.guid, a.guid, b.guid, sum.guid]).size).toBe(6);
    expect(ns!.props).toEqual({ calc_field_0: na!.guid!, calc_field_1: nb!.guid!, linked_field_guid: "elsewhere", decimals: 2 });
    expect(out.formProps).toEqual({ record_name_field_guid: na!.guid!, is_hidden: 1 });
    // The design itself is unchanged.
    expect(sum.props.calc_field_0).toBe(a.guid);
  });
});
