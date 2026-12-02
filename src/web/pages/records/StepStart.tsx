import { useState } from "react";
import { FilePen, FilePlus2, MonitorCheck, TriangleAlert, Undo2 } from "lucide-react";
import { api } from "../../api";
import { Callout, plural } from "../../components/ui";
import { StartPanel, TRIAL } from "../../components/StartPanel";
import { notifyUploadsChanged } from "../../lib/nav";
import { fieldMapOf, type Draft } from "./model";
import type { CheckSummary, Connection } from "../../../shared/types";

export function StepStart({
  connection,
  draft,
  check,
  onBack,
  onStarted,
}: {
  connection: Connection;
  draft: Draft;
  check: CheckSummary;
  onBack: () => void;
  onStarted: (runId: string) => void;
}) {
  const { setup } = draft;
  const update = setup.mode === "update";
  const fileFields = setup.fields.filter((f) => f.kind === "file" && (fieldMapOf(draft.mapping, f.id)?.column ?? -1) >= 0);
  const [programs, setPrograms] = useState<number[]>(draft.programs ?? []);
  const [replace, setReplace] = useState(!!draft.replaceExisting);
  const n = check.ready;
  const what = update ? plural(n, "record") : plural(n, "new record");

  const start = async (trial: boolean) => {
    const run = await api.startLoad(connection.id, {
      checkId: check.id,
      formName: setup.form.name,
      programs: !update && programs.length ? programs : undefined,
      replaceExisting: update && replace,
    });
    await api.startRun(run.id, trial ? TRIAL : undefined);
    notifyUploadsChanged();
    onStarted(run.id);
  };

  return (
    <StartPanel
      connection={connection}
      icon={update ? <FilePen className="size-6" /> : <FilePlus2 className="size-6" />}
      title={`${update ? "Update" : "Create"} ${what} on ${setup.form.name}`}
      subtitle={
        <>
          From {draft.sheet.name} · {connection.name}
          {check.total > n && <> · {plural(check.total - n, "row")} skipped by the check</>}
        </>
      }
      confirm={
        update ? (
          <>I understand that this changes <strong>{plural(n, "record")} in {connection.name}</strong>.</>
        ) : (
          <>I understand that this creates <strong>{what} in {connection.name}</strong>, and that they can't be deleted through the API.</>
        )
      }
      count={n}
      labels={{
        test: `${update ? "Update" : "Create"} ${TRIAL} records as a test`,
        all: `${update ? "Update" : "Create"} all ${n.toLocaleString()} records`,
        only: `${update ? "Update" : "Create"} ${plural(n, "record")}`,
        testNote: `The test ${update ? "updates" : "creates"} ${TRIAL} records and stops, so you can check them in Apricot before the rest.`,
      }}
      onStart={start}
      onBack={onBack}
    >
      {update ? (
        <Callout tone="neutral" icon={<Undo2 className="size-4" />} title="The old values are kept">
          Before a record changes, its old values are saved. Afterwards, download them from the job's page and load them with Update to undo the changes.
        </Callout>
      ) : (
        <Callout tone="amber" icon={<TriangleAlert className="size-4" />} title="Records can't be deleted through the API">
          If something is wrong, each record has to be deleted by hand in Apricot. Create {TRIAL} records as a test first, and check them in Apricot.
        </Callout>
      )}
      <Callout tone="neutral" icon={<MonitorCheck className="size-4" />} title="You can close this page while it runs">
        The job runs in the toolkit window, so keep that window open (you can minimize it). Your computer stays awake until it finishes. If something stops it, it
        continues where it left off{update ? "" : ", and never creates a record twice"}.
      </Callout>

      {!update && setup.programs.length > 0 && (
        <div>
          <div className="text-sm font-medium text-stone-800">Programs</div>
          <div className="text-xs text-stone-500 mt-0.5 mb-2">The new records go into these programs. Records in no program may not show for some Apricot users.</div>
          <div className="grid sm:grid-cols-2 gap-2">
            {setup.programs.map((p) => (
              <label key={p.id} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="accent-brand-800 size-4"
                  checked={programs.includes(p.id)}
                  onChange={(e) => setPrograms(e.target.checked ? [...programs, p.id] : programs.filter((x) => x !== p.id))}
                />
                {p.name}
              </label>
            ))}
          </div>
        </div>
      )}

      {fileFields.length > 0 && (
        <div className="space-y-2">
          <div className="grid grid-cols-[7rem_minmax(0,1fr)] gap-3 text-sm">
            <span className="text-stone-500">Files from</span>
            <span className="text-stone-800 break-all">{(check.locationLabels ?? []).join(" · ") || "Web links in the file"}</span>
          </div>
          {update && (
            <label className="flex items-start gap-3 text-sm cursor-pointer">
              <input type="checkbox" className="accent-brand-800 mt-0.5 size-4" checked={replace} onChange={(e) => setReplace(e.target.checked)} />
              <span>
                Replace files the records already have
                <span className="block text-xs text-stone-500">Off: a file field that already has a file is left as it is.</span>
              </span>
            </label>
          )}
        </div>
      )}
    </StartPanel>
  );
}
