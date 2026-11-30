import { useMemo, useState } from "react";
import { ArrowRight, ImageIcon, Info, Paperclip } from "lucide-react";
import { api } from "../../api";
import { Badge, Button, Callout, Card, cx, Spinner } from "../../components/ui";
import { FormList } from "../../components/FormList";
import { isAttachmentField, isImageField, isMultiAttachmentField } from "../../../shared/fields";
import type { Connection, FieldInfo, FormSummary } from "../../../shared/types";
import type { Target } from "./AttachFiles";

export function StepForm({ connection, initial, onNext }: { connection: Connection; initial: Target | null; onNext: (t: Target) => void }) {
  const [forms, setForms] = useState<FormSummary[] | null>(null);
  const [form, setForm] = useState<FormSummary | null>(initial?.form ?? null);
  const [fields, setFields] = useState<FieldInfo[] | null>(initial?.fields ?? null);
  const [fieldsError, setFieldsError] = useState<string | null>(null);
  const [fileFieldId, setFileFieldId] = useState<number | null>(initial?.fileField.id ?? null);

  const pick = async (f: FormSummary) => {
    setForm(f);
    setFields(null);
    setFieldsError(null);
    setFileFieldId(null);
    try {
      const list = await api.fields(connection.id, f.id);
      setFields(list);
      const attach = list.filter((x) => x.active && isAttachmentField(x));
      if (attach.length === 1) setFileFieldId(attach[0]!.id);
    } catch (e) {
      setFieldsError((e as Error).message);
    }
  };

  const formNames = useMemo(() => new Map(forms?.map((f) => [f.id, f.name])), [forms]);

  const attachFields = (fields ?? []).filter((f) => f.active && isAttachmentField(f));
  const multiFields = (fields ?? []).filter((f) => f.active && isMultiAttachmentField(f));
  const chosen = attachFields.find((f) => f.id === fileFieldId);

  return (
    <div className="grid md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] gap-6">
      <FormList connection={connection} form={form} onPick={pick} onForms={setForms} />
      <Card className="p-6">
        <div className="text-sm font-medium text-stone-800 mb-4">
          Select the file field
          {form && (
            <span className="text-stone-500 font-normal">
              {" "}on {form.name} <span className="font-mono text-xs text-stone-400">· form ID {form.id}</span>
            </span>
          )}
        </div>
        {!form && (
          <div className="text-sm text-stone-500 py-10 text-center">
            <Paperclip className="size-8 mx-auto mb-3 text-stone-300" />
            Select a form on the left. Its file fields and image fields then show here.
          </div>
        )}
        {form && !fields && !fieldsError && <Spinner label={`Getting the fields of "${form.name}"`} />}
        {fieldsError && <Callout tone="red">{fieldsError}</Callout>}
        {form && fields && (
          <div className="space-y-4">
            {form.parentFormId > 0 && (
              <Callout tone="blue" icon={<Info className="size-4" />}>
                This is a Tier 2 form under <strong>{formNames.get(form.parentFormId) ?? "a different form"}</strong>. The toolkit
                attaches the files to the records of this form, not to the {formNames.get(form.parentFormId) ?? "Tier 1"} records.
              </Callout>
            )}
            {attachFields.length === 0 ? (
              <Callout tone="amber" title="This form has no file fields">
                {multiFields.length > 0
                  ? "This form has only multi-file fields. The Apricot API can't upload files to multi-file fields."
                  : "Select a different form, or add a file field to this form in the Apricot Form Designer."}
              </Callout>
            ) : (
              <div className="space-y-2">
                {attachFields.map((f) => (
                  <label
                    key={f.id}
                    className={cx(
                      "flex items-center gap-3 rounded-xl p-4 ring-1 cursor-pointer transition",
                      fileFieldId === f.id ? "ring-2 ring-brand-700 bg-brand-50" : "ring-stone-200 hover:ring-stone-300",
                    )}
                  >
                    <input type="radio" className="accent-brand-800 size-4" checked={fileFieldId === f.id} onChange={() => setFileFieldId(f.id)} />
                    {isImageField(f) ? <ImageIcon className="size-4 text-stone-400" /> : <Paperclip className="size-4 text-stone-400" />}
                    <span className="flex-1 font-medium text-sm">
                      {f.label} <span className="ml-1 font-normal font-mono text-xs text-stone-400">ID {f.id}</span>
                    </span>
                    {isImageField(f) && <Badge tone="blue">Image field</Badge>}
                    {f.required && <Badge tone="amber">Required</Badge>}
                    {f.hidden && <Badge>Hidden</Badge>}
                  </label>
                ))}
                {multiFields.map((f) => (
                  <div key={f.id} className="flex items-center gap-3 rounded-xl p-4 ring-1 ring-stone-100 text-stone-400" title="The Apricot API can't upload files to multi-file fields.">
                    <span className="size-4" />
                    <Paperclip className="size-4" />
                    <span className="flex-1 text-sm">{f.label}</span>
                    <Badge>Multi-file field (not supported by the API)</Badge>
                  </div>
                ))}
                <p className="text-xs text-stone-500 pt-1">
                  A file field holds one file for each record. To attach files to more fields, use a spreadsheet on the next step.
                </p>
              </div>
            )}
          </div>
        )}
        <div className="flex justify-end mt-6">
          <Button disabled={!chosen} onClick={() => chosen && form && fields && onNext({ form, fields, fileField: chosen })} icon={<ArrowRight className="size-4" />}>
            Continue
          </Button>
        </div>
      </Card>
    </div>
  );
}
