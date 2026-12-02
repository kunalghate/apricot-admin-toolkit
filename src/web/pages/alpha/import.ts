// ALPHA: an Apricot form, as the public API gives it, turned into a design for the canvas. Pure, so it
// can be tested with a real form's data. The server's part is GET /api/c/{cid}/alpha/forms/{fid}/export.
import { FIELD_TYPES, FORM_SETTINGS, newId, type Design, type DField, type DSection } from "./layout";

export interface ExportedForm {
  id: number;
  form: Record<string, unknown>;
  sections: { id: number; name: string; order: number }[];
  fields: Record<string, unknown>[];
}

/** Fields Apricot adds by itself: the system fields, and a linked form's list of records (39). */
const SYSTEM_TYPES = [34, 35, 36, 95];
const LINKED_LIST = 39;
const LINK_TARGET = ["target_form_guid", "target_field_guid", "target_field_id"];
const SYSTEM_NAMES: Record<string, string> = { "Creation Date": "system:creation_date", "Modification Date": "system:modification_date", "Record ID": "" };

const num = (v: unknown) => Number(v ?? 0) || 0;
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const on = (v: unknown) => num(v) === 1;

/**
 * The design, and what was left out or needs a look. Fields keep their GUIDs so calculations and Auto
 * Populate still point at them; each send gives the fields new GUIDs anyway.
 */
