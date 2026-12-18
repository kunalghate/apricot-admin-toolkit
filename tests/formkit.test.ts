// The form builder skill's checker (compile), its round trip (canonical), the capture mapping, and the
// built skill files being up to date.
import { describe, expect, test } from "bun:test";
import { join } from "path";
import { readFileSync } from "fs";
import { GOLDEN, goldenText } from "../skill/test/parity";
import { compile, creationOrder, looksLikePlaceholder, type Compiled } from "../src/formkit/compile";
import { canonical } from "../src/formkit/canonical";
import { fromCapture, type Capture } from "../src/formkit/capture";
import { EXAMPLES } from "../skill/examples";
import { designFile, readDesignFile } from "../src/formkit/designfile";
import { normalizeLogic, ruleIssues } from "../src/formkit/rules";
import { definition } from "../src/formkit/formdata";

let n = 0;
const guid = () => `g-${++n}`;
const run = (spec: unknown) => compile(spec, { newGuid: guid });
const one = (fields: unknown[], form: Record<string, unknown> = {}) => run({ forms: [{ name: "F", sections: [{ name: "S", fields }], ...form }] });
/** Problems about the fields themselves, without the form-level publish checklist (duplicate check, Quick View). */
const own = (c: Compiled, level: string) => c.problems.filter((p) => p.level === level && !/^forms\[\d+\]\.(duplicate|required)$/.test(p.path)).length;
const fieldsOf = (c: Compiled, i = 0) => c.forms[i]!.design.sections.flatMap((s) => s.rows.flat());
const has = (c: Compiled, level: string, re: RegExp) => c.problems.some((p) => p.level === level && re.test(p.message + " " + (p.fix ?? "")));

