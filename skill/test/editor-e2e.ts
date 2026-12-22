// Drives the editor page in Chrome: answers its questions, drags a field, copies and downloads the script
// and the design file, copies by hand when the clipboard is blocked, and runs the script against the fake
// Form Designer.   bun skill/test/editor-e2e.ts
import puppeteer from "puppeteer-core";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "fs";
import { join } from "path";
import { tmpdir } from "os";
import { EXAMPLES } from "../examples";
import { startFake } from "./fake-designer";

const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const tpl = readFileSync(join(import.meta.dir, "../../plugins/apricot-form-builder/skills/apricot-form-builder/assets/editor.html"), "utf8");
const dir = mkdtempSync(join(tmpdir(), "editor-"));
const file = join(dir, "editor.html");
writeFileSync(file, tpl.replace("/*__SPEC__*/null", JSON.stringify(EXAMPLES.tier1)));
let failures = 0;
const ok = (c: unknown, what: string) => { console.log(`${c ? "  ok  " : "  FAIL"} ${what}`); if (!c) failures++; };

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, defaultViewport: { width: 1400, height: 1000 }, args: ["--host-resolver-rules=MAP fake.socialsolutions.com 127.0.0.1"] });
const page = await browser.newPage();
const errors: string[] = [];
page.on("pageerror", (e) => errors.push(String(e)));
await page.goto("file://" + file);
await page.evaluate(() => { (window as any).__copied = ""; navigator.clipboard.writeText = async (t: string) => { (window as any).__copied = t; }; });
const text = () => page.evaluate(() => document.body.innerText);
const clickCard = (label: string) => page.evaluate((l) => ([...document.querySelectorAll(".card")].find((c) => (c as HTMLElement).innerText.split("\n")[0]!.replace("*", "") === l) as HTMLElement).click(), label);
const clickButton = async (label: string) => { await page.evaluate((l) => ([...document.querySelectorAll("button")].find((b) => b.innerText.trim() === l) as HTMLButtonElement).click(), label); await new Promise((r) => setTimeout(r, 100)); };
const rowLabels = (row: number) => page.evaluate((r) => [...document.querySelectorAll(".section")[0]!.querySelectorAll(".row")[r]!.querySelectorAll(".card .label")].map((x) => (x as HTMLElement).innerText.replace("*", "")), row);

const panelLabel = () => page.evaluate(() => (document.querySelector(".panel input") as HTMLInputElement | null)?.value ?? null);
const press = async (key: "Escape") => { await page.keyboard.press(key); await new Promise((r) => setTimeout(r, 50)); };
ok(/2 questions/.test(await text()), "the page shows 2 questions");
ok(!(await page.$(".panel")), "the settings panel starts closed");
await clickButton("Get the script");
ok(await page.evaluate(() => ([...document.querySelectorAll(".dialog button")].find((b) => (b as HTMLElement).innerText === "Copy the script") as HTMLButtonElement).disabled), "Copy the script waits for the answers");
await press("Escape");
ok(!(await page.$(".dialog")), "Esc closes the script dialog");

