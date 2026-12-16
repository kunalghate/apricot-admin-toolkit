// Apricot's field types for the form builder skill: names people use for them, what each one is for,
// and what it needs before Apricot can use it. The type list and their settings come from the Forms
// (Alpha) page (layout.ts, builtin-catalog.ts), so the skill and the toolkit agree.
import { BUILTIN_CATALOG } from "../web/pages/alpha/builtin-catalog";
import { FIELD_TYPES, holdsValue, optionStyle, TIER2_NO_DUPLICATE } from "../web/pages/alpha/layout";
import type { AlphaPropDef } from "../shared/types";

export { FIELD_TYPES, holdsValue, optionStyle, TIER2_NO_DUPLICATE };

export interface TypeInfo {
  id: number;
  label: string;
  group: string;
  /** What it's for, in one line. */
  use: string;
  /** Other names for it, in other systems and in plain speech. */
  aliases: string[];
  /** It needs something set up in this organization's Apricot (a form, query, list, user…). */
  setup?: string;
}

// One line on each type, and the words that should find it. Keep aliases lowercase.
const ABOUT: Record<number, { use: string; aliases: string[]; setup?: string }> = {
  1: { use: "One line of text.", aliases: ["text", "short text", "single line", "single line text", "text box", "textbox", "input", "string", "short answer", "free text"] },
  4: { use: "Several lines of text.", aliases: ["long text", "paragraph", "textarea", "text area", "multi line", "multiline", "notes", "comments", "long answer", "rich text", "memo"] },
  3: { use: "A text log: people add to it, nobody changes what's there.", aliases: ["append", "log", "running notes", "case notes log", "journal"] },
  2: { use: "A whole number.", aliases: ["number", "integer", "numeric", "count", "whole number", "spinner", "stepper"] },
  13: { use: "A number with decimals.", aliases: ["decimal", "float", "double", "percentage", "percent"] },
  14: { use: "An amount of money.", aliases: ["currency", "money", "amount", "dollar", "price", "cost"] },
  11: { use: "An email address.", aliases: ["email", "e-mail", "email address"] },
  19: { use: "A phone number.", aliases: ["phone", "telephone", "phone number", "mobile", "cell", "tel"] },
  7: { use: "A web address.", aliases: ["website", "url", "web address", "link url", "web link"] },
  16: { use: "A Social Security number, shown masked.", aliases: ["ssn", "social security number", "social security", "tax id"] },
  17: { use: "A date with a calendar picker.", aliases: ["date", "date picker", "calendar", "dob", "date of birth", "birthdate"] },
  92: { use: "A date picked as month, day and year dropdowns.", aliases: ["dropdown date", "date dropdowns", "month day year"] },
  30: { use: "A time of day.", aliases: ["time", "time picker", "clock"] },
  32: { use: "An appointment with start and end times.", aliases: ["scheduler", "appointment", "calendar event", "booking"], setup: "Calendar groups and resources, if used, are set in Apricot." },
  5: { use: "A person's name in parts (first, middle, last).", aliases: ["name", "full name", "person name", "client name"] },
  6: { use: "Street address lines only.", aliases: ["address lines", "street address", "street"] },
  69: { use: "A full US address (street, city, state, zip, county) with lookup and map.", aliases: ["address", "address lookup", "mailing address", "home address", "us address", "location"] },
  75: { use: "An address anywhere in the world, with lookup.", aliases: ["global address", "international address", "address global lookup"] },
  100: { use: "An address in a chosen region, with the parts you pick.", aliases: ["universal address", "universal address lookup"] },
  8: { use: "A US state.", aliases: ["state", "us state", "province"] },
  9: { use: "A US zip code.", aliases: ["zip", "zip code", "postal code", "postcode"] },
  22: { use: "Pick one option from a list.", aliases: ["dropdown", "drop down", "select", "picklist", "pick list", "combobox", "combo box", "single select", "choice", "list"] },
  23: { use: "Pick several options from a dropdown list.", aliases: ["multi select", "multiselect", "multi-select", "multiple select", "tags", "chips", "multi select dropdown", "multi picklist"] },
  24: { use: "Pick one option, all shown as buttons.", aliases: ["radio", "radio button", "radio buttons", "radio group", "single choice", "option buttons", "yes no", "yes/no", "toggle", "switch", "segmented control", "choose one", "pick one", "single choice radio"] },
  26: { use: "Tick any number of options, all shown. One option makes a single tick box.", aliases: ["checkbox", "checkboxes", "check box", "check boxes", "tick box", "tick boxes", "checklist", "multiple choice", "select all that apply", "check all that apply", "tick all that apply"] },
  62: { use: "A rating scale; each answer stores a number (\"Agree|3\").", aliases: ["likert", "likert scale", "rating", "rating scale", "scale", "star rating", "stars", "slider", "satisfaction", "score", "nps", "agreement scale"] },
  76: { use: "A dropdown whose stored values are hidden from the people filling it in.", aliases: ["masked dropdown", "scored dropdown", "hidden value dropdown"] },
  77: { use: "Radio buttons whose stored values are hidden from the people filling them in.", aliases: ["masked radio", "masked radio button", "scored radio", "hidden value radio"] },
  31: { use: "Progress on a goal: up to 10 levels, stored as 10 down to 1.", aliases: ["milestones", "goals", "milestones/goals", "goal progress", "progress"] },
  88: { use: "Pick an Apricot user (staff member).", aliases: ["user list", "user", "staff", "staff picker", "assigned to", "case manager", "worker", "owner"] },
  101: { use: "A list Apricot fills from a preset (programs, sites, users…).", aliases: ["smart list"], setup: "Pick the preset in Apricot after creating the form." },
  45: { use: "Adds two or more number fields.", aliases: ["add", "sum", "total", "calculation add", "plus"] },
  46: { use: "Subtracts one number field from another.", aliases: ["subtract", "difference", "minus", "calculation subtract"] },
  47: { use: "Multiplies two or more number fields.", aliases: ["multiply", "product", "times", "calculation multiply"] },
  48: { use: "Divides one number field by another.", aliases: ["divide", "ratio", "division", "calculation divide"] },
  68: { use: "Rounds a number field.", aliases: ["round", "rounding", "calculation round"], setup: "Pick the rounding function in Apricot after creating the form." },
  56: { use: "A date some time after another date field.", aliases: ["date after", "due date", "follow up date", "calculation date after"] },
  57: { use: "A date some time before another date field.", aliases: ["date before", "calculation date before"] },
  58: { use: "The time between two date fields (days, months, years).", aliases: ["date difference", "age", "duration", "days between", "length of stay", "calculation date difference"] },
  93: { use: "The time between two time fields.", aliases: ["time difference", "hours", "duration time", "calculation time difference"] },
  38: { use: "Connects this record to records on another form.", aliases: ["link", "relationship", "lookup", "reference", "related record", "linked record"], setup: "Needs the form it links to." },
  64: { use: "Copies a field from a linked record.", aliases: ["auto populate", "autopopulate", "auto fill", "copied field"], setup: "Needs a Link on this form and the field to copy, picked in Apricot." },
  49: { use: "A dropdown filled from another form's records, through a query.", aliases: ["dynamic dropdown", "dependent dropdown", "cascading dropdown", "record dropdown"], setup: "Needs a form and a saved query in Apricot." },
  50: { use: "Checkboxes filled from another form's records, through a query.", aliases: ["dynamic checkboxes", "record checkboxes"], setup: "Needs a form and a saved query in Apricot." },
  89: { use: "A number Apricot fills from a query.", aliases: ["dynamic number", "query number"], setup: "Needs a saved query in Apricot." },
  91: { use: "Text Apricot fills from a query.", aliases: ["dynamic text", "query text"], setup: "Needs a saved query in Apricot." },
  40: { use: "Sends an email when a record is saved.", aliases: ["email trigger", "notification", "email alert", "send email"], setup: "Set the recipients and message in Apricot after creating the form." },
  67: { use: "Makes an Apricot user from the record.", aliases: ["user creation", "create user", "portal user"], setup: "Pick the user template in Apricot after creating the form." },
  70: { use: "Locks the record once it's saved.", aliases: ["record lock", "lock", "lock record", "finalize"], setup: "Set who can unlock it in Apricot after creating the form." },
  27: { use: "Text on the form that holds no value: a heading, instructions or a note.", aliases: ["label", "heading", "header", "instructions", "static text", "description", "note", "help text", "paragraph text", "divider", "section header", "display text"] },
  28: { use: "Formatted text (HTML) that holds no value.", aliases: ["html", "label html", "rich label", "formatted text", "html block"] },
  29: { use: "One uploaded file.", aliases: ["file", "file upload", "upload", "attachment", "attach doc", "document", "attach file"] },
  102: { use: "Several uploaded files.", aliases: ["multiple files", "attach docs multiple", "multi file", "files", "attachments"] },
  72: { use: "A picture, shown on the record.", aliases: ["image", "photo", "picture", "headshot"] },
  61: { use: "A signature drawn or typed on the record.", aliases: ["signature", "sign", "e-signature", "esignature", "signature pad"] },
};

