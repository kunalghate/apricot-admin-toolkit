# Design: download files from records

Status: first version built, 17 December 2026 (branch `design/download-files`). Run end to end against the
Sandbox the same day (read-only: nothing was changed in Apricot).

## 1. The job

An admin needs the files that sit in Apricot's file fields, outside Apricot: a records request or an audit,
handing over a case file, moving to another system, or a backup. Apricot shows files one record at a time.
This tool downloads them in bulk: pick a form, its file fields and which records, how the folders look, and
where to save. Every file keeps its name from Apricot, in folders that are easy to browse, with `files.csv`
listing them all.

It is the opposite of Attach files and sits next to it: the Home card and the sidebar entry are **Files**, and
its page asks "Attach files to records" or "Download files from records". It is **read-only in Apricot**, so
the Start step has no confirmation checkbox. These files are often sensitive; the Start step says so.

## 2. What we know about Apricot

Seen on the live API (Sandbox, 17 December 2026).

| Fact | |
|---|---|
| `GET /v1/apricot/records/{record ID}/attachment/{field ID}` returns the file: its content type, `Content-Disposition: attachment; filename="<field ID>_<name>"`, and for Attach Doc fields exactly the bytes the record lists. | Verified |
| **Image fields: sometimes only a preview.** For some images (all uploaded in Apricot's web app, it seems) the same address sends a PNG about 100 pixels wide, 4 to 20 KB, whatever the listed size (74 KB, 3.9 MB). Other images come whole (a 1206 × 802 JPEG of 188 KB). `?original=1`, `?size=original`, `?thumbnail=0`, `?full=1` and `?download=1` change nothing. The toolkit doesn't save a preview: the file is "Not downloaded", with the reason. | Verified (5 of 9 images on form 16 and its Tier 2 forms) |
| An empty file field gives 404. Without the sign-in: 401. | Verified |
| `field_<id>_link` is a path for Apricot's own web app; the API with that path gives 403. The toolkit builds the `/v1/apricot/...` address. | Verified |
| **The record list includes file details**: `field_<id>_name`, `_size`, `_timestamp` (when the file was added, with the organization's time zone) and `_link`, for Attach Doc and Image fields. Older notes said the list left them out. | Verified (forms 16 and 117) |
| List pages work up to 1,000 records (`page[size]`). `meta.count` gives the total. The toolkit uses 500. | Verified |
| Each listed record has `name` (the record name Apricot shows), `parent_id` (0 on Tier 1), `active`, `is_draft`, `creation_time` and `mod_time`. `name` can be just the record ID (forms 117 and 92). | Verified |
| The list has every field's value too: `field_<id>`, Name fields as `field_<id>_first`, `_middle`, `_last`, dates as `YYYY-MM-DD`. A field's `is_duplicate` (fields list) marks the duplicate check. | Verified (forms 16, 117) |
| Date ranges: `filter[creation_time][start]` and `[end]`, the same for `mod_time`. **Both** are needed: one alone returns no records. The end is a moment (midnight at its start), so the toolkit sends the day after the last chosen day. | Verified |
| `filter[parent_id]=<record ID>` lists one parent's Tier 2 records. `filter[id]` finds one record. | Verified |
| Multi-file fields (type 102): the list shows no file keys for them. Whether their files can be downloaded is unknown, so the toolkit lists them but can't tick them. | Unknown |

## 3. The steps

One question per step (`pages/download/`).

1. **Files** (`StepFiles`): the form on the left; on the right a checkbox for each file field, all ticked,
   and the file fields of its Tier 2 forms, also ticked. Multi-file fields are shown, not tickable.
2. **Records** (`StepRecords`): All records (default), Records created between two dates, Records changed
   between two dates, or Records by ID (pasted, or the Record ID column of a CSV file; at most 100,000).
   With Tier 2 forms, the choice applies to the Tier 1 records and each brings its Tier 2 records.
3. **Folders** (`StepFolders`): three layouts with a preview built from the form's own names, and how records
   are named. "Name each <form> record by" starts with the form's duplicate-check fields (at most 3), shown as
   chips; "Add a field" adds Text, Numeric, Name or Date fields (not secure ones, SSN, email or phone), up to 4.
   The record ID always comes last: `Jane Smith 1990-04-12 (25669)`. Apricot's own record name is only the
   fallback, because on some forms it is just the ID (Pet Profile, Semester Profile). Tier 2 records and the
   parents of a Tier 2 form use their own form's duplicate-check fields. "Use record IDs only" turns names off:
   ```
   A folder for each record (default)      A folder for each file field          All files in one folder
   Jane Smith (25669)/                     Consent Form/                          25669 Jane Smith - Consent Form - consent.pdf
     Consent Form/                           25669 Jane Smith - consent.pdf       16307 2026-05-01 - Visits - Visit Notes - notes.pdf
       25669 Jane Smith - 2026-03-04 consent.pdf
     Visits/                  (Tier 2)   Visits - Visit Notes/
       2026-05-01 (16307)/                   25669 Jane Smith - 16307 2026-05-01 - notes.pdf
         Visit Notes/
           25669 Jane Smith - 16307 2026-05-01 - 2026-03-04 notes.pdf
   ```
   Every layout puts the record in the file name too, so a file says whose it is once it's copied out of its
   folder. In the first layout the file's date added follows, so a record's files sort by date.
4. **Save to**: a folder on this computer or on a saved file server (`DestinationPicker` in
   `LocationPicker.tsx`). The toolkit makes a new folder inside it, `Apricot files - <form> - <date>`, with
   " (2)" when that exists, so nothing already there is touched. "Next: check the files" runs the Check
   (below) with a progress bar.
5. **Start**: files, size, records, the new folder, three example paths, free space (not enough blocks
   Start), record IDs not found, names that had to change, and a note on sensitive files. Then
   "Download 3 files as a test" or "Download all N files".

The job page (`kinds.tsx`, kind `download`): Downloaded, There already, Not downloaded (with the reason),
Failed. Buttons "Open the folder" (this computer only) and "Download the list of files". Download jobs have
no "Run again" yet.

## 4. Names on Windows, Mac, Linux and file servers

One set of rules for every destination (`safePart`, `safeFile`, `dlPath` in `server/downloads.go`; the page's
preview copies it in `StepFolders.tsx`), so a folder copied between systems still works:

- Only letters and digits (any language, so "José" stays), spaces, and `- _ . ( )`. Apostrophes are dropped
  (`O'Neil` becomes `ONeil`), slashes become `-` (`12/11/2026` becomes `12-11-2026`), every other character
  becomes a space. Spaces and hyphens are collapsed. Dots, spaces and hyphens are trimmed from both ends: a
  leading dot hides a file on Mac and Linux, a leading hyphen reads as an option in a terminal, Windows drops
  trailing dots. Windows' reserved names (`CON`, `NUL`, `COM1`…) get `_` in front.
- Extensions keep only letters and digits after the dot.
- Folder names at most 60 characters, file names 120, the whole path under the new folder 200 (the file name
  is shortened first; the extension always stays).
- Two files that would get the same name in one folder, case ignored, get " (2)", " (3)".
- Not done: Unicode normalization (NFC). It needs `golang.org/x/text`; add it if Mac and Windows copies of one
  name ever differ in practice.
- `files.csv` (UTF-8 with a byte-order mark, so Excel opens it) has each file's record, form, parent, field,
  name in Apricot, where it was saved, size, date added and result.

## 5. How it runs

- **Check** (`POST /api/c/{cid}/downloads`, polled at `GET /api/downloads/{id}`): lists the chosen records
  500 at a time and writes every file's item to a plan file in the data folder (`download-plans/`), so a
  million files never sit in memory. Tier 2 records: by `filter[parent_id]` when 200 parents or fewer were
  chosen, otherwise the whole Tier 2 form, keeping records whose parent was chosen. A Tier 2 form picked on
  its own still goes under parent folders (the parents are looked up by ID); a missing parent becomes
  `No parent record (<ID>)`. Plans older than 12 hours are dropped, and all are removed at startup.
- **Start** (`POST /api/downloads/{id}/start`): the plan becomes a job, one item per file, run by the usual job
  loop: 4 at a time, retries, pause on an outage, resume after a stop.
- **Each file** streams to `<name>.part`, is checked against the listed size, renamed, and given its date added
  as its modified date. A file already at its path with the right size counts as "There already", so a resumed
  job downloads nothing twice. A 404 is "Not downloaded" (removed in Apricot since the Check). A failed write
  pauses the job (the folder is unreachable or full).
- **Destinations** (`server/files_write.go`): one `destination` for this computer and for SFTP or FTP
  servers (reconnecting once when the connection dropped). `checkWritable` writes and removes a test file
  before the Check lists anything.

## 6. Left out of the first version

Kept out to keep the steps short; each can be added without changing the others.

- A custom layout pattern, and an organization's own preset.
- Filtering by a field's value, and "files added between" (each file's own date).
- A spreadsheet in the attach tool's shape (to move files to another organization).
- Run again for only new or changed files, and SHA-256 sums in the list.
- Multi-file fields (see section 2).

## 7. Tests

- Go (`server/downloads_test.go`): a fake Apricot with a Tier 1 and a Tier 2 form. All records by record, with
  `files.csv` and file dates; a test of 2 then the rest, with a file removed after the Check and a rerun that
  finds every file there already; date ranges (the last day included), record IDs, the field layout, a Tier 2
  form alone, a multi-file field refused; an Image preview not saved; the name rules; a name clash; the SFTP
  writer against `pkg/sftp`'s in-memory server.
- Live, read-only: form 16 (Student Profile) with its Tier 2 forms, all records, to a scratch folder: 356 records,
  12 files, 7 downloaded and matching their listed sizes, 5 Image previews not saved.
- Not tested: FTP as a destination, Windows on a real machine, big jobs on the mock API.

## 8. Still to find out on the Sandbox (read-only)

1. Multi-file fields with files: does any address download them?
2. Image fields: is there any way to get the original of an image the API sends as a preview?
3. A file over 10 MB added in Apricot; rate limits at 4 and 8 downloads at a time.
4. Inactive and draft records: does the list show them?
5. Time zone of the date filters.
