// Form logic rules: what Apricot's Form Designer offers (its rule.js, rulecondition.js, ruleaction.js and the
// lists on its page, read from a capture on 2026-12-18), and the words a spec uses for them.
// server/formkit/rules.go is the same in Go.
import type { DField, DRule, DRuleCondition, DSection } from "../web/pages/alpha/layout";

/**
 * The comparisons the designer offers for each kind of field (the field's condition_type), from its
 * <kind>_condition_comparisons lists. Its Inverse box gives the opposite of each ("does not equal"), with the
 * same comparison value. The console script checks every condition against this, by the kind Apricot gives
 * the field when it's added.
 */
export const COMPARISONS: Record<string, string[]> = {
  text: ["=", "begins", "ends", "contains", "empty"],
  select: ["=", "begins", "ends", "contains", "empty", "in"],
  number: ["=", ">", "<", "between", "empty"],
  time_diff: ["=", ">", "<", "between", "empty", "in"],
  date: ["=", ">", "<", "between", "empty", "today", "thisweek", "thismonth", "thisyear", "last", "next"],
  time: ["=", ">", "<", "between", "empty", "earlier", "later"],
  programs: ["contains", "empty", "programs_matches_any", "programs_matches_all"],
  multi: ["begins", "ends", "contains", "empty", "multi_in", "all"],
  masked: ["=", ">", "<", "between", "empty", "in"],
  masked_char: ["=", "begins", "ends", "contains", "empty", "in"],
  link: ["=", ">", "<", "between", "empty"],
  empty: ["empty"],
  boolean: ["empty"],
  user: ["active_user"],
};

/** Actions on a field the toolkit makes. The designer also has Use Lookup List and Set Value. */
export const FIELD_ACTIONS = ["unhide", "require_field", "lock_field", "highlight"];
export const SECTION_ACTIONS = ["unhide", "expand", "scroll", "require_fields", "lock_fields"];

/**
 * The kind of each field type rules can test (its condition_type). Seen in Apricot: Text is "text", Radio
 * Button takes "=" with the option's label. The rest follow the designer's lists; the script checks the
 * real kind before it saves. Types not here can't be tested by rules made here.
 */
export const RULE_KIND: Record<number, string> = {
  1: "text", 4: "text", 7: "text", 8: "text", 9: "text", 11: "text", 91: "text",
  2: "number", 13: "number", 14: "number", 45: "number", 46: "number", 47: "number", 48: "number", 68: "number", 89: "number", 58: "number", 93: "number",
  17: "date", 92: "date", 56: "date", 57: "date",
  30: "time",
  22: "select", 24: "select",
  23: "multi", 26: "multi",
  62: "masked", 76: "masked", 77: "masked",
};

export type ValueShape = "one" | "list" | "two" | "days" | "none" | "checked";

export interface OpDef {
  /** The spec's word for it. */
  name: string;
  /** The designer's comparison. "in" is "multi_in" on a multi kind. */
  cmp: string;
  not: boolean;
  value: ValueShape;
  /** The kinds it's offered for. */
  kinds: string[];
}

const TEXTY = ["text", "select", "multi"];
const NUMBERS = ["number", "masked"];
const CHOICES = ["select", "multi", "masked"];
const ALL = ["text", "select", "multi", "number", "masked", "date", "time"];

