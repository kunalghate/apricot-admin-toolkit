// "Where are the files?": this computer (incl. network drives, synced SharePoint/OneDrive and
// zip files), an SFTP/FTP server, or files dragged onto the page.

import { useEffect, useRef, useState } from "react";
import {
  ArrowUp, Cloud, Download, FileArchive, FileIcon, FileText, Folder, FolderOpen, HardDrive, Home, KeyRound, Monitor,
  MonitorSmartphone, Network, Plus, Server, ShieldCheck, Trash2, Upload,
} from "lucide-react";
import { api, scanFiles, type ServerInput } from "../api";
import { useConfirm } from "./Dialog";
import { Badge, Button, Callout, Card, cx, formatBytes, Input, Label, Select, Spinner } from "./ui";
import { fromDataTransfer, fromFileList, fromRef, type FileItem } from "../lib/files";
import type { BrowseResult, FileLocation, FileServer, Place } from "../../shared/types";

export interface PickedFiles {
  location: FileLocation;
  label: string;
  files: FileItem[];
  truncated: boolean;
}

type Tab = "computer" | "server" | "drop";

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

export function LocationPicker({ onPicked, intro }: { onPicked: (p: PickedFiles) => void; intro?: React.ReactNode }) {
  const [tab, setTab] = useState<Tab>((safeGet("aat.locTab") as Tab) || "computer");
  const [scanning, setScanning] = useState<{ label: string; count: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const serverKinds = useShareFile() ? "SFTP, FTP or ShareFile" : "SFTP or FTP";

  const choose = (t: Tab) => {
    setTab(t);
    safeSet("aat.locTab", t);
  };

  const scan = async (location: FileLocation, label: string) => {
    setError(null);
    setScanning({ label, count: 0 });
    try {
      const r = await scanFiles(location, (count) => setScanning({ label, count }));
      if (r.files.length === 0) throw new Error("This location has no files.");
      onPicked({ location, label, files: r.files.map(fromRef), truncated: r.truncated });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setScanning(null);
    }
  };

  if (scanning) {
    return (
      <Card className="p-10 text-center">
        <Spinner label={`Search for files in progress: ${scanning.label}`} />
        <div className="mt-3 text-2xl font-semibold tabular-nums text-stone-900">{scanning.count.toLocaleString()}</div>
        <div className="text-sm text-stone-500">files found</div>
      </Card>
    );
  }

  const tabs = [
    { id: "computer" as const, icon: Monitor, label: "This computer", desc: "Folders, network drives, SharePoint, zip files" },
    { id: "server" as const, icon: Server, label: "File server", desc: serverKinds },
    { id: "drop" as const, icon: Upload, label: "Drag and drop", desc: "Quickest for a few hundred files" },
  ];

  return (
    <div className="space-y-4">
      {intro}
      <div className="grid sm:grid-cols-3 gap-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => choose(t.id)}
            className={cx(
              "rounded-xl p-3.5 text-left ring-1 transition cursor-pointer flex gap-3 items-start",
              tab === t.id ? "ring-2 ring-brand-700 bg-brand-50" : "ring-stone-200 bg-white hover:ring-stone-300",
            )}
          >
            <t.icon className="size-5 text-brand-700 shrink-0 mt-0.5" />
            <span>
              <span className="block text-sm font-medium">{t.label}</span>
              <span className="block text-xs text-stone-500 mt-0.5">{t.desc}</span>
            </span>
          </button>
        ))}
      </div>
      {error && <Callout tone="red">{error}</Callout>}
      {tab === "computer" && (
        <ComputerBrowser
          onUseFolder={(dir) => scan({ kind: "computer", root: dir }, dir)}
          onUseZip={(file) => scan({ kind: "zip", file }, file)}
        />
      )}
      {tab === "server" && <ServerPanel onUseFolder={(s, dir) => scan({ kind: "server", serverId: s.id, root: dir }, `${s.name}: ${dir}`)} />}
      {tab === "drop" && <DropPanel onDropped={(files) => onPicked({ location: { kind: "dropped", stageId: crypto.randomUUID() }, label: "Files you dropped", files, truncated: false })} />}
    </div>
  );
}

// ── Where to save files ──────────────────────────────────────────────────────

