// The page of one job, for every kind of job. What differs by kind (words, counts, table columns,
// downloads) comes from kinds.tsx; the layout, controls and polling are the same for all.
import { useEffect, useState } from "react";
import { ArrowLeft, CheckCircle2, CircleAlert, CirclePause, Download, FlaskConical, Pause, Play, RotateCcw, Trash2, X } from "lucide-react";
import { api, downloadFrom } from "../../api";
import { Button, Callout, Card, cx, formatDuration, plural, Progress, Spinner } from "../../components/ui";
import { useConfirm } from "../../components/Dialog";
import { DataTable, type TableQuery } from "../../components/DataTable";
import { notifyUploadsChanged } from "../../lib/nav";
import { finishedCount, stateBadge } from "./status";
import { kindView } from "./kinds";
import { JobSetupCard } from "./JobSetupCard";
import type { JobItemView, JobSummary } from "../../../shared/types";

const PAGE = 100;

export type Reuse = "again" | "copy";

/** Polls a job: every second while it runs, every 5 seconds otherwise. */
function useJob(id: string) {
  const [run, setRun] = useState<JobSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    let alive = true;
    const load = async () => {
      try {
        const s = await api.run(id);
        if (!alive) return;
        setRun(s);
        setError(null);
        t = setTimeout(load, s.state === "running" ? 1000 : 5000);
      } catch (e) {
        if (!alive) return;
        setError((e as Error).message);
        t = setTimeout(load, 3000);
      }
    };
    load();
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [id]);
  // Keep the sidebar's job indicator in step when this job starts, stops or finishes.
  useEffect(() => {
    if (run) notifyUploadsChanged();
  }, [run?.state]);
  return { run, setRun, error, setError };
}

