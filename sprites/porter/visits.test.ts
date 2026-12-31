import { after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LocalFleet } from "./fleet.ts";
import { Visits } from "./visits.ts";
import { lexicalSearch, sealFive } from "../../packages/mind/neighbours.ts";
import { loadPeople } from "../../packages/mind/people.ts";
import type { VisitEvent } from "../../packages/shared/messages.ts";

const search = lexicalSearch(loadPeople());
/** A test that fails partway would leave its Garys running, and the whole run would never end. */
const opened: Visits[] = [];
after(() => Promise.all(opened.map((v) => v.closeAll())));
const SAY = {
  kind: "text" as const,
  text: "I'm a plumber. I fix leaking pipes and broken boilers, and I come out at weekends.",
};
async function setup(limits = {}) {
  const home = await mkdtemp(join(tmpdir(), "gary-"));
  const fleet = new LocalFleet(home, { MIND: "pretend", PACE: "0", PRETEND_MS: "5" });
  const visits = new Visits({ fleet, seal: (s) => sealFive(search, s), limits });
  opened.push(visits);
  return { home, fleet, visits };
}
async function until(feed: { read(): AsyncIterable<VisitEvent> }, type: VisitEvent["type"], n = 1) {
  const seen: VisitEvent[] = [];
  for await (const e of feed.read()) {
    seen.push(e);
    if (e.type === "problem" && type !== "problem") throw new Error(e.message);
    if (e.type === type && --n === 0) return seen;
  }
  throw new Error(`never saw ${type}: ${seen.map((e) => e.type)}`);
}

test("a whole visit: copied, heard, sealed first, decided, destroyed", async () => {
  const { visits, fleet, home } = await setup(),
    logs: string[] = [],
    destroy = fleet.destroy.bind(fleet);
  // Her log goes when she does, so it's read on the way out.
  fleet.destroy = async (name) => {
    if (name.endsWith("-linda")) logs.push(await readFile(join(home, name, "arrivals.log"), "utf8"));
    await destroy(name);
  };
  const v = visits.open("me");
  visits.pitch(v.id, SAY);
  visits.need(v.id, "Someone whose boiler is broken and the pipes are leaking.");
  const seen = await until(v.feed, "result");
  const order = seen.map((e) => e.type);
  for (const [a, b] of [
    ["arrived", "sealed"],
    ["sealed", "heard"],
    ["heard", "voicemail"],
    ["voicemail", "result"],
  ] as const)
    assert.ok(order.indexOf(a) < order.indexOf(b), `${a} before ${b}`);
  const result = seen.at(-1)!;
  assert.ok(result.type === "result");
  assert.equal(result.verdict.choices.length, 5);
  assert.equal(result.verdict.right, 5);
  assert.equal(order.filter((t) => t === "choice").length, 5);

  const sealed = seen.find((e) => e.type === "sealed")!;
  assert.ok(sealed.type === "sealed");
  for (const p of sealed.people) {
    assert.match(p.id, /^[0-9a-f]{8}$/, "nothing marks the visitor's person");
    assert.equal(p.area, "");
  }

  await until(v.feed, "destroyed");
  // Linda's log: two arrivals, nothing else, and nothing the stranger said.
  assert.deepEqual(
    logs.map((log) =>
      log
        .trim()
        .split("\n")
        .map((l) => l.slice(25)),
    ),
    [["five people, sealed", "one voicemail, from Gary"]],
  );
  await until(v.feed, "next-ready");
  assert.deepEqual(
    (await fleet.living()).map((c) => c.name.split("-").at(-1)),
    ["gary", "gary"],
    "Linda goes first. Gary waits, and so does the next one",
  );
  await visits.end(v.id);
  assert.deepEqual(await fleet.living(), []);
  assert.deepEqual(await readdir(home), [], "and their folders go with them, notebook and all");
});

