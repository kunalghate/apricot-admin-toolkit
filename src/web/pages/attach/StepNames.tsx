// "Which part of each file name tells the record?" The user says what the names have (the record ID, or
// one or more fields), then clicks the part on their own file names. A preview marks the part.
import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { Callout, Card, cx } from "../../components/ui";
import { StepBar, StepTitle } from "../../components/StepNav";
import { extractValue, folderName, guessSources, nameParts, parseSourceId, sourceId, type PartSource } from "../../lib/files";
import { findRecords, identOf, isComplete, keyedFiles, MAX_IDENTS, RECORD_ID, recordFields, type Ident, type Progress } from "./lookup";
import type { Target } from "./AttachFiles";
import type { AttachSetup, Connection } from "../../../shared/types";
import type { MatchChoice, Row, Source } from "./model";

export function StepNames({
  connection,
  target,
  source,
  preset,
  onBack,
  onMatched,
}: {
  connection: Connection;
  target: Target;
  source: Source;
  preset?: AttachSetup;
  onBack: () => void;
  onMatched: (rows: Row[], choice: MatchChoice) => void;
}) {
  const options = useMemo(() => recordFields(target.fields), [target.fields]);
  const fromJob = preset?.link === "names" ? preset : undefined;
  const startIdents = (): Ident[] => {
    if (fromJob?.matchBy === "fields") {
      const list = fromJob.identKeys.map((k) => options.find((o) => o.key === k)).filter((o) => !!o).map((o) => identOf(o!));
      if (list.length) return list;
    }
    return [RECORD_ID];
  };
  const [idents, setIdents] = useState<Ident[]>(startIdents);
  const [parts, setParts] = useState<PartSource[]>(() =>
    fromJob?.nameSources?.length === idents.length ? fromJob.nameSources.map(parseSourceId) : guessSources(source.files, idents),
  );
  const [progress, setProgress] = useState<Progress | null>(null);
  // The record ID is the usual answer; the form's fields are listed only when asked for.
  const [showFields, setShowFields] = useState(() => !(idents.length === 1 && idents[0]!.kind === "record_id"));
  const [error, setError] = useState<string | null>(null);

  const byRecordId = idents.length === 1 && idents[0]!.kind === "record_id";
  const choose = (next: Ident[]) => {
    setIdents(next);
    setParts(guessSources(source.files, next));
  };
  const toggleField = (key: string) => {
    const o = options.find((x) => x.key === key)!;
    const current = byRecordId ? [] : idents;
    const next = current.some((i) => i.key === key) ? current.filter((i) => i.key !== key) : [...current, identOf(o)].slice(0, MAX_IDENTS);
    choose(next);
  };

  const keyed = useMemo(() => keyedFiles(source, parts, idents), [source, parts, idents]);
  const complete = keyed.filter(isComplete).length;
  const samples = source.files.slice(0, 4);
  const sampleParts = samples[0] ? nameParts(samples[0]) : [];
  const maxParts = Math.max(1, ...source.files.slice(0, 30).map((f) => nameParts(f).length));
  const hasFolders = source.files.slice(0, 30).some((f) => folderName(f));
  const label = idents.map((i) => i.label).join(" + ");

  const next = async () => {
    setError(null);
    try {
      const { rows, choice } = await findRecords(connection, target, source, idents, { parts }, setProgress);
      onMatched(rows, choice);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setProgress(null);
    }
  };

  // The choices for where a value is: each part of the name (with the first file's part as an example), and more.
  const partChoices: { id: string; label: string }[] = [
    ...Array.from({ length: maxParts }, (_, p) => ({ id: `part:${p}`, label: sampleParts[p] ? `"${sampleParts[p]}"` : `Part ${p + 1}` })),
    { id: "number", label: "The first number" },
    { id: "whole", label: "The whole name" },
    ...(hasFolders ? [{ id: "folder", label: "The folder's name" }] : []),
  ];

  return (
    <div>
      <StepTitle title="Which part of each file name tells the record?">
        Each name is divided into parts at underscores and spaces. For example, <span className="font-mono text-stone-700">{samples[0]?.name}</span>.
      </StepTitle>

      <Card className="p-6 space-y-6">
        <div>
          <div className="text-sm font-medium text-stone-800 mb-2">The file names have the record's</div>
          <div className="flex flex-wrap gap-2">
            <Chip on={byRecordId} onClick={() => choose([RECORD_ID])}>Apricot record ID</Chip>
            {/* Duplicate-check fields always show: they're how Apricot tells records apart. Other fields on request. */}
            {options.filter((o) => showFields || o.duplicateCheck).map((o) => (
              <Chip key={o.key} on={!byRecordId && idents.some((i) => i.key === o.key)} disabled={!byRecordId && idents.length >= MAX_IDENTS && !idents.some((i) => i.key === o.key)} onClick={() => toggleField(o.key)}>
                {o.label}
                {o.duplicateCheck && <span className="ml-1.5 text-[11px] opacity-70">duplicate check</span>}
              </Chip>
            ))}
            {!showFields && options.some((o) => !o.duplicateCheck) && <Chip on={false} onClick={() => setShowFields(true)}>Other fields…</Chip>}
          </div>
          {!byRecordId && idents.length > 1 && <p className="text-xs text-stone-500 mt-2">A record matches only when all {idents.length} are the same.</p>}
        </div>

        {idents.map((id, i) => (
          <div key={id.key}>
            <div className="text-sm font-medium text-stone-800 mb-2">Where's the {id.label} in the name?</div>
            <div className="flex flex-wrap gap-2">
              {partChoices.map((c) => (
                <Chip key={c.id} on={sourceId(parts[i] ?? { type: "whole" }) === c.id} onClick={() => setParts(idents.map((_, j) => (j === i ? parseSourceId(c.id) : (parts[j] ?? { type: "whole" }))))}>
                  {c.label}
                </Chip>
              ))}
            </div>
          </div>
        ))}

        {idents.length > 0 && (
          <div className="rounded-xl ring-1 ring-stone-200 divide-y divide-stone-100">
            {samples.map((f, n) => (
              <div key={f.id} className="flex items-center gap-4 px-4 py-2 text-sm">
                <span className="flex-1 min-w-0 truncate font-mono text-xs text-stone-600" title={f.path}>
                  <Marked file={f} values={idents.map((_, i) => extractValue(f, parts[i] ?? { type: "whole" }))} />
                </span>
                <span className="text-stone-400">→</span>
                <span className={cx("w-56 truncate text-right", isComplete(keyed[n]!) ? "text-stone-900" : "text-amber-700")}>
                  {isComplete(keyed[n]!) ? (keyed[n]!.norm as string[]).join(" · ") : "Not a correct value"}
                </span>
              </div>
            ))}
          </div>
        )}

        {idents.length > 0 && (
          <p className="text-sm text-stone-600">
            <strong className="text-stone-900">{complete.toLocaleString()}</strong> of {source.files.length.toLocaleString()} files have a correct {label}.
            {complete < source.files.length && " You can enter the record for the others on the next step."}
          </p>
        )}
      </Card>

      {error && <div className="mt-4"><Callout tone="red" title="Finding the records failed">{error}</Callout></div>}

      <StepBar
        onBack={onBack}
        next="Next: check"
        icon={<Search className="size-4" />}
        missing={idents.length === 0 ? "Choose what the file names have." : complete === 0 ? `None of the file names have a correct ${label}. Choose a different part.` : null}
        busy={progress !== null}
        progress={progress && { label: "Finding the records…", ...progress }}
        onNext={next}
      />
    </div>
  );
}

