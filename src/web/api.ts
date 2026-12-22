// Calls to the toolkit's local server. Never calls Apricot directly.
import type {
  AlphaCatalog, AlphaDefinition, AlphaFormRequest, AlphaFormResult, AlphaStep, FormDesign, FormDesignSummary, PenelopeDocStatus, PenelopeRecord, PenelopeRecordStatus, PenelopeStored, PenelopeTranslation,
  BrowseResult, CheckProblem, DownloadPlan, DownloadRequest, CheckSummary, Connection, FieldInfo, FileLocation, FileRef, FileServer, FormSummary,
  JobItemView, JobSetup, JobSpec, JobSummary, LoadMapping, LoadRequest, MatchBy, MatchResult, Place, RecordMatch, RowPreview, SheetInfo,
} from "../shared/types";

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const init: RequestInit = { method, headers: { "x-toolkit": "1" } };
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) {
    (init.headers as Record<string, string>)["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch {
    const where = /Mac/.test(navigator.userAgent) ? "from the Applications folder in your home folder" : "from your desktop or the Start menu";
    throw new Error(`The toolkit stopped. This happens when the toolkit window is closed. Open Apricot Admin Toolkit ${where}, then refresh this page.`);
  }
  const data = await res.json().catch(() => ({}));
  // The status goes with the error, so callers decide from it, never from the words.
  if (!res.ok) throw Object.assign(new Error((data as { error?: string }).error || `The request failed (error ${res.status}).`), { status: res.status });
  return data as T;
}

/** The HTTP status of a failed call, when the server answered. */
export const errorStatus = (e: unknown) => (e as { status?: number })?.status ?? 0;

export interface ServerInput {
  name?: string;
  settings: { protocol: string; host: string; port?: number; username: string; auth: "password" | "key" };
  credentials: { password?: string; privateKey?: string; passphrase?: string; clientId?: string; clientSecret?: string };
  hostKey?: string | null;
}

