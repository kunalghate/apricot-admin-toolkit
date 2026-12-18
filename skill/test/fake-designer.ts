// A stand-in for Apricot's Form Designer, for testing the skill's script in a real browser. It answers
// the calls the script makes, the way the real designer did in a recording (2026-11-30, designer 8.68.0),
// and checks what it gets more strictly than Apricot would, so mistakes show up here first.
import { BUILTIN_CATALOG } from "../../src/web/pages/alpha/builtin-catalog";
import { MAX_COLUMNS, TIER2_NO_DUPLICATE } from "../../src/web/pages/alpha/layout";
import { COMPARISONS, RULE_KIND } from "../../src/formkit/rules";

export interface FakeForm {
  id: number;
  name: string;
  guid: string;
  parentId: number;
  formData?: any;
}

interface Draft {
  st: number;
  parentId: number;
  fields: Map<number, { type: number; guid: string }>;
  sections: number[];
  saved?: any;
  formId?: number;
}

export interface FakeOptions {
  /** Which Tier 2 draft address works (0, 1 or 2 of DRAFT_PATHS); the others open a Tier 1 draft. */
  tier2Path?: number;
  /** Refuse saving a form with this name (to test a failure partway). */
  refuseName?: string;
  /** Field kinds for form logic by field type, where this Apricot differs from RULE_KIND. */
  conditionKinds?: Record<number, string>;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

export function startFake(opts: FakeOptions = {}) {
  const forms: FakeForm[] = [
    { id: 130, name: "Client Profile", guid: "aaaaaaaa-0000-4000-8000-000000000130", parentId: 0 },
    { id: 131, name: "Visits", guid: "aaaaaaaa-0000-4000-8000-000000000131", parentId: 130 },
    { id: 140, name: "Programs Offered", guid: "aaaaaaaa-0000-4000-8000-000000000140", parentId: 0 },
    { id: 141, name: "Twin", guid: "aaaaaaaa-0000-4000-8000-000000000141", parentId: 0 },
    { id: 142, name: "Twin", guid: "aaaaaaaa-0000-4000-8000-000000000142", parentId: 0 },
  ];
  const drafts = new Map<number, Draft>();
  const errors: string[] = [];
  const calls: string[] = [];
  let nextState = 500, nextForm = 900;
  const TOKEN = "fake-csrf-token";
  const kindOf = (type: number) => opts.conditionKinds?.[type] ?? RULE_KIND[type] ?? "empty";

  const page = (d: Draft) => {
    const parent = forms.find((f) => f.id === d.parentId);
    const published = d.formId ? forms.find((f) => f.id === d.formId) : undefined;
    const guids = published ? published.formData.sections.flatMap((s: any) => s.fields.map((f: any) => `<div data-guid="${f.guid}"></div>`)).join("") : "";
    return `<!doctype html><html><head><meta name="csrf-token" content="${TOKEN}"></head><body>
<input type="hidden" id="state_id" name="state_id" value="${d.st}"/>
<input type="hidden" id="parent_id" name="parent_id" value="${d.parentId}"/>
<input type="hidden" id="tier2" name="tier2" value="${d.parentId ? "1" : ""}"/>
<input type="hidden" id="form_id" name="form_id" value="${d.formId ?? ""}"/>
<input type="hidden" id="form_sort_order" value="${forms.length + 40}"/>
<input type="hidden" id="form_guid" name="guid" value="bbbbbbbb-0000-4000-8000-${String(d.st).padStart(12, "0")}"/>
<input type="hidden" id="form_parent_guid" name="parent_guid" value="${parent?.guid ?? ""}"/>
${guids}</body></html>`;
  };

  const panel = (type: number, index: number) => {
    const defs = BUILTIN_CATALOG.types[String(type)] ?? [];
    const parts = defs.map((d) => {
      const name = `special_property_${index}_${d.property}`;
      const attrs = `name="${name}" property="${d.property}"`;
      if (d.property === "link_to") {
        const list = type === 38 ? forms : [{ id: 4, name: "Users" }, { id: 5, name: "Programs" }, ...forms];
        return `<label>${esc(d.label)}</label><select ${attrs}><option value="">-- Please Select --</option>${list.map((f) => `<option value="${f.id}">${esc(f.name)}</option>`).join("")}</select>`;
      }
      switch (d.kind) {
        case "checkbox":
          return `<label>${esc(d.label)}</label><input type="checkbox" ${attrs} value="1"${d.default === 1 ? " checked" : ""}/>`;
        case "select":
          return `<label>${esc(d.label)}</label><select ${attrs}>${(d.choices ?? []).map((c) => `<option value="${esc(c.value)}"${c.value === d.default ? " selected" : ""}>${esc(c.label)}</option>`).join("")}</select>`;
        case "radio":
          return (d.choices ?? []).map((c) => `<input type="radio" ${attrs} value="${esc(c.value)}"${c.value === d.default ? " checked" : ""}/><label>${esc(c.label)}</label>`).join("");
        case "textarea":
          return `<label>${esc(d.label)}</label><textarea ${attrs}>${esc(String(d.default ?? ""))}</textarea>`;
        case "hidden":
          return `<input type="hidden" ${attrs} value=""/>`;
        default:
          return `<label>${esc(d.label)}</label><input type="${d.kind === "number" ? "number" : "text"}" ${attrs} value="${esc(String(d.default ?? ""))}"/>`;
      }
    });
    // The real panel carries the field's kind for form logic as an attribute (condition_type ="text").
    return `<div class="field-properties" condition_type ="${kindOf(type)}">${parts.join("\n")}</div>`;
  };

  /** Checks a form_data the way a strict designer would. Returns the problems. */
  const checkFormData = (fd: any, d: Draft, url: string): string[] => {
    const out: string[] = [];
    if (String(fd.state_id) !== String(d.st)) out.push(`state_id ${fd.state_id} isn't draft ${d.st}`);
    if (String(fd.parent_id) !== String(d.parentId)) out.push(`parent_id ${fd.parent_id} isn't the draft's ${d.parentId}`);
    if (!url.includes(`/parent_id/${d.parentId}/`)) out.push(`the save address doesn't carry parent_id ${d.parentId}`);
    if (d.parentId && fd.parent_guid !== forms.find((f) => f.id === d.parentId)?.guid) out.push(`parent_guid ${fd.parent_guid} isn't the parent's`);
    if (!/^\d+$/.test(String(fd.sort_order))) out.push(`sort_order ${fd.sort_order} isn't a number`);
    if (!fd.name) out.push("no name");
    const all = fd.sections.flatMap((s: any) => s.fields);
    const guids = new Set(all.map((f: any) => f.guid));
    if (guids.size !== all.length) out.push("two fields share a GUID");
    const own = fd.sections.slice(0, -1);
    const sent = fd.sections.map((s: any) => Number(s.index_id)).sort((a: number, b: number) => a - b);
    if (JSON.stringify(sent) !== JSON.stringify([...d.sections].sort((a, b) => a - b))) out.push(`sections ${sent} aren't the draft's ${d.sections}`);
    if (Number(fd.sections.at(-1)?.index_id) !== 2) out.push("System Fields isn't section 2");
    for (const s of fd.sections) for (const f of s.fields) if (f.section_id !== s.index_id) out.push(`${f.label}: section_id ${f.section_id} isn't its section's ${s.index_id}`);
    if (fd.sections.at(-1)?.name !== "System Fields") out.push("the last section isn't System Fields");
    for (const s of own) {
      const rows = new Map<string, number>();
      for (const f of s.fields) {
        const t = Number(f.field_type_id);
        if (!/^\d+\.\d{2}$/.test(f.sort_order)) out.push(`${f.label}: sort_order ${f.sort_order}`);
        const r = f.sort_order.split(".")[0];
        rows.set(r, (rows.get(r) ?? 0) + 1);
        if (!d.fields.has(Number(f.index_id))) out.push(`${f.label}: no addfield call for index ${f.index_id}`);
        else if (d.fields.get(Number(f.index_id))!.guid !== f.guid) out.push(`${f.label}: the GUID differs from the addfield call`);
        if (!Array.isArray(f.special_properties)) out.push(`${f.label}: no special_properties`);
        if ([22, 23, 24, 26, 62, 76, 77].includes(t) && !(f.field_options?.length > 0)) out.push(`${f.label}: no options`);
        if ([62, 76, 77].includes(t) && f.field_options.some((o: any) => !/^.+\|.+$/.test(o.value))) out.push(`${f.label}: an option isn't "label|value"`);
        if (d.parentId && f.is_duplicate === 1 && TIER2_NO_DUPLICATE.includes(t)) out.push(`${f.label}: duplicate check not allowed on Tier 2`);
        for (const p of f.special_properties ?? []) {
          if ((p.type.startsWith("calc_field") || p.type === "linking_field_guid") && p.value && !guids.has(p.value)) out.push(`${f.label}: ${p.type} points at no field`);
          if (p.type === "link_to" && t === 38 && !forms.some((x) => String(x.id) === String(p.value))) out.push(`${f.label}: link_to ${p.value} is no form`);
          if (String(p.field_id) !== String(f.index_id)) out.push(`${f.label}: a property has field_id ${p.field_id}`);
        }
        if (t === 38 && !(f.special_properties ?? []).some((p: any) => p.type === "link_to" && p.value)) out.push(`${f.label}: a Link without link_to`);
      }
      for (const [r, n] of rows) if (n > MAX_COLUMNS) out.push(`row ${r} of ${s.name} has ${n} fields`);
    }
    const sectionGuids = new Set(fd.sections.map((s: any) => s.guid));
    const kinds = new Map<string, string>(all.map((f: any) => [f.guid, kindOf(Number(f.field_type_id))]));
    for (const r of fd.rules ?? []) {
      if (!fd.form_logic_enabled) out.push(`rule ${r.name}: form logic is off`);
      for (const c of r.rule_conditions) {
        if (!guids.has(c.field_guid)) out.push(`rule ${r.name}: a condition points at no field`);
        else if (!COMPARISONS[kinds.get(c.field_guid)!]?.includes(c.comparison)) out.push(`rule ${r.name}: no ${c.comparison} test for a field of kind ${kinds.get(c.field_guid)}`);
      }
      for (const a of r.rule_actions) {
        if (a.type === "field" && !guids.has(a.item_guid)) out.push(`rule ${r.name}: an action points at no field`);
        if (a.type === "section" && !sectionGuids.has(a.item_guid)) out.push(`rule ${r.name}: an action points at no section`);
      }
    }
    const rn = fd.record_name_field_guid;
    if (rn && !guids.has(rn)) out.push("record_name_field_guid points at no field");
    return out;
  };

  const server = Bun.serve({
    port: 0,
    async fetch(req) {
      const url = new URL(req.url);
      const p = url.pathname;
      calls.push(`${req.method} ${p}`);
      if (p === "/") return new Response("<!doctype html><title>Apricot (fake)</title><body>Fake Apricot</body>", { headers: { "content-type": "text/html" } });
      if (p === "/__fake/state") return Response.json({ forms, drafts: [...drafts.values()].map((d) => ({ ...d, fields: d.fields.size })), errors, calls });
      if (p.startsWith("/formdesign/new/")) {
        const m = /parent_id\/(\d+)/.exec(p);
        const wantParent = m ? Number(m[1]) : 0;
        const variants = ["/formdesign/new/state_id/new/parent_id/", "/formdesign/new/parent_id/", "/formdesign/new/state_id/new/tier2/1/parent_id/"];
        const which = variants.findIndex((v) => p.startsWith(v) && (v !== "/formdesign/new/state_id/new/parent_id/" || !p.includes("tier2")));
        const parentId = wantParent && which === (opts.tier2Path ?? 1) ? wantParent : 0;
        const st = nextState++;
        drafts.set(st, { st, parentId, fields: new Map(), sections: [1, 2] }); // a new draft has Main Section and System Fields
        return new Response(null, { status: 302, headers: { location: `/formdesign/index/state_id/${st}` } });
      }
      const idx = /^\/formdesign\/index\/state_id\/(\d+)$/.exec(p);
      if (idx) {
        const d = drafts.get(Number(idx[1]));
        return d ? new Response(page(d), { headers: { "content-type": "text/html" } }) : new Response("no draft", { status: 404 });
      }
      if (req.method === "POST" && req.headers.get("x-csrf-token") !== TOKEN) return new Response("csrf", { status: 403 });
      const body = await req.text();
      const af = /^\/formdesign\/addfield\/field_type\/(\d+)\/field_id\/(\d+)\/tier2\/(.*)$/.exec(p);
      if (af) {
        const guid = new URLSearchParams(body).get("guid") ?? "";
        const d = [...drafts.values()].at(-1)!; // the designer knows the draft from the session; the latest is ours
        d.fields.set(Number(af[2]), { type: Number(af[1]), guid });
        return new Response(panel(Number(af[1]), Number(af[2])), { headers: { "content-type": "text/html" } });
      }
      if (p === "/formdesign/addsection") {
        const sp = new URLSearchParams(body);
        const d = drafts.get(Number(sp.get("state_id")));
        const id = Number(sp.get("section_id"));
        // Real Apricot drops the request (ERR_HTTP2_PROTOCOL_ERROR) for a number the draft already has.
        if (!d || !id || d.sections.includes(id)) { errors.push(`addsection with section_id ${sp.get("section_id")}, which the draft already has`); return new Response("dropped", { status: 500 }); }
        d.sections.push(id);
        return new Response("ok");
      }
      const sv = /^\/formdesign\/save\/type\/(save|publish)\/state_id\/(\d+)\/parent_id\/(\d+)\/modify_template\/false$/.exec(p);
      if (sv) {
        const d = drafts.get(Number(sv[2]));
        if (!d) return Response.json({ status: "Error", response: "no draft" });
        const fd = JSON.parse(new URLSearchParams(body).get("form_data") ?? "{}");
        if (opts.refuseName && fd.name === opts.refuseName) return Response.json({ status: "Error", response: "Refused for the test", debug: "" });
        const problems = checkFormData(fd, d, p);
        if (problems.length) {
          errors.push(...problems.map((x) => `${fd.name}: ${x}`));
          return Response.json({ status: "Error", response: problems.join("; "), debug: "" });
        }
        d.saved = fd;
        if (sv[1] === "publish") {
          if (!d.formId) {
            d.formId = nextForm++;
            forms.push({ id: d.formId, name: fd.name, guid: fd.guid, parentId: d.parentId, formData: fd });
          }
        }
        return Response.json({ status: "Success", response: String(d.st), debug: "" });
      }
      return new Response("not found", { status: 404 });
    },
  });
  return { port: server.port, stop: () => server.stop(true), forms, drafts, errors, calls };
}
