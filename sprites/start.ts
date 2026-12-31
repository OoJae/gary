/**
 * npm start: the whole thing on this computer, with a separate process standing in for each Sprite.
 * Ctrl-C stops all of it and throws away what it wrote.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { program, type Program } from "./local.ts";

const mind = process.env.MIND ?? (process.env.ANTHROPIC_API_KEY ? "" : "pretend");
const port = Number(process.env.PORT ?? 8090),
  home = await mkdtemp(join(tmpdir(), "gary-here-"));
const running: Program[] = [];
let leaving = false;
async function leave(code: number) {
  if (leaving) return;
  leaving = true;
  await Promise.all(running.map((p) => p.stop()));
  await rm(home, { recursive: true, force: true });
  process.exit(code);
}
for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => void leave(0));

try {
  const porter = await program("porter", { FLEET: "local", MIND: mind, PORTER_HOME: join(home, "porter") });
  running.push(porter);
  running.push(await program("web", { PORTER_URL: porter.base, WEB_HOME: join(home, "web") }, port));
  for (const p of running) {
    p.child.stderr!.pipe(process.stderr);
    p.child.once("exit", () => void leave(1));
  }
  console.log(`Gary's at http://localhost:${port}. Ctrl-C stops him.`);
  console.log(
    mind === "pretend"
      ? "He has a few simple rules in place of a mind, so his wife's choices are poor. The README says how to give him a real one."
      : `His mind: ${mind || "Claude, with your API key"}.`,
  );
} catch (e) {
  console.error(`It didn't start: ${(e as Error).message}`);
  await leave(1);
}
