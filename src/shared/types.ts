// Types shared by the local server and the web page.


export interface Connection {
  id: string;
  name: string;
  orgId: string | null;
  userLabel: string | null;
  clientIdHint: string; // last 4 characters only, for display
  createdAt: string;
}

export interface FormSummary {
  id: number;
  name: string;
  /** 0 for Tier 1 forms, otherwise the ID of the parent (Tier 1) form. */
  parentFormId: number;
}

export interface FieldInfo {
  id: number;
  label: string;
  typeId: number;
  required: boolean;
  active: boolean;
  hidden: boolean;
  readonly: boolean;
  sectionId: number | null;
  order: number;
  /** Apricot checks for duplicate records on these fields (all of them together). */
  duplicateCheck: boolean;
  /** Field Level Access: our API user can't read the value back. */
  secure: boolean;
  /** Choices of dropdown, radio, checkbox and multi-select fields, in form order. */
  options: { id: number; value: string }[];
  /** Field settings from Apricot that matter for values, e.g. char_limit, phone_type, require_city. */
  props: Record<string, string>;
  /** What the field takes when records are created or updated (worked out by the server). */
  kind?: FieldKind;
  /** Name and address fields: the parts, e.g. first/middle/last. */
  parts?: string[];
  /** Why the toolkit can't fill this field. */
  cantFill?: "apricot" | "api" | "unsupported" | "locked" | "hidden" | "inactive";
}

export type FieldKind =
  | "text" | "longtext" | "name" | "number" | "date" | "time" | "email" | "phone" | "url" | "ssn" | "zip" | "state"
  | "address" | "choice" | "multi" | "file";

export interface FormDetail {
  form: FormSummary;
  fields: FieldInfo[];
}

export interface AttachedFile {
  filename: string;
  size: number | null;
}

export interface RecordMatch {
  id: number;
  label: string;
  /** What's currently in each requested file field, keyed by field ID. */
  files: Record<string, AttachedFile | null>;
}

export type MatchResult =
  | { key: string; status: "found"; record: RecordMatch }
  | { key: string; status: "not_found" }
  | { key: string; status: "multiple"; records: RecordMatch[] }
  | { key: string; status: "error"; message: string };

/** How records are identified: by Apricot record ID, or by one or more field values (a composite key). */
export type MatchBy =
  | { kind: "record_id" }
  | { kind: "fields"; keys: { key: string; kind: "text" | "date" }[] };

// ── Where files come from ────────────────────────────────────────────────────

/** A file found in a location. `path` is relative to the location's root ("/" separators), or absolute / a URL. */
export interface FileRef {
  path: string;
  name: string;
  size: number | null;
}

/** "sharefile": Progress ShareFile, through its web API (shown only when APRICOT_TOOLKIT_SHAREFILE=1). */
export type ServerProtocol = "sftp" | "ftp" | "ftps" | "sharefile";

/** A saved file server (SFTP, FTP or ShareFile). The password, key or API key lives in the OS credential store. */
export interface FileServer {
  id: string;
  name: string;
  protocol: ServerProtocol;
  host: string;
  port: number;
  username: string;
  auth: "password" | "key";
  /** SHA-256 fingerprint of the SFTP host key, remembered the first time. */
  hostKey: string | null;
  createdAt: string;
}

export type FileLocation =
  /** A folder on this computer, a network drive, or a synced SharePoint/OneDrive folder. root "" = paths are absolute. */
  | { kind: "computer"; root: string }
  /** A .zip file on this computer. */
  | { kind: "zip"; file: string }
  /** Files dragged onto the page, copied into the toolkit's own folder. */
  | { kind: "dropped"; stageId: string }
  /** A folder on a saved SFTP/FTP server. */
  | { kind: "server"; serverId: string; root: string }
  /** Web links (https://…) listed in a spreadsheet. */
  | { kind: "web" };

export interface BrowseEntry {
  name: string;
  type: "dir" | "file" | "zip";
  size: number | null;
}

export interface BrowseResult {
  /** The folder shown, in the location's own path style. */
  dir: string;
  parent: string | null;
  entries: BrowseEntry[];
}

