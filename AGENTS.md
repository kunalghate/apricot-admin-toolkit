# AGENTS.md

Instructions for AI coding agents working in this repository. People should start with [README.md](README.md).

## What this is

Apricot Admin Toolkit is a community tool for admins of Apricot, Bonterra's case management product. It is not
made or supported by Bonterra. It runs on the user's own computer: a small local server opens a web page at
`http://localhost:4317`. Users are non-technical, mostly on Windows work laptops, with no admin rights. They
install it with one command and start it by hand.

The first tool attaches files to existing Apricot records in bulk (thousands at a time), matched by file name
or by a customer's mapping CSV.

## Layout

| Path | What |
|---|---|
| `server/` | The local server, in Go. Apricot API client (`apricot.go`), file sources (`files_*.go`: folders, zip, SFTP/FTP, web links, dropped files), the upload engine (`jobs.go`), the local API (`routes.go`, `routes_load.go`), the database (`db.go`), startup (`main.go`). Creating records: field types (`fieldtypes.go`), value conversion (`values.go`), spreadsheets (`sheets.go`), the Check step (`check.go`), creates (`create.go`), downloads (`export.go`). The screens are embedded from `server/web/dist` |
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
  Production. Every job asks for confirmation naming the organization. The `environment` column in
  `connections` and `form_design_forms` is from older versions and is written empty.

- Upload: `POST /v1/apricot/records/{id}/attachment/{field_id}`, multipart. The file part **must** be named
  `field_<id>`; any other name returns 200 and attaches nothing.
- Requests over 10,485,760 bytes get 413. The toolkit's limit is `maxUploadBytes` (10 MB less multipart overhead).
- A single-record GET shows a file as `field_<id>_name` and `field_<id>_size` (empty field: name `""`). The
  **list** endpoint leaves these keys out, so always read single records to check for existing files.
- Two simultaneous uploads into different fields of the **same record** both return 200, but one file is lost.
  `jobs.go` never works on one record twice at once. Do not remove that.
- Several `filter[...]` params on `GET /records` combine with AND. Name fields filter as `field_<id>_first` /
  `_last` (case-insensitive); a filter on the bare name field is silently ignored. Dates are `YYYY-MM-DD` only.
- Field types: 5 Name, 17 Date, 29 Attach Doc, 72 Image (same upload endpoint), 102 multi-file (no upload).
- Forms list paging uses the meta key `total-pages`. There is no API to create forms or delete records.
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

## Create a form (Alpha)

`server/alpha_forms.go` and `src/web/pages/alpha/` create forms through the Apricot Form Designer's internal web
calls, because there is no form API. Facts verified against the live designer:
- Flow: `GET /formdesign/new/state_id/new` (redirects to the draft's `state_id`), the CSRF token from the
  designer page, `addfield` for each field (its answer is the field's properties panel), `save/type/save`,
  then `save/type/publish` (this creates the form). Body: `form_data=<json>`, urlencoded.
- The form and its fields keep the GUIDs the toolkit chooses, so the public API finds them afterwards.
- A field's `sort_order` is `"row.column"` (column in two digits); up to 9 fields in a row.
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
| `SidePanel`, `Modal` | `components/Overlay.tsx` | Details next to the work (side panel) or a choice to make (modal). Never add content at the bottom of a page |
| `useConfirm` | `components/Dialog.tsx` | Confirmations |
| `FormList` | `components/FormList.tsx` | Picking a form |
| `LocationPicker` | `components/LocationPicker.tsx` | Picking where files are (folder, zip, SFTP/FTP, dropped files) |
| `StartPanel` | `components/StartPanel.tsx` | A tool's last step: the confirmation naming the organization, "as a test" or "all" |
| `useLeaveGuard` | `lib/useLeaveGuard.ts` | Asking before steps with work in them are left |
| Job page | `pages/jobs/JobPage.tsx` + `kinds.tsx` | One page for every kind of job. A new kind of job adds an entry to `kinds.tsx`, not a new page |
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
