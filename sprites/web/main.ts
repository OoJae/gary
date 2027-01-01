/**
 * The public page. It has no keys and no power: it can ask the porter for a visit and look at a screen.
 * With OFFICE=on it's your own copy of the page, on a computer only you can open, and it keeps your takes.
 */
import { createHash, randomBytes } from "node:crypto";
import { appendFile, mkdir, readFile, readdir, rename, writeFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import type { IncomingMessage, ServerResponse } from "node:http";
import { brotliCompressSync, constants as Z } from "node:zlib";
import { WebSocket, WebSocketServer } from "ws";
import { LIMITS } from "../../packages/shared/limits.ts";
import { checkPublished, type Published } from "../../packages/shared/takes.ts";
import { connector } from "../common/gateway.ts";
import { Refused, readBody, readJson, readLines, serve } from "../common/server.ts";
import { Box } from "../office/box.ts";
import { Office } from "../office/office.ts";
import { Listening, type Item } from "./listening.ts";

const PORTER = process.env.PORTER_URL ?? "http://porter--porter.sprite.internal";
const SITE = new URL("../../web/", import.meta.url);
const HOME = process.env.WEB_HOME ?? "/home/sprite/web";
await mkdir(HOME, { recursive: true });
/** Whether Gary can hear and speak. Off until Deepgram is connected. */
const VOICE = process.env.VOICE === "on";
/** The public address. Your own copy of the page needs it too, for the pictures you share. */
const PUBLIC = process.env.PUBLIC_URL?.replace(/\/$/, "") || null;
/** Changes daily and is never written down, so visitors can be counted but not followed. */
let salt = randomBytes(16),
  saltDay = new Date().getUTCDate();
/** Whose private link this is, or null. A file of "name key" lines: node deploy/build.ts judges */
async function judgeOf(key: string): Promise<string | null> {
  if (key.length < 8) return null;
  for (const l of (await readFile(`${HOME}/judge-links`, "utf8").catch(() => "")).split("\n")) {
    const [name, k] = l.trim().split(" ");
    if (name && k === key) return name;
  }
  return null;
}

const TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  json: "application/json",
  svg: "image/svg+xml",
  woff2: "font/woff2",
  png: "image/png",
  mp3: "audio/mpeg",
  webm: "video/webm",
  jpg: "image/jpeg",
};
const files = new Map<string, { body: Buffer; type: string; small?: Buffer; tag?: string }>();
async function shelve(from: URL, at: string, only?: string) {
  for (const name of only ? [only] : await readdir(from, { recursive: true })) {
    const ext = name.split(".").pop()!;
    // Browsers can't read types, so they're taken out here. There's no build step.
    if (ext === "ts")
      files.set(at + name, {
        body: Buffer.from(stripTypeScriptTypes(await readFile(new URL(name, from), "utf8"))),
        type: TYPES.js!,
      });
    else if (TYPES[ext]) files.set(at + name, { body: await readFile(new URL(name, from)), type: TYPES[ext]! });
  }
}
await shelve(SITE, "/");
// What the page shares with the servers. The rest it only takes types from, and those are gone by now.
for (const shared of ["takes.ts", "strip.ts"])
  await shelve(new URL("../../packages/shared/", import.meta.url), "/packages/shared/", shared);
const NOVNC = new URL("../../node_modules/@novnc/novnc/", import.meta.url);
for (const part of ["core/", "vendor/"]) await shelve(new URL(part, NOVNC), `/screen-viewer/${part}`);
const FONTS = {
  "patrick-hand.woff2": "@fontsource/patrick-hand/files/patrick-hand-latin-400-normal.woff2",
  "overpass.woff2": "@fontsource-variable/overpass/files/overpass-latin-wght-normal.woff2",
  "overpass-mono.woff2": "@fontsource/overpass-mono/files/overpass-mono-latin-600-normal.woff2",
};
for (const [name, path] of Object.entries(FONTS))
  files.set(`/fonts/${name}`, {
    body: await readFile(new URL(`../../node_modules/${path}`, import.meta.url)),
    type: TYPES.woff2!,
  });

