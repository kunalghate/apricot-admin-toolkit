// Form logic on the Forms page: the form's rules, under its sections, as Apricot's Form Designer has them.
// A rule's conditions test fields on the form; its actions show, require, lock or highlight fields and
// sections. Rules are kept the way Apricot stores them (layout.ts DRule); rules.ts knows what each kind of
// field can be tested with and checks every rule (ruleIssues).
import { useEffect, useRef, useState } from "react";
import { GitBranch, Pencil, Plus, Trash2, X } from "lucide-react";
import { Button, cx, Input, plural } from "../../components/ui";
import { Combobox } from "../../components/Combobox";
import { builderOps, cmpOf, joinLogic, opOf, OPS, optionPairs, ruleKind, specCondition, valueText, isSecure } from "../../../formkit/rules";
import { typeName, type DField, type DRule, type DRuleAction, type DRuleCondition, type DSection } from "./layout";

const FIELD_ACTIONS: [string, string][] = [["unhide", "Show"], ["require_field", "Require"], ["lock_field", "Lock"], ["highlight", "Highlight"]];
const SECTION_ACTIONS: [string, string][] = [["unhide", "Show"], ["expand", "Expand"], ["scroll", "Scroll to"], ["require_fields", "Require every field in"], ["lock_fields", "Lock every field in"]];
/** The same action on the other kind of target, when a rule's target changes between a field and a section. */
const SWAP: Record<string, string> = { require_field: "require_fields", require_fields: "require_field", lock_field: "lock_fields", lock_fields: "lock_field" };

const plainLabel = (f: DField) => (f.type === 28 ? f.label.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim() : f.label) || typeName(f.type);

type Mode = "all" | "any" | "mix";
const modeOf = (r: DRule): Mode => {
  const n = r.conditions.length;
  if (!r.logic || n < 2 || r.logic === joinLogic(n, false)) return "all";
  return r.logic === joinLogic(n, true) ? "any" : "mix";
};
/** The logic for a rule whose conditions changed in number: "all" and "any" follow; a mix stays as typed. */
const relogic = (r: DRule, n: number): string | undefined => {
  const mode = modeOf(r);
  return mode === "all" ? undefined : mode === "any" ? joinLogic(n, true) : r.logic;
};

/** A condition in words: "Veteran Status equals "Yes"". */
function conditionText(c: DRuleCondition, fields: Map<string, DField>): string {
  if (!c.field) return "…";
  const f = fields.get(c.field);
  if (!f) return "(a field that's no longer on the form)";
  const kind = ruleKind(f);
  const o = kind ? opOf(c, kind) : undefined;
  if (!o) return `${plainLabel(f)} …`;
  if (o.value !== "none" && o.value !== "checked" && !(c.value ?? "").replace(/\|/g, "")) return `${plainLabel(f)} ${o.name} …`;
  const x = specCondition(c, f);
  return `${plainLabel(f)} ${x.op}${valueText(x.value, x.op)}`;
}

function actionText(a: DRuleAction, fields: Map<string, DField>, sections: DSection[]): string {
  if (a.section !== undefined) {
    const name = sections.find((s) => s.id === a.section)?.name || "(a section that's no longer on the form)";
    const verb = { unhide: "show section", expand: "expand section", scroll: "scroll to section", require_fields: "require every field in section", lock_fields: "lock every field in section" }[a.action] ?? a.action;
    return `${verb} ${name}`;
  }
  if (!a.field) return "…";
  const f = fields.get(a.field);
  const verb = { unhide: "show", require_field: "require", lock_field: "lock", highlight: "highlight" }[a.action] ?? a.action;
  return `${verb} ${f ? plainLabel(f) : "(a field that's no longer on the form)"}`;
}

/** A rule in words: "When Veteran Status equals "Yes": show Branch, show section Military Service." */
export function ruleSentence(r: DRule, sections: DSection[]): string {
  const fields = new Map(sections.flatMap((s) => s.rows.flat()).map((f) => [f.guid, f]));
  const parts = r.conditions.map((c) => conditionText(c, fields));
  const n = parts.length;
  const logic = !n ? "…" : modeOf(r) === "mix" ? r.logic!.replace(/\d+/g, (k) => parts[Number(k) - 1] ?? k) : parts.join(modeOf(r) === "any" ? " or " : " and ");
  const acts = r.actions.map((a) => actionText(a, fields, sections));
  return `When ${logic}: ${acts.length ? acts.join(", ") : "…"}.`;
}

