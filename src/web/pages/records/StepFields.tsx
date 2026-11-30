// The Fields step: which column (or value) each field gets, checked against the first rows as you go.
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, Check, ChevronDown, ChevronLeft, ChevronRight, CircleAlert, Eye, Info, X } from "lucide-react";
import { api } from "../../api";
import { Badge, Button, Card, cx, Input, plural, Spinner } from "../../components/ui";
import { cantFillReason, cleanMapping, datesNeedOrder, fieldMapOf, fillable, hasSource, inFormOrder, kindLabel, mustHaveValue, partLabel, separators, setFieldMap, type Draft } from "./model";
import { Combobox } from "../../components/Combobox";
import { SidePanel } from "../../components/Overlay";
import { FromJobNote } from "../jobs/FromJobNote";
import { FilesWindow, foundIn, webLinks } from "./FilesWindow";
import type { PickedFiles } from "../../components/LocationPicker";
import { FolderOpen } from "lucide-react";
import type { Connection, FieldInfo, FieldMap, RowPreview } from "../../../shared/types";
import { RECORD_ID_FIELD } from "../../../shared/types";

const CHECK_ROWS = 50;
type Filter = "all" | "attention" | "none";

/** How a field's values fit, over the first rows of the file. */
interface Fit {
  state: "ok" | "some" | "none" | "unmapped";
  total: number;
  bad: number;
  empty: number;
  message?: string;
  /** Choice values that aren't options yet: matched on the Values step. */
  toMatch?: boolean;
}

