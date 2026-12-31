/** What the front page and the README promise about a visit, each tried from the wrong side. */
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { refuse } from "../../packages/shared/refuse.ts";
import { program } from "../local.ts";
import { LocalFleet, SpriteFleet, type Fleet } from "./fleet.ts";
import { Visits, type VisitsOptions } from "./visits.ts";

const FIVE = ["whose tap drips", "who can't sleep", "whose dog bites", "whose roof leaks", "who is lost"].map(
  (someone, i) => ({ id: `${i}`, someone, area: "" }),
);
const YOURS = "0",
  CODE = "0123456789abcdef";
const post = async (url: string, body: unknown) =>
  (await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }))
    .status;

/** Two computers that write down everything they're sent and do nothing about it. */
async function deaf(t: TestContext) {
  const sent: Array<{ who: string; path: string; body: any }> = [];
  const open = async (who: "gary" | "linda") => {
    const server = createServer(async (req, res) => {
      let body = "";
      for await (const c of req) body += c;
      sent.push({ who, path: req.url!, body: JSON.parse(body) });
      res.writeHead(who === "gary" ? 500 : 200).end("{}");
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    t.after(() => {
      server.closeAllConnections();
      server.close();
    });
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  };
  const at = { gary: await open("gary"), linda: await open("linda") };
  const fleet: Fleet = {
    copy: async (who, name) => ({
      name,
      who,
      url: at[who],
      screen: null,
      copiedAt: new Date().toISOString(),
      tookMs: 1,
    }),
    destroy: async () => {},
    living: async () => [],
  };
  const visits = (more: Partial<VisitsOptions> = {}) =>
    new Visits({ fleet, seal: async () => ({ people: FIVE, yours: YOURS }), ...more });
  return { sent, at, visits };
}

test("his wife takes five people once, then one voicemail, and only from the right Gary", async (t) => {
  const fleet = new LocalFleet(await mkdtemp(join(tmpdir(), "gary-")), { MIND: "pretend", PRETEND_MS: "1" });
  const linda = await fleet.copy("linda", "take-abcdef-linda");
  t.after(() => fleet.destroy(linda.name));
  const call = (code: string) =>
    post(`${linda.url}/voicemail`, { code, text: "Met someone today who fixes taps.", audio: null });
  const five = () => post(`${linda.url}/five`, { code: CODE, people: FIVE });
  assert.equal(await call(CODE), 409, "nobody rings before she has her five");
  assert.equal(await five(), 200);
  assert.equal(await five(), 409, "the five can't be swapped");
  assert.equal(await call("fedcba9876543210"), 403, "the wrong code");
  assert.equal(await call(CODE), 202);
  assert.equal(await call(CODE), 409, "one voicemail is all she takes");
});

test("all that goes from his computer to hers is a voicemail, and he meets one person", async (t) => {
  const { sent, at } = await deaf(t),
    fleet = new LocalFleet(await mkdtemp(join(tmpdir(), "gary-")), { MIND: "pretend", PRETEND_MS: "1", PACE: "0" });
  const gary = await fleet.copy("gary", "take-abcdef-gary");
  t.after(() => fleet.destroy(gary.name));
  const tell = () =>
    fetch(`${gary.url}/hear`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        kind: "text",
        code: CODE,
        linda: at.linda,
        text: "I fix leaking pipes. We leverage Kubernetes for observability.",
      }),
    });
  await (await tell()).text();
  const [call, ...more] = sent;
  assert.ok(call);
  assert.equal(more.length, 0);
  assert.equal(call.path, "/voicemail");
  assert.deepEqual(Object.keys(call.body).sort(), ["audio", "code", "text"]);
  assert.match(call.body.text, /leaking pipes/);
  assert.doesNotMatch(call.body.text, /kubernetes|observability/i);
  assert.equal((await tell()).status, 409);
});

test("neither mold meets anyone", async (t) => {
  const home = await mkdtemp(join(tmpdir(), "mold-"));
  for (const [which, path, body] of [
    ["gary", "/hear", { kind: "text", code: CODE, linda: "http://127.0.0.1:1", text: "I fix dripping taps." }],
    ["linda", "/five", { code: CODE, people: FIVE }],
  ] as const) {
    const mold = await program(which, {
      MIND: "pretend",
      NO_CONNECTORS: "1",
      SPRITE_NAME: `${which}-mold`,
      GARY_HOME: home,
      LINDA_HOME: home,
    });
    t.after(mold.stop);
    assert.equal(await post(mold.base + path, body), 403, which);
  }
});

