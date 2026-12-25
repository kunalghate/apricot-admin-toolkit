# AGENTS.md

Instructions for AI coding agents working in this repository. People should start with [README.md](README.md).

## What this is

Apricot Admin Toolkit is a community tool for admins of Apricot, Bonterra's case management product. It is not
made or supported by Bonterra. It runs on the user's own computer: a small local server opens a web page at
`http://localhost:4317`. Users are non-technical, mostly on Windows work laptops, with no admin rights. They
install it with one command and start it by hand.

The first tool attaches files to existing Apricot records in bulk (thousands at a time), matched by file name
or by a customer's mapping CSV. Its opposite downloads the files on a form's records to a folder or a file server.

## Layout

| Path | What |
|---|---|
| `server/` | The local server, in Go. Apricot API client (`apricot.go`), file sources (`files_*.go`: folders, zip, SFTP/FTP, web links, dropped files), the upload engine (`jobs.go`), the local API (`routes.go`, `routes_load.go`), the database (`db.go`), startup (`main.go`). Creating records: field types (`fieldtypes.go`), value conversion (`values.go`), spreadsheets (`sheets.go`), the Check step (`check.go`), creates (`create.go`), downloads (`export.go`). Downloading files from records: `downloads.go` (Check, names, the job), `files_write.go` (saving to a folder or a file server), `files_sharefile.go` (ShareFile as a file server, hidden for now), `diskfree_*.go`. The screens are embedded from `server/web/dist` |
| `src/web/` | The screens: React, TypeScript, Tailwind v4. Talks only to the local server, never to Apricot |
| `src/shared/` | Types and helpers used by the screens. `server/types.go` mirrors `src/shared/types.ts`: keep the JSON shapes identical |
| `scripts/` | `dev.ts` (dev mode), `build.ts` (builds and packages), `make-test-data.ts`, `go.ts` (runs Go from `server/`) |
| `tests/` | `mapping.test.ts` (unit tests), `mock-apricot.ts` (a stand-in Apricot API for big tests) |
| `install/` | One-line installers for Windows (`install.ps1`) and Mac (`install.sh`). They download the latest GitHub release |
| `docs/writing-style.md` | Rules for every word users see. Read it before changing any text |
| `release-notes/` | One file per version, used as the GitHub release text |

## Commands

```sh
bun install
bun run dev         # http://localhost:4317: screens with live reload; Go server on 4318, rebuilt on .go changes
bun run typecheck   # tsc + go vet
bun run test        # TypeScript tests + Go tests
bun run build       # three programs in dist/, release downloads in dist/out/
bun run build --current   # only this computer's platform
```

On the maintainer's Mac, Bun is at `~/.bun/bin/bun` and Go at `~/.local/go/bin/go` (no Homebrew, no admin
rights). `scripts/build.ts`, `scripts/dev.ts` and `scripts/go.ts` find Go there if it is not on `PATH`.

## Testing

- Run `bun run typecheck` and `bun run test` before every commit.
- For upload behaviour, use the mock API instead of a real organization:
  ```sh
  bun tests/mock-apricot.ts            # :4999, 5,000 records, simulates 429/502s and the same-record race
  bun scripts/make-test-data.ts --mock --count 5000 --out <empty folder>
  APRICOT_API_BASE=http://127.0.0.1:4999 APRICOT_TOOLKIT_DATA=<temp dir> APRICOT_TOOLKIT_PORT=4321 ./dist/apricot-toolkit-macos-arm64 --no-open
  ```
  Mock controls: `POST /__mock/outage?seconds=30`, `GET /__mock/stats` (counts repeat uploads).
- Always use a separate `APRICOT_TOOLKIT_DATA` folder and port for tests, so the user's own connections and
  uploads are not touched. Remove any test connections afterwards: they create entries in the OS credential store.
- Real Sandbox tests use the credentials in `.env.local` (gitignored). Never print or commit them. Records
  created through the API cannot be deleted through it, so create test records only on a dedicated test form.
