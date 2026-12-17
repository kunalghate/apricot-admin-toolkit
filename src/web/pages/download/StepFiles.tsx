// Step 1: the form, then its file fields and those of its Tier 2 forms, all ticked.
import { useMemo, useState } from "react";
import { ImageIcon, Info, Paperclip } from "lucide-react";
import { api } from "../../api";
import { Badge, Callout, Card, cx, Spinner } from "../../components/ui";
import { StepBar, StepTitle } from "../../components/StepNav";
import { FormList } from "../../components/FormList";
import { isAttachmentField, isImageField, isMultiAttachmentField } from "../../../shared/fields";
import type { Connection, FieldInfo, FormSummary } from "../../../shared/types";

/** A form with its file fields. */
export interface FormFiles {
  form: FormSummary;
  fields: FieldInfo[];
  multi: FieldInfo[];
  /** Every active field, for naming records. */
  all: FieldInfo[];
}

export interface Which {
  top: FormFiles;
  /** Tier 2 forms under the top form that have file fields. Empty for a Tier 2 form. */
  subs: FormFiles[];
  /** Chosen field IDs, on any of the forms. */
  chosen: Set<number>;
  /** The top form's parent, for a Tier 2 form. */
  parentName?: string;
}

export function StepFiles({ connection, initial, onNext }: { connection: Connection; initial: Which | null; onNext: (w: Which) => void }) {
  const [forms, setForms] = useState<FormSummary[] | null>(null);
  const [form, setForm] = useState<FormSummary | null>(initial?.top.form ?? null);
  const [which, setWhich] = useState<Which | null>(initial);
  const [error, setError] = useState<string | null>(null);

  const filesOf = async (f: FormSummary): Promise<FormFiles> => {
    const all = (await api.fields(connection.id, f.id)).filter((x) => x.active);
    return { form: f, fields: all.filter(isAttachmentField), multi: all.filter(isMultiAttachmentField), all };
  };

  const pick = async (f: FormSummary) => {
    setForm(f);
    setWhich(null);
    setError(null);
    try {
      const kids = f.parentFormId ? [] : (forms ?? []).filter((k) => k.parentFormId === f.id);
      const [top, ...subs] = await Promise.all([filesOf(f), ...kids.map(filesOf)]);
      const withFiles = subs.filter((s) => s.fields.length + s.multi.length > 0);
      const chosen = new Set([top!, ...withFiles].flatMap((x) => x.fields.map((fi) => fi.id)));
      setWhich({ top: top!, subs: withFiles, chosen, parentName: f.parentFormId ? forms?.find((p) => p.id === f.parentFormId)?.name : undefined });
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const toggle = (id: number) =>
    setWhich((w) => {
      if (!w) return w;
      const chosen = new Set(w.chosen);
      if (chosen.has(id)) chosen.delete(id);
      else chosen.add(id);
      return { ...w, chosen };
    });

  const count = which?.chosen.size ?? 0;
  const hasFields = which && which.top.fields.length + which.subs.reduce((n, s) => n + s.fields.length, 0) > 0;
  const formNames = useMemo(() => new Map(forms?.map((f) => [f.id, f.name])), [forms]);

  return (
    <div>
      <StepTitle title="Which files do you want?">Choose the form, then the file fields to download from.</StepTitle>
      <div className="grid md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] gap-6">
        <FormList connection={connection} form={form} onPick={pick} onForms={setForms} />
        <Card className="p-6">
          {!form && (
            <div className="text-sm text-stone-500 py-10 text-center">
              <Paperclip className="size-8 mx-auto mb-3 text-stone-300" />
              Select a form on the left. Its file fields and image fields then show here.
            </div>
          )}
          {form && !which && !error && <Spinner label={`Getting the fields of "${form.name}"`} />}
          {error && <Callout tone="red">{error}</Callout>}
          {which && (
            <div className="space-y-5">
              {which.top.form.parentFormId > 0 && (
                <Callout tone="blue" icon={<Info className="size-4" />}>
                  This is a Tier 2 form under <strong>{formNames.get(which.top.form.parentFormId) ?? "another form"}</strong>. The files are saved in a
                  folder for each {formNames.get(which.top.form.parentFormId) ?? "Tier 1"} record.
                </Callout>
              )}
              <FieldGroup title={which.top.form.name} f={which.top} chosen={which.chosen} toggle={toggle} />
              {which.subs.length > 0 && (
                <div className="space-y-4 border-t border-stone-100 pt-4">
                  <div className="text-xs text-stone-500">
                    Tier 2 forms under {which.top.form.name}. Their files are saved with the {which.top.form.name} record they belong to.
                  </div>
                  {which.subs.map((s) => (
                    <FieldGroup key={s.form.id} title={s.form.name} f={s} chosen={which.chosen} toggle={toggle} tier2 />
                  ))}
                </div>
              )}
              {!hasFields && (
                <Callout tone="amber" title="This form has no file fields">
                  {which.top.multi.length > 0
                    ? "This form has only multi-file fields. The toolkit can't download from multi-file fields yet."
                    : "Select a different form."}
                </Callout>
              )}
            </div>
          )}
        </Card>
      </div>
      <StepBar
        next="Next: the records"
        missing={!form ? "Choose the form first." : !which ? null : !hasFields ? "This form has no file fields." : count === 0 ? "Choose at least one file field." : null}
        onNext={() => which && onNext(which)}
      />
    </div>
  );
}

function FieldGroup({ title, f, chosen, toggle, tier2 }: { title: string; f: FormFiles; chosen: Set<number>; toggle: (id: number) => void; tier2?: boolean }) {
  if (f.fields.length + f.multi.length === 0) return null;
  return (
    <div>
      <div className="text-sm font-medium text-stone-800 mb-2 flex items-center gap-2">
        {title}
        {tier2 && <Badge>Tier 2</Badge>}
      </div>
      <div className="space-y-1.5">
        {f.fields.map((fi) => (
          <label
            key={fi.id}
            className={cx(
              "flex items-center gap-3 rounded-xl px-4 py-3 ring-1 cursor-pointer transition",
              chosen.has(fi.id) ? "ring-brand-300 bg-brand-50/60" : "ring-stone-200 hover:ring-stone-300",
            )}
          >
            <input type="checkbox" className="accent-brand-800 size-4" checked={chosen.has(fi.id)} onChange={() => toggle(fi.id)} />
            {isImageField(fi) ? <ImageIcon className="size-4 text-stone-400" /> : <Paperclip className="size-4 text-stone-400" />}
            <span className="flex-1 text-sm font-medium">{fi.label}</span>
            {isImageField(fi) && <Badge tone="blue">Image field</Badge>}
          </label>
        ))}
        {f.multi.map((fi) => (
          <div key={fi.id} className="flex items-center gap-3 rounded-xl px-4 py-3 ring-1 ring-stone-100 text-stone-400" title="The toolkit can't download from multi-file fields yet.">
            <span className="size-4" />
            <Paperclip className="size-4" />
            <span className="flex-1 text-sm">{fi.label}</span>
            <Badge>Multi-file field (not supported yet)</Badge>
          </div>
        ))}
      </div>
    </div>
  );
}
