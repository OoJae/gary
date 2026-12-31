/** Gary's home folder: the bits of the original's life that every copy starts with. Only the mold may be given a new one. */
import { spawn } from "node:child_process";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { checkDay, forumPage, type Day } from "../../packages/shared/day.ts";

const LIFE = process.env.GARY_LIFE ?? "/home/sprite/gary-life",
  SHELL = new URL("./pages/mowers.html", import.meta.url);
export interface Saved {
  id: string;
  date: string;
}

export async function today(): Promise<Day | null> {
  try {
    return checkDay(JSON.parse(await readFile(`${LIFE}/day.json`, "utf8")));
  } catch {
    return null;
  }
}
/** The mold's own note of the last disk it saved. It's written after saving, so copies never carry it. */
export async function lastSaved(): Promise<Saved | null> {
  try {
    return JSON.parse(await readFile(`${LIFE}/saved.json`, "utf8")) as Saved;
  } catch {
    return null;
  }
}

function run(argv: string[]): Promise<string> {
  return new Promise((ok, no) => {
    const p = spawn(argv[0]!, argv.slice(1), { stdio: ["ignore", "pipe", "pipe"], timeout: 180_000 });
    let out = "",
      err = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.on("error", no);
    p.on("close", (c) => (c === 0 ? ok(out) : no(new Error(`${argv[0]} failed: ${(err || out).slice(-200)}`))));
  });
}
/**
 * The short name in what Fly prints after saving. Its newer version ends with {"id":"cp:<the disk>:v3","type":"checkpoint"},
 * and the older one says "ID: v3" in passing. Copies are asked for by the short name.
 */
export function savedAs(out: string): string | null {
  if (/"type"\s*:\s*"error"/.test(out)) return null;
  for (const line of out.trim().split("\n").reverse()) {
    try {
      const j = JSON.parse(line) as { type?: string; id?: unknown };
      if (j.type === "checkpoint" && typeof j.id === "string")
        return j.id.match(/^(?:cp:[^:]+:)?([\w.-]+)$/)?.[1] ?? null;
    } catch {
      /* not every line is JSON */
    }
  }
  return out.match(/\bID: ([\w.-]+)/)?.[1] ?? null;
}
/** Save this computer's disk, from inside. Answers the name it was saved under. */
async function save(comment: string): Promise<string> {
  const argv = process.env.SAVE_COMMAND
    ? process.env.SAVE_COMMAND.split(" ")
    : ["sprite-env", "checkpoints", "create", "--comment"];
  // Everything written so far has to be on the disk before it's copied.
  await run(["sync"]);
  // It prints a line of JSON per step, and ends cleanly even when a step failed.
  const out = await run([...argv, comment]),
    id = savedAs(out);
  if (!id) throw new Error(`the disk wasn't saved: ${out.slice(-160)}`);
  return id;
}
let busy: Promise<Saved> | null = null;
/** Put a new day on the desk, then save the disk so copies start from it. */
export function moveIn(d: Day): Promise<Saved> {
  return (busy ??= (async () => {
    const had = await today(),
      saved = await lastSaved();
    if (saved && had && saved.date === d.date && JSON.stringify(had) === JSON.stringify(d)) return saved;
    await mkdir(LIFE, { recursive: true });
    for (const [name, text] of [
      ["day.json", JSON.stringify(d)],
      ["mowers.html", forumPage(await readFile(SHELL, "utf8"), d)],
      ["sticky.txt", d.sticky],
    ] as const) {
      await writeFile(`${LIFE}/${name}.new`, text);
      await rename(`${LIFE}/${name}.new`, `${LIFE}/${name}`);
    }
    const now = { id: await save(`gary ${d.date}`), date: d.date };
    await writeFile(`${LIFE}/saved.json`, JSON.stringify(now));
    return now;
  })().finally(() => {
    busy = null;
  }));
}