export const api = {
  app: () => call<{ name: string; version: string; platform: string; sharefile?: boolean }>("GET", "/api/app"),
  connections: () => call<Connection[]>("GET", "/api/connections"),
  addConnection: (input: { name: string; clientId: string; clientSecret: string }) =>
    call<Connection>("POST", "/api/connections", input),
  removeConnection: (id: string) => call<{ ok: true }>("DELETE", `/api/connections/${id}`),
  check: (cid: string) => call<{ ok: true; orgId: string | null }>("GET", `/api/c/${cid}/check`),
  forms: (cid: string) => call<FormSummary[]>("GET", `/api/c/${cid}/forms`),
  fields: (cid: string, formId: number) => call<FieldInfo[]>("GET", `/api/c/${cid}/forms/${formId}/fields`),
  match: (cid: string, body: { formId: number; fileFieldIds: number[]; matchBy: MatchBy; keys: string[][] }) =>
    call<MatchResult[]>("POST", `/api/c/${cid}/match`, body),
  record: (cid: string, recordId: number, formId: number, fileFieldIds: number[]) =>
    call<RecordMatch>("GET", `/api/c/${cid}/records/${recordId}?formId=${formId}&fileFieldIds=${fileFieldIds.join(",")}`),

  // Files
  places: () => call<Place[]>("GET", "/api/files/places"),
  browse: (dir: string, serverId?: string) => call<BrowseResult>("POST", "/api/files/browse", { dir, serverId }),
  startScan: (location: FileLocation) => call<{ id: string }>("POST", "/api/files/scan", { location }),
  scanStatus: (id: string) =>
    call<{ done: boolean; count: number; error?: string; files?: FileRef[]; truncated?: boolean }>("GET", `/api/files/scan/${id}`),
  stat: (paths: string[]) => call<(number | null)[]>("POST", "/api/files/stat", { paths }),
  stage: (stageId: string, file: File, path: string) => {
    const fd = new FormData();
    fd.append("file", file, file.name);
    fd.append("path", path);
    return call<{ ok: true }>("POST", `/api/files/stage/${stageId}`, fd);
  },

  // SFTP / FTP servers
  servers: () => call<FileServer[]>("GET", "/api/servers"),
  testServer: (input: ServerInput) => call<{ hostKey: string | null; home: string }>("POST", "/api/servers/test", input),
  addServer: (input: ServerInput) => call<FileServer>("POST", "/api/servers", input),
  removeServer: (id: string) => call<{ ok: true }>("DELETE", `/api/servers/${id}`),

  // Creating and updating records
  sections: (cid: string, formId: number) => call<{ id: number; name: string; order: number }[]>("GET", `/api/c/${cid}/forms/${formId}/sections`),
  programs: (cid: string, formId: number) => call<{ id: number; name: string }[]>("GET", `/api/c/${cid}/forms/${formId}/programs`),
  /** Sends a delimited file to the toolkit, which keeps its own copy. */
  sendSheet: async (file: File): Promise<SheetInfo> => {
    let res: Response;
    try {
      res = await fetch(`/api/sheets?name=${encodeURIComponent(file.name)}`, { method: "POST", headers: { "x-toolkit": "1" }, body: file });
    } catch {
      throw new Error("The toolkit stopped while the CSV file was being sent. Start the toolkit again, then select the CSV file again.");
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error((data as { error?: string }).error || `The CSV file couldn't be sent (error ${res.status}).`);
    return data as SheetInfo;
  },
  sheet: (id: string) => call<SheetInfo>("GET", `/api/sheets/${id}`),
  columnValues: (sheetId: string, column: number, separator?: string, emptyValues?: string[]) =>
    call<{ values: { value: string; rows: number }[]; distinct: number }>("POST", `/api/sheets/${sheetId}/values`, { column, separator, emptyValues }),
  preview: (cid: string, body: { formId: number; sheetId: string; mapping: LoadMapping; rows: number[] }) =>
    call<RowPreview[]>("POST", `/api/c/${cid}/load/preview`, body),
  startCheck: (
    cid: string,
    body: { formId: number; sheetId: string; mapping: LoadMapping; locations?: FileLocation[]; locationLabels?: string[]; fileLocations?: Record<string, number> },
  ) => call<CheckSummary>("POST", `/api/c/${cid}/load/check`, body),
  checkStatus: (id: string) => call<CheckSummary>("GET", `/api/checks/${id}`),
  checkProblems: (id: string, offset = 0, limit = 100, fieldId?: number) =>
    call<{ total: number; problems: CheckProblem[] }>("GET", `/api/checks/${id}/problems?offset=${offset}&limit=${limit}${fieldId !== undefined ? `&fieldId=${fieldId}` : ""}`),
  checkReport: (id: string) => call<{ url: string }>("POST", `/api/checks/${id}/report`, {}),
  startLoad: (cid: string, body: LoadRequest) => call<JobSummary>("POST", `/api/c/${cid}/load`, body),
  resultsFile: (runId: string) => call<{ url: string }>("POST", `/api/runs/${runId}/results`, {}),
  restoreFile: (runId: string) => call<{ url: string }>("POST", `/api/runs/${runId}/restore`, {}),

  // ALPHA: creating a form through the Form Designer's calls
  alphaCreateForm: (cid: string, body: AlphaFormRequest) => call<AlphaFormResult>("POST", `/api/c/${cid}/alpha/forms`, body),
  alphaDefinition: (cid: string, body: AlphaFormRequest) => call<AlphaDefinition>("POST", `/api/c/${cid}/alpha/forms/definition`, body),
  alphaFormFields: (cid: string, formId: number) => call<{ id: number; guid: string; label: string; type: number }[]>("GET", `/api/c/${cid}/alpha/forms/${formId}/fields`),
  alphaUsers: (cid: string) => call<{ id: number; name: string; username: string; type: string }[]>("GET", `/api/c/${cid}/alpha/users`),
  alphaPrograms: (cid: string) => call<{ id: number; name: string }[]>("GET", `/api/c/${cid}/alpha/programs`),
  alphaCatalog: () => call<AlphaCatalog>("GET", "/api/alpha/catalog"),
  alphaSaveCatalog: (c: AlphaCatalog) => call<AlphaCatalog>("PUT", "/api/alpha/catalog", c),
  alphaLearnCatalog: (base: string, cookie: string) => call<{ catalog: AlphaCatalog; steps: AlphaStep[] }>("POST", "/api/alpha/catalog/learn", { base, cookie }),
  alphaFind: (cid: string, guid: string) => call<{ formId: number; parentId: number; fieldIds: Record<string, number> | null }>("GET", `/api/c/${cid}/alpha/forms/find?guid=${encodeURIComponent(guid)}`),
  alphaExport: (cid: string, formId: number) => call<import("./pages/alpha/import").ExportedForm>("GET", `/api/c/${cid}/alpha/forms/${formId}/export`),
  // Forms designed in the toolkit
  designs: () => call<FormDesignSummary[]>("GET", "/api/alpha/designs"),
  design: (id: string) => call<FormDesign>("GET", `/api/alpha/designs/${id}`),
  addDesign: (connectionId: string, design: unknown) => call<FormDesign>("POST", "/api/alpha/designs", { connectionId, design }),
  saveDesign: (id: string, design: unknown) => call<FormDesign>("PUT", `/api/alpha/designs/${id}`, { design }),
  copyDesign: (id: string) => call<FormDesign>("POST", `/api/alpha/designs/${id}/copy`),
  removeDesign: (id: string) => call<{ ok: true }>("DELETE", `/api/alpha/designs/${id}`),
  designMade: (id: string, body: { connectionId: string; formId: number; formGuid: string }) => call<FormDesign>("POST", `/api/alpha/designs/${id}/made`, body),
  // ALPHA: Penelope to Apricot form migration
  penelopeSession: () => call<{ site: string; signedIn: boolean }>("GET", "/api/penelope/session"),
  penelopeSignIn: (site: string, cookie: string) => call<{ site: string; signedIn: boolean; documents: number }>("PUT", "/api/penelope/session", { site, cookie }),
  penelopeSignOut: () => call<{ ok: true }>("DELETE", "/api/penelope/session"),
  penelopeDocuments: () => call<PenelopeDocStatus[]>("GET", "/api/penelope/documents"),
  penelopeRead: (id: number) => call<PenelopeStored>("POST", `/api/penelope/documents/${id}/read`),
  penelopeStored: (site: string, id: number) => call<PenelopeStored>("GET", `/api/penelope/documents/${id}?site=${encodeURIComponent(site)}`),
  penelopeSaveTranslation: (site: string, id: number, translation: Omit<PenelopeTranslation, "translatedAt">) =>
    call<PenelopeStored>("PUT", `/api/penelope/documents/${id}/translation`, { site, translation }),
  penelopeDesignSource: (designId: string) => call<{ site: string; docId: number }>("GET", `/api/penelope/designs/${designId}`),
  penelopeRecords: (site: string, connectionId: string) => call<PenelopeRecordStatus[]>("GET", `/api/penelope/records?site=${encodeURIComponent(site)}&connectionId=${encodeURIComponent(connectionId)}`),
  penelopeReadRecord: (name: string) => call<PenelopeRecord>("POST", `/api/penelope/records/${encodeURIComponent(name)}/read`),
  penelopeSetRecord: (name: string, body: { site: string; connectionId: string; designId?: string; formId?: number }) =>
    call<PenelopeRecordStatus[]>("PUT", `/api/penelope/records/${encodeURIComponent(name)}`, body),

  // Downloading files from records
  downloadCheck: (cid: string, body: DownloadRequest) => call<{ id: string }>("POST", `/api/c/${cid}/downloads`, body),
  downloadPlan: (id: string) => call<DownloadPlan>("GET", `/api/downloads/${id}`),
  /** types: the kinds of files to download (DownloadType.key); left out: all. */
  downloadStart: (id: string, limit?: number, types?: string[]) => call<JobSummary>("POST", `/api/downloads/${id}/start`, { limit, types }),
  openFolder: (runId: string) => call<{ ok: true }>("POST", `/api/runs/${runId}/open-folder`, {}),

  // Runs
  runs: () => call<JobSummary[]>("GET", "/api/runs"),
  run: (id: string) => call<JobSummary>("GET", `/api/runs/${id}`),
  runSetup: (id: string) => call<JobSetup>("GET", `/api/runs/${id}/setup`),
  createRun: (spec: JobSpec) => call<JobSummary>("POST", "/api/runs", spec),
  startRun: (id: string, limit?: number) => call<JobSummary>("POST", `/api/runs/${id}/start`, { limit }),
  pauseRun: (id: string) => call<JobSummary>("POST", `/api/runs/${id}/pause`, {}),
  retryRun: (id: string) => call<JobSummary>("POST", `/api/runs/${id}/retry`, {}),
  deleteRun: (id: string) => call<{ ok: true }>("DELETE", `/api/runs/${id}`),
  runItems: (id: string, filter: string, offset = 0, limit = 100, opts: { sort?: string; dir?: string; q?: string } = {}) =>
    call<{ total: number; items: JobItemView[] }>(
      "GET",
      `/api/runs/${id}/items?filter=${filter}&offset=${offset}&limit=${limit}&sort=${opts.sort ?? ""}&dir=${opts.dir ?? ""}&q=${encodeURIComponent(opts.q ?? "")}`,
    ),
};

/** List every file in a location, reporting progress while the local server walks the folders. */
export async function scanFiles(location: FileLocation, onProgress: (n: number) => void): Promise<{ files: FileRef[]; truncated: boolean }> {
  const { id } = await api.startScan(location);
  for (let wait = 200; ; wait = Math.min(1000, wait + 200)) {
    await new Promise((r) => setTimeout(r, wait));
    const s = await api.scanStatus(id);
    onProgress(s.count);
    if (s.done) {
      if (s.error) throw new Error(s.error);
      return { files: s.files ?? [], truncated: !!s.truncated };
    }
  }
}

/** Opens a one-time download link from the toolkit. The file streams to disk without passing through this page. */
export function downloadFrom(url: string) {
  const a = document.createElement("a");
  a.href = url;
  a.download = "";
  document.body.appendChild(a);
  a.click();
  a.remove();
}
