// Builds the Apricot form builder skill:
//   server/formkit/data/                the Go program's data, from the TypeScript sources: the field
//                                       catalog, the examples, the capture script, the Apricot script template
//   plugins/apricot-form-builder/skills/apricot-form-builder/
//     SKILL.md                          from skill/SKILL.md
//     references/*.md                   from skill/references/ (hand-written)
//     scripts/apricot-forms(.cmd)       runs the program for this computer
//     scripts/bin/apricot-forms-<os>-<arch>   the program (server/cmd/apricot-forms), one per platform.
//                                       Nothing to install: no Node, no Python.
//     assets/editor.html                the editor page, waiting for a spec
//     references/field-types.md         generated from the field type catalog
//     references/examples.md            generated from skill/examples.ts
//   dist/out/apricot-form-builder.zip   the folder, for uploading to claude.ai
//
//   bun scripts/build-skill.ts           build
//   bun scripts/build-skill.ts --check   fail if the committed files aren't what a build makes
import { $ } from "bun";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "fs";
import { join } from "path";
import { tmpdir } from "os";
import { TYPES, typeSettings, ORG_SETTINGS } from "../src/formkit/fieldtypes";
import { CALC_INPUTS, FORM_SETTINGS, LOOKUP_PARTS, REF_TYPES } from "../src/web/pages/alpha/layout";
import { CAPTURE_SCRIPT } from "../src/formkit/capture";
import { scriptTemplate } from "../src/formkit/script";
import { EXAMPLES } from "../skill/examples";

const root = join(import.meta.dir, "..");
const check = process.argv.includes("--check");
const SKILL = "plugins/apricot-form-builder/skills/apricot-form-builder";

async function bundle(entry: string) {
  const r = await Bun.build({ entrypoints: [join(root, entry)], target: "browser", format: "esm", minify: true, define: { "process.env.NODE_ENV": '"production"' } });
  if (!r.success) throw new Error(r.logs.map(String).join("\n"));
  return await r.outputs[0]!.text();
}

// Paths from the repository's root.
const files: Record<string, string> = {};
const skill: Record<string, string> = {};

// The Go program's data (embedded in it), from the same sources as the pages.
const DATA = "server/formkit/data";
files[`${DATA}/catalog.json`] = JSON.stringify(
  {
    types: TYPES.map((t) => ({ id: t.id, label: t.label, group: t.group, use: t.use, aliases: t.aliases, ...(t.setup ? { setup: t.setup } : {}) })),
    settings: Object.fromEntries(TYPES.map((t) => [String(t.id), typeSettings(t.id)])),
    orgSettings: [...ORG_SETTINGS],
    formSettings: FORM_SETTINGS,
    calcInputs: CALC_INPUTS,
    refTypes: REF_TYPES,
    lookupParts: LOOKUP_PARTS,
  },
  null,
  1,
) + "\n";
files[`${DATA}/examples.json`] = JSON.stringify(EXAMPLES, null, 1) + "\n";
files[`${DATA}/capture.js`] = CAPTURE_SCRIPT;
files[`${DATA}/script-template.js`] = scriptTemplate();