test("lines pasted from a website are separate sentences, whether or not they end in a full stop", async () => {
  const { visits } = await setup();
  const v = visits.open("me");
  visits.need(v.id, "whose boiler is broken");
  visits.pitch(v.id, { kind: "text", text: "We fix boilers\r\n\r\nAnd taps, day or night!\nCall us, or\njust knock." });
  const heard = (await until(v.feed, "heard")).find((e) => e.type === "heard") as { words: Array<{ text: string }> };
  assert.equal(
    heard.words.map((w) => w.text).join(" "),
    "We fix boilers. And taps, day or night! Call us, or just knock.",
  );
  await until(v.feed, "result");
  await visits.end(v.id);
});

test("a Gary who's never met you: the last one is destroyed, the next hears it with an empty notebook", async () => {
  const { visits, fleet, home } = await setup();
  const v = visits.open("me");
  visits.need(v.id, "whose boiler is broken");
  visits.pitch(v.id, SAY);
  const before = await until(v.feed, "next-ready");
  while (v.busy) await new Promise((r) => setTimeout(r, 10));
  const first = v.gary!.name,
    next = v.next!.name;
  assert.notEqual(first, next);
  assert.throws(() => visits.pitch(v.id, SAY), /already heard/);
  visits.fresh(v.id, { kind: "text", text: "I mend boilers and I come on Saturdays." });
  const all = await until(v.feed, "result", 2);
  assert.equal(v.gary!.name, next);
  assert.ok(!(await fleet.living()).some((c) => c.name === first));
  assert.doesNotMatch(await readFile(join(home, next, "notebook.txt"), "utf8"), /plumber/);
  const five = all.filter((e) => e.type === "sealed").map((e) => e.people.map((p) => p.id).sort());
  assert.deepEqual(five[0], five[1]);
  assert.ok(all.slice(before.length).some((e) => e.type === "arrived" && e.gary === next));
  // Asked for before he's here, the third one is waited for. There isn't a fourth.
  while (v.busy) await new Promise((r) => setTimeout(r, 1));
  visits.fresh(v.id, SAY);
  assert.throws(() => visits.fresh(v.id, SAY), /still listening/);
  await until(v.feed, "result", 3);
  while (v.busy) await new Promise((r) => setTimeout(r, 10));
  assert.throws(() => visits.fresh(v.id, SAY), /all the Garys/);
  const met = v.feed.past.flatMap((e) => (e.type === "arrived" ? [e.gary] : []));
  assert.equal(new Set(met).size, 3, "a different one each time");
  await visits.closeAll();
  assert.deepEqual(await fleet.living(), []);
});

test("she rings back before the answer is shown, and asks when she can't tell", async () => {
  const { visits, fleet } = await setup();
  const v = visits.open("me");
  visits.need(v.id, "whose boiler is broken");
  visits.pitch(v.id, { kind: "text", text: "We leverage synergistic paradigms for omnichannel stakeholders." });
  const seen = await until(v.feed, "result"),
    said = seen.at(-2)!,
    result = seen.at(-1)!;
  assert.ok(said.type === "said" && result.type === "result");
  assert.equal(result.verdict.sent, null);
  assert.equal(said.line, "Ask them what they actually do, love, and who for.");
  assert.equal(said.line, result.verdict.line);
  assert.equal(seen.filter((e) => e.type === "choice").length, 5);
  await visits.closeAll();
  assert.deepEqual(await fleet.living(), []);
});

test("a Gary hears one stranger, once", async () => {
  const { fleet } = await setup(),
    g = await fleet.copy("gary", "take-only-gary"),
    l = await fleet.copy("linda", "take-only-linda");
  const tell = (code: string) =>
    fetch(`${g.url}/hear`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: "text", code, linda: l.url, text: SAY.text }),
    });
  const first = await tell("0123456789abcdef0");
  assert.equal(first.status, 200);
  await first.text();
  assert.equal((await tell("another-code-entirely")).status, 409);
  await fleet.destroy(g.name);
  await fleet.destroy(l.name);
});