// The questions walk: each answer moves on to the next question.
await page.evaluate(() => (document.querySelector("button.pill.amber") as HTMLElement).click());
ok(/Question 1 of 2/.test(await text()), "the walk starts at question 1 of 2");
ok((await panelLabel()) === "Preferred Language", `the walk opens the field with the question (${await panelLabel()})`);
ok(/Type them in the field's settings/.test(await text()) && !/Ask the user|the spec|"options"/.test(await text()), "questions are worded for people, not for Claude");
await page.type(".opts-edit textarea", "English\nSpanish\nVietnamese");
await clickButton("Use these options");
ok(/Question 1 of 1/.test(await text()) && (await panelLabel()) === "State of Residence", `after an answer the walk shows the next question (${await panelLabel()})`);
await clickButton("Use these options");
ok(!(await page.$(".walk")), "the walk ends when every question is answered");
ok(/Ready/.test(await text()) && !/question/.test((await text()).split("\n").slice(0, 6).join(" ")), "after the answers the page says Ready");
await press("Escape");
ok(!(await page.$(".panel")), "Esc closes the settings panel");

// Drag Email to the left of Phone.
await page.setDragInterception(true);
const cards = await page.$$(".card");
const phone = (await Promise.all(cards.map(async (c) => [c, await c.evaluate((e) => (e as HTMLElement).innerText.startsWith("Phone"))] as const))).find(([, y]) => y)![0];
const email = (await Promise.all(cards.map(async (c) => [c, await c.evaluate((e) => (e as HTMLElement).innerText.startsWith("Email"))] as const))).find(([, y]) => y)![0];
const box = (await phone.boundingBox())!;
await email.dragAndDrop(phone, { offset: { x: 5, y: box.height / 2 } } as never).catch(async () => {
  // Older puppeteer: drop at the element's left edge.
  await email.drag({ x: box.x + 5, y: box.y + box.height / 2 });
  await phone.drop(email);
});
ok(JSON.stringify(await rowLabels(1)) === JSON.stringify(["Email", "Phone"]), `Email moved before Phone (${await rowLabels(1)})`);

// A field moved onto its own row.
const gap = (await page.$$(".gap.last"))[0]!;
const addr = (await Promise.all((await page.$$(".card")).map(async (c) => [c, await c.evaluate((e) => (e as HTMLElement).innerText.startsWith("Client Name"))] as const))).find(([, y]) => y)![0];
await addr.dragAndDrop(gap).catch(() => {});
const lastRow = await page.evaluate(() => { const rows = document.querySelectorAll(".section")[0]!.querySelectorAll(".row"); return (rows[rows.length - 1] as HTMLElement).innerText.split("\n")[0]; });
ok(/Client Name/.test(lastRow ?? ""), `Client Name moved to a new last row (${lastRow})`);

await clickButton("Get the script");
await clickButton("Copy the script");
const script: string = await page.evaluate(() => (window as any).__copied);
ok(script.startsWith("// Apricot form builder"), "the script is copied");
await press("Escape");
await page.click("button[aria-label=More]");
await clickButton("Copy the spec for Claude");
const spec = JSON.parse(await page.evaluate(() => (window as any).__copied));
ok(JSON.stringify(spec.forms[0].sections[0].rows[3][0].options) === JSON.stringify(["English", "Spanish", "Vietnamese"]), "the spec for Claude has the answered options");

// Downloads: the script and the design file for the Admin Toolkit come from the page, with the changes made in it.
const downloads = join(dir, "downloads");
const cdp = await page.createCDPSession();
await cdp.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: downloads });
const waitFile = async (name: string) => {
  for (let i = 0; i < 50 && !existsSync(join(downloads, name)); i++) await new Promise((r) => setTimeout(r, 100));
  return existsSync(join(downloads, name)) ? readFileSync(join(downloads, name), "utf8") : "";
};
await clickButton("Get the script");
await clickButton("Download the script as a file");
ok((await waitFile("client-intake-apricot-script.js")) === script, "Download the script gives the same script as Copy");
await press("Escape");
await page.click("button[aria-label=More]");
await clickButton("Download the design file for the Admin Toolkit");
const designs = JSON.parse((await waitFile("client-intake-designs.json")) || "{}");
ok(designs.tool === "apricot-form-builder" && designs.designs?.[0]?.name === "Client Intake", "the design file downloads, for the Admin Toolkit");
ok(JSON.stringify(designs).includes("Vietnamese"), "the design file has the answers given in the page");

