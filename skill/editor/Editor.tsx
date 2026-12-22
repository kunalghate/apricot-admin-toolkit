// The form builder's editor page: one HTML file the skill makes, with the spec inside. Review the forms,
// drag fields, change types, options and settings, answer the open questions, then copy the script for
// Apricot. Everything runs in the page; nothing is sent anywhere.
import { useEffect, useMemo, useRef, useState } from "react";
import { compile, type Problem } from "../../src/formkit/compile";
import { canonical } from "../../src/formkit/canonical";
import { makeScript, scriptData } from "../../src/formkit/script";
import { designFile } from "../../src/formkit/designfile";
import { FormPreview } from "../../src/formkit/FormPreview";
import { findType, optionStyle, ORG_SETTINGS, TYPES, typeInfo, typeSettings } from "../../src/formkit/fieldtypes";
import { CALC_INPUTS, FORM_SETTINGS, MAX_COLUMNS } from "../../src/web/pages/alpha/layout";
import { isShown, LogicArea, rulesUsing, sectionShown, shownByRules } from "./Logic";
import type { Spec, SpecField, SpecForm } from "../../src/formkit/spec";

type Pos = { s: number; r: number; c: number };
// What the side panel shows. null: the panel is closed and the form has the whole width.
type Sel = { kind: "field"; form: number; pos: Pos } | { kind: "form"; form: number } | { kind: "list" } | null;

