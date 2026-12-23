// The frame of one step: its question as the heading, and the bar at the bottom with Back, what's still
// missing, and a button that names the next step ("Next: find the files"). One question per step.
import type { ReactNode } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { Button, formatDuration, Progress } from "./ui";

export function StepTitle({ title, children }: { title: ReactNode; children?: ReactNode }) {
  return (
    <div className="mb-5">
      <h2 className="text-lg font-semibold tracking-tight text-stone-900">{title}</h2>
      {children && <div className="mt-1 text-sm text-stone-500 max-w-3xl leading-relaxed">{children}</div>}
    </div>
  );
}

export function StepBar({
  onBack,
  next,
  missing,
  onNext,
  busy,
  progress,
  icon,
}: {
  onBack?: () => void;
  /** The button: "Next: find the files". */
  next: string;
  /** Why the button can't be used yet, said plainly. Null when it can. */
  missing?: string | null;
  onNext: () => void;
  busy?: boolean;
  /** Work in progress after the button was used, like finding records. A total of 0: the label alone. */
  progress?: { label: string; done: number; total: number; startedAt?: number; note?: string } | null;
  icon?: ReactNode;
}) {
  const eta =
    progress?.startedAt && progress.done > 0 && progress.total > 0 ? Math.round((((Date.now() - progress.startedAt) / progress.done) * (progress.total - progress.done)) / 1000) : null;
  return (
    <div className="mt-6 flex items-center gap-4 border-t border-stone-200 pt-5">
      {onBack && (
        <Button variant="ghost" icon={<ArrowLeft className="size-4" />} onClick={onBack} disabled={busy}>
          Back
        </Button>
      )}
      <div className="flex-1 min-w-0 text-right">
        {progress ? (
          <div className="space-y-1.5 max-w-md ml-auto">
            <div className="text-sm text-stone-600 flex justify-between gap-3">
              <span>
                {progress.label}
                {progress.total > 0 && ` ${progress.done.toLocaleString()} of ${progress.total.toLocaleString()}`}
                {progress.note && <span className="text-amber-700">. {progress.note}</span>}
              </span>
              {eta != null && eta > 5 && !progress.note && <span className="text-stone-400">About {formatDuration(eta)} left</span>}
            </div>
            {progress.total > 0 && <Progress value={(progress.done / progress.total) * 100} />}
          </div>
        ) : (
          missing && <span className="text-sm text-stone-500">{missing}</span>
        )}
      </div>
      <Button size="lg" icon={icon ?? <ArrowRight className="size-4" />} disabled={!!missing} loading={busy} onClick={onNext}>
        {next}
      </Button>
    </div>
  );
}
