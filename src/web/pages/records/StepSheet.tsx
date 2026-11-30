import { useRef, useState } from "react";
import { ArrowLeft, ArrowRight, FileSpreadsheet, Upload } from "lucide-react";
import { api } from "../../api";
import { Button, Callout, Card, Chip, cx, Fact, formatBytes, plural, Spinner } from "../../components/ui";
import { DataTable } from "../../components/DataTable";
import { FromJobNote } from "../jobs/FromJobNote";
import type { Setup } from "./model";
import type { SheetInfo } from "../../../shared/types";

const delimiterName: Record<string, string> = { ",": "commas", "\t": "tabs", ";": "semicolons", "|": "vertical bars" };

export function StepSheet({
  setup,
  initial,
  fromJob,
  onBack,
  onNext,
}: {
  setup: Setup;
  initial: SheetInfo | null;
  /** Set when an earlier job's choices are used: its file's name and when it ran. */
  fromJob?: { name: string; createdAt: string };
  onBack: () => void;
  onNext: (s: SheetInfo) => void;
}) {
  const [sheet, setSheet] = useState<SheetInfo | null>(initial);
  const [sending, setSending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const send = async (file: File) => {
    setError(null);
    setSending(file.name);
    try {
      setSheet(await api.sendSheet(file));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSending(null);
    }
  };

  return (
    <div className="space-y-6">
      {fromJob && (
        <FromJobNote
          createdAt={fromJob.createdAt}
          lines={[
            { label: "The job's file", items: [fromJob.name] },
            { label: "This file", items: "Its columns are matched to the job's by name" },
          ]}
        />
      )}
      <Card className="p-6">
        <div className="text-sm font-medium text-stone-800">CSV file</div>
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            const f = e.dataTransfer.files[0];
            if (f) send(f);
          }}
          className={cx("mt-4 rounded-xl border-2 border-dashed p-8 text-center transition-colors", over ? "border-brand-500 bg-brand-50" : "border-stone-200")}
        >
          {sending ? (
            <div className="flex justify-center">
              <Spinner label={`Reading ${sending}…`} />
            </div>
          ) : (
            <>
              <FileSpreadsheet className="size-8 mx-auto text-stone-300 mb-3" />
              <div className="text-sm text-stone-600">Drop a CSV file here, or</div>
              <Button className="mt-3" variant="secondary" icon={<Upload className="size-4" />} onClick={() => input.current?.click()}>
                Select CSV file
              </Button>
              <input
                ref={input}
                type="file"
                accept=".csv,.txt,.tsv,text/csv,text/plain"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) send(f);
                  e.target.value = "";
                }}
              />
            </>
          )}
        </div>
        {error && <div className="mt-4"><Callout tone="red">{error}</Callout></div>}
        <dl className="mt-4 space-y-2 text-sm">
          <Fact label="Files">
            <Chip>.csv</Chip>
            <Chip>.txt with tabs</Chip>
            <Chip>.txt with |</Chip>
          </Fact>
          <Fact label="First row">Column names</Fact>
          <Fact label="Other rows">{setup.mode === "update" ? "One record to change, each with its record ID" : "One new record each"}</Fact>
          <Fact label="Excel">
            Save it as CSV first: <span className="font-medium text-stone-800">File &gt; Save As &gt; CSV UTF-8</span>
          </Fact>
        </dl>
      </Card>

      {sheet && (
        <Card className="p-6">
          <div className="flex items-baseline justify-between gap-4 flex-wrap">
            <div className="font-semibold text-stone-900">{sheet.name}</div>
            <div className="text-sm text-stone-500">
              {plural(sheet.rowCount, "row")} · {plural(sheet.columns.length, "column")} · {formatBytes(sheet.size)}
            </div>
          </div>
          <div className="text-xs text-stone-500 mt-1">
            Columns separated by {delimiterName[sheet.delimiter] ?? sheet.delimiter} · {sheet.encoding === "UTF-8" ? "UTF-8 text" : `${sheet.encoding} text, converted to UTF-8`}
          </div>
        </Card>
      )}
      {sheet && (
        <div>
          <div className="flex items-baseline justify-between gap-3 mb-2">
            <div className="text-sm font-medium text-stone-800">Preview of the file</div>
            <div className="text-xs text-stone-500">
              The first {Math.min(50, sheet.rowCount).toLocaleString()} of {plural(sheet.rowCount, "row")}, as the toolkit read them
            </div>
          </div>
          <DataTable
            rows={(sheet.sample ?? []).map((cells, i) => ({ i, cells }))}
            rowKey={(r) => r.i}
            rowNumbers={{ header: "Row", start: 2 }}
            searchText={(r) => r.cells.join(" ")}
            searchPlaceholder="Search the preview"
            maxHeight="26rem"
            columns={sheet.columns.map((c, j) => ({
              id: String(j),
              header: c,
              cell: (r: { cells: string[] }) => r.cells[j] ?? "",
              sortValue: (r: { cells: string[] }) => r.cells[j] ?? "",
              nowrap: true,
            }))}
          />
        </div>
      )}

      <div className="flex justify-between">
        <Button variant="ghost" icon={<ArrowLeft className="size-4" />} onClick={onBack}>Back</Button>
        <Button disabled={!sheet || !!sending} onClick={() => sheet && onNext(sheet)} icon={<ArrowRight className="size-4" />}>
          Continue
        </Button>
      </div>
    </div>
  );
}

