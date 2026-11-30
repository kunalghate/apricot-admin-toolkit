# Design: load records from a spreadsheet

Status: proposal, 29 November 2026. Nothing here is built yet.

## 1. The job

An organization moving to Apricot, or adding a program, has years of data in another system or in Excel:
one row per person (or pet, or case), with a column per detail. Today an admin types each record into
Apricot by hand. This tool loads that historical data: it creates one Apricot record per spreadsheet row,
with each column going into a field on the form.

Most forms have no file fields, so files are an optional part of the job. When a form does have them, and
the spreadsheet has a column with file names or paths, the same step attaches those files to the new
record. Everything about files (section 7.2) only appears when the form has a file field.

It has to be safe for a first-time user, because **records created through the API can't be deleted
through it**. A mistake on 2,000 rows means 2,000 records someone removes by hand in Apricot. Most of this
design is about catching mistakes before anything is created.

## 2. What we know about Apricot

Sources: the official API reference (developer.bonterra.network/docs/apricot, which has an OpenAPI spec),
Bonterra community articles, read-only checks against a Sandbox organization (59 forms, 1,123 fields), and
tests on the test form **Student Profile - Kunal** (form 118, 29 November 2026; section 10).
"Verified" means we saw it on the live API. "Documented" means the API reference says so, but we haven't
tested it. "Unknown" goes on the test list in section 10.

### 2.1 Creating a record

| Fact | Status |
|---|---|
| `POST /v1/apricot/records` with body `{"type":"records","attributes":{"form_id":117,"field_2420":"Bella",...}}`. Returns 201 and `data[0].id`. | Verified (we created about 700 test records this way) |
| There is no bulk create. One request per record. | Documented |
| Tier 2 records need `attributes.parent_id` as a JSON integer: the ID of a record on the Tier 2 form's own Tier 1 form. A missing or wrong parent gives a 404 or 400. Tier 1 records leave it out. | Documented |
| The API reference says a record and its files can be created in one `multipart/form-data` request. **On the live API this doesn't work**: every multipart create fails with 500 `Error: Unexpected end of form`, even with only the JSON part, from both Bun and curl. No record is created. | Verified (form 118) |
| Multipart creates over about 9 MB get 413 (`Request Too Long`) before that error. 10.6 MB gets the usual `HTTP content length exceeded 10485760 bytes`. | Verified |
| Files are uploaded after the record is created, with the attachment endpoint the attach tool already uses. That works on newly created records. | Verified (record 26008) |
| Errors come back as a list, one entry per problem, each with `meta.field_id`. The status is 400 or 500 depending on the check (a bad option is 500), so the toolkit reads the list and never decides from the status alone. | Verified |
| An unknown field ID in the body is ignored silently. | Verified |
| A create takes 0.2 to 0.7 seconds; the first request of a session up to 3.7 seconds. | Verified |
| `programs: [ids]` sets the record's programs. Programs set on a Tier 2 record are also added to its parent. | Documented |
| `writeMode: "import"` only changes the record's history entry ("Record Imported"). It does not relax validation for normal records. | Documented |
| Records can't be deleted through the API. | Documented (no DELETE in the spec) |

### 2.2 What the API tells us about fields

`GET /forms/{id}/fields` returns, per field:

- `field_type_id`, `label`, `active`, `sort_order`, `section_id`
- `is_required`, `is_hidden`, `is_readonly` (locked), `is_duplicate` (used for Apricot's duplicate check),
  `is_restricted` (only Bonterra Support can change the field's settings; doesn't affect data entry)
- `field_options`: the choices for dropdowns, radio buttons and checkboxes, each with an `id` and a `value`
  (the text). This includes dropdowns that use a shared lookup list (verified: 9 of 9 had options).
- `field_properties`: a list of settings. The useful ones:

| Property | Meaning | Seen on |
|---|---|---|
| `secure_field` | `"1"` = secure field (Field Level Access) | 26 field types. All `"0"` in our Sandbox |
| `char_limit`, `word_limit` | Text length limits | Text, Multi-Line, Append Only |
| `minimum_value`, `maximum_value`, `money_type` | Number and currency limits | Currency |
| `earliest_allowed`, `latest_allowed` | `any` or `today` (for example, no future dates) | Date |
| `phone_type` | `US` or `Global` | Phone |
| `time_type` | `12` or `24` hour | Time, Signature |
| `allow_other` | Dropdown/radio accepts an "Other" free-text answer | Dropdown, Radio, Checkbox |
| `default_value`, `default_date`, `default_to_now` | Defaults Apricot may fill in | Dropdown, Date, Time |
| `display_style` | For example `masked_char` on masked radios, `first` on Name | Several |

`GET /forms` adds, per form: `parent_id` (0 = Tier 1), `can_create`, `allow_draft_records`,
`form_logic_enabled`, `programs`, `program_assignment_type` (0, 1 or 2; meaning not documented),
`record_name_field_guid` (the field used as the record's name). `GET /forms/{id}?include=rules` gives the
logic rules. `GET /forms/{id}/userPrograms` lists the programs our API user can create records in.

### 2.3 Rules Apricot enforces

| Rule | What the API does | Status |
|---|---|---|
| Required Name | Refused when all parts are empty ("Missing information for Required Field: Name"). **A last name alone is accepted.** | Verified |
| Required Multi-Select | Refused when empty ("Missing value for field: Sport Preference") | Verified |
| **Required Date** | **Not enforced.** A record without its required Date of Birth was created, and the date was stored as `0000-00-00` (record 26007). | Verified |
| **Required file field** | **Enforced**: "Missing required field value for : Attach Doc", also when the field is sent as text. Since files can't go in the create request (2.1), **a form with a required file field can't take new records through the API at all.** | Verified |
| **Duplicate check** | **Enforced.** When every duplicate-check field matches an existing record, the create is refused: "is_duplicate field_2447_first, field_2447_middle, field_2447_last, field_2448 failed duplicate check". The match ignores case, and includes the middle name. | Verified |
| **Locked fields** | **Not enforced.** The locked "Student ID" field was written. | Verified |
| Address parts | `require_line1`, `require_city`, `require_zip` are enforced ("Please provide a city"). Zip must be `#####` or `#####-####`. | Verified |
| Validation bypass | Only for option-type fields, and only if the organization switches it on. The toolkit doesn't use it. | Documented |
| Form logic | Unknown. Form 118 has logic switched on but no rules yet. | To test (10, #7) |
| Secure fields | Values sent to them are checked like any other field (a short SSN is refused). Our API user **can't read them back**: the field is left out of the record completely, even on a record where it was filled in before the field became secure. A secure field doesn't stop creates | Verified |
| Form setup errors | A misconfigured dynamic field (Student ID, query 33, with inputs that didn't fit the query) made **every** create fail with 500 `QueryError: Please try again. If this problem persists, contact Support`, before any validation. Deactivating the field didn't help; clearing its dynamic value settings did | Verified |

So the API is a weak safety net. The toolkit checks every required field itself (5.3), and never writes
locked or hidden fields (7.5).

### 2.4 Field types

The type names below come from the API itself (`include_field_metadata=true`). Value formats come from
existing records in the Sandbox and from the records created on form 118.

| Group | Types | Value we send | Toolkit support |
|---|---|---|---|
| Text | 1 Text, 4 Multi-Line, 3 Append Only | Text, within `char_limit` | Yes |
| Name | 5 Name | `field_N_first`, `field_N_middle`, `field_N_last` (all three verified when writing). A bare `field_N` is ignored | Yes |
| Numbers | 2 Numeric, 14 Currency | Number, within min/max | Yes |
| Date and time | 17 Date, 30 Time, 92 Dropdown Date | `YYYY-MM-DD`. The API refuses `03/04/2010`, `20100304` and words, but lets `2010-02-30` through, so the toolkit checks dates itself. **Time:** the API accepts anything (`25:00`, `noon`) and stores `HH:MM:SS`. **`2:30 PM` was stored as `02:30:00`**, so the toolkit always sends 24-hour `14:30:00` | Date and Time: yes. Dropdown Date: after testing |
| Contact | 11 Email, 19 Phone, 7 URL | Stored exactly as sent. US phone: 10 digits, bare or with dashes, dots or `(555) 123-4567`; `+1` and extensions are refused. Email is checked for format; its case is kept | Yes |
| Address | 6 Address, 8 State, 9 Zip; 69/75/100 Address Lookup | Parts `_line1`, `_line2`, `_city`, `_state`, `_zip`, `_county`, `_country`, `_neighborhood` (plus `_geolocation`, filled by Apricot). Verified on Address Lookup | Yes |
| ID numbers | 16 Social Security Number | `123456789` and `123-45-6789` are accepted; `123456789` is stored. Fewer digits or letters are refused | Yes, treated as sensitive (section 6) |
| Choices | 22 Dropdown, 24 Radio Button | Exact option text. On dropdowns with "Other" allowed, **the API stores any text as sent**: `spanish` stayed lowercase, the option ID `5624` was stored as the text "5624", and `Klingon` was stored. Dropdowns without "Other" and radios accept only the exact option text, case included; option IDs are refused | Yes, with value matching (section 5.4) |
| Multiple choices | 23 Multi-Select, 26 Checkbox, 50 Dynamic Checkbox | Option texts joined with `\|`, no spaces: `Soccer\|Football`. Verified when writing for Multi-Select: exact case only, each part checked, stored in the order sent. Arrays, option IDs, commas and `A \| B` are refused. Checkbox behaves the same | Yes |
| Masked choices | 76 Masked Dropdown, 77 Masked Radio | Stored as a number (option ID?) | Later |
| Scales | 62 Likert Scale | Stored as a number | Later |
| Files | 29 Attach Doc, 72 Image | Uploaded after the record is created (2.1) | Yes |
| Files | 102 Attach Docs – Multiple | The API can't upload to it | No (shown as not supported) |
| Links | 38 Link (to other records) | Stored as a list of record IDs (`field_N_links: [1814, 1832]`). Written with `linking_fields: {"field_N": [record IDs]}` | Later |
| People | 88 User List | One user ID as text (`"16169"`), from `GET /users` | Later |
| Dynamic | 91 Dynamic Text (for example a Student ID from a query) | The API writes it even when locked | Not written (filled by Apricot) |
| Never written | 27/28 Labels, 34 System Date, 35 System User, 36 Record ID, 39 Target Link, 40 Email Trigger, 45–48/58 calculations, 64 Auto Populate, 61 Signature, 70 Record Lock, 95 Assigned Programs (use `programs` instead), 31/32/63 and the user-admin types | | Listed as "Filled in by Apricot" or "Can't be filled through the API" |

## 3. Scope

**First version**
- Create **Tier 1** records from a spreadsheet: every supported field type, including multiple choices.
  When the form has file fields, attach files from the same rows.
- Create **Tier 2** records under **existing** Tier 1 records. The parent is found by record ID or by
  fields, reusing the attach tool's matching.
- Give back the customer's spreadsheet with a new **Apricot record ID** column.

**Later**
- Tier 1 and Tier 2 from one spreadsheet (one row per child, parent details repeated, grouped by parent).
- Link fields, user lists, masked and Likert fields.
- Updating existing records. That's a separate tool with its own risks; this one never changes an existing
  record's values.

## 4. The steps

Same frame as Attach files: steps along the top, guard on leaving, test upload first, Production confirmation.

```
Form  →  Spreadsheet  →  Fields  →  [Parent records]  →  Check  →  Create
```

### 4.1 Form
The existing form tree (Tier 1 forms with their Tier 2 forms underneath). Forms with `can_create = 0` are
greyed out. When a form is selected, show what it needs: "12 fields · 3 required · 1 required file".

### 4.2 Spreadsheet
Delimited files only: CSV, tab- or pipe-separated, with a header row. Excel files are refused with one
line of help ("In Excel, choose File > Save As > CSV UTF-8"). The page sends the file to the toolkit once;
the toolkit detects the delimiter and the encoding (UTF-8, UTF-16, or Windows-1252 from older systems)
and keeps its own UTF-8 CSV copy, so it doesn't depend on where the user's file is. The screen shows the
row count and the first rows.

### 4.3 Fields (the main screen)
One line per Apricot field, in form order, **required fields first**. For each field, choose one of:

- **a column** from the spreadsheet (pre-selected when a column header matches the field label),
- **the same value for every row** (for example Status = Active),
- **leave empty** (not offered for required fields).

Per field type:
- **Name:** pick a column for each of First, Middle and Last. If the spreadsheet has one "Full name"
  column, offer to split it ("Last, First" or "First Last") and show five examples of the result.
- **Dates:** if the column's dates could be month/day or day/month (no day above 12), ask once:
  "Dates in this column are written as: Month/Day/Year or Day/Month/Year".
- **Choices:** see 5.4.
- **Multiple choices:** see 5.5.
- **File fields** (only on forms that have them): pick the file column and its location, reusing the
  Attach files location picker (this computer, network drive, zip, SFTP/FTP, web links, a folder per
  column). A file field can also be left empty, unless it's required.

Below the list, collapsed: "Not filled by the toolkit (9)". This lists locked, hidden, system and
unsupported fields, each with a one-line reason ("Filled in by Apricot", "Locked on the form", "The Apricot
API can't upload files to this field").

The Continue button stays disabled until every required field has a column or a value, and says why.

### 4.4 Parent records (Tier 2 forms only)
"Which Tier 1 record does each row belong to?" This reuses the Records step from Attach files: match by
record ID column or by fields, with found / not found / more than one. Rows without exactly one parent
can't be created.

### 4.5 Check
Two passes, both before anything is created.

1. **On this computer:** convert and validate every value in every row (section 5). Instant, even for
   10,000 rows.
2. **In Apricot:** look for records that already exist (section 7.1). This is read-only and takes a few
   minutes for thousands of rows, with a progress bar.

Then show:

```
  1,182 ready to create      41 have problems      17 already in Apricot
```

Problems are listed by row, with the column, the value and what's wrong, in plain words: "Row 18 · Date of
birth · "31/02/1990" isn't a real date". **Download the spreadsheet with a status column** reuses the
existing report, so the customer can fix rows in Excel. Rows with problems are skipped unless fixed and the
spreadsheet selected again.

For "already in Apricot" rows the default is **Skip**, shown with the existing record's name and ID.
Choosing **Create anyway** needs a second click per batch.

### 4.6 Create
Summary in one sentence: "Create 1,182 records on **Client Profile** (Production)." On forms with files
mapped, it adds "and attach 1,140 files". Then the facts that matter:

- **Records can't be deleted through the API.** If something is wrong, each record has to be deleted by
  hand in Apricot.
- Which programs the records get (section 7.3).
- The **test** button creates 3 records and stops, so they can be checked in Apricot. Same as uploads:
  it's the main button in both environments, and Production also needs the confirmation box.

### 4.7 While it runs, and after
The existing Uploads engine and page: progress, Stop, Continue after a restart, pause and automatic
retry when Apricot stops answering. Each row ends as **Created** (with record ID), **Created, files
missing**, **Skipped** or **Failed** (with Apricot's reason in plain words).

At the end, **Download spreadsheet with record IDs**: the customer's own spreadsheet with two new columns,
"Apricot record ID" and "Status". This is also the input for the next job: attaching more files later,
or creating Tier 2 records under these new records.

## 5. Values: conversion and validation

All conversion happens on this computer, in the Check step. The record that gets created is exactly what
the Check step showed.

### 5.1 General
- Trim spaces. Treat empty cells, `N/A`, `NULL` and `-` as empty, but only if the user confirms it once
  for the spreadsheet ("Treat these as empty: N/A, NULL").
- Excel serial dates and numbers are read as their real values, not their display text.

### 5.2 Per type
| Type | Accepts | Sends | Problems reported |
|---|---|---|---|
| Date | Excel dates, `YYYY-MM-DD`, `M/D/YYYY` or `D/M/YYYY` (as chosen), `D Mon YYYY` | `YYYY-MM-DD` | Not a real date (the API lets `2010-02-30` through); in the future when `latest_allowed = today` |
| Numeric, Currency | `1,234.50`, `$1,234.50`, `(12)` | Number | Not a number; outside min/max |
| Phone (US) | Any format with 10 digits; a leading `1` or `+1` is dropped | `999-999-9999` (the API stores what it's sent, so the toolkit picks one format) | Wrong number of digits; an extension (the API refuses them) |
| Phone (Global) | As typed | As typed | |
| Email | | As typed | Not an email address |
| SSN | 9 digits in any format | `999-99-9999` | Wrong number of digits |
| Zip, and the zip part of addresses | 5 or 9 digits | `99999` or `99999-9999` | Wrong number of digits; a required address part (line 1, city, zip) empty |
| Text, Multi-Line | | As typed | Longer than `char_limit` / `word_limit` |
| Name | | Parts | First or Last empty on a required Name (the API would accept a last name alone) |

### 5.3 Required values
A row has a problem when a required field (required, active, not hidden) is empty after conversion,
including required file fields with no file. Fields marked for duplicate check count as required.

The toolkit checks this for every field type. The API doesn't: it created a record without its required
Date of Birth and stored `0000-00-00`.

### 5.4 Choices (dropdown, radio, checkbox, multi-select)
The customer's values rarely match Apricot's options exactly ("M" vs "Male", "yes" vs "Yes").

- Exact and case-insensitive matches are automatic. The toolkit always sends the option's own text, with
  Apricot's spelling and case. This matters: on dropdowns that allow "Other", the API stores whatever it
  gets, so `spanish` would become a new value next to `Spanish` in reports.
- For every other distinct value in the column, show a small table: spreadsheet value → Apricot option,
  with a count of rows. Close matches are pre-filled ("Femal" → "Female") but highlighted for the user to
  confirm. Unmatched values become row problems.
- When `allow_other = 1`, an unmatched value can go into "Other". This is a choice the user makes for the
  column, never automatic.

### 5.5 Multiple answers in one field
Checkbox and Multi-Select fields hold several answers. Apricot stores them as the option texts joined with
`|`: `Send referrals|Receive referrals`. The order isn't always the field's option order (both orders appear
on one field), so it's probably the order they were picked in. We checked 166 stored values on 6
fields: every part was one of the field's options, none of the 1,074 options in the Sandbox contain `|`,
and "Other" answers didn't appear (no field with `allow_other = 1` had one stored).

Customer spreadsheets hold multiple answers in one of three ways. The Fields step handles all three:

1. **One cell, several answers:** `Food, Clothing` or `Food; Clothing`. The user picks the separator
   (comma, semicolon, `|` or new line), with five example rows split in front of them. Options that
   contain the separator are matched whole first: 48 Sandbox options contain a comma (for example
   `$20,000 - $49,999`), so a naive comma split would break them.
2. **One column per option:** for example "Food" and "Clothing" columns holding `Yes`/`X`/`1`. The user
   picks the columns and the toolkit lists the values it treats as checked; everything else is unchecked.
3. **Several rows per person:** not supported in the first version. The Check step flags rows that look
   like repeats of the same person (section 7.1).

Each part then goes through the same value matching as single choices (5.4). Duplicate parts are dropped.
The record gets the matched option texts joined with `|`, in the order of the field's options.

Other fields that hold more than one value: **Link** fields (a list of record IDs, later), and **Attach
Docs – Multiple** (several files; the API can't upload to it). A User List holds one user.

## 6. Sensitive data

The attach tool only ever stored file paths and record IDs. This tool handles names, dates of birth,
addresses and SSNs, so it needs stricter rules.

**Which fields count as sensitive:** fields with `secure_field = 1`, SSN fields, masked fields, and every
field on a form whose label suggests it (for example "DOB", "Medicaid ID"). The user can mark more on the
Fields step.

**On screen:** sensitive values are masked in the Check and Create steps and on the Uploads page
(`•••-••-6789`). A **Show** toggle reveals them for the current screen only.

**In reports:** the downloaded spreadsheet with status keeps the customer's own values, because it's their
file coming back. Reports made by the toolkit leave sensitive values out.

**On disk:** the toolkit's copy of the spreadsheet stays in its data folder while the upload exists,
unencrypted. The customer's own file is already on the same computer, so encrypting a second copy adds
little (decided 2026-11-29). The copy is deleted when the upload is removed, and copies picked but never
uploaded are deleted after a week. The database holds no row values: only row numbers, record IDs,
statuses, the check's problems (with the offending value) and Apricot's messages. The logs never contain
field values.

**Secure fields in Apricot:** we write them like any other field. Our API user can't read them back
(verified), so verification marks those fields as "can't be checked in Apricot" instead of failing the
record. The Fields step says so next to each secure field, and suggests checking a few test records in
Apricot by someone who can see secure fields.

## 5a. Updating existing records

The user chooses at the start: **Create new records** or **Update existing records**. Updating uses the
same steps, converters, check, engine and results file, with these differences:

- **A Record ID column is required.** It must hold whole numbers; a record ID that appears twice is a
  problem in the Check step. Record IDs work for Tier 1 and Tier 2 forms alike, so updating needs no
  parent step.
- **Only mapped fields change.** Required fields that aren't mapped keep their values.
- **Empty cells leave the Apricot value alone**, unless the user switches on "Clear the Apricot value when
  the cell is empty". Required fields can't be cleared (Apricot refuses it), so the Check step flags them.
- **For each row** the toolkit reads the record, checks it's on the chosen form, saves its old values,
  uploads the row's files (only into empty file fields, unless "Replace existing files"), then sends only
  the fields that differ. A row with nothing different is "No change" and isn't sent: Apricot changes a
  record's modified time even when the values are the same.
- **Restore file:** after the upload, the toolkit offers each changed record's old values as a CSV
  ("Record ID", then one column per changed field). Loading it back with Update, with "clear empty cells"
  on, undoes the upload. Verified on record 26011.
- **Retrying is safe:** an update sent twice gives the same record, so there's no create log. A row whose
  answer was lost and that then shows nothing to change counts as updated.
- **Statuses:** Updated, No change, Updated with files missing, Not updated (with Apricot's reason).

Verified on form 118 (2026-11-29):

| Fact | |
|---|---|
| `PUT /records/{id}` changes only the fields sent; `""` clears a field; `null` is ignored | Verified |
| `form_id` is required and must be a number. The wrong form gives a 500 `QueryError`, not the documented 400 | Verified |
| Required fields are enforced on updates, the Date of Birth included (unlike creates) | Verified |
| Apricot's duplicate check runs on updates | Verified |
| A record without a file in a **required** file field accepts no update at all ("Missing required field value for : Attach Doc"). The attachment endpoint still works, and once the file is there, updates work | Verified |
| A multi-select is replaced, not added to. One Name part can be changed on its own | Verified |
| Apricot checks SSNs: `987-65-4321` is refused. The toolkit refuses 000, 666 and 9xx area numbers, 00 group and 0000 serial numbers | Verified (9xx) |
| A missing record gives 404 "Invalid Record ID" | Verified |

## 6a. Scale and storage

Built for a million rows per upload (tested against the mock: import 1.7 s, check 7 s, results file 1 s,
memory about 135 MB and flat while creating). Speed is set by Apricot: at 0.2 to 0.7 seconds per create and
4 at once, a million records take roughly 1 to 2 days. The upload keeps the computer awake and continues
after a restart.

- **Data in files, state in SQLite.** Rows stay in the CSV copy and are always read as a stream, in order.
  `toolkit.db` holds connections, file servers, uploads, each row's result, the create log, spreadsheets'
  names and columns, and check problems. Versions up to 0.3.3 wrote JSON files; they're imported once and
  kept as `*.migrated`.
- **The Check step** saves only problems and a summary that groups them ("Date of Birth: 412 rows aren't
  real dates", with examples). Rows that repeat an earlier row are found with a 16-byte fingerprint per row.
- **The upload** converts each row the same way the check did: the mapping, the form's fields at check time
  and the check's day are saved with it. If the form changed in Apricot since the check, the upload refuses
  to start.
- **Downloads** (the check report and the results file with record IDs) stream from the server as CSV
  through one-time links, so a 200 MB file never passes through the page's memory.
- Removing an upload deletes its rows and its spreadsheet copy, and gives the space back to the disk.

## 7. Guards

### 7.1 Duplicates (the biggest risk)
- **Inside the spreadsheet:** two rows with the same values in the duplicate-check fields (or the user's
  chosen key fields) are flagged. The user picks which one to create.
- **Already in Apricot:** Apricot refuses a create when all duplicate-check fields match an existing record
  (verified, ignoring case). The toolkit relies on that and records the row as "Already in Apricot", with
  the existing record's ID. It doesn't look up every row first: at a million rows that's a million extra
  requests for what Apricot already does (decided 2026-11-29). Forms with **no** duplicate-check fields get
  a warning on the Check step, because nothing in Apricot stops a second copy there; an optional lookup by
  fields the user picks can come later.
- **Crash or timeout in the middle of a create:** the dangerous case is Apricot creating the record but the
  answer never arriving. A blind retry would create a second record. So:
  1. Before sending a create, "send" is saved in the database (`create_events`, written to disk at once).
  2. After the answer, "created" and the record ID.
  3. On Continue, or after a timeout, a row left at "creating" is first looked up in Apricot by its key
     fields. On forms with duplicate-check fields, Apricot itself refuses a second copy, which makes this
     safe even if the lookup misses. If one record matches, it's marked created. If none match, it's created. If the result is
     unclear, it's marked "check in Apricot" and never created twice.
  4. If the spreadsheet has the customer's own ID (for example "Legacy client ID") and the form has a field
     for it, the Fields step suggests mapping it. That makes this lookup exact.

### 7.2 Files (forms with file fields)
Files can't go in the create request (2.1), so each row is two steps:

1. Create the record (JSON).
2. Upload its files one at a time with the existing attachment code: 10 MB per file, the per-record lock,
   verification on the record afterwards.

A row whose record was created but whose files didn't all upload ends as **Created, files missing**, with
the reason. Continue retries only the missing files, never the create.

Forms with a **required** file field can't take new records through the API (2.3), until Bonterra fixes
the multipart create. The workaround is for an admin to make the file field optional in Apricot for the
load, then required again afterwards. The toolkit uploads the files right after each record, so every
record still ends up with its file. The Form step shows this:

- The form's required file fields are listed, with one line: "Apricot can't create records on this form
  while these fields are required. Make them optional in Apricot for this upload, then required again
  when it's done."
- The toolkit reads the form's fields again before it starts. While a file field is still required, the
  Create step stays locked.
- When the upload ends, the report lists records whose required file didn't upload, so nothing is left
  without its file when the field is made required again.

Image fields: only `.jpg` and `.png` (Apricot's rule). Program files like `.exe` are refused, as today.

### 7.3 Programs
Records may need programs, or nobody can see them in Apricot. The Fields step gets the form's programs from
`GET /forms/{id}/userPrograms`:

- If the form assigns programs itself, nothing to choose; the step says which programs the records get.
- If the user has to choose, it's a required choice on the Fields step: one program for every row, or a
  column with program names, matched like choices (5.4).
- If our API user has no programs for the form, the form can't be used, and the reason is shown on the Form
  step.

What `program_assignment_type` 0, 1 and 2 mean is on the test list. Forms in our Sandbox with fixed programs
are all type 2. Form 118 is type 1, our API user has no programs for it, and its records were created with
no programs. Whether people can see them in Apricot: to check (10, #9).

### 7.4 Form logic and other server-side rules
A form's own setup can make every create fail with a `QueryError` that names no field (2.3). The test of
3 records catches this before a full upload. The message then says the form's setup in Apricot is
refusing new records, and to check the form's dynamic fields with whoever manages it. Deactivating a
broken dynamic field isn't enough; its dynamic value settings have to be cleared.

The toolkit doesn't evaluate form logic. On forms with logic, the Create step says so in one line, and the
test of 3 records shows early if Apricot asks for more. During a run, if 5 records in a row fail with the
same Apricot error, the upload stops. One misconfigured column then can't produce 2,000 failures, and the
user can fix the mapping and continue.

### 7.5 Things the toolkit won't do
- No validation bypass. It needs an organization setting, and it lets bad data in.
- No writing to locked or hidden fields. The API doesn't stop it (a locked field was written in testing),
  so the toolkit has to.
- No updates to existing records.

## 8. How it fits the code

| Area | Change |
|---|---|
| `server/fields.go` | A field-type table: group, how to write it, value format, supported or not. `FieldInfo` gains `duplicateCheck`, `secure`, `options`, `limits` (from `field_properties`) and `restricted` |
| `server/apricot.go` | `createRecord(formID, parentID, attrs)` (JSON), then the existing `uploadFile`. `userPrograms(formID)`. Reads Apricot's error list (with `field_id`) and turns each entry into a plain message, as `friendlyMessage` does today |
| `server/values.go` (new) | Conversion and validation per type (section 5). Pure functions with table tests |
| `server/jobs.go` | A job kind `create` next to `attach`: the "creating" → "created" log entries, the reconcile-by-lookup on Continue, stop after 5 identical failures. Reuses pause, auto-resume, keep-awake and the per-record lock |
| `server/db.go`, `sheets.go`, `check.go`, `export.go` | The database and migration, the CSV copy, the Check step, the streamed downloads (section 6a) |
| `server/routes.go` | `POST /api/c/{cid}/check-rows` (validate), `POST /api/c/{cid}/find-existing` (duplicates), `GET /api/c/{cid}/forms/{fid}/programs` |
| `src/web/pages/create/` (new) | StepForm (reused), StepSheet, StepFields, StepParents (reused matching), StepCheck, StepCreate |
| `src/shared/types.ts` + `server/types.go` | `JobSpec.kind`, create items, new statuses |
| `tests/mock-apricot.ts` | POST /records with the behaviour verified in 2.1 and 2.3 (error list, duplicate check, the required checks it does and doesn't make), parent rules, and a 502 sent *after* creating the record to exercise reconcile |
| `docs/writing-style.md` | Glossary: "create" (a record), "already in Apricot", "sensitive" |
| `README.md`, `AGENTS.md` | New tool and the verified API facts |

## 9. Testing
- Unit tests for every converter in section 5, including bad dates, Excel serials, currency formats and
  name splitting.
- Mock API: 5,000-row runs with outages, a crash mid-run, and the 502-after-create case. Pass criterion:
  zero duplicate records and zero missing required files.
- Real Sandbox: only on a dedicated test form (section 10), because test records stay forever.
- A browser walkthrough at 1366×768, as for Attach files.

## 10. Tests on the test form

Run on **Student Profile - Kunal** (form 118), 29 November 2026. Most tests used requests that leave out
the required Name, so they fail and create nothing, and the error list shows how the other values were
judged. Three records were created: **26007** (last name "Test", Date of Birth stored as `0000-00-00`),
**26008** ("Toolkit Create Test Two") and **26011** ("Toolkit Test Four", Time stored as `02:30:00`).
They can be deleted by hand in Apricot.

| # | Question | Answer |
|---|---|---|
| 1 | Dropdown: option text, option ID, case? | With "Other" allowed: anything is stored as sent. Without "Other", and radios: exact option text only, case included |
| 2 | Multi-select and checkbox format | Both: `A\|B`, exact case, each part checked |
| 3 | `field_N_middle` | Works |
| 4 | Date and time formats | `YYYY-MM-DD`. Time is stored as `HH:MM:SS`, and `2:30 PM` loses its PM. The toolkit sends 24-hour time |
| 5 | Phone and SSN | Phone stored as sent; `+1` and extensions refused. SSN: 9 digits, with or without dashes, stored as digits |
| 6 | Does the API run the duplicate check? | **Yes**, ignoring case |
| 7 | Form logic | **Open**: needs a logic rule on form 118 |
| 8 | Secure field | Values are checked when written; our API user can't read them back. Whether a written value is stored: **open**, needs a look in Apricot |
| 9 | Programs | Records created with none on a type 1 form. **Open**: can you see 26008 in Apricot? |
| 10 | Multipart create with files | **Broken** on the live API (500 `Unexpected end of form`). Files go up after the create instead |
| 11 | Unknown field ID | Ignored silently |
| 12 | Speed | 0.2 to 0.7 seconds per create |
| 13 | New: a required Attach Doc with a JSON create | **Refused**, so these forms need the workaround in 7.2 |
| 14 | New: what caused the `QueryError` on every create | The misconfigured Student ID dynamic field. The secure field is fine |

To close the open rows, form 118 needs a few more fields: a Dropdown and a Radio **without** "Other"; a
Checkbox; an SSN field marked secure; a Time field; a field that form logic makes required; and one Attach
Doc marked required (for #13, made required only while testing). A Currency field with a maximum and an
Image field would be useful too. Tier 2 needs a Tier 2 form under form 118.

## 11. Order of work
1. **Tests on the test form** (section 10). Mostly done; the open rows need the extra fields listed there.
2. **Tier 1 records**: field table, converters (including multiple answers), Fields and Check steps,
   create job with reconcile, SQLite storage, mock API, report with record IDs. The bulk of the work.
3. **Files on forms that have file fields**: upload after create, reusing the attach tool's location
   picker, upload code and verification.
4. **Tier 2 under existing records**: the Parent records step, reusing matching.
5. **Later**: Tier 1 and Tier 2 from one spreadsheet, link fields, user lists, masked and Likert fields.

## 12. Decisions made (29 November 2026)
1. Tier 1 first, then Tier 2 under existing records.
2. No encryption: the toolkit keeps a plain CSV copy of the spreadsheet; the database holds no row values.
3. Delimited files only, no Excel.
4. Rows already in Apricot are always skipped. No "Create anyway".
5. No lookup of every row before creating: Apricot's duplicate check does that job.
6. SQLite for the toolkit's own data (connections, file servers, uploads, checks), with the JSON files of
   older versions imported once.
7. Built for a million rows per upload.