// Pages name every script they'll need, so the browser asks for them all at once instead of finding them one inside another.
const needs = (path: string, seen = new Set<string>()): Set<string> => {
  if (!seen.has(path)) {
    seen.add(path);
    for (const [, to] of (files.get(path)?.body.toString() ?? "").matchAll(/^import\s[^;]*?from\s*"([./][^"]+)"/gm))
      needs(new URL(to!, `http://x${path}`).pathname, seen);
  }
  return seen;
};
/** The few words of script inside a page are allowed by their fingerprint, and no others are. */
const inline = new Set<string>();
for (const f of files.values())
  if (f.type === TYPES.html) {
    const html = f.body.toString(),
      [, main] = html.match(/<script type="module" src="([^"]+)"/) ?? [];
    if (main)
      f.body = Buffer.from(
        html.replace(
          "</head>",
          `${[...needs(main)].map((m) => `<link rel="modulepreload" href="${m}">`).join("\n")}\n</head>`,
        ),
      );
    for (const [, code] of html.matchAll(/<script>([^]*?)<\/script>/g))
      inline.add(`'sha256-${createHash("sha256").update(code!).digest("base64")}'`);
  }
for (const f of files.values()) {
  f.tag = `W/"${createHash("sha256").update(f.body).digest("base64url").slice(0, 16)}"`;
  if (/^text|json|svg/.test(f.type)) f.small = brotliCompressSync(f.body, { params: { [Z.BROTLI_PARAM_QUALITY]: 9 } });
}

/** Null for a file that isn't there, or that a crash cut short. Nothing kept here is worth staying shut for. */
const parsed = <T>(text: string): T | null => {
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
};
/** First guesses in the front-page game: which round, which person. Never who guessed. */
const rounds = new Map(
  (
    JSON.parse(files.get("/game.json")?.body.toString() ?? "[]") as Array<{ id: string; people: Array<{ id: string }> }>
  ).map((r) => [r.id, new Set(r.people.map((p) => p.id))]),
);
const guesses = new Map<string, Map<string, number>>();
const guessed = new Set<string>();
let guessDay = "";
const count = (round: string, pick: string) => {
  const m = guesses.get(round) ?? new Map<string, number>();
  guesses.set(round, m);
  m.set(pick, (m.get(pick) ?? 0) + 1);
};
for (const l of (await readFile(`${HOME}/guesses.jsonl`, "utf8").catch(() => "")).split("\n").filter(Boolean)) {
  const g = parsed<{ round: string; pick: string }>(l);
  if (g) count(g.round, g.pick);
}

/** What the office has published. Kept on disk, so the front page never needs the office to be awake. */
let published: Published = checkPublished(parsed(await readFile(`${HOME}/published.json`, "utf8").catch(() => ""))) ?? {
  count: 0,
  since: "",
  takes: [],
};
const office =
  process.env.OFFICE !== "on"
    ? null
    : await new Office({
        home: HOME,
        porter,
        counter: process.env.COUNTER_URL ?? null,
        ownPage,
        box: async () => {
          const at = process.env.BOX_URL ?? (await connector("box"));
          return at ? new Box(at) : null;
        },
      }).open();

/** The listening test. Shut unless there's a link for it, and never in the office. */
const listening = office
  ? null
  : await new Listening({
      file: `${HOME}/listeners.json`,
      ownPage,
      whereFrom: (req, res) => visitorOf(req, res).address,
      // A file, so the test can be opened and shut without restarting anything: node deploy/build.ts listen
      key: async () => (await readFile(`${HOME}/listen-key`, "utf8").catch(() => "")).trim() || null,
      items: JSON.parse(await readFile(new URL("./listening.json", import.meta.url), "utf8")) as Item[],
      hear: async (audio, type) => {
        const r = await porter("/words", {
            method: "POST",
            headers: { "content-type": type },
            body: new Uint8Array(audio),
            signal: AbortSignal.timeout(30_000),
          }),
          b = (await r.json()) as { text?: string; error?: string };
        if (!r.ok)
          throw new Refused(
            503,
            r.status === 503 && b.error ? b.error : "We couldn't turn that into words. Type it instead.",
          );
        return b.text ?? "";
      },
    }).open();

