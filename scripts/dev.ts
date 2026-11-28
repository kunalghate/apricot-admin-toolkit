// Development: bun run dev → http://localhost:4317
//  - Bun serves the screens with live reload.
//  - The Go server runs behind it on port 4318 and restarts when a .go file changes.
//  - Requests to /api are forwarded to the Go server.

import index from "../src/web/index.html";
import { watch } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import type { Subprocess } from "bun";

const PORT = Number(process.env.APRICOT_TOOLKIT_PORT) || 4317;
const API_PORT = PORT + 1;
const GO = Bun.which("go") ?? join(homedir(), ".local", "go", "bin", process.platform === "win32" ? "go.exe" : "go");
const BIN = join(import.meta.dir, "..", "server", process.platform === "win32" ? ".dev-toolkit.exe" : ".dev-toolkit");

let server: Subprocess | null = null;
let building = false;
let again = false;

async function restartGo() {
  if (building) {
    again = true;
    return;
  }
  building = true;
  const t = Date.now();
  const build = Bun.spawnSync([GO, "build", "-o", BIN, "."], { cwd: join(import.meta.dir, "..", "server"), stdout: "inherit", stderr: "inherit" });
  if (build.exitCode === 0) {
    if (server) {
      server.kill();
      await server.exited;
    }
    server = Bun.spawn([BIN, "--no-open"], {
      env: { ...process.env, APRICOT_TOOLKIT_PORT: String(API_PORT) },
      stdout: "inherit",
      stderr: "inherit",
    });
    console.log(`  Go server ready (${((Date.now() - t) / 1000).toFixed(1)}s)`);
  } else {
    console.log("  Go build failed. Fix the error and save again.");
  }
  building = false;
  if (again) {
    again = false;
    restartGo();
  }
}

await restartGo();

let timer: ReturnType<typeof setTimeout> | undefined;
watch(join(import.meta.dir, "..", "server"), { recursive: true }, (_event, file) => {
  if (!file || !file.endsWith(".go")) return;
  clearTimeout(timer);
  timer = setTimeout(restartGo, 300);
});

const DEV_HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`, `[::1]:${PORT}`]);

async function proxy(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const headers = new Headers(req.headers);
  // Same protection as the real server: only this page, on this computer, may call the API.
  // Check here, before Host and Origin are rewritten for the Go server.
  const host = headers.get("host") ?? "";
  const origin = headers.get("origin");
  if (!DEV_HOSTS.has(host)) return Response.json({ error: "Forbidden host" }, { status: 403 });
  if (req.method !== "GET" && (!origin || !DEV_HOSTS.has(origin.replace(/^http:\/\//, "")))) {
    return Response.json({ error: "Forbidden origin" }, { status: 403 });
  }
  headers.set("host", `localhost:${API_PORT}`);
  if (origin) headers.set("origin", `http://localhost:${API_PORT}`);
  try {
    return await fetch(`http://127.0.0.1:${API_PORT}${url.pathname}${url.search}`, {
      method: req.method,
      headers,
      body: req.method === "GET" || req.method === "HEAD" ? undefined : await req.arrayBuffer(),
      redirect: "manual",
    });
  } catch {
    return Response.json({ error: "The Go server is starting or has stopped. Check the terminal." }, { status: 503 });
  }
}

for (const hostname of ["127.0.0.1", "::1"]) {
  try {
    Bun.serve({
      hostname,
      port: PORT,
      idleTimeout: 255,
      routes: { "/": index },
      fetch: (req) => (new URL(req.url).pathname.startsWith("/api/") ? proxy(req) : new Response("Not found", { status: 404 })),
      development: { hmr: true, console: true },
    });
  } catch {}
}

console.log(`\n  Dev: http://localhost:${PORT}  (screens with live reload; Go server on ${API_PORT})\n`);

const stop = () => {
  server?.kill();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
