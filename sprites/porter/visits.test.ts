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
const opened: Visits[] = []; after(() => Promise.all(opened.map((v) => v.closeAll())));
const SAY = { kind: "text" as const, text: "I'm a plumber. I fix leaking pipes and broken boilers, and I come out at weekends." };
async function setup(limits = {}) {
  const home = await mkdtemp(join(tmpdir(), "gary-"));
  const fleet = new LocalFleet(home, { MIND: "pretend", PACE: "0", PRETEND_MS: "5" });
  const visits = new Visits({ fleet, seal: (s) => sealFive(search, s), limits }); opened.push(visits);
  return { home, fleet, visits };
}
async function until(feed: { read(): AsyncIterable<VisitEvent> }, type: VisitEvent["type"], n = 1) { const seen: VisitEvent[] = []; for await (const e of feed.read()) { seen.push(e); if (e.type === "problem" && type !== "problem") throw new Error(e.message); if (e.type === type && --n === 0) return seen; } throw new Error(`never saw ${type}: ${seen.map((e) => e.type)}`); }

test("a whole visit: copied, heard, sealed first, decided, destroyed", async () => {
  const { visits, fleet, home } = await setup(), logs: string[] = [], destroy = fleet.destroy.bind(fleet);
  // Her log goes when she does, so it's read on the way out.
  fleet.destroy = async (name) => { if (name.endsWith("-linda")) logs.push(await readFile(join(home, name, "arrivals.log"), "utf8")); await destroy(name); };
  const v = visits.open("me");
  visits.pitch(v.id, SAY); visits.need(v.id, "Someone whose boiler is broken and the pipes are leaking.");
  const seen = await until(v.feed, "result");
  const order = seen.map((e) => e.type);
  for (const [a, b] of [["arrived", "sealed"], ["sealed", "heard"], ["heard", "voicemail"], ["voicemail", "result"]] as const) assert.ok(order.indexOf(a) < order.indexOf(b), `${a} before ${b}`);
  const result = seen.at(-1)!; assert.ok(result.type === "result");
  assert.equal(result.verdict.choices.length, 5); assert.equal(result.verdict.right, 5);
  assert.equal(order.filter((t) => t === "choice").length, 5);

  const sealed = seen.find((e) => e.type === "sealed")!; assert.ok(sealed.type === "sealed");
  for (const p of sealed.people) { assert.match(p.id, /^[0-9a-f]{8}$/, "nothing marks the visitor's person"); assert.equal(p.area, ""); }

  await until(v.feed, "destroyed");
  // Linda's log: two arrivals, nothing else, and nothing the stranger said.
  assert.deepEqual(logs.map((log) => log.trim().split("\n").map((l) => l.slice(25))), [["five people, sealed", "one voicemail, from Gary"]]);
  await until(v.feed, "next-ready");
  assert.deepEqual((await fleet.living()).map((c) => c.name.split("-").at(-1)), ["gary", "gary"], "Linda goes first. Gary waits, and so does the next one");
  await visits.end(v.id);
  assert.deepEqual(await fleet.living(), []); assert.deepEqual(await readdir(home), [], "and their folders go with them, notebook and all");
});

test("a Gary who's never met you: the last one is destroyed, the next hears it with an empty notebook", async () => {
  const { visits, fleet, home } = await setup();
  const v = visits.open("me"); visits.need(v.id, "whose boiler is broken"); visits.pitch(v.id, SAY);
  const before = await until(v.feed, "next-ready"); while (v.busy) await new Promise((r) => setTimeout(r, 10));
  const first = v.gary!.name, next = v.next!.name; assert.notEqual(first, next);
  assert.throws(() => visits.pitch(v.id, SAY), /already heard/);
  visits.fresh(v.id, { kind: "text", text: "I mend boilers and I come on Saturdays." });
  const all = await until(v.feed, "result", 2);
  assert.equal(v.gary!.name, next); assert.ok(!(await fleet.living()).some((c) => c.name === first));
  assert.doesNotMatch(await readFile(join(home, next, "notebook.txt"), "utf8"), /plumber/);
  const five = all.filter((e) => e.type === "sealed").map((e) => e.people.map((p) => p.id).sort()); assert.deepEqual(five[0], five[1]);
  assert.ok(all.slice(before.length).some((e) => e.type === "arrived" && e.gary === next));
  // Asked for before he's here, the third one is waited for. There isn't a fourth.
  while (v.busy) await new Promise((r) => setTimeout(r, 1));
  visits.fresh(v.id, SAY); assert.throws(() => visits.fresh(v.id, SAY), /still listening/); await until(v.feed, "result", 3); while (v.busy) await new Promise((r) => setTimeout(r, 10));
  assert.throws(() => visits.fresh(v.id, SAY), /all the Garys/);
  const met = v.feed.past.flatMap((e) => (e.type === "arrived" ? [e.gary] : [])); assert.equal(new Set(met).size, 3, "a different one each time");
  await visits.closeAll(); assert.deepEqual(await fleet.living(), []);
});