const HEADERS = {
  "content-security-policy": `default-src 'self'; script-src 'self' ${[...inline].join(" ")}; img-src 'self' data: blob:; media-src 'self' data: blob:; connect-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`,
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "permissions-policy": "microphone=(self), camera=(), geolocation=()",
};

/** One person, by their cookie, and where they are. Offices and phone companies put a lot of people behind one address. */
function visitorOf(req: IncomingMessage, res: ServerResponse): { visitor: string; address: string } {
  if (new Date().getUTCDate() !== saltDay) {
    salt = randomBytes(16);
    saltDay = new Date().getUTCDate();
  }
  let cookie = req.headers.cookie?.match(/(?:^|; )g=([\w-]{16,32})/)?.[1];
  if (!cookie) {
    cookie = randomBytes(12).toString("base64url");
    res.setHeader(
      "set-cookie",
      `g=${cookie}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400${req.headers["x-forwarded-proto"] === "https" ? "; Secure" : ""}`,
    );
  }
  // Fly writes the first of these itself. A visitor can write the second.
  const from = String(req.headers["fly-client-ip"] ?? req.headers["x-forwarded-for"] ?? req.socket.remoteAddress ?? "")
    .split(",")[0]!
    .trim();
  const hash = (what: string) => createHash("sha256").update(salt).update(what).digest("hex").slice(0, 32);
  // Someone who clears their cookie is a new visitor, but still at the same address.
  return { visitor: hash(cookie), address: hash(from || cookie) };
}
async function porter(path: string, init: RequestInit = {}): Promise<Response> {
  try {
    return await fetch(`${PORTER}${path}`, { ...init, signal: init.signal ?? AbortSignal.timeout(20_000) });
  } catch {
    throw new Refused(503, "The porter isn't answering. Try again in a moment.");
  }
}
const pass = async (r: Response) => ({ status: r.status, json: await r.json() });
/** Only this site's own page may ask for things. */
function ownPage(req: IncomingMessage) {
  const o = req.headers.origin;
  if (o && (!URL.canParse(o) || new URL(o).host !== (req.headers["x-forwarded-host"] ?? req.headers.host)))
    throw new Refused(403, "not from there");
}

/** Where the visitor thinks they are. Anything odd in it is left out, because it goes into the page. */
const addressOf = (req: IncomingMessage) => {
  const host = String(req.headers["x-forwarded-host"] ?? req.headers.host ?? "");
  return /^[\w.-]+(:\d+)?$/.test(host)
    ? `${req.headers["x-forwarded-proto"] === "https" ? "https" : "http"}://${host}`
    : "";
};
function file(req: IncomingMessage, _m: RegExpMatchArray, res: ServerResponse, page?: string) {
  let path = page ?? (req.url ?? "/").split("?")[0]!;
  try {
    path = decodeURIComponent(path);
  } catch {
    throw new Refused(404, "nothing here");
  }
  const f = files.get(path === "/" ? "/index.html" : path);
  if (!f) throw new Refused(404, "nothing here");
  const page_ = f.type === TYPES.html,
    how = {
      "content-type": f.type,
      "cache-control": /\.(woff2|mp3|jpg|png)$|^\/screen-viewer\//.test(path) ? "public, max-age=86400" : "no-cache",
      ...(f.tag && !page_ ? { etag: f.tag } : {}),
      ...HEADERS,
    };
  if (!page_ && f.tag && req.headers["if-none-match"] === f.tag) return void res.writeHead(304, how).end();
  // Link previews need a whole address for the picture.
  const whole = page_ ? Buffer.from(f.body.toString().replaceAll("{{SITE}}", PUBLIC ?? addressOf(req))) : f.body,
    takes = String(req.headers["accept-encoding"] ?? "");
  // Text goes a lot faster folded up, and on a bad line that's the difference between a page and a page whose buttons work.
  const small = !/\bbr\b/.test(takes)
      ? null
      : page_
        ? brotliCompressSync(whole, { params: { [Z.BROTLI_PARAM_QUALITY]: 5 } })
        : f.small,
    body = small ?? whole;
  res.writeHead(200, {
    ...how,
    "content-length": body.length,
    ...(small ? { "content-encoding": "br" } : {}),
    vary: "accept-encoding",
  });
  res.end(body);
}

