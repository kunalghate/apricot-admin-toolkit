// The form builder's editor page: one HTML file the skill makes, with the spec inside. Review the forms,
// drag fields, change types, options and settings, answer the open questions, then copy the script for
// Apricot. Everything runs in the page; nothing is sent anywhere.
import { useEffect, useMemo, useRef, useState } from "react";
import { compile, type Problem } from "../../src/formkit/compile";
import { canonical } from "../../src/formkit/canonical";
import { makeScript, scriptData } from "../../src/formkit/script";
import { findType, optionStyle, ORG_SETTINGS, TYPES, typeInfo, typeSettings } from "../../src/formkit/fieldtypes";
import { CALC_INPUTS, FORM_SETTINGS, MAX_COLUMNS } from "../../src/web/pages/alpha/layout";
import type { Spec, SpecField, SpecForm } from "../../src/formkit/spec";

type Pos = { s: number; r: number; c: number };
type Sel = { kind: "field"; form: number; pos: Pos } | { kind: "form"; form: number } | null;

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
const rowsOf = (f: SpecForm) => f.sections.map((s) => s.rows ?? []);
const COMMON_SETTINGS: [string, string][] = [["searchable", "Searchable"], ["quickView", "Quick View"], ["hidden", "Hidden"], ["readOnly", "Read only"], ["clearOnCopy", "Clear on copy"], ["restricted", "Restricted"]];

/** Turns any spec into the tidy form the editor works on. Specs with errors stay as they are. */
function tidy(spec: unknown): { spec: Spec; raw: boolean } {
  const c = compile(spec);
  if (c.counts.error) return { spec: spec as Spec, raw: true };
  return { spec: canonical(c), raw: false };
}

