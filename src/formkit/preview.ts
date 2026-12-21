// The form preview's logic: answers, calculations and form logic rules, worked out the way Apricot's data entry
// page does as far as we know it. Pure functions, so they can be tested without a browser. FormPreview.tsx draws
// the form. Used by the toolkit's Forms page and the skill's editor page.
import type { DField, DRule, DRuleCondition, DSection, Design } from "../web/pages/alpha/layout";
import { optionPairs, RULE_KIND } from "./rules";

/** One field's answer: text, a list (multi-selects, checkboxes) or named parts (Name, Address, Dropdown Date). */
export type Answer = string | string[] | Record<string, string>;
export type Answers = Record<string, Answer>;

/** Dates as Apricot keeps them: "YYYY-MM-DD", in local time. */
export const isoDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const parseDate = (s: string): Date | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
};
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

export const fieldsOf = (sections: DSection[]) => sections.flatMap((s) => s.rows.flat());
const prop = (f: DField, key: string) => String(f.props?.[key] ?? "");
const flag = (f: DField, key: string) => prop(f, key) === "1";

/** The answers a new record starts with: default values, today's date, the time now. */
export function startAnswers(design: Pick<Design, "sections">, now: Date): Answers {
  const out: Answers = {};
  for (const f of fieldsOf(design.sections)) {
    const def = prop(f, "default_value").trim();
    if ((f.type === 17 || f.type === 92) && flag(f, "default_date")) {
      out[f.guid] = f.type === 17 ? isoDate(now) : { y: String(now.getFullYear()), m: String(now.getMonth() + 1).padStart(2, "0"), d: String(now.getDate()).padStart(2, "0") };
    } else if (f.type === 30 && flag(f, "default_to_now")) {
      out[f.guid] = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    } else if (def) {
      if (f.type === 23 || f.type === 26) out[f.guid] = def.split("|").map((x) => x.trim()).filter(Boolean);
      else if (RULE_KIND[f.type] === "masked") {
        // A default may be written as the label or the stored value.
        const pair = optionPairs(f).find((p) => p.value === def || p.label.toLowerCase() === def.toLowerCase());
        out[f.guid] = pair?.value ?? def;
      } else out[f.guid] = def;
    }
  }
  return out;
}

/** A field's answer as one text: Dropdown Date as "YYYY-MM-DD" (when complete), lists and parts joined. */
export function answerText(f: DField, a: Answer | undefined): string {
  if (a === undefined) return "";
  if (typeof a === "string") return a.trim();
  if (Array.isArray(a)) return a.join("|");
  if (f.type === 92) {
    const style = prop(f, "display_style") || "d_m_y";
    if (!a.y) return "";
    if (style === "y") return `${a.y}-01-01`;
    if (!a.m) return "";
    if (style === "m_y") return `${a.y}-${a.m}-01`;
    return a.d ? `${a.y}-${a.m}-${a.d}` : "";
  }
  return Object.values(a).map((x) => x.trim()).filter(Boolean).join(" ");
}

/** Is the field filled in, as a required check sees it? A Name needs its first and last parts. */
export function isFilled(f: DField, a: Answer | undefined): boolean {
  if (a === undefined) return false;
  if (f.type === 5 && typeof a === "object" && !Array.isArray(a)) return !!a.first?.trim() && !!a.last?.trim();
  if (Array.isArray(a)) return a.length > 0;
  return answerText(f, a) !== "";
}

// ── Calculations ───────────────────────────────────────────────────────────

const num = (s: string) => (s.trim() !== "" && !Number.isNaN(Number(s)) ? Number(s) : null);
const round2 = (n: number) => String(Math.round(n * 100) / 100);
const minutes = (t: string) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(t);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
const INTERVAL_DAYS: Record<string, number> = { Days: 1, Weeks: 7 };

/**
 * Every calculation's value from the answers: Add, Subtract, Multiply, Divide, Round, Date After and Before, Date and
 * Time Difference. Empty when an input is missing. A calculation may read another one, so this goes round a few times.
 */
