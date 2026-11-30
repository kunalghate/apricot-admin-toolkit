// Every field of a form, with what matters about it. Opens as a panel over the right side of the page,
// from any step of Create or update records, and straight at one field from the Fields step.
import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight, Search } from "lucide-react";
import { Badge, cx, Input } from "../../components/ui";
import { SidePanel } from "../../components/Overlay";
import { cantFillReason, inFormOrder, kindLabel, partLabel, type Section } from "./model";
import type { FieldInfo } from "../../../shared/types";

// Apricot's names for field types the toolkit doesn't fill (from the API's field metadata).
const TYPE_NAMES: Record<number, string> = {
  27: "Label", 28: "Label", 34: "System date", 35: "System user", 36: "Record ID", 38: "Link to records", 39: "Target link",
  40: "Email trigger", 45: "Calculation", 46: "Calculation", 47: "Calculation", 48: "Calculation", 58: "Calculation", 61: "Signature",
  62: "Likert scale", 64: "Auto populate", 70: "Record lock", 75: "Address lookup", 76: "Masked dropdown", 77: "Masked radio button",
  88: "User list", 89: "Dynamic number", 91: "Dynamic text", 95: "Assigned programs", 100: "Address lookup", 101: "Smart list",
  102: "Several files", 31: "System field", 32: "System field", 63: "System field",
};

const typeName = (f: FieldInfo) => (f.kind ? kindLabel[f.kind] : undefined) ?? TYPE_NAMES[f.typeId] ?? `Type ${f.typeId}`;

/** The field's rules, in short words. */
function rules(f: FieldInfo): string[] {
  const p = f.props ?? {};
  const out: string[] = [];
  if (p.char_limit && p.char_limit !== "0") out.push(`Up to ${Number(p.char_limit).toLocaleString()} characters`);
  if (p.word_limit && p.word_limit !== "0") out.push(`Up to ${Number(p.word_limit).toLocaleString()} words`);
  if (p.minimum_value && p.maximum_value) out.push(`From ${p.minimum_value} to ${p.maximum_value}`);
  else if (p.minimum_value) out.push(`At least ${p.minimum_value}`);
  else if (p.maximum_value) out.push(`At most ${p.maximum_value}`);
  if (f.kind === "phone") out.push(p.phone_type === "US" ? "US phone: 10 digits" : "Any phone format");
  if (f.kind === "time") out.push(p.time_type === "24" ? "24-hour time" : "12-hour time (sent as 24-hour)");
  if (p.latest_allowed === "today") out.push("No future dates");
  if (p.latest_allowed === "custom" && p.latest_custom_date) out.push(`On or before ${p.latest_custom_date}`);
  if (p.earliest_allowed === "today") out.push("No past dates");
  if (p.earliest_allowed === "custom" && p.earliest_custom_date) out.push(`On or after ${p.earliest_custom_date}`);
  if (p.min_year || p.max_year) out.push(`Years ${p.min_year ?? "any"} to ${p.max_year ?? "any"}`);
  const req = (f.parts ?? []).filter((x) => p[`require_${x}`] === "1").map((x) => partLabel[x] ?? x);
  if (req.length) out.push(`${new Intl.ListFormat("en", { type: "conjunction" }).format(req)} required`);
  if (f.parts?.length) out.push(`Parts: ${f.parts.map((x) => partLabel[x] ?? x).join(", ")}`);
  if (p.default_value) out.push(`Default: ${p.default_value}`);
  if (p.default_to_now === "1") out.push("Defaults to now");
  return out;
}

/** The panel. focusId opens it at one field, with that field's options shown. */
export function FieldsSheet({
  open: isShown,
  onClose,
  formName,
  fields,
  sections,
  focusId,
}: {
  open: boolean;
  onClose: () => void;
  formName: string;
  fields: FieldInfo[];
  sections: Section[];
  focusId?: number;
}) {
  if (!isShown) return null;
  return <FieldsOverview formName={formName} fields={fields} sections={sections} focusId={focusId} onClose={onClose} />;
}