export interface PickedFolder {
  location: Extract<FileLocation, { kind: "computer" } | { kind: "server" }>;
  label: string;
}

/** "Where should the files go?": a folder on this computer or on a file server. */
export function DestinationPicker({ onPicked }: { onPicked: (p: PickedFolder) => void }) {
  const [tab, setTab] = useState<"computer" | "server">(safeGet("aat.saveTab") === "server" ? "server" : "computer");
  const serverKinds = useShareFile() ? "SFTP, FTP or ShareFile" : "SFTP or FTP";
  const choose = (t: "computer" | "server") => {
    setTab(t);
    safeSet("aat.saveTab", t);
  };
  const tabs = [
    { id: "computer" as const, icon: Monitor, label: "This computer", desc: "A folder, network drive or synced SharePoint folder" },
    { id: "server" as const, icon: Server, label: "File server", desc: serverKinds },
  ];
  return (
    <div className="space-y-4">
      <div className="grid sm:grid-cols-2 gap-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => choose(t.id)}
            className={cx(
              "rounded-xl p-3.5 text-left ring-1 transition cursor-pointer flex gap-3 items-start",
              tab === t.id ? "ring-2 ring-brand-700 bg-brand-50" : "ring-stone-200 bg-white hover:ring-stone-300",
            )}
          >
            <t.icon className="size-5 text-brand-700 shrink-0 mt-0.5" />
            <span>
              <span className="block text-sm font-medium">{t.label}</span>
              <span className="block text-xs text-stone-500 mt-0.5">{t.desc}</span>
            </span>
          </button>
        ))}
      </div>
      {tab === "computer" ? (
        <ComputerBrowser
          storeKey="aat.saveFolder"
          onUseFolder={(dir) => onPicked({ location: { kind: "computer", root: dir }, label: dir })}
          footerHint="The toolkit makes a new folder inside the one you choose. Network drives and synced SharePoint or OneDrive folders work too."
        />
      ) : (
        <ServerPanel
          footerHint="The toolkit makes a new folder inside the one you choose, and sends each file straight there."
          onUseFolder={(srv, dir) => onPicked({ location: { kind: "server", serverId: srv.id, root: dir }, label: `${srv.name}: ${dir}` })}
        />
      )}
    </div>
  );
}

// ── This computer ────────────────────────────────────────────────────────────

const placeIcon: Record<Place["kind"], typeof Home> = {
  home: Home,
  desktop: MonitorSmartphone,
  documents: FileText,
  downloads: Download,
  cloud: Cloud,
  drive: HardDrive,
  network: Network,
};

function ComputerBrowser({
  onUseFolder,
  onUseZip,
  storeKey = "aat.lastFolder",
  footerHint = "Network drives and synced SharePoint or OneDrive folders work too. For SharePoint, open the library in your browser and click Sync.",
}: {
  onUseFolder: (dir: string) => void;
  onUseZip?: (file: string) => void;
  /** Where the last folder used is remembered. */
  storeKey?: string;
  footerHint?: string;
}) {
  const [places, setPlaces] = useState<Place[] | null>(null);
  useEffect(() => {
    api.places().then(setPlaces).catch(() => setPlaces([]));
  }, []);
  const start = safeGet(storeKey) || safeGet("aat.lastFolder") || "";
  return (
    <Card className="overflow-hidden">
      <div className="grid md:grid-cols-[200px_1fr] min-h-[320px]">
        <div className="border-r border-stone-100 bg-stone-50/60 p-2 space-y-0.5">
          {!places && <div className="p-3"><Spinner /></div>}
          {places?.map((p) => {
            const Icon = placeIcon[p.kind];
            return (
              <button
                key={p.path}
                onClick={() => window.dispatchEvent(new CustomEvent("aat-browse", { detail: p.path }))}
                className="w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-stone-700 hover:bg-white hover:shadow-sm cursor-pointer text-left"
                title={p.path}
              >
                <Icon className="size-4 text-stone-400 shrink-0" />
                <span className="truncate">{p.label}</span>
              </button>
            );
          })}
        </div>
        <FolderBrowser
          initialDir={start || places?.[0]?.path || ""}
          ready={!!places}
          onUse={(dir) => {
            safeSet(storeKey, dir);
            onUseFolder(dir);
          }}
          onUseZip={onUseZip}
          footerHint={footerHint}
        />
      </div>
    </Card>
  );
}

