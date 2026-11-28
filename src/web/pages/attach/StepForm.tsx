import { useEffect, useMemo, useState } from "react";
import { ArrowRight, ChevronDown, ChevronRight, CornerDownRight, FileText, ImageIcon, Info, Paperclip, Search } from "lucide-react";
import { api } from "../../api";
import { Badge, Button, Callout, Card, cx, Input, Spinner } from "../../components/ui";
import { isAttachmentField, isImageField, isMultiAttachmentField } from "../../../shared/fields";
import type { Connection, FieldInfo, FormSummary } from "../../../shared/types";
import type { Target } from "./AttachFiles";

export function StepForm({ connection, initial, onNext }: { connection: Connection; initial: Target | null; onNext: (t: Target) => void }) {
  const [forms, setForms] = useState<FormSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [form, setForm] = useState<FormSummary | null>(initial?.form ?? null);
  const [fields, setFields] = useState<FieldInfo[] | null>(initial?.fields ?? null);
  const [fieldsError, setFieldsError] = useState<string | null>(null);
  const [fileFieldId, setFileFieldId] = useState<number | null>(initial?.fileField.id ?? null);
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set());
  const toggle = (id: number) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  useEffect(() => {
    api.forms(connection.id).then(setForms).catch((e) => setError(e.message));
  }, [connection.id]);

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
  // Tier 1 forms with their Tier 2 forms nested underneath. When searching, a Tier 1 form
  // stays visible if any of its Tier 2 forms match, so the hierarchy is never lost.
  const tree = useMemo(() => {
    const all = forms ?? [];
    const ids = new Set(all.map((f) => f.id));
    const q = query.trim().toLowerCase();
    const hit = (f: FormSummary) => !q || f.name.toLowerCase().includes(q) || String(f.id) === q;
    const roots = all.filter((f) => !f.parentFormId || !ids.has(f.parentFormId));
    return roots
      .map((root) => {
        const kids = root.parentFormId ? [] : all.filter((f) => f.parentFormId === root.id);
        const rootHit = hit(root);
        const shownKids = rootHit ? kids : kids.filter(hit);
        return { root, kids: shownKids, total: kids.length, visible: rootHit || shownKids.length > 0, dim: !rootHit };
      })
      .filter((g) => g.visible);
  }, [forms, query]);
  // Tier 1 forms that have Tier 2 forms come first, so the hierarchy is visible straight away.
  const groups = tree.filter((g) => g.total > 0);
  const singles = tree.filter((g) => g.total === 0);

  const attachFields = (fields ?? []).filter((f) => f.active && isAttachmentField(f));
  const multiFields = (fields ?? []).filter((f) => f.active && isMultiAttachmentField(f));
  const chosen = attachFields.find((f) => f.id === fileFieldId);

  return (
    <div className="grid md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] gap-6">
      <Card className="p-4 flex flex-col max-h-[max(460px,calc(100vh-240px))]">
        <div className="text-sm font-medium text-stone-800 px-1 mb-2">1. Select a form</div>
        <div className="relative mb-3">
          <Search className="size-4 absolute left-3 top-3 text-stone-400" />
          <Input className="pl-9" placeholder="Find a form" value={query} onChange={(e) => setQuery(e.target.value)} autoFocus />
        </div>
        {error && <Callout tone="red">{error}</Callout>}
        {!forms && !error && <div className="p-3"><Spinner label="Loading forms…" /></div>}
        <div className="overflow-y-auto -mx-1 px-1 space-y-0.5">
          {groups.length > 0 && <SectionLabel>With Tier 2 forms</SectionLabel>}
          {groups.map(({ root, kids, total, dim }) => {
            // Searching, or a selected Tier 2 form, always shows its group open.
            const open = !collapsed.has(root.id) || !!query.trim() || kids.some((k) => k.id === form?.id);
            return (
              <div key={root.id}>
                <FormRow form={root} selected={form?.id === root.id} dim={dim} onPick={pick} kidsCount={total} open={open} onToggle={() => toggle(root.id)} />
                {open && kids.length > 0 && (
                  <div className="ml-5 pl-3 border-l border-stone-200 space-y-0.5 mb-1">
                    {kids.map((k) => (
                      <FormRow key={k.id} form={k} selected={form?.id === k.id} onPick={pick} child />
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          {groups.length > 0 && singles.length > 0 && <SectionLabel>Other forms</SectionLabel>}
          {singles.map(({ root, dim }) => (
            <FormRow key={root.id} form={root} selected={form?.id === root.id} dim={dim} onPick={pick} orphanParent={root.parentFormId ? root.parentFormId : 0} />
          ))}
          {forms && tree.length === 0 && <div className="text-sm text-stone-500 p-3">No form name has "{query}" in it.</div>}
        </div>
      </Card>

      <Card className="p-6">
        <div className="text-sm font-medium text-stone-800 mb-4">
          2. Select the file field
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
                  ? "This form has only multi-file fields. The Apricot API cannot upload files to multi-file fields."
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
                  <div key={f.id} className="flex items-center gap-3 rounded-xl p-4 ring-1 ring-stone-100 text-stone-400" title="The Apricot API cannot upload files to multi-file fields.">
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

function FormRow({
  form,
  selected,
  onPick,
  child,
  dim,
  orphanParent,
  kidsCount,
  open,
  onToggle,
}: {
  form: FormSummary;
  selected: boolean;
  onPick: (f: FormSummary) => void;
  child?: boolean;
  dim?: boolean;
  orphanParent?: number;
  kidsCount?: number;
  open?: boolean;
  onToggle?: () => void;
}) {
  const Icon = child ? CornerDownRight : FileText;
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onPick(form)}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && onPick(form)}
      className={cx(
        "w-full text-left rounded-lg px-3 py-2 text-sm flex items-center gap-2.5 cursor-pointer transition-colors",
        selected ? "bg-brand-50 text-brand-900 ring-1 ring-brand-200" : "hover:bg-stone-50",
        dim && !selected && "text-stone-500",
      )}
    >
      {onToggle ? (
        <button
          className="-ml-1 size-5 grid place-items-center rounded text-stone-500 hover:bg-stone-200/70 cursor-pointer shrink-0"
          aria-label={open ? `Hide the Tier 2 forms of ${form.name}` : `Show the Tier 2 forms of ${form.name}`}
          onClick={(e) => {
            e.stopPropagation();
            onToggle();
          }}
        >
          <Chevron className="size-4" />
        </button>
      ) : (
        <Icon className={cx("size-4 shrink-0", child ? "text-stone-300" : "text-stone-400")} />
      )}
      <span className={cx("flex-1 min-w-0 truncate", !child && "font-medium")}>{form.name}</span>
      {kidsCount ? <span className="text-xs text-stone-400 whitespace-nowrap">{kidsCount} Tier 2 {kidsCount === 1 ? "form" : "forms"}</span> : null}
      {orphanParent ? (
        <span title="A Tier 2 form whose Tier 1 form this Apricot user cannot see (it may be inactive or restricted).">
          <Badge>Tier 2</Badge>
        </span>
      ) : null}
      <span className="font-mono text-[11px] text-stone-400 tabular-nums">{form.id}</span>
    </div>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return <div className="px-3 pt-3 pb-1 text-[11px] font-medium uppercase tracking-wide text-stone-400 first:pt-1">{children}</div>;
}