/** The spec's operators, in the order the reference lists them. */
export const OPS: OpDef[] = [
  { name: "equals", cmp: "=", not: false, value: "one", kinds: ["text", "select", "number", "masked", "time"] },
  { name: "not equals", cmp: "=", not: true, value: "one", kinds: ["text", "select", "number", "masked", "time"] },
  { name: "any of", cmp: "in", not: false, value: "list", kinds: CHOICES },
  { name: "none of", cmp: "in", not: true, value: "list", kinds: CHOICES },
  { name: "all of", cmp: "all", not: false, value: "list", kinds: ["multi"] },
  { name: "not all of", cmp: "all", not: true, value: "list", kinds: ["multi"] },
  { name: "checked", cmp: "multi_in", not: false, value: "checked", kinds: ["multi"] },
  { name: "contains", cmp: "contains", not: false, value: "one", kinds: TEXTY },
  { name: "not contains", cmp: "contains", not: true, value: "one", kinds: TEXTY },
  { name: "begins with", cmp: "begins", not: false, value: "one", kinds: TEXTY },
  { name: "not begins with", cmp: "begins", not: true, value: "one", kinds: TEXTY },
  { name: "ends with", cmp: "ends", not: false, value: "one", kinds: TEXTY },
  { name: "not ends with", cmp: "ends", not: true, value: "one", kinds: TEXTY },
  { name: "is empty", cmp: "empty", not: false, value: "none", kinds: ALL },
  { name: "is not empty", cmp: "empty", not: true, value: "none", kinds: ALL },
  { name: "greater than", cmp: ">", not: false, value: "one", kinds: NUMBERS },
  { name: "less than", cmp: "<", not: false, value: "one", kinds: NUMBERS },
  { name: "at least", cmp: "<", not: true, value: "one", kinds: NUMBERS },
  { name: "at most", cmp: ">", not: true, value: "one", kinds: NUMBERS },
  { name: "after", cmp: ">", not: false, value: "one", kinds: ["time"] },
  { name: "before", cmp: "<", not: false, value: "one", kinds: ["time"] },
  { name: "not after", cmp: ">", not: true, value: "one", kinds: ["time"] },
  { name: "not before", cmp: "<", not: true, value: "one", kinds: ["time"] },
  { name: "between", cmp: "between", not: false, value: "two", kinds: ["number", "masked", "time"] },
  { name: "not between", cmp: "between", not: true, value: "two", kinds: ["number", "masked", "time"] },
  { name: "today", cmp: "today", not: false, value: "none", kinds: ["date"] },
  { name: "not today", cmp: "today", not: true, value: "none", kinds: ["date"] },
  { name: "this week", cmp: "thisweek", not: false, value: "none", kinds: ["date"] },
  { name: "not this week", cmp: "thisweek", not: true, value: "none", kinds: ["date"] },
  { name: "this month", cmp: "thismonth", not: false, value: "none", kinds: ["date"] },
  { name: "not this month", cmp: "thismonth", not: true, value: "none", kinds: ["date"] },
  { name: "this year", cmp: "thisyear", not: false, value: "none", kinds: ["date"] },
  { name: "not this year", cmp: "thisyear", not: true, value: "none", kinds: ["date"] },
  { name: "within the last", cmp: "last", not: false, value: "days", kinds: ["date"] },
  { name: "not within the last", cmp: "last", not: true, value: "days", kinds: ["date"] },
  { name: "within the next", cmp: "next", not: false, value: "days", kinds: ["date"] },
  { name: "not within the next", cmp: "next", not: true, value: "days", kinds: ["date"] },
];