/** A simple folder browser, used for this computer and for file servers. */
function FolderBrowser({
  serverId,
  initialDir,
  ready = true,
  onUse,
  onUseZip,
  footerHint,
}: {
  serverId?: string;
  initialDir: string;
  ready?: boolean;
  onUse: (dir: string) => void;
  onUseZip?: (file: string) => void;
  footerHint?: string;
}) {
  const [view, setView] = useState<BrowseResult | null>(null);
  const [path, setPath] = useState(initialDir);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);

  const open = async (dir: string) => {
    // Only the most recent request counts: a slow folder must not overwrite a newer choice.
    const req = ++latest.current;
    setLoading(true);
    setError(null);
    try {
      const r = await api.browse(dir, serverId);
      if (req !== latest.current) return;
      setView(r);
      setPath(r.dir);
    } catch (e) {
      if (req !== latest.current) return;
      setError((e as Error).message);
      setView(null);
      setPath(dir);
    } finally {
      if (req === latest.current) setLoading(false);
    }
  };

  useEffect(() => {
    if (ready && (initialDir || serverId)) open(initialDir);
  }, [ready, serverId]);

  useEffect(() => {
    if (serverId) return;
    const h = (e: Event) => open((e as CustomEvent<string>).detail);
    window.addEventListener("aat-browse", h);
    return () => window.removeEventListener("aat-browse", h);
  }, [serverId]);

  const sep = view?.dir.includes("\\") ? "\\" : "/";
  const join = (dir: string, name: string) => (dir.endsWith(sep) ? dir + name : dir + sep + name);
  const dirs = view?.entries.filter((e) => e.type === "dir") ?? [];
  const files = view?.entries.filter((e) => e.type !== "dir") ?? [];

  return (
    <div className="flex flex-col min-w-0">
      <div className="flex items-center gap-2 p-3 border-b border-stone-100">
        <Button variant="ghost" size="sm" icon={<ArrowUp className="size-4" />} disabled={!view?.parent || loading} onClick={() => view?.parent && open(view.parent)} aria-label="Go to the parent folder" />
        <form
          className="flex-1"
          onSubmit={(e) => {
            e.preventDefault();
            open(path);
          }}
        >
          <Input className="h-8 font-mono text-xs" value={path} onChange={(e) => setPath(e.target.value)} placeholder={serverId ? "/folder" : "Paste a folder path and press Enter"} spellCheck={false} />
        </form>
        {/* Next to the path, so it is always on screen while people browse. */}
        <Button size="sm" icon={<FolderOpen className="size-4" />} disabled={!view || loading} onClick={() => view && onUse(view.dir)}>
          Use this folder
        </Button>
      </div>
      <div className="flex-1 overflow-y-auto max-h-[260px] p-1.5">
        {loading && <div className="p-4"><Spinner label="Opening…" /></div>}
        {!loading && error && <div className="p-3"><Callout tone="red">{error}</Callout></div>}
        {!loading && !error && view && (
          <>
            {dirs.map((d) => (
              <button key={d.name} onDoubleClick={() => open(join(view.dir, d.name))} onClick={() => open(join(view.dir, d.name))} className="w-full flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm hover:bg-stone-50 cursor-pointer text-left">
                <Folder className="size-4 text-brand-600 shrink-0" />
                <span className="truncate">{d.name}</span>
              </button>
            ))}
            {files.slice(0, 200).map((f) =>
              f.type === "zip" && onUseZip ? (
                <div key={f.name} className="flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm hover:bg-stone-50">
                  <FileArchive className="size-4 text-amber-600 shrink-0" />
                  <span className="truncate flex-1">{f.name}</span>
                  <Button size="sm" variant="secondary" className="h-7" onClick={() => onUseZip(join(view.dir, f.name))}>Use this zip file</Button>
                </div>
              ) : (
                <div key={f.name} className="flex items-center gap-2.5 px-2.5 py-1.5 text-sm text-stone-400">
                  <FileIcon className="size-4 shrink-0" />
                  <span className="truncate flex-1">{f.name}</span>
                  {f.size != null && <span className="text-xs tabular-nums">{formatBytes(f.size)}</span>}
                </div>
              ),
            )}
            {files.length > 200 && <div className="px-2.5 py-1.5 text-sm text-stone-400">…and {(files.length - 200).toLocaleString()} more files</div>}
            {view.entries.length === 0 && <div className="p-6 text-center text-sm text-stone-400">This folder is empty.</div>}
          </>
        )}
        {!loading && !error && !view && <div className="p-6 text-center text-sm text-stone-400">Select a place on the left, or paste a folder path above.</div>}
      </div>
      {footerHint && (
        <div className="px-3 py-2.5 border-t border-stone-100">
          <p className="text-xs text-stone-500 leading-relaxed">{footerHint}</p>
        </div>
      )}
    </div>
  );
}

