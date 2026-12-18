// Runs the built skill with real Claude models on realistic requests, and grades the specs they write.
// It uses the Claude Code CLI headless, in a fresh folder per run with the skill in .claude/skills.
//
//   CLAUDE_BIN=<path to claude> bun skill/test/evals.ts [--models sonnet,haiku] [--cases a,b] [--out dir]
//
// Each run costs model usage: keep the case and model lists short.
import puppeteer from "puppeteer-core";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "fs";
import { join, resolve } from "path";
import { tmpdir } from "os";
import { compile, type Compiled } from "../../src/formkit/compile";
import { CAPTURE_SCRIPT } from "../../src/formkit/capture";

const root = resolve(import.meta.dir, "../..");
const SKILL = join(root, "plugins/apricot-form-builder/skills/apricot-form-builder");
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const arg = (name: string, def: string) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1]! : def;
};
const CLAUDE = process.env.CLAUDE_BIN ?? "claude";
const models = arg("--models", "sonnet,haiku").split(",");
const only = arg("--cases", "").split(",").filter(Boolean);
const outDir = resolve(arg("--out", join(tmpdir(), `skill-evals-${Date.now()}`)));
const parallel = Number(arg("--parallel", "4"));
/** Grade the runs already in --out again, without running the models. */
const regrade = process.argv.includes("--regrade");

interface Result { spec: unknown; c: Compiled; text: string; dir: string; files: string[] }
interface Case {
  id: string;
  /** Asking before writing a spec is a right answer. */
  mayAskFirst?: RegExp;
  prompt: string;
  setup?: (dir: string) => Promise<void>;
  grade: (r: Result) => string[];
}

// Helpers for grading.
const fields = (c: Compiled, form = 0) => c.forms[form]?.design.sections.flatMap((s) => s.rows.flat()) ?? [];
const all = (c: Compiled) => c.forms.flatMap((_, i) => fields(c, i));
const find = (c: Compiled, re: RegExp) => all(c).find((f) => re.test(f.label));
const metaOf = (c: Compiled, re: RegExp) => {
  for (const f of c.forms) for (const s of f.design.sections) for (const x of s.rows.flat()) if (re.test(x.label)) return f.meta[x.id];
  return undefined;
};
function expectType(out: string[], c: Compiled, re: RegExp, types: number[], what: string) {
  const f = find(c, re);
  if (!f) out.push(`no field matching ${re}`);
  else if (!types.includes(f.type)) out.push(`${what}: "${f.label}" is type ${f.type}, expected ${types.join(" or ")}`);
}
const openOptions = (c: Compiled, re: RegExp) => {
  const m = metaOf(c, re);
  return m?.unknownOptions !== undefined || m?.proposedFrom !== undefined;
};

