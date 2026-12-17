// Step 3: how the files are arranged in folders, with a preview made from the form's own names.
// The names follow server/downloads.go (dlPath); the preview only needs to look the same.
import { Fragment, useMemo, useState } from "react";
import { FileIcon, FileSpreadsheet, Folder, X } from "lucide-react";
import { Card, cx } from "../../components/ui";
import { Combobox } from "../../components/Combobox";
import { StepBar, StepTitle } from "../../components/StepNav";
import { FIELD_TYPE, isImageField } from "../../../shared/fields";
import type { DownloadLayout, FieldInfo } from "../../../shared/types";
import type { Which } from "./StepFiles";

export interface Folders {
  layout: DownloadLayout;
  /** False: record IDs only. */
  names: boolean;
  /** The fields that name the chosen form's records, before the record ID. */
  nameFields: number[];
}

// Field types whose values fit in a folder name (server/downloads.go labelTypes): Text, Numeric, Name, Date
// and two more simple ones. Not SSN, email or phone, and not secure fields.
const LABEL_TYPES = new Set([1, 2, 5, 7, 17, 30]);
const canName = (f: FieldInfo) => f.active && !f.secure && LABEL_TYPES.has(f.typeId);
/** The fields that name a form's records by default: its duplicate-check fields, at most 3. */
export const defaultNameFields = (all: FieldInfo[]) => all.filter((f) => f.duplicateCheck && canName(f)).slice(0, 3);

export function StepFolders({
  which,
  initial,
  onBack,
  onNext,
}: {
  which: Which;
  initial: Folders | null;
  onBack: () => void;
  onNext: (c: Folders) => void;
}) {
  const [layout, setLayout] = useState<DownloadLayout>(initial?.layout ?? "record");
  const [names, setNames] = useState(initial?.names ?? true);
  const [nameFields, setNameFields] = useState<number[]>(initial?.nameFields ?? defaultNameFields(which.top.all).map((f) => f.id));
  const byId = useMemo(() => new Map(which.top.all.map((f) => [f.id, f])), [which]);
  const chosen = nameFields.map((id) => byId.get(id)).filter((f): f is FieldInfo => !!f);
  const paths = useMemo(() => previewPaths(which, layout, names, chosen), [which, layout, names, nameFields]);
  const addable = which.top.all.filter((f) => canName(f) && !nameFields.includes(f.id));

  const options: { id: DownloadLayout; label: string; desc: string }[] = [
    { id: "record", label: "A folder for each record", desc: "Each record's files together. Best for finding one person's files." },
    { id: "field", label: "A folder for each file field", desc: "All files of one kind together, like every consent form." },
    { id: "flat", label: "All files in one folder", desc: "Each file name says its record and field." },
  ];

  return (
    <div>
      <StepTitle title="How should the folders look?">
        Every file keeps its name from Apricot. The toolkit adds the record, so files with the same name don't overwrite each other.
      </StepTitle>
      <div className="grid md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] gap-6">
        <Card className="p-6 space-y-2">
          {options.map((o) => (
            <label
              key={o.id}
              className={cx("flex items-start gap-3 rounded-xl p-4 ring-1 cursor-pointer transition", layout === o.id ? "ring-2 ring-brand-700 bg-brand-50/50" : "ring-stone-200 hover:ring-stone-300")}
            >
              <input type="radio" className="accent-brand-800 size-4 mt-0.5" checked={layout === o.id} onChange={() => setLayout(o.id)} />
              <span>
                <span className="block text-sm font-medium text-stone-900">{o.label}</span>
                <span className="block text-xs text-stone-500 mt-0.5">{o.desc}</span>
              </span>
            </label>
          ))}
          <div className="px-1 pt-5 space-y-3">
            <div>
              <div className="text-sm font-medium text-stone-900">Name each {which.top.form.name} record by</div>
              <div className="text-xs text-stone-500 mt-0.5">These values come before the record ID, so you can tell whose files they are.</div>
            </div>
            {names && (
              <div className="flex flex-wrap items-center gap-2">
                {chosen.map((f) => (
                  <span key={f.id} className="inline-flex items-center gap-1 rounded-lg bg-brand-50 ring-1 ring-brand-200 pl-2.5 pr-1 py-1 text-sm text-brand-900">
                    {f.label}
                    <button className="p-0.5 rounded hover:bg-brand-100 cursor-pointer" aria-label={`Remove ${f.label}`} onClick={() => setNameFields(nameFields.filter((id) => id !== f.id))}>
                      <X className="size-3.5" />
                    </button>
                  </span>
                ))}
                {chosen.length < 4 && addable.length > 0 && (
                  <div className="w-44">
                  <Combobox
                    size="sm"
                    value=""
                    placeholder="Add a field"
                    noun="field"
                    options={addable.map((f) => ({ value: String(f.id), label: f.label }))}
                    onChange={(v) => setNameFields([...nameFields, Number(v)])}
                  />
                  </div>
                )}
                <span className="text-sm text-stone-500">and the record ID</span>
              </div>
            )}
            {names && chosen.length === 0 && <div className="text-xs text-stone-500">No field chosen: the record name Apricot shows is used.</div>}
            <label className="flex items-start gap-3 cursor-pointer">
              <input type="checkbox" className="accent-brand-800 size-4 mt-0.5" checked={!names} onChange={(e) => setNames(!e.target.checked)} />
              <span>
                <span className="block text-sm text-stone-900">Use record IDs only</span>
                <span className="block text-xs text-stone-500 mt-0.5">Names and dates of birth in folder names can be seen by anyone who can open the folder.</span>
              </span>
            </label>
          </div>
        </Card>
        <Card className="p-6">
          <div className="text-xs font-medium text-stone-500 mb-3">Preview</div>
          <Tree paths={paths} root={`Apricot files - ${safe(which.top.form.name)} - ${new Date().toLocaleDateString("en-CA")}`} />
          <p className="text-xs text-stone-500 mt-4 leading-relaxed">
            {layout === "record" ? "Each file name also says its record, and the date it was added to Apricot. " : ""}
            Names use only letters, numbers, spaces and - _ . ( ), so they work on Windows, Mac and Linux. 
            files.csv lists every file with its record, field and where it was saved.
          </p>
        </Card>
      </div>
      <StepBar onBack={onBack} next="Next: where to save" onNext={() => onNext({ layout, names, nameFields: chosen.map((f) => f.id) })} />
    </div>
  );
}

