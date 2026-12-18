// ALPHA: a Penelope document (as server/penelope_parse.go reads it) turned into Forms (Alpha) designs.
// Pure, so it can be tested without Penelope (tests/penelope.test.ts).
//
// One document gives one design (the document's form), plus one linked Tier 2 design per composite
// question and per repeated sub-document. Everything that doesn't carry over is said in the notes.
import { newField, newId, type Design, type DField, type DSection } from "../alpha/layout";
import type { PenelopeDoc, PenelopeElement, PenelopeList, PenelopeQuestion, PenelopeReadiness } from "../../../shared/types";

export interface TranslatedDesign {
  role: "main" | "composite" | "subdoc";
  /** The composite's or sub-document's Penelope ID. */
  partId?: number;
  name: string;
  design: Design;
}

export interface Translation {
  designs: TranslatedDesign[];
  /** ready: nothing lost. check: some things to redo by hand (the notes). work: it can't be created as it is. skip: not a form (a letter). */
  readiness: PenelopeReadiness;
  notes: string[];
  /** Penelope element ID → the GUID of the field it became. */
  fieldMap: Record<string, string>;
}

// Apricot field types (layout.ts FIELD_TYPES).
const T = {
  text: 1, numeric: 2, multiLine: 4, decimal: 13, currency: 14, date: 17, dropdown: 22, radio: 24, checkbox: 26,
  label: 27, labelHtml: 28, signature: 61, likert: 62, add: 45, maskedDropdown: 76, maskedRadio: 77, userList: 88,
} as const;

/** Types a Calculation can add up (layout.ts REF_TYPES.numeric). */
const NUMERIC = new Set<number>([T.numeric, T.decimal, T.currency, T.likert, T.maskedDropdown, T.maskedRadio, T.add]);

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const clean = (s: string) => s.replace(/\s+/g, " ").trim();

/** A field of a type, with a label and changes. */
function field(type: number, label: string, patch: Partial<DField> = {}): DField {
  const f = newField(type);
  return { ...f, label, ...patch, props: { ...f.props, ...(patch.props ?? {}) }, settings: { ...f.settings, ...(patch.settings ?? {}) } };
}

const heading = (text: string, level = 3) => field(T.labelHtml, `<h${level}>${esc(clean(text))}</h${level}>`);
const html = (text: string) => field(T.labelHtml, /<[a-z][\s\S]*>/i.test(text) ? text : `<p>${esc(text)}</p>`);

// ── Numbering ───────────────────────────────────────────────────────────────

const letters = (n: number) => {
  let s = "";
  for (let k = n; k > 0; k = Math.floor((k - 1) / 26)) s = String.fromCharCode(97 + ((k - 1) % 26)) + s;
  return s;
};

/** The number Penelope shows before the nth element (from 1), for a numbering format such as "1." or "(a)". */
export function numberLabel(format: string, n: number): string {
  const sample = format.split(" ")[0] ?? "";
  const core = /[1]/.test(sample) ? String(n) : /[a]/.test(sample) ? letters(n) : /[A]/.test(sample) ? letters(n).toUpperCase() : String(n);
  return sample.replace(/[1aA]/, core);
}

// ── Building a form ─────────────────────────────────────────────────────────

/** A form being built: sections of rows, and what it has learned along the way. */
class Builder {
  sections: DSection[] = [];
  constructor(private fallbackName: string) {}
  current(): DSection {
    if (!this.sections.length) this.section(this.fallbackName);
    return this.sections[this.sections.length - 1]!;
  }
  section(name: string) {
    this.sections.push({ id: newId("s"), name: clean(name).slice(0, 200), rows: [] });
  }
  row(...fields: DField[]) {
    const list = fields.filter(Boolean);
    for (let i = 0; i < list.length; i += 9) this.current().rows.push(list.slice(i, i + 9));
  }
  rows(rows: DField[][]) {
    for (const r of rows) if (r.length) this.row(...r);
  }
}

interface Context {
  doc: PenelopeDoc;
  notes: string[];
  /** Set when something stops the form from being created as it is. */
  blockers: string[];
  fieldMap: Record<string, string>;
  /** Each score's fields: score name → fields and weights. */
  scores: Map<string, { guid: string; label: string; weight: string; operator: string; numeric: boolean }[]>;
  extra: TranslatedDesign[];
  /** Conditions mention questions by their text: what each became. */
  labels: Map<string, string>;
  /** Data fields and data lists, left out: "Surname (Individual: Last Name)". */
  dataFields: string[];
}

