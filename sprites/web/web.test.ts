import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer, get, type IncomingHttpHeaders } from "node:http";
import { brotliDecompressSync } from "node:zlib";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WebSocket, WebSocketServer } from "ws";
import { program } from "../local.ts";

const VISIT = "0123456789abcdef";
/** A porter and a screen that greets the moment it's opened, like a real one. */
async function setup() {
  const screen = new WebSocketServer({ port: 0, host: "127.0.0.1", handleProtocols: () => "binary" }),
    heard: string[] = [];
  screen.on("connection", (ws) => {
    ws.send(Buffer.from("RFB 003.008\n"));
    ws.on("message", (d) => {
      heard.push(d.toString());
      ws.send(d);
    });
  });
  await new Promise((r) => screen.once("listening", r));
  const asked: Array<{ path: string; body: string }> = [];
  const porter = createServer(async (req, res) => {
    let body = "";
    for await (const c of req) body += c;
    asked.push({ path: req.url!, body });
    const reply =
      req.url === `/visits/${VISIT}/screens`
        ? { gary: `ws://127.0.0.1:${(screen.address() as { port: number }).port}/`, linda: null }
        : req.url === "/visits"
          ? { id: VISIT }
          : { working: 0, queued: 0 };
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(reply));
  });
  await new Promise<void>((r) => porter.listen(0, "127.0.0.1", r));
  const home = await mkdtemp(join(tmpdir(), "web-"));
  await writeFile(join(home, "judge-links"), "box for-a-judge\nwatch another-key-here\n");
  // A crash can leave these cut short. The page opens anyway.
  await writeFile(join(home, "guesses.jsonl"), '{"round":"r","pick":"nob\n');
  await writeFile(join(home, "published.json"), '{"count":1,');
  const web = await program("web", {
    WEB_HOME: home,
    PORTER_URL: `http://127.0.0.1:${(porter.address() as { port: number }).port}`,
  });
  return {
    base: web.base,
    ws: web.base.replace("http", "ws"),
    home,
    asked,
    heard,
    log: web.log,
    screens: screen.clients,
    stop: async () => {
      await web.stop();
      for (const c of screen.clients) c.terminate();
      screen.close();
      porter.closeAllConnections();
      porter.close();
    },
  };
}