const server = await serve("web", Number(process.env.PORT ?? 8080), {
  "GET /healthz": async () => {
    const there = await porter("/status")
      .then((r) => r.ok)
      .catch(() => false);
    return { status: there ? 200 : 503, json: { ok: true, porter: there } };
  },
  "GET /api/status": async () => {
    const s = (await (await porter("/status")).json()) as {
      working: number;
      queued: number;
      off?: boolean;
      searchWorks?: boolean;
      full?: number | null;
      search?: string;
      days?: unknown[];
      once?: unknown;
    };
    return {
      json: {
        office: !!office,
        voice: VOICE,
        site: PUBLIC,
        search: s.search ?? "words",
        searchWorks: s.searchWorks ?? true,
        busy: s.working >= LIMITS.atOnce,
        queued: s.queued,
        off: !!s.off,
        full: s.full ?? null,
        days: s.days ?? [],
        once: s.once ?? null,
        limits: LIMITS,
      },
    };
  },
  "POST /api/guess": async (req, _m, res) => {
    ownPage(req);
    const g = await readJson<{ round?: string; pick?: string } | null>(req, 500),
      round = String(g?.round),
      pick = String(g?.pick);
    if (!rounds.has(round) || (pick !== "nobody" && !rounds.get(round)!.has(pick)))
      throw new Refused(400, "no such round");
    const day = new Date().toISOString().slice(0, 10);
    if (day !== guessDay) {
      guessDay = day;
      guessed.clear();
    }
    const once = `${visitorOf(req, res).address}:${round}`;
    if (!guessed.has(once)) {
      guessed.add(once);
      count(round, pick);
      await appendFile(`${HOME}/guesses.jsonl`, JSON.stringify({ round, pick, day }) + "\n");
    }
    return { json: Object.fromEntries(guesses.get(round) ?? []) };
  },
  "POST /api/visit": async (req, _m, res) => {
    ownPage(req);
    const judge = office ? null : await judgeOf(String(req.headers["x-invite"] ?? ""));
    const opened = await pass(
      await porter("/visits", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...visitorOf(req, res),
          ...(judge ? { visitor: `judge-${judge}` } : {}),
          lane: office ? "owner" : judge ? "judge" : "public",
        }),
      }),
    );
    if (office && opened.status === 201)
      void office
        .follow((opened.json as { id: string }).id)
        .catch((e) => console.error(`[office] lost a visit: ${(e as Error).message.slice(0, 160)}`));
    return opened;
  },
  "GET /api/takes": () => ({ json: published }),
  ...office?.routes,
  ...listening?.routes,
  ...(office
    ? {}
    : {
        "GET /listen": (req: IncomingMessage, m: RegExpMatchArray, res: ServerResponse) =>
          file(req, m, res, "/listen.html"),
      }),
  "POST /api/visit/([0-9a-f]{16})/(need|pitch|fresh|here|leave)": async (req, m) => {
    ownPage(req);
    // Your own office may send a longer memo from your phone.
    const body = await readBody(req, office ? 4_000_000 : LIMITS.pitchBytes);
    return pass(
      await porter(`/visits/${m[1]}/${m[2]}`, {
        method: "POST",
        headers: { "content-type": String(req.headers["content-type"] ?? "application/json").slice(0, 80) },
        ...(body.length ? { body: new Uint8Array(body) } : {}),
      }),
    );
  },
  "GET /api/visit/([0-9a-f]{16})/events": async (req, m, res) => {
    // A page that lost its connection carries on from where it was.
    const last = req.headers["last-event-id"];
    let from =
      last === undefined ? Number(new URL(req.url!, "http://x").searchParams.get("from") ?? 0) : Number(last) + 1;
    const stop = new AbortController();
    res.on("close", () => stop.abort());
    const r = await porter(`/visits/${m[1]}/events?from=${from}`, { signal: stop.signal });
    if (!r.ok) return pass(r);
    res.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-store",
      "x-accel-buffering": "no",
      ...HEADERS,
    });
    res.flushHeaders();
    // The page listens for these. When they stop, its line has died without saying so, and it opens another.
    const beat = setInterval(() => res.write("event: beat\ndata: {}\n\n"), 5000);
    try {
      for await (const e of readLines(r)) res.write(`id: ${from++}\ndata: ${JSON.stringify(e)}\n\n`);
      res.write("event: over\ndata: {}\n\n");
    } catch {
      /* they left */
    } finally {
      clearInterval(beat);
      res.end();
    }
  },
  "GET /.*": file,
  // Link previews and uptime checks often ask for the headers alone.
  "HEAD /.*": file,
});