describe("compile", () => {
  test("the examples: tier1 has questions only, tier2 and both are ready", () => {
    const t1 = run(EXAMPLES.tier1);
    expect(t1.counts.error).toBe(0);
    expect(t1.counts.needs).toBe(2);
    for (const k of ["tier2", "both"] as const) {
      const c = run(EXAMPLES[k]);
      expect(c.counts.error).toBe(0);
      expect(c.counts.needs).toBe(0);
    }
  });

  test("type names in plain words, aliases and IDs", () => {
    const c = one([
      { label: "A", type: "short text" },
      { label: "B", type: "yes/no", options: ["Yes", "No"] },
      { label: "C", type: "22", options: ["x"] },
      { label: "D", type: "Date of Birth" },
      { label: "E", type: "check all that apply", options: ["x", "y"] },
    ]);
    expect(c.counts.error).toBe(0);
    expect(fieldsOf(c).map((f) => f.type)).toEqual([1, 24, 22, 17, 26]);
  });

  test("an unknown type is an error with near names", () => {
    const c = one([{ label: "A", type: "dropdwn", options: ["x"] }]);
    expect(c.counts.error).toBe(1);
    expect(has(c, "error", /Dropdown/)).toBe(true);
  });

  test("lenient field keys", () => {
    const c = one([{ question: "Q", kind: "dropdown", choices: ["a", "b"], mandatory: true, helpText: "h" }]);
    expect(c.counts.error).toBe(0);
    const f = fieldsOf(c)[0]!;
    expect(f.label).toBe("Q");
    expect(f.required).toBe(true);
    expect(f.options).toEqual(["a", "b"]);
  });

  test("an unknown key is a warning, not an error", () => {
    const c = one([{ label: "A", type: "Text", colour: "red" }]);
    expect(c.counts.error).toBe(0);
    expect(has(c, "warning", /isn't a field key/)).toBe(true);
  });

  test("unknown and proposed options are questions", () => {
    const c = one([
      { label: "Lang", type: "Dropdown", options: "unknown" },
      { label: "St", type: "Dropdown", options: { proposed: ["Alabama", "Alaska"], from: "US states" } },
    ]);
    expect(c.counts.error).toBe(0);
    expect(own(c, "needs")).toBe(2);
  });

  test("a choice field without options is a question", () => {
    const c = one([{ label: "Lang", type: "Dropdown" }]);
    expect(c.counts.needs + c.counts.error).toBeGreaterThan(0);
  });

  test("placeholder options are errors", () => {
    for (const bad of ["…", "...", "etc.", "Other options", "TBD", "?"]) {
      const c = one([{ label: "X", type: "Dropdown", options: ["A", bad] }]);
      expect(c.counts.error).toBe(1);
    }
    // "Other" is a real option.
    expect(one([{ label: "X", type: "Dropdown", options: ["A", "Other"] }]).counts.error).toBe(0);
  });

  test("scored options: Label|Value, and numbering when values are missing", () => {
    const c = one([
      { label: "A", type: "Likert", options: ["Never|0", "Often|2"] },
      { label: "B", type: "Likert", options: ["Low", "High"] },
    ]);
    expect(c.counts.error).toBe(0);
    const [a, b] = fieldsOf(c);
    expect(a!.options!.join(",")).toContain("0");
    expect(b!.options!.length).toBe(2);
    expect(has(c, "warning", /number/i)).toBe(true);
  });

  test("rows over 9 fields are split", () => {
    const row = Array.from({ length: 12 }, (_, i) => ({ label: `F${i}`, type: "Text" }));
    const c = run({ forms: [{ name: "F", sections: [{ name: "S", rows: [row] }] }] });
    expect(c.counts.error).toBe(0);
    expect(c.forms[0]!.design.sections[0]!.rows.map((r) => r.length)).toEqual([9, 3]);
    expect(has(c, "warning", /split/)).toBe(true);
  });

  test("besidePrevious puts fields on one row", () => {
    const c = one([
      { label: "A", type: "Text" },
      { label: "B", type: "Text", besidePrevious: true },
      { label: "C", type: "Text" },
    ]);
    expect(c.forms[0]!.design.sections[0]!.rows.map((r) => r.map((f) => f.label))).toEqual([["A", "B"], ["C"]]);
  });

  test("calculations: inputs by label or ref, wrong types and counts are errors", () => {
    const ok = one([
      { label: "Start", type: "Date" },
      { label: "End", type: "Date", ref: "end" },
      { label: "Days", type: "date difference", inputs: ["Start", "end"] },
    ]);
    expect(ok.counts.error).toBe(0);
    const days = fieldsOf(ok)[2]!;
    expect(Object.values(days.props)).toContain("g-" + (n - 1));

    expect(one([{ label: "Name", type: "Text" }, { label: "Sum", type: "add", inputs: ["Name", "Name"] }]).counts.error).toBeGreaterThan(0);
    expect(one([{ label: "N", type: "Numeric" }, { label: "Sum", type: "add", inputs: ["N"] }]).counts.error).toBeGreaterThan(0);
    expect(one([{ label: "Sum", type: "add" }]).counts.error).toBeGreaterThan(0);
    expect(one([{ label: "N", type: "Numeric" }, { label: "Sum", type: "add", inputs: ["N", "Missing"] }]).counts.error).toBeGreaterThan(0);
  });

  test("recordName must be a required field of a fitting type", () => {
    expect(one([{ label: "Name", type: "Name", required: true }], { recordName: "Name" }).counts.error).toBe(0);
    expect(one([{ label: "Name", type: "Name" }], { recordName: "Name" }).counts.error).toBeGreaterThan(0);
    expect(one([{ label: "Pic", type: "Image", required: true }], { recordName: "Pic" }).counts.error).toBeGreaterThan(0);
    expect(one([{ label: "Name", type: "Name", required: true }], { recordName: "Nope" }).counts.error).toBeGreaterThan(0);
  });

  test("tier: a parent makes Tier 2; parents in the spec are made first", () => {
    const c = run({
      forms: [
        { name: "Child", parent: "Main", sections: [{ name: "S", fields: [{ label: "A", type: "Text" }] }] },
        { name: "Main", sections: [{ name: "S", fields: [{ label: "A", type: "Text", duplicate: true }] }] },
        { name: "Other", parent: { id: 130 }, sections: [{ name: "S", fields: [{ label: "A", type: "Text" }] }] },
        { name: "ByName", parent: { name: "Client Profile" }, sections: [{ name: "S", fields: [{ label: "A", type: "Text" }] }] },
      ],
    });
    expect(c.counts.error).toBe(0);
    expect(c.forms.map((f) => f.tier)).toEqual([2, 1, 2, 2]);
    const order = creationOrder(c.forms);
    expect(order.indexOf(1)).toBeLessThan(order.indexOf(0));
    expect(c.forms[2]!.design.parentId).toBe(130);
  });

  test("a parent named in neither the spec nor as {name} is an error or a question", () => {
    const c = run({ forms: [{ name: "Child", tier: 2, sections: [{ name: "S", fields: [{ label: "A", type: "Text" }] }] }] });
    expect(c.counts.error + c.counts.needs).toBeGreaterThan(0);
  });

  test("two forms with one name is an error", () => {
    const f = { name: "Same", sections: [{ name: "S", fields: [{ label: "A", type: "Text" }] }] };
    expect(run({ forms: [f, { ...f }] }).counts.error).toBeGreaterThan(0);
  });

  test("settings that point at organization data are errors", () => {
    const c = one([{ label: "Q", type: "Dropdown", options: ["a"], settings: { lookuplist_id: 5 } }]);
    expect(c.counts.error).toBeGreaterThan(0);
  });

  test("a type's settings by label or name", () => {
    const c = one([{ label: "Q", type: "Text", settings: { "Character Limit": 40, secure_field: true } }]);
    expect(c.counts.error).toBe(0);
    const f = fieldsOf(c)[0]!;
    expect(String(f.props.char_limit)).toBe("40");
  });

  test("a Link needs linkTo: a question when it's missing", () => {
    expect(one([{ label: "P", type: "Link" }]).counts.needs).toBeGreaterThan(0);
    const c = one([{ label: "P", type: "Link", linkTo: "Programs" }]);
    expect(own(c, "needs") + own(c, "error")).toBe(0);
    expect(Object.values(c.forms[0]!.meta).some((m) => m.linkToName === "Programs")).toBe(true);
    expect(fieldsOf(one([{ label: "P", type: "Link", linkTo: 140 }]))[0]!.props.link_to).toBe("140");
  });

  test("first and last name as separate fields is an error; a Name field isn't", () => {
    expect(one([{ label: "First Name", type: "Text" }, { label: "Last Name", type: "Text" }]).counts.error).toBe(1);
    expect(one([{ label: "Guardian First Name", type: "Text" }, { label: "Guardian Last Name", type: "Text" }]).counts.error).toBe(1);
    expect(one([{ label: "Guardian First Name", type: "Text" }, { label: "Last Name", type: "Text" }]).counts.error).toBe(0);
    expect(one([{ label: "Preferred First Name", type: "Text" }]).counts.error).toBe(0);
    expect(one([{ label: "Name", type: "Name" }]).counts.error).toBe(0);
  });

  test("a single form without the forms list is read", () => {
    const c = run({ name: "F", sections: [{ name: "S", fields: [{ label: "A", type: "Text" }] }] });
    expect(c.counts.error).toBe(0);
    expect(c.forms.length).toBe(1);
  });

  test("garbage in gives an error, not a crash", () => {
    for (const bad of [null, 1, "x", [], { forms: [null] }, { forms: [{ name: "F", sections: [{ name: "S", rows: [[null, 3]] }] }] }]) {
      expect(run(bad).counts.error).toBeGreaterThan(0);
    }
  });
});

describe("canonical", () => {
  test("a compiled spec, written back, compiles to the same designs", () => {
    for (const k of ["tier1", "tier2", "both"] as const) {
      n = 0;
      const a = run(EXAMPLES[k]);
      const back = canonical(a);
      n = 0;
      const b = run(JSON.parse(JSON.stringify(back)));
      // Notes can differ: the written-back spec already has what the first compile turned on (Quick View).
      expect({ ...b.counts, warning: 0 }).toEqual({ ...a.counts, warning: 0 });
      expect(b.forms.map((f) => f.design)).toEqual(a.forms.map((f) => f.design));
    }
  });
});

describe("fromCapture", () => {
  const cap: Capture = {
    tool: "apricot-form-builder-capture",
    title: "Intake",
    fields: [
      { label: "First Name", control: "text", required: true, section: "Client", top: 10, left: 0 },
      { label: "Last Name", control: "text", required: true, section: "Client", top: 12, left: 200 },
      { label: "Date of Birth", control: "text", inputType: "date", section: "Client", top: 60, left: 0 },
      { label: "Street", control: "text", section: "Address", top: 100, left: 0 },
      { label: "City", control: "text", section: "Address", top: 140, left: 0 },
      { label: "State", control: "select", section: "Address", top: 140, left: 200, options: [{ label: "Select one", value: "" }, { label: "Ohio", value: "OH" }] },
      { label: "Zip", control: "text", section: "Address", top: 140, left: 400 },
      { label: "Language", control: "select", section: "More", top: 200, left: 0, options: [{ label: "-- Choose --", value: "" }, { label: "English", value: "en" }, { label: "Spanish", value: "es" }] },
      { label: "Contact by", control: "checkbox", section: "More", top: 240, left: 0, options: [{ label: "Phone", value: "p" }, { label: "Email", value: "e" }] },
      { label: "Email", control: "text", inputType: "email", section: "More", top: 280, left: 0 },
    ],
  };

  test("maps kinds, joins name and address parts, drops placeholder options", () => {
    const spec = fromCapture(cap, "Intake");
    const c = run(spec);
    expect(c.counts.error).toBe(0);
    const fs = fieldsOf(c);
    const byLabel = Object.fromEntries(fs.map((f) => [f.label, f]));
    expect(fs.filter((f) => f.type === 5).length).toBe(1);
    expect(fs.filter((f) => f.type === 69).length).toBe(1);
    expect(byLabel["Date of Birth"]!.type).toBe(17);
    expect(byLabel["Language"]!.type).toBe(22);
    expect(byLabel["Language"]!.options).toEqual(["English", "Spanish"]);
    expect(byLabel["Contact by"]!.type).toBe(26);
    expect(byLabel["Email"]!.type).toBe(11);
    expect(fs.some((f) => f.label === "City" || f.label === "Zip")).toBe(false);
  });
});

describe("fromCapture details", () => {
  test("placeholders with an ellipsis or no value, hidden fields in page order, money as Currency", () => {
    const spec = fromCapture({
      tool: "apricot-form-builder-capture",
      fields: [
        { label: "Evicted?", control: "radio", section: "Risk", top: 100, left: 0, options: [{ label: "Yes", value: "y" }, { label: "No", value: "n" }] },
        { label: "How many", control: "text", inputType: "number", section: "Risk", hiddenNow: true },
        { label: "Score", control: "text", inputType: "number", section: "Risk", top: 160, left: 0 },
        { label: "Referral Source", control: "select", section: "Risk", top: 160, left: 300, options: [{ label: "Select…", value: "" }] },
        { label: "Program", control: "select", section: "Risk", top: 220, left: 0, options: [{ label: "", value: "" }, { label: "A", value: "a" }] },
        { label: "Monthly Rent", control: "text", inputType: "number", section: "Risk", top: 280, left: 0 },
      ],
    });
    const rows = spec.forms[0]!.sections[0]!.rows!;
    expect(rows.map((r) => r.map((f) => f.label))).toEqual([["Evicted?"], ["How many"], ["Score", "Referral Source"], ["Program"], ["Monthly Rent"]]);
    expect(rows[2]![1]!.options).toBe("unknown");
    expect(rows[3]![0]!.options).toEqual(["A"]);
    expect(rows[4]![0]!.type).toBe("Currency");
  });
});

describe("placeholder names", () => {
  test("a parent or linked form named like a placeholder is a question, not a name", () => {
    const c = compile({ forms: [
      { name: "Visit", parent: "REPLACE_WITH_TIER1_FORM", sections: [{ name: "S", fields: [{ label: "Program", type: "Link", linkTo: "<program form>" }] }] },
      { name: "Note", parent: { name: "Client Profile" }, sections: [{ name: "S", fields: [{ label: "Where", type: "Link", linkTo: "Programs Offered" }] }] },
    ] });
    const needs = c.problems.filter((p) => p.level === "needs" && !p.path.endsWith(".required")).map((p) => p.path);
    expect(needs).toEqual(["forms[0].parent", "forms[0].sections[0].fields[0].linkTo"]);
    expect(c.forms[1]!.parent).toEqual({ name: "Client Profile" });
    for (const s of ["TBD", "???", "your form", "Parent Form", "[tier 1 form]", "xxx", "TIER1_PARENT_TBD", "Intake form (TBC)", "todo-parent"]) expect(looksLikePlaceholder(s), s).toBe(true);
    for (const s of ["Client Profile", "Programs Offered", "Form Names Registry", "Household", "Tier 2 Visits", "Parent Intake", "Todos and Tasks"]) expect(looksLikePlaceholder(s), s).toBe(false);
  });
});

describe("the built skill", () => {
  test("the committed files are what a build makes", async () => {
    const p = Bun.spawn([process.execPath, join(import.meta.dir, "../scripts/build-skill.ts"), "--check"], { stdout: "pipe", stderr: "pipe" });
    const out = await new Response(p.stdout).text();
    expect(await p.exited, out).toBe(0);
  }, 60_000);

  test("the Go program's test cases are up to date (server/formkit/parity_test.go checks Go against them)", () => {
    expect(goldenText() === readFileSync(GOLDEN, "utf8"), "Run bun skill/test/parity.ts").toBe(true);
  });
});

describe("design files (the toolkit's Open a design file)", () => {
  const forms = [
    { id: 130, name: "Client Profile", parentFormId: 0 },
    { id: 131, name: "Visits", parentFormId: 130 },
    { id: 140, name: "Programs Offered", parentFormId: 0 },
    { id: 141, name: "Twin", parentFormId: 0 },
    { id: 142, name: "Twin", parentFormId: 0 },
  ];
  const spec = {
    forms: [
      { name: "Main", sections: [{ name: "S", fields: [{ label: "Who", type: "Name", required: true, duplicate: true }, { label: "Program", type: "Link", linkTo: "programs offered" }, { label: "Other", type: "Link", linkTo: "Twin" }] }] },
      { name: "Kids", parent: "Main", sections: [{ name: "S", fields: [{ label: "A", type: "Text", required: true }] }] },
      { name: "Notes", parent: { name: "client profile" }, sections: [{ name: "S", fields: [{ label: "A", type: "Text", required: true }] }] },
      { name: "Gone", parent: { id: 999 }, sections: [{ name: "S", fields: [{ label: "A", type: "Text", required: true }] }] },
    ],
  };

  test("a designs file and the same spec give the same result", () => {
    const fromFile = readDesignFile(JSON.parse(JSON.stringify(designFile(run(spec)))), forms);
    const fromSpec = readDesignFile(spec, forms);
    for (const r of [fromFile, fromSpec]) {
      const [main, kids, notes, gone] = r.designs;
      const links = main!.sections[0]!.rows.flat().filter((f) => f.type === 38);
      expect(links[0]!.props.link_to).toBe("140");
      expect(links[1]!.props.link_to).toBeUndefined();
      expect(kids!.parentId).toBe(0);
      expect(kids!.tier2).toBe(true);
      expect(notes!.parentId).toBe(130);
      expect(gone!.parentId).toBe(0);
      expect(gone!.tier2).toBe(true);
      expect(r.notes.length).toBe(3);
      expect(r.notes.join(" ")).toContain('more than one form is named "Twin"');
      expect(JSON.stringify(r.designs)).not.toContain("linkNames");
    }
  });

  test("specs with problems or open questions, and other files, are refused with a reason", () => {
    expect(() => readDesignFile({ forms: [{ name: "F", sections: [{ name: "S", fields: [{ label: "A", type: "nope" }] }] }] }, forms)).toThrow(/problem/);
    expect(() => readDesignFile({ forms: [{ name: "F", sections: [{ name: "S", fields: [{ label: "A", type: "Dropdown", options: "unknown" }] }] }] }, forms)).toThrow(/open question/);
    expect(() => readDesignFile({ hello: 1 }, forms)).toThrow(/isn't a form file/);
    expect(() => readDesignFile({ tool: "apricot-form-builder", designs: [{}] }, forms)).toThrow(/damaged/);
  });
});

describe("Apricot's publish checklist (the Form Designer's validation.js)", () => {
  const field = (c: Compiled, label: string) => fieldsOf(c).find((f) => f.label === label)!;
  const paths = (c: Compiled, level: string) => c.problems.filter((p) => p.level === level).map((p) => p.path);

  test("a required field goes in Quick View: the duplicate-check Name first", () => {
    const c = one([{ label: "Date", type: "Date", required: true }, { label: "Who", type: "Name", required: true, duplicate: true }]);
    expect(field(c, "Who").settings.quickView).toBe(true);
    expect(field(c, "Date").settings.quickView).toBe(false);
    expect(has(c, "warning", /"Who" is in Quick View/)).toBe(true);
    expect(c.counts.needs + c.counts.error).toBe(0);
  });

  test("a required field already in Quick View is kept, and nothing is added", () => {
    const c = one([{ label: "Who", type: "Name", required: true, duplicate: true }, { label: "Date", type: "Date", required: true, settings: { quickView: true } }]);
    expect(field(c, "Who").settings.quickView).toBe(false);
    expect(has(c, "warning", /Quick View/)).toBe(false);
  });

  test("no required field is a question, on Tier 1 and Tier 2", () => {
    const c = run({ forms: [
      { name: "P", sections: [{ name: "S", fields: [{ label: "Who", type: "Name", duplicate: true }] }] },
      { name: "K", parent: "P", sections: [{ name: "S", fields: [{ label: "Note", type: "Text" }] }] },
    ] });
    expect(paths(c, "needs")).toEqual(["forms[0].required", "forms[1].required"]);
  });

  test("a Tier 1 form needs a duplicate check field, and no more than 10; a Tier 2 form needs none", () => {
    const t1 = run({ forms: [{ name: "P", sections: [{ name: "S", fields: [{ label: "Who", type: "Name", required: true }] }] }] });
    expect(paths(t1, "needs")).toEqual(["forms[0].duplicate"]);
    const t2 = run({ forms: [{ name: "K", parent: { id: 5 }, sections: [{ name: "S", fields: [{ label: "Date", type: "Date", required: true }] }] }] });
    expect(t2.counts.needs + t2.counts.error).toBe(0);
    const many = one(Array.from({ length: 11 }, (_, i) => ({ label: `F${i}`, type: "Text", duplicate: true, required: i === 0 })));
    expect(paths(many, "error")).toEqual(["forms[0].duplicate"]);
  });

  test("labels and section names must differ, as the designer compares them", () => {
    const c = run({ forms: [{ name: "P", sections: [
      { name: "About", fields: [{ label: "Who", type: "Name", required: true, duplicate: true }, { label: "Notes", type: "Text" }, { label: "Read this", type: "Label" }] },
      { name: " about ", fields: [{ label: "notes ", type: "Text Area" }, { label: "Read this", type: "Label" }] },
    ] }] });
    expect(paths(c, "error")).toEqual(["forms[0].sections[1].fields[0].label", "forms[0].sections[1].name"]);
  });

  test("a masked field's options need different values", () => {
    const c = one([{ label: "Score", type: "Masked Dropdown", options: ["Low|1", "Mid|1", "High|3"] }, { label: "Who", type: "Name", required: true, duplicate: true }]);
    expect(paths(c, "error")).toEqual(["forms[0].sections[0].fields[0].options"]);
  });

  test("a Tier 1 form with nothing searchable gets its Quick View field searchable", () => {
    const c = one([{ label: "Who", type: "Name", required: true, duplicate: true, settings: { searchable: false } }, { label: "Date", type: "Date", settings: { searchable: false } }]);
    expect(field(c, "Who").settings.searchable).toBe(true);
    expect(field(c, "Date").settings.searchable).toBe(false);
    expect(has(c, "warning", /"Who" is searchable/)).toBe(true);
  });
});

describe("form logic rules", () => {
  const RULES = JSON.parse(readFileSync(join(import.meta.dir, "../skill/test/parity/specs/rules.json"), "utf8"));
  const ruleSpec = (rules: unknown[], extra: unknown[] = []) =>
    compile({ forms: [{ name: "F", sections: [{ name: "S", fields: [
      { label: "Name", type: "Name", required: true, duplicate: true },
      { label: "Veteran", type: "Radio Button", options: ["Yes", "No"] },
      { label: "Branch", type: "Dropdown", options: ["Army", "Navy"] },
      { label: "Age", type: "Numeric" },
      { label: "Seen", type: "Date" },
      ...extra,
    ] }, { name: "Military", fields: [{ label: "Unit", type: "Text" }] }], rules }] });

  test("normalizeLogic", () => {
    expect(normalizeLogic("1 AND (2 or 3)", 3)).toBe("1 and (2 or 3)");
    expect(normalizeLogic("(1 and 2) or 3", 3)).toBe("(1 and 2) or 3");
    expect(normalizeLogic("1 and 2 or 3", 3)).toBeNull(); // mixed without brackets
    expect(normalizeLogic("1 and 2", 3)).toBeNull(); // 3 unused
    expect(normalizeLogic("1 and 4", 2)).toBeNull();
  });

  test("a rule compiles to the designer's comparisons, with labels turned into stored values", () => {
    const c = ruleSpec([
      { name: "Vet", when: [{ field: "Veteran", is: "yes" }, { field: "Age", op: ">=", value: 18 }, { field: "Seen", op: "within the last", value: 30 }], logic: "1 and (2 or 3)", then: [{ show: "Branch" }, { action: "show", section: "Military" }] },
    ]);
    expect(c.counts.error).toBe(0);
    const r = c.forms[0]!.design.rules![0]!;
    expect(r.logic).toBe("1 and (2 or 3)");
    expect(r.conditions.map((x) => [x.op, x.not ?? false, x.value])).toEqual([["=", false, "Yes"], ["<", true, "18"], ["last", false, "30"]]);
    expect(r.actions.map((a) => a.action)).toEqual(["unhide", "unhide"]);
  });

  test("mistakes are errors with the rule's name", () => {
    expect(has(ruleSpec([{ name: "X", when: [{ field: "Veteran", is: "Maybe" }], then: [{ show: "Branch" }] }]), "error", /Rule "X": "Veteran" has no option "Maybe"/)).toBe(true);
    expect(has(ruleSpec([{ when: [{ field: "Veteran", is: "Yes" }], then: [{ hide: "Branch" }] }]), "error", /can't hide anything/)).toBe(true);
    expect(has(ruleSpec([{ when: [{ field: "Age", op: "contains", value: "1" }], then: [{ show: "Branch" }] }]), "error", /can't be tested with "contains"/)).toBe(true);
    expect(has(ruleSpec([{ when: [{ field: "Name", op: "is empty" }], then: [{ show: "Branch" }] }]), "error", /can't test a Name field/)).toBe(true);
    expect(has(ruleSpec([{ when: [{ field: "Nope", is: "Yes" }], then: [{ show: "Branch" }] }]), "error", /no field on this form is called "Nope"/)).toBe(true);
    const twice = { name: "Same", when: [{ field: "Veteran", is: "Yes" }], then: [{ show: "Branch" }] };
    expect(has(ruleSpec([twice, twice]), "error", /Two rules are named "Same"/)).toBe(true);
  });

  test("form_data: rules numbered across the form, targets hidden, form logic on", () => {
    const c = ruleSpec([
      { when: [{ field: "Veteran", is: "Yes" }], then: [{ show: "Branch" }, { action: "show", section: "Military" }] },
      { when: [{ field: "Age", op: "is empty" }], then: [{ highlight: "Age" }] },
    ]);
    expect(c.counts.error).toBe(0);
    const fd = definition(c.forms[0]!.design, { newGuid: guid }).formData;
    expect(fd.form_logic_enabled).toBe(1);
    expect(fd.rules.map((r: any) => r.name)).toEqual(["Show Branch", "Highlight Age"]);
    expect(fd.rules.flatMap((r: any) => r.rule_conditions.map((x: any) => x.index_id))).toEqual(["1", "2"]);
    expect(fd.rules.flatMap((r: any) => r.rule_actions.map((x: any) => x.index_id))).toEqual(["1", "2", "3"]);
    const field = (l: string) => fd.sections.flatMap((s: any) => s.fields).find((f: any) => f.label === l);
    expect(Number(field("Branch").is_hidden)).toBe(1);
    expect(Number(field("Age").is_hidden ?? 0)).toBe(0);
    expect(Number(fd.sections.find((s: any) => s.name === "Military").is_hidden)).toBe(1);
    const sec = fd.rules[0].rule_actions.find((a: any) => a.type === "section");
    expect(sec.item_guid).toBe(fd.sections.find((s: any) => s.name === "Military").guid);
  });

  test("written back, rules compile to the same design, and shown fields carry no Hidden setting", () => {
    n = 0;
    const a = run(RULES);
    const back = canonical(a);
    n = 0;
    const b = run(JSON.parse(JSON.stringify(back)));
    expect(b.forms.map((f) => f.design)).toEqual(a.forms.map((f) => f.design));
    const f = back.forms[0]!.sections.flatMap((s) => (s.rows ?? []).flat()).find((x) => x.label === "Year Separated");
    expect(f?.settings).toBeUndefined();
  });
});

describe("ruleIssues (the Forms page's rule builder)", () => {
  const f = (guid: string, label: string, type: number, extra: Record<string, unknown> = {}) =>
    ({ id: guid, guid, label, type, required: false, duplicate: false, props: {}, settings: {}, ...extra }) as any;
  const sections = [
    { id: "s1", name: "Main", rows: [[f("vet", "Veteran", 24, { options: ["Yes", "No"] }), f("age", "Age", 2)], [f("risk", "Risk", 62, { options: ["Low|1", "High|3"] }), f("at", "Visit Time", 30)], [f("ssn", "SSN", 1, { props: { secure_field: 1 } }), f("name", "Name", 5)]] },
    { id: "s2", name: "Military", rows: [[f("unit", "Unit", 1)]] },
  ] as any;
  const one = (r: any) => ruleIssues([r], sections)[0]!;
  const ok = { name: "R", conditions: [{ field: "vet", op: "=", value: "Yes" }], actions: [{ field: "unit", action: "unhide" }] };

  test("a finished rule has none", () => {
    expect(one(ok)).toEqual([]);
    expect(one({ ...ok, conditions: [{ field: "risk", op: "in", value: "1|3" }, { field: "at", op: "between", value: "09:00|17:30" }, { field: "age", op: "<", not: true, value: "18" }], logic: "1 and (2 or 3)", actions: [{ section: "s2", action: "expand" }] })).toEqual([]);
  });

  test("each missing piece is named", () => {
    expect(one({ name: " ", conditions: [], actions: [] })).toEqual(["Give the rule a name.", "Add a condition.", "Add what the rule does."]);
    expect(one({ ...ok, conditions: [{ field: "", op: "" }] })).toEqual(["Condition 1: pick a field."]);
    expect(one({ ...ok, conditions: [{ field: "vet", op: "=", value: "" }] })).toEqual(["Condition 1: pick an option."]);
    expect(one({ ...ok, conditions: [{ field: "vet", op: "=", value: "Maybe" }] })).toEqual(['Condition 1: Veteran no longer has the option "Maybe".']);
    expect(one({ ...ok, conditions: [{ field: "age", op: ">", value: "ten" }] })).toEqual(["Condition 1: enter a number."]);
    expect(one({ ...ok, conditions: [{ field: "age", op: "contains", value: "1" }] })).toEqual(["Condition 1: Age can't be tested that way. Pick another test."]);
    expect(one({ ...ok, conditions: [{ field: "ssn", op: "empty" }] })[0]).toMatch(/secure field/);
    expect(one({ ...ok, conditions: [{ field: "name", op: "empty" }] })[0]).toMatch(/rules can't test Name/);
    expect(one({ ...ok, conditions: [{ field: "gone", op: "empty" }] })).toEqual(["Condition 1: its field is no longer on the form."]);
    expect(one({ ...ok, actions: [{ action: "unhide" }] })).toEqual(["Action 1: pick a field or section."]);
    expect(one({ ...ok, actions: [{ section: "s9", action: "unhide" }] })).toEqual(["Action 1: its section is no longer on the form."]);
    expect(one({ ...ok, conditions: [ok.conditions[0], ok.conditions[0]], logic: "1 and 3" })[0]).toMatch(/combination "1 and 3" doesn't work/);
  });

  test("two rules can't share a name", () => {
    expect(ruleIssues([ok, { ...ok, name: " r " }], sections)).toEqual([[], ['Another rule is also named "r".']]);
  });
});