/** Other ways people write an operator, by loose() key, or as symbols. */
const OP_WORDS: Record<string, string> = {
  is: "equals", eq: "equals", equal: "equals", equalto: "equals", isequalto: "equals", isequal: "equals",
  isnot: "not equals", notequal: "not equals", notequalto: "not equals", doesnotequal: "not equals", ne: "not equals", isnotequalto: "not equals", differentfrom: "not equals",
  in: "any of", oneof: "any of", isoneof: "any of", isanyof: "any of", matchesanyof: "any of", anyof: "any of",
  notin: "none of", notoneof: "none of", isnotoneof: "none of", isnoneof: "none of", doesnotmatchanyof: "none of", noneof: "none of",
  allof: "all of", matchesallof: "all of", includesall: "all of", notallof: "not all of", doesnotmatchallof: "not all of",
  includes: "contains", has: "contains", doesnotcontain: "not contains", notcontains: "not contains", notinclude: "not contains", doesnotinclude: "not contains", excludes: "not contains",
  beginswith: "begins with", startswith: "begins with", notbeginswith: "not begins with", doesnotbeginwith: "not begins with", doesnotstartwith: "not begins with", notstartswith: "not begins with",
  endswith: "ends with", notendswith: "not ends with", doesnotendwith: "not ends with",
  empty: "is empty", isempty: "is empty", blank: "is empty", isblank: "is empty", unanswered: "is empty", notanswered: "is empty", isnotanswered: "is empty", missing: "is empty",
  notempty: "is not empty", isnotempty: "is not empty", notblank: "is not empty", isnotblank: "is not empty", hasavalue: "is not empty", answered: "is not empty", isanswered: "is not empty", filled: "is not empty", isfilled: "is not empty", isfilledin: "is not empty",
  gt: "greater than", greaterthan: "greater than", isgreaterthan: "greater than", morethan: "greater than", ismorethan: "greater than", over: "greater than", above: "greater than",
  lt: "less than", lessthan: "less than", islessthan: "less than", fewerthan: "less than", under: "less than", below: "less than",
  gte: "at least", atleast: "at least", greaterthanorequal: "at least", greaterthanorequalto: "at least", minimum: "at least",
  lte: "at most", atmost: "at most", lessthanorequal: "at most", lessthanorequalto: "at most", maximum: "at most",
  isafter: "after", laterthan: "after", isbefore: "before", earlierthan: "before",
  isbetween: "between", notbetween: "not between", isnotbetween: "not between",
  istoday: "today", nottoday: "not today", isnottoday: "not today",
  withinlast: "within the last", inthelast: "within the last", inlast: "within the last", withinthepast: "within the last", inthepast: "within the last",
  withinnext: "within the next", inthenext: "within the next", innext: "within the next",
  notwithinlast: "not within the last", notwithinnext: "not within the next",
  ischecked: "checked", ticked: "checked", isticked: "checked", selected: "checked", isselected: "checked",
  notchecked: "is empty", isnotchecked: "is empty", unchecked: "is empty", notticked: "is empty", isnotticked: "is empty",
};
const OP_SYMBOLS: Record<string, string> = { "=": "equals", "==": "equals", "===": "equals", "!=": "not equals", "<>": "not equals", "!==": "not equals", ">": "greater than", "<": "less than", ">=": "at least", "=>": "at least", "<=": "at most", "=<": "at most" };

const loose = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
/** A key's value in a lookup table, never one it inherits ("constructor"). */
export const own = <T>(table: Record<string, T>, key: string): T | undefined => (Object.hasOwn(table, key) ? table[key] : undefined);

/** An operator from its name, another word for it or a symbol. */
export function findOp(word: string): OpDef | undefined {
  const t = word.trim();
  const name = own(OP_SYMBOLS, t) ?? own(OP_WORDS, loose(t)) ?? t.toLowerCase().replace(/\s+/g, " ");
  return OPS.find((o) => o.name === name || loose(o.name) === loose(name));
}

/** The operators a kind of field offers, by name. */
export const opsFor = (kind: string) => OPS.filter((o) => o.kinds.includes(kind)).map((o) => o.name);

/** The spec's operator for a design condition, on a field of this kind. */
export function opOf(c: Pick<DRuleCondition, "op" | "not">, kind: string): OpDef | undefined {
  const cmp = c.op === "multi_in" ? "in" : c.op;
  return OPS.find((o) => o.cmp === cmp && o.not === !!c.not && o.kinds.includes(kind) && o.value !== "checked");
}

/** The designer's comparison for an operator on a field of this kind ("any of" is multi_in on a multi kind). */
export const cmpOf = (o: OpDef, kind: string) => (o.cmp === "in" && kind === "multi" ? "multi_in" : o.cmp);

