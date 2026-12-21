// The form as people will fill it in: a working preview of a Design, with form logic. Close to Apricot's data entry
// page, not exact. Shared by the toolkit's Forms page and the skill's editor page, so it has its own styles (CSS below,
// all under .afp) and uses nothing from either page. The logic is in preview.ts.
import { useEffect, useMemo, useRef, useState, type InputHTMLAttributes } from "react";
import type { DField, Design } from "../web/pages/alpha/layout";
import { optionPairs } from "./rules";
import { calculate, effects, isoDate, saveProblems, startAnswers, type Answer, type Answers } from "./preview";

export function FormPreview({ design, caption }: { design: Design; caption?: string }) {
  const now = useMemo(() => new Date(), []);
  const [answers, setAnswers] = useState<Answers>(() => startAnswers(design, now));
  const [tried, setTried] = useState(false);
  const [round, setRound] = useState(0);
  const calcs = useMemo(() => calculate(design.sections, answers), [design.sections, answers]);
  const fx = useMemo(() => effects(design, answers, calcs, now), [design, answers, calcs, now]);
  const problems = useMemo(() => (tried ? saveProblems(design, answers, fx) : {}), [tried, design, answers, fx]);
  const count = Object.keys(problems).length;
  const sectionEls = useRef(new Map<string, HTMLElement>());
  const fieldEls = useRef(new Map<string, HTMLElement>());

  // A rule that scrolls to a section does it when it starts to hold.
  const scrolled = useRef(new Set<string>());
  useEffect(() => {
    for (const id of fx.scrollTo) if (!scrolled.current.has(id)) sectionEls.current.get(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
    scrolled.current = fx.scrollTo;
  }, [fx.scrollTo]);

  const set = (guid: string, a: Answer) => setAnswers((x) => ({ ...x, [guid]: a }));
  const check = () => {
    setTried(true);
    const first = Object.keys(saveProblems(design, answers, fx))[0];
    if (first) fieldEls.current.get(first)?.scrollIntoView({ behavior: "smooth", block: "center" });
  };
  const reset = () => {
    setAnswers(startAnswers(design, now));
    setTried(false);
    setRound((r) => r + 1);
  };
  const rules = design.rules?.length ?? 0;
  const description = typeof design.formProps?.description === "string" ? design.formProps.description.trim() : "";

  return (
    <div className="afp" key={round}>
      <style>{CSS}</style>
      <div className="afp-bar" role="note">
        <span className="afp-chip">Preview</span>
        <span className="afp-note">
          Close to Apricot, not exact. Nothing here is saved.
          {rules > 0 && " Form logic works here: pick answers to see your rules act."}
        </span>
        <span className="afp-btns">
          <button type="button" className="afp-btn" onClick={reset} title="Clear every answer in the preview and start again, as a new record would">Clear form preview</button>
          <button type="button" className="afp-btn primary" onClick={check} title="Check the answers as Apricot does when a record is created: required fields, number limits. Nothing is created or saved.">Test record creation</button>
        </span>
      </div>
      {tried && (
        <div className={count ? "afp-result bad" : "afp-result ok"} role="status">
          {count ? `${count === 1 ? "1 field needs" : `${count} fields need`} attention. Apricot wouldn't create this record yet.` : "The answers pass. Apricot would create this record."}
        </div>
      )}
      <div className="afp-paper">
        <div className="afp-title">
          <h1>{design.name.trim() || "Untitled form"}</h1>
          {caption && <div className="afp-caption">{caption}</div>}
          {description && <p className="afp-desc">{description}</p>}
        </div>
        {design.sections.map((s) =>
          fx.hidden.has(s.id) ? null : (
            <section key={s.id} className="afp-sec" ref={(el) => { if (el) sectionEls.current.set(s.id, el); }}>
              <h2 className="afp-sechead">{s.name.trim() || "Untitled section"}</h2>
              <div className="afp-rows">
                {s.rows.map((row, ri) => {
                  const shown = row.filter((f) => !fx.hidden.has(f.guid) && !NOT_ON_RECORD.includes(f.type));
                  if (!shown.length) return null;
                  return (
                    <div key={ri} className="afp-row">
                      {shown.map((f) => (
                        <div
                          key={f.guid}
                          ref={(el) => { if (el) fieldEls.current.set(f.guid, el); }}
                          className={["afp-field", fx.highlighted.has(f.guid) && "hl", problems[f.guid] && "err", WIDE.includes(f.type) && "wide"].filter(Boolean).join(" ")}
                        >
                          <Field f={f} a={answers[f.guid]} set={(a) => set(f.guid, a)} required={fx.required.has(f.guid)} locked={fx.locked.has(f.guid)} calc={calcs[f.guid]} today={now} />
                          {problems[f.guid] && <div className="afp-msg">{problems[f.guid]}</div>}
                        </div>
                      ))}
                    </div>
                  );
                })}
              </div>
            </section>
          ),
        )}
      </div>
    </div>
  );
}

/** Field types Apricot doesn't show on the record. */
const NOT_ON_RECORD = [40];
/** Field types that need more room. */
const WIDE = [4, 3, 6, 69, 75, 100, 5, 32];

const plain = (html: string) => html.replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li)>/gi, "\n").replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").trim();
const prop = (f: DField, key: string) => String(f.props?.[key] ?? "");

