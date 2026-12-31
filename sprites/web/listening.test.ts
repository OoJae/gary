import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { serve } from "../common/server.ts";
import { EACH, Listening, sixFor, type Listener } from "./listening.ts";

test("twenty-four people hear every item six times, once in each position, and nobody hears a business twice", () => {
  const heard = Array.from({ length: 24 }, () => new Set<number>());
  for (let k = 0; k < 24; k++) {
    const six = sixFor(k, 24);
    assert.equal(new Set(six.map((i) => i % 12)).size, 6, `listener ${k} hears six businesses`);
    assert.equal(six.filter((i) => i < 12).length, 3, `listener ${k} hears three of each kind`);
    six.forEach((i, at) => heard[i]!.add(at));
  }
  for (const [i, at] of heard.entries()) assert.equal(at.size, 6, `item ${i} is heard in every position`);
  // If only a few people come, their first hearings are still half and half.
  const firsts = Array.from({ length: 8 }, (_, k) => sixFor(k, 24)[0]!);
  assert.equal(firsts.filter((i) => i < 12).length, 4);
  assert.equal(new Set(firsts).size, 8);
});

const items = Array.from({ length: 24 }, (_, i) => ({
  id: `b${i % 12}-${i < 12 ? "confusing" : "plain"}`,
  sound: `s${i}`,
}));
async function setup(key: string | null = "a-link") {
  const file = join(await mkdtemp(join(tmpdir(), "listen-")), "listeners.json"),
    clock = { at: Date.now() },
    heard: number[] = [];
  const make = () =>
    new Listening({
      file,
      key: async () => key,
      items,
      hear: async (a) => {
        heard.push(a.length);
        return "They mend bikes.";
      },
      ownPage: () => {},
      now: () => clock.at,
    }).open();
  const server = await serve("t", 0, (await make()).routes),
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/listen`;
  const post = async (path: string, body: unknown, headers: Record<string, string> = { "x-invite": "a-link" }) => {
    const r = await fetch(base + path, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: body instanceof Uint8Array ? new Uint8Array(body) : JSON.stringify(body),
    });
    return {
      status: r.status,
      body: (await r.json()) as {
        code: string;
        sounds: string[];
        error?: string;
        text?: string;
        done?: number;
        removed?: number;
      },
    };
  };
  return {
    file,
    clock,
    heard,
    post,
    base,
    saved: async () => JSON.parse(await readFile(file, "utf8")) as Listener[],
    stop: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}

test("someone agrees, answers six, and can take it all back with their code alone", async (t) => {
  const s = await setup();
  t.after(s.stop);
  assert.equal((await s.post("/start", {})).status, 400, "nothing starts until they agree");
  const {
    status,
    body: { code, sounds },
  } = await s.post("/start", { agreed: true });
  assert.equal(status, 201);
  assert.equal(sounds.length, EACH);
  assert.match(code, /^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  assert.ok(!JSON.stringify(sounds).match(/confusing|plain/), "the page isn't told which kind each one is");
  const spoken = await s.post("/hear", new Uint8Array(4000), {
    "x-invite": "a-link",
    "x-code": code,
    "content-type": "audio/webm",
  });
  assert.equal(spoken.body.text, "They mend bikes.");
  for (let n = 0; n < EACH; n++)
    assert.equal(
      (await s.post(`/${code}/answer`, { n, text: `They mend bikes, number ${n}.`, spoken: n > 0, plays: 1 })).body
        .done,
      n + 1,
    );
  assert.equal((await s.post(`/${code}/answer`, { n: 5, text: "Again and again." })).status, 409);
  const [l] = await s.saved();
  assert.equal(l!.answers.length, EACH);
  assert.deepEqual(
    l!.answers.map((a) => a.item),
    l!.six,
  );
  assert.deepEqual(
    Object.keys(l!).sort(),
    ["answers", "code", "day", "six", "slot", "startedAt"],
    "nothing that says who they are",
  );
  assert.equal((await s.post(`/${code.toLowerCase()}/remove`, {}, {})).body.removed, EACH);
  assert.deepEqual(await s.saved(), []);
  assert.equal((await s.post(`/${code}/remove`, {}, {})).status, 404);
});
test("without the link nothing starts and nothing is transcribed", async (t) => {
  const s = await setup();
  t.after(s.stop);
  assert.equal((await s.post("/start", { agreed: true }, {})).status, 403);
  assert.equal((await s.post("/start", { agreed: true }, { "x-invite": "a-guess" })).status, 403);
  assert.equal(
    (
      await s.post("/hear", new Uint8Array(10), {
        "x-invite": "a-link",
        "x-code": "NONE-NONE",
        "content-type": "audio/webm",
      })
    ).status,
    404,
  );
  assert.deepEqual(s.heard, []);
  const shut = await setup(null);
  t.after(shut.stop);
  assert.equal((await shut.post("/start", { agreed: true }, { "x-invite": "" })).status, 403);
  assert.deepEqual(await (await fetch(shut.base)).json(), { open: false });
});
test("odd answers are turned away kindly, and one person can't run up a bill", async (t) => {
  const s = await setup();
  t.after(s.stop);
  const { code } = (await s.post("/start", { agreed: true })).body;
  for (const [text, why] of [
    ["Hm", /bit more/],
    ["a ".repeat(400), /longer than a voicemail/],
    ["I'm going to kill you all", /Not that one/],
  ] as const) {
    const r = await s.post(`/${code}/answer`, { n: 0, text });
    assert.equal(r.status, 400);
    assert.match(r.body.error!, why);
  }
  assert.equal((await s.post(`/${code}/answer`, { n: 3, text: "Out of order." })).status, 409);
  let last = 200;
  for (let i = 0; i < 25; i++)
    last = (
      await s.post("/hear", new Uint8Array(10), { "x-invite": "a-link", "x-code": code, "content-type": "audio/mp4" })
    ).status;
  assert.equal(last, 429);
  assert.equal(s.heard.length, 24);
});
test("a link that gets passed around stops for the day, and works again the next", async (t) => {
  const s = await setup();
  t.after(s.stop);
  let last = 0;
  for (let i = 0; i < 101; i++) last = (await s.post("/start", { agreed: true })).status;
  assert.equal(last, 429);
  s.clock.at += 24 * 60 * 60_000;
  assert.equal((await s.post("/start", { agreed: true })).status, 201);
});
test("one address can't be a hundred listeners", async () => {
  const file = join(await mkdtemp(join(tmpdir(), "listen-")), "listeners.json"),
    l = await new Listening({
      file,
      key: async () => "k",
      items,
      hear: async () => "",
      ownPage: () => {},
      whereFrom: (req) => String(req.headers["x-from"]),
    }).open(),
    server = await serve("t", 0, l.routes);
  const start = async (from: string) =>
    (
      await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/listen/start`, {
        method: "POST",
        headers: { "x-invite": "k", "x-from": from },
        body: '{"agreed":true}',
      })
    ).status;
  for (let i = 0; i < 8; i++) assert.equal(await start("one"), 201);
  assert.equal(await start("one"), 429);
  assert.equal(await start("two"), 201);
  server.closeAllConnections();
  server.close();
  // A file cut short is put aside with everything still in it, and the page still opens.
  await writeFile(file, '[{"code":"ACDE-');
  await new Listening({
    file,
    key: async () => "k",
    items,
    hear: async () => "",
    ownPage: () => {},
    now: () => 7,
  }).open();
  assert.equal(await readFile(`${file}.damaged-7`, "utf8"), '[{"code":"ACDE-');
});
test("a place left empty goes to the next person, and one that's finished doesn't", async (t) => {
  const s = await setup();
  t.after(s.stop);
  const a = (await s.post("/start", { agreed: true })).body,
    b = (await s.post("/start", { agreed: true })).body;
  assert.notDeepEqual(a.sounds, b.sounds);
  for (let n = 0; n < EACH; n++) await s.post(`/${b.code}/answer`, { n, text: "They mend bikes." });
  s.clock.at += 60 * 60_000;
  const c = (await s.post("/start", { agreed: true })).body;
  assert.deepEqual(c.sounds, a.sounds, "the first one never finished");
  assert.notDeepEqual((await s.post("/start", { agreed: true })).body.sounds, b.sounds);
});