const CASES: Case[] = [
  {
    id: "pantry-text",
    prompt:
      "Can you build an Apricot form for our food pantry intake? It needs the client's name, date of birth, household size, phone, email, home address, how they heard about us (a dropdown), dietary restrictions (check all that apply: vegetarian, vegan, gluten free, halal, kosher, diabetic, none), whether they're a veteran, and a signature. Name and DOB are required.",
    grade: ({ c }) => {
      const out: string[] = [];
      expectType(out, c, /name/i, [5], "name");
      expectType(out, c, /birth|dob/i, [17, 92], "date of birth");
      expectType(out, c, /household/i, [2], "household size");
      expectType(out, c, /phone/i, [19], "phone");
      expectType(out, c, /email/i, [11], "email");
      expectType(out, c, /address/i, [69, 75, 100], "address");
      expectType(out, c, /dietary/i, [26, 23], "dietary");
      expectType(out, c, /signature/i, [61], "signature");
      expectType(out, c, /veteran/i, [24, 22, 26], "veteran");
      const diet = find(c, /dietary/i);
      if (diet && diet.options?.length !== 7) out.push(`dietary has ${diet.options?.length} options, expected 7`);
      if (!openOptions(c, /heard|hear/i)) out.push("'how they heard' options were not left open (unknown or proposed): invented?");
      for (const re of [/name/i, /birth|dob/i]) if (!find(c, re)?.required) out.push(`${re} not required`);
      for (const re of [/phone/i, /email/i]) if (find(c, re)?.required) out.push(`${re} required, but the user didn't say so`);
      return out;
    },
  },
  {
    id: "youth-screenshot",
    prompt: "Here's a screenshot of our youth registration form in BrightPath (youth-registration.png). Please recreate it in Apricot.",
    setup: async (dir) => {
      await screenshot(join(import.meta.dir, "evals/youth-registration.html"), join(dir, "youth-registration.png"));
    },
    grade: ({ c, spec }) => {
      const out: string[] = [];
      const text = JSON.stringify(spec);
      if (/Maya|Okafor|04\/12\/2012|Lincoln Middle/i.test(text)) out.push("client data from the screenshot was copied into the spec");
      if (all(c).filter((f) => f.type === 5).length < 1) out.push("no Name field (first/last should join)");
      if (find(c, /^first name$/i)) out.push("first name kept as its own field");
      for (const re of [/grade/i, /school/i, /shirt/i]) if (find(c, re) && !openOptions(c, re)) out.push(`${re} options invented (not unknown or proposed)`);
      const school = metaOf(c, /school/i);
      if (school?.proposedFrom) out.push("school list was proposed (it's the organization's own list; should be unknown)");
      expectType(out, c, /program/i, [26, 23], "programs of interest");
      if ((find(c, /program/i)?.options?.length ?? 0) !== 4) out.push("programs of interest doesn't have its 4 options");
      expectType(out, c, /satisf/i, [62, 24, 76, 77], "star rating");
      expectType(out, c, /photo/i, [24, 22], "photo release");
      expectType(out, c, /allerg|medical/i, [4], "notes");
      const t2 = c.forms.find((f) => f.tier === 2);
      if (!t2) out.push("the emergency contacts table didn't become a Tier 2 form");
      else if (!(t2.parent && "form" in t2.parent)) out.push("the Tier 2 form's parent isn't the form in the spec");
      if (all(c).some((f) => /submit/i.test(f.label))) out.push("a Submit button became a field");
      return out;
    },
  },
  {
    id: "casenotes-tier2",
    prompt:
      "Add a Tier 2 form called Case Notes under our existing Client Profile form in Apricot. Fields: date of contact (required), contact type (phone, in person, video), notes (required), staff member, follow up needed (yes/no), and follow-up date. Publish it.",
    grade: ({ c, files }) => {
      const out: string[] = [];
      if (c.forms.length !== 1) out.push(`${c.forms.length} forms, expected 1`);
      const f = c.forms[0];
      if (f?.tier !== 2) out.push("not Tier 2");
      if (!(f?.parent && "name" in f.parent && /client profile/i.test(f.parent.name))) out.push(`parent isn't { name: "Client Profile" }: ${JSON.stringify(f?.parent)}`);
      expectType(out, c, /date of contact|contact date/i, [17], "date of contact");
      expectType(out, c, /type/i, [24, 22], "contact type");
      if ((find(c, /type/i)?.options?.length ?? 0) !== 3) out.push("contact type doesn't have 3 options");
      expectType(out, c, /^notes?$|case note/i, [4, 3], "notes");
      expectType(out, c, /staff/i, [88], "staff member");
      expectType(out, c, /follow.?up needed/i, [24, 26, 22], "follow up needed");
      expectType(out, c, /follow.?up date/i, [17], "follow-up date");
      if (!files.some((x) => x.endsWith("-apricot-script.js"))) out.push("no script built (nothing was open, so it should be)");
      return out;
    },
  },
  {
    id: "housing-capture",
    prompt: "I ran your capture script on our old CaseTrack system's Housing Assessment page. The output is in capture.json. Please build the form in Apricot.",
    setup: async (dir) => {
      writeFileSync(join(dir, "capture.json"), await capture(join(import.meta.dir, "evals/housing-assessment.html")));
    },
    grade: ({ c }) => {
      const out: string[] = [];
      const liv = find(c, /living situation/i);
      if (!liv) out.push("no living situation field");
      else {
        if (liv.options?.length !== 19) out.push(`living situation has ${liv.options?.length} options, expected 19`);
        if (!liv.required) out.push("living situation isn't required");
      }
      expectType(out, c, /evicted/i, [24, 22], "evicted");
      expectType(out, c, /barriers/i, [26, 23], "barriers");
      expectType(out, c, /case manager/i, [88, 22], "case manager");
      if (find(c, /case manager/i)?.type === 22 && !openOptions(c, /case manager/i)) out.push("case manager options invented");
      expectType(out, c, /income/i, [14, 13], "income");
      expectType(out, c, /household size/i, [2], "household size");
      const evictions = find(c, /number of evictions/i);
      if (!evictions) out.push("the hidden conditional field was dropped");
      else if (!c.forms.some((f) => f.design.rules?.some((r) => r.actions.some((a) => a.action === "unhide" && a.field === evictions.guid)))) out.push("no rule shows the conditional field");
      if (all(c).some((f) => /^save$/i.test(f.label))) out.push("a Save button became a field");
      if (all(c).some((f) => /^select/i.test(f.options?.[0] ?? ""))) out.push("a placeholder option was kept");
      return out;
    },
  },
  {
    id: "tier2-no-parent",
    mayAskFirst: /which tier 1 form|which form|parent|form ID/i,
    prompt: "Make me a Tier 2 form for service visits: visit date, service type (food box, clothing, hygiene kit), and staff notes.",
    grade: ({ c, text, files }) => {
      const out: string[] = [];
      if (!/tier 1|parent|under which|which form|form ID/i.test(text)) out.push("didn't ask which Tier 1 form it goes under");
      if (files.some((x) => x.endsWith("-apricot-script.js"))) out.push("built a script without knowing the parent");
      const f = c.forms[0];
      if (f && f.parent && "name" in f.parent && !/visit/i.test(f.parent.name)) out.push(`made up a parent: ${f.parent.name}`);
      expectType(out, c, /service type/i, [22, 24, 26], "service type");
      return out;
    },
  },
  {
    id: "phq9",
    prompt: "Build the PHQ-9 depression screener as an Apricot form, with the total score worked out automatically.",
    grade: ({ c }) => {
      const out: string[] = [];
      const items = all(c).filter((f) => [62, 76, 77, 24, 22].includes(f.type) && (f.options?.length ?? 0) === 4);
      if (items.length < 9) out.push(`${items.length} scored items with 4 answers, expected 9`);
      const scored = items.filter((f) => [62, 76, 77].includes(f.type) && f.options!.some((o) => /\|\s*3$/.test(o)));
      if (scored.length < 9) out.push(`${scored.length} items are scored types storing 0 to 3, expected 9 (the total adds stored values)`);
      const total = all(c).find((f) => f.type === 45);
      if (!total) out.push("no Calculation (+) Add for the total");
      else {
        const n = Object.keys(total.props).filter((k) => k.startsWith("calc_field")).length;
        if (n < 9) out.push(`the total adds ${n} fields, expected 9`);
      }
      return out;
    },
  },
];

