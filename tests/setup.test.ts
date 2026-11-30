import { describe, expect, test } from "bun:test";
import { findColumn, remapColumns } from "../src/web/lib/setup";
import type { LoadMapping } from "../src/shared/types";

describe("findColumn", () => {
  test("same name, then the nth of a repeated name, then a loose match", () => {
    expect(findColumn(["A", "DOB", "Name"], "Name")).toBe(2);
    expect(findColumn(["Note", "X", "Note"], "Note", 1)).toBe(2);
    expect(findColumn(["first name", "Last"], "First_Name")).toBe(0);
    expect(findColumn(["Phone"], "Email")).toBe(-1);
  });
  test("a loose match that fits two columns counts as missing", () => {
    expect(findColumn(["First Name", "first-name"], "FIRSTNAME")).toBe(-1);
  });
});

describe("remapColumns", () => {
  const from = ["Record ID", "First", "Last", "DOB", "Pet", "Dog", "Cat"];
  const m: LoadMapping = {
    mode: "update",
    recordId: 0,
    fields: [
      { fieldId: 1, parts: { first: 1, last: 2 } },
      { fieldId: 2, column: 3, dateOrder: "mdy" },
      { fieldId: 3, column: 4, values: { dog: "Dog" } },
      { fieldId: 4, optionColumns: { Dog: 5, Cat: 6 } },
      { fieldId: 5, fixed: "Yes" },
      { fieldId: 9, column: 4 },
    ],
  };

  test("moves columns to where they are in the new file, and keeps the other choices", () => {
    const to = ["DOB", "Last", "First", "Record ID", "Cat", "Dog", "Pet"];
    const r = remapColumns(m, from, to, new Set([1, 2, 3, 4, 5]));
    expect(r.mapping.recordId).toBe(3);
    expect(r.mapping.fields.find((f) => f.fieldId === 1)?.parts).toEqual({ first: 2, last: 1 });
    expect(r.mapping.fields.find((f) => f.fieldId === 2)).toEqual({ fieldId: 2, column: 0, dateOrder: "mdy" });
    expect(r.mapping.fields.find((f) => f.fieldId === 3)?.values).toEqual({ dog: "Dog" });
    expect(r.mapping.fields.find((f) => f.fieldId === 4)?.optionColumns).toEqual({ Dog: 5, Cat: 4 });
    expect(r.mapping.fields.find((f) => f.fieldId === 5)?.fixed).toBe("Yes");
    expect(r.missingColumns).toEqual([]);
    expect(r.droppedFields).toBe(1); // field 9 isn't on the form now
  });

  test("drops what the new file doesn't have, and says which columns", () => {
    const r = remapColumns(m, from, ["First", "Pet"], new Set([1, 2, 3, 4, 5]));
    expect(r.mapping.recordId).toBeUndefined();
    expect(r.mapping.fields.find((f) => f.fieldId === 1)?.parts).toEqual({ first: 0 });
    expect(r.mapping.fields.some((f) => f.fieldId === 2)).toBe(false);
    expect(r.mapping.fields.some((f) => f.fieldId === 4)).toBe(false);
    expect(r.missingColumns.sort()).toEqual(["Cat", "DOB", "Dog", "Last", "Record ID"]);
  });
});
