// The design file: the skill's forms in the toolkit's own design format, for the Forms page's
// "Open a design file". Names of forms in Apricot (a Tier 2 form's parent, a Link's form) are kept as
// names, and matched to the connection's forms when the file is opened.
import type { Design } from "../web/pages/alpha/layout";
import type { FormSummary } from "../shared/types";
import { compile, type Compiled } from "./compile";
import { loose } from "./fieldtypes";

export const DESIGN_FILE_TOOL = "apricot-form-builder";

export type FileDesign = Design & {
  /** Tier 2 under a form already in Apricot, by name. */
  parentName?: string;
  /** Tier 2 under another form in this file, by name. */
  parentInFile?: string;
  /** Link and Dynamic fields whose form is given by name, by field id. */
  linkNames?: Record<string, string>;
};

export interface DesignFile {
  tool: typeof DESIGN_FILE_TOOL;
  designs: FileDesign[];
}

export function designFile(c: Compiled): DesignFile {
  return {
    tool: DESIGN_FILE_TOOL,
    designs: c.forms.map((f) => {
      const d: FileDesign = { ...f.design };
      if (f.parent && "name" in f.parent) d.parentName = f.parent.name;
      if (f.parent && "form" in f.parent) d.parentInFile = c.forms[f.parent.form]?.name;
      const links = Object.fromEntries(Object.entries(f.meta).filter(([, m]) => m.linkToName).map(([id, m]) => [id, m.linkToName!]));
      if (Object.keys(links).length) d.linkNames = links;
      return d;
    }),
  };
}

/**
 * Reads a design file, or a spec (compiled here), into designs ready to save. Names are matched to the
 * connection's forms; what can't be matched is left for the person to pick in the designer, with a note.
 * Throws an Error with a message for people when the file can't be used.
 */
export function readDesignFile(input: unknown, forms: FormSummary[]): { designs: Design[]; notes: string[] } {
  const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
  let file: FileDesign[];
  if (isObj(input) && input.tool === DESIGN_FILE_TOOL && Array.isArray(input.designs)) {
    file = input.designs as FileDesign[];
    for (const d of file) {
      if (!isObj(d) || typeof d.name !== "string" || !Array.isArray(d.sections)) throw new Error("This design file is damaged: a form has no name or sections.");
    }
  } else if (isObj(input) && (Array.isArray(input.forms) || Array.isArray(input.sections))) {
    const c = compile(input);
    const errors = c.problems.filter((p) => p.level === "error");
    const open = c.problems.filter((p) => p.level === "needs");
    if (errors.length) throw new Error(`The form spec has ${errors.length} problem${errors.length === 1 ? "" : "s"}. The first: ${errors[0]!.message} Fix ${errors.length === 1 ? "it" : "them"} with Claude, then open the file again.`);
    if (open.length) throw new Error(`The form spec has ${open.length} open question${open.length === 1 ? "" : "s"}. The first: ${open[0]!.message} Answer ${open.length === 1 ? "it" : "them"} with Claude or in the editor page, then open the file again.`);
    file = designFile(c).designs;
  } else {
    throw new Error("This isn't a form file from the Apricot form builder. Open the file that ends in -designs.json, or a form spec.");
  }

  const notes: string[] = [];
  const byName = (name: string, tier1Only: boolean) => forms.filter((f) => loose(f.name) === loose(name) && (!tier1Only || !f.parentFormId));
  const ids = new Set(forms.map((f) => f.id));

  const designs = file.map((fd) => {
    const { parentName, parentInFile, linkNames, ...d } = fd;
    const design: Design = { ...d, parentId: Number(d.parentId) || 0 };
    const tier2 = design.parentId > 0 || !!design.tier2 || !!parentName || !!parentInFile;
    if (design.parentId > 0 && !ids.has(design.parentId)) {
      notes.push(`${design.name}: form ${design.parentId} isn't in this organization. Pick its Tier 1 form in the designer.`);
      design.parentId = 0;
    } else if (parentName) {
      const hits = byName(parentName, true);
      if (hits.length === 1) design.parentId = hits[0]!.id;
      else notes.push(`${design.name}: ${hits.length ? `more than one form is named "${parentName}"` : `no form is named "${parentName}"`}. Pick its Tier 1 form in the designer.`);
    } else if (parentInFile) {
      notes.push(`${design.name}: create "${parentInFile}" in Apricot first, then pick it as this form's Tier 1 form.`);
    }
    if (tier2 && !design.parentId) design.tier2 = true;
    for (const [fieldId, name] of Object.entries(linkNames ?? {})) {
      const field = design.sections.flatMap((s) => s.rows.flat()).find((f) => f.id === fieldId);
      if (!field) continue;
      const hits = byName(name, false);
      if (hits.length === 1) field.props = { ...field.props, link_to: String(hits[0]!.id) };
      else notes.push(`${design.name}, "${field.label}": ${hits.length ? `more than one form is named "${name}"` : `no form is named "${name}"`}. Pick its form in the designer.`);
    }
    return design;
  });
  return { designs, notes };
}