- Windows has not been tested on a real machine. Code under `*_windows.go` compiles and passes `go vet`, but say
  so plainly instead of claiming it works.

## Apricot API facts (verified against the live API)

- There is one Apricot instance; every customer is an organization in it. API credentials (Client ID and
  Secret, made in the Bonterra Account Portal under Manage APIs) work on one organization: no request or
  token parameter picks an organization. `GET /users/info` gives the key's `org_id` but no organization
  name, so the user names the connection. A connection is one organization; there is no Sandbox or
  Production. Every job names the organization; jobs that change Apricot ask for confirmation. The `environment` column in
  `connections` and `form_design_forms` is from older versions and is written empty.

- Upload: `POST /v1/apricot/records/{id}/attachment/{field_id}`, multipart. The file part **must** be named
  `field_<id>`; any other name returns 200 and attaches nothing.
- Requests over 10,485,760 bytes get 413. The toolkit's limit is `maxUploadBytes` (10 MB less multipart overhead).
- A single-record GET shows a file as `field_<id>_name` and `field_<id>_size` (empty field: name `""`). The
  **list** endpoint left these keys out in November 2026, but on 2026-12-17 it had `_name`, `_size`, `_timestamp`
  and `_link` (forms 16 and 117). Downloads rely on the list; attaching still reads single records.
- Download: `GET /v1/apricot/records/{id}/attachment/{field_id}` returns the file (empty field: 404). For some
  **Image** fields it sends only a preview about 100 pixels wide, smaller than the listed size, and no query
  option gives the original; the toolkit doesn't save those. Attach Doc files come whole.
- `GET /records` date ranges: `filter[creation_time|mod_time][start]` **and** `[end]` (one alone gives no
  records); the end is a moment, so send the day after the last day. `filter[parent_id]` lists one parent's
  Tier 2 records. Pages go up to 1,000; `meta.count` is the total.
- Two simultaneous uploads into different fields of the **same record** both return 200, but one file is lost.
  `jobs.go` never works on one record twice at once. Do not remove that.
- Several `filter[...]` params on `GET /records` combine with AND. Name fields filter as `field_<id>_first` /
  `_last` (case-insensitive); a filter on the bare name field is silently ignored. Dates are `YYYY-MM-DD` only.
