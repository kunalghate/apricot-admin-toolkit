// The Go program (server/cmd/apricot-forms) must give the same answers as the TypeScript formkit, which the
// editor page and the toolkit's Forms page use. This makes the cases both sides are checked against:
// real specs, the examples, captures, and seeded random changes to them (the slips models make, and worse).
//
//   bun skill/test/parity.ts            rewrite server/formkit/testdata/parity.golden.json
//   bun skill/test/parity.ts --check    fail when it's out of date (tests/formkit.test.ts runs this check)
//
// server/formkit/parity_test.go runs the Go side against the file.
import { readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { compile } from "../../src/formkit/compile";
import { report } from "../../src/formkit/outline";
import { designFile } from "../../src/formkit/designfile";
import { scriptData } from "../../src/formkit/script";
import { fromCapture, type Capture, type CapturedField } from "../../src/formkit/capture";
import { EXAMPLES } from "../examples";

const HERE = import.meta.dir;
export const GOLDEN = join(HERE, "../../server/formkit/testdata/parity.golden.json");

/** The same GUIDs on both sides: a counter, restarted for each case. */
export function guidCounter() {
  let n = 0;
  return () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
}

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WEIRD: unknown[] = ["equals", "any of", "between", ">=", "show", "Main", "1 and 2", "1 or (2 and 3)", [1, 5], "9:30", "within the last", "Open", "Yes", null, true, false, 0, 1, -3, 2.5, "", "x", "yes", "no", "Dropdown", "Text", "Radio", "Link", "Name", "Date", "Tier 2", "10", [], {}, ["a", "b|2", "b"], { a: 1 }, "  ", "Option 1", "Select...", "Other", "1e3", "required", 3, 2, "Likert", "Calculation (+) Add", ["Yes"], "unknown", { name: "Client Profile" }];
const KEYS = ["type", "options", "required", "label", "name", "parent", "tier", "settings", "duplicate", "calc", "inputs", "linkTo", "source", "width", "hidden", "recordName", "unknownOptions", "proposedOptions", "charLimit", "min", "max", "default", "note", "rules", "when", "then", "op", "value", "field", "section", "action", "logic", "match", "show", "hide", "is"];

/** A spec with 1 to 4 random changes: values deleted, replaced, copied or added. */
function mutate(spec: unknown, r: () => number): unknown {
  const s = structuredClone(spec);
  const pick = <T>(a: T[]) => a[Math.floor(r() * a.length)]!;
  for (let k = 1 + Math.floor(r() * 4); k > 0; k--) {
    const paths: (string | number)[][] = [];
    const walk = (v: unknown, p: (string | number)[]) => {
      paths.push(p);
      if (Array.isArray(v)) v.forEach((x, i) => walk(x, [...p, i]));
      else if (v && typeof v === "object") for (const key of Object.keys(v)) walk((v as Record<string, unknown>)[key], [...p, key]);
    };
    walk(s, []);
    if (paths.length < 2) break;
    const p = pick(paths.slice(1));
    const get = (q: (string | number)[]) => q.reduce<any>((v, key) => v[key], s);
    const par: any = get(p.slice(0, -1));
    const key = p[p.length - 1]!;
    const x = r();
    if (x < 0.25) Array.isArray(par) ? par.splice(key as number, 1) : delete par[key];
    else if (x < 0.6) par[key] = structuredClone(pick(WEIRD));
    else if (x < 0.75 && Array.isArray(par)) par.splice(key as number, 0, structuredClone(par[key as number]));
    else if (x < 0.9) par[key] = structuredClone(get(pick(paths.slice(1))) ?? null);
    else if (par && typeof par === "object" && !Array.isArray(par)) par[pick(KEYS)] = structuredClone(pick(WEIRD));
  }
  return s;
}

const LABELS = ["First Name", "Last Name", "Middle Initial", "Given name", "Surname", "Family Name", "Date of Birth", "DOB", "Email", "Phone", "Mobile", "Street Address", "Address Line 2", "Apt", "City", "Town", "State", "County", "Zip Code", "Postal code", "Income", "Monthly income ($)", "Salary", "Case Manager", "Assigned worker", "Counselor", "Notes", "Comments", "SSN", "Gender", "Race", "Consent", "I agree", "Household Size", "Age", "Score", "Upload ID", "Photo", "Rating", "How satisfied?", "", "Preferred contact", "Language", "Veteran?", "Signature", "Website", "Time of visit", "Start date", "Amount", "Weight", "Choose one", "Other (specify)"];
const OPTION_LABELS = ["Select...", "Select…", "-- choose --", "", "Yes", "No", "Other", "Male", "Female", "Open", "Closed", "1", "2", "3", "Please select", "N/A", "Alice Smith", "Bob Jones"];

/** A made-up capture of a page: the kinds of fields, options and positions real pages have. */
function randomCapture(r: () => number): Capture {
  const pick = <T>(a: T[]) => a[Math.floor(r() * a.length)]!;
  const fields: CapturedField[] = [];
  for (let i = Math.floor(r() * 26); i > 0; i--) {
    const f: CapturedField = { label: pick(LABELS), control: pick(["text", "textarea", "select", "radio", "checkbox", "file", "other"] as const) };
    if (r() < 0.7) f.inputType = pick(["text", "date", "email", "tel", "number", "range", "time", "datetime-local", "url", "month", "password", "hidden", "checkbox", "radio", "search"]);
    if (r() < 0.5) f.name = pick(["fname", "lname", "x", `q${i}`, "addr", "zip", ""]);
    if (r() < 0.4) f.required = r() < 0.5;
    if (r() < 0.2) f.multiple = r() < 0.5;
    if (["select", "radio", "checkbox"].includes(f.control) || r() < 0.1)
      f.options = Array.from({ length: Math.floor(r() * 7) }, () => {
        const label = pick(OPTION_LABELS);
        return { label, value: pick([label, label.toLowerCase(), "", String(Math.floor(r() * 10))]) };
      });
    if (r() < 0.2) f.maxLength = pick([0, 10, 50, 255, 4000]);
    if (r() < 0.2) f.min = pick(["0", "1", "-5", "2020-01-01"]);
    if (r() < 0.2) f.max = pick(["10", "100", "5"]);
    if (r() < 0.2) f.step = pick(["1", "0.01", "any"]);
    if (r() < 0.2) f.placeholder = pick(["e.g. 555-1234", "Type here", "", "name@example.com"]);
    if (r() < 0.2) f.hiddenNow = r() < 0.5;
    const section = pick([undefined, "Household", "Contact", "Main", "", undefined, "Income & benefits"]);
    if (section !== undefined) f.section = section;
    if (r() < 0.85) {
      f.top = pick([0, 10, 12, 20, 22, 50, 57, 60, 94, 100, 101, 113.5, 200]);
      f.left = pick([0, 5, 33, 200, 408, 410.25, 600]);
    }
    fields.push(f);
  }
  const cap: Capture = { tool: "apricot-form-builder-capture", fields };
  if (r() < 0.5) cap.title = pick(["Intake", "Housing Assessment", ""]);
  if (r() < 0.5) cap.notes = pick([[], ["a note"], ["x", "y"]]);
  return cap;
}

export interface SpecCase {
  name: string;
  spec: unknown;
  report: string;
  designFile?: unknown;
  scriptData?: unknown;
  scriptError?: string;
  noScript?: true;
}
export interface CaptureCase {
  name: string;
  capture: Capture;
  formName?: string;
  spec: unknown;
}

function specCase(name: string, spec: unknown, withScript = true): SpecCase {
  const g = guidCounter();
  const c = compile(spec, { newGuid: g });
  const out: SpecCase = { name, spec, report: report(c), ...(withScript ? {} : { noScript: true as const }) };
  if (!c.counts.error) out.designFile = designFile(c);
  // Script data even with open questions (the tool makes no script then): comparing it, or the reason it
  // can't be made, covers more cases.
  if (!c.counts.error && withScript) {
    try {
      out.scriptData = scriptData(c, true, g);
    } catch (e) {
      out.scriptError = (e as Error).message;
    }
  }
  return out;
}

export function makeGolden() {
  const dir = join(HERE, "parity");
  const read = (sub: string) =>
    readdirSync(join(dir, sub))
      .filter((f) => f.endsWith(".json"))
      .sort()
      .map((f) => ({ name: `${sub}/${f}`, value: JSON.parse(readFileSync(join(dir, sub, f), "utf8")) }));
  const specs = [...read("specs"), ...Object.entries(EXAMPLES).map(([k, v]) => ({ name: `example ${k}`, value: v }))];
  const captures = read("captures");
  const cases: SpecCase[] = specs.map((s) => specCase(s.name, s.value));
  // The specs the captures make go through the checker too.
  const capCases: CaptureCase[] = captures.map((c) => ({ name: c.name, capture: c.value, spec: fromCapture(c.value) }));
  const r = rng(20261216);
  for (let i = 0; i < 60; i++) {
    const cap = randomCapture(r);
    const formName = r() < 0.2 ? "My Form" : undefined;
    capCases.push({ name: `random capture ${i}`, capture: cap, ...(formName ? { formName } : {}), spec: fromCapture(cap, formName) });
  }
  for (const c of capCases.slice(0, 30)) cases.push(specCase(`spec from ${c.name}`, c.spec));
  for (let i = 0; i < 180; i++) {
    const base = specs[Math.floor(r() * specs.length)]!;
    // No script data for these (it's most of the file's size): their reports and designs test enough.
    cases.push(specCase(`changed ${base.name} #${i}`, mutate(base.value, r), false));
  }
  // Rules have many ways to be written wrong: more changes to the specs that have them.
  const ruled = specs.filter((s) => s.name.includes("rules"));
  for (let i = 0; i < 120; i++) {
    const base = ruled[Math.floor(r() * ruled.length)]!;
    cases.push(specCase(`changed ${base.name} (rules) #${i}`, mutate(base.value, r), false));
  }
  return { note: "Made by skill/test/parity.ts. Don't edit by hand.", specs: cases, captures: capCases };
}

export const goldenText = () => JSON.stringify(makeGolden()) + "\n";

if (import.meta.main) {
  const text = goldenText();
  if (process.argv.includes("--check")) {
    const same = existsSync(GOLDEN) && readFileSync(GOLDEN, "utf8") === text;
    console.log(same ? "parity.golden.json is up to date" : "parity.golden.json is out of date: run bun skill/test/parity.ts");
    process.exit(same ? 0 : 1);
  }
  writeFileSync(GOLDEN, text);
  console.log(`Wrote ${GOLDEN} (${(text.length / 1024).toFixed(0)} KB)`);
}