export function importForm(x: ExportedForm): { design: Design; notes: string[] } {
  const notes: string[] = [];
  const known = new Set(FIELD_TYPES.map((t) => t.id));
  const active = x.fields.filter((f) => num(f.active ?? 1) === 1);

  // Sections in order. The system fields' section is added by Apricot again, so it's left out.
  const systemSection = new Set(active.filter((f) => SYSTEM_TYPES.includes(num(f.field_type_id))).map((f) => num(f.section_id)));
  const order = [...x.sections].sort((a, b) => a.order - b.order).filter((s) => !systemSection.has(s.id));
  for (const id of new Set(active.map((f) => num(f.section_id)))) {
    if (!systemSection.has(id) && !order.some((s) => s.id === id)) order.push({ id, name: "", order: 999 });
  }

  const skipped: Record<string, number> = {};
  let linkedLists = 0;
  // Auto Populate that copies through a list of linked records: a copy has no such list until another
  // form links to it, so these can't work.
  const lists = new Set(active.filter((f) => num(f.field_type_id) === LINKED_LIST).map((f) => str(f.guid)));
  const prop = (f: Record<string, unknown>, k: string) => str(((f.field_properties as { type: string; value: unknown }[] | undefined) ?? []).find((p) => p.type === k)?.value);
  const throughList: string[] = [];
  // Fields someone put in the System Fields section go to the end of the last section.
  const strays = active.filter((f) => systemSection.has(num(f.section_id)) && !SYSTEM_TYPES.includes(num(f.field_type_id)) && num(f.field_type_id) !== LINKED_LIST);
  const sections: DSection[] = [];
  const toField = (f: Record<string, unknown>): DField | null => {
    const type = num(f.field_type_id);
    if (type === LINKED_LIST) {
      linkedLists++;
      return null;
    }
    if (type === 64 && lists.has(prop(f, "linking_field_guid"))) {
      throughList.push(str(f.label));
      return null;
    }
    if (!known.has(type)) {
      skipped[`type ${type}`] = (skipped[`type ${type}`] ?? 0) + 1;
      return null;
    }
    const props: Record<string, string | number> = {};
    for (const p of (f.field_properties as { type: string; value: unknown }[] | undefined) ?? []) {
      // A Link's other side (the linked-records list on the form it points at) belongs to the original
      // link. A new Link starts without it, and Apricot makes a new list.
      if (type === 38 && LINK_TARGET.includes(p.type)) continue;
      props[p.type] = str(p.value);
    }
    const options = ((f.field_options as { value: unknown; sort_order: unknown }[] | undefined) ?? [])
      .slice()
      .sort((a, b) => num(a.sort_order) - num(b.sort_order))
      .map((o) => str(o.value));
    const field: DField = {
      id: newId(),
      guid: /^[0-9a-f-]{36}$/i.test(str(f.guid)) ? str(f.guid) : crypto.randomUUID(),
      label: str(f.label),
      type,
      required: on(f.is_required),
      duplicate: on(f.is_duplicate),
      ...(options.length ? { options } : {}),
      settings: {
        searchable: on(f.is_searchable),
        quickView: on(f.is_quick_view),
        hidden: on(f.is_hidden),
        readOnly: on(f.is_readonly),
        clearOnCopy: on(f.is_clear_on_copy),
        restricted: on(f.is_restricted),
        tooltip: str(f.tooltip),
        referenceTag: str(f.reference_tag),
        externalId: str(f.external_id),
      },
      props,
    };
    return field;
  };
  for (const s of order) {
    const rows = new Map<number, { col: number; field: DField }[]>();
    for (const f of active.filter((g) => num(g.section_id) === s.id)) {
      if (SYSTEM_TYPES.includes(num(f.field_type_id))) continue;
      const field = toField(f);
      if (!field) continue;
      // sort_order is "row.column": 3.01 is row 3, column 1.
      const sort = Number(f.sort_order ?? 0) || 0;
      const row = Math.floor(sort + 1e-9);
      const col = Math.round((sort - row) * 100);
      if (!rows.has(row)) rows.set(row, []);
      rows.get(row)!.push({ col, field });
    }
    const list = [...rows.entries()].sort((a, b) => a[0] - b[0]).map(([, r]) => r.sort((a, b) => a.col - b.col).map((c) => c.field));
    if (list.length) sections.push({ id: newId("s"), name: s.name, rows: list });
  }
  if (sections.length === 0) sections.push({ id: newId("s"), name: "Main", rows: [] });
  const moved = strays.map(toField).filter((f): f is DField => !!f);
  if (moved.length) {
    const last = sections[sections.length - 1]!;
    last.rows.push(...moved.map((f) => [f]));
    notes.push(`${moved.map((f) => f.label).join(", ")} ${moved.length === 1 ? "was" : "were"} in the System Fields section, which Apricot adds by itself. Now at the end of ${last.name || "the last section"}.`);
  }

  const fields = sections.flatMap((s) => s.rows.flat());
  const guids = new Set(fields.map((f) => f.guid));
  if (linkedLists) notes.push(`${linkedLists === 1 ? "1 list of linked records was" : `${linkedLists} lists of linked records were`} left out. Apricot adds these by itself when another form links here.`);
  if (throughList.length) notes.push(`${throughList.join(", ")} left out: ${throughList.length === 1 ? "it copies" : "they copy"} through a list of linked records, which the copy won't have until another form links to it.`);
  for (const [t, n] of Object.entries(skipped)) notes.push(`${n} field${n === 1 ? "" : "s"} of ${t} left out: the designer doesn't offer that type yet.`);
  const dangling = fields.filter((f) => Object.entries(f.props).some(([k, v]) => (k.startsWith("calc_field") || k === "linking_field_guid") && v && !guids.has(String(v))));
  if (dangling.length) notes.push(`${dangling.map((f) => f.label).join(", ")} point${dangling.length === 1 ? "s" : ""} at a field that wasn't copied. Pick another before creating the form.`);

  // Form settings that differ from Apricot's defaults.
  const formProps: Record<string, string | number> = {};
  if (str(x.form.description).trim()) formProps.description = str(x.form.description);
  for (const d of FORM_SETTINGS) {
    const v = x.form[d.key];
    if (v === undefined || v === null) continue;
    if (String(v) !== String(d.default)) formProps[d.key] = d.kind === "choice" ? String(v) : num(v);
  }
  const nameGuid = str(x.form.record_name_field_guid);
  if (nameGuid && guids.has(nameGuid)) formProps.record_name_field_guid = nameGuid;
  else if (nameGuid) {
    const sys = active.find((f) => str(f.guid) === nameGuid && SYSTEM_TYPES.includes(num(f.field_type_id)));
    const token = sys ? SYSTEM_NAMES[str(sys.label)] : undefined;
    if (token) formProps.record_name_field_guid = token;
    else if (token === undefined) notes.push("The Record Name Field wasn't copied, so it's Record ID.");
  }
  if (on(x.form.form_logic_enabled)) notes.push("Form logic rules aren't copied. Form logic is turned on; add the rules in Apricot.");
  if (str(x.form.external_id)) notes.push("The Blueprint Form Tag isn't copied.");

  return {
    design: { name: `Copy of ${str(x.form.name)}`.trim(), parentId: num(x.form.parent_id), sections, formProps },
    notes,
  };
}
