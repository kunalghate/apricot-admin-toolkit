// Attach files to records. One question per step:
//   with a mapping CSV (the usual way): Form → Mapping CSV → Files → Check → Start
//   by file names (a link on the Mapping CSV step): Form → Files → File names → Check → Start
import { useEffect, useState } from "react";
import { api } from "../../api";
import { Callout, Card, PageHeader, Spinner, Steps } from "../../components/ui";
import { StepForm } from "./StepForm";
import { StepMapping, resultOf, type Mapping } from "./StepMapping";
import { StepLocate, type PickState } from "./StepLocate";
import { StepNameFiles } from "./StepNameFiles";
import { StepNames } from "./StepNames";
import { StepReview } from "./StepReview";
import { StepStart } from "./StepStart";
import type { AttachPreset, MatchChoice, Row, Source } from "./model";
import type { FromJob } from "../../App";
import type { Connection, FieldInfo, FormSummary, JobSummary } from "../../../shared/types";
import { releaseLeaveGuard, useLeaveGuard } from "../../lib/useLeaveGuard";
import { findForm, rescan } from "../../lib/setup";
import { StartFromJobButton } from "../jobs/EarlierJobs";
import { FromJobNote } from "../jobs/FromJobNote";
import { isAttachmentField } from "../../../shared/fields";

export interface Target {
  form: FormSummary;
  fields: FieldInfo[];
  fileField: FieldInfo;
}

type Mode = "sheet" | "names";
const STEPS: Record<Mode, string[]> = {
  sheet: ["Form", "Mapping CSV", "Files", "Check", "Start"],
  names: ["Form", "Files", "File names", "Check", "Start"],
};