// ── File servers ─────────────────────────────────────────────────────────────

function ServerPanel({
  onUseFolder,
  footerHint = "Files are downloaded one at a time during the upload. Nothing is kept on this computer.",
}: {
  onUseFolder: (s: FileServer, dir: string) => void;
  footerHint?: string;
}) {
  const confirm = useConfirm();
  const [servers, setServers] = useState<FileServer[] | null>(null);
  const [active, setActive] = useState<FileServer | null>(null);
  const [adding, setAdding] = useState(false);
  const load = () => api.servers().then((s) => {
    setServers(s);
    if (s.length === 0) setAdding(true);
  });
  useEffect(() => {
    load().catch(() => setServers([]));
  }, []);

  if (!servers) return <Spinner />;
  if (adding)
    return (
      <AddServer
        canCancel={servers.length > 0}
        onCancel={() => setAdding(false)}
        onAdded={async (s) => {
          await load();
          setAdding(false);
          setActive(s);
        }}
      />
    );

  return (
    <Card className="overflow-hidden">
      <div className="grid md:grid-cols-[220px_1fr] min-h-[320px]">
        <div className="border-r border-stone-100 bg-stone-50/60 p-2 space-y-0.5">
          {servers.map((s) => (
            <div key={s.id} className={cx("group flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm cursor-pointer", active?.id === s.id ? "bg-white shadow-sm" : "hover:bg-white")} onClick={() => setActive(s)}>
              <Server className="size-4 text-stone-400 shrink-0" />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-stone-800">{s.name}</span>
                <span className="block truncate text-xs text-stone-400">{s.protocol === "sharefile" ? `ShareFile · ${s.username}` : `${s.protocol.toUpperCase()} · ${s.username}@${s.host}`}</span>
              </span>
              <button
                className="opacity-0 group-hover:opacity-100 text-stone-400 hover:text-red-600 cursor-pointer"
                title="Remove this file server"
                onClick={async (e) => {
                  e.stopPropagation();
                  const ok = await confirm({
                    title: `Remove "${s.name}"?`,
                    body: "Its saved password is deleted from this computer. You can add the server again later.",
                    confirmLabel: "Remove server",
                    tone: "danger",
                  });
                  if (!ok) return;
                  await api.removeServer(s.id);
                  if (active?.id === s.id) setActive(null);
                  load();
                }}
              >
                <Trash2 className="size-3.5" />
              </button>
            </div>
          ))}
          <button onClick={() => setAdding(true)} className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-brand-700 hover:bg-white cursor-pointer">
            <Plus className="size-4" /> Add a file server
          </button>
        </div>
        {active ? (
          <FolderBrowser key={active.id} serverId={active.id} initialDir={safeGet(`aat.serverDir.${active.id}`) || ""} onUse={(dir) => {
            safeSet(`aat.serverDir.${active.id}`, dir);
            onUseFolder(active, dir);
          }} footerHint={footerHint} />
        ) : (
          <div className="grid place-items-center text-sm text-stone-400 p-10">Select a file server on the left.</div>
        )}
      </div>
    </Card>
  );
}

