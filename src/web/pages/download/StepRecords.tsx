// Step 2: which records. All of them, a date range on when records were created or changed, or a list of
// record IDs (pasted, or from a CSV file).
import { useRef, useState } from "react";
import { FileSpreadsheet } from "lucide-react";
import { Button, Callout, Card, cx, Input, Label, plural } from "../../components/ui";
import { StepBar, StepTitle } from "../../components/StepNav";
import { readCsv } from "../../lib/sheets";
import { guessRecordIdColumn } from "../../lib/mapping";
import type { DownloadRequest } from "../../../shared/types";

export type Records = DownloadRequest["records"];

const MAX_IDS = 100_000;

/** Record IDs in pasted text: every whole number. */
export const idsIn = (text: string) => [...new Set((text.match(/\d+/g) ?? []).map(Number).filter((n) => n > 0))];

export function StepRecords({
  formName,
  tier2Names,
  initial,
  onBack,
  onNext,
}: {
  formName: string;
  /** Tier 2 forms whose files come along. */
  tier2Names: string[];
  initial: Records | null;
  onBack: () => void;
  onNext: (r: Records) => void;
}) {
  const [kind, setKind] = useState<Records["kind"]>(initial?.kind ?? "all");
  const [from, setFrom] = useState(initial?.from ?? "");
  const [to, setTo] = useState(initial?.to ?? "");
  const [idText, setIdText] = useState(initial?.ids?.join("\n") ?? "");
  const [csvNote, setCsvNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const ids = kind === "ids" ? idsIn(idText) : [];
  const readFile = async (file: File) => {
    setError(null);
    try {
      const rows = await readCsv(file);
      if (rows.length === 0) throw new Error("This CSV file is empty.");
      const sheet = { name: file.name, header: rows[0]!, rows: rows.slice(1) };
      let col = guessRecordIdColumn(sheet, []);
      let body = sheet.rows;
      // No header row: a file of IDs alone.
      if (col === null && rows[0]!.length === 1 && /^\d+$/.test(rows[0]![0]!)) {
        col = 0;
        body = rows;
      }
      if (col === null) throw new Error(`The toolkit can't find a column of record IDs in ${file.name}. Name the column "Record ID", or paste the IDs instead.`);
      const found = body.map((r) => r[col!] ?? "").filter((v) => /^\d+$/.test(v.trim()));
      setIdText(found.join("\n"));
      setCsvNote(`${plural(new Set(found).size, "record ID")} from the column "${sheet.header[col] ?? ""}" in ${file.name}.`);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const options: { id: Records["kind"]; label: string; desc: string }[] = [
    { id: "all", label: "All records", desc: `Every record on ${formName}.` },
    { id: "created", label: "Records created between two dates", desc: "For example, last month's new records." },
    { id: "changed", label: "Records changed between two dates", desc: "Records last saved in Apricot between the dates." },
    { id: "ids", label: "Records by ID", desc: "Paste record IDs, or take them from a CSV file." },
  ];

  const datesMissing = (kind === "created" || kind === "changed") && (!from || !to ? "Enter both dates." : from > to ? "The first date must be before the second." : null);
  const missing = datesMissing || (kind === "ids" ? (ids.length === 0 ? "Paste record IDs, or select a CSV file." : ids.length > MAX_IDS ? `Use at most ${MAX_IDS.toLocaleString()} record IDs.` : null) : null);

  return (
    <div>
      <StepTitle title="Which records?">
        Files are downloaded from these {formName} records{tier2Names.length > 0 ? `, and from their ${tier2Names.join(", ")} records` : ""}.
      </StepTitle>
      <Card className="p-6 space-y-2">
        {options.map((o) => (
          <div key={o.id} className={cx("rounded-xl ring-1 transition", kind === o.id ? "ring-2 ring-brand-700 bg-brand-50/50" : "ring-stone-200 hover:ring-stone-300")}>
            <label className="flex items-start gap-3 p-4 cursor-pointer">
              <input type="radio" className="accent-brand-800 size-4 mt-0.5" checked={kind === o.id} onChange={() => setKind(o.id)} />
              <span>
                <span className="block text-sm font-medium text-stone-900">{o.label}</span>
                <span className="block text-xs text-stone-500 mt-0.5">{o.desc}</span>
              </span>
            </label>
            {kind === o.id && (o.id === "created" || o.id === "changed") && (
              <div className="px-11 pb-4 flex flex-wrap items-end gap-3">
                <div>
                  <Label htmlFor="dl-from">From</Label>
                  <Input id="dl-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-44" />
                </div>
                <div>
                  <Label htmlFor="dl-to">To (this day included)</Label>
                  <Input id="dl-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} className="w-44" />
                </div>
              </div>
            )}
            {kind === o.id && o.id === "ids" && (
              <div className="px-11 pb-4 space-y-2">
                <textarea
                  className="w-full h-32 rounded-lg ring-1 ring-stone-200 bg-white px-3 py-2 font-mono text-xs focus:outline-none focus:ring-2 focus:ring-brand-600"
                  placeholder={"25669\n25670\n25671"}
                  value={idText}
                  onChange={(e) => {
                    setIdText(e.target.value);
                    setCsvNote(null);
                  }}
                  spellCheck={false}
                />
                <div className="flex items-center gap-3 flex-wrap">
                  <Button variant="secondary" size="sm" icon={<FileSpreadsheet className="size-4" />} onClick={() => fileInput.current?.click()}>
                    Select a CSV file
                  </Button>
                  <span className="text-xs text-stone-500">{csvNote ?? (ids.length > 0 ? plural(ids.length, "record ID") : "")}</span>
                </div>
                <input
                  ref={fileInput}
                  type="file"
                  accept=".csv,.txt,text/csv"
                  hidden
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) readFile(f);
                    e.target.value = "";
                  }}
                />
                {error && <Callout tone="red">{error}</Callout>}
              </div>
            )}
          </div>
        ))}
      </Card>
      <StepBar
        onBack={onBack}
        next="Next: the folders"
        missing={missing}
        onNext={() => onNext(kind === "ids" ? { kind, ids } : kind === "all" ? { kind } : { kind, from, to })}
      />
    </div>
  );
}
