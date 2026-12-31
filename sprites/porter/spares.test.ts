import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { lexicalSearch, sealFive } from "../../packages/mind/neighbours.ts";
import { loadPeople } from "../../packages/mind/people.ts";
import { LocalFleet, type Copy, type Who } from "./fleet.ts";
import { Spares } from "./spares.ts";
import { Visits } from "./visits.ts";

const settle = () => new Promise((r) => setTimeout(r, 5));
function setup(keep = 2) {
  const s = {
    now: 1_000_000,
    disks: { gary: "v1", linda: "r1" },
    alive: new Map<string, { madeAt: number; saved?: string }>(),
    made: 0,
    broken: false,
    asleep: new Set<string>(),
    slow: new Map<string, number>(),
    copyMs: 0,
  };
  const fleet = {
    copy: async (who: Who, name: string, saved?: string): Promise<Copy> => {
      s.made++;
      if (s.copyMs) await new Promise((r) => setTimeout(r, s.copyMs));
      if (s.broken) throw new Error("no room");
      s.alive.set(name, { madeAt: s.now, saved });
      return { name, who, url: name, screen: null, copiedAt: new Date(s.now).toISOString(), tookMs: 9000 };
    },
    destroy: async (name: string) => {
      s.alive.delete(name);
    },
    living: async () => [...s.alive].map(([name, { madeAt }]) => ({ name, madeAt })),
  };
  return {
    s,
    spares: new Spares({
      fleet,
      keep,
      saved: () => s.disks,
      now: () => s.now,
      patienceMs: 30,
      wake: async (c) => {
        const ms = s.slow.get(c.name);
        if (ms) await new Promise((r) => setTimeout(r, ms));
        if (s.asleep.has(c.name)) throw new Error("the copy never woke up");
      },
    }),
  };
}

