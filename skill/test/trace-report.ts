// What a model run of the skill spent, step by step: tokens, time, and what it read and ran.
//   bun skill/test/trace-report.ts <eval run folder> [...]     (folders with _trace.jsonl, from evals.ts)
import { existsSync, readFileSync } from "fs";
import { join, basename } from "path";

interface Step { t: number; kind: "model" | "tool"; what: string; ctx?: number; out?: number; chars?: number; ms?: number }

const short = (s: string, n = 90) => (s.length > n ? s.slice(0, n - 1) + "…" : s).replace(/\s+/g, " ");
const textOf = (c: unknown): string =>
  typeof c === "string" ? c : Array.isArray(c) ? c.map((x) => (x?.type === "text" ? x.text : x?.type === "image" ? "[image]" : JSON.stringify(x))).join("") : JSON.stringify(c ?? "");

export function report(dir: string, quiet = false) {
  const lines = readFileSync(join(dir, "_trace.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as { t: number; m: any });
  const steps: Step[] = [];
  const seen = new Set<string>();
  const toolStart = new Map<string, { t: number; what: string }>();
  let prevT = 0;
  let result: any = null;
  for (const { t, m } of lines) {
    if (m.type === "assistant") {
      const id = m.message.id;
      const u = m.message.usage ?? {};
      if (!seen.has(id)) {
        seen.add(id);
        steps.push({ t, kind: "model", what: "", ctx: (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0), out: u.output_tokens ?? 0, ms: t - prevT });
      }
      const step = [...steps].reverse().find((s) => s.kind === "model")!;
      for (const b of m.message.content ?? []) {
        if (b.type === "tool_use") {
          const what =
            b.name === "Bash" ? `Bash: ${short(String(b.input.command ?? ""))}`
            : b.name === "Read" ? `Read ${basename(String(b.input.file_path ?? ""))}`
            : b.name === "Write" ? `Write ${basename(String(b.input.file_path ?? ""))} (${String(b.input.content ?? "").length} chars)`
            : `${b.name} ${short(JSON.stringify(b.input), 60)}`;
          toolStart.set(b.id, { t, what });
          step.what += (step.what ? " + " : "") + b.name;
        } else if (b.type === "text" && b.text.trim()) step.what += (step.what ? " + " : "") + `text ${b.text.length} chars`;
      }
      prevT = t;
    } else if (m.type === "user") {
      for (const b of m.message.content ?? []) {
        if (b.type !== "tool_result") continue;
        const s = toolStart.get(b.tool_use_id);
        steps.push({ t, kind: "tool", what: s?.what ?? "?", chars: textOf(b.content).length, ms: s ? t - s.t : 0 });
      }
      prevT = t;
    } else if (m.type === "result") result = m;
  }
  const models = steps.filter((s) => s.kind === "model");
  const tools = steps.filter((s) => s.kind === "tool");
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
  const out = {
    calls: models.length,
    firstCtx: models[0]?.ctx ?? 0,
    lastCtx: models.at(-1)?.ctx ?? 0,
    sumCtx: sum(models.map((s) => s.ctx!)),
    out: sum(models.map((s) => s.out!)),
    secs: (result?.duration_ms ?? 0) / 1000,
    modelSecs: sum(models.map((s) => s.ms!)) / 1000,
    toolSecs: sum(tools.map((s) => s.ms!)) / 1000,
    cost: result?.total_cost_usd ?? 0,
  };
  if (quiet) return out;
  console.log(`\n${basename(dir)}: ${out.calls} model calls, ${tools.length} tool calls, ${out.secs.toFixed(0)} s, $${out.cost.toFixed(3)}`);
  console.log(`  context: first call ${out.firstCtx} tokens, last ${out.lastCtx}; summed over calls ${out.sumCtx} (mostly cache reads); output ${out.out}`);
  console.log(`  time: model ${out.modelSecs.toFixed(1)} s, tools ${out.toolSecs.toFixed(1)} s`);
  for (const s of steps)
    console.log(
      s.kind === "model"
        ? `  ${(s.t / 1000).toFixed(1).padStart(5)}s  model  ctx ${String(s.ctx).padStart(6)}  out ${String(s.out).padStart(5)}  ${(s.ms! / 1000).toFixed(1)}s  ${s.what}`
        : `  ${(s.t / 1000).toFixed(1).padStart(5)}s    tool ${String(s.chars).padStart(6)} chars back  ${(s.ms! / 1000).toFixed(1)}s  ${s.what}`,
    );
  return out;
}

if (import.meta.main) {
  const dirs = process.argv.slice(2).filter((d) => existsSync(join(d, "_trace.jsonl")));
  const rows = dirs.map((d) => ({ name: basename(d), ...report(d, dirs.length > 3) }));
  if (dirs.length > 3) {
    console.log(`${"run".padEnd(28)} calls  1st ctx  last ctx  summed ctx  output   secs  model  tools   cost`);
    for (const r of rows)
      console.log(`${r.name.padEnd(28)} ${String(r.calls).padStart(5)} ${String(r.firstCtx).padStart(8)} ${String(r.lastCtx).padStart(9)} ${String(r.sumCtx).padStart(11)} ${String(r.out).padStart(7)} ${r.secs.toFixed(0).padStart(6)} ${r.modelSecs.toFixed(0).padStart(6)} ${r.toolSecs.toFixed(0).padStart(6)} ${r.cost.toFixed(3).padStart(6)}`);
  }
}
