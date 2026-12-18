// ALPHA: reading a Penelope document and saving what it translates to. The server reads Penelope and
// keeps the read; the page translates it (translate.ts) and saves the designs through the Forms (Alpha)
// design store, so the canvas and "Create in Apricot" are the same ones the Forms page uses.
import { api } from "../../api";
import { translateDocument } from "./translate";
import type { Connection, PenelopeDesignRef, PenelopeRecordStatus, PenelopeStored } from "../../../shared/types";

/** Apricot form ID per Penelope record type ("Individual" → 130), in this connection. */
export type Parents = Record<string, number>;

/** The Apricot form a record type's documents go under: one picked in Apricot, or the one created from its design. */
export function parentsOf(records: PenelopeRecordStatus[], connection: Connection): Parents {
  const out: Parents = {};
  for (const r of records) {
    const made = r.made.filter((m) => m.connectionId === connection.id);
    const id = r.formId || made[made.length - 1]?.formId || 0;
    if (id) out[r.name] = id;
  }
  return out;
}

/** Penelope's "completed for" names the record type, sometimes with more words ("Individual Completed For"). */
export const recordTypeOf = (completedFor: string) => (/individual/i.test(completedFor) ? "Individual" : completedFor);

/**
 * Translates a read document and saves its designs. Designs saved from an earlier translation are
 * replaced (same IDs), so links from the module's list keep working. With its record type's form known,
 * every design goes under it.
 */
export async function translateAndSave(connection: Connection, site: string, stored: PenelopeStored, parents: Parents = {}): Promise<PenelopeStored> {
  if (!stored.doc) throw new Error("The toolkit has no read of this document.");
  const t = translateDocument(stored.doc);
  const parent = parents[recordTypeOf(stored.doc.completedFor)] ?? 0;
  const before = stored.translation?.designs ?? [];
  const refs: PenelopeDesignRef[] = [];
  for (const d of t.designs) {
    const design = parent && d.design.tier2 ? { ...d.design, parentId: parent } : d.design;
    const old = before.find((b) => b.role === d.role && (b.partId ?? 0) === (d.partId ?? 0));
    const saved = old ? await api.saveDesign(old.designId, design).catch(() => null) : null;
    const id = saved?.id ?? (await api.addDesign(connection.id, design)).id;
    refs.push({ designId: id, role: d.role, name: d.name, ...(d.partId ? { partId: d.partId } : {}) });
  }
  // Designs the new translation doesn't make any more (a composite was removed in Penelope).
  for (const b of before) if (!refs.some((r) => r.designId === b.designId)) await api.removeDesign(b.designId).catch(() => {});
  const notes = parent ? t.notes.filter((n) => !/^Penelope completes this document for/.test(n)) : t.notes;
  return api.penelopeSaveTranslation(site, stored.id, { designs: refs, readiness: t.readiness, notes, fieldMap: t.fieldMap, completedFor: stored.doc.completedFor });
}

/** Reads one document from Penelope, then translates it. */
export async function readAndTranslate(connection: Connection, site: string, id: number, parents: Parents = {}): Promise<PenelopeStored> {
  const stored = await api.penelopeRead(id);
  return translateAndSave(connection, site, stored, parents);
}

/**
 * Puts the Tier 2 designs of documents completed for a record type under its Apricot form, without
 * translating them again (changes made on the canvas stay). Designs already created in Apricot are left.
 */
export async function applyParent(designIds: string[], formId: number, onProgress?: (done: number) => void): Promise<number> {
  let changed = 0;
  for (let i = 0; i < designIds.length; i++) {
    const d = await api.design(designIds[i]!).catch(() => null);
    const design = d?.design as { parentId?: number; tier2?: boolean } | undefined;
    if (d && design && (design.tier2 || (design.parentId ?? 0) > 0) && design.parentId !== formId && !d.made.length) {
      await api.saveDesign(d.id, { ...design, parentId: formId });
      changed++;
    }
    onProgress?.(i + 1);
  }
  return changed;
}