/** The fields one question becomes (usually one, plus its comment box). The first is the answer. */
function questionFields(el: PenelopeElement, ctx: Context, inGroup?: PenelopeElement): DField[] {
  const q = el.question!;
  const label = clean(el.name) || "Question";
  const required = q.answer === "Required" || q.answer === "Required with N/A";
  const withNA = q.answer === "Required with N/A" && !q.hideNA;
  const base: Partial<DField> = { required, settings: { ...newField(1).settings, tooltip: q.help ?? "" } };
  const list: PenelopeList | undefined = q.listId ? ctx.doc.lists[String(q.listId)] : undefined;
  const fmt = q.format ?? "";
  let f: DField | null = null;

  switch (q.type) {
    case "Text":
      f = field(/rich/i.test(fmt) ? T.multiLine : T.text, label, { ...base, props: q.default ? { default_value: q.default } : {} });
      break;
    case "Number": {
      const limits: Record<string, string> = {};
      if (q.lower) limits.minimum_value = q.lower;
      if (q.upper) limits.maximum_value = q.upper;
      if (q.default) limits.default_value = q.default;
      if (/point scale/i.test(fmt)) {
        const lo = Number(q.lower || 1);
        const hi = Number(q.upper || 0);
        if (hi > lo && hi - lo < 30) {
          const options = Array.from({ length: hi - lo + 1 }, (_, i) => `${lo + i}|${lo + i}`);
          f = field(T.maskedRadio, label, { ...base, options });
          if (q.lowerText || q.upperText) ctx.notes.push(`"${label}": the scale's end texts (${[q.lowerText, q.upperText].filter(Boolean).join(" … ")}) aren't shown in Apricot.`);
          break;
        }
        f = field(T.numeric, label, { ...base, props: limits });
        ctx.notes.push(`"${label}" is a point scale without an upper limit, so it's a number field.`);
        break;
      }
      if (/currency/i.test(fmt)) f = field(T.currency, label, { ...base, props: limits });
      else if (/percent/i.test(fmt)) f = field(T.decimal, `${label} (%)`, { ...base, props: limits });
      else if (/separated|#\.|\.00/i.test(fmt) || Number(q.decimals || 0) > 0) f = field(T.decimal, label, { ...base, props: limits });
      else f = field(T.numeric, label, { ...base, props: limits });
      if (/slider|spinner/i.test(fmt)) ctx.notes.push(`"${label}" is a ${/slider/i.test(fmt) ? "slider" : "spinner"} in Penelope and a number box in Apricot.`);
      break;
    }
    case "Yes/No": {
      if (/check box/i.test(fmt)) {
        f = field(T.checkbox, label, { ...base, options: ["Yes"], props: q.default === "t" ? { default_value: "Yes" } : {} });
        break;
      }
      const options = ["Yes", "No", ...(withNA ? ["N/A"] : [])];
      if (inGroup?.displayRadio) {
        f = field(T.likert, label, { ...base, options: options.map((o, i) => `${o}|${i + 1}`) });
        break;
      }
      const def = q.default === "t" ? "Yes" : q.default === "f" ? "No" : "";
      f = field(T.radio, label, { ...base, options, props: def ? { default_value: def } : {} });
      break;
    }
    case "Date":
      f = field(T.date, label, { ...base, props: q.noFutureDates ? { latest_allowed: "today" } : {} });
      if (/age/i.test(fmt)) ctx.notes.push(`"${label}" shows the age in ${/days/i.test(fmt) ? "days" : "years"} in Penelope. Apricot can work it out with a Calculation Date Difference, which needs a second date to count to. Not added.`);
      break;
    case "List": {
      const values = list?.values ?? [];
      if (!list) ctx.blockers.push(`The values of "${label}" (list ${q.listName || q.listId || "?"}) couldn't be read. Read the document again, or add them on the canvas.`);
      const names = values.map((v) => clean(v.name)).filter(Boolean);
      if (withNA && !names.includes("N/A")) names.push("N/A");
      const scored = !!list?.scored && values.some((v) => v.score);
      const multi = /check box|multi/i.test(fmt);
      const def = values.find((v) => v.default)?.name ?? "";
      const props: Record<string, string | number> = {};
      if (q.useOther && !inGroup?.displayRadio) props.allow_other = 1;
      if (def) props.default_value = def;
      if (inGroup?.displayRadio && !multi) {
        const pairs = values.map((v, i) => `${clean(v.name)}|${scoreValue(v.score, i + 1)}`);
        if (withNA) pairs.push(`N/A|${pairs.length + 1}`);
        f = field(T.likert, label, { ...base, options: pairs, props: def ? { default_value: def } : {} });
        if (scored && withNA) ctx.notes.push(`"${label}": N/A has a value in the Likert Scale, so it counts in its score.`);
      } else if (multi) {
        f = field(T.checkbox, label, { ...base, options: names, props });
        if (scored) ctx.notes.push(`"${label}" is a scored check box list. Apricot can't add up check boxes, so its score isn't rebuilt.`);
      } else if (scored) {
        const pairs = values.map((v, i) => `${clean(v.name)}|${scoreValue(v.score, i + 1)}`);
        f = field(/radio/i.test(fmt) ? T.maskedRadio : T.maskedDropdown, label, { ...base, options: pairs, props });
        if (withNA) ctx.notes.push(`"${label}": N/A is left out of the scored values (it had no score).`);
      } else {
        f = field(/radio/i.test(fmt) ? T.radio : T.dropdown, label, { ...base, options: names, props });
      }
      if (list && list.columns > 1) ctx.notes.push(`"${label}" shows its values in ${list.columns} columns in Penelope. Apricot lists them in one.`);
      if (f.options && !f.options.length) ctx.blockers.push(`"${label}" has no values.`);
      break;
    }
    case "User":
      f = field(T.userList, label, base);
      break;
    case "Site":
    case "Service":
    case "Case Service":
      f = field(T.dropdown, label, { ...base, options: [] });
      ctx.blockers.push(`"${label}" picks a ${q.type.toLowerCase()} in Penelope. Add the ${q.type === "Site" ? "sites" : "programs"} as its options on the canvas.`);
      break;
    case "Comment":
      return [html(el.name)];
    case "Data Field":
    case "Data List":
      ctx.dataFields.push(`${label} (${[q.dataSource, q.dataField].filter(Boolean).join(": ") || q.type})`);
      return [];
    default:
      ctx.blockers.push(`"${label}" is a ${q.type || "question"} question, which the toolkit doesn't translate yet.`);
      return [];
  }

  ctx.fieldMap[String(el.id)] = f.guid;
  ctx.labels.set(clean(el.name), f.label);
  for (const s of q.scores ?? []) {
    const list = ctx.scores.get(s.score) ?? [];
    list.push({ guid: f.guid, label: f.label, weight: s.weight, operator: s.operator, numeric: NUMERIC.has(f.type) });
    ctx.scores.set(s.score, list);
    if (s.reverse) ctx.notes.push(`"${label}" is reverse scored in ${s.score}. Reverse its values' numbers on the canvas.`);
  }
  if (q.default && q.type === "List" && !f.props.default_value) ctx.notes.push(`"${label}" has a default answer that wasn't carried over.`);
  const out = [f];
  if (q.commentType) {
    out.push(field(/rich/i.test(q.commentType) ? T.multiLine : T.text, clean(q.commentLabel || "") || `${label}: comment`));
  }
  return out;
}

const scoreValue = (score: string | undefined, fallback: number) => {
  const n = Number(score);
  return score && Number.isFinite(n) ? String(Number(n.toFixed(4))) : String(fallback);
};

/** The fields of an element in order, as a column (for floating side by side). */
function columnOf(el: PenelopeElement, ctx: Context, level: number): DField[] {
  const b = new Builder("");
  b.section("");
  placeElement(el, ctx, b, level);
  const fields = b.sections.flatMap((s) => s.rows.flat());
  // A panel left with only its heading (its questions were data fields) isn't worth a column.
  return fields.some((f) => f.type !== T.label && f.type !== T.labelHtml) ? fields : [];
}

/**
 * Places an element in the form. level 0 is the main body (or a page): sections and groups there start
 * Apricot sections. Deeper, they become sub-headings in the section they're in.
 */
function placeElement(el: PenelopeElement, ctx: Context, b: Builder, level: number, inGroup?: PenelopeElement, index = 0, numberFormat = "") {
  const title = clean(el.title ?? "");
  if (el.kind === "question") {
    const fields = questionFields(el, ctx, inGroup);
    if (numberFormat && fields[0] && el.question?.type !== "Comment") fields[0].label = `${numberLabel(numberFormat, index)} ${fields[0].label}`;
    b.rows(fields.map((f) => [f]));
    return;
  }
  if (el.kind === "composite") {
    placeComposite(el, ctx, b);
    return;
  }
  if (el.kind === "page") {
    if (level === 0 && (title || el.name) && ctx.doc.body.length > 1) {
      b.section(title || el.name);
    }
    placeChildren(el, ctx, b, 0);
    return;
  }
  // Section or group.
  // A section's internal name is used only when it starts an Apricot section; inside one, only titles show.
  const name = title || (el.kind === "section" && level === 0 ? el.name : "");
  if (level === 0 && (el.kind === "section" || title)) {
    b.section(name || ctx.doc.title);
  } else if (name && !(el.kind === "group" && !title)) {
    b.row(heading(name, 4));
  }
  if (el.header) b.row(html(el.header));
  if (el.kind === "group" && el.subLabel) b.row(html(el.subLabel));
  placeChildren(el, ctx, b, level + 1, el.kind === "group" ? el : inGroup);
  if (el.kind === "group" && el.showTotals) {
    const nums = (el.children ?? []).map((c) => ctx.fieldMap[String(c.id)]).filter(Boolean) as string[];
    const fields = b.sections.flatMap((s) => s.rows.flat()).filter((f) => nums.includes(f.guid) && NUMERIC.has(f.type));
    if (fields.length >= 2) b.row(field(T.add, `${name || "Group"} total`, { props: calcInputs(fields.map((f) => f.guid)) }));
  }
  if (el.footer) b.row(html(el.footer));
}

/** Children in order. Floated ones next to each other share rows: each is a column, filling a row up to 100% wide. */
function placeChildren(el: PenelopeElement, ctx: Context, b: Builder, level: number, inGroup?: PenelopeElement) {
  const kids = el.children ?? [];
  const fmt = el.numbered ? el.numberFormat || "1." : "";
  let n = 0;
  for (let i = 0; i < kids.length; i++) {
    const k = kids[i]!;
    if (k.float && k.kind !== "question") {
      // Gather a row of floated elements.
      const group: PenelopeElement[] = [];
      let width = 0;
      while (i < kids.length && kids[i]!.float && kids[i]!.kind !== "question") {
        const w = kids[i]!.width || Math.floor(100 / 3);
        if (group.length && (width + w > 100 || group.length >= 9)) break;
        group.push(kids[i]!);
        width += w;
        i++;
      }
      i--;
      if (group.length === 1) {
        placeElement(group[0]!, ctx, b, Math.max(level, 1), inGroup, ++n, fmt);
        continue;
      }
      if (level === 0 && !b.sections.length) b.section(ctx.doc.title);
      const cols = group.map((g) => columnOf(g, ctx, Math.max(level, 1))).filter((c) => c.length);
      const height = Math.max(...cols.map((c) => c.length));
      for (let r = 0; r < height; r++) b.row(...cols.map((c) => c[r]).filter((f): f is DField => !!f));
      if (cols.some((c) => c.length !== height)) ctx.notes.push(`Side by side panels of different lengths: in Apricot the shorter panel's fields can shift left in the lower rows. Check "${group.map((g) => clean(g.title || g.name)).join('", "')}".`);
      n += group.length;
      continue;
    }
    if (k.kind === "question" && level === 0 && !b.sections.length) b.section(ctx.doc.title);
    placeElement(k, ctx, b, level, inGroup, ++n, fmt);
  }
}

/** A composite question: a linked Tier 2 form, one record per answer row. */
function placeComposite(el: PenelopeElement, ctx: Context, b: Builder) {
  const title = clean(el.title || el.name) || "Composite";
  const name = `${ctx.doc.title} – ${title}`;
  const inner: Context = { ...ctx, notes: ctx.notes, scores: new Map() };
  const fields = (el.children ?? []).flatMap((c) => {
    if (c.kind !== "question") return [];
    const fs = questionFields({ ...c, name: el.useAbbrev && c.question?.abbrev ? c.question.abbrev : c.name }, inner);
    if (c.question?.key && fs[0]) fs[0].required = true;
    return fs;
  });
  const rows: DField[][] = [];
  for (let i = 0; i < fields.length; i += 3) rows.push(fields.slice(i, i + 3));
  ctx.extra.push({
    role: "composite",
    partId: el.id,
    name,
    design: { name, parentId: 0, tier2: true, sections: [{ id: newId("s"), name: title, rows }] },
  });
  b.row(html(`<p><strong>${esc(title)}</strong>: recorded in the form "${esc(name)}", one record per row.</p>`));
  ctx.notes.push(`The composite question "${title}" became its own Tier 2 form, "${name}". Create it under the same parent form; each row is a record. Add a Link field to this document's form if records need to point at it.`);
  if (el.showTotals) ctx.notes.push(`"${title}" shows totals in Penelope. Apricot reports can add them up; no field was added.`);
}

/** "Response is Equals Red" → "is Red". */
function criterion(c: string): string {
  const m = c.match(/^Response is (Not Equals|Equals|Greater Than|Less Than|Greater Than or Equals|Less Than or Equals) (.*)$/i);
  if (!m) return c.replace(/^No response$/i, "has no answer").replace(/^Response /i, "");
  const op = m[1]!.toLowerCase();
  const word = op === "equals" ? "is" : op === "not equals" ? "isn't" : `is ${op.replace("equals", "or equal to")}`;
  return `${word} "${m[2]}"`;
}

/** "Show Shade of Red [Question]" → 'show "Shade of Red"'. */
function action(a: string): string {
  const m = a.match(/^(Show|Hide|Collapse|Expand|Gr[ae]y Out|Disable|Enable) (.+?)(?: \[[^\]]+\])?$/i);
  return m ? `${m[1]!.toLowerCase()} "${m[2]}"` : a;
}