/** Example values for the preview: "Jane Smith 1990-04-12". */
function sampleName(fields: FieldInfo[], i: number): string | null {
  if (fields.length === 0) return null;
  return fields
    .map((f) =>
      f.typeId === FIELD_TYPE.NAME ? ["Jane Smith", "Sam Lee"][i]
      : f.typeId === 17 ? ["1990-04-12", "1985-11-03"][i]
      : f.typeId === 2 ? ["1042", "1043"][i]
      : f.label,
    )
    .join(" ");
}

/** The same rule as safePart in server/downloads.go: letters, digits, spaces and - _ . ( ) only. */
const safe = (s: string) =>
  s
    .replace(/[/\\]/g, "-")
    .replace(/['`\u2018\u2019]/g, "")
    .replace(/[^\p{L}\p{N}\p{Mn}\-_.() ]/gu, " ")
    .replace(/\s+/g, " ")
    .replace(/-{2,}/g, "-")
    .replace(/^[. -]+|[. -]+$/g, "");

/** Example paths for the preview: two records, each field once, and one record of the first Tier 2 form. */
export function previewPaths(which: Which, layout: DownloadLayout, names: boolean, nameFields: FieldInfo[]): string[] {
  const label = (id: number, name: string) => (names ? `${name} (${id})` : String(id));
  const prefix = (id: number, name: string) => (names ? `${id} ${name}` : String(id));
  const fields = which.top.fields.filter((f) => which.chosen.has(f.id));
  const sub = which.subs.map((s) => ({ form: s.form.name, fields: s.fields.filter((f) => which.chosen.has(f.id)) })).find((s) => s.fields.length > 0);
  const topTier2 = which.top.form.parentFormId > 0;
  const recs = [
    { id: 25669, name: sampleName(nameFields, 0) ?? "Record name" },
    { id: 25670, name: sampleName(nameFields, 1) ?? "Another record" },
  ];
  const subFields = which.subs.find((s) => s.fields.some((f) => which.chosen.has(f.id)));
  const child = { id: 16307, name: (subFields && sampleName(defaultNameFields(subFields.all), 0)) ?? "2026-05-01" };
  const out: string[] = [];
  const DOCS = ["consent.pdf", "intake form.pdf", "report.docx", "letter.pdf"];
  const file = (i: number) => (fields[i] && isImageField(fields[i]!) ? "photo.png" : DOCS[i % DOCS.length]!);
  const date = "2026-03-04 ";
  for (const r of recs) {
    fields.forEach((f, i) => {
      const fl = safe(f.label);
      if (topTier2) {
        const parent = label(1201, "Parent record");
        if (layout === "record") out.push(`${parent}/${safe(which.top.form.name)}/${label(r.id, r.name)}/${fl}/${prefix(1201, "Parent record")} - ${prefix(r.id, r.name)} - ${date}${file(i)}`);
        else if (layout === "field") out.push(`${safe(which.top.form.name)} - ${fl}/${prefix(1201, "Parent record")} - ${prefix(r.id, r.name)} - ${file(i)}`);
        else out.push(`${prefix(r.id, r.name)} - ${safe(which.top.form.name)} - ${fl} - ${file(i)}`);
      } else if (layout === "record") out.push(`${label(r.id, r.name)}/${fl}/${prefix(r.id, r.name)} - ${date}${file(i)}`);
      else if (layout === "field") out.push(`${fl}/${prefix(r.id, r.name)} - ${file(i)}`);
      else out.push(`${prefix(r.id, r.name)} - ${fl} - ${file(i)}`);
    });
    if (sub && r === recs[0]) {
      const fl = safe(sub.fields[0]!.label);
      const note = isImageField(sub.fields[0]!) ? "photo.png" : "notes.pdf";
      if (layout === "record") out.push(`${label(r.id, r.name)}/${safe(sub.form)}/${label(child.id, child.name)}/${fl}/${prefix(r.id, r.name)} - ${prefix(child.id, child.name)} - ${date}${note}`);
      else if (layout === "field") out.push(`${safe(sub.form)} - ${fl}/${prefix(r.id, r.name)} - ${prefix(child.id, child.name)} - ${note}`);
      else out.push(`${prefix(child.id, child.name)} - ${safe(sub.form)} - ${fl} - ${note}`);
    }
  }
  out.push("files.csv");
  return out;
}

type Node = { name: string; kids: Map<string, Node> };

function Tree({ paths, root: rootName }: { paths: string[]; root: string }) {
  const root = useMemo(() => {
    const r: Node = { name: "", kids: new Map() };
    for (const p of paths) {
      let n = r;
      for (const part of p.split("/")) {
        if (!n.kids.has(part)) n.kids.set(part, { name: part, kids: new Map() });
        n = n.kids.get(part)!;
      }
    }
    return r;
  }, [paths]);
  const render = (n: Node, depth: number): React.ReactNode =>
    [...n.kids.values()].map((k) => (
      <Fragment key={k.name}>
        <div className="flex items-center gap-2 py-0.5 min-w-0" style={{ paddingLeft: `${depth * 1.1}rem` }}>
          {k.kids.size > 0 ? (
            <Folder className="size-3.5 text-brand-600 shrink-0" />
          ) : k.name.endsWith(".csv") ? (
            <FileSpreadsheet className="size-3.5 text-lime-700 shrink-0" />
          ) : (
            <FileIcon className="size-3.5 text-stone-400 shrink-0" />
          )}
          <span className={cx("truncate", k.kids.size === 0 && "text-stone-600")} title={k.name}>{k.name}</span>
        </div>
        {render(k, depth + 1)}
      </Fragment>
    ));
  return (
    <div className="text-[13px] font-mono overflow-x-auto">
      <div className="flex items-center gap-2 py-0.5">
        <Folder className="size-3.5 text-brand-600 shrink-0" />
        <span className="truncate">{rootName}</span>
      </div>
      {render(root, 1)}
    </div>
  );
}