// The scripts that run the program for this computer.
skill["scripts/apricot-forms"] = `#!/bin/sh
# Runs the Apricot form builder program for this computer (macOS, Linux, or Windows with Git Bash).
dir=$(cd "$(dirname "$0")" && pwd)
case "$(uname -s)" in
  Darwin) os=darwin ;;
  Linux) os=linux ;;
  MINGW*|MSYS*|CYGWIN*|Windows_NT) os=windows ;;
  *) echo "The Apricot form builder doesn't run on $(uname -s)." >&2; exit 2 ;;
esac
case "$(uname -m)" in
  arm64|aarch64) arch=arm64 ;;
  *) arch=amd64 ;;
esac
if [ "$os" = windows ]; then exe="$dir/bin/apricot-forms-windows-amd64.exe"; else exe="$dir/bin/apricot-forms-$os-$arch"; fi
if [ ! -f "$exe" ]; then
  echo "This copy of the skill has no program for $os-$arch. In Claude Code, install the plugin (see the README) instead of the claude.ai zip." >&2
  exit 2
fi
# The program finds the editor page through this.
APRICOT_FORMS_HOME="$dir/.."
export APRICOT_FORMS_HOME
[ -x "$exe" ] || chmod +x "$exe" 2>/dev/null
if [ ! -x "$exe" ]; then
  # A read-only folder that lost the program's run permission: run a copy.
  tmp="\${TMPDIR:-/tmp}/apricot-forms-$(id -u 2>/dev/null || echo 0)"
  mkdir -p "$tmp" && cp "$exe" "$tmp/" && chmod +x "$tmp/$(basename "$exe")" && exe="$tmp/$(basename "$exe")"
fi
exec "$exe" "$@"
`;
skill["scripts/apricot-forms.cmd"] = `@echo off\r\nrem Runs the Apricot form builder program on Windows (Command Prompt or PowerShell).\r\n"%~dp0bin\\apricot-forms-windows-amd64.exe" %*\r\n`;

// The instructions and the hand-written references.
skill["SKILL.md"] = readFileSync(join(root, "skill/SKILL.md"), "utf8");
for (const name of readdirSync(join(root, "skill/references"))) {
  if (name.endsWith(".md")) skill[`references/${name}`] = readFileSync(join(root, "skill/references", name), "utf8");
}

// The editor page.
const editorJs = (await bundle("skill/editor/main.tsx")).replace(/<\/script/gi, "<\\/script");
skill["assets/editor.html"] = readFileSync(join(root, "skill/editor/template.html"), "utf8").replace("/*__BUNDLE__*/", () => editorJs);

