// The note on a step whose choices came from an earlier job: which job, and what didn't carry over.
import { History } from "lucide-react";
import { Callout, Chip, Fact } from "../../components/ui";
import { jobWhen } from "../../lib/setup";

export function FromJobNote({ createdAt, lines, empty = "Every choice carried over." }: { createdAt: string; lines: { label: string; items: string[] | string }[]; empty?: string }) {
  const shown = lines.filter((l) => l.items.length > 0);
  return (
    <Callout tone="blue" icon={<History className="size-4" />} title={`Choices from the job of ${jobWhen(createdAt)}`}>
      {shown.length === 0 && empty}
      {shown.length > 0 && (
        <dl className="mt-1 space-y-1.5">
          {shown.map((l) => (
            <Fact key={l.label} label={l.label} labelWidth="9rem">
              {typeof l.items === "string" ? l.items : l.items.map((x) => <Chip key={x}>{x}</Chip>)}
            </Fact>
          ))}
        </dl>
      )}
    </Callout>
  );
}