test("busy: the rest queue, and the limits hold", async () => {
  const { visits, fleet } = await setup({
    atOnce: 2,
    visitsPerVisitorHour: 3,
    waitingGarys: 8,
    judgePerDay: 2,
    keptForJudges: 2,
  });
  const vs = ["a", "b", "c"].map((who) => visits.open(who));
  assert.equal(visits.status().working, 2);
  assert.equal(visits.status().queued, 1);
  assert.ok(vs[2]!.feed.past.some((e) => e.type === "queued"));
  const judge = visits.open("j", "judge");
  assert.deepEqual(
    [judge, vs[2]!].map((v) => v.feed.past.flatMap((e) => (e.type === "queued" ? [e.ahead] : [])).at(-1)),
    [1, 2],
    "a judge goes to the front",
  );
  await Promise.all([...vs, judge].map((v) => until(v.feed, "arrived")));
  assert.equal((await fleet.living()).length, 8);
  visits.open("a");
  visits.open("a");
  assert.throws(() => visits.open("a"), /three visits/);
  assert.throws(() => visits.open("z"), /spare computer/);
  visits.open("j", "judge");
  assert.equal(visits.status().open, 7, "two places are kept for judges");
  assert.throws(
    () => visits.open("j", "judge"),
    /spare computer/,
    "a link that's had its share for the day waits like anyone else",
  );
  await new Promise((r) => setTimeout(r, 600));
  await visits.closeAll();
  assert.deepEqual(await fleet.living(), []);
});

/** With a clock of our own. heard is one whole hearing, and then they leave. */
async function crowd(limits = {}) {
  let now = Date.now();
  const fleet = new LocalFleet(await mkdtemp(join(tmpdir(), "gary-")), { MIND: "pretend", PACE: "0", PRETEND_MS: "1" }),
    visits = new Visits({ fleet, seal: (s) => sealFive(search, s), now: () => now, limits });
  const heard = async (who: string, lane?: "public" | "judge" | "owner", address?: string) => {
    const v = visits.open(who, lane, address);
    visits.need(v.id, "whose boiler is broken");
    visits.pitch(v.id, SAY);
    await until(v.feed, "result");
    while (v.busy) await new Promise((r) => setTimeout(r, 5));
    await visits.end(v.id);
  };
  // Anyone still being copied arrives first, or closing would wait for a computer that's gone.
  const closed = async () => {
    while (visits.status().working) await new Promise((r) => setTimeout(r, 5));
    await visits.closeAll();
    assert.deepEqual(await fleet.living(), []);
  };
  return {
    visits,
    closed,
    heard,
    start: now,
    later: (ms: number) => {
      now += ms;
    },
  };
}

test("only people Gary has listened to use up the hour, and it says when to come back", async () => {
  const { closed, visits, heard, start, later } = await crowd({ perHour: 3, startsPerHour: 20 });
  for (let i = 0; i < 12; i++) await visits.end(visits.open(`looked-${i}`).id);
  assert.equal(visits.status().full, null, "twelve people looked and left");
  assert.equal(visits.status().heard, 0);
  await heard("a");
  later(60_000);
  await heard("b");
  assert.throws(() => visits.open("a"), /as many people as he can/, "the last third is for people he hasn't met");
  await heard("c");
  assert.throws(
    () => visits.open("d"),
    (e: { status?: number; until?: number }) => e.status === 503 && e.until === start + 3_600_000,
    "until the first of them is an hour old",
  );
  assert.equal(visits.status().full, start + 3_600_000);
  await visits.end(visits.open("j", "judge").id);
  later(3_540_001);
  assert.equal(visits.status().full, null);
  await visits.end(visits.open("d").id);
  for (let i = 0; i < 7; i++) await visits.end(visits.open(`tapped-${i}`).id);
  assert.equal(visits.status().full, null);
  for (let i = 0; i < 10; i++) await visits.end(visits.open(`tapping-${i}`).id);
  assert.throws(() => visits.open("e"), /as many people/, "a script that only taps is stopped too");
  await closed();
});