test("the page's server: files, limits, guesses, judges, and the screen", async (t) => {
  const s = await setup();
  t.after(s.stop);
  await t.test("the page and its parts are served, and nothing else is", async () => {
    for (const p of [
      "/",
      "/app.ts",
      "/style.css",
      "/game.json",
      "/call.json",
      "/call/gary.mp3",
      "/call/wife.mp3",
      "/packages/shared/strip.ts",
      "/fonts/overpass.woff2",
      "/screen-viewer/core/rfb.js",
    ])
      assert.equal((await fetch(s.base + p)).status, 200, p);
    assert.match((await fetch(`${s.base}/app.ts`)).headers.get("content-type")!, /javascript/);
    for (const p of ["/package.json", "/../package.json", "/%2e%2e/package.json", "/sprites/web/main.ts"])
      assert.equal((await fetch(s.base + p)).status, 404, p);
  });
  await t.test("every file the pages ask for is really there", async () => {
    const seen = new Set<string>(),
      look = async (path: string, from: string) => {
        if (seen.has(path)) return;
        seen.add(path);
        const r = await fetch(s.base + path);
        assert.equal(r.status, 200, `${from} asks for ${path}`);
        const type = r.headers.get("content-type")!,
          text = await r.text();
        const asks = /html/.test(type)
          ? [...text.matchAll(/(?:src|href)="(\/[^"#]*)"/g)]
          : /css/.test(type)
            ? [...text.matchAll(/url\((\/[^)]+)\)/g)]
            : /javascript/.test(type)
              ? [...text.matchAll(/\b(?:from\s*|import\s*\(?\s*)["']([./][^"']+)["']/g)]
              : [];
        for (const [, a] of asks) await look(new URL(a!, s.base + path).pathname, path);
      };
    await look("/", "a visitor");
    await look("/listen", "a listener");
    assert.ok(seen.has("/takes.ts") && seen.has("/listen.ts") && seen.size > 12, [...seen].join(" "));
    const { default: items } = (await import("./listening.json", { with: { type: "json" } })) as {
      default: Array<{ sound: string }>;
    };
    for (const x of items) assert.equal((await fetch(`${s.base}/listen/${x.sound}.mp3`)).status, 200);
  });
  await t.test("a link to the page has a picture, at whatever address it was opened from", async () => {
    const html = await (await fetch(s.base)).text(),
      [, card] = html.match(/property="og:image" content="([^"]+)"/)!;
    assert.equal(card, `${s.base}/card.jpg`);
    assert.ok(!html.includes("{{"));
    const r = await fetch(card!);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("content-type"), "image/jpeg");
  });
  await t.test("it's quick on a bad line: folded up, asked for all at once, and not sent twice", async () => {
    const ask = (path: string, headers: Record<string, string> = {}) =>
      new Promise<{ status: number; headers: IncomingHttpHeaders; body: Buffer }>((r, no) => {
        get(s.base + path, { headers }, async (res) => {
          const parts: Buffer[] = [];
          for await (const c of res) parts.push(c as Buffer);
          r({ status: res.statusCode!, headers: res.headers, body: Buffer.concat(parts) });
        }).on("error", no);
      });
    for (const path of ["/", "/app.ts", "/style.css"]) {
      const plain = await ask(path),
        small = await ask(path, { "accept-encoding": "gzip, br" });
      assert.equal(plain.headers["content-encoding"], undefined);
      assert.equal(small.headers["content-encoding"], "br");
      assert.ok(small.body.length < plain.body.length / 2, `${path} ${plain.body.length} to ${small.body.length}`);
      assert.deepEqual(brotliDecompressSync(small.body), plain.body);
    }
    const once = await ask("/app.ts"),
      again = await ask("/app.ts", { "if-none-match": once.headers.etag! });
    assert.equal(again.status, 304);
    assert.equal(again.body.length, 0);
    const html = (await ask("/")).body.toString(),
      named = [...html.matchAll(/rel="modulepreload" href="([^"]+)"/g)].map((m) => m[1]);
    for (const m of ["/app.ts", "/desk.ts", "/packages/shared/takes.ts"]) assert.ok(named.includes(m), m);
    assert.ok(named.length >= 11);
    // Only the words of script that are in the page may run. Anything slipped in later may not.
    const [, code] = html.match(/<script>([^]*?)<\/script>/)!,
      rule = once.headers["content-security-policy"] as string;
    assert.ok(rule.includes(`'sha256-${createHash("sha256").update(code!).digest("base64")}'`));
    assert.ok(!/script-src[^;]*unsafe/.test(rule));
  });
  await t.test("asking for the headers alone works too", async () => {
    const r = await fetch(s.base, { method: "HEAD" });
    assert.equal(r.status, 200);
    assert.match(r.headers.get("content-type")!, /html/);
    assert.equal(await r.text(), "");
    assert.equal((await fetch(`${s.base}/package.json`, { method: "HEAD" })).status, 404);
  });
  await t.test("ten seconds of sound gets through, and an hour of it doesn't", async () => {
    const send = (n: number) =>
      fetch(`${s.base}/api/visit/${VISIT}/pitch`, {
        method: "POST",
        headers: { "content-type": "audio/webm" },
        body: new Uint8Array(n),
      });
    assert.equal((await send(200_000)).status, 200);
    const before = s.asked.length;
    assert.equal((await send(600_000)).status, 413);
    assert.equal(s.asked.length, before, "the porter never sees it");
  });
  await t.test("another site can't start visits", async () => {
    assert.equal(
      (await fetch(`${s.base}/api/visit`, { method: "POST", headers: { origin: "https://elsewhere.example" } })).status,
      403,
    );
    assert.equal(
      (
        await fetch(`${s.base}/api/guess`, {
          method: "POST",
          headers: { origin: "https://elsewhere.example" },
          body: "{}",
        })
      ).status,
      403,
    );
    assert.match(
      (await fetch(s.base)).headers.get("content-security-policy")!,
      /frame-ancestors 'none'/,
      "or put the page inside its own",
    );
    assert.equal((await fetch(`${s.base}/api/visit`, { method: "POST", headers: { origin: s.base } })).status, 200);
  });
  await t.test("a made-up address never gets into the page, and odd requests aren't our fault", async () => {
    const page = await new Promise<string>((r, no) =>
      get(s.base, { headers: { host: 'x"><script>alert(1)</script>' } }, async (res) => {
        let b = "";
        for await (const c of res) b += c;
        r(b);
      }).on("error", no),
    );
    assert.ok(!page.includes("alert(1)"));
    assert.match(page, /content="\/card.jpg"/);
    for (const p of ["/%", "/%ff"]) assert.equal((await fetch(s.base + p)).status, 404, p);
    for (const body of ["{", "null", ""])
      assert.equal((await fetch(`${s.base}/api/guess`, { method: "POST", body })).status, 400, body);
    assert.equal((await fetch(`${s.base}/api/visit`, { method: "POST", headers: { origin: "null" } })).status, 403);
    assert.doesNotMatch(s.log(), /Error/);
  });
  await t.test("an address is the one Fly saw, and the porter only gets a scrambled one", async () => {
    const who = async (headers: Record<string, string>) => {
      await fetch(`${s.base}/api/visit`, { method: "POST", headers });
      return JSON.parse(s.asked.at(-1)!.body).address as string;
    };
    const me = await who({ "fly-client-ip": "203.0.113.7" });
    assert.equal(
      await who({ "fly-client-ip": "203.0.113.7", "x-forwarded-for": "198.51.100.1", cookie: "g=0123456789abcdef" }),
      me,
      "saying you're somebody else doesn't help",
    );
    assert.notEqual(await who({ "fly-client-ip": "203.0.113.8" }), me);
    assert.match(me, /^[0-9a-f]{32}$/);
    assert.notEqual(
      me,
      createHash("sha256").update("203.0.113.7").digest("hex").slice(0, 32),
      "or anyone could work the address back out",
    );
  });
  await t.test("only a real judge's link gets the judges' lane", async () => {
    for (const [key, lane] of [
      ["for-a-judge", "judge"],
      ["guess-again", "public"],
      ["for-a-ju", "public"],
      ["box", "public"],
      ["", "public"],
    ] as const) {
      await fetch(`${s.base}/api/visit`, { method: "POST", headers: { "x-invite": key } });
      assert.equal(JSON.parse(s.asked.at(-1)!.body).lane, lane);
    }
  });
  await t.test("people in one office are counted apart, and so is the office", async () => {
    const open = async (cookie?: string) => {
      const r = await fetch(`${s.base}/api/visit`, {
        method: "POST",
        headers: { "fly-client-ip": "192.0.2.7", ...(cookie ? { cookie } : {}) },
      });
      return {
        cookie: r.headers.get("set-cookie")?.split(";")[0],
        sent: JSON.parse(s.asked.at(-1)!.body) as { visitor: string; address: string },
      };
    };
    const ann = await open(),
      bo = await open(),
      again = await open(ann.cookie);
    assert.notEqual(ann.sent.visitor, bo.sent.visitor);
    assert.equal(ann.sent.address, bo.sent.address);
    assert.deepEqual(again.sent, ann.sent);
    assert.doesNotMatch(JSON.stringify(ann.sent), /192\.0/);
  });
  await t.test("a first guess counts once, and says nothing about who made it", async () => {
    const [round] = JSON.parse(await (await fetch(`${s.base}/game.json`)).text());
    const guess = (pick: string) =>
      fetch(`${s.base}/api/guess`, { method: "POST", body: JSON.stringify({ round: round.id, pick }) });
    await guess(round.yours);
    const again = await (await guess("nobody")).json();
    assert.deepEqual(again, { [round.yours]: 1 });
    assert.equal((await guess("someone-else")).status, 400);
    assert.deepEqual(
      Object.keys(JSON.parse((await readFile(join(s.home, "guesses.jsonl"), "utf8")).trim().split("\n").at(-1)!)),
      ["round", "pick", "day"],
    );
  });
  await t.test("the screen's first words always arrive", async () => {
    for (let i = 0; i < 25; i++) {
      const ws = new WebSocket(`${s.ws}/api/visit/${VISIT}/screen/gary`, ["binary"], { origin: s.base });
      const first = await new Promise<string>((r, no) => {
        ws.once("message", (d) => r(d.toString()));
        ws.once("error", no);
        setTimeout(() => no(new Error("silence")), 2000).unref();
      });
      assert.equal(first, "RFB 003.008\n");
      ws.close();
    }
    // Turned away for speaking a version nobody knows. His screen has to be let go of as well.
    while (s.screens.size) await new Promise((r) => setTimeout(r, 5));
    const odd = await new Promise<number>((r) => {
      get(
        `${s.base}/api/visit/${VISIT}/screen/gary`,
        {
          headers: {
            connection: "Upgrade",
            upgrade: "websocket",
            "sec-websocket-version": "99",
            "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==",
          },
        },
        (res) => {
          res.resume();
          r(res.statusCode!);
        },
      );
    });
    assert.equal(odd, 400);
    for (let i = 0; s.screens.size && i < 200; i++) await new Promise((r) => setTimeout(r, 5));
    assert.equal(s.screens.size, 0);
    for (const [path, origin] of [
      [`/api/visit/${VISIT}/screen/linda`, s.base],
      [`/api/visit/${VISIT}/screen/gary`, "https://elsewhere.example"],
      ["/api/visit/nope/screen/gary", s.base],
    ] as const)
      await assert.rejects(
        new Promise((r, no) => {
          const ws = new WebSocket(s.ws + path, ["binary"], { origin });
          ws.once("open", r);
          ws.once("error", no);
        }),
      );
  });
});
