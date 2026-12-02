// "Where are the files?", after the mapping CSV. Only asked when the CSV writes file names or relative paths:
// full paths are checked on this computer, and web links are downloaded during the upload. Then the files
// the CSV lists are found, and "Next: check" finds the records.
import { useEffect, useMemo, useState } from "react";
import { FolderOpen, Globe, Link2, RefreshCw, Search } from "lucide-react";
import { api } from "../../api";
import { Badge, Button, Callout, Card, cx } from "../../components/ui";
import { LocationPicker, type PickedFiles } from "../../components/LocationPicker";
import { StepBar, StepTitle } from "../../components/StepNav";
import { indexFiles, isAbsolutePath, pathStyle, resolveFile, sheetRowNumber, type PathStyle, type Resolution } from "../../lib/mapping";
import type { FileItem } from "../../lib/files";
import { FromJobNote } from "../jobs/FromJobNote";
import { findRecords, type Progress } from "./lookup";
import type { MappingResult } from "./StepMapping";
import type { Target } from "./AttachFiles";
import type { AttachPreset, MatchChoice, Row, Source } from "./model";
import type { Connection, FileLocation } from "../../../shared/types";

type Place = { location: FileLocation; label: string; files: FileItem[] };

/** The folder choices, kept by the page so going Back and forward keeps them. Keyed by CSV column. */
export interface PickState {
  shared: PickedFiles | null;
  own: Record<number, PickedFiles>;
}

/** "…/Exports/Customer export" instead of the whole path; the full path shows on hover. */
export const shortPlace = (label: string) => {
  const parts = label.split(/[\\/]/).filter(Boolean);
  return parts.length > 2 && /[\\/]/.test(label) ? `…/${parts.slice(-2).join("/")}` : label;
};