/** The rules' targets: fields (by GUID) and sections (by id) a rule shows, so they start hidden. */
export function shownByRules(rules: DRule[] | undefined): Set<string> {
  return new Set((rules ?? []).flatMap((r) => r.actions.filter((a) => a.action === "unhide").map((a) => a.section ?? a.field ?? "")));
}

export function FormLogic({ rules, sections, issues, onChange, onFocus }: {
  rules: DRule[];
  sections: DSection[];
  /** ruleIssues for each rule. */
  issues: string[][];
  onChange: (rules: DRule[], typingKey?: string) => void;
  /** Working on rules: nothing on the canvas stays selected (so Delete can't remove a field). */
  onFocus: () => void;
}) {
  const [editing, setEditing] = useState<number | null>(null);
  const fields = sections.flatMap((s) => s.rows.flat());
  const set = (i: number, r: DRule, typingKey?: string) => onChange(rules.map((x, j) => (j === i ? r : x)), typingKey);
  const add = () => {
    const taken = new Set(rules.map((r) => r.name.trim().toLowerCase()));
    let k = rules.length + 1;
    while (taken.has(`rule ${k}`)) k++;
    onChange([...rules, { name: `Rule ${k}`, conditions: [{ field: "", op: "" }], actions: [{ action: "unhide" }] }]);
    setEditing(rules.length);
  };
  const remove = (i: number) => {
    onChange(rules.filter((_, j) => j !== i));
    setEditing(null);
  };

  return (
    <section id="form-logic" className="mt-8 rounded-xl bg-white ring-1 ring-stone-200 shadow-sm scroll-mt-4" onPointerDown={onFocus}>
      <header className="flex items-center gap-2 px-4 py-2.5 border-b border-stone-100">
        <GitBranch className="size-4 text-stone-400" />
        <span className="font-medium text-stone-900">Form logic</span>
        <span className="text-xs text-stone-400">{plural(rules.length, "rule")}</span>
        <div className="ml-auto">
          <Button variant="secondary" size="sm" icon={<Plus className="size-4" />} onClick={add} disabled={!fields.length} title={fields.length ? "" : "Add fields first"}>Add a rule</Button>
        </div>
      </header>
      <div className="px-4 py-3 space-y-2">
        {!rules.length && (
          <p className="text-sm text-stone-500 py-2">
            Rules show, require, lock or highlight fields and sections, based on the answers on the form. For example: when Veteran Status is Yes, show Branch of Service.
          </p>
        )}
        {rules.map((r, i) =>
          editing === i ? (
            <RuleEditor key={i} index={i} rule={r} issues={issues[i] ?? []} fields={fields} sections={sections} onChange={(x, t) => set(i, x, t)} onDone={() => setEditing(null)} onRemove={() => remove(i)} />
          ) : (
            <div key={i} className="group flex items-start gap-3 rounded-lg px-3 py-2.5 ring-1 ring-stone-200 hover:ring-stone-300 cursor-pointer" onClick={() => setEditing(i)}>
              <div className="min-w-0 flex-1 text-sm">
                <div className="font-medium text-stone-800">{r.name.trim() || "Rule with no name"}</div>
                <div className="text-stone-600 break-words">{ruleSentence(r, sections)}</div>
                {!!issues[i]?.length && <div className="text-xs text-amber-700 mt-1">Not finished: {issues[i]![0]}</div>}
              </div>
              <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                <Button variant="ghost" size="sm" icon={<Pencil className="size-3.5" />} onClick={() => setEditing(i)}>Edit</Button>
                <Button variant="ghost" size="sm" icon={<Trash2 className="size-3.5" />} onClick={() => remove(i)} aria-label={`Remove ${r.name}`}>Remove</Button>
              </div>
            </div>
          ),
        )}
      </div>
      <div className="px-4 pb-3 text-xs text-stone-500">
        Apricot's rules can't hide anything. A field or section that a rule shows starts hidden, and the form is created with form logic on.
      </div>
    </section>
  );
}

