// A compiled spec written back as a tidy spec: rows everywhere, types by name, settings by their Apricot
// names, only what differs from Apricot's defaults. The editor page works on this form of the spec, and
// what it gives back to Claude is the same.
import { CALC_INPUTS, defaultSettings, noRequiredParts } from "../web/pages/alpha/layout";
import { optionStyle, typeInfo } from "./fieldtypes";
import type { Compiled } from "./compile";
import type { Spec, SpecField, SpecForm } from "./spec";

export function canonical(c: Compiled): Spec {
  return {
    forms: c.forms.map((f): SpecForm => {
      const all = f.design.sections.flatMap((s) => s.rows.flat());
      const byGuid = new Map(all.map((d) => [d.guid, d]));
      const refOf = (guid: string) => {
        const d = byGuid.get(guid);
        return d ? f.meta[d.id]?.ref ?? d.label : guid;
      };
      const fp = { ...(f.design.formProps ?? {}) };
      const out: SpecForm = { name: f.name, ...(f.tier === 2 ? { tier: 2 as const } : {}), sections: [] };
      if (f.parent) out.parent = "form" in f.parent ? c.forms[f.parent.form]!.name : "id" in f.parent ? { id: f.parent.id } : { name: f.parent.name };
      if (fp.description !== undefined) out.description = String(fp.description);
      const rn = fp.record_name_field_guid;
      if (rn !== undefined) out.recordName = rn === "system:creation_date" ? "Creation Date" : rn === "system:modification_date" ? "Modification Date" : refOf(String(rn));
      delete fp.description;
      delete fp.record_name_field_guid;
      if (Object.keys(fp).length) out.settings = fp;
      out.sections = f.design.sections.map((s) => ({
        name: s.name,
        rows: s.rows.map((r) =>
          r.map((d): SpecField => {
            const m = f.meta[d.id] ?? { ref: d.label };
            const x: SpecField = { label: d.label, type: typeInfo(d.type)?.label ?? d.type };
            if (m.ref !== d.label) x.ref = m.ref;
            if (d.required) x.required = true;
            if (d.duplicate) x.duplicate = true;
            const style = optionStyle(d.type);
            if (style) {
              let opts = d.options ?? [];
              if (style === "milestones") {
                opts = opts.map((o) => o.split("|")[0]!);
                while (opts.length && opts[opts.length - 1] === "") opts.pop();
              }
              if (m.unknownOptions !== undefined) x.options = m.unknownOptions ? { unknown: true, note: m.unknownOptions } : "unknown";
              else if (m.proposedFrom !== undefined) x.options = { proposed: opts, ...(m.proposedFrom ? { from: m.proposedFrom } : {}) };
              else x.options = opts;
            }
            const calc = CALC_INPUTS[d.type];
            const props = { ...d.props };
            if (calc) {
              const keys = Object.keys(props).filter((k) => k.startsWith("calc_field")).sort((a, b) => slotOrder(calc, a) - slotOrder(calc, b));
              x.inputs = keys.map((k) => refOf(String(props[k])));
              for (const k of keys) delete props[k];
            }
            if (m.linkToName) x.linkTo = m.linkToName;
            else if (props.link_to !== undefined && props.link_to !== "") x.linkTo = Number(props.link_to);
            delete props.link_to;
            delete props.linking_field_guid;
            const noReq = noRequiredParts(d.type);
            for (const [k, v] of Object.entries(noReq)) if (props[k] === v && !d.required) delete props[k];
            const st = defaultSettings(d.type);
            const settings: Record<string, unknown> = { ...props };
            for (const k of Object.keys(st) as (keyof typeof st)[]) if (d.settings[k] !== st[k]) settings[k] = d.settings[k];
            if (Object.keys(settings).length) x.settings = settings;
            if (m.source) x.source = m.source;
            if (m.note) x.note = m.note;
            return x;
          }),
        ),
      }));
      return out;
    }),
  };
}

const slotOrder = (calc: { slots: { key: string }[] }, key: string) => {
  const i = calc.slots.findIndex((s) => s.key === key);
  return i >= 0 ? i : 100 + Number(key.replace(/\D/g, "") || 0);
};
