// "Setup" on a job's page: what the job was set up with, and starting another job from it.
import { useEffect, useState } from "react";
import { ChevronDown, ChevronRight, Copy, RotateCw } from "lucide-react";
import { api } from "../../api";
import { Button, Card, Chip, Fact, plural } from "../../components/ui";
import { DataTable } from "../../components/DataTable";
import type { FieldMap, JobSetup } from "../../../shared/types";
import type { Reuse } from "./JobPage";

export function JobSetupCard({ id, kind, onReuse }: { id: string; kind: "load" | "attach"; onReuse: (how: Reuse) => void }) {
  const [setup, setSetup] = useState<JobSetup | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    api.runSetup(id).then(setSetup).catch(() => setSetup(null));
  }, [id]);
  if (!setup) return null;

  const load = kind === "load";
  const fields = load ? setup.mapping?.fields ?? [] : [];
  const columns = setup.columns ?? [];
  const copyBlocked = load && !setup.sheetAvailable;

  return (
    <Card className="overflow-hidden">
      <div className="flex items-center gap-3 px-6 py-4">
        <button className="flex items-center gap-2 font-medium text-stone-900 cursor-pointer" onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? <ChevronDown className="size-4 text-stone-400" /> : <ChevronRight className="size-4 text-stone-400" />}
          Setup
        </button>
        <span className="text-sm text-stone-500 truncate">{summaryLine(setup)}</span>
        <div className="ml-auto flex gap-2 shrink-0">
          <Button size="sm" variant="secondary" icon={<RotateCw className="size-3.5" />} onClick={() => onReuse("again")} title={load ? "The same choices, with another CSV file" : "The same choices, with the files as they are now"}>
            {load ? "Run again with another file" : "Run again"}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            icon={<Copy className="size-3.5" />}
            disabled={copyBlocked}
            onClick={() => onReuse("copy")}
            title={copyBlocked ? "The toolkit no longer has this job's CSV file. Use Run again with another file." : "Opens the steps with these choices filled in, to change them"}
          >
            Copy and change
          </Button>
        </div>
      </div>
      {open && (
        <div className="px-6 pb-6 space-y-5 border-t border-stone-100 pt-4">
          <dl className="space-y-2 text-sm">
            <Fact labelWidth="8rem" label="Form">{setup.formName} <span className="text-xs text-stone-400 font-mono">form ID {setup.formId}</span></Fact>
            {load ? <RecordLines setup={setup} /> : <AttachLines setup={setup} />}
            {setup.locations.length > 0 && (
              <Fact labelWidth="8rem" label="Files from">
                {setup.locations.map((l, i) => (
                  <Chip key={i} mono={false}>{l.location.kind === "dropped" ? "Files that were dropped on the page" : l.label}</Chip>
                ))}
              </Fact>
            )}
          </dl>
          {load && fields.length > 0 && (
            <DataTable
              rows={fields}
              rowKey={(f) => f.fieldId}
              searchable={fields.length > 10}
              searchText={(f) => `${setup.fieldLabels[f.fieldId] ?? ""} ${describeSource(f, columns)}`}
              searchPlaceholder="Search the fields"
              initialSort={{ id: "field", dir: "asc" }}
              columns={[
                { id: "field", header: "Field", sortValue: (f) => setup.fieldLabels[f.fieldId] ?? "", cell: (f) => <span className="font-medium text-stone-800">{setup.fieldLabels[f.fieldId] ?? `Field ${f.fieldId}`}</span> },
                { id: "from", header: "From the file", sortValue: (f) => describeSource(f, columns), cell: (f) => <span className="text-stone-700">{describeSource(f, columns)}</span> },
              ]}
            />
          )}
        </div>
      )}
    </Card>
  );
}

function summaryLine(s: JobSetup) {
  if (s.kind === "load") {
    const n = s.mapping?.fields.length ?? 0;
    return [s.mode === "update" ? "Update records" : "Create records", s.sheetName, plural(n, "field")].filter(Boolean).join(" · ");
  }
  const a = s.attach;
  if (!a) return "Attach files";
  return ["Attach files", a.link === "sheet" ? "by spreadsheet" : "by file name", a.matchBy === "record_id" ? "found by record ID" : `found by ${a.identLabels.join(" + ")}`].join(" · ");
}

