// "Your mapping CSV": the CSV that says which record each file goes on. Most people match files this way,
// so it's the main path; matching by file names is a link underneath. The user says what each column
// holds, under the column's name; the main ones are guessed.
import { useRef, useState } from "react";
import { ArrowRight, FileText, Sparkles, Upload } from "lucide-react";
import { Button, Callout, Card, cx, plural } from "../../components/ui";
import { Combobox, type ComboOption } from "../../components/Combobox";
import { StepBar, StepTitle } from "../../components/StepNav";
import { readCsv } from "../../lib/sheets";
import { guessColumnFor, guessFieldForColumn, guessFileColumns, guessRecordIdColumn, type Sheet } from "../../lib/mapping";
import { findColumn } from "../../lib/setup";
import { identifierOptions } from "../../../shared/identifiers";
import { isAttachmentField, isImageField } from "../../../shared/fields";
import { FromJobNote } from "../jobs/FromJobNote";
import { identOf, MAX_IDENTS, RECORD_ID, recordFields, type Ident } from "./lookup";
import type { Target } from "./AttachFiles";
import type { AttachPreset } from "./model";

/** What a column holds. */
export type Role = { kind: "none" } | { kind: "file"; fieldId: number } | { kind: "record_id" } | { kind: "ident"; key: string };

/** The step's choices, kept by the page so going Back keeps them. */
export interface Mapping {
  sheet: Sheet;
  roles: Role[];
  /** Other columns that look like files, offered with one click. */
  suggested: { col: number; fieldId: number }[];
}

/** What the next steps need from the mapping. */
export interface MappingResult {
  sheet: Sheet;
  fileCols: { col: number; fieldId: number }[];
  idents: Ident[];
  identCols: number[];
}

const roleValue = (r: Role) => (r.kind === "file" ? `file:${r.fieldId}` : r.kind === "ident" ? `ident:${r.key}` : r.kind);
const parseRole = (v: string): Role =>
  v.startsWith("file:") ? { kind: "file", fieldId: Number(v.slice(5)) } : v.startsWith("ident:") ? { kind: "ident", key: v.slice(6) } : v === "record_id" ? { kind: "record_id" } : { kind: "none" };

export function resultOf(m: Mapping, target: Target): MappingResult {
  const options = identifierOptions(target.fields);
  const fileCols: { col: number; fieldId: number }[] = [];
  const idents: Ident[] = [];
  const identCols: number[] = [];
  m.roles.forEach((r, col) => {
    if (r.kind === "file") fileCols.push({ col, fieldId: r.fieldId });
    if (r.kind === "record_id") {
      idents.push(RECORD_ID);
      identCols.push(col);
    }
    if (r.kind === "ident") {
      const o = options.find((x) => x.key === r.key);
      if (o) {
        idents.push(identOf(o));
        identCols.push(col);
      }
    }
  });
  return { sheet: m.sheet, fileCols, idents, identCols };
}