export interface Place {
  label: string;
  path: string;
  kind: "home" | "desktop" | "documents" | "downloads" | "cloud" | "drive" | "network";
}

// ── Runs (long-running upload jobs, executed by the local server) ────────────

export interface JobItem {
  /** Position in the run, 0-based. */
  n: number;
  path: string;
  name: string;
  size: number | null;
  recordId: number;
  recordLabel: string;
  fieldId: number;
  /** Spreadsheet row number, when the run came from a mapping spreadsheet. */
  sheetRow?: number;
  /** Which of JobSpec.locations the file is in (default 0). */
  loc?: number;
  /** Download jobs: the record's form, its parent (Tier 2), and when the file was added in Apricot. */
  dl?: DownloadInfo;
}

export interface DownloadInfo {
  form: string;
  parentId?: number;
  parentLabel?: string;
  /** RFC 3339. */
  added?: string;
}

export interface JobSpec {
  connectionId: string;
  formId: number;
  formName: string;
  location: FileLocation;
  locationLabel: string;
  /** When files come from several places (e.g. one folder per spreadsheet column). location = locations[0]. */
  locations?: FileLocation[];
  /** A label for each of locations. */
  locationLabels?: string[];
  fields: { id: number; label: string; imageOnly: boolean }[];
  replaceExisting: boolean;
  items: JobItem[];
  /** "load" for creating records from a spreadsheet, "download" for downloading files. Missing for attaching files. */
  kind?: "load" | "download";
  load?: LoadSpec;
  download?: DownloadSpec;
  /** Attach jobs: how the files were matched to records, so another job can start from it. */
  attach?: AttachSetup;
}

/** What a download job was set up with, in words for its page. */
export interface DownloadSpec {
  records: string;
  layout: DownloadLayout;
  names: boolean;
  forms: string[];
  /** The job's new folder, in full. */
  folder: string;
  /** The folder is on this computer, so it can be opened. */
  local: boolean;
  /** The kinds of files chosen ("PDF", "JPEG images"), when only some of those found were. */
  types?: string[];
}

export type DownloadLayout = "record" | "field" | "flat";

/** Download files: what the steps chose. */
export interface DownloadRequest {
  formId: number;
  fields: number[];
  tier2: { formId: number; fields: number[] }[];
  records: { kind: "all" | "created" | "changed" | "ids"; from?: string; to?: string; ids?: number[] };
  layout: DownloadLayout;
  /** False: record IDs only. */
  names: boolean;
  /** Fields of the chosen form that name its records. Empty: its duplicate-check fields. */
  nameFields: number[];
  destination: FileLocation;
  destinationLabel: string;
}

/** Download files: the Check, while it lists records and when it's done. */
export interface DownloadPlan {
  done: boolean;
  error?: string;
  /** What the Check is doing now, such as "Finding the files: Visits records". listed of expected counts it. */
  step?: string;
  listed: number;
  /** 0 while not known. */
  expected: number;
  records: number;
  files: number;
  bytes: number;
  biggest: number;
  notFound?: number[];
  renamed: number;
  clashes: number;
  sample: string[];
  folder: string;
  free?: number;
  multiFields?: number;
  /** The kinds of files found, most files first. */
  types?: DownloadType[];
}

/** One kind of file in a Check ("PDF", "JPEG images"), told by the file name's extension. */
export interface DownloadType {
  /** "pdf", "jpeg"; another extension as itself; "" for files without one. */
  key: string;
  label: string;
  /** The extensions seen, lower case with the dot. */
  exts: string[];
  image?: boolean;
  files: number;
  bytes: number;
  sample: string[];
}

/** How an attach job matched files to records. Spreadsheet columns are kept by name. */
export interface AttachSetup {
  fileFieldId: number;
  link: "names" | "sheet";
  matchBy: "record_id" | "fields";
  /** matchBy "fields": the identifying fields, as identifier keys, and their names. */
  identKeys: string[];
  identLabels: string[];
  /** link "names": where each identifier comes from in a file name (a PartSource id). */
  nameSources?: string[];
  /** link "sheet": the file columns, the field each goes into, and its place in the job's locations (-1: links or full paths). */
  fileColumns?: { column: string; fieldId: number; loc: number }[];
  /** link "sheet": the column with each identifier. */
  identColumns?: string[];
}

