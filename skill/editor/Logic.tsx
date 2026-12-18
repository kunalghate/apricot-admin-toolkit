// Form logic on the editor page: the form's rules under its sections, as on the toolkit's Forms page
// (src/web/pages/alpha/FormLogic.tsx). Keep the two the same. Here rules are kept in the spec's words (fields
// by ref or label, options by label), so Claude reads what the page wrote; compile checks them, and its
// problems say what's unfinished.
import { useEffect, useRef, useState } from "react";
import { ACTION_KEYS, CONDITION_KEYS, RULE_KEYS, type Problem } from "../../src/formkit/compile";
import { builderOps, findAction, findOp, joinLogic, normalizeLogic, OPS, own, RULE_KIND, time24, valueText, type OpDef } from "../../src/formkit/rules";
import { findType, optionStyle } from "../../src/formkit/fieldtypes";
import type { SpecAction, SpecCondition, SpecField, SpecForm, SpecRule } from "../../src/formkit/spec";

const loose = (s: unknown) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "");
const allFields = (form: SpecForm) => form.sections.flatMap((s) => (s.rows ?? []).flat());
const refOf = (f: SpecField) => f.ref ?? f.label;
const secure = (f: SpecField) => {
  const v = (f.settings as Record<string, unknown> | undefined)?.secure_field;
  return v === 1 || v === "1" || v === true;
};
/** The kind a rule can test this field as (rules.ts RULE_KIND), or undefined. */
export const kindOf = (f: SpecField): string | undefined => {
  const t = findType(f.type);
  return t && !secure(f) ? RULE_KIND[t.id] : undefined;
};
/** The field a rule names, by ref or label, as compile matches them. */
export const fieldNamed = (form: SpecForm, name: unknown) => {
  const k = loose(name);
  return k ? allFields(form).find((f) => loose(f.ref) === k || loose(f.label) === k) : undefined;
};
/** A choice field's options: label and value (a masked option's "Label|Value"; others the label twice). */
const pairs = (f: SpecField): { label: string; value: string }[] => {
  const t = findType(f.type);
  const list = Array.isArray(f.options) ? f.options : f.options && typeof f.options === "object" && "proposed" in f.options ? f.options.proposed : [];
  const paired = t ? optionStyle(t.id) === "paired" : false;
  return list
    .map((o) => {
      if (typeof o === "object") return { label: o.label, value: String(o.value ?? o.label) };
      const x = String(o), i = paired ? x.lastIndexOf("|") : -1;
      return i < 0 ? { label: x, value: x } : { label: x.slice(0, i), value: x.slice(i + 1) };
    })
    .filter((p) => p.label !== "");
};
/** A choice field's options as people see them: their labels. */
const labels = (f: SpecField) => pairs(f).map((p) => p.label);

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const text = (x: unknown) => (x === undefined || x === null ? "" : String(x).trim());
const pickKeys = (raw: Record<string, unknown>, table: Record<string, string>) => {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    const key = own(table, loose(k));
    if (key && out[key] === undefined) out[key] = v;
  }
  return out;
};

/**
 * A rule as the builder edits it: the spec's plain keys ({ field, op, value } and { action, field|section }),
 * operators by their names, a masked field's options by label, times as "HH:MM", one target per action, and
 * "match"/"logic" only when they say something. Claude may write the forgiving forms compile accepts
 * ({ "show": "Branch" }, "isNot", ">="); the builder turns a rule into this when it's opened.
 */