export function Editor({ initial }: { initial: unknown }) {
  const first = useMemo(() => (initial ? tidy(initial) : null), [initial]);
  const [spec, setSpec] = useState<Spec | null>(first?.spec ?? null);
  const [history, setHistory] = useState<Spec[]>([]);
  const [formIx, setFormIx] = useState(0);
  const [sel, setSel] = useState<Sel>(null);
  const [publish, setPublish] = useState(true);
  const [copied, setCopied] = useState("");
  const [showProblems, setShowProblems] = useState(true);

  const compiled = useMemo(() => (spec ? compile(spec) : null), [spec]);
  const ready = !!compiled && compiled.counts.error === 0 && compiled.counts.needs === 0 && compiled.forms.length > 0;
  const script = useMemo(() => (ready && compiled ? makeScript(scriptData(compiled, publish)) : ""), [ready, compiled, publish]);

  const change = (fn: (s: Spec) => void) => {
    if (!spec) return;
    const next = clone(spec);
    fn(next);
    setHistory((h) => [...h.slice(-50), spec]);
    setSpec(next);
  };
  const undo = () => {
    const prev = history.at(-1);
    if (!prev) return;
    setHistory((h) => h.slice(0, -1));
    setSpec(prev);
    setSel(null);
  };
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "z" && !(e.target as HTMLElement).closest("input,textarea,select")) {
        e.preventDefault();
        undo();
      }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  });

  const flash = (what: string) => {
    setCopied(what);
    setTimeout(() => setCopied(""), 2000);
  };
  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.append(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    flash(what);
  };
  const download = (name: string, text: string) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    a.download = name;
    a.click();
  };

  if (!spec || !compiled) return <Paste onSpec={(s) => setSpec(tidy(s).spec)} />;
  if (first?.raw && compiled.counts.error) {
    return (
      <div className="page">
        <h1>The spec has errors</h1>
        <p>Ask Claude to fix them and make this page again.</p>
        <Problems problems={compiled.problems} onPick={() => {}} />
      </div>
    );
  }

  const form = spec.forms[formIx] ?? spec.forms[0]!;
  const fi = spec.forms.indexOf(form);
  const problemsAt = (form: number, pos?: Pos) =>
    compiled.problems.filter((p) => {
      const m = /^forms\[(\d+)\](?:\.sections\[(\d+)\]\.rows\[(\d+)\]\[(\d+)\])?/.exec(p.path);
      if (!m || Number(m[1]) !== form) return false;
      if (!pos) return m[2] === undefined;
      return Number(m[2]) === pos.s && Number(m[3]) === pos.r && Number(m[4]) === pos.c;
    });
  const pick = (p: Problem) => {
    const m = /^forms\[(\d+)\](?:\.sections\[(\d+)\]\.rows\[(\d+)\]\[(\d+)\])?/.exec(p.path);
    if (!m) return;
    setFormIx(Number(m[1]));
    setSel(m[2] !== undefined ? { kind: "field", form: Number(m[1]), pos: { s: Number(m[2]), r: Number(m[3]), c: Number(m[4]) } } : { kind: "form", form: Number(m[1]) });
  };
  const field = sel?.kind === "field" && sel.form === fi ? form.sections[sel.pos.s]?.rows?.[sel.pos.r]?.[sel.pos.c] : undefined;

  const move = (from: Pos, to: { s: number; r: number; c?: number }) =>
    change((s) => {
      const rows = rowsOf(s.forms[fi]!);
      const f = rows[from.s]![from.r]![from.c]!;
      if (to.c !== undefined && rows[to.s]![to.r]!.length >= MAX_COLUMNS && !(from.s === to.s && from.r === to.r)) return;
      rows[from.s]![from.r]!.splice(from.c, 1);
      let { r, c } = to;
      if (from.s === to.s && from.r === r && c !== undefined && from.c < c) c--;
      const emptied = rows[from.s]![from.r]!.length === 0;
      if (emptied) {
        rows[from.s]!.splice(from.r, 1);
        if (from.s === to.s && from.r < r) r--;
        if (from.s === to.s && from.r === r && c !== undefined) c = undefined;
      }
      if (c === undefined) rows[to.s]!.splice(r, 0, [f]);
      else rows[to.s]![r]!.splice(c, 0, f);
      setSel(null);
    });

  return (
    <div className="app">
      <header>
        <div className="title">
          <b>Apricot form builder</b>
          <span className="muted">{spec.forms.length} form{spec.forms.length === 1 ? "" : "s"} · {compiled.forms.reduce((a, f) => a + f.design.sections.flatMap((s) => s.rows.flat()).length, 0)} fields</span>
        </div>
        <div className="status">
          {compiled.counts.error > 0 && <span className="pill red">{compiled.counts.error} to fix</span>}
          {compiled.counts.needs > 0 && <span className="pill amber">{compiled.counts.needs} question{compiled.counts.needs === 1 ? "" : "s"}</span>}
          {compiled.counts.warning > 0 && <span className="pill">{compiled.counts.warning} note{compiled.counts.warning === 1 ? "" : "s"}</span>}
          {ready && <span className="pill green">Ready</span>}
        </div>
        <div className="actions">
          <button disabled={!history.length} onClick={undo}>Undo</button>
          <button onClick={() => copy(JSON.stringify(spec, null, 1), "spec")}>{copied === "spec" ? "Copied" : "Copy the spec for Claude"}</button>
          <button onClick={() => download(`${slug(spec.forms[0]?.name ?? "form")}-spec.json`, JSON.stringify(spec, null, 1))}>Download the spec</button>
        </div>
      </header>

      <nav className="tabs">
        {spec.forms.map((f, i) => (
          <button key={i} className={i === fi ? "tab on" : "tab"} onClick={() => { setFormIx(i); setSel({ kind: "form", form: i }); }}>
            {f.name || "Untitled"} <span className="muted">{Number(f.tier ?? (f.parent ? 2 : 1)) === 2 ? "Tier 2" : "Tier 1"}</span>
            {problemsAt(i).length + compiled.problems.filter((p) => p.path.startsWith(`forms[${i}].`) && p.level !== "warning").length > 0 && <span className="dot" />}
          </button>
        ))}
        <button className="tab add" onClick={() => change((s) => { s.forms.push({ name: `New Tier 2 form ${s.forms.length + 1}`, tier: 2, parent: s.forms.find((x) => Number(x.tier ?? (x.parent ? 2 : 1)) === 1)?.name, sections: [{ name: "Main", rows: [[{ label: "Date", type: "Date", required: true }]] }] }); setFormIx(s.forms.length - 1); setSel({ kind: "form", form: s.forms.length - 1 }); })}>
          Add a Tier 2 form
        </button>
      </nav>

      <main>
        <section className="canvas">
          <div className="formhead" onClick={() => setSel({ kind: "form", form: fi })}>
            <h2>{form.name || "Untitled form"}</h2>
            <span className="muted">Form settings</span>
          </div>
          {form.sections.map((sec, si) => (
            <div className="section" key={si}>
              <div className="sechead">
                <input className="secname" value={sec.name} onChange={(e) => change((s) => { s.forms[fi]!.sections[si]!.name = e.target.value; })} />
                <span className="secbtns">
                  <button disabled={si === 0} onClick={() => change((s) => { const a = s.forms[fi]!.sections; [a[si - 1], a[si]] = [a[si]!, a[si - 1]!]; })}>Up</button>
                  <button disabled={si === form.sections.length - 1} onClick={() => change((s) => { const a = s.forms[fi]!.sections; [a[si + 1], a[si]] = [a[si]!, a[si + 1]!]; })}>Down</button>
                  <button onClick={() => change((s) => { s.forms[fi]!.sections.splice(si, 1); setSel(null); })} disabled={form.sections.length === 1}>Delete section</button>
                </span>
              </div>
              {(sec.rows ?? []).map((row, ri) => (
                <div key={ri}>
                  <RowGap onDrop={(from) => move(from, { s: si, r: ri })} />
                  <div className="row">
                    {row.map((f, ci) => {
                      const pos = { s: si, r: ri, c: ci };
                      const ps = problemsAt(fi, pos);
                      const on = sel?.kind === "field" && sel.form === fi && sel.pos.s === si && sel.pos.r === ri && sel.pos.c === ci;
                      return (
                        <Card key={ci} f={f} pos={pos} on={on} problems={ps} onClick={() => setSel({ kind: "field", form: fi, pos })} onDrop={(from, side) => move(from, { s: si, r: ri, c: ci + (side === "right" ? 1 : 0) })} />
                      );
                    })}
                  </div>
                </div>
              ))}
              <RowGap last onDrop={(from) => move(from, { s: si, r: (sec.rows ?? []).length })} />
              <AddField onAdd={(type) => change((s) => { const rows = s.forms[fi]!.sections[si]!.rows!; const t = findType(type)!; const nf: SpecField = { label: t.label, type: t.label }; if (optionStyle(t.id) && optionStyle(t.id) !== "milestones") nf.options = "unknown"; rows.push([nf]); setSel({ kind: "field", form: fi, pos: { s: si, r: rows.length - 1, c: 0 } }); })} />
            </div>
          ))}
          <button className="addsection" onClick={() => change((s) => { s.forms[fi]!.sections.push({ name: `Section ${s.forms[fi]!.sections.length + 1}`, rows: [] }); })}>Add a section</button>
        </section>

        <aside>
          {field && sel?.kind === "field" ? (
            <FieldPanel
              key={`${fi}-${sel.pos.s}-${sel.pos.r}-${sel.pos.c}`}
              f={field}
              form={form}
              tier2={Number(form.tier ?? (form.parent ? 2 : 1)) === 2}
              problems={problemsAt(fi, sel.pos)}
              onChange={(patch) => change((s) => { const row = s.forms[fi]!.sections[sel.pos.s]!.rows![sel.pos.r]!; row[sel.pos.c] = clean({ ...row[sel.pos.c]!, ...patch }); })}
              onRemove={() => change((s) => { const rows = s.forms[fi]!.sections[sel.pos.s]!.rows!; rows[sel.pos.r]!.splice(sel.pos.c, 1); if (!rows[sel.pos.r]!.length) rows.splice(sel.pos.r, 1); setSel(null); })}
            />
          ) : sel?.kind === "form" || !sel ? (
            <FormPanel
              form={form}
              forms={spec.forms}
              index={fi}
              problems={problemsAt(fi)}
              onChange={(patch) => change((s) => { s.forms[fi] = clean({ ...s.forms[fi]!, ...patch }) as SpecForm; })}
              onRemove={spec.forms.length > 1 ? () => change((s) => { s.forms.splice(fi, 1); setFormIx(0); setSel(null); }) : undefined}
            />
          ) : null}

          <div className="box send">
            <h3>Create in Apricot</h3>
            <label className="check"><input type="radio" checked={publish} onChange={() => setPublish(true)} /> Create and publish</label>
            <label className="check"><input type="radio" checked={!publish} onChange={() => setPublish(false)} /> Save as drafts only</label>
            {!ready && <p className="warn">{compiled.counts.error ? "Fix the problems first." : `Answer the ${compiled.counts.needs} question${compiled.counts.needs === 1 ? "" : "s"} first.`}</p>}
            <button className="primary" disabled={!ready} onClick={() => copy(script, "script")}>{copied === "script" ? "Copied" : "Copy the script"}</button>
            <ol className="steps">
              <li>Open Apricot in Chrome or Edge and sign in to the organization.</li>
              <li>Open the console: F12, or Cmd+Option+J on a Mac.</li>
              <li>If the browser asks, type <code>allow pasting</code> and press Enter.</li>
              <li>Paste the script and press Enter. It asks before it changes anything.</li>
              <li>Copy the report it shows and paste it back to Claude.</li>
            </ol>
          </div>
        </aside>
      </main>

      {compiled.problems.length > 0 && (
        <footer className={showProblems ? "" : "closed"}>
          <button className="toggle" onClick={() => setShowProblems(!showProblems)}>{showProblems ? "Hide" : "Show"} questions and notes ({compiled.problems.length})</button>
          {showProblems && <Problems problems={compiled.problems} onPick={pick} />}
        </footer>
      )}
    </div>
  );
}

