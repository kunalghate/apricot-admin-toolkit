# Elements from other systems, and their Apricot equivalents

Find the element in the left column. When the match isn't exact, set `"source"` (what it was) and `"note"`
(what's lost or what to set up in Apricot). `types --settings "<type>"` shows a type's settings.

## Text and numbers

| In the source | Apricot type | Notes |
|---|---|---|
| Short text box, single-line input | Text | `charLimit` if the source shows a limit |
| Text area, paragraph, comments box, rich text editor | Multi-Line | Rich text formatting is lost: note it |
| Notes that people add to over time, a running log | Append Only | Only when entries must never change; otherwise Multi-Line |
| Whole number, count, age typed in, spinner/stepper | Numeric | `min`/`max` from the source |
| Decimal, percentage, measurement (height, weight) | Decimal | Note the unit in the label if the source shows it |
| Money, income, cost | Currency | |
| Email | Email | |
| Phone, mobile, fax | Phone | One field per number |
| Website, URL | Website | |
| SSN, Social Security number | Social Security Number | Shown masked |
| Other ID numbers (Medicaid ID, case number, ITIN, A-number) | Text | Not Social Security Number |
| Sensitive answers only some staff may see | The usual type, with `"settings": { "secure_field": true }` | Most types have it; `types --settings` shows which |

## Dates and times

| In the source | Apricot type | Notes |
|---|---|---|
| Date picker, date of birth, "MM/DD/YYYY" box | Date | |
| Separate month / day / year dropdowns | Dropdown Date | |
| Month and year only | Date | Note "only month and year were asked" |
| Year only | Numeric | `min`/`max` such as 1900 to 2100 |
| Time | Time | |
| Date and time together | Date + Time | Two fields side by side in one row |
| Appointment with start and end | Scheduler | Or Date + two Times if calendars aren't used |
| Age worked out from date of birth | Calculation Date Difference | `inputs`: Date of Birth, then a date such as the intake date |
| Age typed in | Numeric | |

## Names and places

| In the source | Apricot type | Notes |
|---|---|---|
| First, Middle, Last name boxes for one person | Name | One field. Note "first, middle and last as one Name field" |
| Full name in one box | Name | |
| Preferred name, alias, maiden name | Text | |
| Street, City, State, Zip together (US) | Address Lookup | One field. Note which parts it replaces |
| Address outside the US | Address Global Lookup | |
| Address with a region picked first | Universal Address Lookup | |
| Street lines only | Address | |
| State alone | State | Or Dropdown if the list isn't US states |
| Zip alone | Zip | |
| County, city alone | Text, or Dropdown if the source lists them | |
| Map pin, GPS location | Address Lookup | Note it |

## Choices

| In the source | Apricot type | Notes |
|---|---|---|
| Dropdown, select, combo box | Dropdown | Options in the source's order |
| Searchable dropdown with type-ahead | Dropdown | Options are usually hidden: see `option-sources.md` |
| Radio buttons, "choose one" | Radio Button | Use Dropdown when there are more than about 7 options |
| Yes/No toggle, switch, Yes/No buttons | Radio Button | `["Yes", "No"]`; add other answers only if the source has them |
| A single tick box ("I agree", "Check if homeless") | Checkbox | One option, the same text as the label |
| "Check all that apply" | Checkbox | One option per box |
| An "Other" option with a box to type in ("Other, please specify") | Same choice type, `"settings": { "allow_other": true }` | Leave "Other" out of `options` when you use `allow_other` (Dropdown, Radio Button, Checkbox and the masked types have it) |
| Multi-select list, tags, chips | Multi-Select Dropdown | |
| Rating, stars, 1-to-5 scale, agreement scale, slider with steps | Likert Scale | `"Label|Value"` options; a 5-star rating is `["1 star|1", … "5 stars|5"]` |
| Net Promoter (0 to 10) | Likert Scale | Options `"0|0"` to `"10|10"` |
| Scored questionnaire answers (PHQ-9, GAD-7, ACEs) | Masked Radio Button or Likert Scale | Scores as values; Masked hides them from the person filling it in |
| Dropdown where each answer has a hidden score | Masked Dropdown | |
| Goal progress, stages | Milestones/Goals | Up to 10 levels |
| Grid / matrix of questions with the same answers | One Radio Button (or Likert Scale) per row | Each row is a field; the grid's title becomes a Label or the section |
| Ranking (order these items) | Numeric per item, or Dropdown of ranks per item | Note it: Apricot has no ranking field |
| Picks a staff member, case worker, assigned to | User List | |
| Picks a program, site | Dropdown with the names, or Smart List | Smart List needs its preset set in Apricot |
| Picks a record from another list in the system (a household, a provider) | Link | `linkTo`: the form. Ask which form if the source doesn't say |
| A dropdown that changes with another answer (cascading) | Dropdown, one per parent answer, or Dynamic Dropdown | Note it; Dynamic Dropdown needs a query in Apricot |

## Calculations

| In the source | Apricot type |
|---|---|
| Total of several numbers | Calculation (+) Add |
| Difference | Calculation (-) Subtract |
| Ratio, per-person amount | Calculation (÷) Divide |
| Product (hours × rate) | Calculation (×) Multiply |
| Days or years between two dates | Calculation Date Difference |
| Follow-up date = a date plus a span | Calculation Date After |
| Hours between two times | Calculation Time Difference |
| Score total of a questionnaire | Calculation (+) Add over the scored fields (Masked or Likert values) |

Other formulas (if/then, averages, lookups): leave a Numeric or Decimal field and note the formula.

## Files, signatures, text

| In the source | Apricot type | Notes |
|---|---|---|
| File upload | Attach Doc | |
| Several files | Attach Docs - Multiple | |
| Photo, ID picture | Image | |
| Signature box, e-signature | Signature | Add a Date beside it if the source has "Date signed" |
| Instructions, a paragraph, consent text, a note between fields | Label | Its whole text as the label |
| Formatted text, links in the text | Label (HTML) | |
| Heading inside a section | A new section, or a Label | A new section when fields follow it |
| Divider line | Nothing | |
| Captcha, Submit, Save, Next, Cancel buttons | Nothing | |

## Structure

| In the source | In Apricot |
|---|---|
| Tabs, pages, wizard steps, accordion panels | Sections, in order |
| Fields side by side | One row (up to 9 fields) |
| A table you add rows to (household members, income sources, medications) | A Tier 2 form under the main form, one record per row |
| A repeating group ("Add another contact") | A Tier 2 form |
| Questions shown only for some answers | Keep the fields and add a rule that shows them (`references/rules.md`). If a rule can't express it, note: "Show only when <field> is <answer>: set up with form logic in Apricot" |
| Read-only or computed value from the system (case ID, created date) | Leave it out: Apricot has Record ID, created and modified dates in System Fields |
| Hidden fields | Leave them out unless the user wants them; then `"settings": { "hidden": true }` |
| Required marker (`*`, "required", bold label) | `"required": true` |
| Help icon, tooltip, small text under a field | `tooltip` |
| Placeholder text in a box | `hint` |
| Default answer already chosen (on a blank form) | `default` |