export function plainRule(raw: unknown, form: SpecForm): SpecRule {
  const r = isObj(raw) ? pickKeys(raw, RULE_KEYS) : {};
  const list = (x: unknown) => (Array.isArray(x) ? x : isObj(x) ? [x] : []);
  const when: SpecCondition[] = list(r.when).map((rc) => {
    const c = isObj(rc) ? pickKeys(rc, CONDITION_KEYS) : {};
    let word = "", value: unknown;
    if (c.op !== undefined) [word, value] = [text(c.op), c.value];
    else if (c.is !== undefined) [word, value] = ["equals", c.is];
    else if (c.isNot !== undefined) [word, value] = ["not equals", c.isNot];
    else if (c.anyOf !== undefined) [word, value] = ["any of", c.anyOf];
    else if (c.noneOf !== undefined) [word, value] = ["none of", c.noneOf];
    const o = word ? findOp(word) : undefined;
    const f = fieldNamed(form, c.field);
    const kind = f ? kindOf(f) : undefined;
    const out: SpecCondition = { field: text(c.field), op: o?.name ?? word };
    if (value === undefined || value === null || o?.value === "none") return out;
    const one = (x: unknown): string | number => {
      if (typeof x !== "string" && typeof x !== "number") return text(x);
      if (kind === "time") return time24(String(x)) ?? x;
      if (kind === "masked" && f && (o?.cmp === "=" || o?.value === "list")) {
        const ps = pairs(f);
        if (!ps.some((p) => p.label === String(x))) return ps.find((p) => p.value === String(x))?.label ?? x;
      }
      return x;
    };
    if (o?.value === "days") out.value = /^\d+$/.test(text(value)) ? Number(text(value)) : one(value);
    else if (o?.value === "two" && typeof value === "string") out.value = value.split(/\s*(?:\||and|,)\s*/i).map(one);
    else if (o?.value === "list" && !Array.isArray(value)) out.value = text(value) ? [one(value)] : [];
    else out.value = Array.isArray(value) ? value.map(one) : one(value);
    return out;
  });
  const then: SpecAction[] = [];
  for (const ra of list(r.then)) {
    if (!isObj(ra)) continue;
    const names = (v: unknown) => (Array.isArray(v) ? v.map(text) : [text(v)]).filter(Boolean);
    const entries = Object.entries(ra);
    const key = (k: string) => own(ACTION_KEYS, loose(k));
    const actionV = entries.find(([k]) => key(k) === "action")?.[1];
    if (actionV !== undefined) {
      const word = findAction(text(actionV)) ?? text(actionV);
      let any = false;
      for (const [k, v] of entries) {
        if (key(k) === "field") for (const n of names(v)) { then.push({ action: word, field: n }); any = true; }
        if (key(k) === "section") for (const n of names(v)) { then.push({ action: word, section: n }); any = true; }
      }
      if (!any) then.push({ action: word });
    } else {
      const short = entries.find(([k]) => loose(k) === "hide" || findAction(k));
      if (!short) { then.push({ action: "" }); continue; }
      const word = findAction(short[0]) ?? short[0];
      for (const n of names(short[1])) {
        const onSection = !fieldNamed(form, n) && form.sections.some((s) => loose(s.name) === loose(n));
        then.push(onSection ? { action: word, section: n } : { action: word, field: n });
      }
    }
  }
  const out: SpecRule = { ...(typeof r.name === "string" && r.name ? { name: r.name } : text(r.name) ? { name: text(r.name) } : {}), when, then };
  const n = when.length;
  const any = ["any", "or"].includes(loose(r.match));
  const logic = text(r.logic) ? normalizeLogic(text(r.logic), n) ?? text(r.logic) : "";
  if (logic && n > 1 && logic !== joinLogic(n, false)) {
    if (logic === joinLogic(n, true)) out.match = "any";
    else out.logic = logic;
  } else if (!logic && any) out.match = "any";
  const note = isObj(raw) ? pickKeys(raw, RULE_KEYS).note : undefined;
  if (note !== undefined) (out as unknown as Record<string, unknown>).note = note;
  return out;
}

const FIELD_ACTIONS: [string, string][] = [["show", "Show"], ["require", "Require"], ["lock", "Lock"], ["highlight", "Highlight"]];
const SECTION_ACTIONS: [string, string][] = [["show", "Show"], ["expand", "Expand"], ["scroll to", "Scroll to"], ["require", "Require every field in"], ["lock", "Lock every field in"]];
const SECTION_VERB: Record<string, string> = { show: "show section", expand: "expand section", "scroll to": "scroll to section", require: "require every field in section", lock: "lock every field in section" };

type Mode = "all" | "any" | "mix";
const modeOf = (r: SpecRule): Mode => {
  const n = r.when?.length ?? 0;
  if (r.logic && n > 1) return loose(r.logic) === loose(joinLogic(n, false)) ? "all" : loose(r.logic) === loose(joinLogic(n, true)) ? "any" : "mix";
  return r.match === "any" ? "any" : "all";
};

/** A rule problem in the builder's words: without the rule's name in front, starting with a capital. */
const say = (m: string) => {
  const x = m.replace(/^Rule "[^"]*": /, "");
  return x.charAt(0).toUpperCase() + x.slice(1);
};

const opOfCondition = (c: SpecCondition): OpDef | undefined => (c.op ? findOp(String(c.op)) : undefined);

