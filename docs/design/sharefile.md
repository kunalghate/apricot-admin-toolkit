# Saving downloads to ShareFile

Status: built from ShareFile's documentation on 17 Dec 2026, before anyone had a ShareFile account to try it
on. It's hidden until it works on a real account: start the toolkit with `APRICOT_TOOLKIT_SHAREFILE=1` to see it.

## What it is

ShareFile (Progress Software) is a fourth kind of saved file server, next to SFTP, FTPS and FTP. In Download
files, Save to → File server → Add a file server → Type: ShareFile. Saved servers, the folder browser, the
Check and the job are the same as for the other file servers. The code is in `server/files_sharefile.go`.
It implements `remote` (browse, read) and `writer` (save).

Users are Bonterra staff for now, not customers. Each person requests their own ShareFile API key.

## How it works

- **Sign-in:** the OAuth2 password grant (`POST https://<account>.sharefile.com/oauth/token`, `grant_type=password`)
  with the user's email address, password, client ID and client secret. All four are kept in the OS
  credential store. When the sign-in runs out (401), the toolkit signs in again and tries once more.
- **API:** `https://<subdomain>.<apicp>/sf/v3`, from the token's answer.
- **Folders:** ShareFile finds items by ID. The browser shows two top folders, "Personal Folders" (`Items(home)`)
  and "Shared Folders" (`Items(allshared)`). Paths are walked by listing children
  (`Items(id)/Children`, following `odata.nextLink`). Listings are remembered for 10 minutes per saved server,
  so a job lists each folder about once. Folders are made with `POST Items(parent)/Folder?overwrite=false`, one
  at a time.
- **Saving:** a file is kept in a temporary file in the data folder (`sharefile-staging/`) until it's
  complete. Then it's sent with `Upload2` (method `standard`, `Raw: true`, `Overwrite: true`,
  `Notify: false`, `ClientCreatedDate`/`ClientModifiedDate` = date added in Apricot), followed by one POST of
  the bytes to the `ChunkUri`. Apricot's files are at most 10 MB, so one request per file is enough.
- **Already there:** the same name and size in the folder's listing, as for the other places.
- **Never deletes** anything in ShareFile. `remove` only drops temporary files.
- **Check:** no test file (it would stay in the folder's history and recycle bin). The Check refuses the
  top folders. A folder without permission shows up on the job's first file, which pauses the job.
- Busy answers (429, 502–504) wait and try again, up to 5 times (Retry-After or 1, 2, 4, 8, 16 s).
- "Open folder" isn't offered: the folder is in ShareFile, not on this computer.

## Not verified: check these on a real account

1. **Sign-in.** Does the password grant work for the account? If the company signs in through single sign-on,
   it probably won't. Then build the browser sign-in: authorize at
   `https://secure.sharefile.com/oauth/authorize`, with a redirect registered with the API key. The docs say the
   redirect must be HTTPS; check whether `http://localhost:4317/...` is accepted.
2. **API address.** Is `apicp` in the token's answer `sf-api.com`, so the API is at `<subdomain>.sf-api.com`?
3. **Top folders.** Do `Items(home)` and `Items(allshared)` work as IDs in `Children` and `Folder`, and do
   the names match what people see on ShareFile's web site?
4. **Item types.** Do listings carry `odata.type` ending `.Folder` or `.File`, and `FileSizeBytes`?
5. **Folder clash.** What does a folder that's already there return? The toolkit lists the folder again either
   way.
6. **Upload.** Does `Upload2` accept a JSON body with these keys, including `Notify`? Is the chunk's answer
   `OK`? Does the file's date show as `ClientModifiedDate`? Does `Overwrite: true` replace the file or add a
   version?
7. **Notifications.** No emails go out for each file.
8. **Limits.** How do the busy answers look during a job of a few thousand files?

For a test run against the fake ShareFile, `APRICOT_SHAREFILE_BASE=http://127.0.0.1:<port>` sends the sign-in to
`<base>/oauth/token` and the API to `<base>/sf/v3`. The Go tests use a fake built from the docs
(`server/files_sharefile_test.go`).

## Left for later

- Attach files from ShareFile. `read` (via `Items(id)/Download`, which redirects) and listing are already
  there, so a saved ShareFile server works as a place to attach files from. It hasn't been tried, even against
  the fake, through the Attach screens.
- The browser sign-in (see 1).
- Uploads in parts (`streamed`/`threaded`) for files over Apricot's 10 MB limit: not needed while Apricot is
  the source.
