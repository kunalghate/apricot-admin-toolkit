// Builds the small single-file programs users download.
//   bun run build            → all platforms, plus the zip/tar.gz files for a release in dist/out
//                              (and apricot-form-builder.zip, the Claude skill for claude.ai)
//   bun run build --current  → only this computer's platform (quick local test)
//
// 1. Bun builds the screens (React + Tailwind) into server/web/dist.
// 2. Go compiles the local server for each platform and packs those screens inside it.

import tailwind from "bun-plugin-tailwind";
import { mkdirSync, rmSync, writeFileSync, copyFileSync, chmodSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import pkg from "../package.json";

const ALL = [
  { goos: "windows", goarch: "amd64", file: "apricot-toolkit-windows-x64.exe", pack: "apricot-toolkit-windows-x64.zip", inner: "ApricotAdminToolkit.exe" },
  { goos: "darwin", goarch: "arm64", file: "apricot-toolkit-macos-arm64", pack: "apricot-toolkit-macos-arm64.tar.gz", inner: "apricot-toolkit" },
  { goos: "darwin", goarch: "amd64", file: "apricot-toolkit-macos-x64", pack: "apricot-toolkit-macos-x64.tar.gz", inner: "apricot-toolkit" },
] as const;

const goarch = process.arch === "arm64" ? "arm64" : "amd64";
const goos = process.platform === "win32" ? "windows" : process.platform;
const currentOnly = process.argv.includes("--current");
const targets = currentOnly ? ALL.filter((t) => t.goos === goos && t.goarch === goarch) : ALL;

// Go is installed in the home folder (no admin rights): ~/.local/go
const GO = Bun.which("go") ?? join(homedir(), ".local", "go", "bin", process.platform === "win32" ? "go.exe" : "go");

const run = (cmd: string[], opts: { cwd?: string; env?: Record<string, string> } = {}) => {
  const p = Bun.spawnSync(cmd, { cwd: opts.cwd, env: { ...process.env, ...opts.env }, stdout: "inherit", stderr: "inherit" });
  if (p.exitCode !== 0) {
    console.error(`✗ ${cmd.join(" ")}`);
    process.exit(1);
  }
};

// 1. The screens.
const web = "server/web/dist";
rmSync(web, { recursive: true, force: true });
mkdirSync(web, { recursive: true });
writeFileSync(join(web, ".keep"), "");
let started = Date.now();
const result = await Bun.build({
  entrypoints: ["src/web/index.html"],
  outdir: web,
  plugins: [tailwind],
  minify: true,
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
});
if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}
const webSize = result.outputs.reduce((n, o) => n + o.size, 0);
console.log(`✓ screens  (${(webSize / 1024 / 1024).toFixed(1)} MB, ${((Date.now() - started) / 1000).toFixed(1)}s)`);

// 2. The programs.
rmSync("dist", { recursive: true, force: true });
mkdirSync("dist/out", { recursive: true });
for (const t of targets) {
  started = Date.now();
  run([GO, "build", "-trimpath", "-ldflags", `-s -w -X main.version=${pkg.version}`, "-o", join("..", "dist", t.file), "."], {
    cwd: "server",
    env: { GOOS: t.goos, GOARCH: t.goarch, CGO_ENABLED: "0" },
  });
  const size = Bun.file(`dist/${t.file}`).size / 1024 / 1024;
  console.log(`✓ dist/${t.file}  (${size.toFixed(1)} MB, ${((Date.now() - started) / 1000).toFixed(1)}s)`);
}

// 3. The downloads for a release (what the install scripts fetch).
if (!currentOnly) {
  for (const t of targets) {
    const tmp = join("dist", "pkg", t.file);
    mkdirSync(tmp, { recursive: true });
    copyFileSync(`dist/${t.file}`, join(tmp, t.inner));
    if (t.goos === "windows") run(["zip", "-q", "-9", join("..", "..", "out", t.pack), t.inner], { cwd: tmp });
    else {
      chmodSync(join(tmp, t.inner), 0o755);
      run(["tar", "-czf", join("dist", "out", t.pack), "-C", tmp, t.inner]);
    }
    console.log(`✓ dist/out/${t.pack}  (${(Bun.file(`dist/out/${t.pack}`).size / 1024 / 1024).toFixed(1)} MB)`);
  }
  rmSync("dist/pkg", { recursive: true, force: true });

  // The form builder skill for claude.ai: the committed skill folder, zipped. Stops if it's out of date.
  run([process.execPath, "scripts/build-skill.ts", "--check"]);
  // claude.ai runs skills on Linux: the Mac and Windows programs stay out (same as build-skill.ts).
  run(["zip", "-qr", join("..", "..", "..", "dist", "out", "apricot-form-builder.zip"), "apricot-form-builder", "-x", "*.DS_Store", "-x", "*/bin/apricot-forms-darwin-*", "-x", "*/bin/apricot-forms-windows-*"], { cwd: "plugins/apricot-form-builder/skills" });
  console.log("✓ dist/out/apricot-form-builder.zip");
}
