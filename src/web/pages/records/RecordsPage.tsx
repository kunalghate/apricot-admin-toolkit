import { useEffect, useState } from "react";
import { TableProperties } from "lucide-react";
import { api } from "../../api";
import { Button, Callout, Card, PageHeader, Spinner, Steps } from "../../components/ui";
import { FieldsSheet } from "./FieldsOverview";
import { releaseLeaveGuard, useLeaveGuard } from "../../lib/useLeaveGuard";
import { StartFromJobButton } from "../jobs/EarlierJobs";
import { StepSetup } from "./StepSetup";
import { StepSheet } from "./StepSheet";
import { StepFields } from "./StepFields";
import { StepValues } from "./StepValues";
import { StepCheck } from "./StepCheck";
import { StepStart } from "./StepStart";
import { draftFromJob, findForm, loadSetup } from "./fromJob";
import { fieldsNeedingValues, suggestMapping, type Draft, type Mode, type Setup } from "./model";
import type { FromJob } from "../../App";
import type { CheckSummary, Connection, JobSetup, JobSummary, SheetInfo } from "../../../shared/types";

type Step = "setup" | "sheet" | "fields" | "values" | "check" | "start";

/** An earlier job whose choices fill the next CSV file picked. */
type Pending = { saved: JobSetup; job: { id: string; createdAt: string } };

