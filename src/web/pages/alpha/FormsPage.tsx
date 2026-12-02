// ALPHA: the forms designed in the toolkit. Open one to change it or create it in Apricot, make a
// copy to start a new form from it, or delete it. The designer is CreateForm.tsx.
import { useEffect, useState } from "react";
import { CopyPlus, FlaskConical, LayoutTemplate, Plus, Trash2 } from "lucide-react";
import { api } from "../../api";
import { Badge, Button, Callout, Chip, EnvBadge, PageHeader, plural, Spinner } from "../../components/ui";
import { DataTable } from "../../components/DataTable";
import { useConfirm } from "../../components/Dialog";
import { when } from "../jobs/status";
import { afterSaves } from "./CreateForm";
import type { FormDesignSummary } from "../../../shared/types";

export function FormsPage({ open, create }: { open: (id: string) => void; create: () => void }) {
  const [designs, setDesigns] = useState<FormDesignSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const confirm = useConfirm();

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

  return (
    <div className="animate-fade-up">
      <PageHeader
        title={<span className="flex items-center gap-3">Forms <Badge tone="amber"><FlaskConical className="size-3" /> Alpha</Badge></span>}
        subtitle="Forms you designed in the toolkit. Open one to change it or create it in Apricot. Changes are saved as you make them."
        actions={<Button icon={<Plus className="size-4" />} onClick={create}>New form</Button>}
      />
      {error && <div className="mb-4"><Callout tone="red">{error}</Callout></div>}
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
                        Form <Chip>{m.formId}</Chip> <EnvBadge env={m.environment} />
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
    </div>
  );
}
