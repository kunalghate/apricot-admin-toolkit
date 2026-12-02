// "Where are the files?", when the file names say the record (no mapping CSV). One location, then what was found.
import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import { LocationPicker, type PickedFiles } from "../../components/LocationPicker";
import { StepBar, StepTitle } from "../../components/StepNav";
import { isImageField } from "../../../shared/fields";
import { FromJobNote } from "../jobs/FromJobNote";
import { FileSummary } from "./FileSummary";
import type { Target } from "./AttachFiles";
import type { AttachPreset, Source } from "./model";

export function StepNameFiles({
  target,
  initial,
  preset,
  onBack,
  onNext,
  onByCsv,
  onDirty,
}: {
  target: Target;
  initial: Source | null;
  preset?: AttachPreset;
  onBack: () => void;
  onNext: (s: Source) => void;
  /** Back to the main way: a mapping CSV. */
  onByCsv: () => void;
  onDirty: (dirty: boolean) => void;
}) {
  const fromJob = preset?.saved?.link === "names" ? preset : undefined;
  const [picked, setPicked] = useState<PickedFiles | null>(
    initial?.mode === "names"
      ? { location: initial.location, label: initial.locationLabel, files: initial.files, truncated: false }
      : fromJob && fromJob.places[0]?.files.length
        ? fromJob.places[0]
        : null,
  );
  useEffect(() => onDirty(picked !== null), [picked]);

  return (
    <div>
      <StepTitle title="Where are the files?">Choose the folder with the files to attach. Subfolders are included. Next, you say which part of each file name tells the record.</StepTitle>
      {fromJob && (
        <div className="mb-5">
          <FromJobNote
            createdAt={fromJob.createdAt}
            lines={
              fromJob.places[0]?.files.length
                ? [{ label: "Files", items: "Listed again now, from the job's location" }]
                : [{ label: "Choose the files again", items: [fromJob.labels[0] ?? "Files that were dropped"] }]
            }
          />
        </div>
      )}
      {picked ? (
        <FileSummary files={picked.files} label={picked.label} truncated={picked.truncated} imageOnly={isImageField(target.fileField)} fieldLabel={target.fileField.label} onChange={() => setPicked(null)} />
      ) : (
        <LocationPicker onPicked={setPicked} />
      )}
      <button onClick={onByCsv} className="mt-4 inline-flex items-center gap-1.5 text-sm text-stone-500 hover:text-stone-900 cursor-pointer">
        Have a mapping CSV? Use it instead <ArrowRight className="size-3.5" />
      </button>
      <StepBar
        onBack={onBack}
        next="Next: match by file name"
        missing={!picked ? "Choose the folder with the files first." : picked.files.length === 0 ? "This location has no files. Choose another." : null}
        onNext={() => picked && onNext({ mode: "names", location: picked.location, locationLabel: picked.label, files: picked.files })}
      />
    </div>
  );
}