/** The field types with what the skill knows about them. */
export const TYPES: TypeInfo[] = FIELD_TYPES.map((t) => ({ ...t, ...(ABOUT[t.id] ?? { use: "", aliases: [] }) }));

const byId = new Map(TYPES.map((t) => [t.id, t]));
export const typeInfo = (id: number) => byId.get(id);

/** Lowercase, with anything that isn't a letter or digit taken out: "Multi-Line" and "multi line" agree. */
export const loose = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");

const index = new Map<string, number>();
for (const t of TYPES) {
  index.set(loose(t.label), t.id);
  index.set(String(t.id), t.id);
}
for (const t of TYPES) for (const a of t.aliases) if (!index.has(loose(a))) index.set(loose(a), t.id);

/** A type from its ID, name or another name for it. */
export function findType(v: unknown): TypeInfo | undefined {
  if (typeof v === "number") return byId.get(v);
  if (typeof v !== "string") return undefined;
  const id = index.get(loose(v));
  return id === undefined ? undefined : byId.get(id);
}

/** Closest type names, for "did you mean". */
export function nearTypes(v: string, n = 3): string[] {
  const key = loose(v);
  const scored: { label: string; d: number }[] = [];
  for (const [name, id] of index) {
    if (/^\d+$/.test(name)) continue;
    const d = distance(key, name) / Math.max(key.length, name.length, 1);
    scored.push({ label: byId.get(id)!.label, d: name.includes(key) || key.includes(name) ? d / 2 : d });
  }
  scored.sort((a, b) => a.d - b.d);
  return [...new Set(scored.map((s) => s.label))].slice(0, n);
}

export function distance(a: string, b: string) {
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0]!;
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j]!;
      dp[j] = Math.min(dp[j]! + 1, dp[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length]!;
}

/** The type's own settings (special properties), as Apricot's Form Designer panel shows them. */
export const typeSettings = (id: number): AlphaPropDef[] => BUILTIN_CATALOG.types[String(id)] ?? [];

/**
 * Settings that point at things of one organization (forms, lists, users, queries) or that the toolkit
 * fills in itself. A design names these differently (linkTo, inputs) or leaves them to Apricot.
 */
export const ORG_SETTINGS = new Set([
  "lookuplist_guid", "lookuplist_id", "link_to", "target_form_guid", "target_field_guid", "target_field_id", "linked_field_guid",
  "linked_field_id", "linking_field_guid", "query_id", "smart_preset_id", "generic_user", "allowed_sites", "allowed_programs",
  "exchange_calendar_group_ids", "exchange_calendar_resource_ids", "math_function",
]);