export function StepMapping({
  target,
  initial,
  preset,
  onBack,
  onNext,
  onByNames,
  onDirty,
}: {
  target: Target;
  initial: Mapping | null;
  preset?: AttachPreset;
  onBack: () => void;
  onNext: (m: Mapping) => void;
  /** The quieter way: no mapping CSV, the file names say the record. */
  onByNames: () => void;
  onDirty: (dirty: boolean) => void;
}) {
  const fileFields = target.fields.filter((f) => isAttachmentField(f) && f.active && !f.hidden);
  const options = recordFields(target.fields);
  const dupOptions = options.filter((o) => o.duplicateCheck);
  const [mapping, setMapping] = useState<Mapping | null>(initial);
  const [error, setError] = useState<string | null>(null);
  const [missingColumns, setMissingColumns] = useState<string[] | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const fieldLabel = (id: number) => fileFields.find((f) => f.id === id)?.label ?? `Field ${id}`;
  const fromJob = preset?.saved?.link === "sheet" ? preset : undefined;

  /** The main columns, guessed: the file column for the chosen field, and the record ID column. */
  const guess = (sheet: Sheet): Mapping => {
    const roles: Role[] = sheet.header.map(() => ({ kind: "none" }));
    const fieldOpts = fileFields.map((f) => ({ id: f.id, label: f.label, image: isImageField(f) }));
    const guesses = guessFileColumns(sheet).map((col) => ({ col, fieldId: guessFieldForColumn(sheet, col, fieldOpts, new Set(), 0) }));
    const primary = guesses.find((g) => g.fieldId === target.fileField.id) ?? guesses.find((g) => g.fieldId === 0) ?? guesses[0];
    if (primary) roles[primary.col] = { kind: "file", fieldId: target.fileField.id };
    const used = new Set([target.fileField.id]);
    const suggested = guesses
      .filter((g) => g !== primary)
      .map((g) => {
        const fieldId = g.fieldId && !used.has(g.fieldId) ? g.fieldId : (fileFields.find((f) => !used.has(f.id))?.id ?? 0);
        if (fieldId) used.add(fieldId);
        return { col: g.col, fieldId };
      })
      .filter((g) => g.fieldId);
    const taken = primary ? [primary.col, ...suggested.map((s) => s.col)] : suggested.map((s) => s.col);
    const idCol = guessRecordIdColumn(sheet, taken);
    if (idCol != null) roles[idCol] = { kind: "record_id" };
    else {
      // No record ID: the form's duplicate-check fields, the way Apricot tells records apart, by column name.
      const used = [...taken];
      for (const o of dupOptions.slice(0, MAX_IDENTS)) {
        const col = guessColumnFor(sheet, o, used);
        if (col != null && roles[col]!.kind === "none") {
          roles[col] = { kind: "ident", key: o.key };
          used.push(col);
        }
      }
    }
    if (idCol == null && !roles.some((r) => r.kind === "ident")) {
      // Otherwise a column named exactly like one of the form's fields, if there's one.
      for (const o of options) {
        const col = guessColumnFor(sheet, o, taken);
        if (col != null && roles[col]!.kind === "none" && sheet.header[col] && sheet.header[col]!.toLowerCase().replace(/[^a-z0-9]/g, "") === o.label.toLowerCase().replace(/[^a-z0-9]/g, "")) {
          roles[col] = { kind: "ident", key: o.key };
          break;
        }
      }
    }
    return { sheet, roles, suggested };
  };

  /** An earlier job's columns, found again by name. */
  const fromPreset = (sheet: Sheet, p: AttachPreset): Mapping | null => {
    const s = p.saved!;
    const roles: Role[] = sheet.header.map(() => ({ kind: "none" }));
    const missing: string[] = [];
    for (const c of s.fileColumns ?? []) {
      const col = findColumn(sheet.header, c.column);
      if (col < 0 || roles[col]!.kind !== "none") missing.push(c.column);
      else if (fileFields.some((f) => f.id === c.fieldId)) roles[col] = { kind: "file", fieldId: c.fieldId };
    }
    (s.identColumns ?? []).forEach((name, i) => {
      const col = findColumn(sheet.header, name);
      if (col < 0 || roles[col]!.kind !== "none") return void missing.push(name);
      if (s.matchBy === "record_id") roles[col] = { kind: "record_id" };
      else if (s.identKeys[i] && options.some((o) => o.key === s.identKeys[i])) roles[col] = { kind: "ident", key: s.identKeys[i]! };
    });
    setMissingColumns(missing);
    return roles.some((r) => r.kind === "file") ? { sheet, roles, suggested: [] } : null;
  };

  const load = async (file: File) => {
    setError(null);
    if (!/\.csv$/i.test(file.name) && file.type !== "text/csv") {
      setError(`"${file.name}" isn't a CSV file. In Excel, choose File > Save As > CSV UTF-8, then select the CSV.`);
      return;
    }
    try {
      const all = await readCsv(file);
      if (all.length < 2) throw new Error("This CSV is empty. It needs a row of column names and at least one row for a file.");
      const width = Math.max(...all.slice(0, 50).map((r) => r.length));
      const header = Array.from({ length: width }, (_, i) => all[0]![i]?.trim() || `Column ${i + 1}`);
      const sheet: Sheet = { name: file.name, header, rows: all.slice(1) };
      const m = (fromJob && fromPreset(sheet, fromJob)) || guess(sheet);
      setMapping(m);
      onDirty(true);
    } catch (e) {
      setError((e as Error).message || "The toolkit can't read this CSV.");
    }
  };

  const setRole = (col: number, role: Role) => {
    if (!mapping) return;
    const roles = mapping.roles.map((r, i): Role => {
      if (i === col) return role;
      // A column has one role; a record is found by its record ID or by fields, not both.
      if (role.kind === "record_id" && (r.kind === "record_id" || r.kind === "ident")) return { kind: "none" };
      if (role.kind === "ident" && (r.kind === "record_id" || (r.kind === "ident" && r.key === role.key))) return { kind: "none" };
      if (role.kind === "file" && r.kind === "file" && r.fieldId === role.fieldId) return { kind: "none" };
      return r;
    });
    setMapping({ ...mapping, roles });
  };

  const optionsFor = (col: number): ComboOption[] => {
    const roles = mapping!.roles;
    const usedField = (id: number) => roles.some((r, i) => i !== col && r.kind === "file" && r.fieldId === id);
    const identCount = roles.filter((r, i) => i !== col && r.kind === "ident").length;
    return [
      { value: "none", label: "Not used" },
      ...fileFields.map((f) => ({ value: `file:${f.id}`, label: `File for ${f.label}`, disabled: usedField(f.id) })),
      { value: "record_id", label: "Record: Apricot record ID" },
      ...options.map((o) => ({
        value: `ident:${o.key}`,
        label: `Record: ${o.label}${o.duplicateCheck ? " (duplicate check)" : ""}`,
        disabled: identCount >= MAX_IDENTS && roles[col]!.kind !== "ident",
      })),
    ];
  };

  // ── No CSV yet ──
  if (!mapping) {
    return (
      <div>
        <StepTitle title="Your mapping CSV">A CSV file with one row for each file: which file it is, and which record it goes on.</StepTitle>
        {fromJob && (
          <div className="mb-5">
            <FromJobNote createdAt={fromJob.createdAt} lines={[{ label: "Mapping CSV", items: "Select the new mapping CSV. Its columns are matched to the job's by name." }]} />
          </div>
        )}
        <Card className="p-6">
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const f = e.dataTransfer.files[0];
              if (f) load(f);
            }}
            className="grid md:grid-cols-[1fr_auto] gap-6 items-center"
          >
            <div>
              <div className="text-sm text-stone-600 mb-3">For example:</div>
              <ExampleTable />
              <p className="text-xs text-stone-500 mt-3">
                The first row has the column names. The file column can have file names, paths or web links. From Excel: File &gt; Save As &gt; CSV UTF-8.
              </p>
            </div>
            <div className="text-center md:border-l md:border-stone-100 md:pl-6">
              <Button size="lg" icon={<Upload className="size-4" />} onClick={() => input.current?.click()}>Select the mapping CSV</Button>
              <div className="text-xs text-stone-400 mt-2">or drag it here</div>
            </div>
          </div>
          <input ref={input} type="file" accept=".csv,text/csv" hidden onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) load(f);
            e.target.value = "";
          }} />
          {error && <div className="mt-4"><Callout tone="red">{error}</Callout></div>}
        </Card>
        <button onClick={onByNames} className="mt-4 inline-flex items-center gap-1.5 text-sm text-stone-500 hover:text-stone-900 cursor-pointer">
          No mapping CSV? Match files by their names instead <ArrowRight className="size-3.5" />
        </button>
        <StepBar onBack={onBack} next="Next: find the files" missing="Select the mapping CSV first." onNext={() => {}} />
      </div>
    );
  }

  // ── The columns ──
  const { sheet, roles, suggested } = mapping;
  const result = resultOf(mapping, target);
  const pending = suggested.filter((s) => roles[s.col]!.kind === "none" && !roles.some((r) => r.kind === "file" && r.fieldId === s.fieldId));
  const missing =
    result.fileCols.length === 0
      ? `Choose "File for ${target.fileField.label}" under the column with the files.`
      : result.idents.length === 0
        ? 'Choose "Record: …" under the column that says the record.'
        : null;
  const preview = sheet.rows.slice(0, 4);
  // "Pet Name + Date of Birth": the duplicate-check fields, a Name field counted once.
  const dupLabel = [...new Set(target.fields.filter((f) => f.duplicateCheck && f.active).map((f) => f.label))].join(" + ");

  return (
    <div>
      <StepTitle title="Your mapping CSV">A CSV file with one row for each file: which file it is, and which record it goes on.</StepTitle>
      {fromJob && (
        <div className="mb-5">
          <FromJobNote createdAt={fromJob.createdAt} lines={[{ label: "Not in this CSV", items: missingColumns ?? [] }]} />
        </div>
      )}
      <Card className="p-4 flex items-center gap-3 mb-6">
        <div className="size-9 rounded-lg bg-brand-50 text-brand-700 grid place-items-center shrink-0"><FileText className="size-4" /></div>
        <div className="flex-1 min-w-0 text-sm">
          <span className="font-medium text-stone-900">{sheet.name}</span>{" "}
          <span className="text-stone-500">· {plural(sheet.rows.length, "row")} · {plural(sheet.header.length, "column")}</span>
        </div>
        <Button variant="ghost" size="sm" onClick={() => input.current?.click()}>Choose a different CSV</Button>
        <input ref={input} type="file" accept=".csv,text/csv" hidden onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) load(f);
          e.target.value = "";
        }} />
      </Card>
      {error && <div className="mb-4"><Callout tone="red">{error}</Callout></div>}

      <h3 className="text-base font-semibold text-stone-900">What's in each column?</h3>
      <p className="text-sm text-stone-500 mt-1 mb-3">The main columns are filled in for you. Change any of them under the column's name.</p>
      <Card className="overflow-x-auto">
        <table className="text-sm border-collapse">
          <thead>
            <tr className="bg-stone-50">
              {sheet.header.map((h, col) => {
                const r = roles[col]!;
                const s = pending.find((x) => x.col === col);
                return (
                  <th key={col} className="text-left font-normal align-top p-3 min-w-52 border-b border-stone-200">
                    <div className="font-medium text-stone-900 truncate mb-2" title={h}>{h}</div>
                    <Combobox size="sm" value={roleValue(r)} options={optionsFor(col)} placeholder="Not used" ariaLabel={`What ${h} holds`} searchable={false} onChange={(v) => setRole(col, parseRole(v))} />
                    {s && (
                      <button className="mt-1.5 inline-flex items-center gap-1 text-xs text-brand-700 hover:text-brand-900 cursor-pointer" onClick={() => setRole(col, { kind: "file", fieldId: s.fieldId })}>
                        <Sparkles className="size-3" /> Looks like files for {fieldLabel(s.fieldId)}
                      </button>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {preview.map((row, i) => (
              <tr key={i} className="border-b border-stone-100 last:border-0">
                {sheet.header.map((_, col) => (
                  <td key={col} className={cx("px-3 py-2 max-w-64 truncate", roles[col]!.kind === "none" ? "text-stone-400" : "text-stone-800 font-mono text-xs")} title={row[col] ?? ""}>
                    {row[col] || <span className="text-stone-300">empty</span>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      {!missing && (
        <div className="mt-4 rounded-xl bg-brand-50/60 ring-1 ring-brand-100 px-4 py-3 text-sm text-stone-700">
          {result.fileCols.map((c, i) => (
            <span key={c.col}>
              {i === 0 ? "Files in " : i === result.fileCols.length - 1 ? ", and files in " : ", files in "}
              <strong>{sheet.header[c.col]}</strong> go into <strong>{fieldLabel(c.fieldId)}</strong>
            </span>
          ))}
          , on the record whose{" "}
          {result.idents.map((id, i) => (
            <span key={id.key}>
              {i > 0 && (i === result.idents.length - 1 ? " and " : ", ")}
              <strong>{id.label}</strong> is in <strong>{sheet.header[result.identCols[i]!]}</strong>
            </span>
          ))}
          .
        </div>
      )}
      {!missing && (
        <p className="mt-2 text-xs text-stone-500">
          {result.idents[0]?.kind === "record_id"
            ? <>To find records by fields instead{dupOptions.length ? <>, such as this form's duplicate check ({dupLabel})</> : <>, such as last name and date of birth</>}, choose "Record: …" under those columns.</>
            : result.idents.length > 1
              ? <>A record matches only when all {result.idents.length} are the same. To use the Apricot record ID instead, choose "Record: Apricot record ID" under that column.</>
              : <>To use the Apricot record ID instead, choose "Record: Apricot record ID" under that column.</>}
        </p>
      )}

      <StepBar onBack={onBack} next="Next: find the files" missing={missing} onNext={() => onNext(mapping)} />
    </div>
  );
}

function ExampleTable() {
  return (
    <table className="text-xs font-mono rounded-lg ring-1 ring-stone-200 overflow-hidden">
      <thead className="bg-stone-50 text-stone-500">
        <tr>
          <th className="px-3 py-1.5 text-left font-medium">Record ID</th>
          <th className="px-3 py-1.5 text-left font-medium">File</th>
        </tr>
      </thead>
      <tbody className="text-stone-800">
        <tr className="border-t border-stone-100"><td className="px-3 py-1.5">25698</td><td className="px-3 py-1.5">consent_form.pdf</td></tr>
        <tr className="border-t border-stone-100"><td className="px-3 py-1.5">25701</td><td className="px-3 py-1.5">Intake\2024\photo_id.jpg</td></tr>
      </tbody>
    </table>
  );
}