/** A rule in words: "When Veteran Status equals "Yes": show Branch, show section Military Service." */
export function ruleWords(raw: SpecRule, form: SpecForm): string {
  const r = plainRule(raw, form);
  const parts = (r.when ?? []).map((c) => {
    if (!c.field) return "…";
    const o = opOfCondition(c);
    if (!o) return `${c.field} …`;
    const empty = c.value === undefined || c.value === "" || (Array.isArray(c.value) && !c.value.filter((x) => x !== "").length);
    if (o.value !== "none" && o.value !== "checked" && empty) return `${c.field} ${o.name} …`;
    return `${c.field} ${o.name}${o.value === "none" || o.value === "checked" ? "" : valueText(c.value, o.name)}`;
  });
  const mode = modeOf(r);
  const logic = !parts.length ? "…" : mode === "mix" ? r.logic!.replace(/\d+/g, (k) => parts[Number(k) - 1] ?? k) : parts.join(mode === "any" ? " or " : " and ");
  const acts = (r.then ?? []).map((a) => {
    const w = findAction(String(a.action ?? "")) ?? a.action;
    if (a.section !== undefined) return `${SECTION_VERB[w] ?? w} ${a.section}`;
    return a.field ? `${w} ${a.field}` : "…";
  });
  return `When ${logic}: ${acts.length ? acts.join(", ") : "…"}.`;
}

/** What the rules show, by loose name: fields (ref or label) and sections. */
export function shownByRules(form: SpecForm): { fields: Set<string>; sections: Set<string> } {
  const fields = new Set<string>(), sections = new Set<string>();
  for (const raw of form.rules ?? [])
    for (const a of plainRule(raw, form).then) {
      if (findAction(String(a.action ?? "")) !== "show") continue;
      if (a.section !== undefined) sections.add(loose(a.section));
      else if (a.field) {
        const f = fieldNamed(form, a.field);
        if (f) fields.add(loose(refOf(f)));
      }
    }
  return { fields, sections };
}
export const isShown = (shown: { fields: Set<string> }, f: SpecField) => shown.fields.has(loose(refOf(f)));
export const sectionShown = (shown: { sections: Set<string> }, name: string) => shown.sections.has(loose(name));

/** The rules that test or change a field, by name. */
export function rulesUsing(form: SpecForm, f: SpecField): string[] {
  const k = loose(refOf(f)), l = loose(f.label);
  const hit = (x: unknown) => loose(x) === k || loose(x) === l;
  return (form.rules ?? []).flatMap((raw, i) => {
    const r = plainRule(raw, form);
    return r.when.some((c) => hit(c.field)) || r.then.some((a) => a.field !== undefined && hit(a.field)) ? [r.name || `Rule ${i + 1}`] : [];
  });
}

export function LogicArea({ form, index, problems, open, setOpen, onChange }: {
  form: SpecForm;
  /** The form's place in the spec, for problem paths. */
  index: number;
  problems: Problem[];
  /** The rule being edited. */
  open: number | null;
  setOpen: (i: number | null) => void;
  /** Changes the form (on a copy the page keeps for undo). */
  onChange: (fn: (f: SpecForm) => void) => void;
}) {
  const rules = form.rules ?? [];
  const ruleProblems = (ri: number) => problems.filter((p) => p.level !== "warning" && (p.path === `forms[${index}].rules[${ri}]` || p.path.startsWith(`forms[${index}].rules[${ri}].`) || p.path.startsWith(`forms[${index}].rules[${ri}][`)));
  const add = () => {
    const taken = new Set(rules.map((r) => loose(plainRule(r, form).name)));
    let k = rules.length + 1;
    while (taken.has(`rule${k}`)) k++;
    onChange((f) => { f.rules = [...(f.rules ?? []), { name: `Rule ${k}`, when: [{ field: "", op: "" }], then: [{ action: "show" }] }]; });
    setOpen(rules.length);
  };
  const remove = (i: number) => {
    onChange((f) => { f.rules!.splice(i, 1); if (!f.rules!.length) delete f.rules; });
    setOpen(null);
  };
  const hasFields = allFields(form).length > 0;

  return (
    <div className="logic" id="form-logic">
      <div className="logichead">
        <h3>Form logic</h3>
        <span className="muted small">{rules.length} rule{rules.length === 1 ? "" : "s"}</span>
        <button onClick={add} disabled={!hasFields} title={hasFields ? "" : "Add fields first"}>Add a rule</button>
      </div>
      {!rules.length && <p className="muted small">Rules show, require, lock or highlight fields and sections, based on the answers on the form. For example: when Veteran Status is Yes, show Branch of Service.</p>}
      {rules.map((r, i) => {
        const ps = ruleProblems(i);
        return open === i ? (
          <RuleEditor key={i} rule={r} form={form} problems={ps} onChange={(fn) => onChange((f) => fn(f.rules![i]!))} onDone={() => setOpen(null)} onRemove={() => remove(i)} />
        ) : (
          <div key={i} className="rule" onClick={() => setOpen(i)}>
            <div className="what">
              <b>{plainRule(r, form).name || `Rule ${i + 1}`}</b>
              <div>{ruleWords(r, form)}</div>
              {ps.length > 0 && <div className="unfinished">Not finished: {say(ps[0]!.message)}</div>}
            </div>
            <span className="btns" onClick={(e) => e.stopPropagation()}>
              <button className="link" onClick={() => setOpen(i)}>Edit</button>
              <button className="link" onClick={() => remove(i)}>Delete</button>
            </span>
          </div>
        );
      })}
      <p className="muted small">Apricot's rules can't hide anything. A field or section that a rule shows starts hidden, and the form is created with form logic on.</p>
    </div>
  );
}

