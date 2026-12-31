/** Talks to the Sprites API as whoever is signed in to the `sprite` command. No token is read, printed or stored here. */
import { spawn } from "node:child_process";
import { writeFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const ORG = process.env.GARY_ORG ?? "";
export const DRY = process.argv.includes("--dry");
export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, text: string) {
    super(`${status}: ${text.slice(0, 400)}`);
    this.status = status;
  }
}

function run(cmd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    let out = "",
      err = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.on("error", reject);
    p.on("close", (c) => (c === 0 ? resolve(out) : reject(new Error(`${cmd} failed: ${(err || out).slice(-400)}`))));
  });
}

/** One API call. A Sprite that's busy waking, sleeping or saving turns everything away for a moment without starting it, so that's worth another go. */
export async function api<T = any>(method: string, path: string, body?: unknown | { file: string }): Promise<T> {
  for (let go = 0; ; go++) {
    try {
      return await once<T>(method, path, body);
    } catch (e) {
      if (go >= 6 || !(e instanceof ApiError && e.status === 409 && /operation_in_progress/.test(e.message))) throw e;
      await new Promise((r) => setTimeout(r, 1500 * (go + 1)));
    }
  }
}
/** Answers the JSON, or the last line of a stream of JSON lines. */
async function once<T>(method: string, path: string, body?: unknown | { file: string }): Promise<T> {
  if (!ORG) throw new Error("say which organization: GARY_ORG=...");
  // A preview calls nothing at all, and shows what a first run would do.
  if (DRY && method === "GET") throw new ApiError(404, "preview");
  if (DRY) {
    console.log(
      `  would ${method} ${path} ${body && !(body as { file?: string }).file ? JSON.stringify(body).slice(0, 300) : ""}`,
    );
    return {} as T;
  }
  const file = (body as { file?: string } | undefined)?.file,
    args = [
      "api",
      "-o",
      ORG,
      `/v1${path}`,
      "--",
      "-sS",
      "-X",
      method,
      "-H",
      "Sprites-Api-Version: 2026-12-01",
      "-w",
      "\n%{http_code}",
    ];
  let dir = "";
  if (file) args.push("-H", "Content-Type: application/octet-stream", "--data-binary", `@${file}`);
  // Through a file, so nothing long or private shows up in the process list.
  else if (body !== undefined) {
    dir = await mkdtemp(join(tmpdir(), "gary-api-"));
    await writeFile(join(dir, "b"), JSON.stringify(body));
    args.push("-H", "Content-Type: application/json", "-d", `@${join(dir, "b")}`);
  }
  const text = (await run("sprite", args).finally(() => (dir ? rm(dir, { recursive: true }) : undefined))).trimEnd(),
    cut = text.lastIndexOf("\n");
  const status = Number(text.slice(cut + 1)),
    said = text.slice(0, Math.max(0, cut)).trim();
  if (!(status >= 200 && status < 300)) throw new ApiError(status, said);
  if (!said) return {} as T;
  try {
    return JSON.parse(said) as T;
  } catch {
    /* a stream */
  }
  const last = JSON.parse(said.slice(said.lastIndexOf("\n") + 1));
  if (last.type === "error") throw new ApiError(last.status ?? 500, JSON.stringify(last));
  return last as T;
}
const missing = (e: unknown) => {
  if (e instanceof ApiError && e.status === 404) return null;
  throw e;
};

/** Take away a permission or a timetable. Never a Sprite: this refuses anything else. */
export async function remove(path: string) {
  if (!/^\/(service-grants\/[\w-]+|sprites\/[\w-]+\/automations)\/[\w-]+$/.test(path))
    throw new Error(`won't remove ${path}`);
  await api("DELETE", path).catch(missing);
}

export interface Sprite {
  name: string;
  status: string;
  labels?: string[];
  url?: string;
}
export const find = (name: string) => api<Sprite>("GET", `/sprites/${name}`).catch(missing);
export async function copies(): Promise<string[]> {
  if (DRY) return [];
  return ((await api<{ sprites: Sprite[] }>("GET", "/sprites?prefix=take-&max_results=500")).sprites ?? []).map(
    (s) => s.name,
  );
}

/** Run something on a Sprite and give back what it printed. */
export async function exec(name: string, command: string, timeoutMs = 600_000): Promise<string> {
  const r = await api<{ exit_status?: number; stdout?: string; stderr?: string }>("POST", `/sprites/${name}/exec`, {
    command,
    timeout_ms: timeoutMs,
    stream: false,
  });
  if (DRY) return "";
  if (r.exit_status !== 0) throw new Error(`on ${name}: ${(r.stderr || r.stdout || "it failed quietly").slice(-600)}`);
  return r.stdout ?? "";
}
let sending: Promise<unknown> = Promise.resolve();
/** Sends a file. One at a time, so a slow connection isn't split six ways, and again if it's dropped: the same file twice does no harm. */
export function put(name: string, path: string, file: string) {
  const send = async () => {
    for (let go = 1; ; go++) {
      try {
        return await api("PUT", `/sprites/${name}/fs/write?path=${encodeURIComponent(path)}`, { file });
      } catch (e) {
        if (go >= 5 || (e instanceof ApiError && e.status < 500 && e.status !== 408)) throw e;
        console.log(`  sending to ${name} again: ${(e as Error).message.trim().split("\n").at(-1)}`);
        await new Promise((r) => setTimeout(r, 2000 * go));
      }
    }
  };
  return (sending = sending.then(send, send));
}
export const policy = async (name: string, rules: unknown[]) => {
  const now = await api<{ rules?: unknown[] }>("GET", `/sprites/${name}/policy/network`).catch(missing);
  if (JSON.stringify(now?.rules ?? []) !== JSON.stringify(rules))
    await api("POST", `/sprites/${name}/policy/network`, { rules });
};
export async function grant(id: string, service: string, from: string, to: string, why: string) {
  const body = {
    id,
    service_name: service,
    source: { labels_all: [from] },
    target: { labels_all: [to] },
    description: why,
  };
  if (await api("GET", `/service-grants/${service}/${id}`).catch(missing))
    await api("PATCH", `/service-grants/${service}/${id}`, body);
  else await api("POST", "/service-grants", body);
}
