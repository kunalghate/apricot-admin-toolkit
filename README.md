# Apricot Admin Toolkit

> [!IMPORTANT]
> Apricot Admin Toolkit is a community tool. Bonterra does not make, endorse or support it, so please don't
> contact Bonterra support about it. For questions or problems,
> [open an issue](https://github.com/kunalghate/apricot-admin-toolkit/issues).

Do admin work in Apricot that the Apricot screens can't do, or can only do one record at a time.
The toolkit runs on your own computer and opens in your web browser.

**[Install and update →](INSTALL.md)** · **[Release notes →](release-notes/)**

## What it can do

- **Attach files to records in bulk, thousands at a time.** The toolkit matches each file to the right
  Apricot record, shows you what will happen, uploads the files, and verifies every one landed.
  - Usually with a mapping CSV: one row per file, saying which record it goes on (by record ID, or by
    fields such as last name + date of birth). Several file columns can fill several file fields.
    Without a mapping CSV, the file names can say the record.
  - Files can be on this computer, a network drive, a synced SharePoint or OneDrive folder, in a zip
    file, on an SFTP/FTP server, or behind web links in the mapping CSV.

- **Create or update records from a CSV file.** Load historical data into an Apricot form: new records,
  or changes to existing records by record ID.
  - Match columns to fields, and file values to the options of choice fields. Every row is checked before
    anything changes in Apricot.
  - Files named in the CSV file are attached to each new record.
  - Updates keep the old values, so the changes can be undone.
- **Reuse a job's setup.** Run a job again with a new file, or copy its choices and change them.
- **Forms (Alpha).** Design a form on a canvas, with fields side by side, sections, all of
  Apricot's field settings and form logic rules, and create it in your organization. Preview shows the form as people
  will fill it in, with its rules working. Your forms are saved in the toolkit as you
  work, so you can come back to one, copy it as the start of a new form, or create it again. There's no
  Apricot API for this, so it uses the Form Designer's own calls and can stop working when Apricot changes.
  Try it in a test organization first.

- **Penelope to Apricot form migration (Alpha).** Rebuild Penelope documents, custom ones included, as
  Apricot forms. The toolkit reads the document templates with your signed-in Penelope session (it never
  changes anything in Penelope), and each form opens on the Forms canvas to check before you create it.

- **Build forms with Claude.** The [Apricot form builder](plugins/apricot-form-builder/README.md) is a
  Claude skill: give Claude a screenshot of a form in another system, or describe the form, and it makes
  the Apricot form (Tier 1 and Tier 2), with an editor page to change it and a script you paste into
  Apricot. Its design files open in the toolkit's Forms page too.

More tools are on the way.

## Big jobs

Jobs run inside the toolkit, not the browser page, so you can close the page while thousands of files or
rows go up. Keep the toolkit window open (you can minimize it). While a job runs:

- your computer doesn't go to sleep;
- every finished file or row is saved straight away. If the toolkit or computer restarts, open **Jobs** and
  select **Continue**: it carries on where it stopped and never uploads a file or creates a record twice;
- if Apricot or the file server stops responding, the job pauses and tries again by itself.

Each job has a downloadable report. With a mapping CSV, the Check step can also give back the
customer's own CSV with a status on every row, so problems can be fixed and the job run again.

## Good to know

- Files can be up to **10 MB** each. That's the Apricot API's limit.
- Each Apricot organization decides which file types it accepts. If Apricot rejects a type, the toolkit
  tells you.
- The Apricot API can't delete attachments or bring back a file once it's replaced, so the toolkit skips
  records that already have a file unless you choose otherwise.
- The Apricot API can't delete records either. When creating records, create 3 as a test first.
- Your data goes directly from your computer to Apricot. Nothing passes through any other server.
- Apricot secrets and SFTP/FTP passwords are kept in your computer's secure credential store.
- To use files in SharePoint, open the library in your browser and click **Sync**. It then appears as a
  folder the toolkit can read.

## Support

Bonterra does not support this toolkit. For help:

- **Questions, problems and ideas:** [open an issue](https://github.com/kunalghate/apricot-admin-toolkit/issues).
- **Problems with Apricot itself** (not this toolkit): contact Bonterra support as usual.
- **Before a big job,** try it in a test organization if you have one, and use the option to do 3 as a test first.

## Disclaimer

The toolkit is provided as is, without warranty of any kind (see the [license](LICENSE)). You use it at your own risk and are responsible
for the changes it makes in your Apricot organization. It uses the Apricot API with your organization's own
credentials, so your organization's agreement with Bonterra applies.

## Trademarks

Bonterra and Apricot are trademarks of Bonterra. Their names and logos are used only to identify the product
this toolkit works with. This does not mean Bonterra is affiliated with, endorses or supports this project.

## License

Apache License 2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).

---

## For developers

- **`server/`**: the local server, in [Go](https://go.dev). It talks to the Bonterra v1 Apricot API,
  reads files (folders, zip, SFTP/FTP, web links), runs uploads, and serves the screens. Users download
  only this one small program.
- **`src/web/`**: the screens, in React, TypeScript and Tailwind. [Bun](https://bun.com) builds them, and
  they are packed inside the Go program. The screens talk only to the local server.
- On-screen wording follows [docs/writing-style.md](docs/writing-style.md).

You need Bun and Go. Both install into your home folder without admin rights.

```sh
bun install
bun run dev         # http://localhost:4317: screens with live reload; the Go server restarts on changes
bun run typecheck   # TypeScript + go vet
bun run test        # TypeScript tests + Go tests
bun run build       # programs in dist/, and the release downloads in dist/out/
```

Testing big uploads without a real organization:

```sh
bun tests/mock-apricot.ts                                   # a stand-in Apricot API on :4999
bun scripts/make-test-data.ts --mock --count 5000 --out ~/Desktop/toolkit-test
bun run build --current
APRICOT_API_BASE=http://127.0.0.1:4999 APRICOT_TOOLKIT_DATA=/tmp/tk APRICOT_TOOLKIT_PORT=4321 ./dist/apricot-toolkit-macos-arm64
```

`scripts/make-test-data.ts --form <id>` creates test records on a real test form (credentials from
`.env.local`) and matching files and spreadsheets.

### Releasing a new version

1. Bump `version` in `package.json` and add `release-notes/vX.Y.Z.md` (plus a row in
   `release-notes/README.md`).
2. `bun run build`. It builds all three programs and the downloads the install scripts expect, in `dist/out/`.
3. `gh release create vX.Y.Z dist/out/* --target main --title "Apricot Admin Toolkit X.Y.Z" --notes-file release-notes/vX.Y.Z.md`

The install scripts always download the newest release.
