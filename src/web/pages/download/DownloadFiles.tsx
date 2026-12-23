// Download files from records, the opposite of Attach files. One question per step:
//   Files (form and file fields) → Records → Folders → Save to (then the Check) → Start
// Nothing changes in Apricot. The server lists the records, works out every file's path (the Check),
// and the job downloads them. Design: docs/design/download-files.md.
import { useRef, useState } from "react";
import { Download, FolderOpen, HardDriveDownload, Monitor, Server, TriangleAlert } from "lucide-react";
import { api } from "../../api";
import { Button, Callout, Card, Fact, formatBytes, formatDuration, PageHeader, plural, Steps } from "../../components/ui";
import { StepBar, StepTitle } from "../../components/StepNav";
import { DestinationPicker, type PickedFolder } from "../../components/LocationPicker";
import { StartPanel, TRIAL } from "../../components/StartPanel";
import { releaseLeaveGuard, useLeaveGuard } from "../../lib/useLeaveGuard";
import { StepFiles, type Which } from "./StepFiles";
import { StepRecords, type Records } from "./StepRecords";
import { StepFolders, type Folders } from "./StepFolders";
import { isImageField } from "../../../shared/fields";
import type { Connection, DownloadPlan, DownloadRequest, DownloadType } from "../../../shared/types";

const STEPS = ["Files", "Records", "Folders", "Save to", "Start"];

export function DownloadFilesPage({ connection, onStarted }: { connection: Connection; onStarted: (runId: string) => void }) {
  const [step, setStep] = useState(0);
  const [which, setWhich] = useState<Which | null>(null);
  const [records, setRecords] = useState<Records | null>(null);
  const [folders, setFolders] = useState<Folders | null>(null);
  const [dest, setDest] = useState<PickedFolder | null>(null);
  const [check, setCheck] = useState<{ id: string; plan: DownloadPlan } | null>(null);

  useLeaveGuard(which !== null, "The choices made here", "download steps");

  const request = (): DownloadRequest | null =>
    which && records && folders && dest
      ? {
          formId: which.top.form.id,
          fields: which.top.fields.filter((f) => which.chosen.has(f.id)).map((f) => f.id),
          tier2: which.subs.map((s) => ({ formId: s.form.id, fields: s.fields.filter((f) => which.chosen.has(f.id)).map((f) => f.id) })).filter((t) => t.fields.length > 0),
          records,
          layout: folders.layout,
          names: folders.names,
          nameFields: folders.nameFields,
          destination: dest.location,
          destinationLabel: dest.label,
        }
      : null;

  const tier2Names = which ? which.subs.filter((s) => s.fields.some((f) => which.chosen.has(f.id))).map((s) => s.form.name) : [];

  return (
    <div className="animate-fade-up">
      <PageHeader title="Download files from records" subtitle="Save the files on Apricot records to a folder, sorted by record. Nothing changes in Apricot." />
      <Steps steps={STEPS} current={step} />

      {step === 0 && (
        <StepFiles
          connection={connection}
          initial={which}
          onNext={(w) => {
            if (w.top.form.id !== which?.top.form.id) setFolders(null);
            setWhich(w);
            setStep(1);
          }}
        />
      )}
      {step === 1 && which && (
        <StepRecords
          formName={which.top.form.name}
          tier2Names={tier2Names}
          initial={records}
          onBack={() => setStep(0)}
          onNext={(r) => {
            setRecords(r);
            setStep(2);
          }}
        />
      )}
      {step === 2 && which && (
        <StepFolders
          which={which}
          initial={folders}
          onBack={() => setStep(1)}
          onNext={(f) => {
            setFolders(f);
            setStep(3);
          }}
        />
      )}
      {step === 3 && (
        <StepSaveTo
          connection={connection}
          dest={dest}
          setDest={setDest}
          request={request}
          onBack={() => setStep(2)}
          onChecked={(c) => {
            setCheck(c);
            setStep(4);
          }}
        />
      )}
      {step === 4 && which && check && dest && (
        <StepStart
          connection={connection}
          formName={which.top.form.name}
          images={[which.top, ...which.subs].some((f) => f.fields.some((fi) => which.chosen.has(fi.id) && isImageField(fi)))}
          dest={dest}
          check={check}
          onBack={() => setStep(3)}
          onStarted={(id) => {
            releaseLeaveGuard(); // the job is saved; nothing is lost by moving on
            onStarted(id);
          }}
        />
      )}
    </div>
  );
}

// ── Step 4: where to save, then the Check ────────────────────────────────────

