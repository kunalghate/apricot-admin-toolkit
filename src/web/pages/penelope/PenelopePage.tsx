// ALPHA: Penelope to Apricot form migration. Sign in to Penelope (a pasted Cookie header, kept in the
// toolkit's memory only), pick documents, read and translate them (one, or many at once), then open each
// form on the Forms canvas to review it and create it in Apricot.
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, BookOpenCheck, FileSearch, FlaskConical, LogOut, RefreshCw, Square, SquareCheck } from "lucide-react";
import { api, errorStatus } from "../../api";
import { Badge, Button, Callout, Card, cx, Input, Label, OrgBadge, PageHeader, plural, Progress, Spinner } from "../../components/ui";
import { DataTable, type Column } from "../../components/DataTable";
import { SidePanel } from "../../components/Overlay";
import { StepBar, StepTitle } from "../../components/StepNav";
import { useConfirm } from "../../components/Dialog";
import { afterSaves } from "../alpha/CreateForm";
import { when } from "../jobs/status";
import { readAndTranslate, translateAndSave, type Parents } from "./migrate";
import { RecordsCard } from "./RecordsCard";
import type { Connection, PenelopeDocStatus, PenelopeReadiness } from "../../../shared/types";

const SITE_KEY = "aat.penelopeSite";
const PARALLEL = 2;

export function PenelopePage({ connection, openDesign }: { connection: Connection; openDesign: (designId: string) => void }) {
  const [session, setSession] = useState<{ site: string; signedIn: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.penelopeSession().then(setSession).catch((e) => setError((e as Error).message));
  }, []);

  const header = (
    <PageHeader
      title={<span className="flex items-center gap-3">Penelope to Apricot form migration <Badge tone="amber"><FlaskConical className="size-3" /> Alpha</Badge></span>}
      subtitle="Rebuild Penelope documents as Apricot forms: the same questions, in the same order, laid out the same way. Each form opens on the Forms canvas to check before you create it."
      actions={
        session?.signedIn && (
          <Button
            variant="ghost"
            icon={<LogOut className="size-4" />}
            onClick={async () => {
              await api.penelopeSignOut();
              setSession({ site: session.site, signedIn: false });
            }}
          >
            Sign out of Penelope
          </Button>
        )
      }
    />
  );
  if (error) return <div className="animate-fade-up">{header}<Callout tone="red">{error}</Callout></div>;
  if (!session) return <Spinner />;
  return (
    <div className="animate-fade-up">
      {header}
      {session.signedIn ? (
        <Documents connection={connection} site={session.site} openDesign={openDesign} onSignedOut={() => setSession({ site: session.site, signedIn: false })} />
      ) : (
        <SignIn site={session.site} onSignedIn={(site) => setSession({ site, signedIn: true })} />
      )}
    </div>
  );
}

// ── Signing in ──────────────────────────────────────────────────────────────

function SignIn({ site: lastSite, onSignedIn }: { site: string; onSignedIn: (site: string) => void }) {
  const [site, setSite] = useState(() => lastSite || localStorage.getItem(SITE_KEY) || "");
  const [cookie, setCookie] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const next = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.penelopeSignIn(site, cookie);
      localStorage.setItem(SITE_KEY, r.site);
      setCookie("");
      onSignedIn(r.site);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div>
      <StepTitle title="Which Penelope do the documents come from?">
        The toolkit reads documents with your signed-in Penelope session. It opens only Penelope's screens for viewing document templates and never changes anything.
        The session stays in the toolkit's memory until you sign out or close the toolkit.
      </StepTitle>
      <Card className="p-6 space-y-5 max-w-3xl">
        <div>
          <Label htmlFor="pen-site">Penelope's address</Label>
          <Input id="pen-site" value={site} onChange={(e) => setSite(e.target.value)} placeholder="https://yourorg.athena-ca.com" />
        </div>
        <div>
          <Label htmlFor="pen-cookie" hint="Sign in to Penelope as someone who can set up documents. Press F12, open Network, click any request to Penelope, and copy the Cookie value under Request Headers.">
            Cookie header
          </Label>
          <textarea
            id="pen-cookie"
            value={cookie}
            onChange={(e) => setCookie(e.target.value)}
            rows={3}
            spellCheck={false}
            autoComplete="off"
            className="w-full rounded-lg bg-white px-3 py-2 text-sm font-mono ring-1 ring-stone-200 focus:outline-none focus:ring-2 focus:ring-brand-400"
          />
        </div>
      </Card>
      {error && <div className="mt-4 max-w-3xl"><Callout tone="red">{error}</Callout></div>}
      <StepBar next="Next: documents" busy={busy} missing={!site.trim() ? "Type Penelope's address." : !cookie.trim() ? "Paste the Cookie header." : null} onNext={next} />
    </div>
  );
}

