// End-to-end test of the skill's Apricot script: builds scripts from specs, runs them in headless Chrome on a
// page that the browser believes is on socialsolutions.com, against the fake Form Designer.
//   bun skill/test/e2e.ts            (needs Google Chrome; CHROME=/path/to/chrome to use another)
// The scripts come from the built Go program, as staff get them. SCRIPT_FROM=ts makes them with the
// TypeScript formkit instead (the editor page's way).
import puppeteer, { type Browser } from "puppeteer-core";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "fs";
import { join } from "path";
import { tmpdir } from "os";
import { compile } from "../../src/formkit/compile";
import { makeScript, scriptData } from "../../src/formkit/script";
import { TYPES, optionStyle } from "../../src/formkit/fieldtypes";
import { CALC_INPUTS } from "../../src/web/pages/alpha/layout";
import { EXAMPLES } from "../examples";
import { startFake, type FakeOptions } from "./fake-designer";
import type { Spec, SpecField } from "../../src/formkit/spec";

const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PROGRAM = join(import.meta.dir, "../../plugins/apricot-form-builder/skills/apricot-form-builder/scripts/apricot-forms");
const FROM_TS = process.env.SCRIPT_FROM === "ts";

/** The script the Go program builds from this spec. */
function goScript(spec: unknown, publish: boolean): string {
  const dir = mkdtempSync(join(tmpdir(), "e2e-"));
  writeFileSync(join(dir, "spec.json"), JSON.stringify(spec));
  const p = Bun.spawnSync([PROGRAM, "build", join(dir, "spec.json"), "--out", dir, ...(publish ? [] : ["--draft"])]);
  const file = readdirSync(dir).find((f) => f.endsWith("-apricot-script.js"));
  if (p.exitCode !== 0 || !file) throw new Error(`The Go program made no script:\n${p.stdout.toString()}${p.stderr.toString()}`);
  const script = readFileSync(join(dir, file), "utf8");
  rmSync(dir, { recursive: true });
  return script;
}
let failures = 0;
const ok = (cond: unknown, what: string) => {
  console.log(`${cond ? "  ok  " : "  FAIL"} ${what}`);
  if (!cond) failures++;
};

/** A form with one field of every type, with what each needs. */
function everyType(): Spec {
  const fields: SpecField[] = [
    { label: "N1", type: "Numeric" }, { label: "N2", type: "Numeric" }, { label: "D1", type: "Date" }, { label: "D2", type: "Date" },
    { label: "T1", type: "Time" }, { label: "T2", type: "Time" }, { label: "Visit link", type: "Link", linkTo: "Client Profile" },
  ];
  const have = new Set(fields.map((f) => f.type));
  for (const t of TYPES) {
    if (have.has(t.label)) continue;
    const f: SpecField = { label: `${t.label} field`, type: t.label };
    const style = optionStyle(t.id);
    if (style === "plain") f.options = ["One", "Two", "Three"];
    if (style === "paired") f.options = ["Low|1", "Mid|2", "High|3"];
    if (style === "milestones") f.options = ["Done", "Close", "Started"];
    const calc = CALC_INPUTS[t.id];
    if (calc) f.inputs = calc.slots.map((s) => (s.ref === "numeric" ? (s.key.endsWith("span") ? "N1" : s.key.endsWith("1") ? "N2" : "N1") : s.ref === "date" ? (s.key.endsWith("1") ? "D2" : "D1") : s.key.endsWith("1") ? "T2" : "T1"));
    if (t.id === 49 || t.id === 50) f.linkTo = "Programs";
    if (t.id === 69) f.required = true;
    // Apricot's publish checklist: a required field (it goes in Quick View) and a duplicate check.
    if (t.id === 5) Object.assign(f, { required: true, duplicate: true });
    fields.push(f);
  }
  const rows: SpecField[][] = [];
  for (let i = 0; i < fields.length; i += 3) rows.push(fields.slice(i, i + 3));
  return { forms: [{ name: "Every Field Type", sections: [{ name: "One", rows: rows.slice(0, 8) }, { name: "Two", rows: rows.slice(8) }] }] };
}

async function run(browser: Browser, name: string, spec: unknown, o: { publish?: boolean; fake?: FakeOptions; dialogs?: "accept" | "dismiss" | ((msg: string) => boolean); runs?: number } = {}) {
  const fake = startFake(o.fake);
  const page = await browser.newPage();
  const dialogs: string[] = [];
  page.on("dialog", async (d) => {
    dialogs.push(d.message());
    const yes = typeof o.dialogs === "function" ? o.dialogs(d.message()) : o.dialogs !== "dismiss";
    await (yes ? d.accept() : d.dismiss());
  });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push((e as Error).message));
  await page.goto(`http://fake.socialsolutions.com:${fake.port}/`);
  const c = compile(spec);
  if (c.counts.error || c.counts.needs) throw new Error(`${name}: the spec isn't ready: ${c.problems.filter((p) => p.level !== "warning").map((p) => p.message).join("; ")}`);
  const script = FROM_TS ? makeScript(scriptData(c, o.publish ?? true)) : goScript(spec, o.publish ?? true);
  for (let i = 0; i < (o.runs ?? 1); i++) await page.evaluate(script);
  const panel = await page.evaluate(() => [...document.querySelectorAll("body > div")].map((d) => (d as HTMLElement).innerText).join("\n---\n"));
  await page.close();
  const state = { forms: fake.forms, drafts: [...fake.drafts.values()], errors: fake.errors, calls: fake.calls, dialogs, pageErrors: errors, panel };
  fake.stop();
  console.log(`\n${name}`);
  return state;
}