// references/field-types.md, from the catalog.
{
  const lines = [
    "# Apricot field types",
    "",
    "Generated from the toolkit's field catalog (Apricot Form Designer 8.68.0). Use the type's name in `\"type\"`.",
    "Settings go in a field's `\"settings\"` by the name in the first column. Every field also has: searchable,",
    "quickView, hidden, readOnly, clearOnCopy, restricted, tooltip. Settings marked *set in Apricot* depend on the",
    "organization: leave them out and tell the user to set them after the form is made.",
    "",
  ];
  let group = "";
  for (const t of TYPES) {
    if (t.group !== group) lines.push(`## ${(group = t.group)}`, "");
    lines.push(`### ${t.label} (type ${t.id})`, "", `${t.use}${t.setup ? ` **After creating:** ${t.setup}` : ""}`, "", `Also called: ${t.aliases.join(", ")}.`, "");
    const defs = typeSettings(t.id).filter((d) => d.property !== "restricted_description");
    if (defs.length) {
      lines.push("| Setting | Kind | Values | Default | Label in Apricot |", "|---|---|---|---|---|");
      for (const d of defs) {
        const org = ORG_SETTINGS.has(d.property) || d.kind === "hidden";
        const values = org ? "*set in Apricot*" : d.kind === "field" ? "*use `inputs`*" : d.choices ? d.choices.map((c) => (c.value === c.label ? `\`${c.value}\`` : `\`${c.value}\` (${c.label})`)).join(", ") : d.kind === "checkbox" ? "true / false" : "";
        lines.push(`| \`${d.property}\` | ${d.kind} | ${values} | ${org ? "" : `\`${JSON.stringify(d.default)}\``} | ${d.label.replace(/\|/g, "/")} |`);
      }
      lines.push("");
    }
  }
  lines.push("## Form settings", "", "In a form's `\"settings\"`, by key or label. `description` and `recordName` are form keys of their own.", "", "| Key | Label | Kind | Default | Note |", "|---|---|---|---|---|");
  for (const d of FORM_SETTINGS) lines.push(`| \`${d.key}\` | ${d.label} | ${d.kind}${d.choices ? `: ${d.choices.map((c) => `\`${c.value}\` ${c.label}`).join(", ")}` : ""} | \`${d.default}\` | ${d.tier2 ? "Tier 2 only. " : ""}${d.note ?? ""} |`);
  skill["references/field-types.md"] = lines.join("\n") + "\n";
}

// references/examples.md
skill["references/examples.md"] = [
  "# Example specs",
  "",
  "Print any of them with `example tier1`, `example tier2` or `example both`.",
  "",
  "## A Tier 1 form (with options that need answers)",
  "",
  "```json",
  JSON.stringify(EXAMPLES.tier1, null, 1),
  "```",
  "",
  "## A Tier 2 form under a form that's already in Apricot",
  "",
  "```json",
  JSON.stringify(EXAMPLES.tier2, null, 1),
  "```",
  "",
  "## A Tier 1 form and a Tier 2 form under it, made together",
  "",
  "```json",
  JSON.stringify(EXAMPLES.both, null, 1),
  "```",
  "",
].join("\n");

for (const [rel, text] of Object.entries(skill)) files[`${SKILL}/${rel}`] = text;

// The program, for each platform. The same Go and the same sources make the same bytes (-trimpath, no build ID).
const TARGETS = [
  ["darwin", "arm64"],
  ["darwin", "amd64"],
  ["linux", "amd64"],
  ["linux", "arm64"],
  ["windows", "amd64"],
] as const;
const GO = existsSync(join(process.env.HOME ?? "", ".local/go/bin/go")) ? join(process.env.HOME ?? "", ".local/go/bin/go") : "go";
const binOut = check ? mkdtempSync(join(tmpdir(), "skill-bin-")) : join(root, SKILL, "scripts/bin");

// Write the text files first: the program embeds the data files.
const stale: string[] = [];
for (const [rel, text] of Object.entries(files)) {
  const path = join(root, rel);
  const same = existsSync(path) && readFileSync(path, "utf8") === text;
  if (check) {
    if (!same) stale.push(rel);
    continue;
  }
  mkdirSync(join(path, ".."), { recursive: true });
  if (!same) writeFileSync(path, text);
}
if (!check) chmodSync(join(root, SKILL, "scripts/apricot-forms"), 0o755);
for (const old of ["scripts/apricot-forms.mjs", "scripts/embed.py"]) if (!check) rmSync(join(root, SKILL, old), { force: true });

if (!(check && stale.length)) {
  mkdirSync(binOut, { recursive: true });
  for (const [os, arch] of TARGETS) {
    const name = `apricot-forms-${os}-${arch}${os === "windows" ? ".exe" : ""}`;
    const p = Bun.spawnSync([GO, "build", "-trimpath", "-buildvcs=false", "-ldflags", "-s -w -buildid=", "-o", join(binOut, name), "./cmd/apricot-forms"], {
      cwd: join(root, "server"),
      env: { ...process.env, GOOS: os, GOARCH: arch, CGO_ENABLED: "0" },
      stderr: "inherit",
    });
    if (p.exitCode !== 0) throw new Error(`go build ${os}/${arch} failed`);
    if (check) {
      const committed = join(root, SKILL, "scripts/bin", name);
      if (!existsSync(committed) || !Buffer.from(readFileSync(committed)).equals(Buffer.from(readFileSync(join(binOut, name))))) stale.push(`${SKILL}/scripts/bin/${name}`);
    } else chmodSync(join(binOut, name), 0o755);
  }
}

if (check) {
  rmSync(binOut, { recursive: true, force: true });
  if (stale.length) {
    console.log(`The skill's built files are out of date: ${stale.join(", ")}. Run bun scripts/build-skill.ts and commit them.`);
    process.exit(1);
  }
  console.log("The skill's built files are up to date.");
  process.exit(0);
}

// The zip for claude.ai: the skill folder at the zip's root.
mkdirSync(join(root, "dist/out"), { recursive: true });
const zip = join(root, "dist/out/apricot-form-builder.zip");
rmSync(zip, { force: true });
// claude.ai runs skills on Linux: the other programs stay out, which halves the zip.
await $`cd ${join(root, SKILL, "..")} && zip -qr ${zip} apricot-form-builder -x "*.DS_Store" -x "*/bin/apricot-forms-darwin-*" -x "*/bin/apricot-forms-windows-*"`;
console.log(`Built ${SKILL} and dist/out/apricot-form-builder.zip`);