test("on a busy day someone he's just met waits an hour, not until tomorrow", async () => {
  const { closed, visits, heard, start, later } = await crowd({ perDay: 3 });
  await heard("a");
  later(600_000);
  await heard("b");
  assert.throws(
    () => visits.open("a"),
    (e: { until?: number }) => e.until === start + 3_600_000,
  );
  later(3_000_001);
  await visits.end(visits.open("a").id);
  await heard("c");
  assert.equal(visits.status().full, start + 86_400_000);
  await closed();
});

test("an office is many people at one address, and one person is three visits", async () => {
  const { closed, visits } = await crowd({ perAddressHour: 9 });
  const [ann] = ["ann", "bo", "cy"].map((who) => visits.open(who, "public", "office"));
  assert.throws(() => visits.open("di", "public", "office"), /where you are/);
  visits.open("ed", "public", "home");
  await visits.end(ann!.id);
  await visits.end(visits.open("di", "public", "office").id);
  for (let i = 0; i < 3; i++) visits.open("flo", "public", `cafe-${i}`);
  assert.throws(() => visits.open("flo", "public", "cafe-9"), /three visits/);
  await closed();
});

test("when every place is taken, whoever has said nothing for longest makes way", async () => {
  const { closed, visits, later } = await crowd({ waitingGarys: 4, keptForJudges: 1 });
  const a = visits.open("a");
  visits.need(a.id, "whose boiler is broken");
  visits.pitch(a.id, SAY);
  await until(a.feed, "result");
  const b = visits.open("b"),
    c = visits.open("c");
  assert.throws(() => visits.open("d"), /spare computer/);
  later(121_000);
  visits.get(b.id);
  visits.open("d");
  assert.throws(() => visits.get(b.id), /over/, "saying you're here isn't saying anything");
  assert.equal(visits.get(a.id), a, "he's been told, so he stays");
  assert.equal(visits.get(c.id), c);
  while (visits.status().open > 3) await new Promise((r) => setTimeout(r, 5));
  visits.open("j", "judge");
  visits.open("j", "judge");
  assert.throws(() => visits.get(c.id), /over/, "a private link doesn't wait for two minutes to pass");
  await closed();
});

test("someone who has left the queue isn't ahead of anybody", async () => {
  const { closed, visits } = await crowd({ atOnce: 1 });
  visits.open("a");
  const b = visits.open("b"),
    c = visits.open("c");
  assert.deepEqual(c.feed.past.at(-1), { type: "queued", ahead: 2 });
  await visits.end(b.id);
  assert.deepEqual(c.feed.past.at(-1), { type: "queued", ahead: 1 });
  await closed();
});

test("nobody at all gets past the day's last limit", async () => {
  const { closed, visits, heard } = await crowd({ everyonePerDay: 2 });
  await heard("me", "owner");
  await heard("j", "judge");
  for (const lane of ["owner", "judge", "public"] as const)
    assert.throws(() => visits.open("x", lane), /as many people/);
  await closed();
});

test("quiet and forgotten computers are swept up", async () => {
  let now = Date.now();
  const home = await mkdtemp(join(tmpdir(), "gary-"));
  const fleet = new LocalFleet(home, { MIND: "pretend", PACE: "0" });
  const visits = new Visits({ fleet, seal: (s) => sealFive(search, s), now: () => now });
  opened.push(visits);
  const v = visits.open("me");
  await until(v.feed, "arrived");
  await fleet.copy("gary", "take-orphan-gary");
  await visits.sweep();
  assert.equal((await fleet.living()).length, 3, "nothing is swept too early");
  now += 119_000;
  await visits.sweep();
  assert.deepEqual(
    (await fleet.living()).map((c) => c.name.split("-")[1] === "orphan"),
    [false, false],
    "a phone that's looking at something else gets two minutes. A copy nobody owns doesn't",
  );
  v.watchers = 1;
  now += 100_000;
  await visits.sweep();
  assert.equal((await fleet.living()).length, 2, "an open page gets longer, to think");
  visits.get(v.id);
  now += 239_000;
  await visits.sweep();
  assert.equal((await fleet.living()).length, 2, "typing starts the clock again");
  now += 2000;
  await visits.sweep();
  assert.deepEqual(await fleet.living(), []);
  assert.throws(() => visits.get(v.id), /over/);
});

