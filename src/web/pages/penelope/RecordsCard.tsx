// ALPHA: Penelope's record types, the parents of its documents. First in the migration: a document's form
// goes under its record type's Apricot form. For each one the admin makes a Tier 1 form from Penelope's
// fields (opened on the Forms canvas, created from there), or picks a form already in Apricot.
import { useEffect, useState } from "react";
import { ArrowRight, Check, FileSearch, Link2, UserRound } from "lucide-react";
import { api, errorStatus } from "../../api";
import { Badge, Button, Callout, Card, plural } from "../../components/ui";
import { Combobox } from "../../components/Combobox";
import { applyParent, parentsOf, recordTypeOf, type Parents } from "./migrate";
import { translateRecord } from "./translate";
import type { Connection, FormSummary, PenelopeDocStatus, PenelopeRecordStatus } from "../../../shared/types";

const ABOUT: Record<string, { title: string; who: string }> = {
  Individual: { title: "Individual", who: "an individual" },
};

export function RecordsCard({
  connection,
  site,
  docs,
  openDesign,
  onParents,
  onSignedOut,
}: {
  connection: Connection;
  site: string;
  docs: PenelopeDocStatus[];
  openDesign: (id: string) => void;
  onParents: (p: Parents) => void;
  onSignedOut: () => void;
}) {
  const [records, setRecords] = useState<PenelopeRecordStatus[] | null>(null);
  const [forms, setForms] = useState<FormSummary[] | null>(null);
  const [picking, setPicking] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "red" | "green"; text: string } | null>(null);

  const show = (list: PenelopeRecordStatus[]) => {
    setRecords(list);
    onParents(parentsOf(list, connection));
  };
  useEffect(() => {
    api.penelopeRecords(site, connection.id).then(show).catch((e) => setMessage({ tone: "red", text: (e as Error).message }));
    api.forms(connection.id).then(setForms).catch(() => setForms([]));
  }, [site, connection.id]);

  if (!records) return null;

  /** The designs of documents completed for this record type (all of them: the document's form and its linked forms). */
  const designsFor = (name: string) =>
    docs.filter((d) => d.translation && recordTypeOf(d.translation.completedFor ?? "") === name).flatMap((d) => d.translation!.designs.map((x) => x.designId));
  const docCount = (name: string) => docs.filter((d) => d.translation && recordTypeOf(d.translation.completedFor ?? "") === name).length;

  const make = async (r: PenelopeRecordStatus) => {
    setBusy(r.name);
    setMessage(null);
    try {
      const record = r.record ?? (await api.penelopeReadRecord(r.name));
      const t = translateRecord(record);
      const saved = r.designId ? await api.saveDesign(r.designId, t.design).catch(() => null) : null;
      const id = saved?.id ?? (await api.addDesign(connection.id, t.design)).id;
      show(await api.penelopeSetRecord(r.name, { site, connectionId: connection.id, designId: id }));
      openDesign(id);
    } catch (e) {
      if (errorStatus(e) === 401) onSignedOut();
      setMessage({ tone: "red", text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const pick = async (r: PenelopeRecordStatus, formId: number) => {
    setPicking(null);
    setMessage(null);
    show(await api.penelopeSetRecord(r.name, { site, connectionId: connection.id, formId }));
  };

  const putUnder = async (r: PenelopeRecordStatus, formId: number) => {
    setBusy(r.name);
    setMessage(null);
    try {
      const n = await applyParent(designsFor(r.name), formId);
      setMessage({ tone: "green", text: n ? `${plural(n, "form")} now go${n === 1 ? "es" : ""} under form ${formId}.` : `Every translated form already goes under form ${formId}.` });
    } catch (e) {
      setMessage({ tone: "red", text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const tier1 = (forms ?? []).filter((f) => f.parentFormId === 0);
  return (
    <div className="mb-6">
      <h2 className="text-sm font-semibold text-stone-700 mb-1">First: who the documents are for</h2>
      <p className="text-sm text-stone-500 mb-3 max-w-3xl">
        Every Penelope document is completed for a record, such as an individual. In Apricot that record is a Tier 1 form, and the documents' forms go under it.
      </p>
      {records.map((r) => {
        const about = ABOUT[r.name] ?? { title: r.name, who: r.name.toLowerCase() };
        const made = r.made.filter((m) => m.connectionId === connection.id);
        const formId = r.formId || made[made.length - 1]?.formId || 0;
        const formName = forms?.find((f) => f.id === formId)?.name;
        const count = docCount(r.name);
        return (
          <Card key={r.name} className="p-5">
            <div className="flex items-start gap-4">
              <div className="size-10 rounded-xl bg-brand-100 text-brand-700 grid place-items-center shrink-0">
                <UserRound className="size-5" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-stone-900">{about.title}</span>
                  {formId ? <Badge tone="green"><Check className="size-3" /> Set up</Badge> : r.designId ? <Badge tone="amber">Not created yet</Badge> : <Badge>Not set up</Badge>}
                </div>
                <p className="text-sm text-stone-600 mt-1">
                  {formId ? (
                    <>
                      Documents completed for {about.who} go under <span className="font-medium text-stone-900">{formName ?? `form ${formId}`}</span> (form {formId}){r.formId ? ", a form already in Apricot" : ""}.
                    </>
                  ) : r.designId ? (
                    "The Tier 1 form made from Penelope's fields is ready to check. Open it and create it in Apricot; documents then go under it."
                  ) : (
                    `Make a Tier 1 form from Penelope's ${about.title} fields, or use a form already in Apricot.`
                  )}
                  {count > 0 && ` ${plural(count, "translated document")} ${count === 1 ? "is" : "are"} completed for ${about.who}.`}
                </p>

                {picking === r.name ? (
                  <div className="mt-3 flex items-center gap-2 max-w-xl">
                    <Combobox
                      value=""
                      options={tier1.map((f) => ({ value: String(f.id), label: `${f.name} (${f.id})` }))}
                      onChange={(v) => pick(r, Number(v))}
                      placeholder="Pick a Tier 1 form"
                      noun="form"
                      className="flex-1"
                    />
                    <Button variant="ghost" size="sm" onClick={() => setPicking(null)}>Cancel</Button>
                  </div>
                ) : (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {r.designId ? (
                      <Button size="sm" variant={formId ? "secondary" : "primary"} icon={<ArrowRight className="size-4" />} onClick={() => openDesign(r.designId)}>
                        Open the {r.name === "Individual" ? "Person" : about.title} form
                      </Button>
                    ) : (
                      !r.formId && (
                        <Button size="sm" icon={<FileSearch className="size-4" />} loading={busy === r.name} onClick={() => make(r)}>
                          Make a form from Penelope's fields
                        </Button>
                      )
                    )}
                    {formId > 0 && count > 0 && (
                      <Button size="sm" variant="secondary" loading={busy === r.name} onClick={() => putUnder(r, formId)}>
                        Put translated documents under it
                      </Button>
                    )}
                    {r.formId ? (
                      <Button size="sm" variant="ghost" onClick={() => pick(r, 0)}>Don't use form {r.formId}</Button>
                    ) : (
                      <Button size="sm" variant="ghost" icon={<Link2 className="size-4" />} onClick={() => setPicking(r.name)} disabled={!tier1.length}>
                        Use a form already in Apricot
                      </Button>
                    )}
                  </div>
                )}
              </div>
            </div>
            {message && <div className="mt-4"><Callout tone={message.tone}>{message.text}</Callout></div>}
          </Card>
        );
      })}
    </div>
  );
}
