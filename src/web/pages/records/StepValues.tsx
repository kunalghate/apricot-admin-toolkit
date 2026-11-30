import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Check, ChevronDown, ChevronRight, CircleAlert } from "lucide-react";
import { api } from "../../api";
import { Badge, Button, Callout, Card, plural, Spinner } from "../../components/ui";
import { DataTable } from "../../components/DataTable";
import { Combobox } from "../../components/Combobox";
import { fieldMapOf, fieldsNeedingValues, looseKey, optionFor, setFieldMap, type Draft } from "./model";
import type { FieldInfo, FieldMap } from "../../../shared/types";

// Special choices in the value lists (option texts are used as they are).
const LEAVE_EMPTY = "\u0000empty";
const KEEP = "\u0000keep";

interface ColumnValues {
  values: { value: string; rows: number }[];
  distinct: number;
}

export function StepValues({
  draft,
  setDraft,
  onBack,
  onNext,
  onShowField,
}: {
  draft: Draft;
  setDraft: (d: Draft) => void;
  onBack: () => void;
  onNext: () => void;
  onShowField: (id: number) => void;
}) {
  const fields = fieldsNeedingValues(draft.setup, draft.mapping);
  const [data, setData] = useState<Record<number, ColumnValues | { error: string }>>({});
  // Close matches the user hasn't confirmed yet, by field.
  const [unconfirmed, setUnconfirmed] = useState<Record<number, string[]>>({});
  // Fields whose values all match an option are folded; the user can open them.
  const [opened, setOpened] = useState<Set<number>>(new Set());

  useEffect(() => {
    // Read every column first, then pre-fill close matches ("Femal" → "Female") in one change,
    // marked for the user to check.
    Promise.all(
      fields.map(async (f) => {
        const fm = fieldMapOf(draft.mapping, f.id)!;
        try {
          const v = await api.columnValues(draft.sheet.id, fm.column!, f.kind === "multi" ? fm.separator ?? "," : undefined, draft.mapping.emptyValues);
          return { f, fm, v };
        } catch (e) {
          return { f, fm, error: (e as Error).message };
        }
      }),
    ).then((results) => {
      let mapping = draft.mapping;
      const loaded: Record<number, ColumnValues | { error: string }> = {};
      const close: Record<number, string[]> = {};
      for (const r of results) {
        if (!r.v) {
          loaded[r.f.id] = { error: r.error! };
          continue;
        }
        loaded[r.f.id] = r.v;
        const values = { ...(r.fm.values ?? {}) };
        for (const { value } of r.v.values) {
          const k = looseKey(value);
          if (k in values) continue;
          const m = optionFor(r.f, value);
          if (m?.how === "close") {
            values[k] = m.option;
            (close[r.f.id] ??= []).push(k);
          }
        }
        mapping = setFieldMap(mapping, { ...r.fm, values }, r.f.id);
      }
      setData(loaded);
      setUnconfirmed(close);
      if (Object.keys(close).length) setDraft({ ...draft, mapping });
    });
  }, []);

  const set = (f: FieldInfo, key: string, choice: string) => {
    const fm = fieldMapOf(draft.mapping, f.id)!;
    const values = { ...(fm.values ?? {}) };
    if (choice === KEEP) delete values[key];
    else values[key] = choice === LEAVE_EMPTY ? "" : choice;
    setUnconfirmed((u) => ({ ...u, [f.id]: (u[f.id] ?? []).filter((k) => k !== key) }));
    const next: FieldMap = { ...fm, values };
    setDraft({ ...draft, mapping: setFieldMap(draft.mapping, next, f.id) });
  };

  // A value is open when it matches no option, has no choice, and the field doesn't keep other answers.
  const openValues = (f: FieldInfo) => {
    const d = data[f.id];
    if (!d || "error" in d) return [];
    const fm = fieldMapOf(draft.mapping, f.id)!;
    return d.values.filter(({ value }) => {
      const k = looseKey(value);
      if (fm.values && k in fm.values) return false;
      if (optionFor(f, value)?.how === "exact") return false;
      return f.props.allow_other !== "1";
    });
  };
  const loading = fields.some((f) => !data[f.id]);
  // Nothing to do: every value matches an option exactly.
  function needsNothing(f: FieldInfo) {
    const d = data[f.id];
    if (!d || "error" in d) return false;
    const fm = fieldMapOf(draft.mapping, f.id)!;
    return d.values.every((v) => stateOf(f, fm, v.value, unconfirmed[f.id] ?? []) === "matches");
  }
  const open = fields.reduce((n, f) => n + openValues(f).length, 0);
  const toConfirm = Object.values(unconfirmed).reduce((n, l) => n + l.length, 0);

  return (
    <div className="space-y-6">
      <p className="text-sm text-stone-600">
        Apricot needs each answer as one of the field's options, spelled the way Apricot spells it. Values that match an option are matched already, with case
        and spaces ignored. Select an option for the others.
      </p>
      {[...fields]
        .sort((a, b) => Number(needsNothing(a)) - Number(needsNothing(b))) // fields that need a choice first
        .map((f) => {
        const d = data[f.id];
        const fm = fieldMapOf(draft.mapping, f.id)!;
        const folded = needsNothing(f) && !opened.has(f.id);
        const toggle = () =>
          setOpened((prev) => {
            const next = new Set(prev);
            if (next.has(f.id)) next.delete(f.id);
            else next.add(f.id);
            return next;
          });
        if (folded && d && !("error" in d))
          return (
            <Card key={f.id} className="px-5 py-3.5">
              <button className="w-full flex items-center gap-3 text-left cursor-pointer" onClick={toggle}>
                <ChevronRight className="size-4 text-stone-400" />
                <span className="font-semibold text-stone-900">{f.label}</span>
                <span className="text-sm text-lime-800 flex items-center gap-1">
                  <Check className="size-4" /> {d.values.length === 1 ? "The value matches an option" : `All ${d.values.length} values match an option`}
                </span>
                <span className="ml-auto text-xs text-stone-500">Show values</span>
              </button>
            </Card>
          );
        return (
          <Card key={f.id} className="p-5">
            <div className="flex items-baseline justify-between gap-4 flex-wrap">
              <div className="font-semibold text-stone-900 flex items-center gap-2">
                {needsNothing(f) && (
                  <button className="text-stone-400 cursor-pointer" aria-label="Fold" onClick={toggle}>
                    <ChevronDown className="size-4" />
                  </button>
                )}
                {f.label}
                <button className="text-xs font-normal text-stone-500 hover:text-brand-700 underline underline-offset-2 cursor-pointer" onClick={() => onShowField(f.id)}>
                  Field details
                </button>
              </div>
              <div className="text-xs text-stone-500">
                From the column {draft.sheet.columns[fm.column!]}
                {f.kind === "multi" && " · several answers in a cell are matched one by one"}
              </div>
            </div>
            {f.props.allow_other === "1" && (
              <p className="text-xs text-stone-500 mt-1">This field accepts other answers too. A value without an option goes into Apricot as it's written.</p>
            )}
            {!d && <div className="mt-4"><Spinner label="Reading the column…" /></div>}
            {d && "error" in d && <div className="mt-4"><Callout tone="red">{d.error}</Callout></div>}
            {d && !("error" in d) && (
              <>
                <div className="mt-4">
                  <DataTable<{ value: string; rows: number }>
                    className="shadow-none"
                    rows={d.values}
                    rowKey={(v) => looseKey(v.value) || v.value}
                    initialSort={{ id: "rows", dir: "desc" }}
                    searchText={(v) => v.value}
                    searchable={d.values.length > 10}
                    searchPlaceholder="Find a value"
                    pageSize={100}
                    maxHeight="28rem"
                    columns={[
                      { id: "value", header: "In the CSV file", sortValue: (v) => v.value, cell: (v) => <span className="text-stone-800 break-all">{v.value}</span> },
                      { id: "rows", header: "Rows", align: "right", width: "6rem", sortValue: (v) => v.rows, cell: (v) => <span className="text-stone-500">{v.rows.toLocaleString()}</span> },
                      {
                        id: "apricot",
                        header: "In Apricot",
                        width: "45%",
                        filter: d.values.length <= 10 ? undefined : {
                          label: "Show",
                          value: (v) => stateOf(f, fm, v.value, unconfirmed[f.id] ?? []),
                          options: [
                            { value: "needs", label: "Needs a choice" },
                            { value: "check", label: "To check" },
                            { value: "matches", label: "Matches an option" },
                            { value: "chosen", label: "Chosen" },
                            { value: "kept", label: "Kept as written" },
                          ],
                        },
                        cell: (v) => {
                          const k = looseKey(v.value);
                          const state = stateOf(f, fm, v.value, unconfirmed[f.id] ?? []);
                          const chosen = fm.values?.[k];
                          if (state === "matches")
                            return (
                              <span className="text-stone-700">
                                {optionFor(f, v.value)!.option} <Badge tone="green">Matches</Badge>
                              </span>
                            );
                          return (
                            <div className="flex items-center gap-2">
                              <div className="flex-1">
                                <Combobox
                                  className={state === "needs" ? "ring-2! ring-amber-400!" : undefined}
                                  value={chosen === undefined ? "" : chosen === "" ? LEAVE_EMPTY : chosen}
                                  placeholder={f.props.allow_other === "1" ? `Keep as written: ${v.value}` : "Select an option"}
                                  options={[
                                    { value: "", label: f.props.allow_other === "1" ? `Keep as written: ${v.value}` : "Select an option", disabled: f.props.allow_other !== "1" },
                                    ...f.options.map((o) => ({ value: o.value, label: o.value })),
                                    { value: LEAVE_EMPTY, label: "Leave the field empty", extra: true },
                                  ]}
                                  onChange={(x) => set(f, k, x || KEEP)}
                                />
                              </div>
                              {state === "check" && <Badge tone="apricot">Check</Badge>}
                            </div>
                          );
                        },
                      },
                    ]}
                  />
                </div>
                {d.distinct > d.values.length && (
                  <p className="text-xs text-stone-500 mt-3">
                    The column has {d.distinct.toLocaleString()} different values. These are the {d.values.length} most common. Rows with other values that match no option show as problems in the check.
                  </p>
                )}
              </>
            )}
          </Card>
        );
      })}
      {!loading && (open > 0 || toConfirm > 0) && (
        <div className="text-sm text-stone-600 flex items-start gap-2">
          <CircleAlert className="size-4 text-amber-500 mt-0.5 shrink-0" />
          <div>
            {open > 0
              ? `Select an option for ${plural(open, "value")}, or select Leave the field empty.`
              : `Check ${plural(toConfirm, "value")} marked Check. They were matched by a similar spelling.`}
            {open === 0 && (
              <Button size="sm" variant="secondary" className="ml-3" onClick={() => setUnconfirmed({})}>
                They're right
              </Button>
            )}
          </div>
        </div>
      )}
      <div className="flex justify-between">
        <Button variant="ghost" icon={<ArrowLeft className="size-4" />} onClick={onBack}>Back</Button>
        <Button disabled={loading || open > 0 || toConfirm > 0} onClick={onNext} icon={<ArrowRight className="size-4" />}>Continue</Button>
      </div>
    </div>
  );
}

/** Where a spreadsheet value stands: matches an option, chosen, kept as written, to check, or needs a choice. */
function stateOf(f: FieldInfo, fm: FieldMap, value: string, unconfirmed: string[]) {
  const k = looseKey(value);
  const chosen = fm.values?.[k];
  if (chosen === undefined && optionFor(f, value)?.how === "exact") return "matches";
  if (unconfirmed.includes(k)) return "check";
  if (chosen !== undefined) return "chosen";
  return f.props.allow_other === "1" ? "kept" : "needs";
}
