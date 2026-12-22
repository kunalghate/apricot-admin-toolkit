// The script that creates the forms of a spec in Apricot. Staff paste it into the console of a tab that's
// signed in to Apricot. It uses the Form Designer's own calls (the same ones as the toolkit's Forms page,
// send.tsx) and needs nothing else: no toolkit, no API key.
//
// What it does, in order:
//   1. Warns if this script already ran in this browser.
//   2. Reads the organization's forms. Stops before anything is created if a new form's name is already taken,
//      or if a form the spec names (Tier 1 forms, Link targets) matches no form or more than one. Then asks for
//      confirmation, naming every form.
//   3. Creates each form (Tier 1 forms first), then reads the published form back and checks every field.
//   4. Shows a panel with the form IDs and a report to copy.
import { creationOrder, type Compiled } from "./compile";
import { definition, type Definition } from "./formdata";
import { COMPARISONS } from "./rules";

/**
 * Where a Tier 2 draft may open: Apricot's URLs take key/value pairs, as the save call's parent_id does.
 * The scripts keep the first draft whose page says it's under the parent. Same list as draftPaths in
 * alpha_forms.go. The toolkit's Forms page (send.tsx) uses this one too.
 */
export const DRAFT_PATHS = [
  "/formdesign/new/state_id/new/parent_id/{parent}",
  "/formdesign/new/parent_id/{parent}/state_id/new",
  "/formdesign/new/state_id/new/tier2/1/parent_id/{parent}",
];

export interface ScriptForm {
  name: string;
  tier: 1 | 2;
  /** Tier 2: its parent. form: position in `forms` of this script. */
  parent?: { form: number } | { id: number } | { name: string };
  def: Pick<Definition, "formData" | "fields">;
  /** Fields whose linked form is found by name: their designer index, type and the name. */
  links: { index: number; type: number; name: string }[];
}

export interface ScriptData {
  /** Changes when the spec changes: a second run of the same script warns first. */
  id: string;
  publish: boolean;
  forms: ScriptForm[];
}

/** The data for the script: the definitions in creation order, parents pointing at positions in that order. */
export function scriptData(c: Compiled, publish: boolean, newGuid?: () => string): ScriptData {
  const order = creationOrder(c.forms);
  const pos = new Map(order.map((fi, i) => [fi, i]));
  const forms = order.map((fi) => {
    const f = c.forms[fi]!;
    const def = definition(f.design, { newGuid, parentId: f.parent && "id" in f.parent ? f.parent.id : 0 });
    const byGuid = new Map(def.fields.map((m) => [m.guid, m]));
    const links: ScriptForm["links"] = [];
    for (const s of f.design.sections)
      for (const r of s.rows)
        for (const d of r) {
          const name = f.meta[d.id]?.linkToName;
          if (name) links.push({ index: byGuid.get(d.guid)!.index, type: d.type, name });
        }
    const parent = f.parent && "form" in f.parent ? { form: pos.get(f.parent.form)! } : f.parent;
    return { name: f.name, tier: f.tier, ...(parent ? { parent } : {}), def: { formData: def.formData, fields: def.fields }, links };
  });
  const id = hash(JSON.stringify(c.forms.map((f) => [f.name, f.tier, f.parent, f.design.sections.map((s) => [s.name, s.rows.map((r) => r.map((d) => [d.label, d.type]))])])));
  return { id, publish, forms };
}

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

/**
 * In-tab helpers both Apricot scripts use (this one and the toolkit's, send.tsx): reading a field's
 * properties panel the way the designer's own JavaScript does (every element whose name starts with
 * special_property: field.js, specialfieldproperty.js), applying the chosen settings with the rules of
 * applyProps in alpha_forms.go, and reading a page's hidden inputs.
 */