function RuleEditor({ index, rule: r, issues, fields, sections, onChange, onDone, onRemove }: {
  index: number;
  rule: DRule;
  issues: string[];
  fields: DField[];
  sections: DSection[];
  onChange: (r: DRule, typingKey?: string) => void;
  onDone: () => void;
  onRemove: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, []);
  const n = r.conditions.length;
  // "A mix" is chosen here and stays until "All" or "Any" is: its logic may read like either for a moment.
  const [mixing, setMixing] = useState(modeOf(r) === "mix");
  const mode: Mode = mixing && n > 1 ? "mix" : modeOf(r);
  const setCondition = (ci: number, c: DRuleCondition, typingKey?: string) => onChange({ ...r, conditions: r.conditions.map((x, j) => (j === ci ? c : x)) }, typingKey);
  const setAction = (ai: number, a: DRuleAction) => onChange({ ...r, actions: r.actions.map((x, j) => (j === ai ? a : x)) });
  const testable = fields.filter((f) => ruleKind(f));

  return (
    <div ref={box} className="rounded-lg ring-2 ring-brand-600 p-4 space-y-4 bg-white">
      <div className="flex items-center gap-3">
        <label className="text-xs font-medium text-stone-500 w-16 shrink-0" htmlFor={`rule-name-${index}`}>Name</label>
        <Input id={`rule-name-${index}`} className="h-9 max-w-sm" value={r.name} placeholder="Such as Military details" onChange={(e) => onChange({ ...r, name: e.target.value }, `rule-${index}-name`)} />
      </div>

      <div>
        <div className="text-xs font-semibold uppercase tracking-wide text-stone-400 mb-2">When</div>
        <div className="space-y-2">
          {r.conditions.map((c, ci) => (
            <ConditionRow key={ci} number={n > 1 ? ci + 1 : undefined} condition={c} fields={testable} all={fields} typingKey={`rule-${index}-c${ci}`} onChange={(x, t) => setCondition(ci, x, t)} onRemove={n > 1 ? () => onChange({ ...r, conditions: r.conditions.filter((_, j) => j !== ci), logic: relogic(r, n - 1) }) : undefined} />
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3 mt-2">
          <Button variant="ghost" size="sm" icon={<Plus className="size-4" />} onClick={() => onChange({ ...r, conditions: [...r.conditions, { field: "", op: "" }], logic: relogic(r, n + 1) })}>Add a condition</Button>
          {n > 1 && (
            <div className="flex items-center gap-1 text-sm" role="radiogroup" aria-label="How the conditions combine">
              {([["all", "All of these"], ["any", "Any of these"], ["mix", "A mix"]] as [Mode, string][]).map(([m, label]) => (
                <button
                  key={m}
                  role="radio"
                  aria-checked={mode === m}
                  className={cx("rounded-full px-3 py-1 ring-1 cursor-pointer", mode === m ? "bg-brand-50 ring-brand-300 text-brand-800" : "ring-stone-200 text-stone-600 hover:bg-stone-50")}
                  onClick={() => {
                    setMixing(m === "mix");
                    onChange({ ...r, logic: m === "all" ? undefined : m === "any" ? joinLogic(n, true) : r.logic || joinLogic(n, false) });
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
        {n > 1 && mode === "mix" && (
          <div className="flex items-center gap-3 mt-2">
            <Input className="h-9 max-w-xs font-mono" aria-label="Combination" value={r.logic ?? ""} placeholder="1 and (2 or 3)" onChange={(e) => onChange({ ...r, logic: e.target.value }, `rule-${index}-logic`)} />
            <span className="text-xs text-stone-500">The condition numbers, with "and", "or" and brackets: 1 and (2 or 3).</span>
          </div>
        )}
      </div>

      <div>
        <div className="text-xs font-semibold uppercase tracking-wide text-stone-400 mb-2">Then</div>
        <div className="space-y-2">
          {r.actions.map((a, ai) => (
            <ActionRow key={ai} action={a} fields={fields} sections={sections} onChange={(x) => setAction(ai, x)} onRemove={r.actions.length > 1 ? () => onChange({ ...r, actions: r.actions.filter((_, j) => j !== ai) }) : undefined} />
          ))}
        </div>
        <Button variant="ghost" size="sm" className="mt-2" icon={<Plus className="size-4" />} onClick={() => onChange({ ...r, actions: [...r.actions, { action: "unhide" }] })}>Add an action</Button>
      </div>

      {!!issues.length && (
        <ul className="text-xs text-amber-800 bg-amber-50 rounded-lg px-3 py-2 space-y-0.5">
          {issues.map((m, i) => <li key={i}>{m}</li>)}
        </ul>
      )}
      <div className="flex items-center gap-2">
        <Button size="sm" onClick={onDone}>Done</Button>
        <Button variant="ghost" size="sm" icon={<Trash2 className="size-3.5" />} onClick={onRemove}>Remove the rule</Button>
      </div>
    </div>
  );
}

function ConditionRow({ number, condition: c, fields, all, typingKey, onChange, onRemove }: {
  number?: number;
  condition: DRuleCondition;
  /** The fields a rule can test. */
  fields: DField[];
  all: DField[];
  typingKey: string;
  onChange: (c: DRuleCondition, typingKey?: string) => void;
  onRemove?: () => void;
}) {
  const f = all.find((x) => x.guid === c.field);
  const kind = f ? ruleKind(f) : undefined;
  const ops = kind ? builderOps(kind) : [];
  const o = kind ? opOf(c, kind) : undefined;
  const pickField = (guid: string) => {
    const nf = all.find((x) => x.guid === guid)!;
    const k = ruleKind(nf)!;
    // Keep the test when the new field offers it; otherwise its first (dates: within the last).
    const keep = o && o.kinds.includes(k) && o.value !== "checked" ? o : k === "date" ? OPS.find((x) => x.name === "within the last")! : builderOps(k)[0]!;
    onChange({ field: guid, op: cmpOf(keep, k), ...(keep.not ? { not: true } : {}), value: "" });
  };
  const pickOp = (name: string) => {
    const no = OPS.find((x) => x.name === name)!;
    // The value stays when it means the same to the new test: same shape, and both or neither pick an option.
    const sameShape = !!o && o.value === no.value && (o.cmp === "=") === (no.cmp === "=");
    onChange({ field: c.field, op: cmpOf(no, kind!), ...(no.not ? { not: true } : {}), value: sameShape ? c.value ?? "" : "" });
  };
  const setValue = (value: string, typing = false) => onChange({ ...c, value }, typing ? typingKey : undefined);
  const fieldOptions = fields.map((x) => ({ value: x.guid, label: plainLabel(x) }));
  if (c.field && !f) fieldOptions.unshift({ value: c.field, label: "(no longer on the form)" });

  const remove = onRemove ? (
    <button className="size-7 grid place-items-center rounded-md text-stone-400 hover:text-stone-700 hover:bg-stone-100 cursor-pointer" aria-label="Remove the condition" title="Remove the condition" onClick={onRemove}>
      <X className="size-4" />
    </button>
  ) : <span />;
  const list = !!(f && kind && o && o.value === "list");

  return (
    <div className={ROW_CONDITION}>
      {number !== undefined ? <span className="size-6 rounded-full bg-stone-100 text-stone-500 text-xs grid place-items-center">{number}</span> : <span />}
      <Combobox size="sm" ariaLabel="Field" value={c.field} placeholder="Pick a field" noun="field" options={fieldOptions} onChange={pickField} />
      {f && kind ? <Combobox size="sm" ariaLabel="Test" value={o?.name ?? ""} placeholder="Pick a test" noun="test" searchable={false} options={ops.map((x) => ({ value: x.name, label: x.name }))} onChange={pickOp} /> : <span />}
      {f && kind && o && !list ? <ValueInput field={f} kind={kind} shape={o.value} choice={o.cmp === "=" && (kind === "select" || kind === "masked")} value={c.value ?? ""} onChange={setValue} /> : <span />}
      {remove}
      {list && <div className="col-start-2 col-span-3"><OptionChips field={f!} value={c.value ?? ""} onChange={setValue} /></div>}
      {f && isSecure(f) && <span className="col-start-2 col-span-3 text-xs text-amber-700">A secure field can't be in form logic.</span>}
    </div>
  );
}

// Each row is a grid, so conditions and actions line up: number, field, test, value, remove.
const ROW_CONDITION = "grid grid-cols-[1.5rem_minmax(0,1fr)_9.5rem_minmax(0,1fr)_1.75rem] items-center gap-2";
const ROW_ACTION = "grid grid-cols-[1.5rem_11rem_minmax(0,1fr)_1.75rem] items-center gap-2";
const small = "h-8! text-sm";

/** A list test's options, picked by clicking them. Stored values in the field's own order, joined by "|". */
function OptionChips({ field: f, value, onChange }: { field: DField; value: string; onChange: (value: string) => void }) {
  const options = optionPairs(f);
  const picked = new Set(value.split("|").filter(Boolean));
  const toggle = (v: string) => {
    const next = new Set(picked);
    if (next.has(v)) next.delete(v);
    else next.add(v);
    onChange(options.map((p) => p.value).filter((x) => next.has(x)).join("|"));
  };
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Options">
      {options.map((p) => (
        <button
          key={p.value}
          aria-pressed={picked.has(p.value)}
          className={cx("rounded-full px-2.5 py-0.5 text-xs ring-1 cursor-pointer", picked.has(p.value) ? "bg-brand-700 text-white ring-brand-700" : "ring-stone-200 text-stone-700 hover:bg-stone-50")}
          onClick={() => toggle(p.value)}
        >
          {p.label}
        </button>
      ))}
      {!options.length && <span className="text-xs text-stone-500">{plainLabel(f)} has no options yet.</span>}
    </div>
  );
}

/** The value box of a condition, shaped by its test: an option, a number, text, a time, two of them, or days. */
function ValueInput({ field: f, kind, shape, choice, value, onChange }: {
  field: DField;
  kind: string;
  shape: string;
  choice: boolean;
  value: string;
  onChange: (value: string, typing?: boolean) => void;
}) {
  const options = optionPairs(f);
  const pad = (t: string) => (/^\d:/.test(t) ? `0${t}` : t);
  if (shape === "none" || shape === "checked") return <span />;
  if (shape === "days")
    return (
      <span className="flex items-center gap-2 text-sm text-stone-600">
        <Input className={cx(small, "min-w-0 flex-1")} inputMode="numeric" aria-label="Days" placeholder="30" value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, ""), true)} /> days
      </span>
    );
  if (shape === "two") {
    const [a = "", b = ""] = value.split("|");
    const set = (x: string, y: string) => onChange(`${x}|${y}`, true);
    const time = kind === "time";
    const box = (label: string, v: string, to: (x: string) => void) => (
      <Input className={cx(small, "min-w-0 flex-1 px-2")} type={time ? "time" : "text"} inputMode={time ? undefined : "decimal"} aria-label={label} value={time ? pad(v) : v} onChange={(e) => to(e.target.value)} />
    );
    return (
      <span className="flex items-center gap-1.5 text-sm text-stone-600">
        {box("From", a, (x) => set(x, b))} and {box("To", b, (y) => set(a, y))}
      </span>
    );
  }
  if (choice) return <Combobox size="sm" ariaLabel="Option" value={value} placeholder="Pick an option" noun="option" options={options.map((p) => ({ value: p.value, label: p.label }))} onChange={(v) => onChange(v)} />;
  if (kind === "time") return <Input className={small} type="time" aria-label="Time" value={pad(value)} onChange={(e) => onChange(e.target.value, true)} />;
  const number = kind === "number" || kind === "masked";
  return <Input className={small} inputMode={number ? "decimal" : undefined} aria-label="Value" value={value} placeholder={number ? "A number" : "Text"} onChange={(e) => onChange(e.target.value, true)} />;
}

/** The rules' names that use a field, for its panel. */
export function rulesUsing(rules: DRule[] | undefined, guid: string): string[] {
  return (rules ?? []).filter((r) => r.conditions.some((c) => c.field === guid) || r.actions.some((a) => a.field === guid)).map((r) => r.name.trim() || "Rule with no name");
}

/** What a section's or field's target picker shows, and how a pick changes the action. */
function ActionRow({ action: a, fields, sections, onChange, onRemove }: {
  action: DRuleAction;
  fields: DField[];
  sections: DSection[];
  onChange: (a: DRuleAction) => void;
  onRemove?: () => void;
}) {
  const target = a.section !== undefined ? `s:${a.section}` : a.field ? `f:${a.field}` : "";
  const onSection = a.section !== undefined;
  const actions = onSection ? SECTION_ACTIONS : FIELD_ACTIONS;
  const targets = [
    ...fields.filter((f) => !isSecure(f)).map((f) => ({ value: `f:${f.guid}`, label: plainLabel(f) })),
    ...sections.map((s) => ({ value: `s:${s.id}`, label: `Section: ${s.name || "Untitled section"}` })),
  ];
  if (target && !targets.some((t) => t.value === target)) targets.unshift({ value: target, label: "(no longer on the form)" });
  const pickTarget = (v: string) => {
    const section = v.startsWith("s:");
    const list = section ? SECTION_ACTIONS : FIELD_ACTIONS;
    const swapped = list.some(([k]) => k === a.action) ? a.action : list.some(([k]) => k === SWAP[a.action]) ? SWAP[a.action]! : "unhide";
    onChange(section ? { section: v.slice(2), action: swapped } : { field: v.slice(2), action: swapped });
  };
  return (
    <div className={ROW_ACTION}>
      <span />
      <Combobox size="sm" ariaLabel="Action" value={a.action} placeholder="Pick an action" searchable={false} options={actions.map(([value, label]) => ({ value, label }))} onChange={(v) => onChange({ ...a, action: v })} />
      <Combobox size="sm" ariaLabel="Field or section" value={target} placeholder="Pick a field or section" noun="field or section" options={targets} onChange={pickTarget} />
      {onRemove ? (
        <button className="size-7 grid place-items-center rounded-md text-stone-400 hover:text-stone-700 hover:bg-stone-100 cursor-pointer" aria-label="Remove the action" title="Remove the action" onClick={onRemove}>
          <X className="size-4" />
        </button>
      ) : <span />}
    </div>
  );
}
