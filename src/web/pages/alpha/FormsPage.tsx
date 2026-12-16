// ALPHA: the forms designed in the toolkit. Open one to change it or create it in Apricot, make a
// copy to start a new form from it, or delete it. The designer is CreateForm.tsx.
import { useEffect, useRef, useState } from "react";
import { CopyPlus, Download, FileUp, FlaskConical, LayoutTemplate, Plus, Trash2 } from "lucide-react";
import { api } from "../../api";
import { Badge, Button, Callout, Chip, OrgBadge, PageHeader, plural, Spinner } from "../../components/ui";
import { DataTable } from "../../components/DataTable";
import { useConfirm } from "../../components/Dialog";
import { Modal } from "../../components/Overlay";
import { Combobox } from "../../components/Combobox";
import { importForm } from "./import";
import { SAMPLE_FORMS, type SampleForm } from "./samples";
import { when } from "../jobs/status";
import { afterSaves } from "./CreateForm";
import { readDesignFile } from "../../../formkit/designfile";
import type { Connection, FormDesignSummary, FormSummary } from "../../../shared/types";

export function FormsPage({ connection, open, create }: { connection: Connection; open: (id: string) => void; create: () => void }) {
  const [importing, setImporting] = useState(false);
  const [designs, setDesigns] = useState<FormDesignSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const confirm = useConfirm();
  const fileInput = useRef<HTMLInputElement>(null);
  const [opened, setOpened] = useState<{ names: string[]; notes: string[] } | null>(null);
  const [opening, setOpening] = useState(false);

  const load = () => api.designs().then(setDesigns).catch((e) => setError((e as Error).message));
  useEffect(() => {
    // Coming from the designer, its last change may still be on its way.
    afterSaves().then(load);
  }, []);

  const copy = async (d: FormDesignSummary) => {
    setBusy(d.id);
    setError(null);
    try {
      open((await api.copyDesign(d.id)).id);
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  };
  const remove = async (d: FormDesignSummary) => {
    const ok = await confirm({
      title: `Delete ${d.name || "this form"}?`,
      body: d.made.length
        ? `It's removed from the toolkit only. The ${plural(d.made.length, "form")} created in Apricot from it stay${d.made.length === 1 ? "s" : ""} there.`
        : "It's removed from the toolkit. It was never created in Apricot.",
      confirmLabel: "Delete",
      tone: "danger",
    });
    if (!ok) return;
    setError(null);
    try {
      await api.removeDesign(d.id);
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  // A file from the Apricot form builder skill (-designs.json) or a form spec: each form becomes a saved form here.
  const openFile = async (file: File) => {
    setError(null);
    setOpened(null);
    setOpening(true);
    try {
      let input: unknown;
      try {
        input = JSON.parse((await file.text()).replace(/^\uFEFF/, ""));
      } catch {
        throw new Error(`${file.name} isn't a form file: it can't be read as JSON.`);
      }
      const { designs: list, notes } = readDesignFile(input, await api.forms(connection.id));
      const names: string[] = [];
      for (const d of list) names.push((await api.addDesign(connection.id, d)).name);
      await load();
      setOpened({ names, notes });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setOpening(false);
    }
  };

  return (
    <div className="animate-fade-up">
      <PageHeader
        title={<span className="flex items-center gap-3">Forms <Badge tone="amber"><FlaskConical className="size-3" /> Alpha</Badge></span>}
        subtitle="Sample forms to start from, and the forms you design. Open one of yours to change it or create it in Apricot. Changes are saved as you make them."
        actions={
          <>
            <Button variant="secondary" icon={<Download className="size-4" />} onClick={() => setImporting(true)}>Import from Apricot</Button>
            <Button variant="secondary" icon={<FileUp className="size-4" />} loading={opening} onClick={() => fileInput.current?.click()} title="A file from the Apricot form builder for Claude">Open a design file</Button>
            <input
              ref={fileInput}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void openFile(f);
              }}
            />
            <Button icon={<Plus className="size-4" />} onClick={create}>New form</Button>
          </>
        }
      />
      {error && <div className="mb-4"><Callout tone="red">{error}</Callout></div>}
      {opened && (
        <div className="mb-4">
          <Callout tone="green" title={`Added ${opened.names.length === 1 ? opened.names[0] : plural(opened.names.length, "form")} to your forms`}>
            {opened.names.length > 1 && <div>{opened.names.join(", ")}</div>}
            {opened.notes.map((n) => <div key={n}>{n}</div>)}
          </Callout>
        </div>
      )}
      <Samples connection={connection} onCopied={open} onError={setError} />
      <h2 className="text-sm font-semibold text-stone-700 mb-3">Your forms</h2>
      {!designs && !error && <Spinner />}
      {designs && (
        <DataTable
          rows={designs}
          rowKey={(d) => d.id}
          onRowClick={(d) => open(d.id)}
          initialSort={{ id: "changed", dir: "desc" }}
          searchText={(d) => `${d.name} ${d.connectionName} ${d.made.map((m) => m.formId).join(" ")}`}
          searchPlaceholder="Search by name or form ID"
          empty={
            <>
              <LayoutTemplate className="size-8 mx-auto text-stone-300 mb-3" />
              <div>There are no saved forms. Design one, and it's saved here as you work.</div>
              <Button className="mt-4" size="sm" icon={<Plus className="size-4" />} onClick={create}>New form</Button>
            </>
          }
          columns={[
            {
              id: "name",
              header: "Form",
              sortValue: (d) => d.name.toLowerCase(),
              cell: (d) => (
                <div className="min-w-0">
                  <div className="font-medium text-stone-900 truncate">{d.name || <span className="text-stone-400">Untitled form</span>}</div>
                  <div className="text-xs text-stone-500">{plural(d.fieldCount, "field")}</div>
                </div>
              ),
            },
            {
              id: "connection",
              header: "Designed with",
              sortValue: (d) => d.connectionName,
              cell: (d) => <span className="whitespace-nowrap">{d.connectionName || <span className="text-stone-400">A removed connection</span>}</span>,
            },
            {
              id: "made",
              header: "In Apricot",
              sortValue: (d) => d.made.length,
              filter: {
                label: "In Apricot",
                value: (d) => (d.made.length ? "yes" : "no"),
                options: [{ value: "yes", label: "Created in Apricot" }, { value: "no", label: "Not created yet" }],
              },
              cell: (d) =>
                d.made.length === 0 ? (
                  <span className="text-stone-400">Not created yet</span>
                ) : (
                  <div className="space-y-1">
                    {d.made.slice(-2).map((m) => (
                      <div key={`${m.connectionId}-${m.formId}`} className="flex items-center gap-2 whitespace-nowrap text-xs">
                        Form <Chip>{m.formId}</Chip> <OrgBadge orgId={m.orgId} />
                      </div>
                    ))}
                    {d.made.length > 2 && <div className="text-xs text-stone-500">and {d.made.length - 2} more</div>}
                  </div>
                ),
            },
            {
              id: "changed",
              header: "Changed",
              sortValue: (d) => d.updatedAt,
              cell: (d) => <span className="text-stone-600 whitespace-nowrap">{when(d.updatedAt)}</span>,
            },
            {
              id: "actions",
              header: "",
              sortable: false,
              align: "right",
              cell: (d) => (
                <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                  <Button variant="ghost" size="sm" icon={<CopyPlus className="size-4" />} loading={busy === d.id} onClick={() => copy(d)}>Make a copy</Button>
                  <Button variant="ghost" size="sm" icon={<Trash2 className="size-4" />} aria-label={`Delete ${d.name || "this form"}`} title="Delete" onClick={() => remove(d)} />
                </div>
              ),
            },
          ]}
        />
      )}
      {importing && (
        <ImportWindow
          connection={connection}
          onClose={() => {
            setImporting(false);
            load();
          }}
          onOpen={open}
        />
      )}
    </div>
  );
}

/** The sample forms that come with the toolkit. They can't be changed or deleted: copy one to start from it. */
function Samples({ connection, onCopied, onError }: { connection: Connection; onCopied: (id: string) => void; onError: (e: string | null) => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const copy = async (sample: SampleForm) => {
    setBusy(sample.id);
    onError(null);
    try {
      const design = { ...structuredClone(sample.design), name: `Copy of ${sample.name}` };
      onCopied((await api.addDesign(connection.id, design)).id);
    } catch (e) {
      onError((e as Error).message);
      setBusy(null);
    }
  };
  return (
    <section className="mb-8">
      <h2 className="text-sm font-semibold text-stone-700">Sample forms</h2>
      <p className="text-sm text-stone-500 mb-3">Come with the toolkit. Make a copy to change one or create it in Apricot.</p>
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {SAMPLE_FORMS.map((x) => {
          const fields = x.design.sections.reduce((n, s) => n + s.rows.flat().length, 0);
          return (
            <div key={x.id} className="rounded-xl bg-white ring-1 ring-stone-200 p-4 flex flex-col">
              <div className="flex items-center gap-2">
                <span className="font-medium text-stone-900">{x.name}</span>
                <Badge tone="neutral">{x.design.tier2 ? "Tier 2" : "Tier 1"}</Badge>
              </div>
              <div className="text-xs text-stone-500 mt-0.5">{plural(fields, "field")}</div>
              <div className="text-sm text-stone-600 mt-2 flex-1">{x.summary}</div>
              <div className="mt-3">
                <Button variant="secondary" size="sm" icon={<CopyPlus className="size-4" />} loading={busy === x.id} onClick={() => copy(x)}>Make a copy</Button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** Copies a form from Apricot into a new design, to change or create again. Nothing in Apricot changes. */
function ImportWindow({ connection, onClose, onOpen }: { connection: Connection; onClose: () => void; onOpen: (id: string) => void }) {
  const [forms, setForms] = useState<FormSummary[] | null>(null);
  const [formId, setFormId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ id: string; name: string; fields: number; notes: string[] } | null>(null);
  useEffect(() => {
    api.forms(connection.id).then(setForms).catch((e) => setError((e as Error).message));
  }, [connection.id]);
  const names = new Map((forms ?? []).map((f) => [f.id, f.name]));

  const run = async () => {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const { design, notes } = importForm(await api.alphaExport(connection.id, Number(formId)));
      const saved = await api.addDesign(connection.id, design);
      setDone({ id: saved.id, name: saved.name, fields: saved.fieldCount, notes });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Import a form from Apricot" subtitle={`From ${connection.name}. Only reads the form: nothing in Apricot changes.`} onClose={onClose} width="40rem">
      <div className="space-y-4">
        <div className="text-sm text-stone-600">
          The form's sections, fields, options and settings become a new saved form here, named "Copy of …". Change it, then create it in Apricot.
        </div>
        <Combobox
          value={formId}
          placeholder={forms ? "Pick a form" : "Getting the forms…"}
          noun="form"
          options={(forms ?? []).map((f) => ({ value: String(f.id), label: f.parentFormId ? `${f.name} (Tier 2 under ${names.get(f.parentFormId) ?? `form ${f.parentFormId}`})` : f.name }))}
          onChange={(v) => {
            setFormId(v);
            setDone(null);
          }}
        />
        <Button disabled={!formId} loading={busy} icon={<Download className="size-4" />} onClick={run}>Import</Button>
        {error && <Callout tone="red">{error}</Callout>}
        {done && (
          <Callout tone="green" title={`${done.name}: ${plural(done.fields, "field")}`}>
            {done.notes.map((n) => <div key={n}>{n}</div>)}
            <Button className="mt-2" size="sm" onClick={() => onOpen(done.id)}>Open it</Button>
          </Callout>
        )}
      </div>
    </Modal>
  );
}
