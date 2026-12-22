# Options and other values the source doesn't show

A screenshot shows a closed dropdown's chosen value, not its list. Other hidden values: the scores behind
a rating or questionnaire, the lists of linked or cascading dropdowns, lists filled from the
organization's data (staff, programs, sites), and the rules that show or hide questions.

Never make options up. Mark them, and get them from one of these, best first.

Only option lists, never client records. A data export or report of records (one row per client) holds
names, addresses and dates of birth, and a column that looks like a dropdown may be free text (staff
names, notes). If the user offers or attaches one, don't open it: say why, and ask for the option list
from one of the sources below.

## 1. The form's own definition, read in the browser (web systems)

If the old system runs in a browser, the capture script reads every dropdown's options (even closed),
radio and checkbox choices, required marks, limits, and which fields are hidden right now (often the
conditional ones). See `capture.md`. Lists that load as you type aren't in the page: it says which.

## 2. A definition export or data dictionary

Many systems export a form's definition, a codebook or a data dictionary (CSV, Excel, PDF). If the user
has one, read the options from it.

## 3. The list itself

The old system's settings for a dropdown or picklist usually show its values. The user can paste them,
or send a file with one column of the values, one per line, in order.

## 4. More screenshots

Ask for a screenshot with each dropdown open (scrolled, if the list is long), or a printout of the paper
form.

## 5. A standard list, proposed

When the field is clearly a standard one, propose the list with
`"options": { "proposed": [ …every option… ], "from": "<where it comes from>" }`. It stays a question
until the user confirms it. Write every option; never "…".

| Field | Proposed list | `from` |
|---|---|---|
| State | The 50 states and District of Columbia (or use the State type) | `"US states and DC"` |
| Yes/No with HUD answers | Yes, No, Client doesn't know, Client prefers not to answer, Data not collected | `"HUD HMIS data standards"` |
| Gender (HUD 2024) | Woman (Girl, if child); Man (Boy, if child); Culturally Specific Identity (e.g., Two-Spirit); Transgender; Non-Binary; Questioning; Different Identity; Client doesn't know; Client prefers not to answer; Data not collected | `"HUD HMIS data standards 2024"` |
| Race and Ethnicity (HUD 2024) | American Indian, Alaska Native, or Indigenous; Asian or Asian American; Black, African American, or African; Hispanic/Latina/e/o; Middle Eastern or North African; Native Hawaiian or Pacific Islander; White; Client doesn't know; Client prefers not to answer; Data not collected | `"HUD HMIS data standards 2024"` |
| Agreement (5 points) | Strongly disagree\|1, Disagree\|2, Neutral\|3, Agree\|4, Strongly agree\|5 | `"5-point agreement scale"` |
| Satisfaction (5 points) | Very dissatisfied\|1, Dissatisfied\|2, Neutral\|3, Satisfied\|4, Very satisfied\|5 | `"5-point satisfaction scale"` |
| PHQ-9 and GAD-7 answers | Not at all\|0, Several days\|1, More than half the days\|2, Nearly every day\|3 | `"PHQ-9 / GAD-7 answer scale"` |
| Month | January to December | `"months"` |
| Day of the week | Monday to Sunday | `"days of the week"` |
| Language | Ask: organizations list very different languages | (don't propose) |
| Program, site, staff, referral source, funder | Ask: these are the organization's own | (don't propose) |

Check the question's wording against the source: if the source's options differ from the standard
(fewer, other words), the source wins.

## 6. Ask

Otherwise use `"options": "unknown"`. `check` lists it as a question. In your one message of questions,
ask for all the unknown lists together, as a table the user can fill in:

| Field | Options (one per line, in order) |
|---|---|
| Referral Source | |
| Primary Language | |

The user can also type them in the editor page (the field's options box, then "Use these options").

## Other hidden things to ask about, all in the same message

- **Scores**: a scored questionnaire's values per answer, if the source doesn't print them.
- **Conditional questions**: which answer shows them, if the source doesn't say. They become rules (`references/rules.md`).
- **Links**: which Apricot form a "pick a record" field links to.
- **Duplicate check**: which fields identify a record (propose Name and Date of Birth for people).
- **Required**: only what the source marks. Ask only if the source shows no marks at all and the user
  wants some.