const calcInputs = (guids: string[]) => Object.fromEntries(guids.map((g, i) => [`calc_field_${i}`, g]));

// ── The document ────────────────────────────────────────────────────────────

/** Penelope's "completed for" → which Apricot form the document's form goes under. */
const PARENT_HINT: Record<string, string> = {
  Individual: "the person's form",
  Case: "the case or household form",
  "Service File": "the program enrollment form",
  "Service Event": "the enrollment form, or a form linked to it",
  Worker: "the staff form",
};

export function translateDocument(doc: PenelopeDoc): Translation {
  const notes: string[] = [];
  if (doc.class === "Letter") {
    return { designs: [], readiness: "skip", notes: ["A letter is a merge template, not data entry. Not translated."], fieldMap: {} };
  }
  const ctx: Context = { doc, notes, blockers: [], fieldMap: {}, scores: new Map(), extra: [], labels: new Map(), dataFields: [] };
  const b = new Builder(doc.title || "Main");

  // With pages on, the body is the pages; otherwise it's the elements themselves.
  const pages = doc.body.filter((el) => el.kind === "page");
  for (const p of pages) placeElement(p, ctx, b, 0);
  const loose = doc.body.filter((el) => el.kind !== "page");
  if (loose.length) placeChildren({ id: 0, kind: "section", name: "", children: loose }, ctx, b, 0);
  for (const sub of doc.subDocs) {
    if (sub.looped) {
      const sb = new Builder(sub.title);
      const subCtx: Context = { ...ctx, scores: ctx.scores };
      placeChildren({ id: 0, kind: "section", name: "", children: sub.body }, subCtx, sb, 0);
      const name = `${doc.title} – ${sub.title}`;
      ctx.extra.push({ role: "subdoc", partId: sub.partId, name, design: { name, parentId: 0, tier2: true, sections: sb.sections } });
      notes.push(`The sub-document "${sub.title}" repeats in Penelope, so it became its own Tier 2 form, "${name}".`);
    } else {
      b.section(sub.title);
      placeChildren({ id: 0, kind: "section", name: "", children: sub.body }, ctx, b, 1);
      notes.push(`The sub-document "${sub.title}" is placed in its own section.`);
    }
  }

  // Stages: a required choice of the stage.
  if (doc.stages.length) {
    const names = doc.stages.map((s) => clean(s.name.replace(/ of ".*"$/, "")));
    b.sections.unshift({ id: newId("s"), name: "Stage", rows: [[field(T.radio, "Stage", { required: true, options: names })]] });
    const rules = doc.stages.flatMap((s) => s.rules.map((r) => `${clean(s.name.replace(/ of ".*"$/, ""))}: ${r}`)).filter((r) => !/^.*: Inactive$/.test(r));
    notes.push(`Penelope's stages (${names.join(", ")}) became a required "Stage" choice.${rules.length ? ` Their rules need form logic in Apricot: ${rules.join("; ")}.` : ""}`);
  }

  // Signatures: a section at the end, each signature with its date, left and right side by side.
  if (doc.signatures.length) {
    b.section("Signatures");
    if (doc.signatureHeader) b.row(html(doc.signatureHeader));
    const rows = new Map<number, { left?: DField[]; right?: DField[] }>();
    for (const s of doc.signatures) {
      const pair = [field(T.signature, clean(s.text) || "Signature"), field(T.date, "Date")];
      const r = rows.get(s.row) ?? {};
      if (s.right) r.right = pair;
      else r.left = r.left ? [...r.left, ...pair] : pair;
      rows.set(s.row, r);
    }
    for (const [, r] of [...rows.entries()].sort((a, c) => a[0] - c[0])) b.row(...(r.left ?? []), ...(r.right ?? []));
    if (doc.signatureFooter) b.row(html(doc.signatureFooter));
    const types = [...new Set(doc.signatures.map((s) => s.type))];
    notes.push(`Signatures were added with a date beside each. Penelope says who signs (${types.join(", ")}); Apricot doesn't.`);
  }

  // Scores: a Calculation (+) Add per score, over its numeric fields.
  const scoreFields: DField[] = [];
  for (const [name, parts] of ctx.scores) {
    const info = doc.scores.find((s) => s.name === name);
    const calc = info?.facts.Calculation ?? "Sum";
    const usable = parts.filter((p) => p.numeric);
    if (usable.length !== parts.length) notes.push(`${name}: ${parts.length - usable.length} of its questions can't be added up in Apricot (not a number or scored choice), so they're left out of the total.`);
    if (parts.some((p) => p.operator !== "Multiply" || Number(p.weight) !== 1)) notes.push(`${name} has weights (${[...new Set(parts.map((p) => `${p.operator} ${Number(p.weight)}`))].join(", ")}). The Apricot total adds the answers without them.`);
    if (!/sum/i.test(calc)) notes.push(`${name} is ${calc.toLowerCase()} in Penelope. The Apricot field adds the answers; divide by the count to get the average.`);
    const facts = info ? Object.entries(info.facts).filter(([k, v]) => v && v !== "0" && v !== "No" && !["Class", "Calculation"].includes(k)) : [];
    if (facts.length) notes.push(`${name}'s ${facts.map(([k, v]) => `${k.toLowerCase()} (${v})`).join(", ")} ${facts.length === 1 ? "isn't" : "aren't"} rebuilt.`);
    if (usable.length) scoreFields.push(field(T.add, name, { props: calcInputs(usable.map((p) => p.guid)) }));
  }
  if (scoreFields.length) {
    b.section("Scores");
    b.rows(scoreFields.map((f) => [f]));
  }

  // Conditions, in plain words.
  if (doc.conditions.length) {
    for (const c of doc.conditions) {
      const when = c.criteria.length ? c.criteria.map(criterion).join(c.rule.startsWith("All") ? " and " : " or ") : "has an answer";
      if (!c.actions.length) continue;
      notes.push(`Form logic to add: when "${ctx.labels.get(clean(c.question)) ?? c.question}" ${when}, ${c.actions.map(action).join(" and ")}.`);
    }
  }

  // Labels that repeat in a form get a number.
  const main: Design = {
    name: doc.title,
    parentId: 0,
    tier2: true,
    sections: b.sections.filter((s) => s.rows.length),
    formProps: {
      ...(doc.description ? { description: doc.description } : {}),
      ...(doc.conditions.length || doc.stages.some((s) => s.rules.length) ? { form_logic_enabled: 1 } : {}),
    },
  };
  if (!main.sections.length) main.sections.push({ id: newId("s"), name: doc.title || "Main", rows: [] });
  const designs: TranslatedDesign[] = [{ role: "main", name: doc.title, design: main }, ...ctx.extra];
  for (const d of designs) {
    const renamed = numberRepeats(d.design);
    if (renamed.length) notes.push(`In "${d.name}", labels that repeat got a number so each is different: ${renamed.slice(0, 6).join(", ")}${renamed.length > 6 ? ", …" : ""}.`);
  }

  if (ctx.dataFields.length) notes.push(`Data fields not added, because Apricot keeps these on the parent record: ${ctx.dataFields.join(", ")}.`);
  const parent = PARENT_HINT[doc.completedFor] ?? (doc.completedFor ? `the form for ${doc.completedFor}` : "");
  if (parent) notes.unshift(`Penelope completes this document for ${doc.completedFor === "Individual" ? "an individual" : `a ${doc.completedFor.toLowerCase()}`}: create it as a Tier 2 form under ${parent}.`);
  if (doc.problems.length) ctx.blockers.push(`Some of Penelope's screens couldn't be read: ${doc.problems.join("; ")}. Read the document again.`);
  if (designs.every((d) => d.design.sections.every((s) => !s.rows.length))) ctx.blockers.push("No questions were found.");

  const lost = notes.filter((n) => !/^Penelope completes this document/.test(n));
  const readiness: PenelopeReadiness = ctx.blockers.length ? "work" : lost.length ? "check" : "ready";
  return { designs, readiness, notes: [...ctx.blockers, ...notes], fieldMap: ctx.fieldMap };
}