console.log(`Scripts from ${FROM_TS ? "the TypeScript formkit" : "the Go program"}.`);
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--host-resolver-rules=MAP fake.socialsolutions.com 127.0.0.1"] });
try {
  {
    const s = await run(browser, "Tier 1 and its Tier 2 form, published", EXAMPLES.both);
    const t1 = s.forms.find((f) => f.name === "Family Enrollment");
    const t2 = s.forms.find((f) => f.name === "Household Member");
    ok(t1 && t1.parentId === 0, "the Tier 1 form is created");
    ok(t2 && t1 && t2.parentId === t1.id, `the Tier 2 form is under it (parent ${t2?.parentId}, Tier 1 ${t1?.id})`);
    ok(t2?.formData.parent_guid === t1?.guid, "the Tier 2 form carries the Tier 1 form's GUID");
    ok(s.errors.length === 0, `the designer accepted everything ${s.errors.join("; ")}`);
    ok(/Forms created in Apricot/.test(s.panel) && /Family Enrollment: form \d+/.test(s.panel) && !/Not found/.test(s.panel), "the panel lists both forms, nothing missing");
    ok(s.dialogs.length === 1 && /Create and publish/.test(s.dialogs[0]!), "one confirmation, naming the forms");
    ok(t1?.formData.record_name_field_guid === t1?.formData.sections[0].fields[0].guid, "the record name is Head of Household");
    ok(s.pageErrors.length === 0, `no page errors ${s.pageErrors.join("; ")}`);
  }
  {
    const s = await run(browser, "A Tier 2 form under an existing form, found by name", EXAMPLES.tier2);
    const t2 = s.forms.find((f) => f.name === "Case Note");
    ok(t2?.parentId === 130, `it's under Client Profile (130), not ${t2?.parentId}`);
    ok(s.errors.length === 0, `the designer accepted everything ${s.errors.join("; ")}`);
    ok(s.drafts.filter((d) => !d.saved).length >= 1, "the name lookup used a draft that was never saved");
  }
  for (const path of [0, 1, 2]) {
    const s = await run(browser, `Tier 2 draft opens at address ${path}`, EXAMPLES.tier2, { fake: { tier2Path: path } });
    ok(s.forms.find((f) => f.name === "Case Note")?.parentId === 130, "the Tier 2 form is created under 130");
  }
  {
    const s = await run(browser, "Every field type", everyType());
    const f = s.forms.find((x) => x.name === "Every Field Type");
    ok(!!f, "the form is created");
    ok(s.errors.length === 0, `the designer accepted every type ${s.errors.slice(0, 5).join("; ")}`);
    const fd = f?.formData;
    const fields = fd ? fd.sections.slice(0, -1).flatMap((x: any) => x.fields) : [];
    const types = new Set(fields.map((x: any) => Number(x.field_type_id)));
    ok(TYPES.every((t) => types.has(t.id)), `every one of the ${TYPES.length} types is on the form (${types.size} found)`);
    const link = fields.find((x: any) => x.label === "Visit link");
    ok(link?.special_properties.some((p: any) => p.type === "link_to" && p.value === "130"), "the Link points at Client Profile (130)");
    const dyn = fields.find((x: any) => x.field_type_id === "49");
    ok(dyn?.special_properties.some((p: any) => p.type === "link_to" && p.value === "5"), "the Dynamic Dropdown uses Programs (5) from its own list");
    const addr = fields.find((x: any) => x.field_type_id === "69");
    ok(addr?.special_properties.some((p: any) => p.type === "require_city" && p.value === 1), "a required Address Lookup has its city required");
    // Apricot's publish checklist: a required field in Quick View (the duplicate-check Name), a duplicate check.
    const quick = fields.filter((x: any) => Number(x.is_quick_view) === 1 && Number(x.is_required) === 1).map((x: any) => x.label);
    ok(JSON.stringify(quick) === JSON.stringify(["Name field"]), `the required Name field is in Quick View (${quick})`);
    ok(fields.some((x: any) => Number(x.is_duplicate) === 1), "a field is in the duplicate check");
  }
  {
    const s = await run(browser, "Draft only: the Tier 2 form waits for its Tier 1 form", EXAMPLES.both, { publish: false });
    ok(s.forms.length === 5, "no form is published");
    ok(s.drafts.filter((d) => d.saved).length === 1, "the Tier 1 draft is saved");
    ok(/Household Member: not made/.test(s.panel), "the panel says the Tier 2 form wasn't made, and why");
  }
  {
    const spec = structuredClone(EXAMPLES.tier2) as Spec;
    spec.forms[0]!.parent = { name: "Client Profle" };
    const s = await run(browser, "A Tier 1 form name that isn't in Apricot", spec);
    ok(s.forms.length === 5 && s.drafts.every((d) => !d.saved), "nothing is saved or created");
    ok(/No form is named "Client Profle"/.test(s.panel) && /Client Profile \(130\)/.test(s.panel), "the panel names the close match");
  }
  {
    const spec = structuredClone(EXAMPLES.tier2) as Spec;
    spec.forms[0]!.parent = "Twin";
    const s = await run(browser, "A name two forms have", spec);
    ok(/More than one form is named "Twin": 141, 142/.test(s.panel), "the panel asks for the form ID");
    ok(s.drafts.every((d) => !d.saved), "nothing is saved");
  }
  {
    const s = await run(browser, "Running the same script twice", EXAMPLES.both, { runs: 2, dialogs: (m) => !/already ran/.test(m) });
    ok(s.forms.filter((f) => f.name === "Family Enrollment").length === 1, "the second run asks first, and stops when told to");
    ok(s.dialogs.some((d) => /already ran in this browser/.test(d) && /created form \d+/.test(d)), "the question names the form already created");
    const again = await run(browser, "Running it again anyway", EXAMPLES.both, { runs: 2 });
    ok(again.forms.filter((f) => f.name === "Family Enrollment").length === 1, "the second run makes no copy");
    ok(/A form named "Family Enrollment" is already in Apricot \(form \d+\)/.test(again.panel), "the panel says the name is taken, and by which form");
  }
  {
    const spec = structuredClone(EXAMPLES.both) as Spec;
    spec.forms[0]!.name = "client  PROFILE"; // case and spaces don't make it another name
    spec.forms[1]!.parent = "client  PROFILE";
    const s = await run(browser, "A new form's name is already in Apricot", spec);
    ok(/A form named "client PROFILE" is already in Apricot \(form 130\)/.test(s.panel) && /Nothing was created/.test(s.panel), "the panel names the form that has the name");
    ok(s.forms.length === 5 && s.drafts.every((d) => !d.saved), "nothing is saved or created");
    ok(!s.dialogs.some((d) => /Create and publish/.test(d)), "it stops before asking to create anything");
  }
  {
    const s = await run(browser, "Apricot refuses the second form", EXAMPLES.both, { fake: { refuseName: "Household Member" } });
    ok(s.forms.some((f) => f.name === "Family Enrollment") && !s.forms.some((f) => f.name === "Household Member"), "the first form stays, the second isn't made");
    ok(/stopped partway/.test(s.panel) && /Family Enrollment: form \d+/.test(s.panel), "the panel says what was made before it stopped");
  }
  {
    const spec = JSON.parse(readFileSync(join(import.meta.dir, "parity/specs/rules.json"), "utf8")) as Spec;
    const military = spec.forms[0]!.sections.find((x) => x.name === "Military Service")!;
    military.fields!.find((x) => x.label === "Discharge Status")!.options = ["Honorable", "General", "Other"];
    spec.forms[0]!.name = "Client Profile with rules"; // "Client Profile" is already in the fake Apricot
    const s = await run(browser, "Form logic rules", spec);
    const fd = s.forms.find((f) => f.name === "Client Profile with rules")?.formData;
    ok(s.errors.length === 0, `the designer accepted the rules ${s.errors.slice(0, 5).join("; ")}`);
    ok(fd?.form_logic_enabled === 1 && fd.rules?.length === 6, `form logic is on, with 6 rules (${fd?.rules?.length})`);
    const field = (label: string) => fd?.sections.flatMap((x: any) => x.fields).find((x: any) => x.label === label);
    ok(Number(field("Year Separated")?.is_hidden) === 1 && Number(field("Other Income Source")?.is_hidden) === 1, "fields a rule shows start hidden");
    ok(Number(fd?.sections.find((x: any) => x.name === "Military Service")?.is_hidden) === 1, "a section a rule shows starts hidden");
    ok(Number(field("Monthly Income")?.is_hidden ?? 0) === 0, "a field a rule only highlights stays visible");
    ok(s.pageErrors.length === 0, `no page errors ${s.pageErrors.join("; ")}`);
    const wrong = await run(browser, "A rule test this Apricot doesn't offer", spec, { fake: { conditionKinds: { 2: "text" } } });
    ok(wrong.drafts.every((d) => !d.saved) && wrong.forms.length === 5, "nothing is saved");
    ok(/Apricot has no "<" test for Household Size/.test(wrong.panel), "the panel names the rule's field and test");
  }
  {
    const s = await run(browser, "Cancelled at the confirmation", EXAMPLES.tier1.forms[0] ? { forms: [{ ...EXAMPLES.both.forms[0]! }] } : {}, { dialogs: "dismiss" });
    ok(s.drafts.every((d) => !d.saved) && s.forms.length === 5, "nothing is saved or created");
  }
} finally {
  await browser.close();
}
console.log(failures ? `\n${failures} check(s) failed.` : "\nAll checks passed.");
process.exit(failures ? 1 : 0);
