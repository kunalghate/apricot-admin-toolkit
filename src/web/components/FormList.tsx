import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, CornerDownRight, FileText, Search } from "lucide-react";
import { api } from "../api";
import { Badge, Callout, Card, cx, Input, Spinner } from "./ui";
import type { Connection, FormSummary } from "../../shared/types";

/** The organization's forms: Tier 1 forms with their Tier 2 forms underneath, with a search box. */
export function FormList({
  connection,
  form,
  onPick,
  onForms,
}: {
  connection: Connection;
  form: FormSummary | null;
  onPick: (f: FormSummary) => void;
  onForms?: (forms: FormSummary[]) => void;
}) {
  const [forms, setForms] = useState<FormSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set());
  const toggle = (id: number) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  useEffect(() => {
    api
      .forms(connection.id)
      .then((f) => {
        setForms(f);
        onForms?.(f);
      })
      .catch((e) => setError(e.message));
  }, [connection.id]);
  const pick = onPick;

  // Tier 1 forms with their Tier 2 forms nested underneath. When searching, a Tier 1 form
  // stays visible if any of its Tier 2 forms match, so the hierarchy is never lost.
  const tree = useMemo(() => {
    const all = forms ?? [];
    const ids = new Set(all.map((f) => f.id));
    const q = query.trim().toLowerCase();
    const hit = (f: FormSummary) => !q || f.name.toLowerCase().includes(q) || String(f.id) === q;
    const roots = all.filter((f) => !f.parentFormId || !ids.has(f.parentFormId));
    return roots
      .map((root) => {
        const kids = root.parentFormId ? [] : all.filter((f) => f.parentFormId === root.id);
        const rootHit = hit(root);
        const shownKids = rootHit ? kids : kids.filter(hit);
        return { root, kids: shownKids, total: kids.length, visible: rootHit || shownKids.length > 0, dim: !rootHit };
      })
      .filter((g) => g.visible);
  }, [forms, query]);
  // Tier 1 forms that have Tier 2 forms come first, so the hierarchy is visible straight away.
  const groups = tree.filter((g) => g.total > 0);
  const singles = tree.filter((g) => g.total === 0);


  return (
      <Card className="p-4 flex flex-col max-h-[max(460px,calc(100vh-240px))]">
        <div className="text-sm font-medium text-stone-800 px-1 mb-2">Select a form</div>
        <div className="relative mb-3">
          <Search className="size-4 absolute left-3 top-3 text-stone-400" />
          <Input className="pl-9" placeholder="Find a form" value={query} onChange={(e) => setQuery(e.target.value)} autoFocus />
        </div>
        {error && <Callout tone="red">{error}</Callout>}
        {!forms && !error && <div className="p-3"><Spinner label="Loading forms…" /></div>}
        <div className="overflow-y-auto -mx-1 px-1 space-y-0.5">
          {groups.map(({ root, kids, dim }) => {
            // Searching, or a selected Tier 2 form, always shows its group open.
            const open = !collapsed.has(root.id) || !!query.trim() || kids.some((k) => k.id === form?.id);
            return (
              <div key={root.id}>
                <FormRow form={root} selected={form?.id === root.id} dim={dim} onPick={pick} open={open} onToggle={() => toggle(root.id)} />
                {open && kids.length > 0 && (
                  <div className="ml-5 pl-3 border-l border-stone-200 space-y-0.5 mb-1">
                    {kids.map((k) => (
                      <FormRow key={k.id} form={k} selected={form?.id === k.id} onPick={pick} child />
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          {singles.map(({ root, dim }) => (
            <FormRow key={root.id} form={root} selected={form?.id === root.id} dim={dim} onPick={pick} orphanParent={root.parentFormId ? root.parentFormId : 0} />
          ))}
          {forms && tree.length === 0 && <div className="text-sm text-stone-500 p-3">No form name has "{query}" in it.</div>}
        </div>
      </Card>
  );
}

function FormRow({
  form,
  selected,
  onPick,
  child,
  dim,
  orphanParent,
  open,
  onToggle,
}: {
  form: FormSummary;
  selected: boolean;
  onPick: (f: FormSummary) => void;
  child?: boolean;
  dim?: boolean;
  orphanParent?: number;
  open?: boolean;
  onToggle?: () => void;
}) {
  const Icon = child ? CornerDownRight : FileText;
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onPick(form)}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && onPick(form)}
      className={cx(
        "w-full text-left rounded-lg px-3 py-2 text-sm flex items-center gap-2.5 cursor-pointer transition-colors",
        selected ? "bg-brand-50 text-brand-900 ring-1 ring-brand-200" : "hover:bg-stone-50",
        dim && !selected && "text-stone-500",
      )}
    >
      {onToggle ? (
        <button
          className="-ml-1 size-5 grid place-items-center rounded text-stone-500 hover:bg-stone-200/70 cursor-pointer shrink-0"
          aria-label={open ? `Hide the Tier 2 forms of ${form.name}` : `Show the Tier 2 forms of ${form.name}`}
          onClick={(e) => {
            e.stopPropagation();
            onToggle();
          }}
        >
          <Chevron className="size-4" />
        </button>
      ) : (
        <Icon className={cx("size-4 shrink-0", child ? "text-stone-300" : "text-stone-400")} />
      )}
      <span className={cx("flex-1 min-w-0 truncate", !child && "font-medium")}>{form.name}</span>
      {orphanParent ? (
        <span title="A Tier 2 form whose Tier 1 form this Apricot user can't see (it may be inactive or restricted).">
          <Badge>Tier 2</Badge>
        </span>
      ) : null}
      <span className="font-mono text-[11px] text-stone-400 tabular-nums">{form.id}</span>
    </div>
  );
}