function AddServer({ onAdded, onCancel, canCancel }: { onAdded: (s: FileServer) => void; onCancel: () => void; canCancel: boolean }) {
  const sharefileOn = useShareFile();
  const [protocol, setProtocol] = useState("sftp");
  const [host, setHost] = useState("");
  const [port, setPort] = useState("");
  const [username, setUsername] = useState("");
  const [auth, setAuth] = useState<"password" | "key">("password");
  const [password, setPassword] = useState("");
  const [privateKey, setPrivateKey] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tested, setTested] = useState<{ hostKey: string | null; home: string } | null>(null);
  const keyInput = useRef<HTMLInputElement>(null);

  const sharefile = protocol === "sharefile";
  const input = (): ServerInput => ({
    name: name.trim() || (sharefile ? "ShareFile" : host.trim()),
    settings: { protocol, host, port: sharefile ? undefined : Number(port) || undefined, username, auth: protocol === "sftp" ? auth : "password" },
    credentials: sharefile
      ? { password, clientId: clientId.trim(), clientSecret: clientSecret.trim() }
      : auth === "key" && protocol === "sftp"
        ? { privateKey, passphrase: passphrase || undefined }
        : { password },
    hostKey: tested?.hostKey ?? null,
  });

  const test = async () => {
    setBusy(true);
    setError(null);
    setTested(null);
    try {
      setTested(await api.testServer(input()));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    setBusy(true);
    try {
      onAdded(await api.addServer(input()));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const edit = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setTested(null);
  };

  return (
    <Card className="p-6 space-y-5">
      <div>
        <div className="font-medium text-stone-900">Add a file server</div>
        <p className="text-sm text-stone-500 mt-0.5">
          {sharefile
            ? "Sign in with your ShareFile email address and password, and your own ShareFile API key. They're kept in your computer's secure credential store."
            : "Ask whoever sent the files for these details. The password is kept in your computer's secure credential store."}
        </p>
      </div>
      <div className={cx("grid gap-3", sharefile ? "sm:grid-cols-[140px_1fr]" : "sm:grid-cols-[140px_1fr_100px]")}>
        <div>
          <Label>Type</Label>
          <Select value={protocol} onChange={(e) => edit(setProtocol)(e.target.value)}>
            <option value="sftp">SFTP</option>
            <option value="ftps">FTPS (secure FTP)</option>
            <option value="ftp">FTP</option>
            {sharefileOn && <option value="sharefile">ShareFile</option>}
          </Select>
        </div>
        <div>
          <Label>{sharefile ? "ShareFile address" : "File server address"}</Label>
          <Input value={host} onChange={(e) => edit(setHost)(e.target.value)} placeholder={sharefile ? "yourcompany.sharefile.com" : "sftp.example.org"} spellCheck={false} />
        </div>
        {!sharefile && (
          <div>
            <Label>Port</Label>
            <Input value={port} onChange={(e) => edit(setPort)(e.target.value.replace(/\D/g, ""))} placeholder={protocol === "sftp" ? "22" : "21"} inputMode="numeric" />
          </div>
        )}
      </div>
      <div className="grid sm:grid-cols-2 gap-3">
        <div>
          <Label>{sharefile ? "Email address" : "User name"}</Label>
          <Input value={username} onChange={(e) => edit(setUsername)(e.target.value)} autoComplete="off" spellCheck={false} />
        </div>
        {protocol === "sftp" && (
          <div>
            <Label>Sign-in method</Label>
            <Select value={auth} onChange={(e) => edit(setAuth)(e.target.value as "password" | "key")}>
              <option value="password">A password</option>
              <option value="key">A private key file</option>
            </Select>
          </div>
        )}
      </div>
      {auth === "key" && protocol === "sftp" ? (
        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <Label>Private key</Label>
            <div className="flex gap-2 items-center">
              <Button variant="secondary" icon={<KeyRound className="size-4" />} onClick={() => keyInput.current?.click()}>
                {privateKey ? "Key file selected ✓" : "Select key file"}
              </Button>
              <input ref={keyInput} type="file" hidden onChange={async (e) => {
                const f = e.target.files?.[0];
                if (f) edit(setPrivateKey)(await f.text());
                e.target.value = "";
              }} />
            </div>
          </div>
          <div>
            <Label hint="Only if the key has a passphrase">Key passphrase</Label>
            <Input type="password" value={passphrase} onChange={(e) => edit(setPassphrase)(e.target.value)} autoComplete="off" />
          </div>
        </div>
      ) : (
        <div className="max-w-sm">
          <Label>Password</Label>
          <Input type="password" value={password} onChange={(e) => edit(setPassword)(e.target.value)} autoComplete="off" />
        </div>
      )}
      {sharefile && (
        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <Label hint="From api.sharefile.com/apikeys">Client ID</Label>
            <Input value={clientId} onChange={(e) => edit(setClientId)(e.target.value)} autoComplete="off" spellCheck={false} />
          </div>
          <div>
            <Label>Client secret</Label>
            <Input type="password" value={clientSecret} onChange={(e) => edit(setClientSecret)(e.target.value)} autoComplete="off" />
          </div>
        </div>
      )}
      {protocol === "ftp" && <Callout tone="amber">FTP sends the password and files unencrypted. Use SFTP or FTPS if the server supports it.</Callout>}
      {error && <Callout tone="red">{error}</Callout>}
      {tested && (
        <Callout tone="green" icon={<ShieldCheck className="size-4" />} title="Connected">
          {tested.hostKey ? (
            <>
              The identity of the file server is <span className="font-mono text-xs break-all">{tested.hostKey}</span>. The toolkit keeps this identity. If the identity changes, the toolkit
              gives a warning.
            </>
          ) : (
            "The details work."
          )}
        </Callout>
      )}
      {tested && (
        <div className="max-w-sm">
          <Label hint="So you can recognise it later">Name for this file server</Label>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={sharefile ? "ShareFile" : host} />
        </div>
      )}
      <div className="flex gap-2">
        {tested ? (
          <Button loading={busy} onClick={save} icon={<ShieldCheck className="size-4" />}>Save file server</Button>
        ) : (
          <Button loading={busy} disabled={!host.trim() || !username.trim() || (sharefile && (!clientId.trim() || !clientSecret.trim()))} onClick={test}>Connect</Button>
        )}
        {canCancel && <Button variant="ghost" onClick={onCancel}>Cancel</Button>}
      </div>
    </Card>
  );
}

// ShareFile is offered only when the toolkit was started with APRICOT_TOOLKIT_SHAREFILE=1, until it has
// worked on a real ShareFile account.
let sharefileFlag: Promise<boolean> | null = null;
function useShareFile() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    sharefileFlag ??= api.app().then((a) => !!a.sharefile).catch(() => false);
    sharefileFlag.then(setOn);
  }, []);
  return on;
}