/** The actions, by the words a spec uses. Fields and sections name them the same; the designer doesn't. */
export const ACTION_WORDS: Record<string, string> = {
  show: "show", unhide: "show", display: "show", reveal: "show", appear: "show",
  require: "require", required: "require", makerequired: "require", mandatory: "require",
  lock: "lock", readonly: "lock", makereadonly: "lock", locked: "lock",
  highlight: "highlight", highlighted: "highlight", flag: "highlight",
  expand: "expand", open: "expand", unfold: "expand",
  scrollto: "scroll to", scroll: "scroll to", jumpto: "scroll to", goto: "scroll to",
};
export const findAction = (word: string) => own(ACTION_WORDS, loose(word));
export const FIELD_ACTION: Record<string, string> = { show: "unhide", require: "require_field", lock: "lock_field", highlight: "highlight" };
export const SECTION_ACTION: Record<string, string> = { show: "unhide", expand: "expand", "scroll to": "scroll", require: "require_fields", lock: "lock_fields" };
/** The spec's word for a design action. */
export const actionWord = (action: string, section: boolean) => Object.entries(section ? SECTION_ACTION : FIELD_ACTION).find(([, v]) => v === action)?.[0] ?? action;

/**
 * The designer's Condition Logic, checked and written its way: numbers joined by "and" or "or", brackets
 * hugging what they hold ("1 and (2 or 3)"). Every condition must be used, only those, and "and" and "or"
 * can't mix without brackets. null when it isn't valid.
 */
export function normalizeLogic(logic: string, n: number): string | null {
  const toks = logic.toLowerCase().match(/\d+|[a-z]+|\(|\)|[^\s\da-z()]+/g) ?? [];
  let i = 0;
  const used = new Set<number>();
  const out: string[] = [];
  const term = (): boolean => {
    const t = toks[i];
    if (t === "(") {
      out.push("(");
      i++;
      if (!expr()) return false;
      if (toks[i] !== ")") return false;
      out.push(")");
      i++;
      return true;
    }
    if (t !== undefined && /^\d+$/.test(t)) {
      const k = Number(t);
      if (k < 1 || k > n) return false;
      used.add(k);
      out.push(String(k));
      i++;
      return true;
    }
    return false;
  };
  const expr = (): boolean => {
    if (!term()) return false;
    let joint = "";
    while (toks[i] === "and" || toks[i] === "or") {
      if (joint && toks[i] !== joint) return false;
      joint = toks[i]!;
      out.push(joint);
      i++;
      if (!term()) return false;
    }
    return true;
  };
  if (!expr() || i !== toks.length || used.size !== n) return null;
  return out.join(" ").replace(/\( /g, "(").replace(/ \)/g, ")");
}

/** The logic for "all" or "any" of n conditions. */
export const joinLogic = (n: number, any: boolean) => Array.from({ length: n }, (_, i) => String(i + 1)).join(any ? " or " : " and ");

/** A masked field's options: label and stored value. Others: the label twice. */
export function optionPairs(f: Pick<DField, "type" | "options">): { label: string; value: string }[] {
  return (f.options ?? [])
    .filter((o) => o !== "")
    .map((o) => {
      if (RULE_KIND[f.type] !== "masked") return { label: o, value: o };
      const i = o.lastIndexOf("|");
      return i < 0 ? { label: o, value: o } : { label: o.slice(0, i), value: o.slice(i + 1) };
    });
}

/** A time written "14:30", "2:30 PM" or "2pm", as the designer's 24-hour "14:30". null if it isn't one. */
export function time24(s: string): string | null {
  const m = /^(\d{1,2})(?::(\d{2}))?\s*([ap])?\.?\s*m?\.?$/i.exec(s.trim());
  if (!m) return null;
  let h = Number(m[1]);
  const min = m[2] ?? "00";
  if (m[3]) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (m[3].toLowerCase() === "p" ? 12 : 0);
  } else if (m[2] === undefined) return null;
  if (h > 23 || Number(min) > 59) return null;
  return `${String(h).padStart(2, "0")}:${min}`;
}

export type SpecValue = string | number | (string | number)[];