export const PANEL_JS = `
const parse = (html) => new DOMParser().parseFromString(html, "text/html");
const kindOf = (el) => {
  const tag = el.tagName.toLowerCase(), t = (el.getAttribute("type") || "").toLowerCase();
  return tag === "select" ? "select" : tag === "textarea" ? "textarea" : ["checkbox", "radio", "hidden", "number", "button", "submit"].includes(t) ? t : "text";
};
const readProps = (panel, index) => {
  const out = [];
  for (const el of parse(panel).querySelectorAll("[name^=special_property]")) {
    const type = el.getAttribute("property"), kind = kindOf(el);
    if (!type || kind === "button" || kind === "submit") continue;
    if (kind === "radio" && !el.checked) continue;
    let value = el.value;
    if (kind === "checkbox") value = ["attach_files", "shared_files"].includes(type) ? (el.checked ? el.value : "") : (el.checked ? 1 : 0);
    out.push({ field_id: String(index), type, value });
  }
  return out;
};
const applyProps = (props, f) => {
  if (f.requireParts) for (const p of props) if (p.type.startsWith("require_")) p.value = ["require_country", "require_neighborhood", "require_line2"].includes(p.type) ? 0 : 1;
  for (const [k, v] of Object.entries(f.props || {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    const hit = props.filter((p) => p.type === k);
    if (hit.length) hit.forEach((p) => (p.value = v));
    else props.push({ field_id: String(f.index), type: k, value: v });
  }
  for (const p of props) if (p.type.startsWith("require_") && (p.value === 1 || p.value === "1")) for (const q of props) if (q.type === "show_" + p.type.slice(8)) q.value = 1;
  return props;
};
const hidden = (h) => {
  const o = {};
  for (const el of parse(h).querySelectorAll('input[type="hidden"][id]')) o[el.id] = el.getAttribute("value") ?? "";
  return o;
};`;

const HELPERS = `
const log = [];
const say = (m) => { log.push(m); console.log("[Apricot form builder]", m); };
${PANEL_JS}
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : ([1e7] + -1e3 + -4e3 + -8e3 + -1e11).replace(/[018]/g, (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16)));
const loose = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
const created = []; // { name, tier, formId, stateId, guid, parentId, missing }

function panel(title, lines, report, tone) {
  const box = document.createElement("div");
  box.style.cssText = "position:fixed;right:20px;bottom:20px;z-index:2147483647;background:#fff;border:1px solid #d6d3d1;border-left:6px solid " + (tone === "red" ? "#b91c1c" : tone === "amber" ? "#b45309" : "#15803d") + ";border-radius:14px;box-shadow:0 12px 40px rgba(0,0,0,.25);padding:16px;width:460px;max-height:70vh;overflow:auto;font:14px system-ui;color:#1c1917";
  const h = document.createElement("div");
  h.style.cssText = "font-weight:600;margin-bottom:8px";
  h.textContent = title;
  box.append(h);
  for (const l of lines) {
    const d = document.createElement("div");
    d.style.cssText = "margin:4px 0;color:#44403c";
    if (l.href) { const a = document.createElement("a"); a.href = l.href; a.target = "_blank"; a.textContent = l.text; a.style.color = "#1e40af"; d.append(a); }
    else d.textContent = l.text || l;
    box.append(d);
  }
  const row = document.createElement("div");
  row.style.cssText = "display:flex;gap:8px;margin-top:12px";
  const btn = (label, dark, fn) => { const b = document.createElement("button"); b.textContent = label; b.style.cssText = "border:0;border-radius:8px;padding:6px 14px;cursor:pointer;" + (dark ? "background:#1e1b4b;color:#fff" : "background:#f5f5f4"); b.onclick = () => fn(b); return b; };
  row.append(btn("Copy the report", true, async (b) => { const t = JSON.stringify(report, null, 1); try { await navigator.clipboard.writeText(t); } catch (e) { const ta = document.createElement("textarea"); ta.value = t; document.body.append(ta); ta.select(); document.execCommand("copy"); ta.remove(); } b.textContent = "Copied"; }));
  row.append(btn("Close", false, () => box.remove()));
  box.append(row);
  document.body.append(box);
}

const report = () => ({ tool: "apricot-form-builder", scriptId: D.id, ranAt: new Date().toISOString(), host: location.host, published: D.publish, forms: created, log });`;

