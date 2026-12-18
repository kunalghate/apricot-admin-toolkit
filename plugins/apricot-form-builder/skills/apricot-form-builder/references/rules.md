# Form logic rules

A rule shows, requires, locks or highlights fields and sections, based on the answers on the form. Use one
whenever the source shows a question only for some answers ("If yes, which branch?"). Rules go in the
form's `rules` list. The script makes them in Apricot and turns on the form setting "Enable Form Logic".

```json
"rules": [
  { "name": "Military details",
    "when": [ { "field": "Veteran Status", "op": "equals", "value": "Yes" } ],
    "then": [ { "action": "show", "field": "Year Entered Military Service" },
              { "action": "show", "section": "Military Service" } ] },
  { "name": "Other income",
    "when": [ { "field": "Income Sources", "op": "any of", "value": ["Other"] } ],
    "then": [ { "action": "show", "field": "Other Income Source" }, { "action": "require", "field": "Other Income Source" } ] }
]
```

## Rule keys

| Key | What |
|---|---|
| `name` | Unique on the form. Left out: named after the first action ("Show Branch") |
| `when` | The conditions: `{ "field", "op", "value" }`. The field is a label or `ref` on the same form |
| `match` | `"all"` (the default) or `"any"` of the conditions |
| `logic` | Instead of `match`, for a mix: `"1 and (2 or 3)"`. Numbers are the conditions in order; use brackets when you mix "and" and "or" |
| `then` | The actions: `{ "action", "field" }` or `{ "action", "section" }` |

## Actions

| On a field | On a section |
|---|---|
| `show`, `require`, `lock`, `highlight` | `show`, `expand`, `scroll to`, `require` (all its fields), `lock` (all its fields) |

- **Apricot has no "hide".** A field or section that a rule shows starts hidden; the tool hides it for
  you. For "hide X when Y", write "show X when not Y" (`not equals`, `none of`, `is empty`).
- A rule only acts while its conditions hold. Show the same field from two rules if two answers show it.

## Operators by field type

| Field types | Operators | Value |
|---|---|---|
| Dropdown, Radio Button | `equals`, `not equals`, `any of`, `none of`, `contains`, `begins with`, `ends with`, `is empty`, `is not empty` | An option's label; a list for `any of` / `none of` |
| Checkbox, Multi-Select Dropdown | `any of`, `none of`, `all of`, `not all of`, `checked` (a single tick box, no value), `contains`, `begins with`, `ends with`, `is empty`, `is not empty` | A list of option labels |
| Likert Scale, Masked Dropdown, Masked Radio Button | `equals`, `not equals`, `any of`, `none of`, `greater than`, `less than`, `at least`, `at most`, `between`, `not between`, `is empty`, `is not empty` | An option's label (or its value); numbers for comparisons |
| Text, Multi-Line, Email, Website, State, Zip, Dynamic Text | `equals`, `not equals`, `contains`, `begins with`, `ends with`, `is empty`, `is not empty` | Text |
| Numeric, Decimal, Currency, calculations that give a number, Dynamic Number | `equals`, `not equals`, `greater than`, `less than`, `at least`, `at most`, `between`, `not between`, `is empty`, `is not empty` | A number; `[low, high]` for `between` |
| Date, Dropdown Date, Calculation Date After / Before | `today`, `this week`, `this month`, `this year`, `within the last`, `within the next`, `is empty`, `is not empty` | Days for `within the last` / `within the next`: `30` |
| Time | `equals`, `not equals`, `after`, `before`, `not after`, `not before`, `between`, `not between`, `is empty`, `is not empty` | `"14:30"` or `"2:30 PM"` |

The text and date tests also have a "not" form: `not contains`, `not begins with`, `not ends with`,
`not today`, `not this month`, `not within the last` and so on. Shorthands work too: `{ "field": "Veteran
Status", "is": "Yes" }`, `"isNot"`, `"anyOf"`, `"noneOf"`.

## What rules made here can't do

Leave these out, and put a `note` on the field saying what shows it, to set up in Apricot:
- Test a Name, Address, Phone, User List, Link, Dynamic Dropdown, Label, file or Signature field, or a
  secure field. Act on a secure field.
- Compare a date with a fixed date ("after 1/1/2025"). Use `within the last` / `within the next`, or note it.
- Test a field on another form (a Tier 2 rule on the Tier 1 form's answers).
- Set a value or switch a field's lookup list (Apricot's "Set Value" and "Use Lookup List" actions).

`check` lists rules under "Rules (form logic)" in the outline, in plain words. Check that they read the way
the source works.
