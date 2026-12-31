/** Making and destroying computers. The real one uses lifecycle grants: no token anywhere. */
import { request } from "node:http";
import { spawn, type ChildProcess } from "node:child_process";
import { appendFile, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { COPY_PREFIX } from "../common/self.ts";

export type Who = "gary" | "linda";
export interface Copy {
  name: string;
  who: Who;
  url: string;
  screen: string | null;
  copiedAt: string;
  tookMs: number;
  /** Set if it was copied early: how long it had been waiting when it was asked for. */
  waitedMs?: number;
}
export interface Fleet {
  /** From the newest saved disk, or from the one named. */
  copy(who: Who, name: string, saved?: string): Promise<Copy>;
  /** Safe to call twice. Refuses anything that isn't a copy. */
  destroy(name: string): Promise<void>;
  /** Copies this fleet made and hasn't yet seen gone, with when they were made. */
  living(): Promise<Array<{ name: string; madeAt: number }>>;
}

function mustBeCopy(name: string) {
  if (!name.startsWith(COPY_PREFIX) || !/^[a-z0-9-]{8,60}$/.test(name))
    throw new Error(`the porter only touches copies, not ${name}`);
}

/** With a name, only that copy counts: on a laptop, another one may have got the port first. */
export async function untilReady(url: string, ms: number, name?: string): Promise<void> {
  const stop = Date.now() + ms;
  for (;;) {
    try {
      const r = await fetch(`${url}/health`, {
        signal: AbortSignal.timeout(Math.max(500, stop - Date.now())),
        ...(name ? { headers: { connection: "close" } } : {}),
      });
      const h = r.ok ? ((await r.json()) as { role: string; name: string }) : null;
      if (h?.role === "copy" && (!name || h.name === name)) return;
    } catch {
      /* still starting */
    }
    if (Date.now() > stop) throw new Error("the copy never woke up");
    await new Promise((r) => setTimeout(r, 120));
  }
}

export interface SpriteFleetOptions {
  molds: Record<Who, string>;
  checkpoint: () => Promise<Record<Who, string>>;
  journal: string;
  socket?: string;
}

export class SpriteFleet implements Fleet {
  readonly #o: SpriteFleetOptions;
  constructor(o: SpriteFleetOptions) {
    this.#o = o;
  }

  #control(sprite: string, action: "fork" | "destroy", body: unknown): Promise<string> {
    return new Promise((resolve, reject) => {
      const payload = JSON.stringify(body ?? {});
      const req = request(
        {
          socketPath: this.#o.socket ?? "/.sprite/api.sock",
          method: "POST",
          path: `/v1/sprites/${sprite}/control/${action}`,
          headers: { "content-type": "application/json", "content-length": Buffer.byteLength(payload), host: "sprite" },
          timeout: 30_000,
        },
        (res) => {
          let text = "";
          res.setEncoding("utf8");
          res.on("data", (d) => (text += d));
          res.on("end", () => {
            // These answer 200 and put the failure in the last line of the stream.
            const failed = text
              .trim()
              .split("\n")
              .some((l) => {
                try {
                  return (JSON.parse(l) as { type?: string }).type === "error";
                } catch {
                  return false;
                }
              });
            (res.statusCode ?? 500) < 300 && !failed
              ? resolve(text)
              : reject(
                  Object.assign(new Error(`${action} answered ${res.statusCode}: ${text.slice(-200)}`), {
                    status: res.statusCode,
                  }),
                );
          });
        },
      );
      req.on("error", reject);
      req.on("timeout", () => req.destroy(new Error(`${action} took too long`)));
      req.end(payload);
    });
  }

  async copy(who: Who, name: string, saved?: string): Promise<Copy> {
    mustBeCopy(name);
    const started = Date.now();
    // Write it down before making it, so a crash can't lose one.
    await appendFile(this.#o.journal, `+ ${name} ${started}\n`);
    const id = saved ?? (await this.#o.checkpoint())[who];
    for (let attempt = 0; ; attempt++) {
      try {
        await this.#control(this.#o.molds[who], "fork", { id, new_sprite_name: name });
        break;
      } catch (e) {
        if (attempt >= 3 || ![409, 429].includes((e as { status?: number }).status ?? 0)) throw e;
        await new Promise((r) => setTimeout(r, 400 * 2 ** attempt));
      }
    }
    const url = `http://${who}--${name}.sprite.internal`;
    await untilReady(url, 25_000);
    return {
      name,
      who,
      url,
      screen: `ws://screen--${name}.sprite.internal/`,
      copiedAt: new Date(started).toISOString(),
      tookMs: Date.now() - started,
    };
  }

  async destroy(name: string): Promise<void> {
    mustBeCopy(name);
    try {
      await this.#control(name, "destroy", {});
    } catch (e) {
      if ((e as { status?: number }).status !== 404) throw e;
    }
    await appendFile(this.#o.journal, `- ${name}\n`);
  }

  async living() {
    const text = await readFile(this.#o.journal, "utf8").catch(() => "");
    const alive = new Map<string, number>();
    for (const line of text.split("\n")) {
      const [sign, name, at] = line.split(" ");
      if (sign === "+" && name) alive.set(name, Number(at));
      else if (sign === "-" && name) alive.delete(name);
    }
    // Keep the journal short.
    if (text.length > 200_000) await writeFile(this.#o.journal, [...alive].map(([n, at]) => `+ ${n} ${at}\n`).join(""));
    return [...alive].map(([name, madeAt]) => ({ name, madeAt }));
  }
}

export const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const s = createServer();
    s.on("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => resolve(p));
    });
  });

/** Whatever happens to this program, its Garys go with it. Stopped while one was starting, it used to leave him running. */
const children = new Set<ChildProcess>();
process.on("exit", () => {
  for (const c of children) c.kill("SIGKILL");
});

/** The same thing on a laptop: every "computer" is a separate process with its own folder. For development and tests. */
export class LocalFleet implements Fleet {
  readonly #alive = new Map<string, { child: ChildProcess; madeAt: number }>();
  readonly #env: Record<string, string>;
  readonly #home: string;
  constructor(home: string, env: Record<string, string> = {}) {
    this.#home = home;
    this.#env = env;
  }

  async copy(who: Who, name: string): Promise<Copy> {
    mustBeCopy(name);
    const started = Date.now(),
      main = fileURLToPath(new URL(`../${who}/main.ts`, import.meta.url));
    let url = "";
    // Another program can take the port between finding it free and using it. Then this one stops at once, and gets a different port.
    for (let go = 1; !url; go++) {
      const port = await freePort(),
        at = `http://127.0.0.1:${port}`;
      const child = spawn(process.execPath, [main], {
        stdio: ["ignore", "ignore", "inherit"],
        env: {
          ...process.env,
          ...this.#env,
          HOME_PORT: "",
          LISTEN_ON: "127.0.0.1",
          ...(process.env.GATEWAY_LIST ? {} : { NO_CONNECTORS: "1" }),
          SPRITE_NAME: name,
          PORT: String(port),
          GARY_HOME: `${this.#home}/${name}`,
          LINDA_HOME: `${this.#home}/${name}`,
        },
      });
      this.#alive.set(name, { child, madeAt: started });
      children.add(child);
      const stopped = new Promise<false>((r) =>
        child.once("exit", () => {
          this.#alive.delete(name);
          children.delete(child);
          r(false);
        }),
      );
      if (await Promise.race([untilReady(at, 15_000, name).then(() => true), stopped])) url = at;
      else if (go >= 3 || child.signalCode) throw new Error("the copy stopped before it was ready");
    }
    // A screen from somewhere else can stand in, to try the viewer.
    return {
      name,
      who,
      url,
      screen: (who === "gary" && process.env.LOCAL_SCREEN) || null,
      copiedAt: new Date(started).toISOString(),
      tookMs: Date.now() - started,
    };
  }
  async destroy(name: string) {
    mustBeCopy(name);
    const it = this.#alive.get(name);
    if (it)
      await new Promise<void>((r) => {
        it.child.once("exit", () => r());
        it.child.kill("SIGKILL");
      });
    // His notebook was in there. On Fly it goes with the computer.
    await rm(`${this.#home}/${name}`, { recursive: true, force: true });
  }
  async living() {
    return [...this.#alive].map(([name, { madeAt }]) => ({ name, madeAt }));
  }
}
