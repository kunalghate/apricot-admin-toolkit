import { useEffect, useState } from "react";
import { ArrowRightLeft, FilePlus2, Files, History, Home, LayoutTemplate, PlugZap, TriangleAlert } from "lucide-react";
import { api } from "./api";
import { cx, Spinner } from "./components/ui";
import { ConnectionsPage, ConnectForm } from "./pages/Connections";
import { BonterraLogo } from "./components/BonterraLogo";
import { CommunityFooter, useCommunityNotice } from "./components/CommunityNotice";
import { canLeave } from "./lib/nav";
import { HomePage } from "./pages/Home";
import { AttachFilesPage } from "./pages/attach/AttachFiles";
import { DownloadFilesPage } from "./pages/download/DownloadFiles";
import { FilesPage } from "./pages/FilesPage";
import { RecordsPage } from "./pages/records/RecordsPage";
import { CreateFormAlpha } from "./pages/alpha/CreateForm";
import { FormsPage } from "./pages/alpha/FormsPage";
import { PenelopePage } from "./pages/penelope/PenelopePage";
import { PenelopeCanvas } from "./pages/penelope/PenelopeCanvas";
import { RunsPage } from "./pages/jobs/JobsList";
import { JobPage, type Reuse } from "./pages/jobs/JobPage";
import type { Connection, JobSummary } from "../shared/types";

export type Page = "home" | "files" | "attach" | "download" | "records" | "connections" | "runs" | "forms" | "penelope";
/** Starting a job from an earlier one: "again" with new input, or "copy" to change its choices. */
export type FromJob = { id: string; how: Reuse };
/**
 * A form in the designer: a saved one (id) or a new one. n counts visits, so opening the designer
 * again starts it fresh, while a new form getting its ID once saved doesn't.
 */
export type Route =
  | { page: Page; from?: FromJob }
  | { page: "run"; id: string }
  | { page: "form"; id?: string; n: number }
  /** A form made from a Penelope document, on the canvas. */
  | { page: "penelopeForm"; id: string; n: number };

let formVisits = 0;

const ACTIVE_KEY = "aat.activeConnection";

/** Pages with steps that ask before they're left. */
const hasSteps = (p: Route["page"]) => p === "attach" || p === "download" || p === "records";

function readRoute(): Route {
  const h = location.hash.replace(/^#\/?/, "");
  const run = h.match(/^runs\/([\w-]+)$/);
  if (run) return { page: "run", id: run[1]! };
  const from = h.match(/^(attach|records)\/(again|copy)\/([\w-]+)$/);
  if (from) return { page: from[1] as Page, from: { id: from[3]!, how: from[2] as Reuse } };
  const form = h.match(/^forms\/([\w-]+)$/);
  if (form) return { page: "form", id: form[1] === "new" ? undefined : form[1], n: ++formVisits };
  if (h === "alpha-form") return { page: "form", n: ++formVisits };
  const pform = h.match(/^penelope\/forms\/([\w-]+)$/);
  if (pform) return { page: "penelopeForm", id: pform[1]!, n: ++formVisits };
  const pages: Page[] = ["files", "attach", "download", "records", "connections", "runs", "forms", "penelope"];
  return { page: pages.includes(h as Page) ? (h as Page) : "home" };
}

const safeGet = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const safeSet = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {}
};

