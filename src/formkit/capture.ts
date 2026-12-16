// Reading a form from another web-based system. Staff paste CAPTURE_SCRIPT into the console of a page
// that shows the form; it lists every field with its label, kind, options, rules and position, and copies
// that as JSON. It never reads what's typed or selected in the fields. fromCapture turns the JSON into a
// first spec, which the skill then reviews.
import type { Spec, SpecField, SpecSection } from "./spec";

export interface CapturedField {
  label: string;
  control: "text" | "textarea" | "select" | "radio" | "checkbox" | "file" | "other";
  inputType?: string;
  name?: string;
  required?: boolean;
  multiple?: boolean;
  options?: { label: string; value: string }[];
  maxLength?: number;
  min?: string;
  max?: string;
  step?: string;
  pattern?: string;
  placeholder?: string;
  hiddenNow?: boolean;
  section?: string;
  top?: number;
  left?: number;
}

export interface Capture {
  tool: "apricot-form-builder-capture";
  host?: string;
  title?: string;
  fields: CapturedField[];
  /** Fields whose options load as you type: their lists aren't in the page. */
  notes?: string[];
}

export const CAPTURE_SCRIPT = `// Apricot form builder: reads the form on this page (labels, kinds, options, rules, layout).
// It doesn't read anything typed or selected in the fields, and sends nothing anywhere.
(() => {
const docs = [document];
for (const f of document.querySelectorAll("iframe")) { try { if (f.contentDocument) docs.push(f.contentDocument); } catch (e) {} }
const txt = (n) => (n ? (n.innerText || n.textContent || "") : "").replace(/\\s+/g, " ").trim();
const clean = (s) => String(s || "").replace(/\\s*[:*]\\s*$/, "").replace(/\\s+/g, " ").trim();
const visible = (el) => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length) && getComputedStyle(el).visibility !== "hidden";
const out = [], seenGroups = new Set(), notes = [];
const labelOf = (el, doc) => {
  const by = el.getAttribute("aria-labelledby");
  if (by) { const t = by.split(/\\s+/).map((id) => txt(doc.getElementById(id))).join(" ").trim(); if (t) return t; }
  if (el.getAttribute("aria-label")) return el.getAttribute("aria-label");
  if (el.id) { const l = doc.querySelector('label[for="' + CSS.escape(el.id) + '"]'); if (l && txt(l)) return txt(l); }
  const around = el.closest("label"); if (around && txt(around)) return txt(around);
  const cell = el.closest("td"); if (cell && cell.previousElementSibling && txt(cell.previousElementSibling)) return txt(cell.previousElementSibling);
  for (let p = el.previousElementSibling; p; p = p.previousElementSibling) { const t = txt(p); if (t && t.length < 200) return t; }
  const parentPrev = el.parentElement && el.parentElement.previousElementSibling; if (parentPrev && txt(parentPrev) && txt(parentPrev).length < 200) return txt(parentPrev);
  return el.getAttribute("placeholder") || el.getAttribute("title") || el.name || "";
};
const groupLabel = (el, doc) => {
  const fs = el.closest("fieldset"); if (fs) { const lg = fs.querySelector("legend"); if (lg && txt(lg)) return txt(lg); }
  const rg = el.closest('[role="radiogroup"],[role="group"]'); if (rg) { const t = rg.getAttribute("aria-label") || (rg.getAttribute("aria-labelledby") && txt(doc.getElementById(rg.getAttribute("aria-labelledby")))); if (t) return t; }
  return "";
};
for (const doc of docs) {
  let section = "";
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_ELEMENT);
  for (let el = walker.currentNode; el; el = walker.nextNode()) {
    const tag = el.tagName;
    if (tag === "LEGEND" && el.parentElement) {
      // A legend that labels one question (a radio or checkbox group) isn't a section.
      const qs = new Set([...el.parentElement.querySelectorAll("input,select,textarea")].filter((c) => !["hidden", "submit", "button", "reset", "image"].includes((c.getAttribute("type") || "").toLowerCase())).map((c) => (/^(radio|checkbox)$/i.test(c.getAttribute("type") || "") && c.name ? "g:" + c.name : c)));
      if (qs.size <= 1) continue;
    }
    if (/^H[1-6]$/.test(tag) || tag === "LEGEND" || el.getAttribute("role") === "heading") { const t = txt(el); if (t && t.length < 120 && visible(el)) section = t; continue; }
    if (!/^(INPUT|SELECT|TEXTAREA)$/.test(tag)) continue;
    const type = (el.getAttribute("type") || (tag === "INPUT" ? "text" : tag.toLowerCase())).toLowerCase();
    if (["hidden", "submit", "button", "image", "reset", "search"].includes(type)) continue;
    const r = el.getBoundingClientRect();
    const placed = r.width > 0 || r.height > 0;
    const base = { section, hiddenNow: !visible(el), top: placed ? Math.round(r.top + (doc.defaultView || window).scrollY) : undefined, left: placed ? Math.round(r.left) : undefined };
    const req = el.required || el.getAttribute("aria-required") === "true";
    if (type === "radio" || type === "checkbox") {
      const key = (el.form ? "f" : "") + (el.name || el.id || Math.random());
      const group = el.name ? [...doc.querySelectorAll('input[type="' + type + '"][name="' + CSS.escape(el.name) + '"]')] : [el];
      if (seenGroups.has(key + type)) continue;
      seenGroups.add(key + type);
      const opts = group.map((g) => ({ label: clean(labelOf(g, doc)), value: g.value === "on" ? "" : g.value }));
      const gl = groupLabel(el, doc);
      out.push({ ...base, control: type, name: el.name || undefined, label: clean(group.length > 1 || gl ? gl || (el.closest("tr") && txt(el.closest("tr").firstElementChild)) || el.name : opts[0].label), required: group.some((g) => g.required || g.getAttribute("aria-required") === "true") || undefined, options: opts });
      continue;
    }
    const f = { ...base, control: tag === "SELECT" ? "select" : tag === "TEXTAREA" ? "textarea" : type === "file" ? "file" : "text", inputType: tag === "INPUT" ? type : undefined, name: el.name || undefined, label: clean(labelOf(el, doc)), required: req || undefined };
    if (tag === "SELECT") { f.multiple = el.multiple || undefined; f.options = [...el.options].map((o) => ({ label: txt(o), value: o.value })); if (f.options.length <= 1) notes.push('"' + f.label + '" has ' + f.options.length + " option(s) in the page: its list may load later or as you type."); }
    if (el.maxLength > 0 && el.maxLength < 100000) f.maxLength = el.maxLength;
    for (const a of ["min", "max", "step", "pattern", "placeholder"]) if (el.getAttribute(a)) f[a] = el.getAttribute(a);
    if (el.getAttribute("list")) { const dl = doc.getElementById(el.getAttribute("list")); if (dl) f.options = [...dl.querySelectorAll("option")].map((o) => ({ label: o.label || o.value, value: o.value })); }
    if (el.getAttribute("role") === "combobox" || el.getAttribute("aria-autocomplete")) notes.push('"' + f.label + '" fills its list as you type, so its options aren\\'t in the page.');
    out.push(f);
  }
}
const result = { tool: "apricot-form-builder-capture", host: location.hostname, title: document.title, fields: out, notes };
const json = JSON.stringify(result);
const box = document.createElement("div");
box.style.cssText = "position:fixed;right:20px;bottom:20px;z-index:2147483647;background:#fff;border:1px solid #d6d3d1;border-radius:14px;box-shadow:0 12px 40px rgba(0,0,0,.25);padding:16px;width:420px;font:14px system-ui;color:#1c1917";
box.innerHTML = "<b>Form read: " + out.length + " fields</b><div style='margin:6px 0 10px;color:#57534e'>Copy this and paste it to Claude. It has the form's labels and options, nothing typed in it.</div>";
const ta = document.createElement("textarea"); ta.value = json; ta.readOnly = true; ta.style.cssText = "width:100%;height:80px;font:11px ui-monospace,monospace";
const b = document.createElement("button"); b.textContent = "Copy"; b.style.cssText = "margin-top:8px;background:#1e1b4b;color:#fff;border:0;border-radius:8px;padding:6px 14px;cursor:pointer";
b.onclick = async () => { ta.select(); try { await navigator.clipboard.writeText(json); } catch (e) { document.execCommand("copy"); } b.textContent = "Copied"; };
const c = document.createElement("button"); c.textContent = "Close"; c.style.cssText = "margin:8px 0 0 8px;background:#f5f5f4;border:0;border-radius:8px;padding:6px 14px;cursor:pointer"; c.onclick = () => box.remove();
box.append(ta, b, c); document.body.append(box);
console.log("[Apricot form builder] " + out.length + " fields read.", result);
})();
`;