export function StepFields({
  connection,
  draft,
  setDraft,
  onBack,
  onNext,
  onShowField,
}: {
  connection: Connection;
  draft: Draft;
  setDraft: (d: Draft) => void;
  onBack: () => void;
  onNext: () => void;
  onShowField: (id: number) => void;
}) {
  const { setup, sheet, mapping } = draft;
  const update = setup.mode === "update";
  const sample = sheet.sample ?? [];
  const [previews, setPreviews] = useState<RowPreview[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [showOthers, setShowOthers] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [filesFor, setFilesFor] = useState<FieldInfo | null>(null);
  const fileCells = (f: FieldInfo) => {
    const c = fieldMapOf(mapping, f.id)?.column;
    return c === undefined || c < 0 ? [] : sample.slice(0, CHECK_ROWS).map((r) => (r[c] ?? "").trim()).filter(Boolean);
  };
  // A location picked for one file field is used for the others that don't have one yet.
  const pickFiles = (f: FieldInfo, p: PickedFiles) => {
    const files = { ...(draft.files ?? {}), [f.id]: p };
    for (const other of canFill) {
      if (other.kind === "file" && other.id !== f.id && hasSource(fieldMapOf(mapping, other.id)) && !files[other.id]) files[other.id] = p;
    }
    setDraft({ ...draft, files });
    setFilesFor(null);
  };
  // Cells with web links need no location.
  useEffect(() => {
    const add: Record<number, PickedFiles> = {};
    for (const f of canFill) {
      if (f.kind === "file" && hasSource(fieldMapOf(mapping, f.id)) && !draft.files?.[f.id] && webLinks(fileCells(f)))
        add[f.id] = { location: { kind: "web" }, label: "Web links in the file", files: [], truncated: false };
    }
    if (Object.keys(add).length) setDraft({ ...draft, files: { ...(draft.files ?? {}), ...add } });
  }, [mapping]);

  const fields = useMemo(() => inFormOrder(setup.fields.filter((f) => f.active), setup.sections), [setup]);
  const canFill = fields.filter(fillable);
  const others = fields.filter((f) => !fillable(f));

  const change = (id: number, fm: FieldMap | null) => setDraft({ ...draft, mapping: setFieldMap(mapping, fm, id), suggested: draft.suggested.filter((s) => s !== id) });

  // Check every field against the first rows, with the same conversion the upload uses.
  useEffect(() => {
    let alive = true;
    const t = setTimeout(async () => {
      try {
        const rows = Array.from({ length: Math.min(CHECK_ROWS, sheet.rowCount) }, (_, i) => i);
        const p = await api.preview(connection.id, { formId: setup.form.id, sheetId: sheet.id, mapping: cleanMapping(mapping), rows });
        if (alive) {
          setPreviews(p);
          setError(null);
        }
      } catch (e) {
        if (alive) setError((e as Error).message);
      }
    }, 250);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [mapping]);

  const fitOf = (f: FieldInfo): Fit => {
    const fm = fieldMapOf(mapping, f.id);
    if (!hasSource(fm)) return { state: "unmapped", total: 0, bad: 0, empty: 0 };
    const rows = previews ?? [];
    if (f.kind === "file") {
      // File names aren't record values: count the rows that name a file, and look for each name in
      // the picked location.
      const names = fileCells(f);
      const empty = Math.min(CHECK_ROWS, sheet.rowCount) - names.length;
      const picked = draft.files?.[f.id];
      if (!picked) return { state: "some", total: names.length + empty, bad: 0, empty, message: "needs-location" };
      const { missing } = foundIn(picked, names);
      if (missing.length === 0) return { state: "ok", total: names.length + empty, bad: 0, empty };
      return { state: missing.length >= names.length ? "none" : "some", total: names.length + empty, bad: missing.length, empty, message: `isn't in the location: ${missing[0]}` };
    }
    let bad = 0;
    let empty = 0;
    let message: string | undefined;
    let onlyOptions = true;
    for (const p of rows) {
      const problems = p.problems.filter((x) => x.fieldId === f.id);
      if (problems.length) {
        bad++;
        message ??= problems[0]!.message;
        if (!problems.every((x) => x.message === "Isn't one of the options.")) onlyOptions = false;
      } else if (!Object.keys(p.attrs).some((k) => k === `field_${f.id}` || k.startsWith(`field_${f.id}_`))) empty++;
    }
    const filled = rows.length - empty;
    if (bad === 0) return { state: "ok", total: rows.length, bad, empty };
    const toMatch = onlyOptions && (f.kind === "choice" || f.kind === "multi") && fm?.column !== undefined;
    return { state: bad >= filled ? "none" : "some", total: rows.length, bad, empty, message, toMatch };
  };
  const fits = new Map(canFill.map((f) => [f.id, fitOf(f)]));

  const recordIdValues = mapping.recordId !== undefined ? sample.slice(0, CHECK_ROWS).map((r) => (r[mapping.recordId!] ?? "").trim()) : [];
  const badRecordIds = recordIdValues.filter((v) => !/^\d+(\.0)?$/.test(v)).length;

  const missingRequired = update ? [] : canFill.filter((f) => f.kind !== "file" && mustHaveValue(f) && !hasSource(fieldMapOf(mapping, f.id)));
  const needsLocation = canFill.filter((f) => f.kind === "file" && hasSource(fieldMapOf(mapping, f.id)) && !draft.files?.[f.id]);
  const needsDateFormat = canFill.filter((f) => {
    const fm = fieldMapOf(mapping, f.id);
    return f.kind === "date" && fm?.column !== undefined && fm.column >= 0 && !fm.dateOrder && datesNeedOrder(fileCells(f));
  });
  const wrongColumn = canFill.filter((f) => f.kind !== "file" && fits.get(f.id)?.state === "none" && !fits.get(f.id)?.toMatch);
  const noFilesFound = canFill.filter((f) => f.kind === "file" && fits.get(f.id)?.state === "none" && fits.get(f.id)?.message !== "needs-location");
  const needsAttention = (f: FieldInfo) => {
    const fit = fits.get(f.id)!;
    return (fit.state === "unmapped" && missingRequired.includes(f)) || fit.state === "none" || fit.state === "some";
  };
  const mapped = canFill.filter((f) => hasSource(fieldMapOf(mapping, f.id))).length;
  const attention = canFill.filter(needsAttention).length;

  const blockers = [
    update && mapping.recordId === undefined && "Select the column with the Apricot record IDs.",
    update && badRecordIds > 0 && `${plural(badRecordIds, "row")} in the first rows ${badRecordIds === 1 ? "has" : "have"} a record ID that isn't a whole number. Check the Record ID column.`,
    missingRequired.length > 0 && `Select a column for ${plural(missingRequired.length, "required field")}: ${missingRequired.map((f) => f.label).join(", ")}.`,
    needsLocation.length > 0 && `Select where the files are for ${needsLocation.map((f) => f.label).join(" and ")}.`,
    needsDateFormat.length > 0 && `Select the date format for ${needsDateFormat.map((f) => f.label).join(" and ")}: dates like 03/04/2010 could be either.`,
    noFilesFound.length > 0 && `None of the files for ${noFilesFound.map((f) => f.label).join(" and ")} are in the selected location. Select another location.`,
    wrongColumn.length > 0 && `The column of ${wrongColumn.map((f) => f.label).join(", ")} doesn't fit any row. Select another column, or No column.`,
    mapped === 0 && "Select a column for at least one field.",
  ].filter(Boolean) as string[];

  const shown = canFill.filter((f) => filter === "all" || (filter === "attention" ? needsAttention(f) : !hasSource(fieldMapOf(mapping, f.id))));
  const sectionName = (f: FieldInfo) => setup.sections.find((s) => s.id === f.sectionId)?.name ?? "";
  const groups: { name: string; fields: FieldInfo[] }[] = [];
  for (const f of shown) {
    const name = sectionName(f) || "Other fields";
    const g = groups.find((x) => x.name === name);
    if (g) g.fields.push(f);
    else groups.push({ name, fields: [f] });
  }
  const toggle = (name: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm text-stone-600">
          <span className="font-medium text-stone-900">{mapped} of {canFill.length}</span> fields have a column
          {draft.suggested.length > 0 && <span className="text-stone-500"> · {plural(draft.suggested.length, "column")} matched by name</span>}
          {attention > 0 && <span className="text-amber-700"> · {plural(attention, "field")} {attention === 1 ? "needs" : "need"} attention</span>}
        </div>
        <div className="flex items-center gap-2">
          <div className="flex rounded-lg ring-1 ring-stone-200 bg-white p-0.5 text-sm">
            {(
              [
                ["all", "All"],
                ["attention", "Needs attention"],
                ["none", "No column"],
              ] as [Filter, string][]
            ).map(([id, label]) => (
              <button key={id} onClick={() => setFilter(id)} className={cx("px-3 py-1 rounded-md cursor-pointer", filter === id ? "bg-brand-100 text-brand-900 font-medium" : "text-stone-600 hover:text-stone-900")}>
                {label}
              </button>
            ))}
          </div>
          {groups.length > 1 && (
            <Button variant="ghost" size="sm" onClick={() => setCollapsed(collapsed.size === groups.length ? new Set() : new Set(groups.map((g) => g.name)))}>
              {collapsed.size === groups.length ? "Expand all" : "Collapse all"}
            </Button>
          )}
          <Button variant="secondary" size="sm" icon={<Eye className="size-4" />} onClick={() => setPreviewOpen(true)}>
            Preview records
          </Button>
        </div>
      </div>

      {draft.fromJob && (
        <FromJobNote
          createdAt={draft.fromJob.createdAt}
          lines={[
            { label: "Not in this file", items: draft.fromJob.missingColumns },
            { label: "Not on the form now", items: draft.fromJob.droppedFields ? plural(draft.fromJob.droppedFields, "field") : [] },
            { label: "Select the files again", items: draft.fromJob.filesAgain },
          ]}
        />
      )}
      {update && (
        <label className="flex items-center gap-3 rounded-xl bg-white ring-1 ring-stone-200 px-4 py-3 cursor-pointer text-sm text-stone-700">
          <input type="checkbox" className="accent-brand-800 size-4" checked={!!mapping.clearEmpty} onChange={(e) => setDraft({ ...draft, mapping: { ...mapping, clearEmpty: e.target.checked } })} />
          Clear the Apricot value when the cell is empty
          <span className="text-xs text-stone-500">Off: an empty cell leaves the Apricot value as it is</span>
        </label>
      )}

      <Card className="overflow-hidden">
        <table className="w-full text-sm table-fixed">
          <thead className="bg-stone-50 text-xs text-stone-500 text-left">
            <tr>
              <th className="font-normal px-4 py-2 w-[24%]">
                Field <span className="ml-2 text-stone-400"><span className="text-red-600">*</span> Required</span>
              </th>
              <th className="font-normal px-3 py-2 w-[31%]">Column in your file</th>
              <th className="font-normal px-3 py-2 w-[25%]">In the file</th>
              <th className="font-normal px-3 py-2 w-[20%]">Fit (first {Math.min(CHECK_ROWS, sheet.rowCount)} rows)</th>
            </tr>
          </thead>
          {update && filter !== "none" && (
            <tbody>
              <tr className="border-t border-stone-100 align-top bg-brand-50/40">
                <td className="px-4 py-3">
                  <div className="font-medium text-stone-900">Record ID</div>
                  <div className="text-[11px] text-stone-500">Each row changes this record</div>
                </td>
                <td className="px-3 py-2.5">
                  <ColumnSelect columns={sheet.columns} value={mapping.recordId} none="Select a column" onChange={(c) => setDraft({ ...draft, mapping: { ...mapping, recordId: c } })} />
                </td>
                <td className="px-3 py-3"><Samples values={recordIdValues} /></td>
                <td className="px-3 py-3">
                  {mapping.recordId === undefined ? <FitLine tone="amber">Select a column</FitLine>
                    : badRecordIds ? <FitLine tone="red">{plural(badRecordIds, "value")} {badRecordIds === 1 ? "isn't a record ID" : "aren't record IDs"}</FitLine>
                    : <FitLine tone="green">All are record IDs</FitLine>}
                </td>
              </tr>
            </tbody>
          )}
          {groups.map((g) => {
            const folded = collapsed.has(g.name);
            const all = canFill.filter((f) => (sectionName(f) || "Other fields") === g.name);
            const withColumn = all.filter((f) => hasSource(fieldMapOf(mapping, f.id))).length;
            const attn = all.filter(needsAttention).length;
            return [
              groups.length > 1 && (
                <tbody key={`s-${g.name}`}>
                  <tr className="border-t border-stone-200 bg-stone-50">
                    <td colSpan={4} className="p-0">
                      <button
                        className="w-full flex items-center gap-2 px-4 py-2.5 text-left cursor-pointer hover:bg-stone-100"
                        aria-expanded={!folded}
                        onClick={() => toggle(g.name)}
                      >
                        {folded ? <ChevronRight className="size-4 text-stone-500" /> : <ChevronDown className="size-4 text-stone-500" />}
                        <span className="font-semibold text-stone-800">{g.name}</span>
                        <span className="ml-auto text-xs text-stone-500">
                          {plural(all.length, "field")} · {withColumn} with a column
                          {attn > 0 && <span className="text-amber-700"> · {attn} {attn === 1 ? "needs" : "need"} attention</span>}
                        </span>
                      </button>
                    </td>
                  </tr>
                </tbody>
              ),
              ...(folded ? [] : g.fields.map((f) => (
              <FieldRows
                key={f.id}
                field={f}
                fm={fieldMapOf(mapping, f.id)}
                fit={fits.get(f.id)!}
                checking={!previews}
                columns={sheet.columns}
                sample={sample}
                update={update}
                required={!update && mustHaveValue(f) && f.kind !== "file"}
                onChange={(fm) => change(f.id, fm)}
                onShow={() => onShowField(f.id)}
                files={draft.files?.[f.id]}
                onPickFiles={() => setFilesFor(f)}
              />
              ))),
            ];
          })}
        </table>
        {shown.length === 0 && <div className="p-8 text-center text-sm text-stone-500">{filter === "attention" ? "No field needs attention." : "Every field has a column."}</div>}
        {others.length > 0 && filter === "all" && (
          <div className="px-4 py-3 border-t border-stone-100">
            <button className="flex items-center gap-1.5 text-sm text-stone-600 cursor-pointer" onClick={() => setShowOthers(!showOthers)}>
              {showOthers ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
              Fields the toolkit doesn't fill ({others.length})
            </button>
            {showOthers && (
              <ul className="mt-2 grid sm:grid-cols-2 gap-x-6 gap-y-1">
                {others.map((f) => (
                  <li key={f.id} className="flex justify-between gap-3 text-sm">
                    <span className="text-stone-700 truncate">{f.label}</span>
                    <span className="text-stone-400 text-xs shrink-0">{cantFillReason(f)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Card>

      {error && <div className="text-sm text-red-700">{error}</div>}
      {blockers.length > 0 && (
        <div className="text-sm text-stone-600 flex items-start gap-2">
          <CircleAlert className="size-4 text-amber-500 mt-0.5 shrink-0" />
          <div>{blockers[0]}</div>
        </div>
      )}
      <div className="flex justify-between">
        <Button variant="ghost" icon={<ArrowLeft className="size-4" />} onClick={onBack}>Back</Button>
        <Button disabled={blockers.length > 0 || !previews} onClick={onNext} icon={<ArrowRight className="size-4" />}>Continue</Button>
      </div>

      {filesFor && (
        <FilesWindow
          title={`Where are the files for ${filesFor.label}?`}
          examples={[...new Set(fileCells(filesFor))]}
          onPicked={(p) => pickFiles(filesFor, p)}
          onClose={() => setFilesFor(null)}
        />
      )}
      {previewOpen && (
        <PreviewSheet
          onClose={() => setPreviewOpen(false)}
          previews={previews}
          fields={canFill.filter((f) => hasSource(fieldMapOf(mapping, f.id)))}
          update={update}
          recordIds={recordIdValues}
          fileName={(f, row) => (sample[row]?.[fieldMapOf(mapping, f.id)?.column ?? -1] ?? "").trim()}
        />
      )}
    </div>
  );
}

// ── One field ───────────────────────────────────────────────────────────────

function FieldRows({
  field: f,
  fm,
  fit,
  checking,
  columns,
  sample,
  update,
  required,
  onChange,
  onShow,
  files,
  onPickFiles,
}: {
  field: FieldInfo;
  files?: PickedFiles;
  onPickFiles: () => void;
  fm?: FieldMap;
  fit: Fit;
  checking: boolean;
  columns: string[];
  sample: string[][];
  update: boolean;
  required: boolean;
  onChange: (fm: FieldMap | null) => void;
  onShow: () => void;
}) {
  // Leaving a field out, even when the file has a column for it. A required field can't be left out
  // when creating records, so that choice shows but can't be picked.
  const none = update ? "Don't change" : "Don't fill";
  const noneOption = { value: "", label: required ? `${none} (required)` : none, disabled: required };
  const set = (patch: Partial<FieldMap>) => onChange({ fieldId: f.id, ...patch });
  const cells = (c?: number) => (c === undefined ? [] : sample.slice(0, CHECK_ROWS).map((r) => (r[c] ?? "").trim()));
  const columnOptions = (noneLabel: string) => [{ value: "", label: noneLabel }, ...columns.map((c, i) => ({ value: String(i), label: c }))];
  const hasParts = f.kind === "name" || f.kind === "address";
  const oneNameColumn = f.kind === "name" && fm?.column !== undefined; // -1: chosen, no column picked yet

  // Everything about where the value comes from stays in this one table column: the main choice on
  // top, then any setting on its own line, always as a short label and a full-width control.
  let main: React.ReactNode;
  const lines: { label: string; control: React.ReactNode }[] = [];
  let samples: string[] = [];
  let note: string | undefined;

  if (hasParts) {
    const mode = oneNameColumn ? "one" : fm?.parts && Object.keys(fm.parts).length ? "parts" : "";
    main = (
      <Combobox
        ariaLabel={`How ${f.label} comes from the file`}
        value={mode}
        placeholder={none}
        options={[
          noneOption,
          { value: "parts", label: f.kind === "name" ? "Separate columns" : "A column for each part" },
          ...(f.kind === "name" ? [{ value: "one", label: "Whole name in one column" }] : []),
        ]}
        onChange={(v) => (v === "one" ? set({ column: -1, nameOrder: "first_last" }) : v === "parts" ? set({ parts: { [f.parts![0]!]: -1 } }) : onChange(null))}
      />
    );
    if (oneNameColumn) {
      samples = fm!.column! >= 0 ? cells(fm!.column) : [];
      lines.push({
        label: "Column",
        control: (
          <Combobox
            value={fm!.column! >= 0 ? String(fm!.column) : ""}
            placeholder="Select a column"
            options={columns.map((c, i) => ({ value: String(i), label: c }))}
            onChange={(v) => set({ column: Number(v), nameOrder: fm!.nameOrder })}
          />
        ),
      });
      lines.push({
        label: "Written as",
        control: (
          <Combobox
            value={fm!.nameOrder ?? "first_last"}
            placeholder="Jane Q Doe"
            options={[
              { value: "first_last", label: "Jane Q Doe" },
              { value: "last_first", label: "Doe, Jane Q" },
            ]}
            onChange={(v) => set({ column: fm!.column, nameOrder: v as "first_last" | "last_first" })}
          />
        ),
      });
    } else if (fm?.parts) {
      const order = f.parts ?? [];
      samples = sample.slice(0, CHECK_ROWS).map((r) =>
        order.map((p) => (fm.parts![p] !== undefined && fm.parts![p]! >= 0 ? (r[fm.parts![p]!] ?? "").trim() : "")).filter(Boolean).join(f.kind === "address" ? ", " : " "),
      );
      for (const p of order) {
        const c = fm.parts[p];
        lines.push({
          label: shortPart[p] ?? p,
          control: (
            <Combobox
              ariaLabel={`${partLabel[p] ?? p} of ${f.label}`}
              value={c !== undefined && c >= 0 ? String(c) : ""}
              placeholder={none}
              options={columnOptions(none)}
              onChange={(v) => {
                const parts = { ...(fm.parts ?? {}) };
                if (v === "") delete parts[p];
                else parts[p] = Number(v);
                for (const k of Object.keys(parts)) if (parts[k]! < 0) delete parts[k];
                onChange({ fieldId: f.id, parts: Object.keys(parts).length ? parts : { [p]: -1 } });
              }}
            />
          ),
        });
      }
    }
  } else {
    const value = fm?.fixed !== undefined ? "fixed" : fm?.optionColumns ? "options" : fm?.column !== undefined ? String(fm.column) : "";
    main = (
      <Combobox
        ariaLabel={`Column for ${f.label}`}
        value={value}
        placeholder={none}
        options={[
          noneOption,
          ...columns.map((c, i) => ({ value: String(i), label: c })),
          ...(f.kind !== "file" ? [{ value: "fixed", label: "Same value for every row", extra: true }] : []),
          ...(f.kind === "multi" ? [{ value: "options", label: "A yes/no column for each option", extra: true }] : []),
        ]}
        onChange={(v) => {
          if (v === "") onChange(null);
          else if (v === "fixed") set({ fixed: f.kind === "choice" ? f.options[0]?.value ?? "" : "", separator: f.kind === "multi" ? "," : undefined });
          else if (v === "options") set({ optionColumns: {} });
          else set({ column: Number(v), separator: f.kind === "multi" ? fm?.separator ?? "," : undefined });
        }}
      />
    );
    if (fm?.column !== undefined) samples = cells(fm.column);
    else if (fm?.fixed !== undefined) samples = fm.fixed ? [fm.fixed] : [];

    if (fm?.fixed !== undefined) {
      lines.push({
        label: "Value",
        control:
          f.kind === "choice" ? (
            <Combobox value={fm.fixed} placeholder="Select an option" options={f.options.map((o) => ({ value: o.value, label: o.value }))} onChange={(v) => set({ fixed: v })} />
          ) : (
            <Input className="h-9" value={fm.fixed} placeholder={f.kind === "multi" ? "Options, with commas between" : "The value"} onChange={(e) => set({ fixed: e.target.value, separator: fm.separator })} />
          ),
      });
    } else if (f.kind === "multi" && fm?.optionColumns) {
      for (const o of f.options) {
        lines.push({
          label: o.value,
          control: (
            <Combobox
              value={fm.optionColumns[o.value] !== undefined ? String(fm.optionColumns[o.value]) : ""}
              placeholder="No column"
              options={columnOptions("No column")}
              onChange={(v) => {
                const oc = { ...(fm.optionColumns ?? {}) };
                if (v === "") delete oc[o.value];
                else oc[o.value] = Number(v);
                set({ optionColumns: oc });
              }}
            />
          ),
        });
      }
      note = "Picked: Yes, Y, X, True, 1. Not picked: empty, No, N, False, 0.";
    } else if (f.kind === "multi" && fm?.column !== undefined) {
      lines.push({
        label: "Separator",
        control: (
          <Combobox
            value={fm.separator ?? ","}
            placeholder="Comma"
            options={separators.map((x) => ({ value: x.value, label: x.label }))}
            onChange={(v) => set({ column: fm.column, separator: v, values: fm.values })}
          />
        ),
      });
    } else if (f.kind === "date" && fm?.column !== undefined && (fm.dateOrder || datesNeedOrder(cells(fm.column).filter(Boolean)))) {
      lines.push({
        label: "Format",
        control: (
          <Combobox
            value={fm.dateOrder ?? ""}
            placeholder="Select the format"
            options={[
              { value: "mdy", label: "Month/Day/Year" },
              { value: "dmy", label: "Day/Month/Year" },
            ]}
            onChange={(v) => set({ column: fm.column, dateOrder: (v || undefined) as "mdy" | "dmy" | undefined })}
          />
        ),
      });
    } else if (f.kind === "file" && fm?.column !== undefined) {
      lines.push({
        label: "Files in",
        control:
          files?.location.kind === "web" ? (
            <span className="text-sm text-stone-700">Web links in the file</span>
          ) : (
            <button
              type="button"
              onClick={onPickFiles}
              title={files?.label}
              className={cx(
                "w-full h-9 px-3 flex items-center gap-2 rounded-lg ring-1 bg-white text-sm text-left cursor-pointer hover:ring-stone-300",
                files ? "ring-stone-200 text-stone-800" : "ring-amber-300 text-amber-800",
              )}
            >
              <FolderOpen className="size-4 shrink-0 text-stone-400" />
              <span className="truncate">{files ? shortLabel(files.label) : "Select where the files are"}</span>
            </button>
          ),
      });
    }
  }

  return (
    <tbody>
      <tr className="align-top border-t border-stone-100">
        <td className="px-4 py-3">
          <div className="flex items-start gap-1">
            <span className="font-medium text-stone-900 leading-snug">
              {f.label}
              {f.required && (
                <span className="text-red-600" aria-label="Required" title="Required">
                  {" "}*
                </span>
              )}
            </span>
            <button className="mt-0.5 text-stone-400 hover:text-brand-700 cursor-pointer shrink-0" aria-label={`Details of ${f.label}`} title="Options, rules and settings of this field" onClick={onShow}>
              <Info className="size-3.5" />
            </button>
          </div>
          <div className="text-xs text-stone-500 mt-0.5">{typeText(f)}</div>
          {(f.duplicateCheck || f.secure) && (
            <div className="flex flex-wrap gap-1 mt-1">
              {f.duplicateCheck && <Badge tone="blue">Duplicate check</Badge>}
              {f.secure && <Badge>Secure</Badge>}
            </div>
          )}
        </td>
        <td className="px-3 py-2.5">
          {main}
          {lines.length > 0 && (
            <div className="mt-2 space-y-2">
              {lines.map((l) => (
                <div key={l.label} className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-2">
                  <span className="text-xs text-stone-500 truncate" title={l.label}>{l.label}</span>
                  {l.control}
                </div>
              ))}
            </div>
          )}
          {note && <div className="mt-1.5 text-[11px] text-stone-500 leading-snug">{note}</div>}
        </td>
        <td className="px-3 py-3"><Samples values={samples} secure={f.secure} /></td>
        <td className="px-3 py-3"><FitCell fit={fit} checking={checking} required={required} kind={f.kind} pending={!!fm && !hasSource(fm)} /></td>
      </tr>
    </tbody>
  );
}

const shortPart: Record<string, string> = { first: "First", middle: "Middle", last: "Last", line1: "Line 1", line2: "Line 2", city: "City", state: "State", zip: "Zip", county: "County", country: "Country" };

/** A few distinct values from the column. */
function Samples({ values, secure }: { values: string[]; secure?: boolean }) {
  const distinct = [...new Set(values.filter(Boolean))];
  if (distinct.length === 0) return <span className="text-xs text-stone-300">{values.length ? "Empty in the first rows" : ""}</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {distinct.slice(0, 3).map((v) => (
        <span key={v} className="max-w-full truncate rounded-md bg-stone-100 px-1.5 py-0.5 text-xs text-stone-700">{secure ? mask(v) : v}</span>
      ))}
      {distinct.length > 3 && <span className="text-xs text-stone-400 py-0.5">+{distinct.length - 3} more</span>}
    </div>
  );
}

const mask = (v: string) => (v.length > 4 ? `${"•".repeat(Math.min(6, v.length - 4))}${v.slice(-4)}` : "••••");

function FitLine({ tone, children }: { tone: "green" | "amber" | "red" | "neutral"; children: React.ReactNode }) {
  const Icon = tone === "green" ? Check : tone === "red" ? X : CircleAlert;
  return (
    <div className={cx("flex items-start gap-1.5 text-xs", tone === "green" ? "text-lime-800" : tone === "amber" ? "text-amber-700" : tone === "red" ? "text-red-700" : "text-stone-500")}>
      {tone !== "neutral" && <Icon className="size-3.5 mt-px shrink-0" />}
      <span>{children}</span>
    </div>
  );
}

/** The last two folders of a path say the most: "Pet Profile test load / files". */
const shortLabel = (label: string) => {
  const parts = label.split(/[\\/]/).filter(Boolean);
  return parts.length > 2 ? parts.slice(-2).join(" / ") : label;
};

function FitCell({ fit, checking, required, kind, pending }: { fit: Fit; checking: boolean; required: boolean; kind?: string; pending?: boolean }) {
  if (fit.state === "unmapped") {
    if (required) return <FitLine tone="amber">Required: select a column</FitLine>;
    return pending ? <FitLine tone="amber">Select a column</FitLine> : <FitLine tone="neutral">Not filled</FitLine>;
  }
  if (checking) return <Spinner />;
  if (kind === "file") {
    if (fit.message === "needs-location") return <FitLine tone="amber">Select where the files are</FitLine>;
    const named = fit.total - fit.empty;
    if (fit.state === "ok") return <FitLine tone="green">{named} of {named} found{fit.empty ? ` · ${fit.empty} rows without a file` : ""}</FitLine>;
    return <FitLine tone={fit.state === "none" ? "red" : "amber"}>{fit.bad} of {named} {fit.message}</FitLine>;
  }
  if (fit.state === "ok") {
    return <FitLine tone="green">{fit.empty ? `${fit.total - fit.empty} fit · ${fit.empty} empty` : `All ${fit.total} fit`}</FitLine>;
  }
  if (fit.toMatch)
    return fit.state === "none" ? (
      <FitLine tone="red">None of these values are options of this field. Match them on the next step, or check the column.</FitLine>
    ) : (
      <FitLine tone="amber">{plural(fit.bad, "value")} to match to an option on the next step</FitLine>
    );
  if (fit.state === "none") return <FitLine tone="red">No row fits: {fit.message?.replace(/\.$/, "").toLowerCase()}</FitLine>;
  return <FitLine tone="amber">{fit.bad} of {fit.total - fit.empty} don't fit: {fit.message?.replace(/\.$/, "").toLowerCase()}</FitLine>;
}

function ColumnSelect({ columns, value, none, onChange, compact }: { columns: string[]; value?: number; none: string; onChange: (c: number | undefined) => void; compact?: boolean }) {
  return (
    <Combobox
      size={compact ? "sm" : "md"}
      className={compact ? "w-56!" : undefined}
      value={value === undefined ? "" : String(value)}
      placeholder={none}
      options={[{ value: "", label: none }, ...columns.map((c, i) => ({ value: String(i), label: c }))]}
      onChange={(v) => onChange(v === "" ? undefined : Number(v))}
    />
  );
}

/** "Choice · 6 options", "Date", "Image file". */
function typeText(f: FieldInfo) {
  const kind = f.typeId === 72 ? "Image file" : kindLabel[f.kind ?? ""] ?? "";
  if ((f.kind === "choice" || f.kind === "multi") && f.options.length) return `${kind} · ${plural(f.options.length, "option")}`;
  return kind;
}

// ── Record preview, in a side panel ─────────────────────────────────────────

function PreviewSheet({
  onClose,
  previews,
  fields,
  update,
  recordIds,
  fileName,
}: {
  onClose: () => void;
  previews: RowPreview[] | null;
  fields: FieldInfo[];
  update: boolean;
  recordIds: string[];
  fileName: (f: FieldInfo, row: number) => string;
}) {
  const [row, setRow] = useState(0);
  const p = previews?.[row];
  return (
    <SidePanel
      title={update ? "What each row changes" : "The record each row becomes"}
      subtitle="As Apricot gets it, after the toolkit converts the values"
      label="Preview records"
      onClose={onClose}
      toolbar={
        <div className="flex items-center justify-between">
          <Button size="sm" variant="ghost" disabled={row <= 0} onClick={() => setRow(row - 1)} icon={<ChevronLeft className="size-4" />}>Previous</Button>
          <span className="text-sm text-stone-600 tabular-nums">Row {p?.sheetRow ?? row + 2}</span>
          <Button size="sm" variant="ghost" disabled={!previews || row >= previews.length - 1} onClick={() => setRow(row + 1)}>
            Next <ChevronRight className="size-4" />
          </Button>
        </div>
      }
    >
      {!p && <Spinner />}
      {p && (
        <dl className="space-y-3">
          {update && <Line label="Record ID" value={recordIds[row] ?? ""} />}
          {fields.map((f) => (
            <Line
              key={f.id}
              label={f.label}
              value={f.kind === "file" ? fileName(f, row) || (update ? "(not changed)" : "(no file)") : previewValue(f, p.attrs, update)}
              problem={p.problems.filter((x) => x.fieldId === f.id).map((x) => x.message).join(" ")}
              secure={f.secure}
            />
          ))}
          {p.problems.filter((x) => x.fieldId === RECORD_ID_FIELD || x.fieldId === 0).map((x, i) => (
            <div key={i} className="text-sm text-red-700">{x.message}</div>
          ))}
        </dl>
      )}
    </SidePanel>
  );
}

function Line({ label, value, problem, secure }: { label: string; value: string; problem?: string; secure?: boolean }) {
  return (
    <div className="text-sm">
      <dt className="text-xs text-stone-500">{label}</dt>
      <dd className={cx("break-words", problem ? "text-red-700" : value.startsWith("(") ? "text-stone-400" : "text-stone-900")}>
        {problem || (secure && value && !value.startsWith("(") ? mask(value) : value) || <span className="text-stone-400">(empty)</span>}
      </dd>
    </div>
  );
}

/** The value Apricot gets for a field, from the server's converted attributes. */
function previewValue(f: FieldInfo, attrs: Record<string, unknown>, update: boolean): string {
  const keys = Object.keys(attrs).filter((k) => k === `field_${f.id}` || k.startsWith(`field_${f.id}_`));
  if (keys.length === 0) return update ? "(not changed)" : "(empty)";
  const parts = (f.parts ?? []).map((p) => attrs[`field_${f.id}_${p}`]).filter((v) => v !== undefined) as string[];
  if (parts.length > 0) {
    const shown = parts.filter((v) => v !== "");
    return shown.length ? shown.join(f.kind === "address" ? ", " : " ") : "(cleared)";
  }
  const v = attrs[`field_${f.id}`];
  if (v === "") return "(cleared)";
  if (f.kind === "multi") return String(v).split("|").join(", ");
  if (f.kind === "time") {
    const [h, m] = String(v).split(":").map(Number);
    return `${String(v).slice(0, 5)} (${((h! + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h! < 12 ? "AM" : "PM"})`;
  }
  return String(v);
}