/** A design condition in the spec's words: its operator and value (a masked field's labels, numbers as numbers). */
export function specCondition(c: DRuleCondition, f: Pick<DField, "type" | "options"> | undefined): { op: string; value?: SpecValue } {
  const kind = f ? RULE_KIND[f.type] ?? "" : "";
  const o = opOf(c, kind);
  if (!o) return { op: `${c.not ? "not " : ""}${c.op}`, ...(c.value ? { value: c.value } : {}) };
  const v = c.value ?? "";
  const pairs = f ? optionPairs(f) : [];
  const label = (x: string) => pairs.find((p) => p.value === x)?.label ?? x;
  const num = (x: string) => (/^-?\d+(\.\d+)?$/.test(x) ? Number(x) : x);
  switch (o.value) {
    case "none":
    case "checked":
      return { op: o.name };
    case "days":
      return { op: o.name, value: num(v) };
    case "two":
      return { op: o.name, value: v.split("|").map((x) => (kind === "time" ? x : num(x))) };
    case "list":
      return { op: o.name, value: v.split("|").map(label) };
    case "one":
      if (o.cmp === "=" && (kind === "select" || kind === "masked")) return { op: o.name, value: label(v) };
      return { op: o.name, value: kind === "number" || kind === "masked" ? num(v) : v };
  }
}

export const valueText = (v: SpecValue | undefined, op: string) =>
  v === undefined ? "" : Array.isArray(v) ? (op.endsWith("between") ? ` ${v.join(" and ")}` : ` ${v.map((x) => JSON.stringify(x)).join(", ")}`) : op.includes("within") ? ` ${v} days` : ` ${JSON.stringify(v)}`;

/** Each rule in plain words: "Military details: if Veteran Status equals "Yes" -> show Year Entered Military Service". */
export function describeRules(rules: DRule[] | undefined, sections: DSection[]): string[] {
  const fields = new Map(sections.flatMap((s) => s.rows.flat()).map((f) => [f.guid, f]));
  return (rules ?? []).map((r) => {
    const parts = r.conditions.map((c) => {
      const f = fields.get(c.field);
      const x = specCondition(c, f);
      return `${f?.label ?? "(a field that's gone)"} ${x.op}${valueText(x.value, x.op)}`;
    });
    const logic = (r.logic || parts.map((_, i) => String(i + 1)).join(" and ")).replace(/\d+/g, (k) => parts[Number(k) - 1] ?? k);
    const acts = r.actions.map((a) =>
      a.section !== undefined
        ? `${actionWord(a.action, true)} section ${sections.find((s) => s.id === a.section)?.name ?? "(a section that's gone)"}`
        : `${actionWord(a.action, false)} ${fields.get(a.field ?? "")?.label ?? "(a field that's gone)"}`,
    );
    return `${r.name}: if ${logic} -> ${acts.join(", ")}`;
  });
}

// ── The Forms page's rule builder ─────────────────────────────────────────

/** A field Apricot keeps secret: never in form logic. */
export const isSecure = (f: Pick<DField, "props">) => f.props?.secure_field === 1 || f.props?.secure_field === "1";

/** The kind a rule can test this field as, or undefined when rules can't test it. */
export const ruleKind = (f: Pick<DField, "type" | "props">): string | undefined => (isSecure(f) ? undefined : RULE_KIND[f.type]);

/** The operators the rule builder offers for a kind: all but "checked", which "any of" with the one option does too. */
export const builderOps = (kind: string) => OPS.filter((o) => o.kinds.includes(kind) && o.value !== "checked");

const isNumber = (x: string) => /^-?\d+(\.\d+)?$/.test(x.trim());
const isClock = (x: string) => /^([01]?\d|2[0-3]):[0-5]\d$/.test(x.trim());

