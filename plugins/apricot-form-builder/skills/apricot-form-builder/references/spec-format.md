# The spec format

A spec is one JSON file. It holds one or more forms. Write strict JSON: double quotes, no comments, no
trailing commas. `check` reads small slips anyway, but says so.

```json
{
  "forms": [
    {
      "name": "Client Intake",
      "tier": 1,
      "description": "First visit",
      "recordName": "Client Name",
      "settings": { "Allow Drafts": true },
      "sections": [
        {
          "name": "About the client",
          "rows": [
            [ { "label": "Client Name", "type": "Name", "required": true, "duplicate": true },
              { "label": "Date of Birth", "type": "Date", "required": true, "duplicate": true } ],
            [ { "label": "Email", "type": "Email" }, { "label": "Phone", "type": "Phone" } ]
          ]
        }
      ]
    }
  ]
}
```

## Form keys

| Key | What | Notes |
|---|---|---|
| `name` | The form's name | Required. Unique in the spec |
| `tier` | `1` or `2` | Leave it out: a form with `parent` is Tier 2, others Tier 1 |
| `parent` | Tier 2 only: the Tier 1 form it goes under | See "Parents" below |
| `description` | A line about the form | Optional |
| `recordName` | The field that names each record (its `ref` or label) | Must be a required field of a type that holds text, a name, a number or a date |
| `settings` | Form settings, by label or name | `references/field-types.md` lists them (Form settings) |
| `sections` | The sections, in order | At least one. Apricot adds its System Fields section itself |
| `rules` | Form logic: what shows, requires or locks fields and sections | `references/rules.md` |

### Parents (Tier 2)

- A form in the same spec: `"parent": "Family Enrollment"` (its `name`). The tool makes it first.
- A form already in Apricot, by name: `"parent": { "name": "Client Profile" }`. The script finds it in
  Apricot and stops before making anything if no form, or more than one, has that name.
- A form already in Apricot, by ID: `"parent": { "id": 130 }` (or just `130`). Safest when known.

## Section keys

| Key | What |
|---|---|
| `name` | The section's heading |
| `rows` | A list of rows; each row is a list of 1 to 9 fields shown side by side |
| `fields` | Instead of `rows`: a list of fields, one per row, unless a field has `"besidePrevious": true` |

Use `rows` when the source puts fields side by side. A row with more than 9 fields is split (warning).

## Field keys

| Key | What | Example |
|---|---|---|
| `label` | The label people see. Keep the source's wording | `"Date of Birth"` |
| `type` | An Apricot type: its name, another name for it, or its ID. `types <words>` searches | `"Dropdown"`, `"yes/no"`, `22` |
| `ref` | A short name other fields use to point at this one. Defaults to the label | `"dob"` |
| `required` | Must be filled in. Only when the source marks it | `true` |
| `duplicate` | Part of the duplicate check (fields that identify a record) | `true` |
| `options` | Choice fields: see "Options" | `["Yes", "No"]` |
| `inputs` | Calculations: the fields they use, by `ref` or label, in order | `["Start Date", "End Date"]` |
| `linkTo` | Link, Dynamic Dropdown, Dynamic Checkboxes: the form, by name or ID | `"Programs"`, `140` |
| `hint` | Text in the empty box | `"name@example.org"` |
| `tooltip` | Help shown beside the label | `"As on their ID"` |
| `default` | The value a new record starts with | `"No"` |
| `min`, `max` | Number and date limits | `0`, `120` |
| `charLimit` | Most characters, for text | `50` |
| `settings` | Any other setting, by name or label. `types --settings "<type>"` lists them | `{ "phone_type": "US" }` |
| `source` | What it was in the source, when the match isn't exact | `"star rating, 5 stars"` |
| `note` | What changes, or what to set up in Apricot | `"Shows a fixed date's records only; set up in Apricot"` |

Every field can also take these settings: `searchable`, `quickView`, `hidden`, `readOnly`, `clearOnCopy`,
`restricted`, `tooltip`.

## Options

| Field types | Write options as | Example |
|---|---|---|
| Dropdown, Multi-Select Dropdown, Radio Button, Checkbox | Labels | `["Yes", "No", "Unsure"]` |
| Likert Scale, Masked Dropdown, Masked Radio Button | `"Label|Value"` (the value is stored and scored). Without values they're numbered 1, 2, 3 (warning) | `["Never|0", "Sometimes|1", "Often|2"]` |
| Milestones/Goals | Up to 10 levels, best first | `["Done", "Most", "Some", "Started"]` |

A single Checkbox with one option is a tick box: `{ "label": "I agree", "type": "Checkbox", "options": ["I agree"] }`.

When the source doesn't show the options:
- `"options": "unknown"`, or `{ "unknown": true, "note": "Shows only English and Spanish" }`.
- A standard list you suggest: `{ "proposed": ["Alabama", "Alaska", …every one…], "from": "US states and DC" }`.

Both make a question for the user, and the script isn't made until they're answered. Never write "…",
"etc." or "other options" as an option: that's an error.

## Calculations

| Type | Inputs |
|---|---|
| Calculation (+) Add, Calculation (×) Multiply | 2 or more number fields |
| Calculation (-) Subtract, Calculation (÷) Divide | 2 number fields: first minus, or over, second |
| Calculation Date Difference | 2 date fields: start, then end |
| Calculation Date After, Calculation Date Before | 2 fields: a date, then a number field with the time span |
| Calculation Time Difference | 2 time fields |
| Calculation Round | 1 number field |

You can also write "add", "subtract", "date difference", "age" and so on as the type.

`check` says when an input is the wrong type, or isn't on the form.

## Links

A Link connects a record to records on another form: `{ "label": "Program", "type": "Link", "linkTo":
"Programs Offered" }`. Apricot then adds a list of linked records to the other form. Use a Link only when
the source picks a record from another list in the system (a program, a household); a plain list of
choices is a Dropdown.

## What `check` says

- **ERRORS**: fix them in the spec. Each has a path, like `forms[0].sections[1].rows[2][0].options`.
- **NEEDS AN ANSWER**: questions for the user. The script isn't made until they're answered.
- **WARNINGS**: what the tool changed, or a step to do in Apricot afterwards. No fix needed.