test("she rings back before the answer is shown, and asks when she can't tell", async () => {
  const { visits, fleet } = await setup();
  const v = visits.open("me"); visits.need(v.id, "whose boiler is broken"); visits.pitch(v.id, { kind: "text", text: "We leverage synergistic paradigms for omnichannel stakeholders." });
  const seen = await until(v.feed, "result"), said = seen.at(-2)!, result = seen.at(-1)!; assert.ok(said.type === "said" && result.type === "result");
  assert.equal(result.verdict.sent, null); assert.equal(said.line, "Ask them what they actually do, love, and who for."); assert.equal(said.line, result.verdict.line);
  assert.equal(seen.filter((e) => e.type === "choice").length, 5);
  await visits.closeAll(); assert.deepEqual(await fleet.living(), []);
});

test("a Gary hears one stranger, once", async () => {
  const { fleet } = await setup(), g = await fleet.copy("gary", "take-only-gary"), l = await fleet.copy("linda", "take-only-linda");
  const tell = (code: string) => fetch(`${g.url}/hear`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "text", code, linda: l.url, text: SAY.text }) });
  const first = await tell("0123456789abcdef0"); assert.equal(first.status, 200); await first.text(); assert.equal((await tell("another-code-entirely")).status, 409);
  await fleet.destroy(g.name); await fleet.destroy(l.name);
});

test("busy: the rest queue, and the limits hold", async () => {
  const { visits, fleet } = await setup({ atOnce: 2, visitsPerVisitorHour: 3, waitingGarys: 8, judgePerDay: 2 });
  const vs = ["a", "b", "c"].map((who) => visits.open(who));
  assert.equal(visits.status().working, 2); assert.equal(visits.status().queued, 1);
  assert.ok(vs[2]!.feed.past.some((e) => e.type === "queued"));
  const judge = visits.open("j", "judge");
  assert.deepEqual([judge, vs[2]!].map((v) => v.feed.past.flatMap((e) => (e.type === "queued" ? [e.ahead] : [])).at(-1)), [1, 2], "a judge goes to the front");
  await Promise.all([...vs, judge].map((v) => until(v.feed, "arrived")));
  assert.equal((await fleet.living()).length, 8);
  visits.open("a"); visits.open("a"); assert.throws(() => visits.open("a"), /three Garys/);
  assert.throws(() => visits.open("z"), /spare computer/);
  visits.open("j", "judge"); assert.equal(visits.status().open, 7, "two places are kept for judges");
  assert.throws(() => visits.open("j", "judge"), /spare computer/, "a link that's had its share for the day waits like anyone else");
  await new Promise((r) => setTimeout(r, 600)); await visits.closeAll(); assert.deepEqual(await fleet.living(), []);
});