/** What's missing or wrong in one condition, in words for people. null when it's ready. */
export function conditionIssue(c: DRuleCondition, f: DField | undefined): string | null {
  if (!c.field) return "pick a field.";
  if (!f) return "its field is no longer on the form.";
  if (isSecure(f)) return `${f.label} is a secure field. Apricot doesn't allow secure fields in form logic.`;
  const kind = ruleKind(f);
  if (!kind) return `rules can't test ${f.label} (this type of field).`;
  if (!c.op) return "pick a test.";
  const o = opOf(c, kind);
  if (!o) return `${f.label} can't be tested that way. Pick another test.`;
  const v = c.value ?? "";
  const options = optionPairs(f).map((p) => p.value);
  const gone = (x: string) => `${f.label} no longer has the option "${optionPairs(f).find((p) => p.value === x)?.label ?? x}".`;
  switch (o.value) {
    case "none":
    case "checked":
      return null;
    case "days":
      return /^\d+$/.test(v.trim()) && Number(v) >= 1 ? null : "enter a number of days, 1 or more.";
    case "list": {
      const picked = v.split("|").filter(Boolean);
      if (!picked.length) return "pick at least one option.";
      const missing = picked.find((x) => !options.includes(x));
      return missing === undefined ? null : gone(missing);
    }
    case "two": {
      const [a = "", b = ""] = v.split("|");
      if (kind === "time") return isClock(a) && isClock(b) ? null : "enter both times.";
      return isNumber(a) && isNumber(b) ? null : "enter both numbers.";
    }
    case "one": {
      const choice = o.cmp === "=" && (kind === "select" || kind === "masked");
      if (!v.trim()) return choice ? "pick an option." : kind === "time" ? "enter a time." : kind === "number" || kind === "masked" ? "enter a number." : "enter a value.";
      if (choice) return options.includes(v) ? null : gone(v);
      if (kind === "time") return isClock(v) ? null : "enter a time.";
      if (kind === "number" || kind === "masked") return isNumber(v) ? null : "enter a number.";
      return null;
    }
  }
}

/**
 * What's missing or wrong in each rule, in words for people: one list per rule, empty when it's ready to go
 * to Apricot. The Forms page shows these by the rule and won't send the form until they're fixed.
 */
export function ruleIssues(rules: DRule[] | undefined, sections: DSection[]): string[][] {
  const fields = new Map(sections.flatMap((s) => s.rows.flat()).map((f) => [f.guid, f]));
  const ids = new Set(sections.map((s) => s.id));
  const names = (rules ?? []).map((r) => r.name.replace(/\s+/g, " ").trim().toLowerCase());
  return (rules ?? []).map((r, ri) => {
    const out: string[] = [];
    const name = names[ri]!;
    if (!name) out.push("Give the rule a name.");
    else if (names.indexOf(name) !== ri) out.push(`Another rule is also named "${r.name.trim()}".`);
    if (!r.conditions.length) out.push("Add a condition.");
    r.conditions.forEach((c, ci) => {
      const m = conditionIssue(c, fields.get(c.field));
      if (m) out.push(`Condition ${ci + 1}: ${m}`);
    });
    const n = r.conditions.length;
    if (n > 1 && r.logic && normalizeLogic(r.logic, n) === null)
      out.push(`The combination "${r.logic}" doesn't work. Use each number from 1 to ${n} once, joined by "and" or "or", with brackets when you mix them: "1 and (2 or 3)".`);
    if (!r.actions.length) out.push("Add what the rule does.");
    r.actions.forEach((a, ai) => {
      const at = `Action ${ai + 1}:`;
      if (a.section !== undefined) {
        if (!ids.has(a.section)) out.push(`${at} its section is no longer on the form.`);
        else if (!SECTION_ACTIONS.includes(a.action)) out.push(`${at} pick what happens to the section.`);
      } else if (!a.field) out.push(`${at} pick a field or section.`);
      else {
        const f = fields.get(a.field);
        if (!f) out.push(`${at} its field is no longer on the form.`);
        else if (isSecure(f)) out.push(`${at} ${f.label} is a secure field. Apricot doesn't allow secure fields in form logic.`);
        else if (!FIELD_ACTIONS.includes(a.action)) out.push(`${at} pick what happens to ${f.label}.`);
      }
    });
    return out;
  });
}