function Field({ f, a, set, required, locked, calc, today }: { f: DField; a: Answer | undefined; set: (a: Answer) => void; required: boolean; locked: boolean; calc: string | undefined; today: Date }) {
  if (f.type === 27) return <div className="afp-text">{f.label}</div>;
  if (f.type === 28) return <div className="afp-text">{plain(f.label)}</div>;
  const id = `afp-${f.guid}`;
  const tip = f.settings?.tooltip?.trim();
  return (
    <>
      <label className="afp-lab" htmlFor={id}>
        {f.label.trim() || "Untitled field"}
        {required && <span className="afp-star" aria-label="required">*</span>}
        {tip && <span className="afp-tip" title={tip} aria-label={tip}>?</span>}
      </label>
      <Control f={f} id={id} a={a} set={set} locked={locked} calc={calc} today={today} />
    </>
  );
}

const text = (a: Answer | undefined) => (typeof a === "string" ? a : "");
const list = (a: Answer | undefined) => (Array.isArray(a) ? a : []);
const parts = (a: Answer | undefined): Record<string, string> => (a && typeof a === "object" && !Array.isArray(a) ? a : {});

function Control({ f, id, a, set, locked, calc, today }: { f: DField; id: string; a: Answer | undefined; set: (a: Answer) => void; locked: boolean; calc: string | undefined; today: Date }) {
  const hint = prop(f, "hint") || undefined;
  const limit = Number(prop(f, "char_limit")) || undefined;
  const input = (type = "text", extra: InputHTMLAttributes<HTMLInputElement> = {}) => (
    <input id={id} className="afp-in" type={type} value={text(a)} placeholder={hint} maxLength={limit} disabled={locked} onChange={(e) => set(e.target.value)} {...extra} />
  );
  const opts = (f.options ?? []).filter((o) => o.trim());
  const fromList = !opts.length && !!prop(f, "lookuplist_id");
  const other = prop(f, "allow_other") === "1";
  const partsOf = (names: [string, string][]) => {
    const p = parts(a);
    return (
      <div className="afp-parts" id={id}>
        {names.map(([k, label]) => (
          <span key={k} className={k === "line1" || k === "line2" || k === "search" ? "afp-part full" : "afp-part"}>
            <input className="afp-in" aria-label={label} value={p[k] ?? ""} disabled={locked} onChange={(e) => set({ ...p, [k]: e.target.value })} />
            <span className="afp-sub">{label}</span>
          </span>
        ))}
      </div>
    );
  };
  const placeholder = (what: string) => <div className="afp-ph" id={id}>{what}</div>;
  const choices = (pairs: { label: string; value: string }[], radio: boolean, across = false) => {
    const picked = list(a);
    return (
      <div className={across ? "afp-opts across" : "afp-opts"} id={id} role={radio ? "radiogroup" : "group"}>
        {pairs.map((p) => (
          <label key={p.value} className="afp-opt">
            <input
              type={radio ? "radio" : "checkbox"}
              name={id}
              disabled={locked}
              checked={radio ? text(a) === p.value : picked.includes(p.value)}
              onChange={(e) => set(radio ? p.value : e.target.checked ? [...picked, p.value] : picked.filter((x) => x !== p.value))}
            />
            {p.label}
          </label>
        ))}
        {radio && prop(f, "clear_selection_enabled") === "1" && text(a) && !locked && (
          <button type="button" className="afp-link" onClick={() => set("")}>Clear</button>
        )}
      </div>
    );
  };
  const select = (pairs: { label: string; value: string }[], first = "Select") => (
    <select id={id} className="afp-in" value={text(a)} disabled={locked} onChange={(e) => set(e.target.value)}>
      <option value="">{first}</option>
      {pairs.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
    </select>
  );
  const plainPairs = (extra = other) => [...opts.map((o) => ({ label: o, value: o })), ...(extra ? [{ label: "Other", value: "Other" }] : [])];
  const readOnly = (value: string | undefined, empty: string) => <div className="afp-in afp-calc" id={id}>{value ? value : <span className="afp-dim">{empty}</span>}</div>;

  switch (f.type) {
    case 1:
    case 16:
      return input("text", f.type === 16 ? { placeholder: hint ?? "###-##-####" } : {});
    case 7:
      return input("url", { placeholder: hint ?? "https://" });
    case 11:
      return input("email");
    case 19:
      return input("tel", { placeholder: hint ?? "(###) ###-####" });
    case 9:
      return input("text", { inputMode: "numeric", placeholder: hint ?? "#####" });
    case 2:
    case 13:
    case 14: {
      const money = f.type === 14 ? (prop(f, "money_type") === "UK" ? "£" : "$") : "";
      const box = input("number", { step: f.type === 2 ? 1 : "any", min: prop(f, "minimum_value") || undefined, max: prop(f, "maximum_value") || undefined });
      return money ? <div className="afp-money"><span>{money}</span>{box}</div> : box;
    }
    case 4:
      return <textarea id={id} className="afp-in" rows={3} value={text(a)} placeholder={hint} maxLength={limit} disabled={locked} onChange={(e) => set(e.target.value)} />;
    case 3:
      return (
        <div>
          <div className="afp-ph">Earlier entries show here. New text is added below them.</div>
          <textarea id={id} className="afp-in afp-gap" rows={2} value={text(a)} placeholder={hint} maxLength={limit} disabled={locked} onChange={(e) => set(e.target.value)} />
        </div>
      );
    case 17: {
      const bound = (which: "earliest" | "latest") => {
        const v = prop(f, `${which}_allowed`);
        return v === "today" ? isoDate(today) : v === "custom" ? prop(f, `${which}_custom_date`) || undefined : undefined;
      };
      return input("date", { min: bound("earliest"), max: bound("latest") });
    }
    case 92: {
      const p = parts(a);
      const style = prop(f, "display_style") || "d_m_y";
      const from = Number(prop(f, "min_year")) || 1970, to = Number(prop(f, "max_year")) || 2030;
      const years = Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => String(to - i));
      const pick = (k: string, label: string, values: [string, string][]) => (
        <span className="afp-part">
          <select className="afp-in" aria-label={label} value={p[k] ?? ""} disabled={locked} onChange={(e) => set({ ...p, [k]: e.target.value })}>
            <option value="">{label}</option>
            {values.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </span>
      );
      return (
        <div className="afp-parts" id={id}>
          {style !== "y" && pick("m", "Month", MONTHS.map((m, i) => [String(i + 1).padStart(2, "0"), m]))}
          {style === "d_m_y" && pick("d", "Day", Array.from({ length: 31 }, (_, i) => [String(i + 1).padStart(2, "0"), String(i + 1)]))}
          {pick("y", "Year", years.map((y) => [y, y]))}
        </div>
      );
    }
    case 30:
      return input("time");
    case 32:
      return partsOf([["date", "Date"], ["time", "Start time"], ["length", "Length"]]);
    case 5: {
      const order: [string, string][] = prop(f, "display_style") === "last" ? [["last", "Last"], ["first", "First"], ["middle", "Middle"]] : [["first", "First"], ["middle", "Middle"], ["last", "Last"]];
      return partsOf(order);
    }
    case 6:
      return partsOf([["line1", "Address line 1"], ["line2", "Address line 2"]]);
    case 69: {
      const on = (k: string) => prop(f, k) === "1";
      return partsOf([
        ["line1", "Address line 1"], ["line2", "Address line 2"], ["city", "City"], ["state", "State"], ["zip", "Zip"], ["county", "County"],
        ...(on("show_country") ? [["country", "Country"] as [string, string]] : []),
        ...(on("show_neighborhood") ? [["neighborhood", "Neighborhood"] as [string, string]] : []),
      ]);
    }
    case 75:
      return partsOf([["search", "Search for an address"], ["postal", "Postal code"], ["country", "Country"]]);
    case 100:
      return partsOf([["line1", "Address"], ["locality", "Locality"], ["country", "Country"]]);
    case 8:
      return select(STATES.map((s) => ({ label: s, value: s })), "Select a state");
    case 22:
      return fromList ? placeholder("Options come from a lookup list in Apricot.") : select(plainPairs());
    case 76:
      return fromList ? placeholder("Options come from a lookup list in Apricot.") : select(optionPairs(f));
    case 24:
      return fromList ? placeholder("Options come from a lookup list in Apricot.") : choices(plainPairs(), true);
    case 77:
      return fromList ? placeholder("Options come from a lookup list in Apricot.") : choices(optionPairs(f), true);
    case 62:
      return fromList ? placeholder("Options come from a lookup list in Apricot.") : choices(optionPairs(f), true, true);
    case 26:
      return fromList ? placeholder("Options come from a lookup list in Apricot.") : choices(plainPairs(), false);
    case 23:
      return fromList ? placeholder("Options come from a lookup list in Apricot.") : <div className="afp-multi">{choices(plainPairs(), false)}</div>;
    case 31: {
      // Level i is worth 10 - i, numbered before empty levels are dropped.
      const levels = (f.options ?? []).map((o, i) => ({ label: o.split("|")[0]?.trim() ?? "", value: String(10 - i) })).filter((x) => x.label).reverse();
      return choices(levels, true);
    }
    case 45:
    case 46:
    case 47:
    case 48:
    case 68:
    case 58:
    case 93:
      return readOnly(calc, "Worked out from other fields");
    case 56:
    case 57:
      return readOnly(calc && /^\d{4}-\d{2}-\d{2}$/.test(calc) ? new Date(`${calc}T00:00`).toLocaleDateString() : calc, "Worked out from other fields");
    case 29:
    case 72:
    case 102:
      return <input id={id} className="afp-file" type="file" multiple={f.type === 102} accept={f.type === 72 ? "image/*" : undefined} disabled={locked} />;
    case 70:
      return <label className="afp-opt"><input id={id} type="checkbox" disabled={locked} checked={text(a) === "1"} onChange={(e) => set(e.target.checked ? "1" : "")} /> Lock this record</label>;
    case 61:
      return <div className="afp-ph afp-sign" id={id}>Signature pad: people sign here in Apricot.</div>;
    case 88:
      return placeholder("A list of your organization's users.");
    case 101:
      return placeholder("A Smart List from your organization.");
    case 49:
    case 50:
      return placeholder("Choices come from a query in Apricot.");
    case 89:
    case 91:
      return placeholder("Filled in by a query in Apricot.");
    case 38:
      return placeholder("Links to records on another form. Pick them in Apricot.");
    case 64:
      return placeholder("Copied from a linked record in Apricot.");
    case 67:
      return placeholder("Creates an Apricot user from this record.");
  }
  return input();
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const STATES = [
  "Alabama", "Alaska", "Arizona", "Arkansas", "California", "Colorado", "Connecticut", "Delaware", "District of Columbia", "Florida", "Georgia", "Hawaii", "Idaho",
  "Illinois", "Indiana", "Iowa", "Kansas", "Kentucky", "Louisiana", "Maine", "Maryland", "Massachusetts", "Michigan", "Minnesota", "Mississippi", "Missouri", "Montana",
  "Nebraska", "Nevada", "New Hampshire", "New Jersey", "New Mexico", "New York", "North Carolina", "North Dakota", "Ohio", "Oklahoma", "Oregon", "Pennsylvania",
  "Rhode Island", "South Carolina", "South Dakota", "Tennessee", "Texas", "Utah", "Vermont", "Virginia", "Washington", "West Virginia", "Wisconsin", "Wyoming",
];

// Plain CSS, scoped to .afp, so the preview looks the same on the Tailwind page and the editor page.
const CSS = `
.afp{font:14px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;color:#1f2937;max-width:1100px;margin:0 auto}
.afp *{box-sizing:border-box}
.afp-bar{display:flex;align-items:center;gap:8px 12px;flex-wrap:wrap;background:#eef2ff;border:1px solid #c7d2fe;border-radius:10px;padding:8px 12px;margin:0 0 12px;font-size:13px;color:#312e81}
.afp-chip{background:#312e81;color:#fff;border-radius:99px;padding:1px 9px;font-size:12px;font-weight:600}
.afp-note{flex:1;min-width:220px}
.afp-btns{display:flex;gap:6px;margin-left:auto}
.afp .afp-btn{font:inherit;font-size:13px;border:1px solid #a5b4fc;background:#fff;color:#312e81;border-radius:6px;padding:4px 12px;cursor:pointer;margin:0;width:auto}
.afp .afp-btn.primary{background:#312e81;border-color:#312e81;color:#fff}
.afp .afp-btn:hover{filter:brightness(.96)}
.afp .afp-link{font:inherit;font-size:12px;border:0;background:none;padding:0;color:#1d4ed8;text-decoration:underline;cursor:pointer;width:auto;align-self:flex-start;margin:2px 0 0}
.afp-result{border-radius:8px;padding:7px 12px;margin:0 0 12px;font-size:13px}
.afp-result.ok{background:#f0fdf4;border:1px solid #bbf7d0;color:#166534}
.afp-result.bad{background:#fef2f2;border:1px solid #fecaca;color:#991b1b}
.afp-paper{background:#fff;border:1px solid #d1d5db;border-radius:6px;padding:0 0 18px;box-shadow:0 1px 2px rgba(0,0,0,.05)}
.afp-title{padding:14px 18px 12px;border-bottom:1px solid #e5e7eb}
.afp-title h1{margin:0;font-size:19px;font-weight:600;color:#111827}
.afp-caption{font-size:12px;color:#6b7280;margin-top:2px}
.afp-desc{margin:8px 0 0;font-size:13px;color:#4b5563;white-space:pre-line}
.afp-sec{margin:16px 18px 0;border:1px solid #d1d5db;border-radius:4px;scroll-margin-top:12px}
.afp-sechead{margin:0;background:#f3f4f6;border-bottom:1px solid #d1d5db;padding:7px 12px;font-size:14px;font-weight:600;color:#111827}
.afp-rows{padding:4px 12px 12px}
.afp-row{display:flex;flex-wrap:wrap;gap:6px 14px;margin-top:8px}
.afp-field{flex:1 1 190px;min-width:0;padding:4px 6px;margin:0 -6px;border-radius:4px;transition:background-color .2s}
.afp-field.wide{flex-basis:300px}
.afp-field.hl{background:#fef9c3;box-shadow:inset 0 0 0 1px #fde047}
.afp .afp-lab{display:block;margin:0 0 4px;font-size:13px;font-weight:600;color:#374151}
.afp-star{color:#dc2626;margin-left:3px}
.afp-tip{display:inline-flex;align-items:center;justify-content:center;width:15px;height:15px;border-radius:50%;background:#e5e7eb;color:#374151;font-size:10px;font-weight:700;margin-left:6px;cursor:help;vertical-align:1px}
.afp .afp-in{display:block;width:100%;min-height:32px;margin:0;border:1px solid #9ca3af;border-radius:3px;padding:5px 8px;background:#fff;font:inherit;color:inherit;box-shadow:none}
.afp textarea.afp-in{min-height:64px;resize:vertical}
.afp select.afp-in{padding-right:4px}
.afp .afp-in:focus{outline:2px solid #93c5fd;outline-offset:0;border-color:#3b82f6}
.afp .afp-in:disabled{background:#f3f4f6;color:#6b7280;cursor:not-allowed}
.afp-field.err .afp-in,.afp-field.err .afp-multi{border-color:#dc2626}
.afp-msg{color:#b91c1c;font-size:12px;margin-top:3px}
.afp-calc{background:#f9fafb;color:#111827}
.afp-dim{color:#9ca3af;font-size:12px}
.afp-gap{margin-top:6px !important}
.afp-text{font-size:14px;color:#1f2937;white-space:pre-line;padding:2px 0}
.afp-opts{display:flex;flex-direction:column;gap:4px}
.afp-opts.across{flex-direction:row;flex-wrap:wrap;gap:4px 18px}
.afp .afp-opt{display:flex;align-items:center;gap:7px;margin:0;font-size:14px;font-weight:400;color:#1f2937;cursor:pointer}
.afp .afp-opt input{width:auto;height:auto;margin:0;padding:0;accent-color:#2563eb;flex:none}
.afp-multi{border:1px solid #9ca3af;border-radius:3px;padding:6px 8px;max-height:160px;overflow:auto;background:#fff}
.afp-parts{display:flex;flex-wrap:wrap;gap:6px 8px}
.afp-part{flex:1 1 110px;min-width:0}
.afp-part.full{flex-basis:100%}
.afp-sub{display:block;font-size:11px;color:#6b7280;margin-top:2px}
.afp-ph{min-height:32px;border:1px dashed #9ca3af;border-radius:3px;background:#f9fafb;color:#6b7280;font-size:12px;padding:7px 8px}
.afp-sign{min-height:64px;display:flex;align-items:flex-end}
.afp-money{display:flex;align-items:stretch}
.afp-money span{display:flex;align-items:center;padding:0 8px;border:1px solid #9ca3af;border-right:0;border-radius:3px 0 0 3px;background:#f3f4f6;color:#4b5563}
.afp-money .afp-in{border-radius:0 3px 3px 0}
.afp .afp-file{display:block;width:100%;font-size:13px;margin:0;border:1px dashed #9ca3af;border-radius:3px;padding:5px 8px;background:#f9fafb}
@media (max-width:600px){.afp-sec{margin:12px 10px 0}.afp-title{padding:12px 12px 10px}.afp-rows{padding:2px 8px 10px}}
`;