test("a waiting spare is handed over with its age, and another is made", async () => {
  const { s, spares } = setup();
  await spares.fill();
  assert.deepEqual(spares.waiting, { gary: 2, linda: 2 });
  assert.deepEqual([...s.alive.values()].map((a) => a.saved).sort(), ["r1", "r1", "v1", "v1"]);
  s.now += 240_000;
  const c = await spares.copy("gary", "take-asked-gary");
  assert.notEqual(c.name, "take-asked-gary");
  assert.equal(c.waitedMs, 240_000);
  assert.equal(c.copiedAt, new Date(1_000_000).toISOString(), "it says when it was really copied");
  await spares.fill();
  assert.deepEqual(spares.waiting, { gary: 2, linda: 2 });
  assert.equal(s.alive.size, 5);
});
test("nobody gets the same one, and when they run out one is copied on the spot", async () => {
  const { spares } = setup();
  await spares.fill();
  const got = await Promise.all([1, 2, 3, 4].map((n) => spares.copy("gary", `take-asked${n}-gary`)));
  assert.equal(new Set(got.map((c) => c.name)).size, 4);
  assert.equal(got.filter((c) => c.waitedMs).length, 2);
  assert.equal(got.filter((c) => c.name.includes("asked")).length, 2);
});
test("the sweep never sees a waiting spare, and gives one just handed over its full time", async () => {
  const { s, spares } = setup();
  await spares.fill();
  assert.deepEqual(await spares.living(), []);
  s.now += 1_800_000;
  const c = await spares.copy("linda", "take-x-linda");
  await spares.fill();
  assert.deepEqual(await spares.living(), [{ name: c.name, madeAt: s.now }]);
  await spares.destroy(c.name);
  assert.deepEqual(await spares.living(), []);
});
test("after a new morning yesterday's Garys are thrown away, never handed over", async () => {
  const { s, spares } = setup();
  await spares.fill();
  s.disks = { gary: "v2", linda: "r1" };
  const c = await spares.copy("gary", "take-asked-gary");
  assert.equal(c.name, "take-asked-gary", "both spares were old, so he's copied now");
  await spares.fill();
  await settle();
  assert.deepEqual(
    [...s.alive.values()].filter((a) => a.saved === "v1"),
    [],
  );
  assert.deepEqual(spares.waiting, { gary: 2, linda: 2 });
});
test("one that waited too long is swapped, and the shelf is never bare meanwhile", async () => {
  const { s, spares } = setup(1);
  await spares.fill();
  const [first] = [...s.alive.keys()];
  s.now += 3_600_001;
  const filling = spares.fill();
  assert.deepEqual(spares.waiting, { gary: 1, linda: 1 });
  await filling;
  assert.ok(!s.alive.has(first!));
  assert.deepEqual(spares.waiting, { gary: 1, linda: 1 });
  assert.equal(s.alive.size, 2);
  const made = s.made;
  await spares.fill();
  assert.equal(s.made, made, "and then it's left alone");
});
test("one that won't wake is destroyed, and a new one is copied instead", async () => {
  const { s, spares } = setup();
  await spares.fill();
  const bad = [...s.alive.keys()].find((n) => n.endsWith("gary"))!;
  s.asleep.add(bad);
  const c = await spares.copy("gary", "take-asked-gary");
  assert.equal(c.name, "take-asked-gary");
  assert.ok(!c.waitedMs);
  await settle();
  assert.ok(!s.alive.has(bad));
});
test("one that oversleeps races a new copy: the first ready goes, and the other is destroyed", async () => {
  for (const [sleeps, copies, winner] of [
    [400, 10, "new"],
    [60, 200, "spare"],
  ] as const) {
    const { s, spares } = setup(1);
    await spares.fill();
    const lazy = [...s.alive.keys()].find((n) => n.endsWith("gary"))!;
    s.slow.set(lazy, sleeps);
    s.copyMs = copies;
    const began = Date.now(),
      c = await spares.copy("gary", "take-asked-gary");
    assert.ok(Date.now() - began < 150, "nobody waits for the slower one");
    assert.equal(c.name, winner === "new" ? "take-asked-gary" : lazy);
    assert.equal(!!c.waitedMs, winner === "spare");
    await new Promise((r) => setTimeout(r, 450));
    await spares.fill();
    assert.ok(!s.alive.has(winner === "new" ? lazy : "take-asked-gary"));
    assert.equal(s.alive.size, 3, "the visitor's, and one of each on the shelf");
  }
});
test("if it won't wake and there's no room for a new one, that's said", async () => {
  const { s, spares } = setup(1);
  await spares.fill();
  for (const n of s.alive.keys()) s.asleep.add(n);
  s.broken = true;
  await assert.rejects(spares.copy("gary", "take-asked-gary"), /no room/);
  await settle();
  assert.ok(![...s.alive.keys()].some((n) => n.endsWith("gary")));
});
test("when Fly has no room it stops and waits to be asked again", async () => {
  const { s, spares } = setup();
  s.broken = true;
  await spares.fill();
  assert.equal(s.made, 2);
  s.broken = false;
  await spares.fill();
  assert.deepEqual(spares.waiting, { gary: 2, linda: 2 });
});
test("the test of a new morning is always a new copy, and closing leaves nothing behind", async () => {
  const { s, spares } = setup();
  await spares.fill();
  const c = await spares.copy("gary", "take-test-gary", "v9");
  assert.equal(c.name, "take-test-gary");
  assert.equal(s.alive.get(c.name)!.saved, "v9");
  await spares.destroy(c.name);
  void spares.copy("gary", "take-y-gary").then((g) => spares.destroy(g.name));
  await spares.close();
  await settle();
  assert.equal(s.alive.size, 0);
  await spares.fill();
  assert.equal(s.alive.size, 0);
});
test("a visit with real processes: met by a spare, swept clean, and the shelf is full again", async () => {
  const making = new LocalFleet(await mkdtemp(join(tmpdir(), "gary-")), {
      MIND: "pretend",
      PACE: "0",
      PRETEND_MS: "5",
    }),
    search = lexicalSearch(loadPeople());
  const spares = new Spares({ fleet: making, keep: 1, saved: () => ({ gary: "", linda: "" }) }),
    visits = new Visits({ fleet: spares, seal: (s) => sealFive(search, s) });
  await spares.fill();
  const v = visits.open("me");
  visits.pitch(v.id, { kind: "text", text: "I'm a plumber. I fix leaking pipes and broken boilers." });
  visits.need(v.id, "whose boiler is broken");
  for await (const e of v.feed.read()) {
    if (e.type === "problem") throw new Error(e.message);
    if (e.type === "arrived") assert.ok(e.waitedMs > 0);
    if (e.type === "next-ready") break;
  }
  while (v.busy) await settle();
  await visits.sweep();
  await visits.end(v.id);
  await spares.fill();
  assert.deepEqual(spares.waiting, { gary: 1, linda: 1 });
  assert.equal((await making.living()).length, 2);
  await Promise.all([visits.closeAll(), spares.close()]);
  assert.deepEqual(await making.living(), []);
});