// ── The documents ───────────────────────────────────────────────────────────

type Status = "new" | PenelopeReadiness | "made";

const STATUS: Record<Status, { label: string; tone: "neutral" | "green" | "amber" | "red" | "blue" }> = {
  new: { label: "Not read", tone: "neutral" },
  ready: { label: "Ready", tone: "green" },
  check: { label: "Check the notes", tone: "amber" },
  work: { label: "Needs work", tone: "red" },
  skip: { label: "Not a form", tone: "neutral" },
  made: { label: "Created in Apricot", tone: "blue" },
};

const statusOf = (d: PenelopeDocStatus): Status => (d.made.length ? "made" : d.translation?.readiness ?? "new");

interface Batch {
  ids: number[];
  done: number;
  failed: { id: number; title: string; error: string }[];
  startedAt: number;
}

function Documents({ connection, site, openDesign, onSignedOut }: { connection: Connection; site: string; openDesign: (id: string) => void; onSignedOut: () => void }) {
  const [docs, setDocs] = useState<PenelopeDocStatus[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [open, setOpen] = useState<number | null>(null);
  const [batch, setBatch] = useState<Batch | null>(null);
  // The Apricot form each record type's documents go under (RecordsCard).
  const [parents, setParents] = useState<Parents>({});
  const stopping = useRef(false);

  const load = () =>
    api
      .penelopeDocuments()
      .then(setDocs)
      .catch((e) => (errorStatus(e) === 401 ? onSignedOut() : setError((e as Error).message)));
  useEffect(() => {
    afterSaves().then(load);
  }, []);

  /** Puts one document's new state in the list, without asking Penelope for the list again. */
  const update = (d: Partial<PenelopeDocStatus> & { id: number }) => setDocs((list) => list?.map((x) => (x.id === d.id ? { ...x, ...d } : x)) ?? list);

  const runBatch = async (ids: number[]) => {
    stopping.current = false;
    const b: Batch = { ids, done: 0, failed: [], startedAt: Date.now() };
    setBatch({ ...b });
    let next = 0;
    let signedOut = false;
    await Promise.all(
      Array.from({ length: Math.min(PARALLEL, ids.length) }, async () => {
        while (next < ids.length && !stopping.current && !signedOut) {
          const id = ids[next++]!;
          try {
            const s = await readAndTranslate(connection, site, id, parents);
            update({ id, readAt: s.readAt, revisionId: s.revisionId, translation: s.translation, made: s.made });
          } catch (e) {
            if (errorStatus(e) === 401) signedOut = true;
            b.failed.push({ id, title: docs?.find((d) => d.id === id)?.title ?? String(id), error: (e as Error).message });
          }
          b.done++;
          setBatch({ ...b });
        }
      }),
    );
    setSelected(new Set());
    if (signedOut) onSignedOut();
  };

  const counts = useMemo(() => {
    const c: Record<Status, number> = { new: 0, ready: 0, check: 0, work: 0, skip: 0, made: 0 };
    for (const d of docs ?? []) c[statusOf(d)]++;
    return c;
  }, [docs]);

  if (error) return <Callout tone="red">{error}</Callout>;
  if (!docs) return <Spinner label="Reading Penelope's document list…" />;

  const running = batch && batch.done < batch.ids.length;
  const unread = docs.filter((d) => statusOf(d) === "new" && d.class !== "Letter");
  const toggle = (id: number) => setSelected((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  });

  const columns: Column<PenelopeDocStatus>[] = [
    {
      id: "pick",
      header: "",
      width: "2.5rem",
      cell: (d) => (
        <button
          onClick={(e) => {
            e.stopPropagation();
            toggle(d.id);
          }}
          className="text-stone-400 hover:text-stone-700 cursor-pointer"
          aria-label={selected.has(d.id) ? `Don't read ${d.title}` : `Read ${d.title}`}
          disabled={!!running}
        >
          {selected.has(d.id) ? <SquareCheck className="size-4 text-brand-700" /> : <Square className="size-4" />}
        </button>
      ),
    },
    { id: "title", header: "Document", cell: (d) => <span className="font-medium text-stone-900">{d.title}</span>, sortValue: (d) => d.title },
    {
      id: "class",
      header: "Class",
      cell: (d) => <span className="text-stone-600">{d.class}</span>,
      sortValue: (d) => d.class,
      filter: { label: "Class", options: [...new Set(docs.map((d) => d.class))].sort().map((c) => ({ value: c, label: c })), value: (d) => d.class },
      nowrap: true,
    },
    { id: "category", header: "Category", cell: (d) => <span className="text-stone-500">{d.category}</span>, sortValue: (d) => d.category, nowrap: true },
    {
      id: "status",
      header: "Status",
      cell: (d) => <Badge tone={STATUS[statusOf(d)].tone}>{STATUS[statusOf(d)].label}</Badge>,
      sortValue: (d) => Object.keys(STATUS).indexOf(statusOf(d)),
      filter: { label: "Status", options: (Object.keys(STATUS) as Status[]).map((s) => ({ value: s, label: STATUS[s].label })), value: (d) => statusOf(d) },
      nowrap: true,
    },
  ];

  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 mb-4 text-sm text-stone-600">
        <span>
          Reading from <span className="font-medium text-stone-900">{site.replace(/^https:\/\//, "")}</span>. Forms are created in{" "}
          <span className="font-medium text-stone-900">{connection.name}</span> <OrgBadge orgId={connection.orgId} />.
        </span>
        <span className="text-stone-400">
          {docs.length.toLocaleString()} documents · {counts.ready + counts.check + counts.work + counts.made} translated · {counts.made} created
        </span>
      </div>

      <RecordsCard connection={connection} site={site} docs={docs} openDesign={openDesign} onParents={setParents} onSignedOut={onSignedOut} />

      <h2 className="text-sm font-semibold text-stone-700 mb-3">Then: the documents</h2>
      {batch && (
        <Card className="p-4 mb-4">
          <div className="flex items-center gap-4">
            <div className="flex-1 space-y-1.5">
              <div className="text-sm text-stone-700 flex justify-between">
                <span>
                  {running ? "Reading and translating" : stopping.current ? "Stopped after" : "Read and translated"} {batch.done.toLocaleString()} of {batch.ids.length.toLocaleString()}
                </span>
                {batch.failed.length > 0 && <span className="text-red-700">{plural(batch.failed.length, "document")} failed</span>}
              </div>
              <Progress value={(batch.done / batch.ids.length) * 100} />
            </div>
            {running ? (
              <Button variant="secondary" size="sm" onClick={() => (stopping.current = true)}>Stop</Button>
            ) : (
              <Button variant="ghost" size="sm" onClick={() => setBatch(null)}>Close</Button>
            )}
          </div>
          {!running && batch.failed.length > 0 && (
            <ul className="mt-3 space-y-1 text-sm text-red-700">
              {batch.failed.slice(0, 8).map((f) => <li key={f.id}><span className="font-medium">{f.title}</span>: {f.error}</li>)}
              {batch.failed.length > 8 && <li>… and {batch.failed.length - 8} more</li>}
            </ul>
          )}
        </Card>
      )}

      <DataTable
        columns={columns}
        rows={docs}
        rowKey={(d) => d.id}
        searchText={(d) => `${d.title} ${d.category}`}
        searchPlaceholder="Search documents"
        initialSort={{ id: "title", dir: "asc" }}
        onRowClick={(d) => setOpen(d.id)}
        toolbar={
          <div className="flex items-center gap-2">
            {selected.size > 0 ? (
              <>
                <Button size="sm" icon={<BookOpenCheck className="size-4" />} disabled={!!running} onClick={() => runBatch([...selected])}>
                  Read and translate {plural(selected.size, "document")}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())} disabled={!!running}>Clear</Button>
              </>
            ) : (
              unread.length > 0 && (
                <Button size="sm" variant="secondary" disabled={!!running} onClick={() => setSelected(new Set(unread.map((d) => d.id)))}>
                  Pick all not read ({unread.length.toLocaleString()})
                </Button>
              )
            )}
          </div>
        }
        empty="Penelope shows no active documents."
      />
      <p className="mt-3 text-xs text-stone-500">Click a document to read and translate just that one, or to see what it became.</p>

      {open !== null && (
        <DocumentPanel
          connection={connection}
          site={site}
          doc={docs.find((d) => d.id === open)!}
          parents={parents}
          busyElsewhere={!!running}
          onClose={() => setOpen(null)}
          onChanged={update}
          onSignedOut={onSignedOut}
          openDesign={openDesign}
        />
      )}
    </div>
  );
}

