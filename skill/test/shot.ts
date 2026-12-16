import puppeteer from "puppeteer-core";
const file = process.argv[2]!, out = process.argv[3]!;
const b = await puppeteer.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, defaultViewport: { width: 1400, height: 950 } });
const p = await b.newPage();
const errs: string[] = [];
p.on("pageerror", (e) => errs.push(String(e))); p.on("console", (m) => m.type() === "error" && errs.push(m.text()));
await p.goto("file://" + file);
await new Promise((r) => setTimeout(r, 800));
if (process.argv[4]) { await p.evaluate((t) => { const el = [...document.querySelectorAll(".card")].find((c) => (c as HTMLElement).innerText.includes(t)); (el as HTMLElement)?.click(); }, process.argv[4]); await new Promise((r) => setTimeout(r, 300)); }
await p.screenshot({ path: out, fullPage: true });
console.log("errors:", errs.join(" | ") || "none");
await b.close();