/** What a job was set up with, so another job can start from the same choices. */
export interface JobSetup {
  kind: "load" | "attach";
  connectionId: string;
  formId: number;
  formName: string;
  replaceExisting: boolean;
  locations: { location: FileLocation; label: string }[];
  /** The names of the fields the job filled, as they were then. */
  fieldLabels: Record<string, string>;
  // Record jobs
  mode?: "create" | "update";
  /** The file's column names; mapping refers to them by position. */
  columns?: string[];
  mapping?: LoadMapping;
  fileLocations?: Record<string, number>;
  programs?: number[];
  sheetId?: string;
  sheetName?: string;
  /** The toolkit still has its copy of the job's CSV file. */
  sheetAvailable?: boolean;
  // Attach jobs
  attach?: AttachSetup;
}

/** A record upload's settings. The rows themselves stay in the toolkit's CSV copy of the spreadsheet. */
export interface LoadSpec {
  checkId: string;
  sheetId: string;
  sheetName: string;
  programs?: number[];
  /** The file's column names. mapping refers to columns by position in this list. */
  columns?: string[];
  /** Fields that find a row's record in Apricot again, usually the form's duplicate-check fields. */
  keyFields: { key: string; kind: "text" | "date" }[];
  mapping: LoadMapping;
  /** The form's fields as they were checked, and the day of the check. */
  fields: FieldInfo[];
  today: string;
  fileLocations?: Record<string, number>;
}

/** Where one field's value comes from, when creating records. Exactly one source is set. */
export interface FieldMap {
  fieldId: number;
  column?: number;
  fixed?: string;
  /** Name and address fields: part ("first", "city", ...) → column. */
  parts?: Record<string, number>;
  nameOrder?: "first_last" | "last_first";
  /** Checkbox and multi-select: what separates several answers in one cell. */
  separator?: string;
  /** Checkbox and multi-select with one yes/no column per option: option → column. */
  optionColumns?: Record<string, number>;
  /** Choices: simplified spreadsheet value → option text. "" = leave the field empty. */
  values?: Record<string, string>;
  dateOrder?: "mdy" | "dmy";
}

export interface LoadMapping {
  /** "create" new records (the default) or "update" existing ones, named by record ID. */
  mode?: "create" | "update";
  fields: FieldMap[];
  emptyValues?: string[];
  /** Updating: the column with each row's Apricot record ID. */
  recordId?: number;
  /** Updating: an empty cell clears the field in Apricot. Off: an empty cell leaves the value as it is. */
  clearEmpty?: boolean;
}

/** fieldId of problems about the Record ID column. */
export const RECORD_ID_FIELD = -1;

export interface ValueProblem {
  fieldId: number;
  part?: string;
  value?: string;
  message: string;
}

/** A delimited file the user picked. The toolkit keeps its own UTF-8 CSV copy. */
export interface SheetInfo {
  id: string;
  name: string;
  size: number;
  columns: string[];
  rowCount: number;
  delimiter: string;
  encoding: string;
  /** The first rows, for the mapping screen. */
  sample?: string[][];
  createdAt: string;
}

/** One row as Apricot will get it, for the record preview. sheetRow counts the header as row 1. */
export interface RowPreview {
  sheetRow: number;
  attrs: Record<string, unknown>;
  problems: ValueProblem[];
}

export interface ProblemGroup {
  fieldId: number;
  part?: string;
  message: string;
  rows: number;
  examples: { sheetRow: number; value?: string }[];
}

export interface CheckSummary {
  id: string;
  state: "running" | "done" | "failed";
  message?: string;
  total: number;
  checked: number;
  ready: number;
  withProblems: number;
  duplicates: number;
  empty: number;
  /** Problems grouped by field and message, the biggest groups first. */
  groups: ProblemGroup[];
  mappingProblems: { fieldId: number; message: string }[];
  keyFields: { key: string; kind: "text" | "date" }[];
  requiredFileFields: number[];
  /** The form has no duplicate-check fields, so Apricot won't stop a second copy of a record. */
  noDuplicateCheck: boolean;
  sheetId: string;
  formId: number;
  today: string;
  /** Where the file fields' files are (labels for the screen). */
  locationLabels?: string[];
}