/** Gives repeated labels of value fields a number ("Phone", "Phone (2)"). Returns the new labels. */
function numberRepeats(d: Design): string[] {
  const seen = new Map<string, number>();
  const out: string[] = [];
  for (const s of d.sections)
    for (const r of s.rows)
      for (const f of r) {
        if (f.type === T.label || f.type === T.labelHtml) continue;
        const key = f.label.toLowerCase();
        const n = (seen.get(key) ?? 0) + 1;
        seen.set(key, n);
        if (n > 1) {
          f.label = `${f.label} (${n})`;
          out.push(f.label);
        }
      }
  return out;
}

// ── Record types (the documents' parents) ───────────────────────────────────

export interface RecordTranslation {
  design: Design;
  notes: string[];
  /** Penelope field key → the GUID of the field it became. */
  fieldMap: Record<string, string>;
}

const YES_NO = ["Yes", "No"];
/** Penelope's Individual fields that are worked out from others, so they aren't fields of their own. */
const DERIVED = new Set(["Full Name", "Full Name With Date of birth", "Age As Of Document Date", "Age"]);
const SECTION_NAMES: Record<string, string> = { Profile: "Profile", "Main Address": "Address", Employment: "Employment", "User Defined": "More Information" };

/**
 * A Penelope record type (Individual) as an Apricot Tier 1 form. The fields come from the builder's data-field
 * picker, which gives their names and sections but not their types: the built-in ones are known, the agency's
 * own are told apart by name, and dropdowns whose values aren't known become text with a note.
 */