function slug(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "form";
}

/** Drops keys whose value is undefined, so the spec stays tidy. */
function clean<T extends object>(x: T): T {
  return Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined)) as T;
}

function Problems({ problems, onPick }: { problems: Problem[]; onPick: (p: Problem) => void }) {
  const order = { error: 0, needs: 1, warning: 2 };
  return (
    <ul className="problems">
      {[...problems].sort((a, b) => order[a.level] - order[b.level]).map((p, i) => (
        <li key={i} className={p.level} onClick={() => onPick(p)}>
          <b>{p.level === "error" ? "Fix" : p.level === "needs" ? "Question" : "Note"}</b> {p.form && <span className="muted">{p.form}: </span>}
          {p.message}
        </li>
      ))}
    </ul>
  );
}

function Card({ f, pos, on, problems, onClick, onDrop }: { f: SpecField; pos: Pos; on: boolean; problems: Problem[]; onClick: () => void; onDrop: (from: Pos, side: "left" | "right") => void }) {
  const [side, setSide] = useState<"left" | "right" | null>(null);
  const t = findType(f.type);
  const level = problems.some((p) => p.level === "error") ? "error" : problems.some((p) => p.level === "needs") ? "needs" : "";
  const opts = Array.isArray(f.options) ? f.options : null;
  return (
    <div
      className={`card ${on ? "on" : ""} ${level} ${side ? `drop-${side}` : ""}`}
      draggable
      onDragStart={(e) => e.dataTransfer.setData("text/plain", JSON.stringify(pos))}
      onDragOver={(e) => {
        e.preventDefault();
        const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
        setSide(e.clientX - r.left < r.width / 2 ? "left" : "right");
      }}
      onDragLeave={() => setSide(null)}
      onDrop={(e) => {
        e.preventDefault();
        const s = side ?? "right";
        setSide(null);
        try {
          onDrop(JSON.parse(e.dataTransfer.getData("text/plain")), s);
        } catch {}
      }}
      onClick={onClick}
    >
      <div className="label">{f.label}{f.required && <span className="req">*</span>}</div>
      <div className="type">{t?.label ?? String(f.type)}{f.duplicate && " · duplicate check"}</div>
      {opts && <div className="opts">{opts.slice(0, 4).map((o) => (typeof o === "object" ? o.label : String(o).split("|")[0])).join(", ")}{opts.length > 4 ? ` +${opts.length - 4}` : ""}</div>}
      {f.options === "unknown" || (typeof f.options === "object" && f.options && "unknown" in f.options) ? <div className="badge amber">Needs options</div> : null}
      {typeof f.options === "object" && f.options && "proposed" in f.options ? <div className="badge amber">Confirm options</div> : null}
      {level === "error" && <div className="badge red">Fix</div>}
    </div>
  );
}

