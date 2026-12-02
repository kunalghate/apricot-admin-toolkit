import { useMemo, useState } from "react";
import { MonitorCheck, TriangleAlert, Upload } from "lucide-react";
import { api } from "../../api";
import { Callout, plural } from "../../components/ui";
import { StartPanel, TRIAL } from "../../components/StartPanel";
import { shortPlace } from "./StepLocate";
import { notifyUploadsChanged } from "../../lib/nav";
import { isImageField } from "../../../shared/fields";
import type { Connection, JobItem } from "../../../shared/types";
import type { Target } from "./AttachFiles";
import { useRowStates } from "./StepReview";
import { attachSetupOf, existingFile, willUpload, type MatchChoice, type Row, type Source } from "./model";

export function StepStart({
  connection,
  target,
  source,
  rows,
  choice,
  replaceExisting,
  onBack,
  onStarted,
}: {
  connection: Connection;
  target: Target;
  source: Source;
  rows: Row[];
  choice: MatchChoice;
  replaceExisting: boolean;
  onBack: () => void;
  onStarted: (runId: string) => void;
}) {
  const { states } = useRowStates(target, rows, replaceExisting);
  const planned = useMemo(() => rows.filter((_, i) => willUpload(states[i]!)), [rows, states]);
  const replacing = planned.filter((r) => existingFile(r)).length;
  const fieldIds = [...new Set(planned.map((r) => r.fieldId))];
  const fields = target.fields.filter((f) => fieldIds.includes(f.id));
  const locations = source.locations ?? [{ location: source.location, label: source.locationLabel }];
  const [preparing, setPreparing] = useState<{ label: string; done: number; total: number } | null>(null);

  const start = async (trial: boolean) => {
    try {
      // Dragged-in files are copied into the toolkit's own folder first, so the job
      // doesn't depend on this page staying open.
      const toStage = [
        ...new Map(
          planned.flatMap((r) => {
            const l = locations[r.loc ?? 0]!.location;
            return l.kind === "dropped" && r.file?.file ? [[`${l.stageId}|${r.file.path}`, { stageId: l.stageId, f: r.file }] as const] : [];
          }),
        ).values(),
      ];
      if (toStage.length) {
        const label = "Getting the files ready…";
        setPreparing({ label, done: 0, total: toStage.length });
        let next = 0;
        let done = 0;
        await Promise.all(
          Array.from({ length: 4 }, async () => {
            while (next < toStage.length) {
              const { stageId, f } = toStage[next++]!;
              await api.stage(stageId, f.file!, f.path);
              setPreparing({ label, done: ++done, total: toStage.length });
            }
          }),
        );
      }
      const items: JobItem[] = planned.map((r, n) => ({
        n,
        path: r.file!.path,
        name: r.file!.name,
        size: r.file!.size,
        recordId: r.record!.id,
        recordLabel: r.record!.label,
        fieldId: r.fieldId,
        sheetRow: r.sheetRow,
        loc: r.loc ?? 0,
      }));
      const run = await api.createRun({
        connectionId: connection.id,
        formId: target.form.id,
        formName: target.form.name,
        location: locations[0]!.location,
        locationLabel: [...new Set(locations.map((l) => l.label))].join(" + "),
        locations: locations.map((l) => l.location),
        locationLabels: locations.map((l) => l.label),
        fields: fields.map((f) => ({ id: f.id, label: f.label, imageOnly: isImageField(f) })),
        replaceExisting,
        items,
        attach: attachSetupOf(target.fileField.id, source, choice),
      });
      await api.startRun(run.id, trial ? TRIAL : undefined);
      notifyUploadsChanged();
      onStarted(run.id);
    } finally {
      setPreparing(null);
    }
  };

  return (
    <StartPanel
      connection={connection}
      icon={<Upload className="size-6" />}
      title={`Attach ${plural(planned.length, "file")} to records on ${target.form.name}`}
      subtitle={
        <span title={locations.map((l) => l.label).join("\n")}>
          Into {new Intl.ListFormat("en", { type: "conjunction" }).format(fields.map((f) => f.label))} · from{" "}
          {[...new Set(locations.map((l) => shortPlace(l.label)))].join(" and ")} · {connection.name}
        </span>
      }
      confirm={
        <>
          I understand that this changes <strong>{plural(new Set(planned.map((r) => r.record!.id)).size, "record")} in {connection.name}</strong>
          {replacing > 0 && <> and replaces {plural(replacing, "file")} on records. I can't undo this</>}.
        </>
      }
      count={planned.length}
      labels={{
        test: `Upload ${TRIAL} files as a test`,
        all: `Upload all ${planned.length.toLocaleString()} files`,
        only: planned.length === 1 ? "Upload 1 file" : `Upload ${planned.length} files`,
        testNote: `The test uploads ${TRIAL} files and stops, so you can check them in Apricot before uploading the rest.`,
        allIcon: <Upload className="size-4" />,
      }}
      preparing={preparing}
      onStart={start}
      onBack={onBack}
    >
      <Callout tone="neutral" icon={<MonitorCheck className="size-4" />} title="You can close this page while it uploads">
        The job runs in the toolkit window, so keep that window open (you can minimize it). Your computer stays awake until it finishes. If something stops it, it
        continues where it left off, and every file is verified on its record.
      </Callout>
      {replacing > 0 && (
        <Callout tone="amber" icon={<TriangleAlert className="size-4" />}>
          {plural(replacing, "record")} already {replacing === 1 ? "has a file" : "have files"} in {replacing === 1 ? "this field" : "these fields"}. They will be
          replaced, and the old files can't be restored.
        </Callout>
      )}
    </StartPanel>
  );
}
