import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

export interface Reply {
  status?: number;
  json?: unknown;
  text?: string;
  type?: string;
  stream?: AsyncIterable<unknown>;
}
export type Handler = (
  req: IncomingMessage,
  match: RegExpMatchArray,
  res: ServerResponse,
) => Promise<Reply | void> | Reply | void;
/** until is when it's worth asking again, if anyone knows. */
export class Refused extends Error {
  readonly status: number;
  readonly until?: number;
  constructor(status: number, message: string, until?: number) {
    super(message);
    this.status = status;
    this.until = until;
  }
}

export async function readBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of req) {
    size += (part as Buffer).length;
    if (size > limit) throw new Refused(413, "too big");
    parts.push(part as Buffer);
  }
  return Buffer.concat(parts);
}
export async function readJson<T>(req: IncomingMessage, limit = 64_000): Promise<T> {
  try {
    return JSON.parse((await readBody(req, limit)).toString("utf8")) as T;
  } catch (e) {
    if (e instanceof Refused) throw e;
    throw new Refused(400, "that wasn't JSON");
  }
}

/** A tiny router. Routes are "METHOD /path/regex". */
export function serve(name: string, port: number, routes: Record<string, Handler>): Promise<Server> {
  const table = Object.entries(routes).map(([k, handler]) => {
    const [method, path] = k.split(" ") as [string, string];
    return { method, re: new RegExp(`^${path}$`), handler };
  });
  const server = createServer(async (req, res) => {
    const path = (req.url ?? "/").split("?")[0]!;
    try {
      for (const r of table) {
        const match = req.method === r.method ? path.match(r.re) : null;
        if (!match) continue;
        const reply = await r.handler(req, match, res);
        if (!reply) return;
        if (reply.stream) {
          res.writeHead(reply.status ?? 200, {
            "content-type": "application/x-ndjson",
            "cache-control": "no-store",
            "x-accel-buffering": "no",
          });
          res.flushHeaders();
          for await (const item of reply.stream) {
            if (res.destroyed) break;
            res.write(JSON.stringify(item) + "\n");
          }
          res.end();
          return;
        }
        const body = reply.text ?? JSON.stringify(reply.json ?? {});
        res.writeHead(reply.status ?? 200, {
          "content-type": reply.type ?? (reply.text === undefined ? "application/json" : "text/plain; charset=utf-8"),
          "cache-control": "no-store",
        });
        res.end(body);
        return;
      }
      res.writeHead(404, { "content-type": "application/json" }).end('{"error":"nothing here"}');
    } catch (e) {
      const status = e instanceof Refused ? e.status : 500;
      // Never log what a visitor said: only where it went wrong.
      if (status === 500)
        console.error(
          `[${name}] ${req.method} ${path.replace(/[0-9a-f]{8,}/g, "…")}: ${(e as Error).name} ${(e as Error).message.slice(0, 200)}`,
        );
      // The rest of something too big is never read, so nothing else can come down the same line.
      if (!res.headersSent)
        res.writeHead(status, {
          "content-type": "application/json",
          ...(status === 413 ? { connection: "close" } : {}),
        });
      res.end(
        JSON.stringify({
          error: status === 500 ? "something broke here" : (e as Error).message,
          until: e instanceof Refused ? e.until : undefined,
        }),
      );
    }
  });
  // Every address, which is what Fly needs. On a laptop, LISTEN_ON=127.0.0.1 keeps it off the network you're on.
  return new Promise((resolve) => server.listen(port, process.env.LISTEN_ON ?? "0.0.0.0", () => resolve(server)));
}

/** A line of events that late listeners can read from the start. */
export class Feed<T> {
  readonly past: T[] = [];
  #waiting = new Set<() => void>();
  #closed = false;
  push(item: T): void {
    if (this.#closed) return;
    this.past.push(item);
    this.#wake();
  }
  close(): void {
    this.#closed = true;
    this.#wake();
  }
  get closed(): boolean {
    return this.#closed;
  }
  #wake() {
    for (const w of this.#waiting) w();
    this.#waiting.clear();
  }
  async *read(from = 0): AsyncGenerator<T> {
    for (let i = from; ; i++) {
      while (i >= this.past.length) {
        if (this.#closed) return;
        await new Promise<void>((r) => this.#waiting.add(r));
      }
      yield this.past[i]!;
    }
  }
}

/** Read a line-by-line JSON reply as it arrives. */
export async function* readLines<T>(res: Response): AsyncGenerator<T> {
  const decoder = new TextDecoder();
  let rest = "";
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    rest += decoder.decode(chunk, { stream: true });
    const lines = rest.split("\n");
    rest = lines.pop()!;
    for (const line of lines) if (line.trim()) yield JSON.parse(line) as T;
  }
  if (rest.trim()) yield JSON.parse(rest) as T;
}