// Cards are at least this wide; a row with more fields than fit wraps onto more lines.
const CARD_MIN = 140;
const CARD_MIN_COMPACT = 110;
const COMPACT_BELOW = 640;
const ORDER = { error: 0, needs: 1, warning: 2 } as const;
const PATH = /^forms\[(\d+)\](?:\.sections\[(\d+)\]\.rows\[(\d+)\]\[(\d+)\])?/;
/** A rule's problems: forms[0].rules[2]… */
const RULE_PATH = /^forms\[(\d+)\]\.rules\[(\d+)\]/;

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
const loose = (s: unknown) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "");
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
  const [scriptOpen, setScriptOpen] = useState(false);
  // Text the page couldn't copy (some frames block the clipboard): shown selected, to copy by hand.
  const [manual, setManual] = useState<{ what: "script" | "spec"; text: string } | null>(null);
  const [walk, setWalk] = useState<number | null>(null);
  /** The rule open under Form logic. */
  const [ruleOpen, setRuleOpen] = useState<{ form: number; rule: number } | null>(null);
  const [canvasWidth, setCanvasWidth] = useState(() => window.innerWidth);
  const canvasRef = useRef<HTMLElement | null>(null);

  const compiled = useMemo(() => (spec ? compile(spec) : null), [spec]);
  /** Design: the canvas. Preview: the form as people will fill it in, with form logic working. */
  const [mode, setMode] = useState<"design" | "preview">("design");
  // The shown form on its own, with GUIDs that stay the same while the spec does.
  const previewDesign = useMemo(() => {
    const f = mode === "preview" ? spec?.forms[formIx] ?? spec?.forms[0] : undefined;
    if (!f) return null;
    let n = 0;
    return compile({ forms: [f] }, { newGuid: () => `preview-${n++}` }).forms[0]?.design ?? null;
  }, [mode, spec, formIx]);
  // The questions walk goes through what blocks the script: things to fix first, then questions.
  const open = useMemo(() => (compiled?.problems ?? []).filter((p) => p.level !== "warning").sort((a, b) => ORDER[a.level] - ORDER[b.level]), [compiled]);
  const walkAt = walk === null || !open.length ? null : Math.min(walk, open.length - 1);
  const current = walkAt === null ? null : open[walkAt]!;

  const pick = (p: Problem) => {
    const rm = RULE_PATH.exec(p.path);
    if (rm) {
      setFormIx(Number(rm[1]));
      setSel(null);
      setRuleOpen({ form: Number(rm[1]), rule: Number(rm[2]) });
      return;
    }
    const m = PATH.exec(p.path);
    if (!m) return;
    setFormIx(Number(m[1]));
    setSel(m[2] !== undefined ? { kind: "field", form: Number(m[1]), pos: { s: Number(m[2]), r: Number(m[3]), c: Number(m[4]) } } : { kind: "form", form: Number(m[1]) });
  };
  // Answering a question removes it, so the same place in the list now holds the next one: show it.
  useEffect(() => {
    if (walk !== null && !open.length) setWalk(null);
    else if (current) pick(current);
  }, [walk, current?.path, current?.message, open.length]);
  useEffect(() => {
    document.querySelector(".card.on")?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [sel]);
  // The canvas's own width decides card size and wrapping, so it works the same with the panel open or closed.
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setCanvasWidth(e!.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, [!!spec]);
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
    setRuleOpen(null);
  };
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "z" && !(e.target as HTMLElement).closest("input,textarea,select")) {
        e.preventDefault();
        undo();
      }
      if (e.key === "Escape" && !e.defaultPrevented) {
        if (manual?.what === "spec") setManual(null);
        else if (scriptOpen) setScriptOpen(false);
        else if (sel) setSel(null);
      }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  });

  useEffect(() => { if (!scriptOpen) setManual((m) => (m?.what === "script" ? null : m)); }, [scriptOpen]);
  const flash = (what: string) => {
    setCopied(what);
    setTimeout(() => setCopied(""), 2000);
  };
  const copy = async (text: string, what: "script" | "spec") => {
    let done = false;
    try {
      await navigator.clipboard.writeText(text);
      done = true;
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.append(ta);
      ta.select();
      try { done = document.execCommand("copy"); } catch {}
      ta.remove();
    }
    if (done) { setManual(null); flash(what); }
    else setManual({ what, text });
  };
  const download = (name: string, text: string, type = "application/json") => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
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
  const base = slug(spec.forms[0]?.name ?? "form");
  const fi = spec.forms.indexOf(form);
  const problemsAt = (form: number, pos?: Pos) =>
    compiled.problems.filter((p) => {
      const m = PATH.exec(p.path);
      if (!m || Number(m[1]) !== form) return false;
      if (!pos) return m[2] === undefined && !RULE_PATH.test(p.path);
      return Number(m[2]) === pos.s && Number(m[3]) === pos.r && Number(m[4]) === pos.c;
    });
  const field = sel?.kind === "field" && sel.form === fi ? form.sections[sel.pos.s]?.rows?.[sel.pos.r]?.[sel.pos.c] : undefined;
  const shown = shownByRules(form);
  const rules = form.rules ?? [];
  const unfinished = compiled.problems.some((p) => p.level !== "warning" && RULE_PATH.exec(p.path)?.[1] === String(fi));
  const toLogic = () => document.getElementById("form-logic")?.scrollIntoView({ behavior: "smooth", block: "start" });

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

  const tierOf = (f: SpecForm) => Number(f.tier ?? (f.parent ? 2 : 1));
  const formFlagged = (i: number) => compiled.problems.some((p) => p.level !== "warning" && PATH.exec(p.path)?.[1] === String(i));
  const compact = canvasWidth < COMPACT_BELOW;
  const cardMin = compact ? CARD_MIN_COMPACT : CARD_MIN;
  // The section box takes about 30 px of the canvas; cards have 8 px gaps.
  const wraps = (n: number) => n > 1 && n * cardMin + (n - 1) * 8 > canvasWidth - 30;
  const blocked = compiled.counts.error ? `Fix ${compiled.counts.error === 1 ? "the problem" : `the ${compiled.counts.error} problems`} first.` : `Answer the ${compiled.counts.needs} question${compiled.counts.needs === 1 ? "" : "s"} first.`;
  const startWalk = () => { setScriptOpen(false); setWalk(0); };
  const addTier2 = () => change((s) => { s.forms.push({ name: `New Tier 2 form ${s.forms.length + 1}`, tier: 2, parent: s.forms.find((x) => tierOf(x) === 1)?.name, sections: [{ name: "Main", rows: [[{ label: "Date", type: "Date", required: true }]] }] }); setFormIx(s.forms.length - 1); setSel({ kind: "form", form: s.forms.length - 1 }); });
  const showForm = (i: number) => { setFormIx(i); setRuleOpen(null); if (sel && sel.kind !== "list") setSel({ kind: "form", form: i }); };

  return (
    <div className="app">
      <header>
        <div className="title">
          <b>Apricot form builder</b>
          <span className="muted counts">{spec.forms.length} form{spec.forms.length === 1 ? "" : "s"} · {compiled.forms.reduce((a, f) => a + f.design.sections.flatMap((s) => s.rows.flat()).length, 0)} fields</span>
        </div>
        <div className="status">
          {compiled.counts.error > 0 && <button className="pill red" onClick={startWalk} title="Go through them one at a time">{compiled.counts.error} to fix</button>}
          {compiled.counts.needs > 0 && <button className="pill amber" onClick={startWalk} title="Go through them one at a time">{compiled.counts.needs} question{compiled.counts.needs === 1 ? "" : "s"}</button>}
          {compiled.counts.warning > 0 && <button className="pill" onClick={() => setSel({ kind: "list" })}>{compiled.counts.warning} note{compiled.counts.warning === 1 ? "" : "s"}</button>}
          {ready && <span className="pill green">Ready</span>}
        </div>
        <div className="actions">
          <span className="seg modes" role="group" aria-label="Design or preview">
            {(["design", "preview"] as const).map((m) => (
              <button key={m} className={mode === m ? "on" : ""} aria-pressed={mode === m} title={m === "preview" ? "See the form as people will fill it in" : undefined} onClick={() => { setMode(m); setSel(null); setWalk(null); }}>
                {m === "design" ? "Design" : "Preview"}
              </button>
            ))}
          </span>
          <button disabled={!history.length} onClick={undo} title="Undo (Ctrl+Z)">Undo</button>
          <button className={ready ? "primary" : "primary waiting"} onClick={() => setScriptOpen(true)} title={ready ? "" : blocked}>Get the script</button>
          <Menu items={[
            [copied === "spec" ? "Copied" : "Copy the spec for Claude", () => copy(JSON.stringify(spec, null, 1), "spec")],
            ["Download the spec", () => download(`${base}-spec.json`, JSON.stringify(spec, null, 1))],
            ["Download the design file for the Admin Toolkit", () => download(`${base}-designs.json`, JSON.stringify(designFile(compiled), null, 1))],
            [`Questions and notes (${compiled.problems.length})`, () => setSel({ kind: "list" })],
            ["Add a Tier 2 form", addTier2],
          ]} />
        </div>
      </header>

      <nav className="tabs">
        {spec.forms.map((f, i) => (
          <button key={i} className={i === fi ? "tab on" : "tab"} onClick={() => showForm(i)}>
            {f.name || "Untitled"} <span className="muted">{tierOf(f) === 2 ? "Tier 2" : "Tier 1"}</span>
            {formFlagged(i) && <span className="dot" />}
          </button>
        ))}
        <label className="formpick">
          <span className="muted small">Form</span>
          <select value={fi} onChange={(e) => showForm(Number(e.target.value))}>
            {spec.forms.map((f, i) => <option key={i} value={i}>{f.name || "Untitled"} · Tier {tierOf(f)}{formFlagged(i) ? " · questions" : ""}</option>)}
          </select>
        </label>
        <button className="tab add" onClick={addTier2}>Add a Tier 2 form</button>
      </nav>

      {current && walkAt !== null && (
        <div className="walk" role="status">
          <b>{current.level === "error" ? "Fix" : "Question"} {walkAt + 1} of {open.length}</b>
          <span className="msg">{current.form && <span className="muted">{current.form}: </span>}{current.message} {hintFor(current, fieldAt(spec, current))}</span>
          <span className="walkbtns">
            <button disabled={open.length < 2} onClick={() => setWalk((walkAt - 1 + open.length) % open.length)}>Back</button>
            <button disabled={open.length < 2} onClick={() => setWalk((walkAt + 1) % open.length)}>Next</button>
            <button onClick={() => setWalk(null)}>Done</button>
          </span>
        </div>
      )}

      {mode === "preview" ? (
        <div className="body">
          <section className="canvas preview">
            {previewDesign ? (
              <FormPreview
                key={fi}
                design={previewDesign}
                caption={tierOf(form) === 2 ? `Tier 2 form under ${typeof form.parent === "object" ? form.parent.name ?? `form ${form.parent.id}` : form.parent ?? "its Tier 1 form"}` : "Tier 1 form"}
              />
            ) : (
              <p className="muted">This form can't be previewed until its problems are fixed.</p>
            )}
          </section>
        </div>
      ) : (
      <div className="body">
        <section
          className={compact ? "canvas compact" : "canvas"}
          ref={canvasRef}
          onClick={(e) => { if (!(e.target as HTMLElement).closest(".card,button,input,select,textarea,label,.formhead,.logic")) setSel(null); }}
        >
          <div className="formhead" onClick={() => setSel({ kind: "form", form: fi })}>
            <h2>{form.name || "Untitled form"}</h2>
            <button className="link">Form settings</button>
            <button className="link" onClick={(e) => { e.stopPropagation(); toLogic(); }}>Form logic ({rules.length})</button>
            {unfinished && <span className="warn small">A rule isn't finished</span>}
          </div>
          {form.sections.map((sec, si) => (
            <div className="section" key={si}>
              <div className="sechead">
                <input className="secname" aria-label="Section name" value={sec.name} onChange={(e) => change((s) => { renameSection(s.forms[fi]!, sec.name, e.target.value); s.forms[fi]!.sections[si]!.name = e.target.value; })} />
                {sectionShown(shown, sec.name) && <span className="badge violet" title="It starts hidden. A rule under Form logic shows it.">Shown by a rule</span>}
                <span className="secbtns">
                  <button className="icon" aria-label="Move the section up" title="Move up" disabled={si === 0} onClick={() => change((s) => { const a = s.forms[fi]!.sections; [a[si - 1], a[si]] = [a[si]!, a[si - 1]!]; })}>↑</button>
                  <button className="icon" aria-label="Move the section down" title="Move down" disabled={si === form.sections.length - 1} onClick={() => change((s) => { const a = s.forms[fi]!.sections; [a[si + 1], a[si]] = [a[si]!, a[si + 1]!]; })}>↓</button>
                  <button onClick={() => change((s) => { s.forms[fi]!.sections.splice(si, 1); setSel(null); })} disabled={form.sections.length === 1} title="Delete the section">Delete</button>
                </span>
              </div>
              {(sec.rows ?? []).map((row, ri) => (
                <div key={ri}>
                  <RowGap onDrop={(from) => move(from, { s: si, r: ri })} />
                  {wraps(row.length) && <div className="rowcap">One row in Apricot · {row.length} fields</div>}
                  <div className={wraps(row.length) ? "row wrapped" : "row"}>
                    {row.map((f, ci) => {
                      const pos = { s: si, r: ri, c: ci };
                      const ps = problemsAt(fi, pos);
                      const on = sel?.kind === "field" && sel.form === fi && sel.pos.s === si && sel.pos.r === ri && sel.pos.c === ci;
                      return (
                        <Card key={ci} f={f} pos={pos} on={on} problems={ps} shown={isShown(shown, f)} onClick={() => setSel({ kind: "field", form: fi, pos })} onDrop={(from, side) => move(from, { s: si, r: ri, c: ci + (side === "right" ? 1 : 0) })} />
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
          <LogicArea
            form={form}
            index={fi}
            problems={compiled.problems}
            open={ruleOpen?.form === fi ? ruleOpen.rule : null}
            setOpen={(rule) => { setRuleOpen(rule === null ? null : { form: fi, rule }); if (rule !== null) setSel(null); }}
            onChange={(fn) => change((s) => fn(s.forms[fi]!))}
          />
        </section>

        {sel && (
          <aside className="panel" aria-label="Settings">
            <div className="panelhead">
              <h3>{sel.kind === "field" ? "Field" : sel.kind === "form" ? "Form" : "Questions and notes"}</h3>
              <button className="icon" aria-label="Close" title="Close (Esc)" onClick={() => setSel(null)}>×</button>
            </div>
            {sel.kind === "field" && field ? (
              <FieldPanel
                key={`${fi}-${sel.pos.s}-${sel.pos.r}-${sel.pos.c}`}
                f={field}
                form={form}
                tier2={tierOf(form) === 2}
                problems={problemsAt(fi, sel.pos)}
                rules={rulesUsing(form, field)}
                onShowRules={toLogic}
                onChange={(patch) => change((s) => {
                  const row = s.forms[fi]!.sections[sel.pos.s]!.rows![sel.pos.r]!;
                  const old = row[sel.pos.c]!;
                  row[sel.pos.c] = clean({ ...old, ...patch });
                  if (patch.label !== undefined && !old.ref && old.label) renameField(s.forms[fi]!, old.label, patch.label);
                })}
                onRemove={() => change((s) => { const rows = s.forms[fi]!.sections[sel.pos.s]!.rows!; rows[sel.pos.r]!.splice(sel.pos.c, 1); if (!rows[sel.pos.r]!.length) rows.splice(sel.pos.r, 1); setSel(null); })}
              />
            ) : sel.kind === "form" ? (
              <FormPanel
                form={form}
                forms={spec.forms}
                index={fi}
                problems={problemsAt(fi)}
                onChange={(patch) => change((s) => { s.forms[fi] = clean({ ...s.forms[fi]!, ...patch }) as SpecForm; })}
                onRename={(name, under) => change((s) => {
                  s.forms[fi]!.name = name;
                  for (const i of under) {
                    const t = s.forms[i]!;
                    t.parent = t.parent && typeof t.parent === "object" ? { ...t.parent, name } : name;
                  }
                })}
                onRemove={spec.forms.length > 1 ? () => change((s) => { s.forms.splice(fi, 1); setFormIx(0); setSel(null); }) : undefined}
              />
            ) : sel.kind === "list" ? (
              compiled.problems.length ? <Problems problems={compiled.problems} onPick={pick} /> : <p className="muted">No questions or notes.</p>
            ) : null}
          </aside>
        )}
      </div>
      )}

      {scriptOpen && (
        <div className="scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) setScriptOpen(false); }}>
          <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="script-title">
            <div className="panelhead">
              <h3 id="script-title">Create the forms in Apricot</h3>
              <button className="icon" aria-label="Close" title="Close (Esc)" onClick={() => setScriptOpen(false)} autoFocus>×</button>
            </div>
            <label className="check"><input type="radio" checked={publish} onChange={() => setPublish(true)} /> Create and publish</label>
            <label className="check"><input type="radio" checked={!publish} onChange={() => setPublish(false)} /> Save as drafts only</label>
            {!ready && <p className="warn">{blocked} <button className="link" onClick={startWalk}>Go through them</button></p>}
            <button className="primary wide" disabled={!ready} onClick={() => copy(script, "script")}>{copied === "script" ? "Copied" : "Copy the script"}</button>
            {manual?.what === "script" && ready && <ManualCopy text={script} />}
            <button className="link" disabled={!ready} onClick={() => download(`${base}-apricot-script.js`, script, "text/javascript")}>Download the script as a file</button>
            <ol className="steps">
              <li>Open Apricot in Chrome or Edge and sign in to the organization.</li>
              <li>Open the console: F12, or Cmd+Option+J on a Mac.</li>
              <li>If the browser asks, type <code>allow pasting</code> and press Enter.</li>
              <li>Paste the script and press Enter. It asks before it changes anything.</li>
              <li>Copy the report it shows and paste it back to Claude.</li>
            </ol>
          </div>
        </div>
      )}

      {manual?.what === "spec" && (
        <div className="scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) setManual(null); }}>
          <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="spec-title">
            <div className="panelhead">
              <h3 id="spec-title">Copy the spec for Claude</h3>
              <button className="icon" aria-label="Close" title="Close (Esc)" onClick={() => setManual(null)}>×</button>
            </div>
            <ManualCopy text={manual.text} />
            <p className="muted">Then paste it in the chat with Claude.</p>
          </div>
        </div>
      )}

      {copied && <div className="toast" role="status">{copied === "spec" ? "Copied the spec. Paste it to Claude." : "Copied the script."}</div>}
    </div>
  );
}

/** Shown when the page can't copy: the text, already selected, to copy with the keyboard. */
function ManualCopy({ text }: { text: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { ref.current?.focus(); ref.current?.select(); }, [text]);
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  return (
    <div className="manual">
      <p className="warn">This page isn't allowed to copy. Everything is selected below: press {mac ? "Cmd+C" : "Ctrl+C"} to copy it.</p>
      <textarea ref={ref} readOnly rows={6} value={text} onFocus={(e) => e.currentTarget.select()} aria-label="Text to copy" />
    </div>
  );
}

/** The ⋯ menu: actions used now and then. */
function Menu({ items }: { items: [string, () => void][] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); setOpen(false); } };
    document.addEventListener("mousedown", away);
    window.addEventListener("keydown", esc, true);
    return () => { document.removeEventListener("mousedown", away); window.removeEventListener("keydown", esc, true); };
  }, [open]);
  return (
    <div className="menu" ref={ref}>
      <button className="icon" aria-label="More" title="More" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>⋯</button>
      {open && (
        <div className="menulist" role="menu">
          {items.map(([label, run]) => <button key={label} role="menuitem" onClick={() => { setOpen(false); run(); }}>{label}</button>)}
        </div>
      )}
    </div>
  );
}

/**
 * What a person can do about a problem on this page. A problem's own "fix" is written for Claude (it talks
 * about the spec and asking the user), so the page never shows it.
 */
function hintFor(p: Problem, field?: SpecField): string {
  const tail = p.path.replace(/\[\d+\]$/, "");
  // Notes explain themselves; the one with something to do is a long form name.
  if (p.level === "warning") return /^forms\[\d+\]\.name$/.test(tail) ? "Use a shorter name." : "";
  if (/\.sections\[\d+\]\.name$/.test(tail)) return "Rename one of the sections: select its name above the fields.";
  if (/^forms\[\d+\]\.duplicate$/.test(tail))
    return p.level === "needs" ? "Select the fields that identify a record, such as Name and Date of Birth, and tick Part of the duplicate check." : "Untick Part of the duplicate check on some fields.";
  if (/^forms\[\d+\]\.required$/.test(tail)) return "Select the field every record must have, usually the name, and tick Required. It then goes in Quick View.";
  if (tail.endsWith(".options") && p.level === "error") return "Change the options in the field's settings.";
  if (tail.endsWith(".options")) {
    const proposed = !!field && typeof field.options === "object" && !!field.options && !Array.isArray(field.options) && "proposed" in field.options;
    return proposed ? "Check them in the field's settings, then select Use these options." : "Type them in the field's settings, one per line, then select Use these options.";
  }
  if (tail.endsWith(".parent")) return "Type its Tier 1 form in the form's settings: a form here, or the name or form ID of one in Apricot.";
  if (tail.endsWith(".linkTo")) return "Type the form's name or Apricot form ID in the field's settings.";
  if (tail.endsWith(".label")) return "Change the label in the field's settings.";
  if (/^forms\[\d+\]\.name$/.test(tail)) return "Give each form its own name in the form's settings.";
  if (tail.endsWith(".recordName")) return "Pick another record name in the form's settings, or make the field required.";
  if (tail.endsWith(".inputs")) return "Pick the fields it reads in the field's settings.";
  if (/\.rules(\[|$)/.test(tail)) return "Finish or delete the rule under Form logic, below the form.";
  return "";
}

/** The field a problem's path points at, if any. */
function fieldAt(spec: Spec, p: Problem): SpecField | undefined {
  const m = PATH.exec(p.path);
  return m && m[2] !== undefined ? spec.forms[Number(m[1])]?.sections[Number(m[2])]?.rows?.[Number(m[3])]?.[Number(m[4])] : undefined;
}

function slug(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "form";
}

/** Drops keys whose value is undefined, so the spec stays tidy. */
function clean<T extends object>(x: T): T {
  return Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined)) as T;
}

/** A field's label changed: the record name, calculations and rules that named it follow. Fields with a ref keep it. */
function renameField(form: SpecForm, from: string, to: string) {
  const key = loose(from);
  if (!key || key === loose(to)) return;
  if (loose(form.recordName) === key) form.recordName = to;
  for (const f of rowsOf(form).flat(2)) if (f.inputs) f.inputs = f.inputs.map((x) => (loose(x) === key ? to : x));
  for (const r of form.rules ?? []) {
    for (const c of r.when ?? []) if (loose(c.field) === key) c.field = to;
    for (const a of r.then ?? []) if (a.field !== undefined && loose(a.field) === key) a.field = to;
  }
}

/** A section's name changed: rules that named it follow. */
function renameSection(form: SpecForm, from: string, to: string) {
  const key = loose(from);
  if (!key || key === loose(to)) return;
  for (const r of form.rules ?? []) for (const a of r.then ?? []) if (a.section !== undefined && loose(a.section) === key) a.section = to;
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

function Card({ f, pos, on, problems, shown, onClick, onDrop }: { f: SpecField; pos: Pos; on: boolean; problems: Problem[]; shown: boolean; onClick: () => void; onDrop: (from: Pos, side: "left" | "right") => void }) {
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
      {shown && <div className="badge violet" title="It starts hidden. A rule under Form logic shows it.">Shown by a rule</div>}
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

function FieldPanel({ f, form, tier2, problems, rules, onShowRules, onChange, onRemove }: { f: SpecField; form: SpecForm; tier2: boolean; problems: Problem[]; rules: string[]; onShowRules: () => void; onChange: (p: Partial<SpecField>) => void; onRemove: () => void }) {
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
      {problems.map((p, i) => <p key={i} className={p.level === "warning" ? "note" : "warn"}>{p.message} {hintFor(p, f)}</p>)}
      {(f.source || f.note) && (
        <p className="note">{f.source && <>From: {f.source}. </>}{f.note}</p>
      )}
      {rules.length > 0 && <p className="note">In form logic: {rules.join(", ")}. <button className="link" onClick={onShowRules}>See the rules</button></p>}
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

/**
 * The Tier 2 forms under a form of the spec, by position: their parent is its name (as compile matches it). A
 * parent given by Apricot form ID is a form already in Apricot, so it isn't one of them.
 */
export function formsUnder(forms: SpecForm[], index: number): number[] {
  const name = forms[index]?.name ?? "";
  if (!loose(name)) return [];
  return forms.flatMap((f, i) => {
    const p = f.parent;
    const pName = typeof p === "string" && !/^\d+$/.test(p.trim()) ? p : p && typeof p === "object" && p.id === undefined ? p.name : undefined;
    return i !== index && pName !== undefined && loose(pName) === loose(name) ? [i] : [];
  });
}

function FormPanel({ form, forms, index, problems, onChange, onRename, onRemove }: { form: SpecForm; forms: SpecForm[]; index: number; problems: Problem[]; onChange: (p: Partial<SpecForm>) => void; onRename: (name: string, under: number[]) => void; onRemove?: () => void }) {
  // The Tier 2 forms under this one, found when the name box is entered: they follow every keystroke, even
  // through an empty name.
  const following = useRef<number[] | null>(null);
  const under = formsUnder(forms, index);
  const tier = Number(form.tier ?? (form.parent ? 2 : 1));
  const s = (form.settings ?? {}) as Record<string, unknown>;
  const others = forms.filter((f, i) => i !== index && Number(f.tier ?? (f.parent ? 2 : 1)) === 1).map((f) => f.name);
  const parentText = typeof form.parent === "string" ? form.parent : typeof form.parent === "number" ? String(form.parent) : form.parent?.name ?? (form.parent?.id ? String(form.parent.id) : "");
  const fields = rowsOf(form).flat(2).filter((f) => f.required);
  return (
    <div className="box">
      {problems.map((p, i) => <p key={i} className={p.level === "warning" ? "note" : "warn"}>{p.message} {hintFor(p)}</p>)}
      <label>Name<input value={form.name} onFocus={() => { following.current = formsUnder(forms, index); }} onBlur={() => { following.current = null; }} onChange={(e) => onRename(e.target.value, following.current ?? formsUnder(forms, index))} /></label>
      {under.length > 0 && <p className="muted small">{under.length === 1 ? `${forms[under[0]!]!.name || "A Tier 2 form"} is a Tier 2 form under this one. Renaming this form keeps it under it.` : `${under.length} Tier 2 forms are under this one. Renaming this form keeps them under it.`}</p>}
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