test("the five are chosen from who needs you, never from your pitch, and she isn't told which is yours", async (t) => {
  const { sent, visits } = await deaf(t),
    first = new Set<string>(),
    asked: string[] = [];
  for (let i = 0; i < 30; i++) {
    const all = visits({
        seal: async (someone) => {
          asked.push(someone);
          return { people: FIVE, yours: YOURS };
        },
      }),
      v = all.open(`visitor ${i}`);
    all.pitch(v.id, { kind: "text", text: "I fix dripping taps." });
    all.need(v.id, "whose tap drips");
    for await (const e of v.feed.read()) {
      if (e.type === "sealed") assert.deepEqual(Object.keys(e), ["type", "people"], "nor is the page, yet");
      if (e.type === "problem") break;
    }
    const { body } = sent.filter((s) => s.path === "/five").at(-1)!;
    assert.deepEqual(Object.keys(body).sort(), ["code", "people"]);
    first.add(body.people[0].id);
    await all.closeAll();
  }
  assert.deepEqual([...new Set(asked)], ["whose tap drips"]);
  assert.ok(first.size > 1, "the right one isn't always at the top");
});

test("threats and other languages are turned away, and who needs you can't be changed", async (t) => {
  const { visits } = await deaf(t),
    all = visits({ refuse }),
    v = all.open("me");
  const need = (someone: string) => () => all.need(v.id, someone),
    pitch = (text: string) => () => all.pitch(v.id, { kind: "text", text });
  assert.throws(need("who I'm going to kill"), /Not that one/);
  assert.throws(pitch("I'm going to kill you"), /that sort of talk/);
  assert.throws(need("dont la chaudière est en panne et qui a froid"), /English/);
  assert.throws(pitch("Je suis plombier. Je répare les fuites."), /English/);
  all.need(v.id, "whose tap drips");
  assert.throws(need("whose dog bites"), /can't be changed/);
  for (const bad of ["kill yourself", "how to make a bomb"]) assert.ok(refuse(bad), bad);
  for (const fine of ["I'll kill weeds for you", "I make bath bombs"]) assert.ok(!refuse(fine), fine);
  await all.closeAll();
});

test("the hourly and daily limits on taps are for everyone together", async (t) => {
  const { visits } = await deaf(t);
  let now = Date.now();
  const hour = visits({ limits: { startsPerHour: 2 }, now: () => now });
  hour.open("a");
  hour.open("b");
  assert.throws(() => hour.open("c"), /as many people as he can/);
  now += 3_600_001;
  hour.open("c");
  await hour.closeAll();
  const day = visits({ limits: { startsPerDay: 2 }, now: () => now });
  day.open("a");
  day.open("b");
  now += 7_200_000;
  assert.throws(() => day.open("c"), /as many people as he can/);
  await day.closeAll();
});

test("leaving before you've said anything doesn't use up one of your three", async (t) => {
  const { visits } = await deaf(t),
    all = visits({ limits: { visitsPerVisitorHour: 1 } }),
    v = all.open("me");
  for await (const e of v.feed.read()) if (e.type === "arrived") break;
  assert.throws(() => all.open("me"), /this hour/);
  await all.end(v.id);
  all.open("me");
  await all.closeAll();
});

test("on Fly: copied from the newest saved disk, written down first, and only ever copies destroyed", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "fly-")),
    socket = join(dir, "s"),
    asked: Array<{ path: string; body: any }> = [];
  let says = [{ status: 200, text: '{"type":"complete"}' }];
  const fly = createServer(async (req, res) => {
    let body = "";
    for await (const c of req) body += c;
    asked.push({ path: req.url!, body: JSON.parse(body) });
    const say = says.length > 1 ? says.shift()! : says[0]!;
    res.writeHead(say.status).end(say.text);
  });
  await new Promise<void>((r) => fly.listen(socket, r));
  t.after(() => {
    fly.closeAllConnections();
    fly.close();
  });
  const fleet = new SpriteFleet({
    molds: { gary: "gary-mold", linda: "linda-mold" },
    journal: join(dir, "copies.log"),
    checkpoint: async () => ({ gary: "v7", linda: "v2" }),
    socket,
  });

  for (const name of ["gary-mold", "gary-web"]) await assert.rejects(fleet.destroy(name), /only touches copies/);
  assert.equal(asked.length, 0);

  // Busy once, then refused: tried again, then given up on. It stays in the journal, so the sweep will look for it.
  says = [
    { status: 429, text: "busy" },
    { status: 403, text: "no" },
  ];
  await assert.rejects(fleet.copy("gary", "take-abcdef-gary"), /403/);
  assert.deepEqual(
    asked.splice(0),
    Array(2).fill({
      path: "/v1/sprites/gary-mold/control/fork",
      body: { id: "v7", new_sprite_name: "take-abcdef-gary" },
    }),
  );
  assert.deepEqual(
    (await fleet.living()).map((c) => c.name),
    ["take-abcdef-gary"],
  );

  // Fly can answer 200 and put the bad news in the last line.
  says = [{ status: 200, text: '{"type":"info"}\n{"type":"error","data":"busy"}' }];
  await assert.rejects(fleet.destroy("take-abcdef-gary"));
  assert.equal((await fleet.living()).length, 1);
  says = [{ status: 200, text: '{"type":"complete"}' }];
  await fleet.destroy("take-abcdef-gary");
  assert.equal(asked.at(-1)!.path, "/v1/sprites/take-abcdef-gary/control/destroy");
  assert.deepEqual(await fleet.living(), []);
});