function RuleEditor({ rule: r, form, problems, onChange, onDone, onRemove }: {
  rule: SpecRule;
  form: SpecForm;
  problems: Problem[];
  onChange: (fn: (r: SpecRule) => void) => void;
  onDone: () => void;
  onRemove: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, []);
  // On opening, Claude's shorthand becomes the plain form the rows edit. Only then: later edits are the
  // builder's own, and tidying them while someone types would fight the typing.
  useEffect(() => {
    const plain = plainRule(r, form);
    if (JSON.stringify(plain) !== JSON.stringify(r)) onChange((x) => { for (const k of Object.keys(x)) delete (x as unknown as Record<string, unknown>)[k]; Object.assign(x, plain); });
  }, []);
  const when = r.when ?? [];
  const then = r.then ?? [];
  const n = when.length;
  // "A mix" stays chosen until "All" or "Any" is, even while its logic reads like one of them.
  const [mixing, setMixing] = useState(modeOf(r) === "mix");
  const mode: Mode = mixing && n > 1 ? "mix" : modeOf(r);
  const setMode = (m: Mode) => {
    setMixing(m === "mix");
    onChange((x) => {
      const start = x.logic || joinLogic(n, x.match === "any");
      delete x.match;
      delete x.logic;
      if (m === "any") x.match = "any";
      if (m === "mix") x.logic = start;
    });
  };
  const fields = allFields(form);

  return (
    <div className="ruleedit" ref={box}>
      <label>Name<input value={r.name ?? ""} placeholder="Such as Military details" onChange={(e) => onChange((x) => { x.name = e.target.value; })} /></label>
      <div className="lab">When</div>
      {when.map((c, ci) => (
        <ConditionRow
          key={ci}
          number={n > 1 ? ci + 1 : undefined}
          condition={c}
          form={form}
          fields={fields}
          onChange={(nc) => onChange((x) => { x.when[ci] = nc; })}
          onRemove={n > 1 ? () => onChange((x) => { x.when.splice(ci, 1); }) : undefined}
        />
      ))}
      <div className="lrow">
        <button className="link" onClick={() => onChange((x) => { x.when = [...(x.when ?? []), { field: "", op: "" }]; })}>Add a condition</button>
        {n > 1 && (
          <span className="seg" role="radiogroup" aria-label="How the conditions combine">
            {([["all", "All of these"], ["any", "Any of these"], ["mix", "A mix"]] as [Mode, string][]).map(([m, label]) => (
              <button key={m} role="radio" aria-checked={mode === m} className={mode === m ? "on" : ""} onClick={() => setMode(m)}>{label}</button>
            ))}
          </span>
        )}
      </div>
      {n > 1 && mode === "mix" && (
        <div className="lrow">
          <input className="mono" aria-label="Combination" value={r.logic ?? ""} placeholder="1 and (2 or 3)" onChange={(e) => onChange((x) => { x.logic = e.target.value; })} />
          <span className="muted small">The condition numbers, with "and", "or" and brackets: 1 and (2 or 3).</span>
        </div>
      )}
      <div className="lab">Then</div>
      {then.map((a, ai) => (
        <ActionRow key={ai} action={a} form={form} fields={fields} onChange={(na) => onChange((x) => { x.then[ai] = na; })} onRemove={then.length > 1 ? () => onChange((x) => { x.then.splice(ai, 1); }) : undefined} />
      ))}
      <div className="lrow"><button className="link" onClick={() => onChange((x) => { x.then = [...(x.then ?? []), { action: "show" }]; })}>Add an action</button></div>
      {problems.length > 0 && (
        <ul className="warn ruleproblems">
          {problems.map((p, i) => <li key={i}>{say(p.message)}</li>)}
        </ul>
      )}
      <div className="lrow">
        <button className="primary" onClick={onDone}>Done</button>
        <button className="link" onClick={onRemove}>Delete the rule</button>
      </div>
    </div>
  );
}