function RowGap({ onDrop, last }: { onDrop: (from: Pos) => void; last?: boolean }) {
  const [over, setOver] = useState(false);
  return (
    <div
      className={`gap ${over ? "over" : ""} ${last ? "last" : ""}`}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        try {
          onDrop(JSON.parse(e.dataTransfer.getData("text/plain")));
        } catch {}
      }}
    >
      {last && over ? "New row" : ""}
    </div>
  );
}

function AddField({ onAdd }: { onAdd: (type: string) => void }) {
  return (
    <select className="addfield" value="" onChange={(e) => e.target.value && onAdd(e.target.value)}>
      <option value="">Add a field…</option>
      {groups().map(([g, ts]) => (
        <optgroup key={g} label={g}>
          {ts.map((t) => <option key={t.id} value={t.label}>{t.label}</option>)}
        </optgroup>
      ))}
    </select>
  );
}

const groups = () => {
  const m = new Map<string, typeof TYPES>();
  for (const t of TYPES) m.set(t.group, [...(m.get(t.group) ?? []), t]);
  return [...m];
};

function FieldPanel({ f, form, tier2, problems, onChange, onRemove }: { f: SpecField; form: SpecForm; tier2: boolean; problems: Problem[]; onChange: (p: Partial<SpecField>) => void; onRemove: () => void }) {
  const t = findType(f.type);
  const style = t ? optionStyle(t.id) : null;
  const defs = t ? typeSettings(t.id).filter((d) => !ORG_SETTINGS.has(d.property) && d.kind !== "hidden" && d.kind !== "field" && d.property !== "restricted_description") : [];
  const settings = (f.settings ?? {}) as Record<string, unknown>;
  const setSetting = (k: string, v: unknown) => {
    const next = { ...settings, [k]: v };
    if (v === undefined || v === "") delete next[k];
    onChange({ settings: Object.keys(next).length ? next : undefined });
  };
  const optionText = (o: SpecField["options"]) => {
    const list = Array.isArray(o) ? o : o && typeof o === "object" && "proposed" in o ? o.proposed : [];
    return list.map((x) => (typeof x === "object" ? (x.value !== undefined ? `${x.label}|${x.value}` : x.label) : String(x))).join("\n");
  };
  const [opts, setOpts] = useState(optionText(f.options));
  const unknown = f.options === "unknown" || (typeof f.options === "object" && !!f.options && "unknown" in f.options);
  const proposed = typeof f.options === "object" && !!f.options && !Array.isArray(f.options) && "proposed" in f.options ? f.options : null;
  const all = rowsOf(form).flat(2);
  const calc = t ? CALC_INPUTS[t.id] : undefined;

  const changeType = (label: string) => {
    const nt = findType(label)!;
    const patch: Partial<SpecField> = { type: nt.label };
    const ns = optionStyle(nt.id);
    if (!ns) patch.options = undefined;
    else if (!style || (ns === "paired") !== (style === "paired")) patch.options = ns === "milestones" ? [] : "unknown";
    if (!CALC_INPUTS[nt.id]) patch.inputs = undefined;
    else if (!calc) patch.inputs = CALC_INPUTS[nt.id]!.slots.map(() => "");
    if (![38, 49, 50].includes(nt.id)) patch.linkTo = undefined;
    const keep = new Set(typeSettings(nt.id).map((d) => d.property).concat(COMMON_SETTINGS.map(([k]) => k), ["tooltip"]));
    const ns2 = Object.fromEntries(Object.entries(settings).filter(([k]) => keep.has(k)));
    patch.settings = Object.keys(ns2).length ? ns2 : undefined;
    onChange(patch);
  };

  return (
    <div className="box">
      <h3>Field</h3>
      {problems.map((p, i) => <p key={i} className={p.level === "warning" ? "note" : "warn"}>{p.message}{p.fix ? ` ${p.fix}` : ""}</p>)}
      {(f.source || f.note) && (
        <p className="note">{f.source && <>From: {f.source}. </>}{f.note}</p>
      )}
      <label>Label<input value={f.label} onChange={(e) => onChange({ label: e.target.value })} /></label>
      <label>
        Type
        <select value={t?.label ?? ""} onChange={(e) => changeType(e.target.value)}>
          {!t && <option value="">{String(f.type)}</option>}
          {groups().map(([g, ts]) => (
            <optgroup key={g} label={g}>
              {ts.map((x) => <option key={x.id} value={x.label}>{x.label}</option>)}
            </optgroup>
          ))}
        </select>
      </label>
      {t && <p className="muted small">{t.use}{t.setup ? ` In Apricot afterwards: ${t.setup}` : ""}</p>}
      <label className="check"><input type="checkbox" checked={!!f.required} onChange={(e) => onChange({ required: e.target.checked || undefined })} /> Required</label>
      <label className="check"><input type="checkbox" checked={!!f.duplicate} onChange={(e) => onChange({ duplicate: e.target.checked || undefined })} /> Part of the duplicate check{tier2 ? " (Tier 2: not every type)" : ""}</label>

      {style && (
        <div className="opts-edit">
          <label>
            {style === "paired" ? "Options, one per line, as Label|Value" : style === "milestones" ? "Levels, one per line (up to 10, highest first)" : "Options, one per line"}
            <textarea rows={Math.min(12, Math.max(4, opts.split("\n").length + 1))} value={opts} onChange={(e) => setOpts(e.target.value)} placeholder={unknown ? "Not known yet. Type the options here." : ""} />
          </label>
          {proposed && <p className="muted small">Check the proposed options, then select Use these options.</p>}
          <button onClick={() => onChange({ options: opts.split("\n").map((x) => x.trim()).filter(Boolean) })} disabled={!opts.trim()}>Use these options</button>
        </div>
      )}

      {calc && (
        <div>
          {(f.inputs ?? calc.slots.map(() => "")).map((v, i) => {
            const slot = calc.slots[i] ?? calc.slots[0]!;
            return (
              <label key={i}>
                {calc.slots[i]?.label ?? `Field ${i + 1}`}
                <select value={v} onChange={(e) => { const ins = [...(f.inputs ?? calc.slots.map(() => ""))]; ins[i] = e.target.value; onChange({ inputs: ins }); }}>
                  <option value="">Select a {slot.ref} field</option>
                  {all.filter((x) => x !== f).map((x, j) => <option key={j} value={x.ref ?? x.label}>{x.label} ({findType(x.type)?.label})</option>)}
                </select>
              </label>
            );
          })}
          {calc.more && <button onClick={() => onChange({ inputs: [...(f.inputs ?? []), ""] })}>Add an input</button>}
        </div>
      )}
      {t && [38, 49, 50].includes(t.id) && (
        <label>{t.id === 38 ? "Links to the form" : "Reads from the form"} (name or Apricot form ID)<input value={f.linkTo === undefined ? "" : String(f.linkTo)} onChange={(e) => onChange({ linkTo: e.target.value === "" ? undefined : /^\d+$/.test(e.target.value) ? Number(e.target.value) : e.target.value })} /></label>
      )}

      <details>
        <summary>Settings</summary>
        {COMMON_SETTINGS.map(([k, l]) => (
          <label key={k} className="check"><input type="checkbox" checked={settings[k] !== undefined ? !!settings[k] : k === "searchable"} onChange={(e) => setSetting(k, e.target.checked === (k === "searchable") ? undefined : e.target.checked)} /> {l}</label>
        ))}
        <label>Tooltip<input value={String(settings.tooltip ?? f.tooltip ?? "")} onChange={(e) => { onChange({ tooltip: undefined }); setSetting("tooltip", e.target.value || undefined); }} /></label>
        {defs.map((d) => {
          const v = settings[d.property] ?? (d.property === "hint" ? f.hint : d.property === "default_value" ? f.default : d.property === "minimum_value" ? f.min : d.property === "maximum_value" ? f.max : d.property === "char_limit" ? f.charLimit : undefined);
          const set = (x: unknown) => {
            const shortcut = ({ hint: "hint", default_value: "default", minimum_value: "min", maximum_value: "max", char_limit: "charLimit" } as Record<string, keyof SpecField>)[d.property];
            if (shortcut && f[shortcut] !== undefined) onChange({ [shortcut]: undefined } as Partial<SpecField>);
            setSetting(d.property, x);
          };
          if (d.kind === "checkbox") return <label key={d.property} className="check"><input type="checkbox" checked={v !== undefined ? v === 1 || v === true || v === "1" : d.default === 1} onChange={(e) => set(e.target.checked ? 1 : 0)} /> {d.label}</label>;
          if (d.kind === "select" || d.kind === "radio")
            return (
              <label key={d.property}>{d.label}
                <select value={String(v ?? d.default ?? "")} onChange={(e) => set(e.target.value)}>
                  {(d.choices ?? []).map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                </select>
              </label>
            );
          return <label key={d.property}>{d.label}<input value={v === undefined ? "" : String(v)} placeholder={d.default ? String(d.default) : ""} onChange={(e) => set(e.target.value || undefined)} /></label>;
        })}
      </details>
      <button className="danger" onClick={onRemove}>Delete field</button>
    </div>
  );
}

function FormPanel({ form, forms, index, problems, onChange, onRemove }: { form: SpecForm; forms: SpecForm[]; index: number; problems: Problem[]; onChange: (p: Partial<SpecForm>) => void; onRemove?: () => void }) {
  const tier = Number(form.tier ?? (form.parent ? 2 : 1));
  const s = (form.settings ?? {}) as Record<string, unknown>;
  const others = forms.filter((f, i) => i !== index && Number(f.tier ?? (f.parent ? 2 : 1)) === 1).map((f) => f.name);
  const parentText = typeof form.parent === "string" ? form.parent : typeof form.parent === "number" ? String(form.parent) : form.parent?.name ?? (form.parent?.id ? String(form.parent.id) : "");
  const fields = rowsOf(form).flat(2).filter((f) => f.required);
  return (
    <div className="box">
      <h3>Form</h3>
      {problems.map((p, i) => <p key={i} className={p.level === "warning" ? "note" : "warn"}>{p.message}{p.fix ? ` ${p.fix}` : ""}</p>)}
      <label>Name<input value={form.name} onChange={(e) => onChange({ name: e.target.value })} /></label>
      <label>
        Tier
        <select value={tier} onChange={(e) => onChange(e.target.value === "2" ? { tier: 2, parent: form.parent ?? others[0] } : { tier: undefined, parent: undefined })}>
          <option value={1}>Tier 1</option>
          <option value={2}>Tier 2 (records under a Tier 1 record)</option>
        </select>
      </label>
      {tier === 2 && (
        <label>
          Its Tier 1 form: a form here, or the name or form ID of one in Apricot
          <input list="parents" value={parentText} onChange={(e) => onChange({ parent: e.target.value === "" ? undefined : /^\d+$/.test(e.target.value) ? { id: Number(e.target.value) } : e.target.value })} />
          <datalist id="parents">{others.map((n) => <option key={n} value={n} />)}</datalist>
        </label>
      )}
      <label>Description<textarea rows={2} value={form.description ?? ""} onChange={(e) => onChange({ description: e.target.value || undefined })} /></label>
      <label>
        Record name
        <select value={form.recordName ?? ""} onChange={(e) => onChange({ recordName: e.target.value || undefined })}>
          <option value="">Record ID (Apricot's default)</option>
          <option value="Creation Date">Creation Date</option>
          <option value="Modification Date">Modification Date</option>
          {fields.map((f, i) => <option key={i} value={f.ref ?? f.label}>{f.label}</option>)}
        </select>
      </label>
      <p className="muted small">The record name can be a required field.</p>
      <details open>
        <summary>Form settings</summary>
        {FORM_SETTINGS.filter((d) => !d.tier2 || tier === 2).map((d) => {
          const v = s[d.key] ?? s[d.label];
          const set = (x: unknown) => {
            const next = { ...s };
            delete next[d.label];
            if (x === undefined || x === d.default) delete next[d.key];
            else next[d.key] = x;
            onChange({ settings: Object.keys(next).length ? next : undefined });
          };
          if (d.kind === "flag") return <label key={d.key} className="check" title={d.note}><input type="checkbox" checked={v !== undefined ? v === 1 || v === true : d.default === 1} onChange={(e) => set(e.target.checked ? 1 : 0)} /> {d.label}</label>;
          if (d.kind === "number") return <label key={d.key}>{d.label}<input type="number" min={0} value={String(v ?? d.default)} onChange={(e) => set(Number(e.target.value))} /></label>;
          return (
            <label key={d.key}>{d.label}
              <select value={String(v ?? d.default)} onChange={(e) => set(e.target.value)}>
                {d.choices?.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
            </label>
          );
        })}
      </details>
      {onRemove && <button className="danger" onClick={onRemove}>Delete this form</button>}
    </div>
  );
}

function Paste({ onSpec }: { onSpec: (s: unknown) => void }) {
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const ref = useRef<HTMLInputElement>(null);
  const take = (t: string) => {
    try {
      onSpec(JSON.parse(t));
    } catch (e) {
      setErr(`That isn't a spec: ${(e as Error).message}`);
    }
  };
  return (
    <div className="page">
      <h1>Apricot form builder</h1>
      <p>Paste a spec from Claude, or open a spec file.</p>
      <textarea rows={12} value={text} onChange={(e) => setText(e.target.value)} />
      {err && <p className="warn">{err}</p>}
      <p>
        <button className="primary" onClick={() => take(text)} disabled={!text.trim()}>Open</button>{" "}
        <button onClick={() => ref.current?.click()}>Open a file</button>
        <input ref={ref} type="file" accept=".json" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) take(await f.text()); }} />
      </p>
    </div>
  );
}

void typeInfo;