const PLACEHOLDER = /^(|-+|--.*--|select( one| an? .*)?|please (select|choose).*|choose( one| an? .*)?|none selected|\(?select\)?|pick( one| an? .*)?)$/i;
/** "Select one…", "-- Choose --", or a first option with no value. */
const isPlaceholder = (o: { label: string; value: string }, i: number, control: string) =>
  PLACEHOLDER.test(o.label.trim().replace(/\s*(\.{2,}|…)$/, "").trim()) || (control === "select" && i === 0 && o.value === "" && /select|choose|pick|^\W*$/i.test(o.label));

function typeFor(f: CapturedField): { type: string; note?: string } {
  const l = `${f.label} ${f.name ?? ""}`.toLowerCase();
  switch (f.control) {
    case "textarea":
      return { type: "Multi-Line" };
    case "select":
      if (!f.multiple && /\b(case ?manager|case ?worker|caseworker|staff|worker|counselor|counsellor|advocate|navigator|assigned to|coordinator)\b/.test(l)) return { type: "User List", note: "A list of staff in the source. In Apricot, a User List picks from the organization's users." };
      return { type: f.multiple ? "Multi-Select Dropdown" : "Dropdown" };
    case "radio":
      return { type: "Radio Button" };
    case "checkbox":
      return { type: "Checkbox" };
    case "file":
      return { type: f.inputType === "file" && /multiple/.test(l) ? "Attach Docs - Multiple" : "Attach Doc" };
  }
  const t = f.inputType ?? "text";
  if (t === "email" || /\be-?mail\b/.test(l)) return { type: "Email" };
  if (t === "tel" || /\b(phone|mobile|cell|telephone)\b/.test(l)) return { type: "Phone" };
  if (t === "date" || /\b(date|dob|birth)\b/.test(l)) return { type: "Date" };
  if (t === "time") return { type: "Time" };
  if (t === "datetime-local") return { type: "Date", note: "The source has date and time in one field. Add a Time field beside it if the time matters." };
  if (t === "url" || /\b(website|url)\b/.test(l)) return { type: "Website" };
  if (/\b(ssn|social security)\b/.test(l)) return { type: "Social Security Number" };
  if (/\b(zip|postal)\b/.test(l)) return { type: "Zip" };
  if (t === "number" || t === "range") {
    if (t === "range") return { type: "Likert Scale", note: `A slider in the source${f.min || f.max ? ` (${f.min ?? "?"} to ${f.max ?? "?"})` : ""}. Apricot has no slider: a Likert Scale or a Numeric field with a minimum and maximum are the closest.` };
    if (/\b(income|amount|cost|fees?|rent|salary|wages?|price|payment|balance|budget|benefits?)\b|\$/.test(l)) return { type: "Currency" };
    return { type: f.step && /\./.test(f.step) ? "Decimal" : "Numeric" };
  }
  return { type: "Text" };
}