function ConditionRow({ number, condition: c, form, fields, onChange, onRemove }: {
  number?: number;
  condition: SpecCondition;
  form: SpecForm;
  fields: SpecField[];
  onChange: (c: SpecCondition) => void;
  onRemove?: () => void;
}) {
  const f = fieldNamed(form, c.field);
  const kind = f ? kindOf(f) : undefined;
  const o = opOfCondition(c);
  const ops = kind ? builderOps(kind) : [];
  if (o && kind && o.kinds.includes(kind) && !ops.includes(o)) ops.push(o);
  const testable = fields.filter((x) => kindOf(x));
  const pickField = (ref: string) => {
    const nf = fieldNamed(form, ref)!;
    const k = kindOf(nf)!;
    const keep = o && o.kinds.includes(k) && o.value !== "checked" ? o : k === "date" ? OPS.find((x) => x.name === "within the last")! : builderOps(k)[0]!;
    onChange({ field: ref, op: keep.name });
  };
  const pickOp = (name: string) => {
    const no = OPS.find((x) => x.name === name)!;
    const same = !!o && o.value === no.value && (o.cmp === "=") === (no.cmp === "=");
    onChange(same && c.value !== undefined ? { field: c.field, op: no.name, value: c.value } : { field: c.field, op: no.name });
  };
  const setValue = (value: SpecCondition["value"]) => onChange(value === undefined ? { field: c.field, op: c.op } : { field: c.field, op: c.op, value });
  const current = f ? refOf(f) : c.field;
  const list = !!(f && kind && o && o.value === "list");

  return (
    <div className="cond">
      <span className="num">{number ?? ""}</span>
      <select aria-label="Field" value={current} onChange={(e) => pickField(e.target.value)}>
        {!current && <option value="">Pick a field</option>}
        {current && !f && <option value={current}>{current} (not on the form)</option>}
        {f && !kindOf(f) && <option value={current}>{f.label} (rules can't test it)</option>}
        {testable.map((x) => <option key={refOf(x)} value={refOf(x)}>{x.label}</option>)}
      </select>
      {f && kind ? (
        <select className="test" aria-label="Test" value={o?.name ?? ""} onChange={(e) => pickOp(e.target.value)}>
          {!o && <option value="">Pick a test</option>}
          {ops.map((x) => <option key={x.name} value={x.name}>{x.name}</option>)}
        </select>
      ) : <span />}
      {f && kind && o && !list && o.value !== "none" && o.value !== "checked" ? <ValueInput field={f} kind={kind} op={o} value={c.value} onChange={setValue} /> : <span className="novalue" />}
      {onRemove ? <button className="x" aria-label="Remove the condition" title="Remove the condition" onClick={onRemove}>×</button> : <span />}
      {list && <ValueInput field={f!} kind={kind!} op={o!} value={c.value} onChange={setValue} />}
    </div>
  );
}

/** The value of a condition, in the spec's words: an option's label, a number, text, a time, two of them, or days. */
function ValueInput({ field: f, kind, op: o, value, onChange }: { field: SpecField; kind: string; op: OpDef; value: SpecCondition["value"]; onChange: (v: SpecCondition["value"]) => void }) {
  const opts = labels(f);
  const num = (s: string) => (/^-?\d+(\.\d+)?$/.test(s.trim()) ? Number(s) : s);
  const pad = (t: string) => (/^\d:/.test(t) ? `0${t}` : t);
  const str = (v: unknown) => (v === undefined || v === null ? "" : String(v));
  switch (o.value) {
    case "none":
    case "checked":
      return null;
    case "days":
      return (
        <span className="days">
          <input aria-label="Days" inputMode="numeric" placeholder="30" value={str(value)} onChange={(e) => { const d = e.target.value.replace(/\D/g, ""); onChange(d ? Number(d) : undefined); }} /> days
        </span>
      );
    case "list": {
      const picked = new Set((Array.isArray(value) ? value : value === undefined || value === "" ? [] : [value]).map(String));
      if (!opts.length) return <input className="listtext" aria-label="Options" placeholder="Options, separated by commas" value={[...picked].join(", ")} onChange={(e) => onChange(e.target.value.split(",").map((x) => x.trim()).filter(Boolean))} />;
      const toggle = (x: string) => {
        const next = new Set(picked);
        if (next.has(x)) next.delete(x);
        else next.add(x);
        onChange(opts.filter((y) => next.has(y)));
      };
      return (
        <div className="chips" role="group" aria-label="Options">
          {opts.map((x) => <button key={x} aria-pressed={picked.has(x)} className={picked.has(x) ? "chip on" : "chip"} onClick={() => toggle(x)}>{x}</button>)}
        </div>
      );
    }
    case "two": {
      const [a = "", b = ""] = Array.isArray(value) ? value.map(str) : [];
      const time = kind === "time";
      const set = (x: string, y: string) => onChange(time ? [x, y] : [num(x), num(y)]);
      return (
        <span className="two">
          <input aria-label="From" type={time ? "time" : "text"} inputMode={time ? undefined : "decimal"} value={time ? pad(a) : a} onChange={(e) => set(e.target.value, b)} />
          and
          <input aria-label="To" type={time ? "time" : "text"} inputMode={time ? undefined : "decimal"} value={time ? pad(b) : b} onChange={(e) => set(a, e.target.value)} />
        </span>
      );
    }
    case "one": {
      const v = str(Array.isArray(value) ? value[0] : value);
      if (o.cmp === "=" && (kind === "select" || kind === "masked") && opts.length)
        return (
          <select aria-label="Option" value={opts.includes(v) ? v : ""} onChange={(e) => onChange(e.target.value)}>
            <option value="">{v && !opts.includes(v) ? `${v} (not an option)` : "Pick an option"}</option>
            {opts.map((x) => <option key={x} value={x}>{x}</option>)}
          </select>
        );
      if (kind === "time") return <input aria-label="Time" type="time" value={pad(v)} onChange={(e) => onChange(e.target.value)} />;
      const number = kind === "number" || kind === "masked";
      return <input aria-label="Value" inputMode={number ? "decimal" : undefined} placeholder={number ? "A number" : "Text"} value={v} onChange={(e) => onChange(number ? num(e.target.value) : e.target.value)} />;
    }
  }
}

function ActionRow({ action: a, form, fields, onChange, onRemove }: { action: SpecAction; form: SpecForm; fields: SpecField[]; onChange: (a: SpecAction) => void; onRemove?: () => void }) {
  const word = findAction(String(a.action ?? ""));
  const onSection = a.section !== undefined;
  const list = onSection ? SECTION_ACTIONS : FIELD_ACTIONS;
  const f = !onSection && a.field ? fieldNamed(form, a.field) : undefined;
  const target = onSection ? `s:${a.section}` : f ? `f:${refOf(f)}` : a.field ? `f:${a.field}` : "";
  const pick = (v: string) => {
    const section = v.startsWith("s:");
    const action = word && (section ? SECTION_ACTIONS : FIELD_ACTIONS).some(([k]) => k === word) ? word : "show";
    onChange(section ? { action, section: v.slice(2) } : { action, field: v.slice(2) });
  };
  return (
    <div className="act">
      <span className="num" />
      <select aria-label="Action" value={list.some(([k]) => k === word) ? word : ""} onChange={(e) => onChange({ ...a, action: e.target.value })}>
        {!list.some(([k]) => k === word) && <option value="">Pick an action</option>}
        {list.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
      </select>
      <select aria-label="Field or section" value={target} onChange={(e) => pick(e.target.value)}>
        {!target && <option value="">Pick a field or section</option>}
        {a.field && !f && <option value={target}>{a.field} (not on the form)</option>}
        {onSection && !form.sections.some((s) => loose(s.name) === loose(a.section)) && <option value={target}>Section: {a.section} (not on the form)</option>}
        <optgroup label="Fields">{fields.filter((x) => !secure(x)).map((x) => <option key={refOf(x)} value={`f:${refOf(x)}`}>{x.label}</option>)}</optgroup>
        <optgroup label="Sections">{form.sections.map((s, i) => <option key={i} value={`s:${s.name}`}>Section: {s.name}</option>)}</optgroup>
      </select>
      {onRemove ? <button className="x" aria-label="Remove the action" title="Remove the action" onClick={onRemove}>×</button> : <span />}
    </div>
  );
}