const BODY = `
if (!/socialsolutions\\.com|bonterra/.test(location.hostname)) throw new Error("Open a tab that's signed in to Apricot, then paste this script into that tab's console.");

const runKey = "apricotFormBuilder:" + D.id;
const before = (() => { try { return JSON.parse(localStorage.getItem(runKey) || "null"); } catch (e) { return null; } })();
const list = D.forms.map((f) => "• " + f.name + (f.tier === 2 ? " (Tier 2 under " + (f.parent && "form" in f.parent ? D.forms[f.parent.form].name : f.parent && f.parent.name ? f.parent.name : "form " + (f.parent && f.parent.id)) + ")" : " (Tier 1)") + ", " + f.def.fields.length + " fields").join("\\n");
if (before && !confirm("This script already ran in this browser on " + new Date(before.at).toLocaleString() + (before.formIds && before.formIds.length ? " and created form " + before.formIds.join(", ") : "") + ".\\n\\nRun it again? If a form with the same name is already in Apricot, it stops before creating anything.")) throw new Error("Stopped. Nothing was created.");

// A new draft, and its CSRF token. A Tier 2 draft must say it's under the parent.
async function openDraft(pid) {
  let ended = "";
  for (const path of (pid ? DRAFT_PATHS.map((p) => p.replace("{parent}", String(pid))) : ["/formdesign/new/state_id/new"])) {
    const r = await fetch(path, { credentials: "include" });
    const m = r.url.match(/state_id\\/(\\d+)/);
    if (!m) { ended = r.url; say(path + " -> no draft, ended at " + r.url); continue; }
    const html = await r.text();
    const page = hidden(html);
    if (pid && page.parent_id !== String(pid)) { say(path + " -> draft " + m[1] + " is not under form " + pid + " (parent_id " + page.parent_id + ")"); continue; }
    const token = (html.match(/<meta\\s+name="csrf-token"\\s+content="([^"]+)"/) || [])[1] || document.querySelector('meta[name="csrf-token"]')?.content;
    if (!token) throw new Error("The Form Designer page has no CSRF token. Is this tab signed in?");
    say("Draft " + m[1] + (pid ? " under form " + pid : ""));
    return { st: m[1], page, token };
  }
  if (!pid) throw new Error("Apricot didn't open a new form. Are you signed in? Ended at " + ended);
  throw new Error("Apricot didn't open a Tier 2 draft under form " + pid + ".");
}
async function post(draft, path, body) {
  const r = await fetch(path, { method: "POST", credentials: "include", body, headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8", "X-Requested-With": "XMLHttpRequest", "X-CSRF-Token": draft.token } });
  const x = await r.text();
  say(path + " -> " + r.status + " " + x.replace(/\\s+/g, " ").slice(0, 100));
  if (!r.ok) throw new Error(path + " failed with " + r.status + ".");
  return x;
}
const choicesOf = (panelHtml, property) => [...parse(panelHtml).querySelectorAll('[property="' + property + '"] option')].filter((o) => o.value).map((o) => ({ id: o.value, name: o.textContent.trim() }));

// 2. The organization's forms, from a Link field's list on a draft that's never saved (so no form is made), before
//    anything is created or confirmed. Names the spec uses (Tier 1 forms, Link and Dynamic targets) must match one
//    form, and no new form may have the name of a form already there (case and spaces ignored).
const wanted = { link: new Set(), dynamic: new Set() };
for (const f of D.forms) {
  if (f.parent && f.parent.name) wanted.link.add(f.parent.name);
  for (const l of f.links) (l.type === 38 ? wanted.link : wanted.dynamic).add(l.name);
}
const found = { link: {}, dynamic: {} };
{
  const scratch = await openDraft(0); // never saved, so no form is made
  const problems = [];
  const sameName = (a, b) => String(a).trim().replace(/\\s+/g, " ").toLowerCase() === String(b).trim().replace(/\\s+/g, " ").toLowerCase();
  const lists = { link: choicesOf(await post(scratch, "/formdesign/addfield/field_type/38/field_id/6/tier2/", "guid=" + uuid()), "link_to") };
  if (!lists.link.length) say("The Link field's list of forms was empty, so the new forms' names weren't checked.");
  for (const f of D.forms) {
    const hits = lists.link.filter((c) => sameName(c.name, f.name));
    if (hits.length) problems.push('A form named "' + f.name + '" is already in Apricot (form ' + hits.map((h) => h.id).join(", ") + "). Give the new form another name in the editor page, then get the script again.");
  }
  for (const [kind, type] of [["link", 38], ["dynamic", 49]]) {
    if (!wanted[kind].size) continue;
    const all = lists[kind] || (lists[kind] = choicesOf(await post(scratch, "/formdesign/addfield/field_type/" + type + "/field_id/6/tier2/", "guid=" + uuid()), "link_to"));
    for (const name of wanted[kind]) {
      const hits = all.filter((c) => loose(c.name) === loose(name));
      if (hits.length === 1) { found[kind][loose(name)] = Number(hits[0].id); say('"' + name + '" is form ' + hits[0].id); continue; }
      const near = all.filter((c) => loose(c.name).includes(loose(name).slice(0, 5)) || loose(name).includes(loose(c.name))).slice(0, 5).map((c) => c.name + " (" + c.id + ")");
      problems.push(hits.length ? 'More than one form is named "' + name + '": ' + hits.map((h) => h.id).join(", ") + ". Use the form ID in the spec." : 'No form is named "' + name + '".' + (near.length ? " Close: " + near.join(", ") + "." : ""));
    }
  }
  if (problems.length) throw new Error(problems.join("\\n")); // the panel adds "Nothing was created."
}
if (!confirm((D.publish ? "Create and publish" : "Save as drafts") + " in the Apricot organization you're signed in to (" + location.host + "):\\n\\n" + list + "\\n\\nForms can't be deleted through the Form Designer. Continue?")) throw new Error("Stopped. Nothing was created.");

// 3. The forms, Tier 1 first.
for (let i = 0; i < D.forms.length; i++) {
  const f = D.forms[i];
  let pid = 0, pguid = "";
  if (f.tier === 2) {
    if (f.parent && "form" in f.parent) {
      const p = created[f.parent.form];
      if (!p || !p.formId) {
        created.push({ name: f.name, tier: 2, skipped: D.publish ? "Its Tier 1 form wasn't created." : "Its Tier 1 form is only a draft. Publish it in Apricot, then make this form there or run the script with publishing on." });
        say(f.name + ": skipped");
        continue;
      }
      pid = p.formId; pguid = p.guid;
    } else if (f.parent && f.parent.name) pid = found.link[loose(f.parent.name)];
    else if (f.parent) pid = f.parent.id;
  }
  const draft = await openDraft(pid);
  const fd = JSON.parse(JSON.stringify(f.def.formData));
  fd.state_id = draft.st;
  fd.parent_id = String(pid);
  if (/^\\d+$/.test(draft.page.form_sort_order || "")) fd.sort_order = draft.page.form_sort_order;
  fd.parent_guid = draft.page.form_parent_guid || pguid || "";
  const byGuid = {};
  for (const s of fd.sections) for (const x of s.fields) byGuid[x.guid] = x;
  // Sections after the first take the designer's next free numbers: 1 and 2 (System Fields) come with the draft.
  for (const s of fd.sections.slice(1, -1)) await post(draft, "/formdesign/addsection", "state_id=" + draft.st + "&section_id=" + s.index_id);
  const kindOf = {}; // condition_type by field GUID, from each field's panel
  for (const m of f.def.fields) {
    const props = Object.assign({}, m.props || {});
    const link = f.links.find((l) => l.index === m.index);
    if (link) props.link_to = String(found[link.type === 38 ? "link" : "dynamic"][loose(link.name)]);
    const panelHtml = await post(draft, "/formdesign/addfield/field_type/" + m.type + "/field_id/" + m.index + "/tier2/" + encodeURIComponent(draft.page.tier2 || ""), "guid=" + encodeURIComponent(m.guid));
    const read = readProps(panelHtml, m.index);
    const unknown = Object.keys(props).filter((k) => !read.some((p) => p.type === k) && !k.startsWith("calc_field") && k !== "linking_field_guid");
    if (unknown.length) say(m.label + ": this Apricot has no setting " + unknown.join(", ") + " on this field type. Sent anyway.");
    byGuid[m.guid].special_properties = applyProps(read, { ...m, props });
    kindOf[m.guid] = (panelHtml.match(/condition_type\\s*=\\s*"([^"]*)"/) || [])[1] || "";
  }
  // Each rule's test must be one Apricot offers for the field's kind. Checked before the form is saved.
  const ruleKinds = {}, wrong = [];
  for (const r of fd.rules || []) for (const c of r.rule_conditions) {
    const m = f.def.fields.find((x) => x.guid === c.field_guid), k = kindOf[c.field_guid];
    if (!m) continue;
    ruleKinds[m.label] = k || "?";
    if (k && COMPARISONS[k] && !COMPARISONS[k].includes(c.comparison)) wrong.push('Rule "' + r.name + '": Apricot has no "' + c.comparison + '" test for ' + m.label + ' (a field of kind ' + k + ').');
  }
  if (wrong.length) throw new Error(f.name + " wasn't saved. " + wrong.join(" ") + " Change or remove the rule, then make the script again.");
  const body = "form_data=" + encodeURIComponent(JSON.stringify(fd));
  const save = (kind) => "/formdesign/save/type/" + kind + "/state_id/" + draft.st + "/parent_id/" + pid + "/modify_template/false";
  const saved = await post(draft, save("save"), body);
  if (!/"status"\\s*:\\s*"success"/i.test(saved)) throw new Error(f.name + " wasn't saved: " + saved.slice(0, 200));
  const entry = { name: f.name, tier: f.tier, stateId: draft.st, guid: fd.guid, parentId: pid || undefined, fields: f.def.fields.map((m) => ({ label: m.label, guid: m.guid })), ...((fd.rules || []).length ? { rules: fd.rules.length, ruleFieldKinds: ruleKinds } : {}) };
  created.push(entry);
  if (D.publish) {
    const pub = await post(draft, save("publish"), body);
    if (!/"status"\\s*:\\s*"success"/i.test(pub)) throw new Error(f.name + " was saved as a draft but not published: " + pub.slice(0, 200));
    const page = await (await fetch("/formdesign/index/state_id/" + draft.st, { credentials: "include" })).text();
    entry.formId = Number(hidden(page).form_id) || undefined;
    entry.missing = f.def.fields.filter((m) => !page.includes(m.guid)).map((m) => m.label);
    if (!entry.formId) throw new Error(f.name + " was published, but its form ID wasn't on the Form Designer page. Find it in Apricot.");
    if (entry.missing.length) say(f.name + ": not on the published form: " + entry.missing.join(", "));
    say(f.name + " is form " + entry.formId);
  }
  try { localStorage.setItem(runKey, JSON.stringify({ at: Date.now(), formIds: created.filter((c) => c.formId).map((c) => c.formId) })); } catch (e) {}
}

const missing = created.filter((c) => c.missing && c.missing.length);
const skipped = created.filter((c) => c.skipped);
panel(
  D.publish ? "Forms created in Apricot" : "Drafts saved in Apricot",
  created.map((c) => c.skipped ? { text: c.name + ": not made. " + c.skipped } : { text: c.name + (c.formId ? ": form " + c.formId : ": draft " + c.stateId) + (c.tier === 2 ? ", Tier 2 under form " + c.parentId : ", Tier 1") + (c.missing && c.missing.length ? ". Not found on the form: " + c.missing.join(", ") : ""), href: "/formdesign/index/state_id/" + c.stateId })
    .concat([{ text: "Open each form in the Form Designer to check it. Copy the report and paste it back to Claude." }]),
  report(),
  missing.length || skipped.length ? "amber" : "green",
);`;