export function translateRecord(record: { name: string; fields: { key: string; name: string; group: string }[] }): RecordTranslation {
  const notes: string[] = [];
  const fieldMap: Record<string, string> = {};
  const sections = new Map<string, DField[][]>();
  const add = (group: string, f: DField, keys: string[]) => {
    const name = SECTION_NAMES[group] ?? group;
    if (!sections.has(name)) sections.set(name, []);
    sections.get(name)!.push([f]);
    for (const k of keys) fieldMap[k] = f.guid;
  };
  const byGroup = (g: string) => record.fields.filter((f) => f.group === g);
  const unknownValues: string[] = [];
  const skipped: string[] = [];

  // Profile: the person. The picker lists fields A to Z; the form starts with who the person is.
  const order = ["Date of Birth", "Gender", "Language", "Speaks English", "Client ID", "Main Contact", "Safety Concern", "Safety Concern Text", "Financial Concern", "Financial Concern Text"];
  const rank = (n: string) => (order.includes(n) ? order.indexOf(n) : order.length);
  const profile = byGroup("Profile").sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name));
  const nameParts = profile.filter((f) => ["First Name", "Last Name", "Title"].includes(f.name));
  let nameField: DField | null = null;
  if (nameParts.length) {
    nameField = field(5, "Name", { required: true, duplicate: true });
    add("Profile", nameField, nameParts.map((f) => f.key));
    notes.push(`Penelope's ${nameParts.map((f) => f.name).join(", ")} are one Name field in Apricot. It's required, and it names the record.`);
  }
  for (const f of profile) {
    if (nameParts.includes(f) || DERIVED.has(f.name)) {
      if (DERIVED.has(f.name)) skipped.push(f.name);
      continue;
    }
    if (f.name === "Date of Birth") add("Profile", field(T.date, f.name, { duplicate: true, props: { latest_allowed: "today" } }), [f.key]);
    else if (/^(Speaks English|Home Aware|Partner Aware|Safety Concern|Financial Concern)$/.test(f.name)) add("Profile", field(T.radio, `${f.name}?`, { options: YES_NO }), [f.key]);
    else if (/ Text$|^Notes$/.test(f.name)) add("Profile", field(T.multiLine, f.name), [f.key]);
    else if (/^(Gender|Language)$/.test(f.name)) {
      add("Profile", field(T.text, f.name), [f.key]);
      unknownValues.push(f.name);
    } else add("Profile", field(T.text, f.name), [f.key]);
  }

  // Addresses: Penelope's address lines are one Address field.
  const main = byGroup("Main Address");
  if (main.length) add("Main Address", field(6, "Address"), main.map((f) => f.key));
  const work = byGroup("Employment");
  for (const f of work.filter((w) => !/^(Address Line \d|City|Country|County|State.*|Zip Code)$/.test(w.name))) {
    if (f.name === "URL") add("Employment", field(7, "Employer Website"), [f.key]);
    else if (/Comments/.test(f.name)) add("Employment", field(T.multiLine, f.name), [f.key]);
    else add("Employment", field(T.text, f.name), [f.key]);
  }
  const workAddress = work.filter((w) => /^(Address Line \d|City|Country|County|State.*|Zip Code)$/.test(w.name));
  if (workAddress.length) add("Employment", field(6, "Work Address"), workAddress.map((f) => f.key));

  // The agency's own fields: the type from the name.
  for (const f of byGroup("User Defined")) {
    if (/date|birth/i.test(f.name)) add("User Defined", field(T.date, f.name), [f.key]);
    else if (/check ?box/i.test(f.name)) add("User Defined", field(T.checkbox, f.name, { options: ["Yes"] }), [f.key]);
    else if (/memo|notes?|comment/i.test(f.name)) add("User Defined", field(T.multiLine, f.name), [f.key]);
    else {
      add("User Defined", field(T.text, f.name), [f.key]);
      if (/drop.?down|list|select|identity|race|ethnic/i.test(f.name)) unknownValues.push(f.name);
    }
  }
  for (const f of byGroup("Special")) if (!skipped.includes(f.name)) skipped.push(f.name);
  if (byGroup("Site").length) notes.push("Penelope's Site isn't a field: Apricot assigns each record to programs and sites itself.");
  if (skipped.length) notes.push(`${skipped.join(", ")} ${skipped.length === 1 ? "is" : "are"} worked out from other fields in Penelope, so ${skipped.length === 1 ? "it isn't a field" : "they aren't fields"}.`);
  if (unknownValues.length) notes.push(`${unknownValues.join(", ")} ${unknownValues.length === 1 ? "is" : "are"} probably a list in Penelope, but the toolkit doesn't know the values yet, so ${unknownValues.length === 1 ? "it's" : "they're"} text for now. Change to Dropdown and add the values on the canvas, or share Penelope's Organization Data Profile Export.`);
  if (byGroup("User Defined").length) notes.push("The agency's own fields (Penelope's User Defined) got their type from their name. Check them.");

  const design: Design = {
    name: record.name === "Individual" ? "Person" : record.name,
    parentId: 0,
    tier2: false,
    sections: [...sections.entries()].map(([name, rows]) => ({ id: newId("s"), name, rows })),
    formProps: nameField ? { record_name_field_guid: nameField.guid } : {},
  };
  notes.unshift(`Penelope's ${record.name} record as an Apricot Tier 1 form. Documents completed for an individual go under it.`);
  return { design, notes, fieldMap };
}