- Field types: 5 Name, 17 Date, 29 Attach Doc, 72 Image (same upload endpoint), 102 multi-file (no upload).
- Forms list paging uses the meta key `total-pages`. There is no API to create forms or delete records.
- A form's field list (`/forms/{id}/fields`) ignores paging (seen 2026-12-22): every page[number] sends all the
  fields, whatever page[size]. So field lists are never paged: `fieldList` reads them in one request (use it, not
  `listAll`, for any form's fields). Before that, a form with over 100 fields was read 100 times (about 80 seconds).
  `listAll` (forms, users, programs) also stops when a page is bigger than asked or brings nothing new.
- Timings in a real organization (2026-12-22): one record by `filter[id]` about 0.4 s; a page of 1,000 records
  about 6 s; Apricot sends rate-limit headers (`X-Ratelimit-Limit: 300`) only on the token request.
- To see why something is slow, start the toolkit with `APRICOT_TOOLKIT_REQUEST_LOG=1`: `requests.log` in the data
  folder gets one line per request to Apricot (each retry too) with its answer code, size and time. No tokens or
  record data. Delete the file afterwards.
- A CORS preflight to the API returns 403, which is why the toolkit needs a local server.
- Creating records (verified on form 118, 2026-11-29; details in `docs/design/create-records.md`):
  `POST /records` with `{"type":"records","attributes":{form_id, ...}}`. Errors come as a list with
  `meta.field_id`. Apricot's duplicate check is enforced (ignores case). The API does **not** enforce
  required dates (stores `0000-00-00`), locked fields, or 12-hour times (`2:30 PM` is stored as
  `02:30:00`), so `server/values.go` checks these itself. Multipart create-with-files fails with
  500 "Unexpected end of form": files go up after the record exists. A required file field blocks
  every create. Our API user can't read secure fields back.
- Updating records: `PUT /records/{id}` with `form_id` (a number) changes only the fields sent; `""`
  clears, `null` is ignored. Required fields and the duplicate check are enforced. A record missing a
  required file accepts no update until the file is uploaded (`server/update.go` uploads files first).
- Never send a create twice blindly: records can't be deleted. `server/create.go` logs "send" before
  and "created" after each create, and looks a row up in Apricot before creating it again.
  `server/powercut_test.go` proves it: it cuts the power at every step of an upload (every database call and
  request), and takes Apricot down for three hours, on Go's fake clock (`testing/synctest`). Run it after any change
  to `jobs.go`, `create.go` or `db.go`. `TestPowerCutTestNoticesDuplicates` turns the log off and must find duplicates.
- File columns of a record upload (`fileindex.go`): links are used as they are; every other cell must be in the chosen
  location's file list. A full path must be a file inside the location and is never matched by name alone (it could
  attach another person's file); a name or relative path may match a name only one file has. What the Check accepts,
  the upload must be able to read.

## Create a form (Alpha)

`server/alpha_forms.go` and `src/web/pages/alpha/` create forms through the Apricot Form Designer's internal web
calls, because there is no form API. Facts verified against the live designer:
- Flow: `GET /formdesign/new/state_id/new` (redirects to the draft's `state_id`), the CSRF token from the
  designer page, `addfield` for each field (its answer is the field's properties panel), `save/type/save`,
  then `save/type/publish` (this creates the form). Body: `form_data=<json>`, urlencoded.
- The form and its fields keep the GUIDs the toolkit chooses, so the public API finds them afterwards.
- A field's `sort_order` is `"row.column"` (column in two digits); up to 9 fields in a row.
- Sections (learned 2026-12-16 from a failed run): a new draft already has section 1 (Main Section) and 2 (System
  Fields). Each further section takes the next free number (3, 4, …), sent to `/formdesign/addsection` before the
  fields, as the designer's `addSection` does. A number the draft already has makes Apricot drop the request
  (Chrome: `ERR_HTTP2_PROTOCOL_ERROR`). `sectionId` / `SectionID` in formdata number them; the fake designers
  refuse a taken number.
- Settings (`special_properties`) are every panel input whose name *starts with* `special_property`.
  Calculations point at other fields by GUID (`calc_field…` inputs carry `calc_type`).
- Each type's settings are built in (`builtin-catalog.ts`, learned from a Sandbox) and can be learned again
  from the user's Apricot. Keep organization data (lookup lists, users, queries) out of the built-in file.
- It runs either as a script in the user's signed-in Apricot tab, or from the server with a pasted Cookie
  header that is never saved or logged.
- Designs are saved in `toolkit.db` as the user works (`server/form_designs.go`, table `form_designs`, the
  page's JSON as it is: `Design` in `layout.ts`, so keep old saves readable). The Forms page
  (`FormsPage.tsx`) lists them; forms created from a design are recorded in `form_design_forms`.
- Form-level settings (the designer's Form Properties, `formdesign/formproperties`) are `formProps` by
  their `form_data` name: `FORM_SETTINGS` in `layout.ts` (labels) and `alphaFormProps` in `alpha_forms.go`
  (what the server accepts). Keep the two lists in step. Tier 1 labels were seen in the panel; the Tier 2
  ones come from the designer's code. A Tier 2 form with copies or batch records has no duplicate checks,
  and "Visible in Mobile" also turns on drafts and every section's mobile visibility, as in the designer.
- Tier 2 (verified 2026-12-01: forms 131 and 132 in the Sandbox, under form 130; which of the draft addresses
  Apricot accepted isn't recorded yet): the draft decides the tier. The designer page's hidden inputs
  (`parent_id`, `tier2`, `form_sort_order`) say what Apricot opened. The toolkit tries the addresses in
  `draftPaths` / `DRAFT_PATHS` and uses only a draft whose `parent_id` is the parent; otherwise it stops
  before saving. `addfield` takes `/tier2/<page's tier2 value>`. 22 field types can't have a duplicate check
  on Tier 2 (`tier2NoDuplicate`). Older forms have no GUID (API `null`): their Tier 2 forms get an empty
  `parent_guid`. After publishing, the API's `parent_id` is checked.
- Import from Apricot (Forms page): `GET /api/c/{cid}/alpha/forms/{fid}/export` reads the form, its sections
  and fields (read-only); `import.ts` turns them into a design. Left out, with a note: system fields, the
  linked-records lists Apricot adds by itself (type 39), Auto Populate that copies through such a list, form
  logic rules, the Blueprint tag. Fields placed in the System Fields section move to the last section.
  Older Auto Populate fields have only `linked_field_id`; the export looks up `linked_field_guid`.
- Sample forms (`samples.ts`) come with the toolkit and are never stored in `toolkit.db`, so they can't be
  changed or deleted; "Make a copy" saves one as the user's form. They must work in any organization:
  no IDs of forms, fields, lookup lists, sites or queries, no reference tags, Tier 2 samples without a
  parent (`tier2: true`). `tests/samples.test.ts` checks this. Never put customer data in them.
- Links and Auto Populate (verified 2026-12-01, form 132): a new Link sends only `link_to`; Apricot then makes the
  linked-records list on the other form (new `target_field_id`), named "Link Instructions" by default. Never
  send an imported link's `target_field_id`/`target_field_guid`. Auto Populate sends `linking_field_guid` (the
  Link on the form) and the copied field's `linked_field_guid`, `linked_field_id`, `linked_field_type_id`.
- Every send gives each field a new GUID (`withNewGuids`), so one design can be created many times. A
  design's settings point at forms, users and programs of the connection it was designed with.
- Form logic rules (from recordings of the designer, 2026-12-18; **not yet tried on a live form**): rules go in
  `form_data.rules` with the normal save (`addrule`, `addcondition`, `addruleaction` only return HTML), and the form
  needs `form_logic_enabled: 1`. A condition is a `comparison` plus `inverse` (the "not"), with the stored value
  ("in" lists joined by `|`, between as `a|b`, times as 24-hour `HH:MM`). Each field's `addfield` panel says its
  `condition_type`, which decides the comparisons the designer offers (`COMPARISONS`); the scripts check this before
  saving. There is no "hide" action, so a field or section a rule shows is sent hidden. The Forms page builds
  rules in `FormLogic.tsx` (under the sections; `ruleIssues` in `rules.ts` says what's unfinished, and the form
  isn't sent until every rule is ready). The skill's editor page has the same builder in
  `skill/editor/Logic.tsx`, in the spec's words (fields by label or ref, options by label); compile's problems
  say what's unfinished. Code: `src/formkit/rules.ts` and `server/formkit/rules.go` (operators, kinds, logic), the "Form logic rules" block in `compile.ts` /
  `compile_rules.go`, and `applyRules` (`formdata.ts` / `formdata.go`). Left out for now: Set Value, Use Lookup List,
  conditions on another form's fields, dates compared with a fixed date, importing rules from Apricot. Still to
  check live: that rules survive publishing, that a section's `item_guid` is its form_data GUID, and the real
  `condition_type` of each field type (the script's report lists them as `ruleFieldKinds`).
- Publish checklist (the designer's `js/validation.js`, read 2026-12-16): the designer's Publish button refuses
  a form without a visible field that's both Required and Quick View; on Tier 1, without 1 to 10 duplicate
  check fields or a searchable field; with two fields (Labels excepted) or two sections of the same name
  (case and spaces ignored); or with a masked field's options sharing a value. **Apricot's server doesn't
  check it**: a direct `save/type/publish` publishes anyway, but the form then can't be published again
  from the designer. `publishChecklist` (`layout.ts`, Go `checklist.go`) checks it for the Forms page and the
  skill, and turns on Quick View and Searchable where a field fits.

## Form builder skill (Claude)

A Claude skill that turns a screenshot, description or captured web form into Apricot forms, with an editor
page and a console script. Staff install it in Claude Code (`/plugin marketplace add`, `.claude-plugin/` at
the root) or upload the zip to claude.ai.

| Path | What |
|---|---|
| `src/formkit/` | Shared by the skill and the toolkit. `spec.ts` (the forgiving format models write), `compile.ts` (checks a spec: errors, questions ("needs"), warnings; makes `Design`s), `formdata.ts` (TS port of `alpha_forms.go`'s form_data), `script.ts` (the console script), `capture.ts` (reads a form in another web system), `canonical.ts` (designs back to a spec), `designfile.ts` (the Forms page's "Open a design file"), `outline.ts`, `fieldtypes.ts`, `FormPreview.tsx` + `preview.ts` (Preview, below) |
| `skill/` | Sources: `SKILL.md`, `references/*.md` (hand-written), `editor/` (the editor page), `examples.ts`, `test/` |
| `server/formkit/`, `server/cmd/apricot-forms/` | The skill's tool, in Go: one program per platform, no runtime needed. `formkit` is a port of `src/formkit` (checks, outline, design file, script data, capture) and also holds the server's form_data code (`formdata.go`). Its `data/` (type catalog, examples, capture and script templates) is generated from the TypeScript sources by `build-skill.ts` and embedded |
| `plugins/apricot-form-builder/` | **Built, committed**, apart from its `README.md`. `bun scripts/build-skill.ts` makes it, with the programs in `scripts/bin/` (reproducible builds: the same Go version gives the same bytes); never edit it by hand. A test fails when it's out of date. The claude.ai zip (`dist/out/apricot-form-builder.zip`) holds only the Linux programs |

- **Parity:** `formdata.ts` must make the same form_data as `alpha_forms.go`. `tests/formkit-parity.test.ts`
  and `server/formkit_parity_test.go` compare both with `server/testdata/formkit-formdata.golden.json`
  (`UPDATE_FORMKIT=1 go test -run TestFormkitParity` rewrites it). Change both sides together.
- The script must never make anything when a name lookup fails, and must say what was made when it stops
  partway. Unknown or proposed options block the script (in the tool and the editor page).
- **Option lists only, never client records** (from an organization's review, 2026-12-22): the skill takes
  option lists (pasted, a one-column file, a definition export or data dictionary, capture output, screenshots),
  never a data export or report of records, even for one column. The tool had an `options-from-csv` command
  for exports; it was removed. Don't add a way to read record-level files back. Screenshots should be of a blank
  form or a test record.
- **Form names already taken:** before it asks to confirm, the script reads the organization's forms (a Link
  field's `link_to` list on a draft that's never saved) and stops if a new form's name is already there (case and
  spaces ignored), naming the form ID. It never adds a number by itself: a clash usually means an earlier run.
  Whether Apricot itself refuses a taken name isn't known, nor whether that list holds every Tier 2 form. The
  Forms page checks the same against `api.forms` (loaded again when the Create window opens or closes): a note
  under the name, and Create waits. In the editor page, renaming a Tier 1 form renames the `parent` of the Tier 2
  forms under it (`formsUnder`). Links and Dynamic fields name forms already in Apricot, so they don't follow.
- **Go and TypeScript must agree.** The editor page and the toolkit use `src/formkit`; the skill's tool uses
  `server/formkit`. Change both, then run `bun skill/test/parity.ts`: it rewrites
  `server/formkit/testdata/parity.golden.json` (real specs in `skill/test/parity/`, the examples, captures
  and seeded random changes), and `go test ./formkit` checks Go against it. A TS test fails when the file is
  out of date. Key order in the spec `from-capture` writes matters (the model reads it); `Obj` in
  `jsonx.go` keeps it.
- **Preview** (a Design / Preview switch on the Forms page and the editor page): `src/formkit/FormPreview.tsx` draws a
  Design as a data entry page with working controls; `preview.ts` works out defaults, calculations, form logic
  (show, require, lock, highlight, scroll) and "Test record creation" (required fields, min and max, as Apricot checks a new record). One component for both
  pages, with its own CSS under `.afp`, so it looks the same in each. Close to Apricot, not exact; how Apricot
  treats empty fields in rule tests isn't confirmed. Fields that need the organization's data (users, lookup lists,
  queries, links) are placeholders. Tests: `tests/preview.test.ts`, and the Preview block in `editor-e2e.ts`.
- **Same features on both pages:** whatever the toolkit's Forms page can do to a form, the skill's editor page
  (`skill/editor/`) can do too, and the other way round. A change to one goes into the other in the same branch.
- Tests: `bun test tests/formkit.test.ts`; `bun skill/test/e2e.ts` (the Go program's script against a fake
  Form Designer in Chrome: tiers, name lookups, refusals, reruns; `SCRIPT_FROM=ts` for the TypeScript one); `bun skill/test/editor-e2e.ts` (the editor
  page: the questions walk, drag and drop, building form logic rules, copying and downloading the script and the design file, copying by
  hand when the clipboard is blocked, and the layout at 1400, 760 and 420 px). The skill gives the user only the
  editor page; the script and the design file come from it. Model evals: `CLAUDE_BIN=<claude> bun skill/test/evals.ts
  --models sonnet,haiku` runs real models on realistic requests and grades their
  specs; it uses model quota, so run it after changing SKILL.md or the references. Each run keeps
  `_trace.jsonl`; `bun skill/test/trace-report.ts <run folders>` shows tokens, time and every step.
  Claude Code's own context (about 48k tokens with this machine's MCP servers) is most of a run's cost;
  the skill adds about 10k. Fewer model turns is what makes it faster and cheaper.

## Penelope to Apricot form migration (Alpha)

A module of its own (`src/web/pages/penelope/`, `server/penelope*.go`) that rebuilds Penelope document
templates as Apricot forms. It makes ordinary form designs and opens them on the Forms canvas
(`CreateFormAlpha` with `backLabel` and `notes`), so everything built for Forms (field types, settings,
Tier 2, "Create in Apricot") works here too. Never copy the canvas or the create path into this module:
extend them. The full design and mapping notes are kept outside this public repo (they come from internal
documentation); `translate.ts` and its tests are the reference here.
- Penelope has no API for templates. The server reads the document builder's pages (`/documentControl`) with a
  pasted Cookie header kept in memory only (`penelopeNow`), never saved or logged. It requests only the actions in
  `penelopeReadActions`: some builder links delete or save when opened (`deletePart`, `removeSubDoc`, `save…`).
  Never add an action that changes anything. Tabs and `ajax…` calls are POSTs with body `&` and a Referer of the
  document's page, or Penelope refuses them. At most 4 requests at a time.
- Reading: `penelope.go` (one document per call: revision in use, tree, pages, every element's `editPart`,
  sub-documents, lists, signatures, conditions, stages, scores) into `PenelopeDoc` (`penelope_parse.go`,
  mirrored in `src/shared/types.ts`). The read is kept in `penelope_documents`, so it can be translated again
  without Penelope. Bulk and single reads use the same call; the page runs 2 documents at a time.
- Translating: `translate.ts`, pure and tested (`tests/penelope.test.ts`). One document gives its form plus a
  linked Tier 2 form per composite question and per repeated sub-document. What doesn't carry over goes in the
  notes; readiness is ready / check (notes to act on) / work (can't be created as it is) / skip (letters).
  `fieldMap` (Penelope element ID → field GUID) is kept for moving answers later.
- Designs from Penelope are recorded in `penelope_designs` and left off the Forms page (`listDesigns`).
- Record types first (`penelope_records.go`, `RecordsCard.tsx`): Penelope has no Tier 1 forms; its documents are
  completed for built-in records (Individual, Case, Service File, …). Their fields come from the builder's
  data-field picker (`ajaxDataQueryInputTable`, by section: Profile, Main Address, Employment, Site, Special, User
  Defined), names only. `translateRecord` makes a Tier 1 design (Individual → "Person"); or the admin picks a form
  already in Apricot (per connection, `penelope_record_forms`). Documents completed for that record go under it
  (`parentsOf`, `applyParent`). Only Individual so far.
- Tests use made-up pages shaped like Penelope's. Never commit real Penelope pages, HARs or cookies.

## Shared screens and parts

Every tool (Attach files, Create or update records, and the ones to come) is a set of steps that ends in a
job. Build new tools from these parts instead of copying a tool's own code. If a part almost fits, extend it.

| Part | Where | Use it for |
|---|---|---|
| Buttons, cards, badges, `Fact` (labeled line), `Chip`, `Callout`, `PageHeader`, `Steps` | `src/web/components/ui.tsx` | Every screen |
| `DataTable` (TanStack Table) | `components/DataTable.tsx` | Any list or table: sorting, filters, search, paging; `mode="server"` for big lists |
| `Combobox` | `components/Combobox.tsx` | Every dropdown (searchable). Don't use a plain `<select>` in new screens |
| `SidePanel`, `Modal` | `components/Overlay.tsx` | Details next to the work (side panel) or a choice to make (modal). Never add content at the bottom of a page. One exception: Form logic sits under a form's sections (Forms page canvas, skill editor page), because it's part of the form, as in Apricot's Form Designer |
| `useConfirm` | `components/Dialog.tsx` | Confirmations |
| `FormList` | `components/FormList.tsx` | Picking a form |
| `LocationPicker`, `DestinationPicker` | `components/LocationPicker.tsx` | Picking where files are (folder, zip, SFTP/FTP, dropped files), or where to save them (folder, SFTP/FTP, ShareFile) |
| `StartPanel` | `components/StartPanel.tsx` | A tool's last step: the confirmation naming the organization, "as a test" or "all". No `confirm` when nothing changes in Apricot |
| `useLeaveGuard` | `lib/useLeaveGuard.ts` | Asking before steps with work in them are left |
| Job page | `pages/jobs/JobPage.tsx` + `kinds.tsx` | One page for every kind of job. A new kind of job adds an entry to `kinds.tsx`, not a new page. Its table asks for `sort=activity` (finished items newest first, then the rest in order) unless a column is sorted; reports keep item order |
| Job states and words | `pages/jobs/status.tsx` | Badges, filters and names of jobs |
| Reusing a job | `pages/jobs/JobSetupCard.tsx`, `EarlierJobs.tsx`, `FromJobNote.tsx`, `lib/setup.ts` | "Run again", "Copy and change", "Start from an earlier job". A job keeps its setup (`GET /api/runs/{id}/setup`); spreadsheet columns are matched by name |

Every step frame uses `StepTitle` and `StepBar` (`components/StepNav.tsx`): the step's question as the heading,
and a button that names the next step and says what's missing. The toolkit takes CSV only, no Excel.

Attach files (`pages/attach/`), one question per step. With a mapping CSV (the usual way, and the default):
Form → Mapping CSV (`StepMapping`: a role under each column, the main ones guessed) → Files (`StepLocate`: asked
only when the CSV has bare names or relative paths) → Check → Start. By file names (a link on the Mapping CSV
step): Form → Files (`StepNameFiles`) → File names (`StepNames`) → Check → Start. Records are found in
`lookup.ts`; `recordFields` lists the form's duplicate-check fields first (Apricot tells records apart by them):
without a record ID column they're guessed by column name, and they're marked in the column roles and the file-name chips. Known gap: the mapping CSV is still read in the page; records use the server's CSV copy.

Download files (`pages/download/`, reached from the **Files** page, `pages/FilesPage.tsx`): Files (form and file
fields, Tier 2 forms' fields ticked too) → Records (all, created or changed between dates, record IDs) → Folders
(three layouts; records named by their duplicate-check fields, more fields can be added, or IDs only) → Save to
(then the Check) → Start. The server writes the Check's items to
a plan file, so big forms never sit in memory. The Check says which step it's on (`DownloadPlan.step`, each step with its
own count). It reads pages and single records `dlParallel` at a time, handed over in order (`fetchOrdered`), so the plan
is the same as one at a time. Related records (IDs, parents, Tier 2 records under chosen records) are asked for one at a
time only while that's quicker than listing the whole form (`oneByOne`: the form's count, and `dlPageCost`, from timings
in a real organization). With names off, a Tier 2 form's parents aren't looked up. Pages are 500 records, or 1,000 (the most
Apricot gives) for forms over `dlBigForm` records, decided by a count request first. Nothing grows with the number of
records except the path hashes: Tier 1 records are kept only when Tier 2 forms are chosen, and a Tier 2 form's files
wait on disk (`dlWaitFile`) while its parents are found. The Check counts files by kind (`DownloadPlan.types`,
`fileKind`: the extension, capitals ignored, common spellings joined); the Start step lists them, all ticked, and the
job gets only the kinds chosen (`startJob(limit, types)`). Names keep only letters, digits, spaces and `- _ . ( )`, so they work
on Windows, Mac and Linux; every file name carries its record. Details and what
was left out: `docs/design/download-files.md`.

ShareFile is a fourth kind of file server (`server/files_sharefile.go`), built from ShareFile's documentation before it
could be tried on a real account. It's shown only when the toolkit starts with `APRICOT_TOOLKIT_SHAREFILE=1`. Keep it
hidden until the checks in `docs/design/sharefile.md` pass on a real account. It never deletes anything in ShareFile.

## Conventions

- **Words users see** follow [docs/writing-style.md](docs/writing-style.md): plain, short, specific, the fixed
  glossary terms ("job" for a whole piece of work, "upload" only for sending a file), and none of the AI-sounding patterns it lists.
- **Errors:** server errors carry a code (`FileError.Code`, `ApricotError.Status`). Logic decides from the code,
  never from message text.
- **Confirmations** use the in-app dialog (`useConfirm` in `src/web/components/Dialog.tsx`), never `confirm()` or `alert()`.
- **Security:** the local API accepts only requests with `Host` localhost, header `x-toolkit: 1`, and (for
  non-GET) an `Origin` of this page. `scripts/dev.ts` applies the same checks before forwarding. Keep both.
- **Secrets** go to the OS credential store (`secrets.go`), never into JSON files or logs.
- The toolkit's own data lives in one SQLite database, `toolkit.db`, in the user's data folder (`db.go`):
  connections, file servers, jobs with their items and results, the create log, spreadsheets, checks and form designs.
  A job's setup (form, mapping, file locations, matching choices) is JSON in `jobs.spec`: nested, read whole,
  and new settings need no schema change. Keep data that is sorted, filtered or counted in real columns.
  Users depend on it: change the schema only by adding a new entry to `schema` in `db.go`, never by
  editing an old one. Versions up to 0.3.3 wrote JSON files; `migrateJSON` imports them once and renames
  them `*.migrated`.
- Spreadsheet **data** stays in files: record uploads take delimited files only (CSV, tab, pipe; no Excel),
  and the toolkit keeps its own UTF-8 CSV copy in `sheets/` (`sheets.go`). Rows are always read as a
  stream, never all at once: design every step to work for a million rows.

## Git and releases

- The project is licensed under Apache 2.0 (`LICENSE`, `NOTICE`). Keep `LICENSE` word for word. New
  dependencies must have licenses compatible with Apache 2.0 (MIT, BSD, ISC, Apache are fine; avoid GPL).

- Never commit `.env.local`, credentials or customer data. Before every push, scan the diff for secrets.
- Never copy anything from the separate support repository (`product-mgmt-bonterra-api-support-main`). It
  holds a private key and customer data.
- Commits use the GitHub no-reply address set in the repo's git config. End commit messages with a
  `Co-Authored-By` line when an agent wrote the change.
- Work on a branch, then open a pull request. Merge and release only when the maintainer asks.
- After every commit, check that `git status` is empty and `git show --stat` lists the files you expected.
  Do not use `git stash` around a commit: it once left changed and deleted files out of a commit.
- Releasing: see "Releasing a new version" in [README.md](README.md). After publishing, check that the
  `releases/latest/download/...` links point to the new version.