function FieldsOverview({
  formName,
  fields,
  sections,
  focusId,
  onClose,
}: {
  formName: string;
  fields: FieldInfo[];
  sections: Section[];
  focusId?: number;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [onlyFillable, setOnlyFillable] = useState(false);
  const [showInactive, setShowInactive] = useState(false);
  const [open, setOpen] = useState<Set<number>>(new Set(focusId ? [focusId] : []));
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!focusId) return;
    // After the panel is laid out, scroll its list (only the list) to the field.
    const t = setTimeout(() => {
      const list = body.current;
      const row = list?.querySelector<HTMLElement>(`[data-field="${focusId}"]`);
      if (list && row) list.scrollTop = row.offsetTop - list.clientHeight / 3;
    }, 50);
    return () => clearTimeout(t);
  }, [focusId]);

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const shown = inFormOrder(fields, sections).filter(
      (f) =>
        (showInactive || f.active) &&
        (!onlyFillable || !!f.kind) &&
        (!q || f.label.toLowerCase().includes(q) || String(f.id) === q || f.options.some((o) => o.value.toLowerCase().includes(q))),
    );
    const out: { name: string; fields: FieldInfo[] }[] = [];
    for (const f of shown) {
      const name = sections.find((s) => s.id === f.sectionId)?.name ?? "Other fields";
      const g = out[out.length - 1];
      if (g && g.name === name) g.fields.push(f);
      else out.push({ name, fields: [f] });
    }
    return out;
  }, [fields, sections, query, onlyFillable, showInactive]);

  const active = fields.filter((f) => f.active);
  const count = (pred: (f: FieldInfo) => boolean) => active.filter(pred).length;

  return (
    <SidePanel
      title={`Fields of ${formName}`}
      width="56rem"
      onClose={onClose}
      bodyClassName="relative"
      subtitle={
        <>
          {active.length} active fields · {count((f) => !!f.kind)} the toolkit can fill · {count((f) => f.required)} required · {count((f) => f.duplicateCheck)} duplicate check
          {count((f) => f.secure) > 0 && <> · {count((f) => f.secure)} secure</>}
        </>
      }
      toolbar={
        <div className="flex flex-wrap items-center gap-4">
          <div className="relative w-64">
            <Search className="size-4 absolute left-3 top-2.5 text-stone-400" />
            <Input className="pl-9 h-9" placeholder="Find a field or an option" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <label className="flex items-center gap-2 text-sm text-stone-600 cursor-pointer">
            <input type="checkbox" className="accent-brand-800 size-4" checked={onlyFillable} onChange={(e) => setOnlyFillable(e.target.checked)} />
            Only fields the toolkit can fill
          </label>
          <label className="flex items-center gap-2 text-sm text-stone-600 cursor-pointer">
            <input type="checkbox" className="accent-brand-800 size-4" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
            Show inactive fields
          </label>
        </div>
      }
    >
      <div ref={body} className="h-full overflow-y-auto relative">
      <table className="w-full text-sm">
        <thead className="bg-stone-50 text-xs text-stone-500 text-left sticky top-0 z-10">
          <tr>
            <th className="font-normal px-5 py-2 w-[28%]">Field</th>
            <th className="font-normal px-3 py-2 w-[14%]">Type</th>
            <th className="font-normal px-3 py-2 w-[22%]">Settings</th>
            <th className="font-normal px-3 py-2">Rules and options</th>
          </tr>
        </thead>
        {groups.map((g) => (
          <tbody key={g.name}>
            <tr>
              <td colSpan={4} className="px-5 pt-4 pb-1.5 text-xs font-semibold uppercase tracking-wide text-stone-400">{g.name}</td>
            </tr>
            {g.fields.map((f) => {
              const r = rules(f);
              const isOpen = open.has(f.id);
              return (
                <tr key={f.id} data-field={f.id} className={cx("border-t border-stone-100 align-top", !f.kind && "text-stone-500", f.id === focusId && "bg-brand-50")}>
                  <td className="px-5 py-2.5">
                    <div className={cx("font-medium", f.kind ? "text-stone-900" : "text-stone-500")}>{f.label}</div>
                    <div className="text-[11px] text-stone-400 font-mono">ID {f.id}</div>
                  </td>
                  <td className="px-3 py-2.5">
                    <div>{typeName(f)}</div>
                    {!f.kind && <div className="text-[11px] text-stone-400">{cantFillReason(f)}</div>}
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex flex-wrap gap-1">
                      {f.required && <Badge tone="amber">Required</Badge>}
                      {f.duplicateCheck && <Badge tone="blue">Duplicate check</Badge>}
                      {f.secure && <Badge>Secure</Badge>}
                      {f.readonly && <Badge>Locked</Badge>}
                      {f.hidden && <Badge>Hidden</Badge>}
                      {!f.active && <Badge>Inactive</Badge>}
                      {f.props?.allow_other === "1" && <Badge tone="apricot">Other answers allowed</Badge>}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-stone-600">
                    {r.length > 0 && <div className="text-xs leading-relaxed">{r.join(" · ")}</div>}
                    {f.options.length > 0 && (
                      <div className={r.length ? "mt-1" : ""}>
                        <button
                          className="text-xs text-stone-600 hover:text-stone-900 flex items-center gap-1 cursor-pointer"
                          onClick={() =>
                            setOpen((prev) => {
                              const next = new Set(prev);
                              if (next.has(f.id)) next.delete(f.id);
                              else next.add(f.id);
                              return next;
                            })
                          }
                        >
                          {isOpen ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
                          {f.options.length} {f.options.length === 1 ? "option" : "options"}
                        </button>
                        {isOpen && (
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            {f.options.map((o) => (
                              <span key={o.id} className="rounded-md bg-stone-100 px-1.5 py-0.5 text-xs text-stone-700">{o.value}</span>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                    {r.length === 0 && f.options.length === 0 && <span className="text-xs text-stone-300">None</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        ))}
      </table>
      {groups.length === 0 && <div className="p-8 text-center text-sm text-stone-500">No field matches.</div>}
      </div>
    </SidePanel>
  );
}
