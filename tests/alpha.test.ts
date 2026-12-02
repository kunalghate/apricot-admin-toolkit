import { expect, test } from "bun:test";
import { scriptFor } from "../src/web/pages/alpha/send";

// A properties panel's inputs, as the browser's DOMParser would give them.
const el = (attrs: Record<string, string>, state: { checked?: boolean; value?: string; tag?: string } = {}) => ({
  tagName: state.tag ?? "INPUT",
  id: "",
  closest: () => null,
  previousElementSibling: null,
  getAttribute: (k: string) => attrs[k] ?? null,
  checked: !!state.checked,
  value: state.value ?? attrs.value ?? "",
});
const PANEL = [
  el({ name: "special_property", property: "secure_field", type: "checkbox" }),
  el({ name: "special_property", property: "hint", type: "text", value: "hi" }),
  el({ name: "special_property", property: "layout", type: "radio", value: "v" }),
  el({ name: "special_property", property: "layout", type: "radio", value: "h" }, { checked: true }),
  el({ name: "special_property", property: "field-width" }, { value: "50", tag: "SELECT" }),
  el({ name: "special_property", property: "require_line1", type: "checkbox" }),
  el({ name: "special_property", property: "show_line1", type: "checkbox" }),
  el({ name: "special_property", property: "show_city", type: "checkbox" }),
  el({ name: "special_property", property: "require_line2", type: "checkbox" }, { checked: true }),
  el({ name: "special_property", property: "nope", type: "button" }),
];

// Runs the Apricot-tab script with a fake fetch, the way it runs in a signed-in Apricot tab.
// The designer page's hidden inputs, as DOMParser would find them.
const hiddenInputs = (html: string) =>
  [...html.matchAll(/<input type="hidden" id="([^"]+)" value="([^"]*)"/g)].map((m) => ({ id: m[1], getAttribute: (k: string) => (k === "value" ? m[2] : null) }));
const page = (parent: number, tier2: string) =>
  `<meta name="csrf-token" content="tok"><input type="hidden" id="parent_id" value="${parent}"><input type="hidden" id="tier2" value="${tier2}"><input type="hidden" id="form_sort_order" value="4">`;

async function run(opts: { signedIn: boolean; minimal: boolean; parentId?: number; tier2Path?: string }) {
  const calls: { method: string; path: string; headers?: Record<string, string>; body?: string }[] = [];
  const alerts: string[] = [];
  const g = globalThis as any;
  const saved = { fetch: g.fetch, location: g.location, alert: g.alert, document: g.document, DOMParser: g.DOMParser };
  g.location = { hostname: "apricot.socialsolutions.com" };
  g.alert = (m: string) => alerts.push(m);
  g.document = { querySelector: () => null };
  g.DOMParser = class { parseFromString(html: string) { return { querySelectorAll: (sel: string) => (sel.includes("hidden") ? hiddenInputs(html) : PANEL) }; } };
  g.fetch = async (path: string, init: any = {}) => {
    calls.push({ method: init.method ?? "GET", path, headers: init.headers, body: init.body });
    if (opts.tier2Path && path === opts.tier2Path)
      return { url: "https://apricot.socialsolutions.com/formdesign/index/state_id/226", text: async () => page(opts.parentId!, "1") };
    if (path.startsWith("/formdesign/new/"))
      return { url: opts.signedIn ? "https://apricot.socialsolutions.com/formdesign/index/state_id/225" : "https://apricot.socialsolutions.com/login", text: async () => page(0, "") };
    return { status: 200, text: async () => (path.includes("/save/") ? '{"status":"Success","response":"225","debug":""}' : "<div></div>") };
  };
  const def = {
    formData: { name: "T", state_id: "", sections: [{ fields: [{ guid: "ga", special_properties: [] }, { guid: "gb", special_properties: [] }] }] },
    formGuid: "g",
    fields: [
      { label: "A", guid: "ga", type: 1, index: 6, section: "Main" },
      { label: "Home", guid: "gb", type: 69, index: 7, section: "Main", requireParts: true, props: { hint: "Where they live" } },
    ],
    parentId: opts.parentId ?? 0,
  };
  try {
    await (0, eval)(scriptFor(def as any, true, opts.minimal));
    await new Promise((r) => setTimeout(r, 0));
  } finally {
    Object.assign(g, saved);
  }
  return { calls, alerts };
}

test("the Apricot-tab script adds each field by type, reads its properties, saves and publishes", async () => {
  const { calls, alerts } = await run({ signedIn: true, minimal: false });
  expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([
    "GET /formdesign/new/state_id/new",
    "POST /formdesign/addfield/field_type/1/field_id/6/tier2/",
    "POST /formdesign/addfield/field_type/69/field_id/7/tier2/",
    "POST /formdesign/save/type/save/state_id/225/parent_id/0/modify_template/false",
    "POST /formdesign/save/type/publish/state_id/225/parent_id/0/modify_template/false",
  ]);
  expect(calls[1]!.headers!["X-CSRF-Token"]).toBe("tok");
  expect(calls[1]!.body).toBe("guid=ga");
  const sent = JSON.parse(decodeURIComponent(calls[4]!.body!.replace(/^form_data=/, "")));
  expect(sent.state_id).toBe("225");
  const [a, home] = sent.sections[0].fields;
  const props = (f: any) => Object.fromEntries(f.special_properties.map((p: any) => [p.type, p.value]));
  expect(props(a)).toEqual({ secure_field: 0, hint: "hi", layout: "h", "field-width": "50", require_line1: 0, show_line1: 0, show_city: 0, require_line2: 1 });
  expect(a.special_properties[0].field_id).toBe("6");
  // A required Address: its parts are required, except line 2, country and neighborhood.
  expect(props(home).require_line1).toBe(1);
  expect(props(home).require_line2).toBe(0);
  // A required part is always shown; parts that aren't required keep the panel's default.
  expect(props(home).show_line1).toBe(1);
  expect(props(home).show_city).toBe(0);
  expect(props(home).hint).toBe("Where they live");
  expect(alerts[0]).toContain("done. Draft 225, published");
});