// ── Drag and drop ────────────────────────────────────────────────────────────

function DropPanel({ onDropped }: { onDropped: (files: FileItem[]) => void }) {
  const [dragging, setDragging] = useState(false);
  const [reading, setReading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const done = (files: FileItem[]) => files.length && onDropped(files);
  return (
    <Card className="p-6">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={async (e) => {
          e.preventDefault();
          setDragging(false);
          setReading(true);
          try {
            done(await fromDataTransfer(e.dataTransfer));
          } finally {
            setReading(false);
          }
        }}
        className={cx("rounded-2xl border-2 border-dashed px-6 py-12 text-center transition-colors", dragging ? "border-brand-400 bg-brand-50" : "border-stone-200 bg-stone-50/50")}
      >
        <div className="size-14 mx-auto rounded-2xl bg-white ring-1 ring-stone-200 grid place-items-center mb-4 shadow-sm">
          <Upload className={cx("size-6", dragging ? "text-brand-500" : "text-stone-400")} />
        </div>
        <div className="text-lg font-medium text-stone-900">{reading ? "Reading files…" : "Drag a folder or files here"}</div>
        <p className="text-sm text-stone-500 mt-1 mb-5">Nothing is uploaded yet.</p>
        <div className="flex justify-center gap-2">
          <Button variant="secondary" icon={<FolderOpen className="size-4" />} onClick={() => folderInput.current?.click()}>Select folder</Button>
          <Button variant="secondary" icon={<FileIcon className="size-4" />} onClick={() => fileInput.current?.click()}>Select files</Button>
        </div>
        <input ref={fileInput} type="file" multiple hidden onChange={(e) => { done(fromFileList(e.target.files)); e.target.value = ""; }} />
        <input ref={folderInput} type="file" hidden {...({ webkitdirectory: "", directory: "" } as Record<string, string>)} onChange={(e) => { done(fromFileList(e.target.files)); e.target.value = ""; }} />
      </div>
      <p className="text-xs text-stone-500 mt-3 flex items-center gap-1.5">
        For thousands of files, use <strong>This computer</strong> instead. It's faster, and nothing needs copying.
      </p>
    </Card>
  );
}
