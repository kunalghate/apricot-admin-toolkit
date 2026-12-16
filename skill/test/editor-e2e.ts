// Drives the editor page in Chrome: answers its questions, drags a field, copies the script, and runs that
// script against the fake Form Designer.   bun skill/test/editor-e2e.ts
import puppeteer from "puppeteer-core";
import { mkdtempSync, readFileSync, writeFileSync } from "fs";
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
const clickButton = (label: string) => page.evaluate((l) => ([...document.querySelectorAll("button")].find((b) => b.innerText.trim() === l) as HTMLButtonElement).click(), label);
const rowLabels = (row: number) => page.evaluate((r) => [...document.querySelectorAll(".section")[0]!.querySelectorAll(".row")[r]!.querySelectorAll(".card .label")].map((x) => (x as HTMLElement).innerText.replace("*", "")), row);

ok(/2 questions/.test(await text()), "the page shows 2 questions");
ok(await page.evaluate(() => ([...document.querySelectorAll("button")].find((b) => b.innerText === "Copy the script") as HTMLButtonElement).disabled), "Copy the script waits for the answers");

await clickCard("Preferred Language");
await page.type(".opts-edit textarea", "English\nSpanish\nVietnamese");
await clickButton("Use these options");
await clickCard("State of Residence");
await clickButton("Use these options");
ok(/Ready/.test(await text()) && !/question/.test((await text()).split("\n").slice(0, 6).join(" ")), "after the answers the page says Ready");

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

await clickButton("Copy the script");
const script: string = await page.evaluate(() => (window as any).__copied);
ok(script.startsWith("// Apricot form builder"), "the script is copied");
await clickButton("Copy the spec for Claude");
const spec = JSON.parse(await page.evaluate(() => (window as any).__copied));
ok(JSON.stringify(spec.forms[0].sections[0].rows[3][0].options) === JSON.stringify(["English", "Spanish", "Vietnamese"]), "the spec for Claude has the answered options");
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
