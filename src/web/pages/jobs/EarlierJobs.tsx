// "Start from an earlier job": a window that lists earlier jobs to copy the choices from.
// Used by Attach files and by Create or update records.
import { useEffect, useState } from "react";
import { History } from "lucide-react";
import { api } from "../../api";
import { Button, EnvBadge, plural, Spinner } from "../../components/ui";
import { Modal } from "../../components/Overlay";
import { DataTable } from "../../components/DataTable";
import { jobKind, shortPath, stateBadge, when } from "./status";
import type { JobSummary } from "../../../shared/types";

export function EarlierJobs({
  title = "Start from an earlier job",
  subtitle,
  which,
  onPick,
  onClose,
}: {
  title?: string;
  subtitle?: string;
  /** Which jobs to offer. */
  which: (j: JobSummary) => boolean;
  onPick: (j: JobSummary) => void;
  onClose: () => void;
}) {
  const [jobs, setJobs] = useState<JobSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.runs().then((all) => setJobs(all.filter(which))).catch((e) => setError((e as Error).message));
  }, []);

  return (
    <Modal title={title} subtitle={subtitle ?? "Its choices are filled in. You can change them before anything starts."} onClose={onClose} width="60rem">
      {error && <div className="text-sm text-red-700">{error}</div>}
      {!jobs && !error && <Spinner />}
      {jobs && (
        <DataTable
          rows={jobs}
          rowKey={(j) => j.id}
          onRowClick={onPick}
          initialSort={{ id: "created", dir: "desc" }}
          searchable={jobs.length > 10}
          searchText={(j) => `${j.formName} ${j.locationLabel} ${j.connectionName}`}
          searchPlaceholder="Search by form, file or connection"
          pageSize={10}
          empty={
            <>
              <History className="size-8 mx-auto text-stone-300 mb-3" />
              There are no earlier jobs like this one.
            </>
          }
          columns={[
            {
              id: "form",
              header: "Form",
              sortValue: (j) => j.formName,
              cell: (j) => (
                <div className="min-w-0">
                  <div className="font-medium text-stone-900 truncate">{j.formName}</div>
                  <div className="text-xs text-stone-500 truncate max-w-72" title={j.locationLabel}>from {shortPath(j.locationLabel)}</div>
                </div>
              ),
            },
            { id: "kind", header: "Job", sortValue: jobKind, cell: (j) => <span className="whitespace-nowrap">{jobKind(j)}</span> },
            { id: "size", header: "Size", sortValue: (j) => j.total, cell: (j) => <span className="whitespace-nowrap text-stone-600">{plural(j.total, j.kind === "load" ? "row" : "file")}</span> },
            {
              id: "connection",
              header: "Connection",
              sortValue: (j) => j.connectionName,
              cell: (j) => (
                <div className="flex items-center gap-2 whitespace-nowrap">
                  {j.connectionName} <EnvBadge env={j.environment} />
                </div>
              ),
            },
            { id: "status", header: "Status", cell: (j) => stateBadge(j) },
            { id: "created", header: "Created", sortValue: (j) => j.createdAt, cell: (j) => <span className="whitespace-nowrap text-stone-600">{when(j.createdAt)}</span> },
          ]}
        />
      )}
    </Modal>
  );
}

/** A header button that opens the list of earlier jobs. */
export function StartFromJobButton({ which, onPick, label = "Start from an earlier job", size }: { which: (j: JobSummary) => boolean; onPick: (j: JobSummary) => void; label?: string; size?: "sm" }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="secondary" size={size} icon={<History className="size-4" />} onClick={() => setOpen(true)}>{label}</Button>
      {open && (
        <EarlierJobs
          which={which}
          onClose={() => setOpen(false)}
          onPick={(j) => {
            setOpen(false);
            onPick(j);
          }}
        />
      )}
    </>
  );
}
