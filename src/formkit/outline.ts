// Plain-text views of a compiled spec, for the chat: an outline of the forms, and the problems.
import { creationOrder, type Compiled, type Problem } from "./compile";
import { optionStyle, typeInfo } from "./fieldtypes";
import { describeRules } from "./rules";

export function outline(c: Compiled): string {
  const lines: string[] = [];
  for (const i of creationOrder(c.forms)) {
    const f = c.forms[i]!;
    const fields = f.design.sections.flatMap((s) => s.rows.flat());
    const parent = !f.parent ? "" : "form" in f.parent ? c.forms[f.parent.form]?.name ?? "?" : "id" in f.parent ? `Apricot form ${f.parent.id}` : `"${f.parent.name}" in Apricot`;
    lines.push(`${f.name}  (${f.tier === 2 ? `Tier 2 under ${parent || "?"}` : "Tier 1"}, ${fields.length} field${fields.length === 1 ? "" : "s"})`);
    for (const s of f.design.sections) {
      lines.push(`  ${s.name}`);
      s.rows.forEach((r, ri) => {
        const cells = r.map((d) => {
          const m = f.meta[d.id] ?? { ref: d.label };
          const t = typeInfo(d.type)?.label ?? `Type ${d.type}`;
          const flags = [d.required && "required", d.duplicate && "duplicate check"].filter(Boolean);
          let opts = "";
          if (optionStyle(d.type)) {
            if (m.unknownOptions !== undefined) opts = ": OPTIONS UNKNOWN";
            else {
              const o = (d.options ?? []).filter((x) => x !== "" && !/^\|\d+$/.test(x)).map((x) => (optionStyle(d.type) === "milestones" ? x.split("|")[0] : x));
              opts = `: ${o.slice(0, 6).join(" / ")}${o.length > 6 ? ` / … (${o.length})` : ""}${m.proposedFrom !== undefined ? " (PROPOSED, confirm)" : ""}`;
            }
          }
          const link = m.linkToName ? ` -> "${m.linkToName}"` : d.props.link_to ? ` -> form ${d.props.link_to}` : "";
          return `${d.label} [${t}${opts}${link}]${flags.length ? ` (${flags.join(", ")})` : ""}`;
        });
        lines.push(`    ${String(ri + 1).padStart(2)}. ${cells.join("  |  ")}`);
      });
    }
    const rules = describeRules(f.design.rules, f.design.sections);
    if (rules.length) {
      lines.push("  Rules (form logic)");
      for (const r of rules) lines.push(`    - ${r}`);
    }
    lines.push("");
  }
  return lines.join("\n").trimEnd();
}

export function problemsText(problems: Problem[]): string {
  const order = { error: 0, needs: 1, warning: 2 } as const;
  const head = { error: "ERRORS (fix the spec)", needs: "NEEDS AN ANSWER (ask the user)", warning: "WARNINGS (tell the user; nothing to fix)" } as const;
  const out: string[] = [];
  for (const level of ["error", "needs", "warning"] as const) {
    const ps = problems.filter((p) => p.level === level).sort((a, b) => order[a.level] - order[b.level]);
    if (!ps.length) continue;
    out.push(`${head[level]}: ${ps.length}`);
    for (const p of ps) out.push(`  - ${p.path ? `${p.path}: ` : ""}${p.message}${p.fix ? `\n      Fix: ${p.fix}` : ""}`);
  }
  return out.join("\n");
}

export function summaryLine(c: Compiled): string {
  const n = c.forms.reduce((a, f) => a + f.design.sections.flatMap((s) => s.rows.flat()).length, 0);
  const st = c.counts.error ? "NOT READY: fix the errors" : c.counts.needs ? "NOT READY: ask the user the questions below" : "READY to build";
  return `${c.forms.length} form${c.forms.length === 1 ? "" : "s"}, ${n} fields. ${c.counts.error} error(s), ${c.counts.needs} question(s), ${c.counts.warning} warning(s). ${st}.`;
}

/** What `check` prints: the summary, a note about the file, the outline and the problems. */
export function report(c: Compiled, note?: string): string {
  const out = [summaryLine(c)];
  if (note) out.push(note);
  if (c.forms.length) out.push("", outline(c));
  const p = problemsText(c.problems);
  if (p) out.push("", p);
  return out.join("\n");
}