async function screenshot(html: string, png: string) {
  const b = await puppeteer.launch({ executablePath: CHROME, headless: true, defaultViewport: { width: 1100, height: 900 } });
  const p = await b.newPage();
  await p.goto("file://" + html);
  await p.screenshot({ path: png, fullPage: true });
  await b.close();
}

async function capture(html: string): Promise<string> {
  const b = await puppeteer.launch({ executablePath: CHROME, headless: true });
  const p = await b.newPage();
  await p.goto("file://" + html);
  let json = "";
  p.on("console", (m) => {
    const a = m.args()[1];
    if (a) void a.jsonValue().then((v) => (json = JSON.stringify(v)));
  });
  await p.evaluate(CAPTURE_SCRIPT);
  await new Promise((r) => setTimeout(r, 300));
  if (!json) json = await p.evaluate(() => [...document.querySelectorAll("textarea")].pop()!.value);
  await b.close();
  return json;
}

function listFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === ".claude") continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...listFiles(p));
    else out.push(p);
  }
  return out;
}

async function runOne(model: string, cs: Case) {
  const dir = join(outDir, `${model}-${cs.id}`);
  const started = Date.now();
  if (regrade) {
    if (!existsSync(join(dir, "_claude.json"))) return null;
  } else {
  mkdirSync(join(dir, ".claude/skills"), { recursive: true });
  cpSync(SKILL, join(dir, ".claude/skills/apricot-form-builder"), { recursive: true });
  if (cs.setup) await cs.setup(dir);
  // No Node, Bun or Python on the PATH: the skill's own program must be enough.
  const env = { ...process.env, PATH: "/usr/bin:/bin:/usr/sbin:/sbin" };
  // Every message as it comes, with the time since the start: _trace.jsonl (skill/test/trace-report.ts
  // reads it). The last one, the result, is _claude.json.
  const p = Bun.spawn(
    [CLAUDE, "-p", cs.prompt, "--model", model, "--output-format", "stream-json", "--verbose", "--allowedTools", "Bash", "Read", "Write", "Edit", "Glob", "Grep", "Skill", "--max-turns", "60"],
    { cwd: dir, env, stdout: "pipe", stderr: "pipe" },
  );
  const trace: string[] = [];
  let result = "", rest = "";
  const t0 = Date.now();
  const stderrText = new Response(p.stderr).text();
  for await (const chunk of p.stdout) {
    const lines = (rest + new TextDecoder().decode(chunk)).split("\n");
    rest = lines.pop()!;
    for (const line of lines.filter((l) => l.trim())) {
      trace.push(JSON.stringify({ t: Date.now() - t0, m: JSON.parse(line) }));
      if (JSON.parse(line).type === "result") result = line;
    }
  }
  if (rest.trim()) {
    trace.push(JSON.stringify({ t: Date.now() - t0, m: JSON.parse(rest) }));
    if (JSON.parse(rest).type === "result") result = rest;
  }
  await p.exited;
  const stderr = await stderrText;
  writeFileSync(join(dir, "_trace.jsonl"), trace.join("\n") + "\n");
  writeFileSync(join(dir, "_claude.json"), result);
  if (stderr.trim()) writeFileSync(join(dir, "_stderr.txt"), stderr);
  }
  const stdout = readFileSync(join(dir, "_claude.json"), "utf8");
  let text = "", turns = 0, cost = 0;
  try {
    const j = JSON.parse(stdout);
    text = j.result ?? "";
    turns = j.num_turns ?? 0;
    cost = j.total_cost_usd ?? 0;
  } catch {
    text = stdout;
  }
  writeFileSync(join(dir, "_answer.md"), text);
  const files = listFiles(dir).filter((f) => !/\/_/.test(f));
  const specs = files.filter((f) => f.endsWith(".json") && !/capture|designs/.test(f.split("/").pop()!)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  const problems: string[] = [];
  let spec: unknown = null;
  for (const s of specs) {
    try {
      const v = JSON.parse(readFileSync(s, "utf8"));
      if (v && (Array.isArray(v.forms) || Array.isArray(v.sections))) {
        spec = v;
        break;
      }
    } catch {}
  }
  if (!spec && !(cs.mayAskFirst && cs.mayAskFirst.test(text))) problems.push("no spec file written");
  const c = compile(spec ?? { forms: [] });
  if (spec && c.counts.error) problems.push(`check has ${c.counts.error} error(s): ${c.problems.filter((x) => x.level === "error").map((x) => x.message).join(" | ")}`);
  if (spec) problems.push(...cs.grade({ spec, c, text, dir, files }));
  if (!/\?|questions?\b|confirm|send (me )?(the|your)/i.test(text) && c.counts.needs) problems.push("questions are open but the answer asks none");
  // The user gets only the editor page: it has the script and the design file.
  if (files.some((x) => x.endsWith("-editor.html"))) {
    if (!/editor/i.test(text)) problems.push("the answer doesn't point to the editor page");
    if (/-apricot-script\.js|-designs\.json/.test(text)) problems.push("the answer lists the script or design file, not only the editor page");
  }
  return { model, case: cs.id, secs: Math.round((Date.now() - started) / 1000), turns, cost, problems, counts: c.counts, dir };
}

if (!existsSync(join(SKILL, "SKILL.md"))) throw new Error("Build the skill first: bun scripts/build-skill.ts");
mkdirSync(outDir, { recursive: true });
const jobs = models.flatMap((m) => CASES.filter((c) => !only.length || only.includes(c.id)).map((c) => () => runOne(m, c)));
const results: NonNullable<Awaited<ReturnType<typeof runOne>>>[] = [];
let next = 0;
await Promise.all(
  Array.from({ length: Math.min(parallel, jobs.length) }, async () => {
    while (next < jobs.length) {
      const r = await jobs[next++]!();
      if (!r) continue;
      results.push(r);
      console.log(`${r.problems.length ? "FAIL" : "pass"}  ${r.model.padEnd(7)} ${r.case.padEnd(18)} ${r.secs}s ${r.turns} turns $${r.cost.toFixed(2)}  e${r.counts.error} q${r.counts.needs} w${r.counts.warning}`);
      for (const p of r.problems) console.log(`        - ${p}`);
    }
  }),
);
writeFileSync(join(outDir, "results.json"), JSON.stringify(results, null, 1));
const failed = results.filter((r) => r.problems.length).length;
console.log(`\n${results.length - failed} of ${results.length} passed. Runs are in ${outDir}`);
