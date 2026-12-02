// ALPHA: sending a form to Apricot. Two ways: a script run in a signed-in Apricot tab (bookmarklet or
// console), or the toolkit's server with a pasted Cookie header. Either way the public API then finds
// the form by the GUIDs the toolkit chose.
import { useEffect, useMemo, useRef, useState } from "react";
import { Bookmark, Copy, FlaskConical, Search, Send } from "lucide-react";
import { api } from "../../api";
import { Badge, Button, Callout, Card, Chip, Fact, Input } from "../../components/ui";
import { DataTable } from "../../components/DataTable";
import type { AlphaDefinition, AlphaFieldMatch, AlphaFormResult, AlphaSection, AlphaStep, Connection } from "../../../shared/types";

export type SendProps = {
  connection: Connection;
  request: { name: string; parentId: number; sections: AlphaSection[]; formProps?: Record<string, string | number>; publish: boolean; minimal: boolean };
  ready: boolean;
  onError: (e: string | null) => void;
  onShowSent: (fd: unknown) => void;
  /** The form is in Apricot: found by its GUID through the API. */
  onCreated?: (formId: number, formGuid: string) => void;
};

// ── From a signed-in Apricot tab ─────────────────────────────────────────────

/** What both Apricot-tab scripts start with: a log, the panel readers, a new draft and its CSRF token. */
const SCRIPT_COMMON = `
const log = [];
const say = (m) => { log.push(m); console.log("[toolkit alpha]", m); };
const parse = (panel) => new DOMParser().parseFromString(panel, "text/html");
const kindOf = (el) => {
  const tag = el.tagName.toLowerCase(), t = (el.getAttribute("type") || "").toLowerCase();
  return tag === "select" ? "select" : tag === "textarea" ? "textarea" : ["checkbox", "radio", "hidden", "number", "button", "submit"].includes(t) ? t : "text";
};
// The field's properties panel, read the way the designer's own JavaScript does: every element whose
// name starts with special_property (field.js, specialfieldproperty.js).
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
const human = (p) => p.replace(/[_-]+/g, " ");
// The same panel as setting definitions: label, kind, default and choices (the toolkit's properties panel).
const readDefs = (panel) => {
  const doc = parse(panel);
  const text = (n) => n.textContent.replace(/\\s+/g, " ").trim();
  // A linked label (for=), a label around it, or the label written just before it.
  const labelOf = (el) => {
    const linked = el.id && doc.querySelector('label[for="' + CSS.escape(el.id) + '"], h3[for="' + CSS.escape(el.id) + '"]');
    if (linked) return text(linked);
    const around = el.closest("label");
    if (around) return text(around);
    for (let p = el.previousElementSibling; p; p = p.previousElementSibling) {
      if (/^(LABEL|H3|H4)$/.test(p.tagName)) return text(p);
      if (/^(INPUT|SELECT|TEXTAREA)$/.test(p.tagName)) break;
    }
    return "";
  };
  const out = [], at = {};
  for (const el of doc.querySelectorAll("[name^=special_property]")) {
    const p = el.getAttribute("property"), kind = kindOf(el);
    if (!p || kind === "button" || kind === "submit") continue;
    if (kind === "radio") {
      const c = { value: el.value, label: labelOf(el) || el.value };
      if (p in at) { const d = out[at[p]]; d.choices.push(c); if (el.checked) d.default = el.value; continue; }
      at[p] = out.length;
      out.push({ property: p, kind, label: el.getAttribute("title") || human(p), default: el.checked ? el.value : null, choices: [c] });
      continue;
    }
    if (p in at) continue; // a repeated setting: the first one stands
    at[p] = out.length;
    const d = { property: p, kind, label: labelOf(el) || el.getAttribute("title") || human(p), default: el.value };
    if (kind === "checkbox") d.default = el.checked ? 1 : 0;
    if (kind === "select") d.choices = [...el.options].map((o) => ({ value: o.value, label: o.textContent.trim() }));
    // Inputs that hold another field's GUID: the calculations' (calc_type) and Auto Populate's link.
    // Only calc_field inputs hold a field's GUID (calculations.js turns them into field lists).
    const ref = (p.startsWith("calc_field") && el.getAttribute("calc_type")) || (p === "linking_field_guid" ? "link" : "");
    if (ref) { d.kind = "field"; d.ref = ref; delete d.choices; }
    out.push(d);
  }
  return out;
};
if (!/socialsolutions\\.com|bonterra/.test(location.hostname)) throw new Error("Open a signed-in Apricot tab first, then run this there.");
// A new draft. A Tier 2 form needs a draft under its parent: the first address whose page says so
// (DRAFT_PATHS, the same list as draftPaths in alpha_forms.go).
const PID = Number((typeof D !== "undefined" && D.parentId) || 0);
const hidden = (h) => {
  const o = {};
  for (const el of parse(h).querySelectorAll('input[type="hidden"][id]')) o[el.id] = el.getAttribute("value") ?? "";
  return o;
};
let st = "", html = "", page = {}, opened = false, ended = "";
for (const path of (PID ? DRAFT_PATHS.map((p) => p.replace("{parent}", String(PID))) : ["/formdesign/new/state_id/new"])) {
  const r1 = await fetch(path, { credentials: "include" });
  const m = r1.url.match(/state_id\\/(\\d+)/);
  if (!m) { ended = r1.url; say(path + " -> no draft, ended at " + r1.url); continue; }
  opened = true;
  const h = await r1.text();
  const hv = hidden(h);
  if (PID && hv.parent_id !== String(PID)) { say(path + " -> draft " + m[1] + " is not under form " + PID + " (parent_id " + hv.parent_id + ")"); continue; }
  st = m[1]; html = h; page = hv;
  say("Draft " + st + (PID ? ", Tier 2 under form " + PID + " (tier2 '" + (hv.tier2 || "") + "')" : ""));
  break;
}
if (!opened) throw new Error("No draft. Are you signed in? Ended at " + ended);
if (!st) throw new Error("Apricot didn't open a Tier 2 draft under form " + PID + " at any address the toolkit knows. Nothing was saved or published. Record a HAR of creating a Tier 2 form in Apricot and share it, so the toolkit can learn the address.");
const t = (html.match(/<meta\\s+name="csrf-token"\\s+content="([^"]+)"/) || [])[1] || document.querySelector('meta[name="csrf-token"]')?.content;
if (!t) throw new Error("No CSRF token on the designer page.");
const H = { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8", "X-Requested-With": "XMLHttpRequest", "X-CSRF-Token": t };
const post = async (path, body) => {
  const r = await fetch(path, { method: "POST", headers: H, body, credentials: "include" });
  const x = await r.text();
  say(path + " -> " + r.status + " " + x.replace(/\\s+/g, " ").slice(0, 120));
  return x;
};`;