test("twelve minutes is up when nobody's on the phone, not in the middle of a call", async () => {
  let now = Date.now();
  const home = await mkdtemp(join(tmpdir(), "gary-")),
    fleet = new LocalFleet(home, { MIND: "pretend", PACE: "0", PRETEND_MS: "150" });
  const visits = new Visits({ fleet, seal: (s) => sealFive(search, s), now: () => now }),
    v = visits.open("me");
  v.watchers = 1;
  await until(v.feed, "arrived");
  now += 11.9 * 60_000;
  visits.need(v.id, "whose boiler is broken");
  visits.pitch(v.id, SAY);
  await until(v.feed, "heard");
  now += 60_000;
  await visits.sweep();
  await until(v.feed, "result");
  while (v.busy) await new Promise((r) => setTimeout(r, 5));
  await visits.sweep();
  assert.throws(() => visits.get(v.id), /over/);
  await visits.closeAll();
  assert.deepEqual(await fleet.living(), []);
});
test("when Fly is slow to destroy things, sweeps don't pile up", async () => {
  let calls = 0;
  const slow = async () => {
    calls++;
    await new Promise((r) => setTimeout(r, 100));
    throw new Error("destroy took too long");
  };
  const visits = new Visits({
    fleet: {
      copy: () => Promise.reject(new Error("no")),
      destroy: slow,
      living: async () => ["a", "b", "c"].map((n) => ({ name: `take-${n}-gary`, madeAt: 0 })),
    },
    seal: (s) => sealFive(search, s),
  });
  await Promise.all([visits.sweep(), visits.sweep(), visits.sweep()]);
  assert.equal(calls, 3);
});
test("someone who says they want to die is given people to ring, and Gary never hears it", async () => {
  const { visits } = await setup(),
    v = visits.open("me");
  await until(v.feed, "arrived");
  for (const say of [
    () => visits.pitch(v.id, { kind: "text", text: "I lost my job. I'm going to kill myself." }),
    () => visits.need(v.id, "I just want to die"),
  ])
    assert.throws(say, /116 123.*988.*findahelpline\.com/);
  assert.equal(v.pitched, null);
  assert.equal(v.needed, null);
  await visits.closeAll();
});

test("the porter only ever destroys copies", async () => {
  const { fleet } = await setup();
  for (const name of ["gary-mold", "linda-mold", "gary-original", "porter", "take-../x"])
    await assert.rejects(fleet.destroy(name), /only touches copies/);
});

test("a copy that dies mid-hearing ends in a clear message with nothing left running", async () => {
  const { visits, fleet } = await setup();
  const v = visits.open("me");
  await until(v.feed, "arrived");
  await fleet.destroy(v.linda!.name);
  visits.need(v.id, "whose boiler is broken");
  visits.pitch(v.id, SAY);
  await until(v.feed, "problem");
  await visits.closeAll();
  assert.deepEqual(await fleet.living(), []);
});

test("a visit that breaks is free, but only a few times an hour", async () => {
  const { visits, fleet } = await setup({ visitsPerVisitorHour: 1 });
  for (let i = 0; i < 3; i++) {
    const v = visits.open("me");
    await until(v.feed, "arrived");
    await fleet.destroy(v.gary!.name);
    visits.need(v.id, "whose boiler is broken");
    visits.pitch(v.id, SAY);
    await until(v.feed, "problem");
    while (v.busy) await new Promise((r) => setTimeout(r, 5));
    await visits.end(v.id);
  }
  const v = visits.open("me");
  await until(v.feed, "arrived");
  assert.throws(() => visits.open("me"), /this hour/);
  await visits.closeAll();
  assert.deepEqual(await fleet.living(), []);
});