function RecordLines({ setup: s }: { setup: JobSetup }) {
  const m = s.mapping;
  const col = (i?: number) => (i !== undefined && i >= 0 ? s.columns?.[i] ?? `Column ${i + 1}` : undefined);
  return (
    <>
      <Fact labelWidth="8rem" label="Job">{s.mode === "update" ? "Update records" : "Create records"}</Fact>
      <Fact labelWidth="8rem" label="CSV file">
        {s.sheetName}
        {!s.sheetAvailable && <span className="text-xs text-stone-500">(the toolkit no longer has its copy)</span>}
      </Fact>
      {s.mode === "update" && (
        <>
          <Fact labelWidth="8rem" label="Record ID">{col(m?.recordId) ? <Chip>{col(m?.recordId)}</Chip> : "None"}</Fact>
          <Fact labelWidth="8rem" label="Empty cells">{m?.clearEmpty ? "Clear the field in Apricot" : "Leave the value as it is"}</Fact>
          <Fact labelWidth="8rem" label="Existing files">{s.replaceExisting ? "Replaced" : "Kept"}</Fact>
        </>
      )}
      {(m?.emptyValues?.length ?? 0) > 0 && (
        <Fact labelWidth="8rem" label="Empty values">
          {m!.emptyValues!.map((v) => <Chip key={v}>{v}</Chip>)}
        </Fact>
      )}
      {(s.programs?.length ?? 0) > 0 && <Fact labelWidth="8rem" label="Programs">{plural(s.programs!.length, "program")}</Fact>}
    </>
  );
}

function AttachLines({ setup: s }: { setup: JobSetup }) {
  const a = s.attach;
  const label = (id: number) => s.fieldLabels[id] ?? `Field ${id}`;
  if (!a) return <Fact labelWidth="8rem" label="File fields">{Object.values(s.fieldLabels).join(", ")}</Fact>;
  return (
    <>
      <Fact labelWidth="8rem" label="Linked by">{a.link === "sheet" ? "A spreadsheet" : "The file names"}</Fact>
      <Fact labelWidth="8rem" label="Records by">{a.matchBy === "record_id" ? "Apricot record ID" : a.identLabels.join(" + ")}</Fact>
      {a.link === "names" && <Fact labelWidth="8rem" label="File field">{label(a.fileFieldId)}</Fact>}
      {a.link === "sheet" && (
        <>
          <Fact labelWidth="8rem" label="File columns">
            {(a.fileColumns ?? []).map((c) => (
              <span key={c.column} className="inline-flex items-center gap-1">
                <Chip>{c.column}</Chip> <span className="text-xs text-stone-400">into</span> <span className="text-sm">{label(c.fieldId)}</span>
              </span>
            ))}
          </Fact>
          {(a.identColumns?.length ?? 0) > 0 && (
            <Fact labelWidth="8rem" label="Record columns">
              {a.identColumns!.map((c, i) => <Chip key={i}>{c}</Chip>)}
            </Fact>
          )}
        </>
      )}
      <Fact labelWidth="8rem" label="Existing files">{s.replaceExisting ? "Replaced" : "Kept"}</Fact>
    </>
  );
}

const PART: Record<string, string> = { first: "First", middle: "Middle", last: "Last", line1: "Line 1", line2: "Line 2", city: "City", state: "State", zip: "Zip", county: "County", country: "Country" };

/** Where a field's value came from, in words: "Column DOB (Month/Day/Year)". */
export function describeSource(f: FieldMap, columns: string[]) {
  const col = (i: number) => columns[i] ?? `Column ${i + 1}`;
  if (f.fixed !== undefined) return `The same value for every row: ${f.fixed || "(empty)"}`;
  if (f.parts) return Object.entries(f.parts).map(([p, c]) => `${PART[p] ?? p}: ${col(c)}`).join(" · ");
  if (f.optionColumns) return `A yes/no column for each option (${Object.keys(f.optionColumns).length})`;
  if (f.column === undefined) return "";
  const extra = [
    f.nameOrder === "last_first" ? "written Last, First" : null,
    f.dateOrder === "mdy" ? "Month/Day/Year" : f.dateOrder === "dmy" ? "Day/Month/Year" : null,
    f.values && Object.keys(f.values).length ? plural(Object.keys(f.values).length, "value") + " matched to options" : null,
  ].filter(Boolean);
  return `${col(f.column)}${extra.length ? ` (${extra.join(", ")})` : ""}`;
}