export function RecordsPage({ connection, from, onStarted }: { connection: Connection; from?: FromJob; onStarted: (runId: string) => void }) {
  const [step, setStep] = useState<Step>("setup");
  const [setup, setSetup] = useState<Setup | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [check, setCheck] = useState<CheckSummary | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  // Getting a job's setup ready: what's happening, for big folders that take a while to list.
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The form's fields, in a panel over the page: from the header on every step, or at one field.
  const [sheet, setSheet] = useState<{ focusId?: number } | null>(null);

  const needsValues = !!draft && fieldsNeedingValues(draft.setup, draft.mapping).length > 0;
  const steps: { id: Step; label: string }[] = [
    { id: "setup", label: "Form" },
    { id: "sheet", label: "CSV file" },
    { id: "fields", label: "Fields" },
    ...(needsValues ? [{ id: "values" as Step, label: "Values" }] : []),
    { id: "check", label: "Check" },
    { id: "start", label: setup?.mode === "update" ? "Update" : "Create" },
  ];
  const current = steps.findIndex((s) => s.id === step);

  useLeaveGuard(!!draft, "The field choices made here", "steps");

  /** Starts from an earlier job: "again" asks for a new CSV file, "copy" opens its own file at the Fields step. */
  const startFromJob = async (jobId: string, how: "again" | "copy") => {
    setError(null);
    setBusy("Getting the job's setup…");
    try {
      const [saved, job] = await Promise.all([api.runSetup(jobId), api.run(jobId)]);
      if (saved.kind !== "load") throw new Error("This job attached files. Start it again from Attach files.");
      const form = await findForm(connection, saved);
      setBusy(`Getting the fields of "${form.name}"…`);
      const s = await loadSetup(connection, form, (saved.mode ?? "create") as Mode);
      const p: Pending = { saved, job: { id: job.id, createdAt: job.createdAt } };
      setSetup(s);
      setCheck(null);
      if (how === "copy" && saved.sheetAvailable && saved.sheetId) {
        const file = await api.sheet(saved.sheetId);
        setDraft(await draftFromJob(s, file, saved, p.job, setBusy));
        setPending(null);
        setStep("fields");
      } else {
        setDraft(null);
        setPending(p);
        setStep("sheet");
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  useEffect(() => {
    if (from) startFromJob(from.id, from.how);
  }, []);

  const pickSheet = async (file: SheetInfo) => {
    if (!setup) return;
    setCheck(null);
    if (pending) {
      setBusy("Using the job's choices…");
      try {
        setDraft(await draftFromJob(setup, file, pending.saved, pending.job, setBusy));
      } catch (e) {
        setError((e as Error).message);
        return;
      } finally {
        setBusy(null);
      }
    } else {
      const { mapping, suggested } = suggestMapping(setup, file);
      setDraft({ setup, sheet: file, mapping, suggested });
    }
    setStep("fields");
  };

  /** On the Fields step: the choices of an earlier job, fitted to the file already picked. */
  const applyJob = async (j: JobSummary) => {
    if (!draft) return;
    setError(null);
    setBusy("Getting the job's setup…");
    try {
      const saved = await api.runSetup(j.id);
      setDraft(await draftFromJob(draft.setup, draft.sheet, saved, j, setBusy));
      setCheck(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const sameKind = (j: JobSummary) => j.kind === "load";
  const title = setup?.mode === "update" ? "Update records from a CSV file" : setup?.mode === "create" ? "Create records from a CSV file" : "Create or update records";
  return (
    <div className="animate-fade-up">
      <PageHeader
        title={title}
        subtitle="Load a CSV file into an Apricot form. Every row is checked before anything changes in Apricot."
        actions={
          step === "setup" ? (
            <StartFromJobButton which={sameKind} onPick={(j) => startFromJob(j.id, "again")} />
          ) : setup ? (
            <>
              {step === "fields" && draft && (
                <StartFromJobButton
                  label="Earlier job's choices"
                  which={(j) => sameKind(j) && j.formId === draft.setup.form.id && (j.mode ?? "create") === draft.setup.mode}
                  onPick={applyJob}
                />
              )}
              <Button variant="secondary" icon={<TableProperties className="size-4" />} onClick={() => setSheet({})}>
                Form fields
              </Button>
            </>
          ) : undefined
        }
      />
      {setup && (
        <FieldsSheet
          key={sheet?.focusId ?? "all"}
          open={!!sheet}
          onClose={() => setSheet(null)}
          formName={setup.form.name}
          fields={setup.fields}
          sections={setup.sections}
          focusId={sheet?.focusId}
        />
      )}
      <Steps steps={steps.map((s) => s.label)} current={current} />
      {error && <div className="mb-4"><Callout tone="red">{error}</Callout></div>}

      {busy ? (
        <Card className="p-10"><Spinner label={busy} /></Card>
      ) : (
        <>
          {step === "setup" && (
            <StepSetup
              connection={connection}
              initial={setup}
              onNext={(s) => {
                if (s.form.id !== setup?.form.id || s.mode !== setup?.mode) {
                  setDraft(null);
                  setCheck(null);
                  setPending(null);
                }
                setSetup(s);
                setStep(draft && s.form.id === setup?.form.id && s.mode === setup?.mode ? "fields" : "sheet");
              }}
            />
          )}
          {step === "sheet" && setup && (
            <StepSheet setup={setup} initial={draft?.sheet ?? null} fromJob={pending ? { name: pending.saved.sheetName ?? "", createdAt: pending.job.createdAt } : undefined} onBack={() => setStep("setup")} onNext={pickSheet} />
          )}
          {step === "fields" && draft && (
            <StepFields
              connection={connection}
              draft={draft}
              setDraft={(d) => {
                setDraft(d);
                setCheck(null);
              }}
              onBack={() => setStep("sheet")}
              onNext={() => setStep(fieldsNeedingValues(draft.setup, draft.mapping).length > 0 ? "values" : "check")}
              onShowField={(id) => setSheet({ focusId: id })}
            />
          )}
          {step === "values" && draft && (
            <StepValues
              onShowField={(id) => setSheet({ focusId: id })}
              draft={draft}
              setDraft={(d) => {
                setDraft(d);
                setCheck(null);
              }}
              onBack={() => setStep("fields")}
              onNext={() => setStep("check")}
            />
          )}
          {step === "check" && draft && (
            <StepCheck
              connection={connection}
              draft={draft}
              check={check}
              setCheck={setCheck}
              onBack={() => setStep(needsValues ? "values" : "fields")}
              onNext={() => setStep("start")}
            />
          )}
          {step === "start" && draft && check && (
            <StepStart
              connection={connection}
              draft={draft}
              check={check}
              onBack={() => setStep("check")}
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