// When the page can't copy (the clipboard is blocked), it shows the text selected, to copy by hand.
const answered = join(dir, "answered.html");
writeFileSync(answered, tpl.replace("/*__SPEC__*/null", JSON.stringify(spec)));
const blocked = await browser.newPage();
blocked.on("pageerror", (e) => errors.push(String(e)));
await blocked.evaluateOnNewDocument(() => {
  Object.defineProperty(navigator, "clipboard", { value: { writeText: () => Promise.reject(new Error("blocked")) } });
  document.execCommand = () => false;
});
await blocked.goto("file://" + answered);
const bClick = async (label: string) => { await blocked.evaluate((l) => ([...document.querySelectorAll("button")].find((b) => b.innerText.trim() === l) as HTMLButtonElement).click(), label); await new Promise((r) => setTimeout(r, 150)); };
await bClick("Get the script");
await bClick("Copy the script");
const shown = await blocked.evaluate(() => { const t = document.querySelector(".dialog .manual textarea") as HTMLTextAreaElement | null; return t ? { value: t.value, selected: t.selectionEnd - t.selectionStart, focused: document.activeElement === t } : null; });
// Each page makes new GUIDs, so compare the scripts without them.
const noGuids = (t: string) => t.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "GUID");
ok(!!shown && noGuids(shown.value) === noGuids(script) && shown.selected === script.length && shown.focused, "copy blocked: the script is shown, all selected, to copy by hand");
ok(/isn't allowed to copy/.test(await blocked.evaluate(() => document.body.innerText)), "copy blocked: the page says how to copy it");
await blocked.keyboard.press("Escape");
await new Promise((r) => setTimeout(r, 100));
await blocked.click("button[aria-label=More]");
await bClick("Copy the spec for Claude");
const specShown = await blocked.evaluate(() => (document.querySelector("#spec-title")?.closest(".dialog")?.querySelector("textarea") as HTMLTextAreaElement | null)?.value ?? "");
ok(specShown.includes("Vietnamese"), "copy blocked: the spec for Claude is shown to copy by hand");
await blocked.close();

// In a locked-down frame like claude.ai's artifact panel, Copy the script either copies or shows the script.
const host = join(dir, "host.html");
writeFileSync(host, `<!doctype html><iframe sandbox="allow-scripts" src="answered.html" style="width:1200px;height:900px"></iframe>`);
const framed = await browser.newPage();
await framed.goto("file://" + host);
await new Promise((r) => setTimeout(r, 800));
const frame = framed.frames().find((f) => f !== framed.mainFrame())!;
const fClick = async (label: string) => { await frame.evaluate((l) => ([...document.querySelectorAll("button")].find((b) => b.innerText.trim() === l) as HTMLButtonElement).click(), label); await new Promise((r) => setTimeout(r, 300)); };
await fClick("Get the script");
await fClick("Copy the script");
const outcome = await frame.evaluate(() => (document.querySelector(".manual textarea") ? "shown" : /Copied/.test(document.body.innerText) ? "copied" : "nothing"));
ok(outcome !== "nothing", `in a sandboxed frame, Copy the script works or shows the script (${outcome})`);
await framed.close();

// Screen sizes: beside the form when wide, over it at half screen, a sheet from the bottom on a phone.
// A six-field row wraps, marked as one row, only when it doesn't fit.
const wide = structuredClone(EXAMPLES.tier1) as any;
wide.forms[0].sections[0].rows.splice(1, 0, ["Street", "City", "State", "Zip", "County", "Country"].map((l) => ({ label: l, type: "Text" })));
const file2 = join(dir, "wide.html");
writeFileSync(file2, tpl.replace("/*__SPEC__*/null", JSON.stringify(wide)));
const sizes = await browser.newPage();
sizes.on("pageerror", (e) => errors.push(String(e)));
for (const [w, mode] of [[1400, "beside"], [760, "over"], [420, "sheet"]] as const) {
  await sizes.setViewport({ width: w, height: 900 });
  await sizes.goto("file://" + file2);
  const wrapped = await sizes.evaluate(() => document.querySelectorAll(".row.wrapped").length);
  ok(w === 1400 ? wrapped === 0 : wrapped >= 1, `${w} px: the six-field row ${w === 1400 ? "stays on one line" : "wraps and is marked as one row"} (${wrapped})`);
  const before = await sizes.evaluate(() => document.querySelector(".canvas")!.getBoundingClientRect().width);
  ok(before >= w - 2, `${w} px: with settings closed the form has the whole width (${Math.round(before)})`);
  await sizes.evaluate(() => (document.querySelector(".card") as HTMLElement).click());
  const g = await sizes.evaluate(() => { const c = document.querySelector(".canvas")!.getBoundingClientRect(); const p = document.querySelector(".panel")!.getBoundingClientRect(); return { canvas: c.width, pLeft: p.left, pTop: p.top, pWidth: p.width, cRight: c.right, cTop: c.top }; });
  const got = g.pWidth >= w - 2 && g.pTop > g.cTop + 50 ? "sheet" : g.canvas >= w - 2 ? "over" : g.cRight <= g.pLeft + 1 ? "beside" : "?";
  ok(got === mode, `${w} px: settings open ${mode} the form (${got})`);
}
// Form logic, under the form: the rules in plain words, badges on what they show, a renamed field followed into
// its rules, a rule built from nothing with the selects (unfinished until it's done), and Delete.
const withRules = JSON.parse(readFileSync(join(import.meta.dir, "parity/specs/rules.json"), "utf8"));
withRules.forms[0].sections[1].fields[1].options = ["Honorable", "General", "Other"];
const file3 = join(dir, "rules.html");
writeFileSync(file3, tpl.replace("/*__SPEC__*/null", JSON.stringify(withRules)));
const rp = await browser.newPage();
rp.on("pageerror", (e) => errors.push(String(e)));
await rp.goto("file://" + file3);
await rp.evaluate(() => { (window as any).__copied = ""; navigator.clipboard.writeText = async (t: string) => { (window as any).__copied = t; }; });
const wait = (ms = 120) => new Promise((r) => setTimeout(r, ms));
const rulesText = () => rp.evaluate(() => [...document.querySelectorAll(".logic .rule")].map((li) => (li as HTMLElement).innerText));
const rpText = () => rp.evaluate(() => document.body.innerText);
const rpClick = async (label: string, scope = "body") => { await rp.evaluate((l, sc) => ([...document.querySelector(sc)!.querySelectorAll("button")].find((b) => b.innerText.trim() === l) as HTMLButtonElement).click(), label, scope); await wait(); };
const choose = async (css: string, i: number, value: string) => { await (await rp.$$(css))[i]!.select(value); await wait(); };
let listed = await rulesText();
ok(listed.length === 6 && /Military details\s+When Veteran Status equals "Yes": show Year Entered Military Service, show Year Separated, show section Military Service\./.test(listed[0]!), `Form logic lists the 6 rules in plain words (${listed[0]})`);
ok(/Form logic \(6\)/.test(await rpText()), "the form's heading links to Form logic (6)");
const badged = await rp.evaluate(() => [...document.querySelectorAll(".card")].filter((c) => c.querySelector(".badge.violet")).map((c) => (c as HTMLElement).innerText.split("\n")[0]));
ok(badged.join() === "Year Entered Military Service,Year Separated,Other Income Source", `cards a rule shows have a badge (${badged.join()})`);
ok(await rp.evaluate(() => [...document.querySelectorAll(".sechead")].filter((s) => s.querySelector(".badge.violet")).map((s) => (s.querySelector("input") as HTMLInputElement).value).join() === "Military Service"), "a section a rule shows has a badge");
await rp.evaluate(() => ([...document.querySelectorAll(".card")].find((c) => (c as HTMLElement).innerText.startsWith("Monthly Income")) as HTMLElement).click());
await wait();
ok(/In form logic: Big household or low income\./.test(await rp.evaluate(() => (document.querySelector(".panel") as HTMLElement).innerText)), "a field's settings name the rules that use it");
await rp.evaluate(() => ([...document.querySelectorAll(".card")].find((c) => (c as HTMLElement).innerText.startsWith("Veteran Status")) as HTMLElement).click());
await wait();
const input = await rp.$(".panel input");
await input!.evaluate((el) => (el as HTMLInputElement).select());
await input!.type("Veteran");
await rp.keyboard.press("Escape");
await wait();
listed = await rulesText();
ok(/When Veteran equals "Yes"/.test(listed[0]!) && !/Veteran Status/.test(listed.join(" ")), `a renamed field is renamed in its rules (${listed[0]})`);
ok(await rp.evaluate(() => !document.querySelector(".pill.red")), "the renamed spec has no errors");

// A new rule is unfinished, and holds up the script, until its rows are filled in.
await rpClick("Add a rule", ".logic");
ok(await rp.$(".ruleedit") !== null, "Add a rule opens the new rule");
ok(await rp.evaluate(() => !!document.querySelector(".pill.red") && !document.querySelector(".pill.green")), "an unfinished rule holds up the script");
ok(/doesn't say which field it tests/i.test(await rp.evaluate(() => (document.querySelector(".ruleedit") as HTMLElement).innerText)), "the rule says what's missing");
const nameBox = await rp.$(".ruleedit input");
await nameBox!.evaluate((el) => (el as HTMLInputElement).select());
await nameBox!.type("Navy or big household");
await choose(".ruleedit .cond select", 0, "Branch");
await choose(".ruleedit .cond select.test", 0, "equals");
await choose(".ruleedit .cond select", 2, "Navy");
await rpClick("Add a condition", ".ruleedit");
await choose(".ruleedit .cond select", 3, "Household Size");
await choose(".ruleedit .cond select.test", 1, "at least");
await (await rp.$$(".ruleedit .cond input"))[0]!.type("6");
await rpClick("Any of these", ".ruleedit");
await choose(".ruleedit .act select", 0, "require");
await choose(".ruleedit .act select", 1, "f:Discharge Status");
await rpClick("Add an action", ".ruleedit");
await choose(".ruleedit .act select", 3, "s:Follow-up");
await choose(".ruleedit .act select", 2, "expand");
ok(await rp.evaluate(() => !document.querySelector(".ruleproblems")), "the finished rule has nothing missing");
await rpClick("Done", ".ruleedit");
listed = await rulesText();
ok(listed.length === 7 && /Navy or big household\s+When Branch equals "Navy" or Household Size at least 6: require Discharge Status, expand section Follow-up\./.test(listed[6]!), `the built rule reads right (${listed[6]})`);
ok(await rp.evaluate(() => !!document.querySelector(".pill.green")), "with the rule finished the page is Ready again");
await rp.evaluate(() => ([...document.querySelectorAll("button")].find((b) => b.innerText === "⋯") as HTMLButtonElement).click());
await rpClick("Copy the spec for Claude", ".menulist");
const copiedSpec = JSON.parse(await rp.evaluate(() => (window as any).__copied));
const built = copiedSpec.forms[0].rules.at(-1);
ok(JSON.stringify(built) === JSON.stringify({ name: "Navy or big household", when: [{ field: "Branch", op: "equals", value: "Navy" }, { field: "Household Size", op: "at least", value: 6 }], then: [{ action: "require", field: "Discharge Status" }, { action: "expand", section: "Follow-up" }], match: "any" }), `the spec has the rule in Claude's words (${JSON.stringify(built)})`);

// Editing an existing rule: a changed test keeps a value that still fits.
await rp.evaluate(() => ([...document.querySelectorAll(".logic .rule")][0] as HTMLElement).click());
await wait();
await choose(".ruleedit .cond select.test", 0, "not equals");
ok(await rp.evaluate(() => (document.querySelectorAll(".ruleedit .cond select")[2] as HTMLSelectElement).value) === "Yes", "a changed test keeps the value");
await rpClick("Done", ".ruleedit");
ok(/When Veteran not equals "Yes"/.test((await rulesText())[0]!), "an edited rule reads right");

// A rule problem in the questions walk opens the rule.
await rpClick("Add a rule", ".logic");
await rpClick("Done", ".ruleedit");
ok(/Not finished:/.test((await rulesText())[7]!), "an unfinished rule says so in the list");
await rp.evaluate(() => (document.querySelector(".pill.red") as HTMLElement).click());
await wait();
ok(await rp.$(".ruleedit") !== null && /Finish or delete the rule under Form logic/.test(await rpText()), "the walk opens the unfinished rule");
await rpClick("Delete the rule", ".ruleedit");
await rpClick("Done", ".walk").catch(() => {});
await rp.evaluate(() => ([...document.querySelectorAll(".logic .rule")][0]!.querySelectorAll("button")[1] as HTMLButtonElement).click());
await wait();
listed = await rulesText();
ok(listed.length === 6 && !/Military details/.test(listed.join(" ")), `Delete removes the rule (${listed.length} left)`);

// Preview: the form as people fill it in, with its rules working.
const labels = () => rp.evaluate(() => [...document.querySelectorAll(".afp-lab")].map((l) => (l as HTMLElement).innerText.trim()));
await rpClick("Preview");
ok(!!(await rp.$(".afp")) && !(await rp.$(".card")) && !(await rp.$(".panel")), "Preview shows the form in place of the canvas");
ok((await labels()).includes("Client Name*") && !(await labels()).some((l) => l.startsWith("Other Income Source")), "a field a rule shows starts hidden in the preview");
await rp.evaluate(() => ([...document.querySelectorAll(".afp-opt")].find((l) => (l as HTMLElement).innerText.trim() === "Other")!.querySelector("input") as HTMLInputElement).click());
await wait();
ok((await labels()).includes("Other Income Source*"), `ticking Other shows Other Income Source, required (${(await labels()).join(", ")})`);
await rpClick("Test record creation");
ok(/fields need attention/.test(await rp.evaluate(() => document.querySelector(".afp-result")?.textContent ?? "")) && (await rp.$$(".afp-msg")).length >= 2, "Test record creation lists the empty required fields");
await rpClick("Clear form preview");
ok(!(await labels()).some((l) => l.startsWith("Other Income Source")) && !(await rp.$(".afp-result")), "Clear form preview empties the preview");
await rpClick("Design");
ok(!!(await rp.$(".card")) && !(await rp.$(".afp")), "Design brings the canvas back");
await rp.close();
// Renaming a Tier 1 form keeps its Tier 2 forms under it, even through an empty name box.
const file4 = join(dir, "both.html");
writeFileSync(file4, tpl.replace("/*__SPEC__*/null", JSON.stringify(EXAMPLES.both)));
const bp = await browser.newPage();
bp.on("pageerror", (e) => errors.push(String(e)));
await bp.goto("file://" + file4);
await bp.evaluate(() => { (window as any).__copied = ""; navigator.clipboard.writeText = async (t: string) => { (window as any).__copied = t; }; });
await bp.evaluate(() => ([...document.querySelectorAll(".formhead button")].find((b) => (b as HTMLElement).innerText === "Form settings") as HTMLElement).click());
await wait();
ok(/Household Member is a Tier 2 form under this one/.test(await bp.evaluate(() => (document.querySelector(".panel") as HTMLElement).innerText)), "a Tier 1 form's settings name the Tier 2 form under it");
const formName = (await bp.$$(".panel input"))[0]!;
await formName.focus();
await formName.evaluate((el) => (el as HTMLInputElement).select());
await bp.keyboard.press("Backspace");
await bp.keyboard.type("Family Intake");
await bp.keyboard.press("Tab");
await bp.click("button[aria-label=More]");
await bp.evaluate(() => ([...document.querySelectorAll("button")].find((b) => b.innerText.trim() === "Copy the spec for Claude") as HTMLElement).click());
await wait();
const renamed = JSON.parse(await bp.evaluate(() => (window as any).__copied));
ok(renamed.forms[0].name === "Family Intake" && renamed.forms[1].parent === "Family Intake", `the Tier 2 form follows the rename (parent ${JSON.stringify(renamed.forms[1].parent)})`);
await bp.close();
ok(errors.length === 0, `no page errors ${errors.join("; ")}`);

// The copied script works.
const fake = startFake();
const tab = await browser.newPage();
tab.on("dialog", (d) => d.accept());
await tab.goto(`http://fake.socialsolutions.com:${fake.port}/`);
await tab.evaluate(script);
const made = fake.forms.find((f) => f.name === "Client Intake");
ok(!!made && fake.errors.length === 0, `the copied script creates the form ${fake.errors.join("; ")}`);
const first = made?.formData.sections[0].fields.map((f: any) => `${f.label}@${f.sort_order}`);
ok(first?.includes("Email@1.00") && first.includes("Phone@1.01"), `the form has the dragged layout (${first?.join(", ")})`);
fake.stop();
await browser.close();
console.log(failures ? `\n${failures} check(s) failed.` : "\nAll checks passed.");
process.exit(failures ? 1 : 0);