export interface CheckProblem {
  sheetRow: number;
  fieldId: number;
  part?: string;
  value?: string;
  message: string;
  duplicateOf?: number;
}

/** Starts a record upload from a finished check. */
export interface LoadRequest {
  checkId: string;
  formName: string;
  programs?: number[];
  /** Updating: replace a file the record already has. */
  replaceExisting?: boolean;
}

export type ItemStatus =
  | "verified" | "already" | "skipped" | "not_verified" | "failed"
  /** Record uploads: created; created but some files didn't upload; outcome unclear, check in Apricot. */
  | "created" | "files_missing" | "check"
  /** Updating records: changed; already had these values. */
  | "updated" | "unchanged";

export interface ItemResult {
  n: number;
  status: ItemStatus;
  message?: string;
  /** Set when Apricot did not accept the file type, so "Do again" can include these files. */
  code?: "rejected_type";
  /** What Apricot shows on the record afterwards. */
  file?: AttachedFile;
  at: string;
  /** Record uploads: the record created, or the one already in Apricot. */
  recordId?: number;
}

export type JobState = "ready" | "running" | "paused" | "interrupted" | "stopped" | "done";

export interface JobSummary {
  id: string;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  state: JobState;
  /** Set when a trial run ("Try 3 first") paused the job on purpose. */
  /** "repeated": a record upload stopped because 5 rows in a row failed the same way. "vault": its saved row values can't be read. */
  pausedReason: "trial" | "user" | "error" | "repeated" | "vault" | null;
  pauseMessage?: string;
  /** When a run paused by an outage will try again by itself. */
  autoResumeAt: string | null;
  connectionId: string;
  connectionName: string;
  /** The organization (a connection is one organization in Apricot's single instance). */
  orgId: string;
  formId: number;
  formName: string;
  locationLabel: string;
  replaceExisting: boolean;
  total: number;
  counts: Record<ItemStatus, number>;
  inProgress: number;
  /** Files finished per minute over the recent past, and the estimated seconds left. */
  perMinute: number | null;
  etaSeconds: number | null;
  /** "load" for record uploads, "download" for downloading files. */
  kind?: "load" | "download";
  /** Download jobs: their setup in words. */
  download?: DownloadSpec;
  /** Record uploads: creating new records or updating existing ones. */
  mode?: "create" | "update";
}

export interface JobItemView extends JobItem {
  result: ItemResult | null;
  fieldLabel: string;
}

// ── ALPHA: creating a form through the Form Designer's calls ─────────────────

export interface AlphaFormField {
  label: string;
  /** Apricot field type ID (from the designer's field palette). */
  type: number;
  required: boolean;
  duplicate: boolean;
  /** Dropdown, Multi-Select, Radio Button and Checkbox. */
  options?: string[];
  /** Where the field sits in its section's grid. Fields in one row show side by side. */
  row: number;
  col: number;
  /** The field's GUID, chosen on the canvas so calculations can point at it. */
  guid?: string;
  /** The settings every field has. */
  settings?: AlphaFieldSettings;
  /** The field type's own settings (special properties), by name, over the designer's defaults. */
  props?: Record<string, string | number>;
}

export interface AlphaFieldSettings {
  searchable: boolean;
  quickView: boolean;
  hidden: boolean;
  readOnly: boolean;
  clearOnCopy: boolean;
  restricted: boolean;
  tooltip: string;
  referenceTag: string;
  externalId: string;
}

/** One setting of a field type, as the designer's properties panel shows it. */
export interface AlphaPropDef {
  property: string;
  kind: "checkbox" | "text" | "number" | "select" | "radio" | "textarea" | "hidden" | "field";
  label: string;
  default: string | number | null;
  choices?: { value: string; label: string }[];
  /** kind "field": the setting holds another field's GUID, of this kind: numeric, date, time, or a Link field. */
  ref?: "numeric" | "date" | "time" | "link";
}