function StepSaveTo({
  connection,
  dest,
  setDest,
  request,
  onBack,
  onChecked,
}: {
  connection: Connection;
  dest: PickedFolder | null;
  setDest: (d: PickedFolder | null) => void;
  request: () => DownloadRequest | null;
  onBack: () => void;
  onChecked: (c: { id: string; plan: DownloadPlan }) => void;
}) {
  const [progress, setProgress] = useState<{ label: string; done: number; total: number; startedAt: number; note?: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cancelled = useRef(false);

  const runCheck = async () => {
    const req = request();
    if (!req) return;
    setError(null);
    cancelled.current = false;
    // Each step of the Check has its own count, so the time left is worked out per step.
    let step = "Reading the form";
    let startedAt = Date.now();
    // When nothing moves for a while, say that the toolkit is waiting for Apricot, and for how long.
    let seen = "", changedAt = Date.now();
    setProgress({ label: step, done: 0, total: 0, startedAt });
    try {
      const { id } = await api.downloadCheck(connection.id, req);
      for (let wait = 300; ; wait = Math.min(1500, wait + 300)) {
        await new Promise((r) => setTimeout(r, wait));
        if (cancelled.current) return;
        const plan = await api.downloadPlan(id);
        if (plan.done) {
          if (plan.error) throw new Error(plan.error);
          onChecked({ id, plan });
          return;
        }
        const label = plan.step || "Finding the files";
        if (label !== step) {
          step = label;
          startedAt = Date.now();
        }
        const now = `${label}|${plan.listed}`;
        if (now !== seen) {
          seen = now;
          changedAt = Date.now();
        }
        const still = Math.round((Date.now() - changedAt) / 1000);
        const note = still >= 10 ? `Waiting for Apricot to answer (${formatDuration(still)})` : undefined;
        setProgress({ label, done: plan.listed, total: Math.max(plan.expected, plan.listed), startedAt, note });
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setProgress(null);
    }
  };

  return (
    <div>
      <StepTitle title="Where should the files be saved?">
        Choose a folder. The toolkit makes a new folder inside it for this download, so nothing that's already there is changed.
      </StepTitle>
      {dest ? (
        <Card className="p-5 flex items-center gap-4">
          <div className="size-10 rounded-xl bg-brand-50 text-brand-700 grid place-items-center shrink-0">
            {dest.location.kind === "server" ? <Server className="size-5" /> : <Monitor className="size-5" />}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xs text-stone-500">{dest.location.kind === "server" ? "On a file server" : "On this computer"}</div>
            <div className="text-sm font-medium text-stone-900 break-all">{dest.label}</div>
          </div>
          <Button variant="secondary" size="sm" icon={<FolderOpen className="size-4" />} disabled={!!progress} onClick={() => setDest(null)}>
            Change
          </Button>
        </Card>
      ) : (
        <DestinationPicker onPicked={setDest} />
      )}
      {error && <div className="mt-4"><Callout tone="red">{error}</Callout></div>}
      <StepBar
        onBack={() => {
          cancelled.current = true;
          onBack();
        }}
        next="Next: check the files"
        missing={dest ? null : "Choose a folder."}
        busy={!!progress}
        progress={progress}
        onNext={runCheck}
      />
    </div>
  );
}

// ── Step 5: what the Check found, and Start ──────────────────────────────────

function StepStart({
  connection,
  formName,
  images,
  dest,
  check,
  onBack,
  onStarted,
}: {
  connection: Connection;
  formName: string;
  /** Image fields are chosen. */
  images: boolean;
  dest: PickedFolder;
  check: { id: string; plan: DownloadPlan };
  onBack: () => void;
  onStarted: (id: string) => void;
}) {
  const p = check.plan;
  const types = p.types ?? [];
  // Every kind of file is ticked to start. With one kind only, there's nothing to choose.
  const [chosen, setChosen] = useState(() => new Set(types.map((t) => t.key)));
  const picked = types.filter((t) => chosen.has(t.key));
  const some = types.length > 1 && picked.length < types.length;
  const files = some ? picked.reduce((n, t) => n + t.files, 0) : p.files;
  const bytes = some ? picked.reduce((n, t) => n + t.bytes, 0) : p.bytes;
  const sample = some ? picked.flatMap((t) => t.sample) : p.sample;
  const short = p.free != null && p.free < bytes * 1.05;

  if (p.files === 0) {
    return (
      <div>
        <StepTitle title="No files to download">
          {p.records === 0
            ? "No records match these choices."
            : `The ${plural(p.records, "record")} found have no files in the chosen fields.`}
        </StepTitle>
        {p.notFound && p.notFound.length > 0 && <NotFound ids={p.notFound} formName={formName} />}
        <StepBar onBack={onBack} next="Change the choices" onNext={onBack} />
      </div>
    );
  }

  return (
    <StartPanel
      connection={connection}
      icon={<HardDriveDownload className="size-6" />}
      title={`Ready to download ${plural(files, "file")}`}
      subtitle={some ? `${formatBytes(bytes)}. Nothing changes in Apricot.` : `${formatBytes(bytes)} from ${plural(p.records, "record")}. Nothing changes in Apricot.`}
      count={files}
      disabled={short || files === 0}
      labels={{
        test: `Download ${TRIAL} files as a test`,
        all: `Download all ${files.toLocaleString()} files`,
        only: files === 1 ? "Download the file" : `Download the ${files} files`,
        testNote: `The test downloads ${TRIAL} files and stops, so you can open the folder and check the names first.`,
        allIcon: <Download className="size-4" />,
      }}
      onBack={onBack}
      onStart={async (trial) => {
        const job = await api.downloadStart(check.id, trial ? TRIAL : undefined, some ? picked.map((t) => t.key) : undefined);
        onStarted(job.id);
      }}
    >
      {types.length > 1 && <FileTypes types={types} chosen={chosen} setChosen={setChosen} />}
      <dl className="space-y-2 text-sm">
        <Fact label="New folder">
          <span className="break-all font-mono text-xs">{p.folder}</span>
        </Fact>
        {dest.location.kind === "server" && <Fact label="File server">{dest.label.split(":")[0]}</Fact>}
        <Fact label="For example">
          <span className="font-mono text-xs text-stone-600 space-y-0.5 min-w-0">
            {sample.slice(0, 3).map((s) => (
              <span key={s} className="block break-all">{s}</span>
            ))}
          </span>
        </Fact>
      </dl>
      {short && (
        <Callout tone="red" icon={<TriangleAlert className="size-4" />} title="There isn't enough free space">
          The files need {formatBytes(bytes)}, and the drive has {formatBytes(p.free!)} free. Free up space or choose another folder.
        </Callout>
      )}
      {p.notFound && p.notFound.length > 0 && <NotFound ids={p.notFound} formName={formName} />}
      {(p.renamed > 0 || p.clashes > 0) && (
        <p className="text-xs text-stone-500">
          {p.renamed > 0 && `${plural(p.renamed, "name")} had special characters, or were too long, so they're changed a little. `}
          {p.clashes > 0 && `${plural(p.clashes, "file")} would have had the same name as another in its folder, so a number is added. `}
          files.csv in the folder lists each file's name in Apricot.
        </p>
      )}
      {images && (
        <p className="text-xs text-stone-500">
          For some images, Apricot's API sends only a small preview, not the original. The toolkit doesn't save those, and the job lists them.
        </p>
      )}
      <Callout tone="neutral">These files may hold private information. Save them only where your organization allows.</Callout>
    </StartPanel>
  );
}

/** The kinds of files the Check found, to pick from. */
function FileTypes({ types, chosen, setChosen }: { types: DownloadType[]; chosen: Set<string>; setChosen: (s: Set<string>) => void }) {
  const images = types.filter((t) => t.image);
  const toggle = (key: string) => {
    const next = new Set(chosen);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setChosen(next);
  };
  const link = "text-brand-700 hover:underline";
  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 mb-2">
        <h3 className="text-sm font-medium text-stone-900">Which kinds of files?</h3>
        <div className="flex gap-3 text-xs">
          <button type="button" className={link} onClick={() => setChosen(new Set(types.map((t) => t.key)))}>Select all</button>
          <button type="button" className={link} onClick={() => setChosen(new Set())}>Select none</button>
          {images.length > 0 && images.length < types.length && (
            <button type="button" className={link} onClick={() => setChosen(new Set(images.map((t) => t.key)))}>Only images</button>
          )}
        </div>
      </div>
      <div className="rounded-xl ring-1 ring-stone-200 divide-y divide-stone-100">
        {types.map((t) => (
          <label key={t.key} className="flex items-center gap-3 px-3 py-2 text-sm cursor-pointer hover:bg-stone-50">
            <input type="checkbox" className="accent-brand-800 size-4" checked={chosen.has(t.key)} onChange={() => toggle(t.key)} />
            <span className="flex-1 min-w-0">
              {t.label}
              {!t.label.startsWith(".") && t.exts.length > 0 && <span className="text-stone-400"> ({t.exts.join(", ")})</span>}
            </span>
            <span className="tabular-nums text-stone-600">{plural(t.files, "file")}</span>
            <span className="tabular-nums text-stone-400 w-20 text-right">{formatBytes(t.bytes)}</span>
          </label>
        ))}
      </div>
      {chosen.size === 0 && <p className="mt-2 text-sm text-amber-700">Select at least one kind of file.</p>}
    </div>
  );
}

function NotFound({ ids, formName }: { ids: number[]; formName: string }) {
  return (
    <Callout tone="amber" title={`${plural(ids.length, "record ID")} not found on ${formName}`}>
      <span className="font-mono text-xs break-all">{ids.slice(0, 20).join(", ")}{ids.length > 20 ? ", …" : ""}</span>
    </Callout>
  );
}