export function JobPage({ id, onBack, onReuse }: { id: string; onBack: () => void; onReuse: (kind: "load" | "attach", how: Reuse) => void }) {
  const confirm = useConfirm();
  const { run, setRun, error, setError } = useJob(id);
  const [page, setPage] = useState<{ total: number; items: JobItemView[] } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  // The job's rows or files, a page at a time from the server: sorted, searched and filtered there.
  const query = async (q: TableQuery) => {
    // Without a sorted column: finished items newest first, so new results show at the top while it runs.
    const r = await api.runItems(id, q.filters.status || "all", q.offset, q.limit, { sort: q.sort || "activity", dir: q.dir, q: q.q }).catch(() => null);
    if (r) setPage(r);
  };

  const act = async (name: string, fn: () => Promise<unknown>) => {
    setBusy(name);
    try {
      const r = await fn();
      if (r && typeof r === "object" && "state" in r) setRun(r as JobSummary);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  if (!run) return error ? <Callout tone="red">{error}</Callout> : <Spinner label="Loading…" />;

  const v = kindView(run, page?.items ?? []);
  const c = run.counts;
  const done = finishedCount(run);
  const remaining = run.total - done;
  const finishedClean = run.state === "done" && v.problems === 0;

  const title =
    run.state === "ready" ? v.readyTitle
    : run.state === "running" ? `${v.runningTitle}: ${done.toLocaleString()} of ${run.total.toLocaleString()}`
    : run.state === "done" ? v.doneTitle
    : run.pausedReason === "trial" ? v.trialTitle(done)
    : `${run.state === "interrupted" ? "Interrupted" : "Stopped"} · ${done.toLocaleString()} of ${run.total.toLocaleString()} done`;

  const remove = async () => {
    const d = v.removeDialog(run.state === "done");
    const ok = await confirm({ ...d, cancelLabel: "Keep", tone: "danger" });
    if (!ok) return;
    await api.deleteRun(id);
    onBack();
  };

  return (
    <div className="animate-fade-up space-y-6">
      <button onClick={onBack} className="text-sm text-stone-500 hover:text-stone-800 flex items-center gap-1.5 cursor-pointer">
        <ArrowLeft className="size-4" /> All jobs
      </button>

      <Card className="p-6">
        <div className="flex items-start gap-5">
          <div className={cx("size-12 rounded-2xl grid place-items-center shrink-0", finishedClean ? "bg-lime-50 text-lime-700" : run.state === "running" ? "bg-sky-50 text-sky-700" : "bg-brand-50 text-brand-700")}>
            {finishedClean ? <CheckCircle2 className="size-6" /> : run.state === "running" ? v.icon : run.pausedReason === "trial" ? <FlaskConical className="size-6" /> : run.state === "done" ? <CircleAlert className="size-6" /> : <CirclePause className="size-6" />}
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <div className="text-lg font-semibold text-stone-900">{title}</div>
              {stateBadge(run)}
            </div>
            <div className="text-sm text-stone-500 mt-1 truncate" title={run.locationLabel}>{v.subtitle}</div>
            <div className="mt-4 space-y-2">
              <Progress value={(done / Math.max(1, run.total)) * 100} tone={finishedClean ? "green" : "apricot"} />
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                {v.counts}
                {run.state === "running" && run.etaSeconds != null && remaining > 0 && (
                  <span className="text-stone-400 ml-auto">About {formatDuration(run.etaSeconds)} left{run.perMinute ? ` · ${Math.round(run.perMinute)} ${v.perMinute} a minute` : ""}</span>
                )}
              </div>
            </div>
          </div>
        </div>

        {run.state === "running" && <p className="mt-5 text-sm text-stone-500">You can close this page. The job keeps going while the toolkit window is open.</p>}
        {run.state === "interrupted" && (
          <div className="mt-5">
            <Callout tone="amber" title="This job stopped when the toolkit was closed">
              {done.toLocaleString()} of {plural(run.total, v.unit)} are done. Select Continue for the others. {v.noRepeat}
            </Callout>
          </div>
        )}
        {run.state === "paused" && run.pausedReason === "repeated" && (
          <div className="mt-5">
            <Callout tone="red" title={`Stopped: 5 ${v.unit}s in a row failed the same way`}>
              {run.pauseMessage} The field choices or the form may not fit. Check them, then select Continue to go on with the others.
            </Callout>
          </div>
        )}
        {run.state === "paused" && (run.pausedReason === "error" || (run.pausedReason === "user" && run.pauseMessage)) && (
          <div className="mt-5">
            <Callout tone="red" title={`Stopped: a problem is affecting every ${v.unit}`}>
              {run.pauseMessage}{" "}
              {run.autoResumeAt
                ? `It will try again automatically at ${new Date(run.autoResumeAt).toLocaleTimeString(undefined, { timeStyle: "short" })}, or you can continue now.`
                : "Fix the problem, then select Continue."}{" "}
              {v.noRepeat}
            </Callout>
          </div>
        )}
        {error && <div className="mt-5"><Callout tone="red">{error}</Callout></div>}

        <div className="mt-6 flex flex-wrap gap-3">
          {run.state === "ready" && <Button size="lg" icon={<Play className="size-4" />} loading={busy === "start"} onClick={() => act("start", () => api.startRun(id))}>Start</Button>}
          {run.state === "running" && <Button variant="secondary" icon={<Pause className="size-4" />} loading={busy === "pause"} onClick={() => act("pause", () => api.pauseRun(id))}>Stop</Button>}
          {(run.state === "paused" || run.state === "interrupted") && (
            <Button size="lg" icon={<Play className="size-4" />} loading={busy === "start"} onClick={() => act("start", () => api.startRun(id))}>
              {run.pausedReason === "trial" ? v.continueTrial(remaining) : `${run.autoResumeAt ? "Continue now" : "Continue"} (${plural(remaining, v.unit)} remain)`}
            </Button>
          )}
          {run.state === "done" && v.problems > 0 && (
            <Button icon={<RotateCcw className="size-4" />} loading={busy === "retry"} onClick={() => act("retry", () => api.retryRun(id))}>
              Try the {plural(v.problems, `problem ${v.unit}`)} again
            </Button>
          )}
          {v.downloads.map((d) => (
            <Button
              key={d.id}
              variant="secondary"
              icon={d.icon ?? <Download className="size-4" />}
              loading={busy === d.id}
              onClick={() =>
                act(d.id, async () => {
                  const r = await d.get(id, run);
                  if (r) downloadFrom(r.url);
                })
              }
            >
              {d.label}
            </Button>
          ))}
          {run.state !== "running" && (
            <Button variant="ghost" className="ml-auto text-stone-400" icon={run.state === "done" ? <Trash2 className="size-4" /> : <X className="size-4" />} onClick={remove}>
              {run.state === "done" ? "Remove from list" : `Cancel ${v.jobWord}`}
            </Button>
          )}
        </div>
        {run.pausedReason === "trial" && run.state === "paused" && <p className="text-sm text-stone-500 mt-3">{v.trialNote}</p>}
      </Card>

      {run.kind !== "download" && <JobSetupCard id={id} kind={run.kind === "load" ? "load" : "attach"} onReuse={(how) => onReuse(run.kind === "load" ? "load" : "attach", how)} />}

      <DataTable<JobItemView>
        mode="server"
        rows={page?.items ?? null}
        total={page?.total ?? 0}
        onQuery={query}
        refreshKey={`${done}|${run.state}`}
        rowKey={(r) => r.n}
        pageSize={PAGE}
        searchPlaceholder={v.searchPlaceholder}
        initialFilters={{ status: v.problems ? "problems" : "" }}
        empty={`No ${v.unit}s match.`}
        columns={v.columns(c, remaining)}
      />
    </div>
  );
}
