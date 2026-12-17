// A job's state in words and badges, the same on the Jobs list, the Home page and the job page.
import { Loader2 } from "lucide-react";
import { Badge } from "../../components/ui";
import type { JobSummary } from "../../../shared/types";

/** Rows or files with a result. */
export const finishedCount = (s: JobSummary) => Object.values(s.counts).reduce((a, b) => a + b, 0);

/** Rows or files that need a look: failed, not verified, files missing, or to check in Apricot. */
export const problemsOf = (s: JobSummary) => s.counts.failed + s.counts.not_verified + s.counts.files_missing + s.counts.check;

export function stateBadge(s: JobSummary) {
  if (s.state === "running") return <Badge tone="blue"><Loader2 className="size-3 animate-spin" /> In progress</Badge>;
  if (s.state === "interrupted") return <Badge tone="amber">Interrupted</Badge>;
  if (s.state === "paused") return s.pausedReason === "error" || s.pausedReason === "repeated" ? <Badge tone="red">Stopped: problem</Badge> : s.pausedReason === "trial" ? <Badge tone="amber">Test done</Badge> : <Badge tone="amber">Stopped</Badge>;
  if (s.state === "ready") return <Badge>Not started</Badge>;
  return problemsOf(s) ? <Badge tone="amber">Complete, with problems</Badge> : <Badge tone="green">Complete</Badge>;
}

/** One word for a job's state, for the status filter. */
export function statusKey(r: JobSummary) {
  if (r.state === "running") return "running";
  if (r.state === "interrupted") return "interrupted";
  if (r.state === "ready") return "ready";
  if (r.state === "paused") return r.pausedReason === "trial" ? "test" : r.pausedReason === "error" || r.pausedReason === "repeated" ? "problem" : "stopped";
  return problemsOf(r) ? "done_problems" : "done";
}

export const STATUS_OPTIONS = [
  { value: "running", label: "In progress" },
  { value: "test", label: "Test done" },
  { value: "problem", label: "Stopped: problem" },
  { value: "stopped", label: "Stopped" },
  { value: "interrupted", label: "Interrupted" },
  { value: "ready", label: "Not started" },
  { value: "done", label: "Complete" },
  { value: "done_problems", label: "Complete, with problems" },
];

/** What a job does, in words. */
export const jobKind = (r: { kind?: string; mode?: string }) =>
  r.kind === "load" ? (r.mode === "update" ? "Update records" : "Create records") : r.kind === "download" ? "Download files" : "Attach files";

/** The last two folders of a path say the most: "Pet Profile test load / files". */
export const shortPath = (p: string) => {
  const parts = p.split(/[\\/]/).filter(Boolean);
  return parts.length > 2 ? parts.slice(-2).join(" / ") : p;
};

export const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