/** The script that creates the form. D holds the definition; state_id and each field's settings are filled in here. */
const SCRIPT_CREATE = `
const fieldByGuid = (guid) => {
  for (const s of D.formData.sections) for (const f of s.fields) if (f.guid === guid) return f;
};
// Same rules as applyProps in alpha_forms.go: a required field's parts required, the chosen
// settings, then any required part shown.
const applyProps = (props, f) => {
  if (f.requireParts) for (const p of props) if (p.type.startsWith("require_")) p.value = ["require_country", "require_neighborhood", "require_line2"].includes(p.type) ? 0 : 1;
  for (const [k, v] of Object.entries(f.props || {})) {
    const hit = props.filter((p) => p.type === k);
    if (hit.length) hit.forEach((p) => (p.value = v));
    else props.push({ field_id: String(f.index), type: k, value: v });
  }
  for (const p of props) if (p.type.startsWith("require_") && (p.value === 1 || p.value === "1")) for (const q of props) if (q.type === "show_" + p.type.slice(8)) q.value = 1;
  return props;
};
D.formData.state_id = st;
// A Tier 2 form takes the designer's own position among its parent's forms.
if (PID && /^\\d+$/.test(page.form_sort_order || "")) D.formData.sort_order = page.form_sort_order;
let fd = "form_data=" + encodeURIComponent(JSON.stringify(D.formData));
const save = (kind) => "/formdesign/save/type/" + kind + "/state_id/" + st + "/parent_id/" + D.parentId + "/modify_template/false";
if (!D.minimal) {
  // Like the designer: register each section after the first (form.js addSection), then add the fields.
  for (let i = 2; i < D.formData.sections.length; i++) await post("/formdesign/addsection", "state_id=" + st + "&section_id=" + i);
  for (const f of D.fields) {
    const panel = await post("/formdesign/addfield/field_type/" + f.type + "/field_id/" + f.index + "/tier2/" + encodeURIComponent(page.tier2 || ""), "guid=" + encodeURIComponent(f.guid));
    const props = applyProps(readProps(panel, f.index), f);
    fieldByGuid(f.guid).special_properties = props;
    say(f.label + ": " + props.length + " properties: " + props.map((p) => p.type).join(", "));
  }
  fd = "form_data=" + encodeURIComponent(JSON.stringify(D.formData));
  const s = await post(save("save"), fd);
  if (!/"status"\\s*:\\s*"success"/i.test(s)) throw new Error("The draft wasn't saved: " + s.slice(0, 200));
}
if (D.publish) {
  const p = await post(save("publish"), fd);
  if (!/"status"\\s*:\\s*"success"/i.test(p)) throw new Error("Not published: " + p.slice(0, 200));
}
alert("Toolkit alpha: done. Draft " + st + (D.publish ? ", published" : ", not published") + ". Go back to the toolkit.");`;