export function calculate(sections: DSection[], answers: Answers): Record<string, string> {
  const fields = fieldsOf(sections);
  const out: Record<string, string> = {};
  const value = (guid: string) => {
    if (guid in out) return out[guid]!;
    const f = fields.find((x) => x.guid === guid);
    if (!f) return "";
    const a = answers[guid];
    // A masked choice counts as its stored value; a milestone as its level.
    return answerText(f, a);
  };
  const inputs = (f: DField) =>
    Object.keys(f.props ?? {})
      .filter((k) => /^calc_field_\d+$/.test(k) && prop(f, k))
      .sort((a, b) => Number(a.slice(11)) - Number(b.slice(11)))
      .map((k) => value(prop(f, k)));
  for (let pass = 0; pass < 4; pass++) {
    for (const f of fields) {
      let v = "";
      if ([45, 46, 47, 48].includes(f.type)) {
        const ns = inputs(f).map(num);
        if (ns.length >= 2 && ns.every((n) => n !== null)) {
          const [a, b] = ns as [number, number];
          const all = ns as number[];
          const r =
            f.type === 45 ? all.reduce((x, y) => x + y, 0)
            : f.type === 47 ? all.reduce((x, y) => x * y, 1)
            : f.type === 46 ? a - b
            : b === 0 ? null : a / b;
          if (r !== null) v = round2(r);
        }
      } else if (f.type === 68) {
        const n = num(value(prop(f, "calc_field")));
        if (n !== null) v = String(Math.round(n));
      } else if (f.type === 56 || f.type === 57) {
        const d = parseDate(value(prop(f, "calc_field_date")));
        const span = num(value(prop(f, "calc_field_span")));
        if (d && span !== null) {
          const sign = f.type === 56 ? 1 : -1;
          const unit = prop(f, "interval") || "Days";
          const r = unit === "Months" ? new Date(d.getFullYear(), d.getMonth() + sign * span, d.getDate()) : unit === "Years" ? new Date(d.getFullYear() + sign * span, d.getMonth(), d.getDate()) : addDays(d, sign * span * (INTERVAL_DAYS[unit] ?? 1));
          v = isoDate(r);
        }
      } else if (f.type === 58) {
        const [a, b] = inputs(f).map(parseDate);
        if (a && b) {
          const unit = prop(f, "interval") || "Days";
          const days = Math.round((b.getTime() - a.getTime()) / 86400000);
          const months = (b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth() - (b.getDate() < a.getDate() ? 1 : 0);
          v = String(unit === "Weeks" ? Math.trunc(days / 7) : unit === "Months" ? months : unit === "Years" ? Math.trunc(months / 12) : days);
        }
      } else if (f.type === 93) {
        const [a, b] = inputs(f).map(minutes);
        if (a !== null && a !== undefined && b !== null && b !== undefined) v = prop(f, "display_style") === "hour" ? round2((b - a) / 60) : String(b - a);
      } else continue;
      out[f.guid] = v;
    }
  }
  return out;
}

// ── Form logic ─────────────────────────────────────────────────────────────

const low = (s: string) => s.trim().toLowerCase();
const same = (a: string, b: string) => {
  const x = num(a), y = num(b);
  return x !== null && y !== null ? x === y : low(a) === low(b);
};

/** Does one condition hold? `value` is the field's answer as Apricot would test it. */
export function conditionHolds(c: DRuleCondition, f: DField, answer: Answer | undefined, calc: string | undefined, today: Date): boolean {
  const kind = RULE_KIND[f.type] ?? "text";
  const list = Array.isArray(answer) ? answer : [];
  const v = calc ?? (Array.isArray(answer) ? "" : answerText(f, answer));
  const want = c.value ?? "";
  const wants = want.split("|");
  const order = (a: string, b: string) => {
    // Numbers as numbers; dates and 24-hour times compare as text.
    const x = num(a), y = num(b);
    return x !== null && y !== null ? x - y : a < b ? -1 : a > b ? 1 : 0;
  };
  let r: boolean;
  if (kind === "multi") {
    switch (c.op) {
      case "empty": r = list.length === 0; break;
      case "in":
      case "multi_in": r = list.some((x) => wants.some((w) => same(x, w))); break;
      case "all": r = wants.every((w) => list.some((x) => same(x, w))); break;
      case "begins": r = list.some((x) => low(x).startsWith(low(want))); break;
      case "ends": r = list.some((x) => low(x).endsWith(low(want))); break;
      case "contains": r = list.some((x) => low(x).includes(low(want))); break;
      default: r = false;
    }
    return c.not ? !r : r;
  }
  if (c.op === "empty") r = v === "";
  else if (v === "") {
    // An empty field doesn't pass a test of size or time, its opposite included: "at least 6" is stored as "not
    // less than 6". "Does not equal" and the text tests do hold. (Apricot's own behavior here isn't confirmed.)
    if (!["=", "begins", "ends", "contains", "in"].includes(c.op)) return false;
    r = false;
  } else {
    const d = kind === "date" ? parseDate(v) : null;
    const t0 = addDays(today, 0);
    switch (c.op) {
      case "=": r = same(v, want); break;
      case ">":
      case "later": r = order(v, want) > 0; break;
      case "<":
      case "earlier": r = order(v, want) < 0; break;
      case "between": r = wants.length === 2 && order(v, wants[0]!) >= 0 && order(v, wants[1]!) <= 0; break;
      case "begins": r = low(v).startsWith(low(want)); break;
      case "ends": r = low(v).endsWith(low(want)); break;
      case "contains": r = low(v).includes(low(want)); break;
      case "in": r = wants.some((w) => same(v, w)); break;
      case "today": r = !!d && isoDate(d) === isoDate(t0); break;
      case "thisweek": {
        const start = addDays(t0, -t0.getDay());
        r = !!d && d >= start && d < addDays(start, 7);
        break;
      }
      case "thismonth": r = !!d && d.getFullYear() === t0.getFullYear() && d.getMonth() === t0.getMonth(); break;
      case "thisyear": r = !!d && d.getFullYear() === t0.getFullYear(); break;
      case "last": r = !!d && d <= t0 && d >= addDays(t0, -(num(want) ?? 0)); break;
      case "next": r = !!d && d >= t0 && d <= addDays(t0, num(want) ?? 0); break;
      default: r = false;
    }
  }
  return c.not ? !r : r;
}

/**
 * A rule's Condition Logic ("1 and (2 or 3)") worked out with each condition's result. "and" goes before "or".
 * No logic, or logic that can't be read: all conditions.
 */
export function logicHolds(logic: string | undefined, results: boolean[]): boolean {
  const all = () => results.length > 0 && results.every(Boolean);
  if (!logic?.trim()) return all();
  const tokens = logic.toLowerCase().match(/\d+|and|or|\(|\)/g) ?? [];
  let i = 0;
  const fail = Symbol();
  const atom = (): boolean => {
    const t = tokens[i++];
    if (t === "(") {
      const v = or();
      if (tokens[i++] !== ")") throw fail;
      return v;
    }
    if (t && /^\d+$/.test(t) && Number(t) >= 1 && Number(t) <= results.length) return results[Number(t) - 1]!;
    throw fail;
  };
  const and = (): boolean => {
    let v = atom();
    while (tokens[i] === "and") { i++; const w = atom(); v = v && w; }
    return v;
  };
  const or = (): boolean => {
    let v = and();
    while (tokens[i] === "or") { i++; const w = and(); v = v || w; }
    return v;
  };
  try {
    const v = or();
    return i === tokens.length ? v : all();
  } catch {
    return all();
  }
}

/** What the rules do to the form right now. Field entries are GUIDs; section entries are section ids. */
export interface Effects {
  /** Fields and sections that aren't on the screen: hidden in their settings or waiting for a rule to show them. */
  hidden: Set<string>;
  required: Set<string>;
  locked: Set<string>;
  highlighted: Set<string>;
  /** Sections a rule scrolls to or expands now. */
  scrollTo: Set<string>;
  /** Each rule: does it hold now? */
  holding: boolean[];
}

export function effects(design: Pick<Design, "sections" | "rules">, answers: Answers, calcs: Record<string, string>, today: Date): Effects {
  const fields = fieldsOf(design.sections);
  const byGuid = new Map(fields.map((f) => [f.guid, f]));
  const rules: DRule[] = design.rules ?? [];
  const holding = rules.map((r) => {
    const results = r.conditions.map((c) => {
      const f = byGuid.get(c.field);
      return !!f && conditionHolds(c, f, answers[f.guid], calcs[f.guid], today);
    });
    return logicHolds(r.logic, results);
  });
  // Apricot has no hide action: whatever a rule shows starts hidden.
  const hidden = new Set<string>([...rules.flatMap((r) => r.actions.filter((a) => a.action === "unhide").map((a) => a.section ?? a.field ?? "")), ...fields.filter((f) => f.settings?.hidden).map((f) => f.guid)]);
  const required = new Set(fields.filter((f) => f.required).map((f) => f.guid));
  const locked = new Set(fields.filter((f) => f.settings?.readOnly).map((f) => f.guid));
  const highlighted = new Set<string>();
  const scrollTo = new Set<string>();
  const inSection = (id: string) => design.sections.find((s) => s.id === id)?.rows.flat().map((f) => f.guid) ?? [];
  rules.forEach((r, i) => {
    if (!holding[i]) return;
    for (const a of r.actions) {
      if (a.section !== undefined) {
        if (a.action === "unhide") hidden.delete(a.section);
        else if (a.action === "require_fields") inSection(a.section).forEach((g) => required.add(g));
        else if (a.action === "lock_fields") inSection(a.section).forEach((g) => locked.add(g));
        else if (a.action === "scroll" || a.action === "expand") scrollTo.add(a.section);
      } else if (a.field) {
        if (a.action === "unhide") hidden.delete(a.field);
        else if (a.action === "require_field") required.add(a.field);
        else if (a.action === "lock_field") locked.add(a.field);
        else if (a.action === "highlight") highlighted.add(a.field);
      }
    }
  });
  return { hidden, required, locked, highlighted, scrollTo, holding };
}

/** What stops the record from saving: required fields left empty, numbers out of range. Hidden fields don't count. */
export function saveProblems(design: Pick<Design, "sections">, answers: Answers, fx: Effects): Record<string, string> {
  const out: Record<string, string> = {};
  for (const s of design.sections) {
    if (fx.hidden.has(s.id)) continue;
    for (const f of s.rows.flat()) {
      if (fx.hidden.has(f.guid)) continue;
      const a = answers[f.guid];
      if (fx.required.has(f.guid) && !isFilled(f, a)) {
        out[f.guid] = f.type === 5 ? "Enter the first and last name." : "This field is required.";
        continue;
      }
      const n = typeof a === "string" ? num(a) : null;
      const min = num(prop(f, "minimum_value")), max = num(prop(f, "maximum_value"));
      if (n !== null && min !== null && n < min) out[f.guid] = `Enter ${min} or more.`;
      else if (n !== null && max !== null && n > max) out[f.guid] = `Enter ${max} or less.`;
    }
  }
  return out;
}