function Chip({ on, disabled, onClick, children }: { on: boolean; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={cx(
        "rounded-full px-3 py-1.5 text-sm ring-1 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed",
        on ? "bg-brand-800 text-white ring-brand-800" : "bg-white text-stone-700 ring-stone-200 hover:ring-stone-300",
      )}
    >
      {children}
    </button>
  );
}

/** The file's name with each chosen value marked. A folder's name is shown in front. */
function Marked({ file, values }: { file: Source["files"][number]; values: (string | null)[] }) {
  const folder = folderName(file);
  const showFolder = folder && values.includes(folder);
  const text = file.name;
  const marks: [number, number][] = [];
  for (const v of values) {
    if (!v || v === folder) continue;
    const at = text.indexOf(v);
    if (at >= 0 && !marks.some(([a, b]) => at < b && at + v.length > a)) marks.push([at, at + v.length]);
  }
  marks.sort((a, b) => a[0] - b[0]);
  const out: React.ReactNode[] = [];
  let pos = 0;
  marks.forEach(([a, b], i) => {
    out.push(text.slice(pos, a));
    out.push(<mark key={i} className="bg-lime-200 text-stone-900 rounded px-0.5">{text.slice(a, b)}</mark>);
    pos = b;
  });
  out.push(text.slice(pos));
  return (
    <>
      {showFolder && <><mark className="bg-lime-200 text-stone-900 rounded px-0.5">{folder}</mark>/</>}
      {out}
    </>
  );
}