// ── One document ────────────────────────────────────────────────────────────

function DocumentPanel({
  connection,
  site,
  doc,
  parents,
  busyElsewhere,
  onClose,
  onChanged,
  onSignedOut,
  openDesign,
}: {
  connection: Connection;
  site: string;
  doc: PenelopeDocStatus;
  parents: Parents;
  busyElsewhere: boolean;
  onClose: () => void;
  onChanged: (d: Partial<PenelopeDocStatus> & { id: number }) => void;
  onSignedOut: () => void;
  openDesign: (id: string) => void;
}) {
  const [busy, setBusy] = useState<"read" | "translate" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const confirm = useConfirm();
  const t = doc.translation;
  const status = statusOf(doc);

  const run = async (what: "read" | "translate") => {
    if (t?.designs.length) {
      const ok = await confirm({
        title: what === "read" ? "Read it from Penelope again?" : "Translate it again?",
        body: "Its forms in the toolkit are made again from the document. Changes made to them on the canvas are lost. Forms already created in Apricot stay as they are.",
        confirmLabel: what === "read" ? "Read again" : "Translate again",
      });
      if (!ok) return;
    }
    setBusy(what);
    setError(null);
    try {
      const s = what === "read" ? await readAndTranslate(connection, site, doc.id, parents) : await translateAndSave(connection, site, await api.penelopeStored(site, doc.id), parents);
      onChanged({ id: doc.id, readAt: s.readAt, revisionId: s.revisionId, translation: s.translation, made: s.made });
    } catch (e) {
      if (errorStatus(e) === 401) onSignedOut();
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <SidePanel title={doc.title} subtitle={[doc.class, doc.category].filter(Boolean).join(" · ")} onClose={onClose} width="36rem" locked={!!busy}>
      <div className="space-y-6">
        {!doc.readAt ? (
          <div className="space-y-4">
            <p className="text-sm text-stone-600 leading-relaxed">
              The toolkit reads the document's revision in use from Penelope (its questions, layout, lists, signatures, conditions and scores), then translates it into an Apricot form.
            </p>
            {doc.class === "Letter" && <Callout tone="amber">A letter is a merge template, not data entry, so it doesn't become a form.</Callout>}
            <Button icon={<FileSearch className="size-4" />} loading={busy === "read"} disabled={busyElsewhere} onClick={() => run("read")}>
              Read and translate
            </Button>
            {busy === "read" && <p className="text-xs text-stone-500">A large document takes a minute: Penelope shows each question's settings on its own screen.</p>}
          </div>
        ) : (
          <>
            <div className="flex items-center gap-3">
              <Badge tone={STATUS[status].tone}>{STATUS[status].label}</Badge>
              <span className="text-xs text-stone-500">Read {when(doc.readAt)}{doc.revisionId ? ` · revision ${doc.revisionId}` : ""}</span>
            </div>

            {t && t.designs.length > 0 && (
              <div>
                <div className="text-sm font-medium text-stone-800 mb-2">{t.designs.length === 1 ? "Its form" : "Its forms"}</div>
                <div className="rounded-xl ring-1 ring-stone-200 divide-y divide-stone-100">
                  {t.designs.map((d) => (
                    <button key={d.designId} onClick={() => openDesign(d.designId)} className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-stone-50 cursor-pointer group">
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-medium text-stone-900 truncate">{d.name}</div>
                        <div className="text-xs text-stone-500">{d.role === "main" ? "The document" : d.role === "composite" ? "A composite question, as a linked Tier 2 form" : "A repeated sub-document, as a linked Tier 2 form"}</div>
                      </div>
                      <span className="text-sm text-brand-700 flex items-center gap-1 opacity-70 group-hover:opacity-100">Open <ArrowRight className="size-4" /></span>
                    </button>
                  ))}
                </div>
                {doc.made.length > 0 && <p className="mt-2 text-xs text-stone-500">Created in Apricot as form {doc.made.map((m) => m.formId).join(", ")}.</p>}
              </div>
            )}

            {t && t.notes.length > 0 && (
              <div>
                <div className="text-sm font-medium text-stone-800 mb-2">What to know</div>
                <ul className="space-y-2.5 text-sm text-stone-700 leading-relaxed">
                  {t.notes.map((n, i) => (
                    <li key={i} className="flex gap-2.5">
                      <span className={cx("mt-2 size-1.5 shrink-0 rounded-full", t.readiness === "work" && i === 0 ? "bg-red-500" : "bg-stone-400")} />
                      <span>{n}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex gap-2 pt-2 border-t border-stone-100">
              <Button variant="secondary" size="sm" icon={<RefreshCw className="size-4" />} loading={busy === "read"} disabled={!!busy || busyElsewhere} onClick={() => run("read")}>
                Read again from Penelope
              </Button>
              <Button variant="ghost" size="sm" loading={busy === "translate"} disabled={!!busy} onClick={() => run("translate")}>
                Translate again
              </Button>
            </div>
          </>
        )}
        {error && <Callout tone="red">{error}</Callout>}
      </div>
    </SidePanel>
  );
}
