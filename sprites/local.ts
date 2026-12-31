/** Starts one of the programs on this computer, the way the README does. For `npm start` and the tests. */
import { spawn, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import { freePort } from "./porter/fleet.ts";

export interface Program {
  base: string;
  child: ChildProcess;
  /** Everything it has printed so far. */
  log: () => string;
  stop: () => Promise<void>;
}

/** Resolves once it's answering. Without a port it finds one, and finds another if somebody else gets there first. */
export async function program(
  which: "porter" | "web" | "gary" | "linda",
  env: Record<string, string>,
  port?: number,
): Promise<Program> {
  const main = fileURLToPath(new URL(`./${which}/main.ts`, import.meta.url));
  for (let go = 1; ; go++) {
    const at = port ?? (await freePort());
    const child = spawn(process.execPath, [main], {
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, NODE_NO_WARNINGS: "1", LISTEN_ON: "127.0.0.1", ...env, PORT: String(at) },
    });
    let log = "";
    const gone = new Promise<false>((r) => child.once("exit", () => r(false)));
    const ready = new Promise<true>((r) => {
      for (const from of [child.stdout, child.stderr])
        from.on("data", (d) => {
          log += d;
          if (/^\[(web\] open|porter\] on duty|gary\] \S+ is |linda\] \S+ is )/m.test(log)) r(true);
        });
    });
    if (await Promise.race([ready, gone]))
      return {
        base: `http://127.0.0.1:${at}`,
        child,
        log: () => log,
        stop: async () => {
          child.kill("SIGTERM");
          await gone;
        },
      };
    if (port || go >= 3)
      throw new Error(
        /EADDRINUSE/.test(log)
          ? `something else is using port ${at}`
          : `${which} stopped before it was ready: ${log.slice(-600)}`,
      );
  }
}