/** The script that learns each field type's settings. The draft is never saved, so no form is made. */
const SCRIPT_LEARN = `
const catalog = { learnedAt: new Date().toISOString(), types: {} };
for (let i = 0; i < D.types.length; i++) {
  const panel = await post("/formdesign/addfield/field_type/" + D.types[i] + "/field_id/" + (6 + i) + "/tier2/", "guid=" + crypto.randomUUID());
  catalog.types[D.types[i]] = readDefs(panel);
}
// Dynamic Dropdown and Checkboxes: the queries of each form they can link to (linking.js getQueries).
catalog.queries = {};
const forms = new Set();
for (const t of ["49", "50"]) for (const d of catalog.types[t] || []) if (d.property === "link_to") for (const c of d.choices || []) if (/^\d+$/.test(c.value)) forms.add(c.value);
for (const form of forms) {
  const html = await post("/formdesign/getqueries/form_id/" + form, "");
  catalog.queries[form] = [...parse("<select>" + html + "</select>").querySelectorAll("option")].filter((o) => o.value).map((o) => ({ value: o.value, label: o.textContent.trim() }));
}
const json = JSON.stringify(catalog);
const box = document.createElement("div");
box.style.cssText = "position:fixed;right:20px;bottom:20px;z-index:2147483647;background:#fff;border:1px solid #d6d3d1;border-radius:14px;box-shadow:0 12px 40px rgba(0,0,0,.25);padding:16px;width:420px;font:14px system-ui;color:#1c1917";
box.innerHTML = "<b>Toolkit alpha: field settings learned</b><div style='margin:6px 0 10px;color:#57534e'>" + D.types.length + " field types. Copy them, then paste them into the toolkit.</div>";
const ta = document.createElement("textarea");
ta.value = json;
ta.readOnly = true;
ta.style.cssText = "width:100%;height:80px;font:11px ui-monospace,monospace;border:1px solid #e7e5e4;border-radius:8px;padding:6px";
const row = document.createElement("div");
row.style.cssText = "display:flex;gap:8px;margin-top:10px";
const copy = document.createElement("button");
copy.textContent = "Copy";
copy.style.cssText = "background:#1e1b4b;color:#fff;border:0;border-radius:8px;padding:6px 14px;cursor:pointer";
copy.onclick = async () => { ta.select(); try { await navigator.clipboard.writeText(json); } catch (e) { document.execCommand("copy"); } copy.textContent = "Copied"; };
const close = document.createElement("button");
close.textContent = "Close";
close.style.cssText = "background:#f5f5f4;border:0;border-radius:8px;padding:6px 14px;cursor:pointer";
close.onclick = () => box.remove();
row.append(copy, close);
box.append(ta, row);
document.body.append(box);`;

/**
 * Where a Tier 2 draft may open: Apricot's URLs take key/value pairs, as the save call's parent_id does.
 * Not verified yet; the script keeps the first draft whose page says it's under the parent. Same list
 * as draftPaths in alpha_forms.go.
 */
export const DRAFT_PATHS = [
  "/formdesign/new/state_id/new/parent_id/{parent}",
  "/formdesign/new/parent_id/{parent}/state_id/new",
  "/formdesign/new/state_id/new/tier2/1/parent_id/{parent}",
];

