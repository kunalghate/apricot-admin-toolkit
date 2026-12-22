// What a job page says and shows for each kind of job. Add a new kind of job here: the page itself
// (JobPage.tsx) stays the same.
import type { ReactNode } from "react";
import { CircleAlert, FilePen, FilePlus2, FolderOpen, HardDriveDownload, ListChecks, Undo2, Upload } from "lucide-react";
import { api } from "../../api";
import { Badge, formatBytes, plural } from "../../components/ui";
import type { Column } from "../../components/DataTable";
import { downloadCsv } from "../../lib/sheets";
import { problemsOf, when } from "./status";
import type { ItemStatus, JobItemView, JobSummary } from "../../../shared/types";

export interface KindView {
  /** What one item of the job is: "file" or "row". */
  unit: string;
  /** The job, in a button: "Cancel job". */
  jobWord: string;
  perMinute: string;
  icon: ReactNode;
  problems: number;
  readyTitle: string;
  runningTitle: string;
  doneTitle: string;
  trialTitle: (done: number) => string;
  subtitle: string;
  counts: ReactNode;
  /** After a stop: why nothing is done twice. */
  noRepeat: string;
  continueTrial: (remaining: number) => string;
  trialNote: string;
  removeDialog: (done: boolean) => { title: string; body: string; confirmLabel: string };
  downloads: { id: string; label: string; icon?: ReactNode; get: (id: string, run: JobSummary) => Promise<{ url: string } | void> }[];
  searchPlaceholder: string;
  columns: (c: Record<ItemStatus, number>, remaining: number) => Column<JobItemView>[];
}

export function kindView(run: JobSummary, items: JobItemView[]): KindView {
  return run.kind === "load" ? recordsView(run) : run.kind === "download" ? downloadView(run) : attachView(run, items);
}