test("quiet and forgotten computers are swept up", async () => {
  let now = Date.now(); const home = await mkdtemp(join(tmpdir(), "gary-"));
  const fleet = new LocalFleet(home, { MIND: "pretend", PACE: "0" });
  const visits = new Visits({ fleet, seal: (s) => sealFive(search, s), now: () => now }); opened.push(visits);
  const v = visits.open("me"); await until(v.feed, "arrived");
  await fleet.copy("gary", "take-orphan-gary");
  await visits.sweep(); assert.equal((await fleet.living()).length, 3, "nothing is swept too early");
  now += 119_000; await visits.sweep(); assert.deepEqual((await fleet.living()).map((c) => c.name.split("-")[1] === "orphan"), [false, false], "a phone that's looking at something else gets two minutes. A copy nobody owns doesn't");
  v.watchers = 1; now += 100_000; await visits.sweep(); assert.equal((await fleet.living()).length, 2, "an open page gets longer, to think");
  visits.get(v.id); now += 239_000; await visits.sweep(); assert.equal((await fleet.living()).length, 2, "typing starts the clock again");
  now += 2000; await visits.sweep();
  assert.deepEqual(await fleet.living(), []); assert.throws(() => visits.get(v.id), /over/);
});

test("twelve minutes is up when nobody's on the phone, not in the middle of a call", async () => {
  let now = Date.now(); const home = await mkdtemp(join(tmpdir(), "gary-")), fleet = new LocalFleet(home, { MIND: "pretend", PACE: "0", PRETEND_MS: "150" });
  const visits = new Visits({ fleet, seal: (s) => sealFive(search, s), now: () => now }), v = visits.open("me"); v.watchers = 1; await until(v.feed, "arrived");
  now += 11.9 * 60_000; visits.need(v.id, "whose boiler is broken"); visits.pitch(v.id, SAY); await until(v.feed, "heard");
  now += 60_000; await visits.sweep(); await until(v.feed, "result"); while (v.busy) await new Promise((r) => setTimeout(r, 5));
  await visits.sweep(); assert.throws(() => visits.get(v.id), /over/); await visits.closeAll(); assert.deepEqual(await fleet.living(), []);
});
test("when Fly is slow to destroy things, sweeps don't pile up", async () => {
  let calls = 0; const slow = async () => { calls++; await new Promise((r) => setTimeout(r, 100)); throw new Error("destroy took too long"); };
  const visits = new Visits({ fleet: { copy: () => Promise.reject(new Error("no")), destroy: slow, living: async () => ["a", "b", "c"].map((n) => ({ name: `take-${n}-gary`, madeAt: 0 })) }, seal: (s) => sealFive(search, s) });
  await Promise.all([visits.sweep(), visits.sweep(), visits.sweep()]); assert.equal(calls, 3);
});
test("someone who says they want to die is given people to ring, and Gary never hears it", async () => {
  const { visits } = await setup(), v = visits.open("me"); await until(v.feed, "arrived");
  for (const say of [() => visits.pitch(v.id, { kind: "text", text: "I lost my job. I'm going to kill myself." }), () => visits.need(v.id, "I just want to die")]) assert.throws(say, /116 123.*988.*findahelpline\.com/);
  assert.equal(v.pitched, null); assert.equal(v.needed, null); await visits.closeAll();
});

test("the porter only ever destroys copies", async () => {
  const { fleet } = await setup();
  for (const name of ["gary-mold", "linda-mold", "gary-original", "porter", "take-../x"]) await assert.rejects(fleet.destroy(name), /only touches copies/);
});

test("a copy that dies mid-hearing ends in a clear message with nothing left running", async () => {
  const { visits, fleet } = await setup();
  const v = visits.open("me"); await until(v.feed, "arrived");
  await fleet.destroy(v.linda!.name);
  visits.need(v.id, "whose boiler is broken"); visits.pitch(v.id, SAY);
  await until(v.feed, "problem"); await visits.closeAll(); assert.deepEqual(await fleet.living(), []);
});

test("a visit that breaks is free, but only a few times an hour", async () => {
  const { visits, fleet } = await setup({ visitsPerVisitorHour: 1 });
  for (let i = 0; i < 3; i++) {
    const v = visits.open("me"); await until(v.feed, "arrived"); await fleet.destroy(v.gary!.name);
    visits.need(v.id, "whose boiler is broken"); visits.pitch(v.id, SAY); await until(v.feed, "problem"); while (v.busy) await new Promise((r) => setTimeout(r, 5)); await visits.end(v.id);
  }
  const v = visits.open("me"); await until(v.feed, "arrived"); assert.throws(() => visits.open("me"), /three Garys|this hour/);
  await visits.closeAll(); assert.deepEqual(await fleet.living(), []);
});
