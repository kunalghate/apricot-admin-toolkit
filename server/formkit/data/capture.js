// Apricot form builder: reads the form on this page (labels, kinds, options, rules, layout).
// It doesn't read anything typed or selected in the fields, and sends nothing anywhere.
(() => {
const docs = [document];
for (const f of document.querySelectorAll("iframe")) { try { if (f.contentDocument) docs.push(f.contentDocument); } catch (e) {} }
const txt = (n) => (n ? (n.innerText || n.textContent || "") : "").replace(/\s+/g, " ").trim();
const clean = (s) => String(s || "").replace(/\s*[:*]\s*$/, "").replace(/\s+/g, " ").trim();
const visible = (el) => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length) && getComputedStyle(el).visibility !== "hidden";
const out = [], seenGroups = new Set(), notes = [];
const labelOf = (el, doc) => {
  const by = el.getAttribute("aria-labelledby");
  if (by) { const t = by.split(/\s+/).map((id) => txt(doc.getElementById(id))).join(" ").trim(); if (t) return t; }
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
    if (el.getAttribute("role") === "combobox" || el.getAttribute("aria-autocomplete")) notes.push('"' + f.label + '" fills its list as you type, so its options aren\'t in the page.');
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