test("minimal skips addfield and the draft save", async () => {
  const { calls } = await run({ signedIn: true, minimal: true });
  expect(calls.map((c) => c.path)).toEqual(["/formdesign/new/state_id/new", "/formdesign/save/type/publish/state_id/225/parent_id/0/modify_template/false"]);
});

test("signed out: says so and sends nothing", async () => {
  const { calls, alerts } = await run({ signedIn: false, minimal: false });
  expect(calls.length).toBe(1);
  expect(alerts[0]).toContain("Are you signed in?");
});

test("the learn script reads each type's settings and makes no form", async () => {
  const g = globalThis as any;
  const calls: string[] = [];
  const saved = { fetch: g.fetch, location: g.location, alert: g.alert, document: g.document, DOMParser: g.DOMParser, CSS: g.CSS };
  const appended: any[] = [];
  const node = () => ({ style: {}, append: (...n: any[]) => appended.push(...n), remove() {}, set innerHTML(_v: string) {} });
  g.location = { hostname: "apricot.socialsolutions.com" };
  g.alert = (m: string) => { throw new Error("alert: " + m); };
  g.CSS = { escape: (s: string) => s };
  g.document = { querySelector: () => null, createElement: () => node(), body: { append: (n: any) => appended.push(n) } };
  const labelled = { ...PANEL[1]!, id: "h1" };
  g.DOMParser = class { parseFromString() { return { querySelectorAll: () => [labelled, PANEL[0], PANEL[2], PANEL[3]], querySelector: (q: string) => (q.includes("h1") ? { textContent: " Hint text " } : null) }; } };
  g.fetch = async (path: string, init: any = {}) => {
    calls.push(`${init.method ?? "GET"} ${path}`);
    if (path === "/formdesign/new/state_id/new") return { url: "https://x.socialsolutions.com/formdesign/index/state_id/9", text: async () => '<meta name="csrf-token" content="tok">' };
    return { status: 200, text: async () => "<div></div>" };
  };
  const { learnScript } = await import("../src/web/pages/alpha/send");
  try {
    await (0, eval)(learnScript([1, 6]));
    await new Promise((r) => setTimeout(r, 0));
  } finally {
    Object.assign(g, saved);
  }
  expect(calls).toEqual(["GET /formdesign/new/state_id/new", "POST /formdesign/addfield/field_type/1/field_id/6/tier2/", "POST /formdesign/addfield/field_type/6/field_id/7/tier2/"]);
  const ta = appended.find((n) => typeof n.value === "string");
  const catalog = JSON.parse(ta.value);
  expect(Object.keys(catalog.types)).toEqual(["1", "6"]);
  const defs = catalog.types["1"];
  expect(defs.find((d: any) => d.property === "hint").label).toBe("Hint text");
  expect(defs.find((d: any) => d.property === "secure_field")).toMatchObject({ kind: "checkbox", default: 0 });
  expect(defs.find((d: any) => d.property === "layout")).toMatchObject({ kind: "radio", default: "h", choices: [{ value: "v" }, { value: "h" }] });
});

test("a Tier 2 form: the first draft under its parent, addfield with tier2, the designer's sort position", async () => {
  const { calls, alerts } = await run({ signedIn: true, minimal: false, parentId: 16, tier2Path: "/formdesign/new/parent_id/16/state_id/new" });
  expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([
    "GET /formdesign/new/state_id/new/parent_id/16", // a Tier 1 draft: passed over
    "GET /formdesign/new/parent_id/16/state_id/new",
    "POST /formdesign/addfield/field_type/1/field_id/6/tier2/1",
    "POST /formdesign/addfield/field_type/69/field_id/7/tier2/1",
    "POST /formdesign/save/type/save/state_id/226/parent_id/16/modify_template/false",
    "POST /formdesign/save/type/publish/state_id/226/parent_id/16/modify_template/false",
  ]);
  const sent = JSON.parse(decodeURIComponent(calls[5]!.body!.replace(/^form_data=/, "")));
  expect(sent.state_id).toBe("226");
  expect(sent.sort_order).toBe("4");
  expect(alerts[0]).toContain("published");
});

test("a Tier 2 form with no Tier 2 draft: stops, saves and publishes nothing", async () => {
  const { calls, alerts } = await run({ signedIn: true, minimal: false, parentId: 16 });
  expect(calls.every((c) => c.method === "GET")).toBe(true);
  expect(calls.length).toBe(3);
  expect(alerts[0]).toContain("didn't open a Tier 2 draft");
});