/** A first spec from a capture: one Tier 1 form, sections by heading, rows by position on the page. */
export function fromCapture(cap: Capture, formName?: string): Spec {
  const bySection = new Map<string, CapturedField[]>();
  for (const f of cap.fields) {
    if (!f.label && !f.options?.length) continue;
    const k = f.section || "Main";
    bySection.set(k, [...(bySection.get(k) ?? []), f]);
  }
  const sections: SpecSection[] = [];
  for (const [name, list] of bySection) {
    let fields: (SpecField & { _top?: number; _left?: number })[] = list.map((f) => {
      const { type, note } = typeFor(f);
      const unplaced = f.top === undefined || (f.hiddenNow && f.top === 0 && (f.left ?? 0) === 0);
      const sf: SpecField & { _top?: number; _left?: number } = { label: f.label || f.name || "Untitled", type, source: `${f.control}${f.inputType && f.inputType !== "text" ? ` (${f.inputType})` : ""}${f.name ? ` "${f.name}"` : ""}`, _top: unplaced ? undefined : f.top, _left: unplaced ? undefined : f.left };
      if (f.required) sf.required = true;
      const notes = [note, f.hiddenNow ? "Hidden in the source until another answer shows it. Add a form logic rule in Apricot for this." : ""].filter(Boolean);
      if (notes.length) sf.note = notes.join(" ");
      if (["select", "radio", "checkbox"].includes(f.control) && type !== "User List") {
        const opts = (f.options ?? []).filter((o, i) => !isPlaceholder(o, i, f.control));
        if (f.control === "checkbox" && opts.length === 1 && (!opts[0]!.label || opts[0]!.label === f.label)) sf.options = ["Yes"];
        else sf.options = opts.length ? opts.map((o) => o.label || o.value) : "unknown";
      }
      if (f.maxLength && ["Text", "Multi-Line"].includes(type)) sf.charLimit = f.maxLength;
      if ((type === "Numeric" || type === "Decimal") && f.min !== undefined) sf.min = f.min;
      if ((type === "Numeric" || type === "Decimal") && f.max !== undefined) sf.max = f.max;
      if (f.placeholder && ["Text", "Multi-Line", "Numeric", "Decimal", "Currency"].includes(type)) sf.hint = f.placeholder;
      return sf;
    });
    fields = mergeParts(fields);
    // Rows: fields within 12 px of each other's top are side by side, left to right.
    const rows: SpecField[][] = [];
    // Fields with no position (hidden ones) follow the field before them on the page, on a row of their own.
    let prev = 0;
    const keyed = fields.map((f, i) => {
      const own = f._top === undefined;
      const key = own ? prev + 0.001 : f._top!;
      prev = key;
      return { f, i, key, own };
    });
    const sorted = keyed.sort((a, b) => a.key - b.key || (a.f._left ?? 0) - (b.f._left ?? 0) || a.i - b.i);
    let rowTop = Number.NaN;
    for (const { f, own } of sorted) {
      const top = own ? Number.NaN : f._top!;
      const clean = { ...f };
      delete clean._top;
      delete clean._left;
      if (rows.length && Number.isFinite(top) && Math.abs(top - rowTop) <= 12 && rows[rows.length - 1]!.length < 9) rows[rows.length - 1]!.push(clean);
      else {
        rows.push([clean]);
        rowTop = top;
      }
    }
    sections.push({ name, rows });
  }
  return { forms: [{ name: formName || cap.title || "New form", tier: 1, sections }] };
}

