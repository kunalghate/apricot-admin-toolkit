// "Where are the files?" for a file field, in a window over the Fields step. Same picker as Attach
// files: this computer and network drives, zip, SFTP/FTP, or files dragged onto the page.
import { useState } from "react";
import { api } from "../../api";
import { Callout, Progress } from "../../components/ui";
import { Modal } from "../../components/Overlay";
import { LocationPicker, type PickedFiles } from "../../components/LocationPicker";

export function FilesWindow({ title, examples, onPicked, onClose }: { title: string; examples: string[]; onPicked: (p: PickedFiles) => void; onClose: () => void }) {
  const [preparing, setPreparing] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const picked = async (p: PickedFiles) => {
    // Dragged-in files are copied into the toolkit's folder now, so the check can see them and the
    // upload doesn't depend on this page.
    if (p.location.kind === "dropped") {
      const stageId = p.location.stageId;
      const list = p.files.filter((f) => f.file);
      setPreparing({ done: 0, total: list.length });
      try {
        let next = 0;
        let done = 0;
        await Promise.all(
          Array.from({ length: 4 }, async () => {
            while (next < list.length) {
              const f = list[next++]!;
              await api.stage(stageId, f.file!, f.path);
              setPreparing({ done: ++done, total: list.length });
            }
          }),
        );
      } catch (e) {
        setError((e as Error).message);
        setPreparing(null);
        return;
      }
    }
    onPicked(p);
  };

  return (
    <Modal
      title={title}
      onClose={onClose}
      locked={!!preparing}
      subtitle={
        examples.length > 0 && (
          <span className="flex flex-wrap items-center gap-1">
            Names in your file:
            {examples.slice(0, 3).map((x) => (
              <span key={x} className="rounded-md bg-stone-100 px-1.5 py-0.5 text-stone-700">{x}</span>
            ))}
          </span>
        )
      }
    >
      {error && <div className="mb-4"><Callout tone="red">{error}</Callout></div>}
      {preparing ? (
        <div className="space-y-2 py-6">
          <div className="text-sm text-stone-600">Getting the files ready… {preparing.done.toLocaleString()} of {preparing.total.toLocaleString()}</div>
          <Progress value={(preparing.done / Math.max(1, preparing.total)) * 100} />
        </div>
      ) : (
        <LocationPicker onPicked={picked} />
      )}
    </Modal>
  );
}

const isURL = (s: string) => /^https?:\/\//i.test(s.trim());

/** For file cells that are web links, no location is needed. */
export function webLinks(values: string[]) {
  const filled = values.filter((v) => v.trim());
  return filled.length > 0 && filled.every(isURL);
}

/** How many of these file names are in the picked location (by path, or by name). */
export function foundIn(p: PickedFiles, names: string[]) {
  if (p.location.kind === "web") return { found: names.filter(isURL).length, missing: names.filter((n) => !isURL(n)) };
  const paths = new Set(p.files.map((f) => f.path.replaceAll("\\", "/").toLowerCase()));
  const base = new Set(p.files.map((f) => f.name.toLowerCase()));
  const missing: string[] = [];
  let found = 0;
  for (const n of names) {
    const k = n.trim().replaceAll("\\", "/").replace(/^\.\//, "").toLowerCase();
    if (isURL(n) || paths.has(k) || base.has(k.split("/").pop()!)) found++;
    else missing.push(n);
  }
  return { found, missing };
}