const time = (r: JobItemView) => <span className="text-xs text-stone-500 whitespace-nowrap">{r.result ? new Date(r.result.at).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" }) : ""}</span>;

// ── Attach files ─────────────────────────────────────────────────────────────

function attachView(run: JobSummary, items: JobItemView[]): KindView {
  const c = run.counts;
  const problems = problemsOf(run);
  const attached = c.verified + c.already;
  return {
    unit: "file",
    jobWord: "job",
    perMinute: "files",
    icon: <Upload className="size-6" />,
    problems,
    readyTitle: `Ready to attach ${plural(run.total, "file")}`,
    runningTitle: "Attaching files",
    doneTitle: problems
      ? `${attached.toLocaleString()} attached · ${plural(problems, "file")} with problems`
      : run.total === 1 ? "The file is attached and verified" : `All ${attached.toLocaleString()} files are attached and verified`,
    trialTitle: (done) => `Test done: ${plural(done, "file")} uploaded. Check them in Apricot.`,
    subtitle: `${run.formName} · ${run.connectionName} · from ${run.locationLabel}${run.replaceExisting ? " · replaces files on records" : ""}`,
    counts: (
      <>
        <span className="text-lime-800">✓ {c.verified.toLocaleString()} attached</span>
        {c.already > 0 && <span className="text-lime-800">{c.already.toLocaleString()} attached before</span>}
        {c.skipped > 0 && <span className="text-stone-500">{c.skipped.toLocaleString()} not uploaded</span>}
        {c.not_verified > 0 && <span className="text-amber-700">? {c.not_verified.toLocaleString()} not verified</span>}
        {c.failed > 0 && <span className="text-red-700">✕ {c.failed.toLocaleString()} failed</span>}
      </>
    ),
    noRepeat: "No file is uploaded twice.",
    continueTrial: (n) => `Upload the other ${plural(n, "file")}`,
    trialNote: "Open these records in Apricot and check the files. If they look right, upload the rest.",
    removeDialog: (done) =>
      done
        ? { title: "Remove this job from the list?", body: "The attached files stay on their records. The job and its report will no longer be available here.", confirmLabel: "Remove from list" }
        : {
            title: "Cancel this job?",
            body: `${attached === 0 ? "No files have been uploaded yet." : attached === 1 ? "The 1 file already attached stays on its record." : `The ${attached.toLocaleString()} files already attached stay on their records.`} The other files won't be uploaded.`,
            confirmLabel: "Cancel job",
          },
    downloads: [{ id: "report", label: "Download report", get: (id, r) => attachReport(id, r) }],
    searchPlaceholder: "Search: file, record or message",
    columns: (c, remaining) => [
      ...(items.some((i) => i.sheetRow) ? [{ id: "row", header: "Row", sortable: true, width: "4.5rem", cell: (r: JobItemView) => <span className="tabular-nums text-stone-500">{r.sheetRow}</span> }] : []),
      { id: "file", header: "File", sortable: true, cell: (r) => <span className="break-all" title={r.path}>{r.name}</span> },
      { id: "record", header: "Record", sortable: true, cell: (r) => <span>{r.recordLabel} <span className="text-stone-400 font-mono text-xs">{r.recordId}</span></span> },
      { id: "field", header: "Field", cell: (r) => <span className="text-stone-600">{r.fieldLabel}</span> },
      {
        id: "status",
        header: "Status",
        sortable: true,
        width: "10rem",
        cell: (r) => <AttachStatus status={r.result?.status} />,
        filter: {
          label: "Files",
          options: [
            { value: "problems", label: `With problems (${problems.toLocaleString()})` },
            { value: "done", label: `Attached (${(c.verified + c.already).toLocaleString()})` },
            { value: "skipped", label: `Skipped (${c.skipped.toLocaleString()})` },
            { value: "pending", label: `Not started (${remaining.toLocaleString()})` },
          ],
        },
      },
      { id: "details", header: "Details", cell: (r) => <span className="text-xs text-stone-600">{r.result?.message ?? (r.result?.file ? `The record shows "${r.result.file.filename}"` : "")}</span> },
      { id: "time", header: "Time", sortable: true, width: "9rem", cell: time },
    ],
  };
}

function AttachStatus({ status: s }: { status?: string }) {
  return s === "verified" ? <Badge tone="green">Attached</Badge>
    : s === "already" ? <Badge tone="green">Already there</Badge>
    : s === "skipped" ? <Badge>Skipped</Badge>
    : s === "not_verified" ? <Badge tone="amber">Not verified</Badge>
    : s === "failed" ? <Badge tone="red"><CircleAlert className="size-3" /> Failed</Badge>
    : <Badge>Not started</Badge>;
}

/** The report of an attach job, made in the page as a CSV file. */
async function attachReport(id: string, run: JobSummary) {
  const all = await api.runItems(id, "all", 0, run.total);
  const sheetRows = all.items.some((i) => i.sheetRow);
  const label: Record<ItemStatus, string> = { verified: "Attached and verified", already: "Already there", skipped: "Skipped", not_verified: "Not verified", failed: "Failed", created: "Created", files_missing: "Created, files missing", check: "Check in Apricot", updated: "Updated", unchanged: "No change" };
  const stamp = new Date().toISOString().slice(0, 16).replace("T", " ").replace(":", "-");
  downloadCsv(
    `Upload report - ${run.formName} - ${stamp}.csv`,
    [...(sheetRows ? ["Spreadsheet row"] : []), "File", "Path", "Field", "Record ID", "Record", "Result", "Details", "Date and time"],
    all.items.map((i) => [
      ...(sheetRows ? [i.sheetRow ?? null] : []),
      i.name,
      i.path,
      i.fieldLabel,
      i.recordId,
      i.recordLabel,
      i.result ? label[i.result.status] : "Not uploaded yet",
      i.result?.message ?? (i.result?.file ? `The record shows "${i.result.file.filename}"` : ""),
      i.result ? when(i.result.at) : "",
    ]),
  );
}

// ── Download files ───────────────────────────────────────────────────────────

const LAYOUT_WORDS = { record: "a folder for each record", field: "a folder for each file field", flat: "all in one folder" } as const;

function downloadView(run: JobSummary): KindView {
  const c = run.counts;
  const problems = problemsOf(run);
  const saved = c.verified + c.already;
  const d = run.download;
  return {
    unit: "file",
    jobWord: "job",
    perMinute: "files",
    icon: <HardDriveDownload className="size-6" />,
    problems,
    readyTitle: `Ready to download ${plural(run.total, "file")}`,
    runningTitle: "Downloading files",
    doneTitle: problems
      ? `${saved.toLocaleString()} downloaded · ${plural(problems, "file")} with problems`
      : c.skipped > 0
        ? `${saved.toLocaleString()} downloaded · ${c.skipped.toLocaleString()} not downloaded`
        : run.total === 1 ? "The file is downloaded" : `All ${saved.toLocaleString()} files are downloaded`,
    trialTitle: (done) => `Test done: ${plural(done, "file")} downloaded. Open the folder and check them.`,
    subtitle: [run.formName, d?.records, d?.types?.length ? `only ${d.types.join(", ")}` : "", d && `${LAYOUT_WORDS[d.layout]}`, `to ${d?.folder || run.locationLabel}`].filter(Boolean).join(" · "),
    counts: (
      <>
        <span className="text-lime-800">✓ {c.verified.toLocaleString()} downloaded</span>
        {c.already > 0 && <span className="text-lime-800">{c.already.toLocaleString()} there already</span>}
        {c.skipped > 0 && <span className="text-stone-500">{c.skipped.toLocaleString()} not downloaded</span>}
        {c.failed > 0 && <span className="text-red-700">✕ {c.failed.toLocaleString()} failed</span>}
      </>
    ),
    noRepeat: "Files already saved aren't downloaded again.",
    continueTrial: (n) => `Download the other ${plural(n, "file")}`,
    trialNote: "Open the folder and check the files and their names. If they look right, download the rest.",
    removeDialog: (done) =>
      done
        ? { title: "Remove this job from the list?", body: "The downloaded files stay in their folder. Nothing changes in Apricot.", confirmLabel: "Remove from list" }
        : {
            title: "Cancel this job?",
            body: `${saved === 0 ? "No files have been downloaded yet." : `The ${plural(saved, "file")} already downloaded stay in the folder.`} The other files won't be downloaded.`,
            confirmLabel: "Cancel job",
          },
    downloads: [
      ...(d?.local ? [{ id: "open", label: "Open the folder", icon: <FolderOpen className="size-4" />, get: async (id: string) => void (await api.openFolder(id)) }] : []),
      { id: "list", label: "Download the list of files", icon: <ListChecks className="size-4" />, get: (id, r) => downloadList(id, r) },
    ],
    searchPlaceholder: "Search: file, record or message",
    columns: (c, remaining) => [
      { id: "file", header: "File", sortable: true, cell: (r) => <span className="[overflow-wrap:anywhere]" title={r.path}>{r.name}</span> },
      {
        id: "record",
        header: "Record",
        sortable: true,
        cell: (r) => (
          <span>
            {r.recordLabel} <span className="text-stone-400 font-mono text-xs">{r.recordId}</span>
            {r.dl?.parentId ? <span className="block text-xs text-stone-500">{r.dl.form} under {r.dl.parentLabel || r.dl.parentId}</span> : null}
          </span>
        ),
      },
      { id: "field", header: "Field", cell: (r) => <span className="text-stone-600">{r.fieldLabel}</span> },
      { id: "size", header: "Size", width: "6rem", cell: (r) => <span className="text-xs text-stone-500 tabular-nums whitespace-nowrap">{r.size != null ? formatBytes(r.size) : ""}</span> },
      {
        id: "status",
        header: "Status",
        sortable: true,
        width: "10rem",
        cell: (r) => <DownloadStatus status={r.result?.status} />,
        filter: {
          label: "Files",
          options: [
            { value: "problems", label: `With problems (${problems.toLocaleString()})` },
            { value: "done", label: `Downloaded (${(c.verified + c.already).toLocaleString()})` },
            { value: "skipped", label: `Not downloaded (${c.skipped.toLocaleString()})` },
            { value: "pending", label: `Not started (${remaining.toLocaleString()})` },
          ],
        },
      },
      {
        id: "details",
        header: "Details",
        cell: (r) => <span className="text-xs text-stone-600 [overflow-wrap:anywhere]">{r.result?.message || (r.result ? `Saved as ${r.path}` : "")}</span>,
      },
      { id: "time", header: "Time", sortable: true, width: "9rem", cell: time },
    ],
  };
}

function DownloadStatus({ status: s }: { status?: string }) {
  return s === "verified" ? <Badge tone="green">Downloaded</Badge>
    : s === "already" ? <Badge tone="green">There already</Badge>
    : s === "skipped" ? <Badge>Not downloaded</Badge>
    : s === "failed" ? <Badge tone="red"><CircleAlert className="size-3" /> Failed</Badge>
    : <Badge>Not started</Badge>;
}

/** The list of a download job's files, made in the page as a CSV file. The same list is saved in the folder as files.csv. */
async function downloadList(id: string, run: JobSummary) {
  const all = await api.runItems(id, "all", 0, run.total);
  const label: Partial<Record<ItemStatus, string>> = { verified: "Downloaded", already: "There already", skipped: "Not downloaded", failed: "Failed" };
  const stamp = new Date().toISOString().slice(0, 16).replace("T", " ").replace(":", "-");
  downloadCsv(
    `Downloaded files - ${run.formName} - ${stamp}.csv`,
    ["Record ID", "Record name", "Form", "Parent record ID", "Parent record name", "Field", "File name", "Saved as", "Size (bytes)", "Added to Apricot", "Result", "Details"],
    all.items.map((i) => [
      i.recordId,
      i.recordLabel,
      i.dl?.form ?? run.formName,
      i.dl?.parentId ?? null,
      i.dl?.parentLabel ?? null,
      i.fieldLabel,
      i.name,
      i.path,
      i.size,
      i.dl?.added ?? "",
      i.result ? (label[i.result.status] ?? i.result.status) : "Not downloaded yet",
      i.result?.message ?? "",
    ]),
  );
}

// ── Create or update records ─────────────────────────────────────────────────

function recordsView(run: JobSummary): KindView {
  const c = run.counts;
  const update = run.mode === "update";
  const problems = problemsOf(run);
  const changed = update ? c.updated : c.created;
  const verb = update ? "update" : "create";
  const past = update ? "updated" : "created";
  return {
    unit: "row",
    jobWord: "job",
    perMinute: "records",
    icon: update ? <FilePen className="size-6" /> : <FilePlus2 className="size-6" />,
    problems,
    readyTitle: `Ready to ${verb} ${plural(run.total, "record")}`,
    runningTitle: update ? "Updating records" : "Creating records",
    doneTitle: problems ? `${changed.toLocaleString()} ${past} · ${plural(problems, "row")} with problems` : run.total === 1 ? "The record is done" : `All ${run.total.toLocaleString()} rows are done`,
    trialTitle: (done) => `Test done: ${plural(done, "record")} ${past}. Check them in Apricot.`,
    subtitle: `${update ? "Updating records" : "New records"} on ${run.formName} · ${run.connectionName} · from ${run.locationLabel}`,
    counts: (
      <>
        <span className="text-lime-800">✓ {changed.toLocaleString()} {past}</span>
        {c.unchanged > 0 && <span className="text-stone-500">{c.unchanged.toLocaleString()} with no change</span>}
        {c.already > 0 && <span className="text-stone-500">{c.already.toLocaleString()} already in Apricot</span>}
        {c.files_missing > 0 && <span className="text-amber-700">{c.files_missing.toLocaleString()} {past}, files missing</span>}
        {c.check > 0 && <span className="text-amber-700">{c.check.toLocaleString()} to check in Apricot</span>}
        {c.failed > 0 && <span className="text-red-700">✕ {c.failed.toLocaleString()} not {past}</span>}
      </>
    ),
    noRepeat: update ? "" : "Rows that were being created when it stopped are found in Apricot first, so no record is created twice.",
    continueTrial: (n) => `${update ? "Update" : "Create"} the other ${plural(n, "record")}`,
    trialNote: `Open these records in Apricot and check them. If they look right, ${verb} the rest.`,
    removeDialog: (done) => ({
      title: done ? "Remove this job from the list?" : "Cancel this job?",
      body:
        (done
          ? `The records stay as they are in Apricot. The toolkit's copy of the CSV file, the results${update ? " and the old values" : ""} are deleted.`
          : `${changed === 0 ? `No record has been ${past} yet.` : `The ${plural(changed, "record")} already ${past} stay as they are.`} The other rows won't be ${past}.`) +
        (update ? " Download the old values first if you may want to undo the changes." : ""),
      confirmLabel: done ? "Remove from list" : "Cancel job",
    }),
    downloads: [
      { id: "results", label: "Download the CSV file with results", get: (id) => api.resultsFile(id) },
      ...(update ? [{ id: "restore", label: "Download the old values", icon: <Undo2 className="size-4" />, get: (id: string) => api.restoreFile(id) }] : []),
    ],
    searchPlaceholder: "Search: row, record ID or message",
    columns: (c, remaining) => [
      { id: "row", header: "Row", sortable: true, width: "5rem", cell: (r) => <span className="tabular-nums text-stone-500">{r.sheetRow}</span> },
      { id: "record", header: "Record ID", sortable: true, width: "8rem", cell: (r) => (r.result?.recordId ? <span className="font-mono">{r.result.recordId}</span> : <span className="text-stone-300">None</span>) },
      {
        id: "status",
        header: "Status",
        sortable: true,
        width: "11rem",
        cell: (r) => <RecordStatus status={r.result?.status} update={update} />,
        filter: {
          label: "Rows",
          options: [
            { value: "problems", label: `With problems (${problems.toLocaleString()})` },
            { value: "done", label: `${update ? "Updated or no change" : "Created"} (${(update ? c.updated + c.unchanged : c.created).toLocaleString()})` },
            ...(update ? [] : [{ value: "skipped", label: `Already in Apricot (${(c.already + c.skipped).toLocaleString()})` }]),
            { value: "pending", label: `Not started (${remaining.toLocaleString()})` },
          ],
        },
      },
      { id: "details", header: "Details", cell: (r) => <span className="text-stone-600">{r.result?.message ?? ""}</span> },
      { id: "time", header: "Time", sortable: true, width: "9rem", cell: time },
    ],
  };
}

function RecordStatus({ status: s, update }: { status?: string; update: boolean }) {
  return s === "created" ? <Badge tone="green">Created</Badge>
    : s === "updated" ? <Badge tone="green">Updated</Badge>
    : s === "unchanged" ? <Badge>No change</Badge>
    : s === "already" ? <Badge>Already in Apricot</Badge>
    : s === "files_missing" ? <Badge tone="amber">Files missing</Badge>
    : s === "check" ? <Badge tone="amber">Check in Apricot</Badge>
    : s === "failed" ? <Badge tone="red"><CircleAlert className="size-3" /> Not {update ? "updated" : "created"}</Badge>
    : <Badge>Not started</Badge>;
}