/** Each field type's settings, learned from this organization's Apricot. */
export interface AlphaCatalog {
  learnedAt?: string;
  types: Record<string, AlphaPropDef[]>;
  /** Queries by form ID, for Dynamic Dropdown and Checkboxes (the designer loads them per chosen form). */
  queries?: Record<string, { value: string; label: string }[]>;
}

export interface AlphaSection {
  name: string;
  fields: AlphaFormField[];
}

export interface AlphaFormRequest {
  base?: string;
  cookie?: string;
  name: string;
  parentId: number;
  sections: AlphaSection[];
  publish: boolean;
  /** Only the draft, the page and publish: no addfield or draft-save calls. */
  minimal: boolean;
  /** Form-level settings (the designer's Form Properties), by form_data name. */
  formProps?: Record<string, string | number>;
  /** Form logic rules. Fields by GUID, sections by name. Any rule turns form logic on. */
  rules?: AlphaRule[];
}

/** A form logic rule as the server gets it (layout.ts DRule, with sections by name). formdata.ts applyRules. */
export interface AlphaRule {
  name: string;
  /** "1 and (2 or 3)". Empty: all conditions. */
  logic?: string;
  conditions: { field: string; op: string; not?: boolean; value?: string }[];
  actions: { field?: string; section?: string; action: string }[];
}

export interface AlphaStep {
  name: string;
  method: string;
  path: string;
  status: number;
  ok: boolean;
  detail?: string;
  ms: number;
}

export interface AlphaFieldMatch {
  label: string;
  section: string;
  type: number;
  guid: string;
  /** The designer's index for the field in the draft (addfield's field_id). */
  index: number;
  /** A required Name or Address field: its parts are required too. */
  requireParts?: boolean;
  /** Settings chosen for this field, over the panel's defaults. */
  props?: Record<string, string | number>;
  id?: number;
}

export interface AlphaFormResult {
  stateId: string;
  formGuid: string;
  published: boolean;
  formId?: number;
  /** The created form's parent, as the API reports it (0: Tier 1). */
  parentId: number;
  fields: AlphaFieldMatch[];
  steps: AlphaStep[];
  error?: string;
  formData?: unknown;
}

export interface AlphaDefinition {
  formData: Record<string, unknown>;
  formGuid: string;
  fields: AlphaFieldMatch[];
  parentId: number;
}

// ── ALPHA: forms designed in the toolkit and kept for later (server/form_designs.go) ──

/** A form created in Apricot from a design. */
export interface FormDesignMade {
  connectionId: string;
  connectionName: string;
  /** The connection's organization, while it's in the toolkit. */
  orgId: string;
  formId: number;
  formGuid: string;
  at: string;
}

export interface FormDesignSummary {
  id: string;
  name: string;
  /** The connection it was designed with: the forms, users and programs it points at are there. */
  connectionId: string;
  /** Empty when that connection was removed. */
  connectionName: string;
  fieldCount: number;
  createdAt: string;
  updatedAt: string;
  made: FormDesignMade[];
}

/** The design itself is the canvas page's own JSON (src/web/pages/alpha/layout.ts: Design). */
export interface FormDesign extends FormDesignSummary {
  design: unknown;
}

// ── ALPHA: Penelope to Apricot form migration (server/penelope.go, penelope_parse.go) ──

/** One row of Penelope's document list. */
export interface PenelopeDocInfo {
  id: number;
  title: string;
  /** Form, Letter, Outcomes Assessment, Survey */
  class: string;
  category: string;
}

export interface PenelopeQuesScore {
  domainId: number;
  score: string;
  operator: string;
  weight: string;
  reverse?: boolean;
}

