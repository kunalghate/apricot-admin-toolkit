import { useState } from "react";
import { ArrowRight, FilePlus2, FilePen, Info, ListChecks, ShieldAlert, TableProperties, TriangleAlert } from "lucide-react";
import { FieldsSheet } from "./FieldsOverview";
import { loadSetup } from "./fromJob";
import { Badge, Button, Callout, Card, cx, plural, Spinner } from "../../components/ui";
import { FormList } from "../../components/FormList";
import { fillable, mustHaveValue, type Mode, type Setup } from "./model";
import type { Connection, FieldInfo, FormSummary } from "../../../shared/types";

export function StepSetup({ connection, initial, onNext }: { connection: Connection; initial: Setup | null; onNext: (s: Setup) => void }) {
  const [mode, setMode] = useState<Mode | null>(initial?.mode ?? null);
  const [form, setForm] = useState<FormSummary | null>(initial?.form ?? null);
  const [details, setDetails] = useState<Omit<Setup, "mode" | "form"> | null>(initial ? { fields: initial.fields, sections: initial.sections, programs: initial.programs } : null);
  const [error, setError] = useState<string | null>(null);
  const [forms, setForms] = useState<FormSummary[]>([]);
  const [showAll, setShowAll] = useState(false);

  const pick = async (f: FormSummary) => {
    setForm(f);
    setDetails(null);
    setShowAll(false);
    setError(null);
    try {
      const { fields, sections, programs } = await loadSetup(connection, f, mode ?? "create");
      setDetails({ fields, sections, programs });
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const fields = details?.fields ?? [];
  const canFill = fields.filter(fillable);
  const required = canFill.filter((f) => mustHaveValue(f) && f.kind !== "file");
  const requiredFiles = canFill.filter((f) => f.kind === "file" && f.required);
  const secure = canFill.filter((f) => f.secure);
  const duplicateCheck = fields.filter((f) => f.duplicateCheck && f.active);
  const parent = form && form.parentFormId > 0 ? forms.find((x) => x.id === form.parentFormId) : null;
  // Creating records on a Tier 2 form needs a parent for each row: that comes in a later version.
  const tier2Create = mode === "create" && !!form && form.parentFormId > 0;
  const blocked = tier2Create || (mode === "create" && requiredFiles.length > 0) || canFill.length === 0;

  return (
    <div className="space-y-6">
      <div className="grid sm:grid-cols-2 gap-4">
        <ModeCard
          active={mode === "create"}
          icon={<FilePlus2 className="size-5" />}
          title="Create new records"
          text="Every row of the CSV file becomes a new record. Records created through the API can't be deleted through it."
          onClick={() => setMode("create")}
        />
        <ModeCard
          active={mode === "update"}
          icon={<FilePen className="size-5" />}
          title="Update existing records"
          text="Each row changes the record with the Apricot record ID in that row. The old values are kept, so the changes can be undone."
          onClick={() => setMode("update")}
        />
      </div>

      {mode && (
        <div className="grid md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] gap-6">
          <FormList connection={connection} form={form} onPick={pick} onForms={setForms} />
          <Card className="p-6">
            {!form && (
              <div className="text-sm text-stone-500 py-10 text-center">
                <ListChecks className="size-8 mx-auto mb-3 text-stone-300" />
                Select a form on the left. What it needs then shows here.
              </div>
            )}
            {form && !details && !error && <Spinner label={`Getting the fields of "${form.name}"`} />}
            {error && <Callout tone="red">{error}</Callout>}
            {form && details && (
              <div className="space-y-4">
                <div>
                  <div className="font-semibold text-stone-900">
                    {form.name} <span className="font-mono text-xs font-normal text-stone-400">· form ID {form.id}</span>
                  </div>
                  <div className="text-sm text-stone-500 mt-1">
                    {plural(canFill.length, "field")} the toolkit can fill
                    {mode === "create" && required.length > 0 && <> · {plural(required.length, "required field")}</>}
                    {requiredFiles.length > 0 && <> · {plural(requiredFiles.length, "required file field")}</>}
                  </div>
                </div>

                {parent && (
                  <Callout tone="blue" icon={<Info className="size-4" />}>
                    This is a Tier 2 form under <strong>{parent.name}</strong>.
                  </Callout>
                )}
                {tier2Create && (
                  <Callout tone="amber" icon={<TriangleAlert className="size-4" />} title="Creating Tier 2 records isn't possible yet">
                    Each new Tier 2 record needs its Tier 1 record, and the toolkit can't find those yet. You can update existing Tier 2 records.
                  </Callout>
                )}
                {mode === "create" && requiredFiles.length > 0 && (
                  <Callout tone="amber" icon={<TriangleAlert className="size-4" />} title={`${requiredFiles.map((f) => f.label).join(", ")} ${requiredFiles.length === 1 ? "is a required file field" : "are required file fields"}`}>
                    Apricot doesn't create records through the API while a file field is required. In the Apricot Form Designer, make{" "}
                    {requiredFiles.length === 1 ? "it" : "them"} optional for this upload, then select this form again. After the upload, make{" "}
                    {requiredFiles.length === 1 ? "it" : "them"} required again. The toolkit attaches each record's files right after it creates the record.
                  </Callout>
                )}
                {mode === "update" && requiredFiles.length > 0 && (
                  <Callout tone="neutral" icon={<Info className="size-4" />}>
                    Records with nothing in {requiredFiles.map((f) => f.label).join(", ")} can't be changed until they have a file. To give them one, add a column with the file names.
                  </Callout>
                )}
                {mode === "create" && duplicateCheck.length === 0 && (
                  <Callout tone="amber" icon={<ShieldAlert className="size-4" />} title="This form has no duplicate check">
                    Apricot doesn't stop a second copy of a record on this form. Make sure no row in the CSV file is already in Apricot.
                  </Callout>
                )}
                {canFill.length === 0 && <Callout tone="amber">The toolkit can't fill any field on this form.</Callout>}
                {(() => {
                  const rows = [
                    mode === "create" && required.length > 0 && { label: "Required", tone: "amber" as const, fields: required, meaning: "Every row needs a value." },
                    mode === "create" && duplicateCheck.length > 0 && {
                      label: "Duplicate check",
                      tone: "blue" as const,
                      fields: duplicateCheck,
                      meaning: `Apricot doesn't create a record when ${duplicateCheck.length === 1 ? "this matches" : "these all match"} a record it already has (case is ignored). Those rows show as Already in Apricot.`,
                    },
                    secure.length > 0 && { label: "Secure", tone: "neutral" as const, fields: secure, meaning: "Filled like other fields, but the toolkit can't read them back. Check a few records in Apricot." },
                  ].filter(Boolean) as { label: string; tone: "amber" | "blue" | "neutral"; fields: FieldInfo[]; meaning: string }[];
                  if (rows.length === 0) return null;
                  return (
                    <div className="space-y-4">
                      <dl className="space-y-2">
                        {rows.map((r) => (
                          <div key={r.label} className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-3 items-start">
                            <dt className="text-sm text-stone-500 pt-0.5">{r.label}</dt>
                            <dd className="flex flex-wrap gap-1.5">
                              {r.fields.map((f) => (
                                <Badge key={f.id} tone={r.tone}>{f.label}</Badge>
                              ))}
                            </dd>
                          </div>
                        ))}
                      </dl>
                      <dl className="rounded-xl bg-stone-50 p-3 space-y-1.5 text-xs text-stone-600">
                        {rows.map((r) => (
                          <div key={r.label}>
                            <dt className="inline font-medium text-stone-700">{r.label}: </dt>
                            <dd className="inline">{r.meaning}</dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  );
                })()}
              </div>
            )}
            <div className="flex items-center justify-between gap-3 mt-6">
              {form && details ? (
                <Button variant="secondary" icon={<TableProperties className="size-4" />} onClick={() => setShowAll(true)}>
                  Review all {fields.filter((f) => f.active).length} fields
                </Button>
              ) : (
                <span />
              )}
              <Button
                disabled={!mode || !form || !details || blocked}
                onClick={() => mode && form && details && onNext({ mode, form, ...details })}
                icon={<ArrowRight className="size-4" />}
              >
                Continue
              </Button>
            </div>
          </Card>
        </div>
      )}
      {form && details && <FieldsSheet open={showAll} onClose={() => setShowAll(false)} formName={form.name} fields={details.fields} sections={details.sections} />}
    </div>
  );
}

function fieldList(fields: FieldInfo[], max = 4) {
  const names = fields.map((f) => f.label);
  return new Intl.ListFormat("en", { type: "conjunction" }).format(names.length > max ? [...names.slice(0, max - 1), `${names.length - max + 1} more`] : names);
}



function ModeCard({ active, icon, title, text, onClick }: { active: boolean; icon: React.ReactNode; title: string; text: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="text-left cursor-pointer group" aria-pressed={active}>
      <Card className={cx("p-5 h-full transition", active ? "ring-2 ring-brand-700 bg-brand-50/60" : "group-hover:ring-brand-300")}>
        <div className="flex items-start gap-4">
          <div className={cx("size-10 rounded-xl grid place-items-center shrink-0", active ? "bg-brand-800 text-white" : "bg-brand-100 text-brand-700")}>{icon}</div>
          <div>
            <div className="font-semibold text-stone-900">{title}</div>
            <p className="text-sm text-stone-500 mt-1 leading-relaxed">{text}</p>
          </div>
        </div>
      </Card>
    </button>
  );
}
