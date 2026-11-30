import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, CheckCircle2, CircleAlert, Copy, Download, RotateCcw, ShieldAlert, TriangleAlert } from "lucide-react";
import { api, downloadFrom } from "../../api";
import { Button, Callout, Card, cx, plural, Progress, Spinner } from "../../components/ui";
import { DataTable } from "../../components/DataTable";
import { cleanMapping, fileLocationsOf, partLabel, type Draft } from "./model";
import type { CheckProblem, CheckSummary, Connection, ProblemGroup } from "../../../shared/types";
import { RECORD_ID_FIELD } from "../../../shared/types";

const PAGE = 50;

export function StepCheck({
  connection,
  draft,
  check,
  setCheck,
  onBack,
  onNext,
}: {
  connection: Connection;
  draft: Draft;
  check: CheckSummary | null;
  setCheck: (c: CheckSummary | null) => void;
  onBack: () => void;
  onNext: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [group, setGroup] = useState<ProblemGroup | null>(null);
  const update = draft.setup.mode === "update";
  const label = (id: number, part?: string) => {
    if (id === RECORD_ID_FIELD) return "Record ID";
    const f = draft.setup.fields.find((x) => x.id === id);
    if (!f) return "";
    return part ? `${f.label} (${partLabel[part]?.toLowerCase() ?? part})` : f.label;
  };

  const run = async () => {
    setError(null);
    setGroup(null);
    try {
      const { locations, byField } = fileLocationsOf(draft);
      let s = await api.startCheck(connection.id, {
        formId: draft.setup.form.id,
        sheetId: draft.sheet.id,
        mapping: cleanMapping(draft.mapping),
        locations: locations.map((l) => l.location),
        locationLabels: locations.map((l) => l.label),
        fileLocations: byField,
      });
      setCheck(s);
      while (s.state === "running") {
        await new Promise((r) => setTimeout(r, 500));
        s = await api.checkStatus(s.id);
        setCheck(s);
      }
    } catch (e) {
      setError((e as Error).message);
    }
  };

  useEffect(() => {
    if (!check) run();
  }, []);

  const report = async () => {
    if (!check) return;
    try {
      downloadFrom((await api.checkReport(check.id)).url);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const done = check?.state === "done";
  const blocked = !done || !check || check.ready === 0 || check.mappingProblems.length > 0 || (!update && check.requiredFileFields.length > 0);

  return (
    <div className="space-y-6">
      {error && <Callout tone="red">{error}</Callout>}
      {check?.state === "running" && (
        <Card className="p-6 space-y-3">
          <Spinner label={check.message || `Checking ${plural(check.total, "row")}…`} />
          <Progress value={(check.checked / Math.max(1, check.total)) * 100} />
          <div className="text-xs text-stone-500 tabular-nums">{check.checked.toLocaleString()} of {check.total.toLocaleString()}</div>
        </Card>
      )}
      {check?.state === "failed" && <Callout tone="red" title="The check stopped">{check.message}</Callout>}
      {done && check.mappingProblems.length > 0 && (
        <Callout tone="red" title="The field choices have a problem">
          <ul className="list-disc pl-4">
            {check.mappingProblems.map((p, i) => (
              <li key={i}>{label(p.fieldId) ? `${label(p.fieldId)}: ` : ""}{p.message}</li>
            ))}
          </ul>
        </Callout>
      )}

      {done && check.mappingProblems.length === 0 && (
        <>
          <div className="grid sm:grid-cols-4 gap-3">
            <Count tone="green" icon={<CheckCircle2 className="size-4" />} n={check.ready} label={update ? "ready to update" : "ready to create"} />
            <Count tone={check.withProblems ? "amber" : "neutral"} icon={<CircleAlert className="size-4" />} n={check.withProblems} label="with problems" />
            <Count tone={check.duplicates ? "amber" : "neutral"} icon={<Copy className="size-4" />} n={check.duplicates} label="repeat an earlier row" />
            <Count tone="neutral" n={check.empty} label="empty" />
          </div>

          {!update && check.requiredFileFields.length > 0 && (
            <Callout tone="red" icon={<TriangleAlert className="size-4" />} title="The form has a required file field again">
              Apricot doesn't create records while {check.requiredFileFields.map((id) => label(id)).join(", ")} is required. Make it optional in the Apricot Form
              Designer, then check again.
            </Callout>
          )}
          {check.noDuplicateCheck && (
            <Callout tone="amber" icon={<ShieldAlert className="size-4" />}>
              This form has no duplicate check, so Apricot creates a second record if a row is already in Apricot.
            </Callout>
          )}

          {check.groups.length > 0 && (
            <Card className="p-5">
              <div className="flex items-center justify-between gap-4 flex-wrap">
                <div>
                  <div className="text-sm font-medium text-stone-800">Problems</div>
                  <div className="text-xs text-stone-500 mt-0.5">
                    Rows with a problem are skipped. To include them, fix them in the CSV file, then select it again.
                  </div>
                </div>
                <Button size="sm" variant="secondary" icon={<Download className="size-4" />} onClick={report}>
                  Download the CSV file with problems
                </Button>
              </div>
              <div className="mt-4">
                <DataTable<ProblemGroup & { key: number }>
                  rows={check.groups.map((g, k) => ({ ...g, key: k }))}
                  rowKey={(g) => g.key}
                  initialSort={{ id: "rows", dir: "desc" }}
                  onRowClick={(g) => setGroup(group?.fieldId === g.fieldId && group?.message === g.message ? null : g)}
                  columns={[
                    { id: "field", header: "Field", sortValue: (g) => label(g.fieldId, g.part) || "Row", cell: (g) => <span className="font-medium text-stone-900">{label(g.fieldId, g.part) || "Row"}</span> },
                    { id: "problem", header: "Problem", sortValue: (g) => g.message, cell: (g) => <span className="text-stone-700">{g.message}</span> },
                    { id: "rows", header: "Rows", align: "right", sortValue: (g) => g.rows, cell: (g) => g.rows.toLocaleString() },
                    {
                      id: "examples",
                      header: "For example",
                      cell: (g) => (
                        <span className="text-xs text-stone-500">
                          {g.examples.map((e) => `row ${e.sheetRow}${e.value ? ` "${e.value}"` : ""}`).join(", ")}
                          {g.rows > g.examples.length && ", …"}
                        </span>
                      ),
                    },
                    {
                      id: "open",
                      header: "",
                      cell: (g) => (g.fieldId > 0 ? <span className="text-xs text-brand-700 whitespace-nowrap">{group?.fieldId === g.fieldId && group?.message === g.message ? "Hide rows" : "Show rows"}</span> : null),
                    },
                  ]}
                />
              </div>
              {group && <ProblemRows key={`${group.fieldId}-${group.message}`} checkId={check.id} fieldId={group.fieldId} label={label} />}
            </Card>
          )}
          {check.groups.length === 0 && check.ready > 0 && (
            <Callout tone="green" icon={<CheckCircle2 className="size-4" />}>Every row is ready.</Callout>
          )}
        </>
      )}

      <div className="flex justify-between">
        <Button variant="ghost" icon={<ArrowLeft className="size-4" />} onClick={onBack}>Back</Button>
        <div className="flex gap-3">
          {done && (
            <Button variant="secondary" icon={<RotateCcw className="size-4" />} onClick={run}>
              Check again
            </Button>
          )}
          <Button disabled={blocked} onClick={onNext} icon={<ArrowRight className="size-4" />}>
            Continue with {plural(check?.ready ?? 0, "row")}
          </Button>
        </div>
      </div>
    </div>
  );
}

function Count({ n, label, tone, icon }: { n: number; label: string; tone: "green" | "amber" | "neutral"; icon?: React.ReactNode }) {
  return (
    <Card className={cx("p-4", tone === "green" && "ring-lime-300", tone === "amber" && "ring-amber-300")}>
      <div className={cx("flex items-center gap-2 text-2xl font-semibold tabular-nums", tone === "green" ? "text-lime-800" : tone === "amber" ? "text-amber-700" : "text-stone-700")}>
        {icon}
        {n.toLocaleString()}
      </div>
      <div className="text-xs text-stone-500 mt-1">{n === 1 ? label.replace(/^repeat /, "repeats ") : label}</div>
    </Card>
  );
}

function ProblemRows({ checkId, fieldId, label }: { checkId: string; fieldId: number; label: (id: number, part?: string) => string }) {
  const [data, setData] = useState<{ total: number; problems: CheckProblem[] } | null>(null);
  return (
    <div className="mt-4">
      <div className="text-sm font-medium text-stone-800 mb-2">Rows with a problem in {label(fieldId) || "this field"}</div>
      <DataTable<CheckProblem & { key: string }>
        mode="server"
        searchable={false}
        rows={data ? data.problems.map((p, k) => ({ ...p, key: `${p.sheetRow}-${k}` })) : null}
        total={data?.total ?? 0}
        onQuery={(q) => api.checkProblems(checkId, q.offset, q.limit, fieldId).then(setData).catch(() => {})}
        rowKey={(p) => p.key}
        pageSize={PAGE}
        columns={[
          { id: "row", header: "Row", width: "5rem", cell: (p) => <span className="tabular-nums text-stone-500">{p.sheetRow}</span> },
          { id: "value", header: "Value", cell: (p) => (p.value ? <span className="break-all">{p.value}</span> : <span className="text-stone-400">(empty)</span>) },
          { id: "problem", header: "Problem", cell: (p) => <span className="text-stone-700">{p.part ? `${label(p.fieldId, p.part)}: ` : ""}{p.message}</span> },
        ]}
      />
    </div>
  );
}