const wrap = (data: unknown, body: string) =>
  `(async () => {\nconst D = ${JSON.stringify(data)};\nconst DRAFT_PATHS = ${JSON.stringify(DRAFT_PATHS)};\ntry {${SCRIPT_COMMON}${body}\n} catch (e) {\n  alert("Toolkit alpha: " + e.message + "\\n\\n" + (typeof log !== "undefined" ? log.join("\\n") : ""));\n}\n})();`;

export function scriptFor(def: AlphaDefinition, publish: boolean, minimal: boolean) {
  return wrap({ formData: def.formData, fields: def.fields, parentId: def.parentId, publish, minimal }, SCRIPT_CREATE);
}

export function learnScript(types: number[]) {
  return wrap({ types }, SCRIPT_LEARN);
}

export function FromTab({ connection, request, ready, onError, onShowSent, onCreated }: SendProps) {
  const [def, setDef] = useState<AlphaDefinition | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [found, setFound] = useState<{ formId: number; parentId: number; fields: AlphaFieldMatch[] } | null>(null);
  const [looking, setLooking] = useState(false);
  const link = useRef<HTMLAnchorElement>(null);
  const script = useMemo(() => (def ? scriptFor(def, request.publish, request.minimal) : ""), [def, request.publish, request.minimal]);

  // The definition is made once per set of choices: changing anything means making it again.
  const key = JSON.stringify(request);
  const [madeFor, setMadeFor] = useState("");
  const stale = !!def && madeFor !== key;

  // React refuses javascript: links in JSX, so the bookmarklet's address is set on the element.
  useEffect(() => {
    if (link.current && script) link.current.setAttribute("href", "javascript:" + encodeURIComponent(script));
  }, [script]);

  const make = async () => {
    onError(null);
    setBusy(true);
    setFound(null);
    try {
      setDef(await api.alphaDefinition(connection.id, request));
      setMadeFor(key);
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const find = async () => {
    if (!def) return;
    setLooking(true);
    try {
      const r = await api.alphaFind(connection.id, def.formGuid);
      if (r.formId) {
        setFound({ formId: r.formId, parentId: r.parentId, fields: def.fields.map((f) => ({ ...f, id: r.fieldIds?.[f.guid] })) });
        onCreated?.(r.formId, def.formGuid);
      }
      else onError("No form with this GUID yet. Run the script in the Apricot tab first, with Publish on.");
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setLooking(false);
    }
  };

  return (
    <Card className="p-6 space-y-5">
      <Button disabled={!ready} loading={busy} icon={<FlaskConical className="size-4" />} onClick={make}>
        {def ? "Make the script again" : "Make the script"}
      </Button>
      {stale && <Callout tone="amber">The choices changed since the script was made. Make it again.</Callout>}
      {def && !stale && (
        <>
          <dl className="space-y-2 text-sm">
            <Fact label="1. Open">A tab signed in to Apricot in {connection.name}{connection.orgId ? ` (organization ${connection.orgId})` : ""}, on any page.</Fact>
            <Fact label="2. Run">
              <span>Drag</span>
              <a ref={link} className="inline-flex items-center gap-1.5 rounded-lg bg-brand-800 text-white px-3 py-1.5 text-sm font-medium cursor-grab" onClick={(e) => e.preventDefault()}>
                <Bookmark className="size-3.5" /> Create {request.name}
              </a>
              <span>to the bookmarks bar, then click it in the Apricot tab. Or</span>
              <Button
                size="sm"
                variant="secondary"
                icon={<Copy className="size-3.5" />}
                onClick={async () => {
                  await navigator.clipboard.writeText(script);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                }}
              >
                {copied ? "Copied" : "Copy the script"}
              </Button>
              <span>and paste it into that tab's console.</span>
            </Fact>
            <Fact label="3. Find">
              <Button size="sm" icon={<Search className="size-3.5" />} loading={looking} onClick={find}>Find the form</Button>
              <span className="text-stone-500">Looks for the form's GUID through the API.</span>
            </Fact>
            <Fact label="Form GUID"><Chip>{def.formGuid}</Chip></Fact>
          </dl>
          <Button variant="ghost" size="sm" onClick={() => onShowSent(def.formData)}>Show form_data</Button>
          {found && <Found formId={found.formId} fields={found.fields} parentId={found.parentId} wanted={request.parentId} />}
        </>
      )}
    </Card>
  );
}

// ── From the toolkit, with a pasted Cookie header ────────────────────────────

export function FromToolkit({ connection, request, ready, onError, onShowSent, onCreated }: SendProps) {
  const [base, setBase] = useState("https://apricot.socialsolutions.com");
  const [cookie, setCookie] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<AlphaFormResult | null>(null);

  const send = async () => {
    onError(null);
    setBusy(true);
    setResult(null);
    try {
      const r = await api.alphaCreateForm(connection.id, { ...request, base, cookie });
      setResult(r);
      if (r.formId) onCreated?.(r.formId, r.formGuid);
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="p-6 space-y-5">
      <dl className="space-y-3 text-sm">
        <Fact label="Apricot">
          <Input className="h-9 max-w-md" value={base} onChange={(e) => setBase(e.target.value)} />
        </Fact>
        <Fact label="Cookie">
          <div className="w-full">
            <textarea
              className="w-full h-20 rounded-lg ring-1 ring-stone-200 p-2 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-brand-600"
              value={cookie}
              placeholder="In a signed-in Apricot tab: DevTools → Network → any request to apricot… → Request Headers → copy the Cookie value"
              onChange={(e) => setCookie(e.target.value)}
              spellCheck={false}
              autoComplete="off"
            />
            <div className="text-xs text-stone-500">Sent to the toolkit's server on this computer for this one request. Not saved or logged.</div>
          </div>
        </Fact>
      </dl>
      <Button disabled={!ready || !cookie.trim()} loading={busy} icon={<Send className="size-4" />} onClick={send}>
        {request.publish ? "Create the form" : "Make a draft"}
      </Button>
      {result && (
        <div className="space-y-4">
          {result.error ? <Callout tone="red">{result.error}</Callout> : result.published ? null : <Callout tone="neutral">Draft {result.stateId} saved. Not published.</Callout>}
          {result.formId ? <Found formId={result.formId} fields={result.fields} parentId={result.parentId} wanted={request.parentId} /> : null}
          <Steps steps={result.steps} />
          {result.formData != null && <Button variant="ghost" size="sm" onClick={() => onShowSent(result.formData)}>Show form_data</Button>}
        </div>
      )}
    </Card>
  );
}

function Found({ formId, fields, parentId, wanted }: { formId: number; fields: AlphaFieldMatch[]; parentId: number; wanted: number }) {
  const wrongTier = parentId !== wanted;
  return (
    <Callout
      tone={wrongTier ? "amber" : "green"}
      title={`Form ${formId} is in Apricot${parentId ? `, Tier 2 under form ${parentId}` : ", Tier 1"}`}
    >
      {wrongTier && <div className="mb-1">It was meant to be {wanted ? `Tier 2 under form ${wanted}` : "Tier 1"}. Apricot put it elsewhere.</div>}
      <dl className="mt-1 space-y-1">
        {fields.map((f) => (
          <Fact key={f.guid} label={f.label}>{f.id ? <>Field ID <Chip>{f.id}</Chip></> : <span className="text-stone-500">Not found by GUID</span>}</Fact>
        ))}
      </dl>
    </Callout>
  );
}

function Steps({ steps }: { steps: AlphaStep[] }) {
  return (
    <DataTable
      rows={steps.map((s, i) => ({ ...s, i }))}
      rowKey={(s) => s.i}
      searchable={false}
      columns={[
        { id: "step", header: "Step", cell: (s) => <span className="font-medium">{s.name}</span> },
        { id: "call", header: "Call", cell: (s) => <span className="font-mono text-xs break-all">{s.method} {s.path}</span> },
        { id: "status", header: "Status", width: "6rem", cell: (s) => <Badge tone={s.ok ? "green" : "red"}>{s.status || "none"}</Badge> },
        { id: "detail", header: "Answer", cell: (s) => <span className="text-xs text-stone-600 break-all">{s.detail}</span> },
        { id: "ms", header: "Time", width: "5rem", align: "right", cell: (s) => <span className="text-xs text-stone-500 tabular-nums">{s.ms} ms</span> },
      ]}
    />
  );
}