export function AttachFilesPage({ connection, from, onStarted }: { connection: Connection; from?: FromJob; onStarted: (runId: string) => void }) {
  const [step, setStep] = useState(0);
  const [mode, setMode] = useState<Mode>("sheet");
  const [target, setTarget] = useState<Target | null>(null);
  const [mapping, setMapping] = useState<Mapping | null>(null);
  const [picks, setPicks] = useState<PickState | null>(null);
  const [source, setSource] = useState<Source | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [choice, setChoice] = useState<MatchChoice | null>(null);
  const [replaceExisting, setReplaceExisting] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [preset, setPreset] = useState<AttachPreset | undefined>(undefined);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Once anything is chosen, ask before leaving or switching connections, so the work isn't lost by accident.
  useLeaveGuard(dirty || mapping !== null || source !== null, "The files and matches chosen here", "attach steps");

  /** Starts from an earlier job: "again" goes to the step after Form, "copy" opens Form with everything filled in. */
  const startFromJob = async (jobId: string, how: "again" | "copy") => {
    setError(null);
    setBusy("Getting the job's setup…");
    try {
      const [saved, job] = await Promise.all([api.runSetup(jobId), api.run(jobId)]);
      if (saved.kind !== "attach") throw new Error("This job created or updated records. Start it again from Create or update records.");
      const form = await findForm(connection, saved);
      setBusy(`Getting the fields of "${form.name}"…`);
      const fields = await api.fields(connection.id, form.id);
      const usable = fields.filter((f) => f.active && isAttachmentField(f));
      const fileField = usable.find((f) => f.id === saved.attach?.fileFieldId) ?? usable.find((f) => f.id in saved.fieldLabels) ?? usable[0];
      if (!fileField) throw new Error(`${form.name} has no file field now.`);
      // The job's locations, listed again: files may have come or gone since.
      const places = [];
      for (const l of saved.attach ? saved.locations : []) {
        setBusy(`Finding the files in ${l.label}…`);
        places.push(await rescan(l, (n) => setBusy(`Finding the files in ${l.label}… ${n.toLocaleString()}`)).catch(() => null));
      }
      setTarget({ form, fields, fileField });
      setPreset({ saved: saved.attach, jobId, createdAt: job.createdAt, places, labels: saved.locations.map((l) => l.label) });
      setMode(saved.attach?.link === "names" ? "names" : "sheet");
      setReplaceExisting(saved.replaceExisting);
      setMapping(null);
      setPicks(null);
      setSource(null);
      setRows([]);
      setStep(how === "again" ? 1 : 0);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  useEffect(() => {
    if (from) startFromJob(from.id, from.how);
  }, []);

  const switchMode = (m: Mode) => {
    setMode(m);
    setMapping(null);
    setPicks(null);
    setSource(null);
    setStep(1);
  };
  const matched = (r: Row[], c: MatchChoice) => {
    setRows(r);
    setChoice(c);
    setStep(3);
  };
  const attachJobs = (j: JobSummary) => j.kind !== "load";

  return (
    <div className="animate-fade-up">
      <PageHeader
        title="Attach files to records"
        subtitle="Attach many files to the right records at once. Every file is checked after it's uploaded."
        actions={step === 0 && !busy ? <StartFromJobButton which={attachJobs} onPick={(j) => startFromJob(j.id, "again")} /> : undefined}
      />
      <Steps steps={STEPS[mode]} current={step} />
      {error && <div className="mb-4"><Callout tone="red">{error}</Callout></div>}

      {busy ? (
        <Card className="p-10"><Spinner label={busy} /></Card>
      ) : (
        <>
          {step === 0 && (
            <StepForm
              connection={connection}
              initial={target}
              next={mode === "sheet" ? "Next: the mapping CSV" : "Next: the files"}
              onNext={(t) => {
                if (t.form.id !== target?.form.id) {
                  setMapping(null);
                  setPicks(null);
                  setSource(null);
                  setPreset(undefined);
                }
                setTarget(t);
                setStep(1);
              }}
            />
          )}
          {step === 1 && target && preset && !preset.saved && (
            <div className="mb-6">
              <FromJobNote createdAt={preset.createdAt} lines={[]} empty="The form and file field are filled in. This job was made before the toolkit kept file and matching choices, so choose those again." />
            </div>
          )}

          {mode === "sheet" && step === 1 && target && (
            <StepMapping
              target={target}
              initial={mapping}
              preset={preset}
              onBack={() => setStep(0)}
              onByNames={() => switchMode("names")}
              onDirty={setDirty}
              onNext={(m) => {
                if (m.sheet !== mapping?.sheet) setPicks(null);
                setMapping(m);
                setStep(2);
              }}
            />
          )}
          {mode === "sheet" && step === 2 && target && mapping && (
            <StepLocate
              key={mapping.roles.map((r) => JSON.stringify(r)).join("|")}
              connection={connection}
              target={target}
              mapping={resultOf(mapping, target)}
              initial={picks}
              preset={preset}
              onBack={() => setStep(1)}
              onMatched={(s, r, c, p) => {
                setSource(s);
                setPicks(p);
                matched(r, c);
              }}
            />
          )}

          {mode === "names" && step === 1 && target && (
            <StepNameFiles
              target={target}
              initial={source}
              preset={preset}
              onBack={() => setStep(0)}
              onByCsv={() => switchMode("sheet")}
              onDirty={setDirty}
              onNext={(s) => {
                setSource(s);
                setStep(2);
              }}
            />
          )}
          {mode === "names" && step === 2 && target && source && (
            <StepNames connection={connection} target={target} source={source} preset={preset?.saved} onBack={() => setStep(1)} onMatched={matched} />
          )}

          {step === 3 && target && source && (
            <StepReview
              connection={connection}
              target={target}
              source={source}
              rows={rows}
              setRows={setRows}
              replaceExisting={replaceExisting}
              setReplaceExisting={setReplaceExisting}
              onBack={() => setStep(2)}
              onNext={() => setStep(4)}
            />
          )}
          {step === 4 && target && source && choice && (
            <StepStart
              connection={connection}
              target={target}
              source={source}
              rows={rows}
              choice={choice}
              replaceExisting={replaceExisting}
              onBack={() => setStep(3)}
              onStarted={(id) => {
                releaseLeaveGuard(); // the job is saved; nothing is lost by moving on
                onStarted(id);
              }}
            />
          )}
        </>
      )}
    </div>
  );
}
