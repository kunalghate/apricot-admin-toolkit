// Runs Go from the server folder, finding Go even when it is only installed in ~/.local/go.
//   bun scripts/go.ts test ./...
import { join } from "node:path";
import { homedir } from "node:os";
const GO = Bun.which("go") ?? join(homedir(), ".local", "go", "bin", process.platform === "win32" ? "go.exe" : "go");
const p = Bun.spawnSync([GO, ...process.argv.slice(2)], { cwd: join(import.meta.dir, "..", "server"), stdout: "inherit", stderr: "inherit" });
process.exit(p.exitCode ?? 1);
