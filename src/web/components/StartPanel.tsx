// The last step of every tool: what will happen, the Production confirmation, and "as a test" or "all".
import { useState, type ReactNode } from "react";
import { ArrowLeft, FlaskConical } from "lucide-react";
import { Button, Callout, Card, EnvBadge, Progress } from "./ui";
import type { Connection } from "../../shared/types";

/** How many items the test does before it stops, so they can be checked in Apricot. */
export const TRIAL = 3;

export function StartPanel({
  connection,
  icon,
  title,
  subtitle,
  children,
  prodConfirm,
  count,
  labels,
  preparing,
  onStart,
  onBack,
}: {
  connection: Connection;
  icon: ReactNode;
  title: ReactNode;
  subtitle: ReactNode;
  /** Notes and options between the title and the buttons. */
  children?: ReactNode;
  /** What the user confirms in Production: "I understand that this …". */
  prodConfirm: ReactNode;
  count: number;
  labels: { test: string; all: string; only: string; testNote: string; allIcon?: ReactNode };
  /** Progress of work before the job starts, like copying dropped files. */
  preparing?: { label: string; done: number; total: number } | null;
  /** Creates and starts the job. Throws with a message the user can act on. */
  onStart: (trial: boolean) => Promise<void>;
  onBack: () => void;
}) {
  const isProd = connection.environment === "production";
  const [confirmed, setConfirmed] = useState(!isProd);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const start = async (trial: boolean) => {
    setBusy(true);
    setError(null);
    try {
      await onStart(trial);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <Card className="p-6">
        <div className="flex items-start gap-5">
          <div className="size-12 rounded-2xl grid place-items-center shrink-0 bg-brand-50 text-brand-700">{icon}</div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <div className="text-lg font-semibold text-stone-900">{title}</div>
              <EnvBadge env={connection.environment} />
            </div>
            <div className="text-sm text-stone-500 mt-1">{subtitle}</div>
          </div>
        </div>

        <div className="mt-6 space-y-4">
          {children}
          {isProd && (
            <label className="flex items-start gap-3 rounded-xl bg-red-50 ring-1 ring-red-200 p-4 cursor-pointer">
              <input type="checkbox" className="accent-red-600 mt-0.5 size-4" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
              <span className="text-sm text-red-900">{prodConfirm}</span>
            </label>
          )}
          {preparing && (
            <div className="space-y-2">
              <div className="text-sm text-stone-600">{preparing.label} {preparing.done.toLocaleString()} of {preparing.total.toLocaleString()}</div>
              <Progress value={(preparing.done / Math.max(1, preparing.total)) * 100} />
            </div>
          )}
          {error && <Callout tone="red">{error}</Callout>}
          {/* The test is the main action: check a few in Apricot before sending everything. */}
          {count > TRIAL ? (
            <div className="flex flex-wrap items-center gap-3">
              <Button size="lg" icon={<FlaskConical className="size-4" />} disabled={!confirmed} loading={busy} onClick={() => start(true)}>
                {labels.test}
              </Button>
              <Button variant="secondary" size="lg" icon={labels.allIcon} disabled={!confirmed || busy} onClick={() => start(false)}>
                {labels.all}
              </Button>
              <p className="w-full text-xs text-stone-500">{labels.testNote}</p>
            </div>
          ) : (
            <Button size="lg" icon={labels.allIcon} disabled={!confirmed} loading={busy} onClick={() => start(false)}>
              {labels.only}
            </Button>
          )}
        </div>
      </Card>
      <div className="flex justify-between">
        <Button variant="ghost" icon={<ArrowLeft className="size-4" />} onClick={onBack} disabled={busy}>Back</Button>
      </div>
    </div>
  );
}