/** First/middle/last name fields become one Name field; street/city/state/zip become one Address Lookup. */
function mergeParts<T extends SpecField & { _top?: number; _left?: number }>(fields: T[]): T[] {
  const is = (f: T, re: RegExp) => re.test(f.label.toLowerCase());
  const first = fields.findIndex((f) => is(f, /^(first|given)\s*name\b/));
  const last = fields.findIndex((f) => is(f, /^(last|family|sur)\s*name\b|^surname\b/));
  let out = fields;
  if (first >= 0 && last >= 0) {
    const parts = out.filter((f) => is(f, /^(first|given|middle|last|family|sur)\s*name\b|^surname\b|^middle initial\b/));
    const at = Math.min(...parts.map((p) => out.indexOf(p)));
    const merged = { ...out[at]!, label: "Name", type: "Name", required: parts.some((p) => p.required) || undefined, note: `One Name field for ${parts.map((p) => `"${p.label}"`).join(", ")} in the source. Apricot's Name field has first, middle and last parts.`, source: parts.map((p) => p.source).join(" + ") } as T;
    delete (merged as SpecField).hint;
    delete (merged as SpecField).charLimit;
    out = out.flatMap((f, i) => (i === at ? [merged] : parts.includes(f) ? [] : [f]));
  }
  const city = out.findIndex((f) => is(f, /^city\b|\btown\b/));
  const zip = out.findIndex((f) => is(f, /\b(zip|postal)\b/));
  if (city >= 0 && zip >= 0) {
    const parts = out.filter((f) => is(f, /^(street|address|addr)|address line|^apt|^suite|^unit\b|^city\b|\btown\b|^state\b|\bcounty\b|\b(zip|postal)\b/));
    const at = Math.min(...parts.map((p) => out.indexOf(p)));
    const merged = { ...out[at]!, label: "Address", type: "Address Lookup", required: parts.some((p) => p.required) || undefined, note: `One Address Lookup field for ${parts.map((p) => `"${p.label}"`).join(", ")} in the source.`, source: parts.map((p) => p.source).join(" + ") } as T;
    delete (merged as SpecField).options;
    delete (merged as SpecField).hint;
    delete (merged as SpecField).charLimit;
    out = out.flatMap((f, i) => (i === at ? [merged] : parts.includes(f) ? [] : [f]));
  }
  return out;
}
