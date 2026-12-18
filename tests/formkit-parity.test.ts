// The skill's form_data (src/formkit/formdata.ts) must match the toolkit server's (alpha_forms.go).
// TestFormkitParity in server/formkit_parity_test.go writes the golden file from the same requests.
import { expect, test } from "bun:test";
import { readFileSync } from "fs";
import { applyFormProps, applyRules, buildFormData, cleanSections } from "../src/formkit/formdata";

const dir = new URL("../server/testdata/", import.meta.url).pathname;

/** Keys sorted, and every GUID (or golden "G12" label) renamed by first appearance. */
function canonical(v: unknown): string {
  const sort = (x: unknown): unknown =>
    Array.isArray(x) ? x.map(sort) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, sort((x as any)[k])])) : x;
  const seen = new Map<string, string>();
  return JSON.stringify(sort(v)).replace(/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}|"G\d+"/g, (g) => {
    const key = g.replaceAll('"', "");
    if (!seen.has(key)) seen.set(key, `H${seen.size + 1}`);
    return g.startsWith('"') ? `"${seen.get(key)}"` : seen.get(key)!;
  });
}

test("form_data matches the toolkit server's, field for field", () => {
  const reqs = JSON.parse(readFileSync(dir + "formkit-requests.json", "utf8"));
  const out = reqs.map((r: any) => {
    const sections = cleanSections(r.sections, () => crypto.randomUUID());
    const { formData, matches } = buildFormData(r.name, "", r.parentId, r.parentGuid, r.sortOrder, sections, () => crypto.randomUUID());
    applyFormProps(formData, r.formProps, r.parentId > 0, matches);
    applyRules(formData, r.rules);
    return { formData, fields: matches };
  });
  const golden = JSON.parse(readFileSync(dir + "formkit-formdata.golden.json", "utf8"));
  expect(canonical(out)).toBe(canonical(golden));
});
