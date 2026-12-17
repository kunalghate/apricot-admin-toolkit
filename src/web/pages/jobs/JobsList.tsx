// The Jobs page: every job, newest first, with filters. One job's page is JobPage.tsx.
import { useEffect, useState } from "react";
import { History } from "lucide-react";
import { api } from "../../api";
import { Card, OrgBadge, PageHeader, plural, Progress, Spinner } from "../../components/ui";
import { DataTable } from "../../components/DataTable";
import { finishedCount as runDone, jobKind, problemsOf, shortPath, stateBadge, STATUS_OPTIONS, statusKey, when } from "./status";
import type { JobSummary } from "../../../shared/types";

export function RunsPage({ open }: { open: (id: string) => void }) {
  const [runs, setRuns] = useState<JobSummary[] | null>(null);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const load = async () => {
      const r = await api.runs().catch(() => null);
      if (r) setRuns(r);
      t = setTimeout(load, r?.some((x) => x.state === "running") ? 2000 : 8000);
    };
    load();
    return () => clearTimeout(t);
  }, []);

  return (
    <div className="animate-fade-up">
      <PageHeader title="Jobs" subtitle="Every job and its results. A job keeps going when this page is closed." />
      {!runs && <Spinner />}
      {runs && (
        <DataTable
          rows={runs}
          rowKey={(r) => r.id}
          onRowClick={(r) => open(r.id)}
          initialSort={{ id: "created", dir: "desc" }}
          searchText={(r) => `${r.formName} ${r.locationLabel} ${r.connectionName} ${jobKind(r)}`}
          searchPlaceholder="Search by form, file or connection"
          empty={
            <>
              <History className="size-8 mx-auto text-stone-300 mb-3" />
              There are no jobs. When you start one, it shows here.
            </>
          }
          columns={[
            {
              id: "form",
              header: "Form",
              sortValue: (r) => r.formName,
              cell: (r) => (
                <div className="min-w-0">
                  <div className="font-medium text-stone-900 truncate">{r.formName}</div>
                  <div className="text-xs text-stone-500 truncate max-w-64" title={r.locationLabel}>from {shortPath(r.locationLabel)}</div>
                </div>
              ),
            },
            {
              id: "kind",
              header: "Job",
              sortValue: jobKind,
              cell: (r) => <span className="whitespace-nowrap">{jobKind(r)}</span>,
              filter: { label: "Job", value: jobKind, options: ["Attach files", "Download files", "Create records", "Update records"].map((k) => ({ value: k, label: k })) },
            },
            {
              id: "connection",
              header: "Connection",
              sortValue: (r) => r.connectionName,
              cell: (r) => (
                <div className="flex items-center gap-2 whitespace-nowrap">
                  {r.connectionName} <OrgBadge orgId={r.orgId} />
                </div>
              ),
              filter: {
                label: "Organization",
                value: (r) => r.orgId || r.connectionName,
                options: [...new Map(runs.map((r) => [r.orgId || r.connectionName, r.orgId ? `${r.connectionName} (${r.orgId})` : r.connectionName])).entries()].map(([value, label]) => ({ value, label })),
              },
            },
            {
              id: "progress",
              header: "Progress",
              width: "11rem",
              sortValue: (r) => runDone(r) / Math.max(1, r.total),
              cell: (r) => (
                <div>
                  <Progress value={(runDone(r) / Math.max(1, r.total)) * 100} tone={r.state === "done" && !problemsOf(r) ? "green" : "apricot"} />
                  <div className="text-[11px] text-stone-500 mt-1 tabular-nums">
                    {runDone(r).toLocaleString()} of {r.total.toLocaleString()} {r.kind === "load" ? "rows" : "files"}
                  </div>
                </div>
              ),
            },
            {
              id: "status",
              header: "Status",
              sortValue: statusKey,
              cell: (r) => stateBadge(r),
              filter: {
                label: "Status",
                value: statusKey,
                options: STATUS_OPTIONS,
              },
            },
            { id: "created", header: "Created", sortValue: (r) => r.createdAt, cell: (r) => <span className="whitespace-nowrap text-stone-600">{when(r.createdAt)}</span> },
          ]}
        />
      )}
    </div>
  );
}

export function RunCard({ run: r, onOpen }: { run: JobSummary; onOpen: () => void }) {
  const done = runDone(r);
  return (
    <button onClick={onOpen} className="block w-full text-left cursor-pointer group">
      <Card className="p-5 transition group-hover:ring-brand-300 group-hover:shadow-md">
        <div className="flex items-center gap-3">
          <div className="flex-1 min-w-0">
            <div className="font-medium text-stone-900 truncate">
              {r.formName}{" "}
              <span className="font-normal text-stone-500">
                · {r.kind === "load" ? `${r.mode === "update" ? "update" : "create"} ${plural(r.total, "record")}` : plural(r.total, "file")}
              </span>
            </div>
            <div className="text-xs text-stone-500 mt-0.5 truncate">{when(r.createdAt)} · {r.connectionName} · from {r.locationLabel}</div>
          </div>
          <OrgBadge orgId={r.orgId} />
          {stateBadge(r)}
        </div>
        <div className="mt-3 flex items-center gap-3">
          <div className="flex-1"><Progress value={(done / Math.max(1, r.total)) * 100} tone={r.state === "done" && !problemsOf(r) ? "green" : "apricot"} /></div>
          <span className="text-xs text-stone-500 tabular-nums w-28 text-right">{done.toLocaleString()} of {r.total.toLocaleString()}</span>
        </div>
      </Card>
    </button>
  );
}