export function App() {
  const [route, setRoute] = useState<Route>(readRoute());
  const [connections, setConnections] = useState<Connection[] | null>(null);
  const [activeId, setActiveId] = useState<string | null>(safeGet(ACTIVE_KEY));
  const [version, setVersion] = useState("");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [runs, setRuns] = useState<JobSummary[]>([]);
  useCommunityNotice();

  // Keep an eye on runs for the sidebar indicator and the home page.
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const load = async () => {
      clearTimeout(t);
      const r = await api.runs().catch(() => null);
      if (r) setRuns(r);
      t = setTimeout(load, r?.some((x) => x.state === "running") ? 3000 : 10000);
    };
    load();
    // Refresh straight away when an upload starts, stops or finishes.
    window.addEventListener("aat-uploads-changed", load);
    return () => {
      clearTimeout(t);
      window.removeEventListener("aat-uploads-changed", load);
    };
  }, []);

  useEffect(() => {
    const onHash = () => setRoute(readRoute());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const refresh = async () => {
    try {
      const list = await api.connections();
      setConnections(list);
      setLoadError(null);
      if (!list.find((c) => c.id === activeId)) choose(list[0]?.id ?? null);
    } catch (e) {
      setLoadError((e as Error).message);
    }
  };

  useEffect(() => {
    refresh();
    api.app().then((a) => setVersion(a.version)).catch(() => {});
  }, []);

  const choose = (id: string | null) => {
    setActiveId(id);
    if (id) safeSet(ACTIVE_KEY, id);
  };

  const go = async (r: string) => {
    if (hasSteps(route.page) && location.hash.replace(/^#\/?/, "") !== r && !(await canLeave({ kind: "leave" }))) return;
    location.hash = `/${r}`;
  };

  /** Switching connections from the sidebar. Asks first if the attach steps have work in them. */
  const switchTo = async (id: string) => {
    const to = connections?.find((c) => c.id === id);
    if (to && id !== activeId && hasSteps(route.page) && !(await canLeave({ kind: "switch", to }))) return;
    choose(id);
  };

  if (loadError) {
    return (
      <div className="h-full grid place-items-center p-6">
        <div className="max-w-md text-center">
          <TriangleAlert className="size-10 text-amber-500 mx-auto mb-3" />
          <p className="text-stone-700">{loadError}</p>
        </div>
      </div>
    );
  }

  if (!connections) return <div className="h-full grid place-items-center"><Spinner label="Starting…" /></div>;

  // First run: nothing to do until we're connected.
  if (connections.length === 0) {
    return (
      <div className="min-h-full grid place-items-center p-6 bg-gradient-to-b from-brand-50 to-stone-50">
        <div className="w-full max-w-lg animate-fade-up">
          <div className="text-center mb-8">
            <BonterraLogo className="h-9 mx-auto mb-8 text-brand-900" />
            <h1 className="text-3xl font-semibold tracking-tight text-brand-900">Apricot Admin Toolkit</h1>
            <p className="mt-2 text-stone-500">Connect to your Apricot organization to get started.</p>
          </div>
          <ConnectForm
            onConnected={async (c) => {
              choose(c.id);
              await refresh();
            }}
          />
          <CommunityFooter className="text-center mt-6" />
        </div>
      </div>
    );
  }

  const active = connections.find((c) => c.id === activeId) ?? connections[0]!;
  const nav: { id: Page; label: string; icon: typeof Home; alpha?: boolean }[] = [
    { id: "home", label: "Home", icon: Home },
    { id: "files", label: "Files", icon: Files },
    { id: "records", label: "Create or update records", icon: FilePlus2 },
    { id: "forms", label: "Forms", icon: LayoutTemplate, alpha: true },
    { id: "penelope", label: "Penelope migration", icon: ArrowRightLeft, alpha: true },
    { id: "runs", label: "Jobs", icon: History },
    { id: "connections", label: "Connections", icon: PlugZap },
  ];
  const running = runs.filter((r) => r.state === "running").length;
  const navActive = (id: Page) =>
    route.page === id ||
    (id === "runs" && route.page === "run") ||
    (id === "forms" && route.page === "form") ||
    (id === "files" && (route.page === "attach" || route.page === "download")) ||
    (id === "penelope" && route.page === "penelopeForm");

  return (
    <div className="h-full flex">
      <aside className="w-64 shrink-0 border-r border-stone-200/80 bg-white/60 flex flex-col">
        <div className="px-5 pt-6 pb-5">
          <BonterraLogo className="h-6 text-brand-900" />
          <div className="mt-3 text-[13px] font-medium text-stone-600 tracking-tight">Apricot Admin Toolkit</div>
        </div>
        <nav className="px-3 space-y-0.5">
          {nav.map((n) => (
            <button
              key={n.id}
              onClick={() => go(n.id)}
              className={cx(
                "w-full flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors cursor-pointer",
                navActive(n.id)
                  ? "bg-brand-100/70 text-brand-900 font-medium shadow-[inset_3px_0_0_var(--color-lime-500)]"
                  : "text-stone-600 hover:bg-stone-100 hover:text-stone-900",
              )}
            >
              <n.icon className="size-4" /> {n.label}
              {n.alpha && <span className="ml-auto rounded-md bg-amber-100 text-amber-800 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide">Alpha</span>}
              {n.id === "runs" && running > 0 && (
                <span className="ml-auto flex items-center gap-1.5 text-xs text-sky-700">
                  <span className="size-2 rounded-full bg-sky-500 animate-pulse" /> {running}
                </span>
              )}
            </button>
          ))}
        </nav>
        <div className="mt-auto p-3">
          <div className="rounded-xl bg-stone-50 ring-1 ring-stone-200/80 p-3">
            <div className="text-xs text-stone-500 mb-1.5">Connected to</div>
            {connections.length > 1 ? (
              <select
                className="w-full bg-transparent text-sm font-medium text-stone-900 focus:outline-none cursor-pointer"
                value={active.id}
                onChange={(e) => switchTo(e.target.value)}
              >
                {connections.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            ) : (
              <div className="text-sm font-medium text-stone-900 truncate">{active.name}</div>
            )}
            <div className="mt-1.5 text-xs text-stone-400">{active.orgId ? `Organization ${active.orgId}` : "Organization not known yet"}</div>
          </div>
          {version && <div className="text-[11px] text-stone-400 text-center mt-3">Version {version}</div>}
          <CommunityFooter className="text-center mt-1.5 px-2" />
        </div>
      </aside>

      <main className="flex-1 min-w-0 overflow-y-auto">
        <div className={route.page === "form" || route.page === "penelopeForm" ? "px-6 py-6" : "max-w-5xl mx-auto px-8 py-10"}>
          {route.page === "home" && <HomePage go={go} connection={active} runs={runs} />}
          {route.page === "files" && <FilesPage go={go} />}
          {route.page === "download" && <DownloadFilesPage key={active.id} connection={active} onStarted={(id) => go(`runs/${id}`)} />}
          {route.page === "attach" && <AttachFilesPage key={`${active.id}|${route.from?.id ?? ""}|${route.from?.how ?? ""}`} connection={active} from={route.from} onStarted={(id) => go(`runs/${id}`)} />}
          {route.page === "records" && <RecordsPage key={`${active.id}|${route.from?.id ?? ""}|${route.from?.how ?? ""}`} connection={active} from={route.from} onStarted={(id) => go(`runs/${id}`)} />}
          {route.page === "forms" && <FormsPage connection={active} open={(id) => go(`forms/${id}`)} create={() => go("forms/new")} />}
          {route.page === "form" && (
            <CreateFormAlpha
              key={`${active.id}|${route.n}`}
              connection={active}
              designId={route.id}
              onSaved={(id) => {
                // The new form has an ID now: put it in the address without opening the page again.
                history.replaceState(null, "", `#/forms/${id}`);
                setRoute((r) => (r.page === "form" ? { ...r, id } : r));
              }}
              onBack={() => go("forms")}
              onOpen={(id) => go(`forms/${id}`)}
            />
          )}
          {route.page === "penelope" && <PenelopePage key={active.id} connection={active} openDesign={(id) => go(`penelope/forms/${id}`)} />}
          {route.page === "penelopeForm" && (
            <PenelopeCanvas key={`${active.id}|${route.n}`} connection={active} designId={route.id} onBack={() => go("penelope")} onOpen={(id) => go(`forms/${id}`)} />
          )}
          {route.page === "runs" && <RunsPage open={(id) => go(`runs/${id}`)} />}
          {route.page === "run" && (
            <JobPage key={route.id} id={route.id} onBack={() => go("runs")} onReuse={(kind, how) => go(`${kind === "load" ? "records" : "attach"}/${how}/${route.id}`)} />
          )}
          {route.page === "connections" && (
            <ConnectionsPage connections={connections} activeId={active.id} onChoose={choose} onChanged={refresh} />
          )}
        </div>
      </main>
    </div>
  );
}