/** The script to paste into the Apricot tab. */
/** The first lines of the script: what it creates. The Go program writes the same (formkit/script.go). */
export function scriptHeader(data: ScriptData): string {
  return `// Apricot form builder: creates ${data.forms.length} form${data.forms.length === 1 ? "" : "s"} (${data.forms.map((f) => f.name).join(", ")}).
// Paste it into the console of a tab signed in to Apricot. It asks before it changes anything. It talks only
// to the Apricot site in that tab, through the Form Designer's own calls, and reads no cookies.`;
}

/**
 * The script with two places to fill in: the header and the data. The skill's Go program fills in the same
 * template (built into it by scripts/build-skill.ts), so the editor page and the program make the same script.
 */
export function scriptTemplate(): string {
  return `/*__HEADER__*/
(async () => {
const D = /*__DATA__*/null;
const DRAFT_PATHS = ${JSON.stringify(DRAFT_PATHS)};
const COMPARISONS = ${JSON.stringify(COMPARISONS)};
${HELPERS}
try {${BODY}
} catch (e) {
  console.error("[Apricot form builder]", e);
  const made = created.filter((c) => c.stateId);
  const lines = [{ text: e.message }].concat(made.length ? [{ text: "Already made before it stopped:" }].concat(made.map((c) => ({ text: c.name + (c.formId ? ": form " + c.formId : ": draft " + c.stateId), href: "/formdesign/index/state_id/" + c.stateId }))) : [{ text: "Nothing was created." }]);
  panel(made.length ? "The form builder stopped partway" : "The form builder stopped", lines, Object.assign(report(), { error: e.message }), "red");
}
})();
`;
}

export function makeScript(data: ScriptData): string {
  return scriptTemplate()
    .replace("/*__HEADER__*/", () => scriptHeader(data))
    .replace("/*__DATA__*/null", () => JSON.stringify(data));
}