export interface PenelopeQuestion {
  /** Number, Text, Yes/No, Date, List, User, Service, Case Service, Comment, Data Field, Data List, Site */
  type: string;
  format: string;
  /** Optional, Required, Required with N/A */
  answer: string;
  hideNA?: boolean;
  default?: string;
  decimals?: string;
  lower?: string;
  upper?: string;
  lowerText?: string;
  upperText?: string;
  noFutureDates?: boolean;
  listId?: number;
  listName?: string;
  useOther?: boolean;
  commentType?: string;
  commentLabel?: string;
  help?: string;
  inline?: boolean;
  abbrev?: string;
  shared?: boolean;
  key?: boolean;
  dataSource?: string;
  dataField?: string;
  conditions?: number[];
  scores?: PenelopeQuesScore[];
}

export interface PenelopeElement {
  id: number;
  kind: "page" | "section" | "group" | "composite" | "question";
  /** The internal name, or the question's text. */
  name: string;
  title?: string;
  header?: string;
  footer?: string;
  float?: boolean;
  width?: number;
  pageBreak?: boolean;
  numbered?: boolean;
  numberFormat?: string;
  displayRadio?: boolean;
  showAllLabels?: boolean;
  showTotals?: boolean;
  useAbbrev?: boolean;
  subLabel?: string;
  noSettings?: boolean;
  question?: PenelopeQuestion;
  children?: PenelopeElement[];
}

export interface PenelopeSubDoc {
  partId: number;
  revisionId: number;
  title: string;
  looped: boolean;
  required: boolean;
  body: PenelopeElement[];
}

export interface PenelopeSignature {
  type: string;
  text: string;
  nameFormat: string;
  location: string;
  row: number;
  right: boolean;
}

export interface PenelopeCondition {
  id: number;
  name: string;
  question: string;
  rule: string;
  criteria: string[];
  actions: string[];
}

export interface PenelopeList {
  id: number;
  name: string;
  shared: boolean;
  scored: boolean;
  columns: number;
  values: { name: string; default?: boolean; score?: string }[];
}

export interface PenelopeDoc {
  id: number;
  revisionId: number;
  title: string;
  shortTitle: string;
  description: string;
  class: string;
  revisionState: string;
  completedFor: string;
  clientFacing: boolean;
  usesPages: boolean;
  body: PenelopeElement[];
  subDocs: PenelopeSubDoc[];
  signatures: PenelopeSignature[];
  signatureHeader: string;
  signatureFooter: string;
  conditions: PenelopeCondition[];
  stages: { name: string; rules: string[] }[];
  scores: { domainId: number; name: string; facts: Record<string, string> }[];
  lists: Record<string, PenelopeList>;
  problems: string[];
  readAt: string;
}

export type PenelopeReadiness = "ready" | "check" | "work" | "skip";

export interface PenelopeDesignRef {
  designId: string;
  role: "main" | "composite" | "subdoc";
  name: string;
  partId?: number;
}

export interface PenelopeTranslation {
  translatedAt: string;
  designs: PenelopeDesignRef[];
  readiness: PenelopeReadiness;
  notes: string[];
  /** Penelope element ID → the field's GUID in its design, for moving answers later. */
  fieldMap: Record<string, string>;
  /** Who the document is completed for (Individual, Case, …): its record type, and so its parent form. */
  completedFor: string;
}

export interface PenelopeDocStatus extends PenelopeDocInfo {
  readAt?: string;
  revisionId?: number;
  translation?: PenelopeTranslation;
  made: FormDesignMade[];
}

export interface PenelopeStored extends PenelopeDocStatus {
  doc: PenelopeDoc | null;
}

/** One field of a Penelope record type, as the builder's data-field picker lists it. */
export interface PenelopeRecordField {
  key: string;
  name: string;
  /** Profile, Main Address, Employment, Site, Special, User Defined */
  group: string;
}

export interface PenelopeRecord {
  name: string;
  fields: PenelopeRecordField[];
  readAt: string;
}

/** A record type (Individual, …) and what the toolkit has of it for one connection. */
export interface PenelopeRecordStatus {
  name: string;
  record: PenelopeRecord | null;
  /** The Tier 1 design made from Penelope's fields. */
  designId: string;
  made: FormDesignMade[];
  /** A form already in Apricot picked instead, in this connection (0: none). */
  formId: number;
}