// Nobody needs a minute to send ten seconds of sound. The office takes long memos from a phone, so it waits as long as it likes.
if (!office) server.requestTimeout = 60_000;

// A second door that only the office may knock on. The public address doesn't lead here.
if (!office && process.env.COUNTER_PORT)
  await serve("counter", Number(process.env.COUNTER_PORT), {
    "PUT /published": async (req) => {
      const p = checkPublished(await readJson(req, 1_000_000));
      if (!p) throw new Refused(400, "that isn't a list of takes");
      published = p;
      const next = `${HOME}/published.json.${randomBytes(4).toString("hex")}`;
      await writeFile(next, JSON.stringify(p));
      await rename(next, `${HOME}/published.json`);
      return { json: { ok: true } };
    },
  });

/** Passes a copy's screen to the one visitor whose copy it is. The copy itself ignores keys and clicks. */
const viewers = new WebSocketServer({
  noServer: true,
  maxPayload: 100_000,
  handleProtocols: (p) => (p.has("binary") ? "binary" : false),
});
server.on("upgrade", async (req, socket, head) => {
  const no = (status: string) => {
    socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`);
  };
  socket.on("error", () => socket.destroy());
  const m = (req.url ?? "").match(/^\/api\/visit\/([0-9a-f]{16})\/screen\/(gary|linda)$/);
  if (!m) return no("404 Not Found");
  try {
    ownPage(req);
    const r = await porter(`/visits/${m[1]}/screens`);
    if (!r.ok) return no("404 Not Found");
    const url = ((await r.json()) as Record<string, string | null>)[m[2]!];
    if (!url) return no("404 Not Found");
    const screen = new WebSocket(url, ["binary"], { handshakeTimeout: 8000, perMessageDeflate: false });
    // However it ends, even if they're turned away below, his screen is let go of too.
    socket.once("close", () => screen.close());
    // The screen speaks first, sometimes in the same breath as opening. Listen before waiting, or its greeting is lost.
    const early: Buffer[] = [];
    const hold = (d: Buffer) => early.push(d);
    screen.on("message", hold);
    await new Promise<void>((ok, bad) => {
      screen.once("open", ok);
      screen.once("error", bad);
    });
    if (socket.destroyed) return screen.close();
    viewers.handleUpgrade(req, socket, head, (ws) => {
      screen.off("message", hold);
      for (const d of early) ws.send(d);
      screen.on("message", (d: Buffer) => {
        if (ws.readyState === ws.OPEN) {
          ws.send(d);
          if (ws.bufferedAmount > 6_000_000) ws.close(1013, "too slow");
        }
      });
      ws.on("message", (d: Buffer) => {
        if (screen.readyState === screen.OPEN) screen.send(d);
      });
      for (const [a, b] of [
        [ws, screen],
        [screen, ws],
      ] as const) {
        a.on("close", () => b.close());
        a.on("error", () => b.close());
      }
    });
  } catch {
    no("502 Bad Gateway");
  }
});
console.log("[web] open");