export function StepLocate({
  connection,
  target,
  mapping,
  initial,
  preset,
  onBack,
  onMatched,
}: {
  connection: Connection;
  target: Target;
  mapping: MappingResult;
  initial: PickState | null;
  preset?: AttachPreset;
  onBack: () => void;
  onMatched: (source: Source, rows: Row[], choice: MatchChoice, picks: PickState) => void;
}) {
  const { sheet, fileCols } = mapping;
  const fileFields = target.fields;
  const fieldLabel = (id: number) => fileFields.find((f) => f.id === id)?.label ?? `Field ${id}`;
  const fromJob = preset?.saved?.link === "sheet" ? preset : undefined;

  // An earlier job's folders, for the columns with the same names.
  const startPicks = (): PickState => {
    if (initial) return initial;
    const picks: PickState = { shared: null, own: {} };
    if (!fromJob) return picks;
    for (const c of fileCols) {
      const saved = fromJob.saved!.fileColumns?.find((s) => s.column === sheet.header[c.col]);
      const place = saved && saved.loc >= 0 ? fromJob.places[saved.loc] : null;
      if (!place || place.location.kind === "web" || (place.location.kind === "computer" && place.location.root === "")) continue;
      if (!picks.shared) picks.shared = place;
      else if (JSON.stringify(place.location) !== JSON.stringify(picks.shared.location)) picks.own[c.col] = place;
    }
    return picks;
  };
  const [{ shared, own }, setPicks] = useState<PickState>(startPicks);
  const setShared = (p: PickedFiles | null) => setPicks((s) => ({ ...s, shared: p }));
  const [pickingFor, setPickingFor] = useState<number | null>(null);
  const [fullPaths, setFullPaths] = useState<{ checking: boolean; files: FileItem[] | null; error?: string }>({ checking: false, files: null });
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState<string | null>(null);

  // How each file column writes its files: links, full paths, or names/relative paths.
  const styles = useMemo(() => {
    const m = new Map<number, PathStyle>();
    for (const c of fileCols) m.set(c.col, pathStyle(sheet.rows.map((r) => r[c.col] ?? "")));
    return m;
  }, [sheet, fileCols]);

  // Full paths: check that they exist on this computer, as written.
  const fullCols = fileCols.filter((c) => styles.get(c.col) === "full" && !own[c.col]).map((c) => c.col);
  const fullKey = fullCols.join(",");
  useEffect(() => {
    if (fullCols.length === 0) return;
    let cancelled = false;
    (async () => {
      setFullPaths({ checking: true, files: null });
      try {
        const unique = [...new Set(fullCols.flatMap((col) => sheet.rows.map((r) => (r[col] ?? "").trim())).filter(isAbsolutePath))];
        const found: FileItem[] = [];
        for (let i = 0; i < unique.length; i += 5000) {
          const part = unique.slice(i, i + 5000);
          const sizes = await api.stat(part);
          sizes.forEach((size, j) => {
            if (size != null) {
              const path = part[j]!.replace(/^["']+|["']+$/g, "");
              found.push({ id: `abs:${path}`, path, name: path.split(/[\\/]/).pop()!, size });
            }
          });
        }
        if (!cancelled) setFullPaths({ checking: false, files: found });
      } catch (e) {
        if (!cancelled) setFullPaths({ checking: false, files: [], error: (e as Error).message });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [sheet, fullKey]);

  const relativeCols = fileCols.filter((c) => !own[c.col] && styles.get(c.col) === "relative");
  const needsFolder = relativeCols.length > 0;
  const onlyLinks = fileCols.every((c) => styles.get(c.col) === "links");

  // Where each column's files come from.
  const places = useMemo(() => {
    const list: Place[] = [];
    const keys: string[] = [];
    const colLocation: number[] = [];
    let ready = fileCols.length > 0;
    for (const c of fileCols) {
      const o = own[c.col];
      const st = styles.get(c.col);
      let key: string;
      let place: Place | null;
      if (o) [key, place] = [`own:${c.col}`, { location: o.location, label: o.label, files: o.files }];
      else if (st === "links") [key, place] = ["web", { location: { kind: "web" }, label: "the web links in the mapping CSV", files: [] }];
      else if (st === "full") [key, place] = ["full", fullPaths.files ? { location: { kind: "computer", root: "" }, label: "the paths in the mapping CSV", files: fullPaths.files } : null];
      else [key, place] = ["shared", shared ? { location: shared.location, label: shared.label, files: shared.files } : null];
      if (!place) {
        ready = false;
        colLocation.push(-1);
        continue;
      }
      let i = keys.indexOf(key);
      if (i < 0) {
        keys.push(key);
        list.push(place);
        i = list.length - 1;
      }
      colLocation.push(i);
    }
    return { list, colLocation, ready };
  }, [fileCols, own, shared, fullPaths.files, styles]);

  const resolved = useMemo<Resolution[][] | null>(() => {
    if (!places.ready) return null;
    const indexes = places.list.map((p) => indexFiles(p.files, p.location.kind === "computer" || p.location.kind === "server" ? p.location.root : ""));
    return sheet.rows.map((r) => fileCols.map((c, j) => resolveFile(r[c.col] ?? "", indexes[places.colLocation[j]!]!)));
  }, [sheet, places, fileCols]);

  const stats = useMemo(() => {
    if (!resolved) return null;
    const s = { found: 0, missing: 0, ambiguous: 0, empty: 0 };
    const perCol = fileCols.map(() => ({ found: 0, total: 0 }));
    const examples: { row: number; value: string; status: "missing" | "ambiguous" }[] = [];
    resolved.forEach((row, i) =>
      row.forEach((r, j) => {
        s[r.status]++;
        if (r.status !== "empty") perCol[j]!.total++;
        if (r.status === "found") perCol[j]!.found++;
        if ((r.status === "missing" || r.status === "ambiguous") && examples.length < 5) examples.push({ row: sheetRowNumber(i), value: sheet.rows[i]![fileCols[j]!.col] ?? "", status: r.status });
      }),
    );
    return { ...s, listed: s.found + s.missing + s.ambiguous, perCol, examples };
  }, [resolved]);

  const sample = relativeCols.flatMap((c) => sheet.rows.slice(0, 40).map((r) => r[c.col] ?? "")).filter(Boolean).slice(0, 2);

  const next = async () => {
    if (!resolved) return;
    setError(null);
    const first = places.list[0]!;
    const source: Source = {
      mode: "sheet",
      location: first.location,
      locationLabel: first.label,
      files: first.files,
      locations: places.list.map((p) => ({ location: p.location, label: p.label })),
      sheet: { sheet, fileCols, resolved, colLocation: places.colLocation },
    };
    try {
      const { rows, choice } = await findRecords(connection, target, source, mapping.idents, { cols: mapping.identCols }, setProgress);
      onMatched(source, rows, choice, { shared, own });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setProgress(null);
    }
  };

  // ── Choosing a folder ──
  if (pickingFor !== null || (needsFolder && !shared)) {
    const forCol = pickingFor;
    return (
      <div>
        <StepTitle title={forCol !== null ? `Where are the "${sheet.header[forCol]}" files?` : "Where are the files?"}>
          {forCol !== null ? (
            "Choose the folder that has the files of this column. Subfolders are included."
          ) : (
            <>
              The mapping CSV lists files like {sample.map((s, i) => <span key={i}>{i > 0 && " and "}<span className="font-mono text-stone-700">{s}</span></span>)}. Choose the folder that has them.
              Subfolders are included.
            </>
          )}
        </StepTitle>
        {fromJob && forCol === null && (
          <div className="mb-5">
            <FromJobNote
              createdAt={fromJob.createdAt}
              lines={[{ label: "Choose the folder again", items: fromJob.places.flatMap((p, i) => (p ? [] : [fromJob.labels[i] ?? "Files that were dropped"])) }]}
            />
          </div>
        )}
        <LocationPicker
          onPicked={(p) => {
            if (forCol !== null) setPicks((s) => ({ ...s, own: { ...s.own, [forCol]: p } }));
            else setShared(p);
            setPickingFor(null);
          }}
        />
        <StepBar
          onBack={forCol !== null ? () => setPickingFor(null) : onBack}
          next="Next: check"
          missing="Choose the folder with the files first."
          onNext={() => {}}
        />
      </div>
    );
  }

  // ── What was found ──
  const checking = fullPaths.checking;
  const total = stats?.listed ?? 0;
  return (
    <div>
      <StepTitle title={onlyLinks ? "The files are web links" : "Where are the files?"}>
        {onlyLinks
          ? "The mapping CSV has web links, so there's nothing to choose. The files are downloaded during the upload. Each link must open the file directly, with no sign-in."
          : needsFolder || Object.keys(own).length
            ? "Here's what the toolkit found for the files the mapping CSV lists."
            : "The mapping CSV has the full path of each file, so there's nothing to choose. Here's what the toolkit found."}
      </StepTitle>

      <Card className="overflow-hidden">
        {stats && !onlyLinks && (
          <div className="p-6 flex items-baseline gap-3 border-b border-stone-100">
            <span className={cx("text-3xl font-semibold tabular-nums", stats.found === total ? "text-lime-700" : stats.found === 0 ? "text-red-600" : "text-stone-900")}>{stats.found.toLocaleString()}</span>
            <span className="text-stone-600">of {total.toLocaleString()} files found</span>
            {stats.missing > 0 && <Badge tone="red">{stats.missing.toLocaleString()} not found</Badge>}
            {stats.ambiguous > 0 && <Badge tone="amber">{stats.ambiguous.toLocaleString()} match more than one file</Badge>}
          </div>
        )}
        {fileCols.length === 1 && !onlyLinks && (
          <div className="flex items-center gap-3 px-6 py-3 text-sm">
            {styles.get(fileCols[0]!.col) === "full" && !own[fileCols[0]!.col] ? <Link2 className="size-4 text-brand-700 shrink-0" /> : <FolderOpen className="size-4 text-brand-700 shrink-0" />}
            <span className="flex-1 min-w-0 truncate text-stone-600" title={places.list[0]?.label}>
              {checking ? "Checking the paths on this computer…" : places.list[0] ? `From ${shortPlace(places.list[0].label)}` : ""}
            </span>
            {relativeCols.length > 0 && <Button variant="ghost" size="sm" icon={<RefreshCw className="size-3.5" />} onClick={() => setShared(null)}>Change folder</Button>}
            {own[fileCols[0]!.col] && <Button variant="ghost" size="sm" icon={<RefreshCw className="size-3.5" />} onClick={() => setPickingFor(fileCols[0]!.col)}>Change folder</Button>}
            {/* Full paths that aren't on this computer: the files may be in a folder here instead. */}
            {!own[fileCols[0]!.col] && styles.get(fileCols[0]!.col) === "full" && stats && stats.found === 0 && !checking && (
              <Button variant="secondary" size="sm" icon={<FolderOpen className="size-3.5" />} onClick={() => setPickingFor(fileCols[0]!.col)}>Choose a folder instead</Button>
            )}
          </div>
        )}
        <div className={cx("divide-y divide-stone-100", fileCols.length === 1 && !onlyLinks && "hidden")}>
          {fileCols.map((c, j) => {
            const st = styles.get(c.col);
            const o = own[c.col];
            const p = places.colLocation[j]! >= 0 ? places.list[places.colLocation[j]!] : null;
            const pc = stats?.perCol[j];
            const Icon = o ? FolderOpen : st === "links" ? Globe : st === "full" ? Link2 : FolderOpen;
            const isShared = !o && st === "relative";
            return (
              <div key={c.col} className="flex items-center gap-3 px-6 py-3 text-sm">
                <Icon className="size-4 text-brand-700 shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="truncate">
                    <strong>{sheet.header[c.col]}</strong> <span className="text-stone-400">→ {fieldLabel(c.fieldId)}</span>
                  </div>
                  <div className="text-xs text-stone-500 truncate" title={p?.label}>
                    {checking && st === "full" && !o ? "Checking the paths on this computer…" : p ? `From ${shortPlace(p.label)}` : ""}
                  </div>
                </div>
                {pc && pc.total > 0 && st !== "links" && (
                  <Badge tone={pc.found === pc.total ? "green" : pc.found === 0 ? "red" : "amber"}>
                    {pc.found === 0 ? "None found here" : `${pc.found.toLocaleString()} of ${pc.total.toLocaleString()} found`}
                  </Badge>
                )}
                {isShared && <Button variant="ghost" size="sm" icon={<RefreshCw className="size-3.5" />} onClick={() => setShared(null)}>Change folder</Button>}
                {o && (
                  <Button variant="ghost" size="sm" onClick={() => setPicks((s) => {
                    const { [c.col]: _gone, ...rest } = s.own;
                    return { ...s, own: rest };
                  })}>
                    Use the main folder
                  </Button>
                )}
                {/* Only when this column's files aren't where the others are. */}
                {!o && st !== "links" && pc && pc.total > 0 && pc.found === 0 && (
                  <Button size="sm" variant="secondary" icon={<FolderOpen className="size-3.5" />} onClick={() => setPickingFor(c.col)}>Use a different folder</Button>
                )}
              </div>
            );
          })}
        </div>
        {stats && stats.examples.length > 0 && (
          <div className="px-6 py-4 bg-stone-50/60 border-t border-stone-100">
            <div className="text-xs font-medium text-stone-500 mb-2">For example</div>
            <div className="space-y-1">
              {stats.examples.map((e, i) => (
                <div key={i} className="flex items-center gap-3 text-sm">
                  <span className="text-xs text-stone-400 w-16 shrink-0">Row {e.row}</span>
                  <span className="flex-1 truncate font-mono text-xs text-stone-700">{e.value}</span>
                  <span className={cx("text-xs", e.status === "missing" ? "text-red-700" : "text-amber-700")}>{e.status === "missing" ? "Not found" : "More than one file"}</span>
                </div>
              ))}
            </div>
            <p className="text-xs text-stone-500 mt-3">You can go on. The next step lists every file that wasn't found, and you can download that list.</p>
          </div>
        )}
        {fullPaths.error && <p className="px-6 pb-4 text-xs text-red-700">{fullPaths.error}</p>}
      </Card>

      {error && <div className="mt-4"><Callout tone="red" title="Finding the records failed">{error}</Callout></div>}

      <StepBar
        onBack={onBack}
        next="Next: check"
        icon={<Search className="size-4" />}
        missing={checking ? "Checking the paths…" : stats && !onlyLinks && stats.found + stats.ambiguous === 0 ? "None of the files were found. Choose a different folder." : null}
        busy={progress !== null}
        progress={progress && { label: "Finding the records…", ...progress }}
        onNext={next}
      />
    </div>
  );
}
