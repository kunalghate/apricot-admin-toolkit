// ALPHA: a form made from a Penelope document, on the Forms canvas (the same designer, so its
// improvements reach both modules). The translation's notes open from the canvas's top bar.
import { useEffect, useState } from "react";
import { api } from "../../api";
import { Spinner } from "../../components/ui";
import { CreateFormAlpha } from "../alpha/CreateForm";
import { translateRecord } from "./translate";
import type { Connection } from "../../../shared/types";

export function PenelopeCanvas({ connection, designId, onBack, onOpen }: { connection: Connection; designId: string; onBack: () => void; onOpen: (id: string) => void }) {
  const [notes, setNotes] = useState<{ title: string; items: string[] } | null>(null);
  useEffect(() => {
    (async () => {
      try {
        const src = await api.penelopeDesignSource(designId);
        if (!src.site) return setNotes({ title: "", items: [] });
        if (!src.docId) {
          // A record type's Tier 1 form: its notes come from translating the record again.
          const r = (await api.penelopeRecords(src.site, connection.id)).find((x) => x.designId === designId);
          return setNotes(r?.record ? { title: `From Penelope: the ${r.name} record`, items: translateRecord(r.record).notes } : { title: "", items: [] });
        }
        const stored = await api.penelopeStored(src.site, src.docId);
        setNotes({ title: `From Penelope: ${stored.title}`, items: stored.translation?.notes ?? [] });
      } catch {
        setNotes({ title: "", items: [] });
      }
    })();
  }, [designId]);
  if (!notes) return <div className="py-16 grid place-items-center"><Spinner label="Opening the form…" /></div>;
  return (
    <CreateFormAlpha
      connection={connection}
      designId={designId}
      backLabel="Penelope migration"
      notes={notes.items.length ? notes : undefined}
      onSaved={() => {}}
      onBack={onBack}
      onOpen={onOpen}
    />
  );
}
