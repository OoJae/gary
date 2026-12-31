import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { Newest } from "./newest.ts";

const shut: Array<() => void> = [];
after(() => shut.forEach((f) => f()));
const answering = async (body: () => unknown) => {
  const s = createServer((_q, r) => {
    r.setHeader("content-type", "application/json");
    r.end(JSON.stringify(body()));
  });
  await new Promise<void>((ok) => s.listen(0, "127.0.0.1", ok));
  shut.push(() => s.close());
  return `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
};
const day = (date: string) => ({
  date,
  diary: `It was ${date}.`,
  sticky: "roof keys??",
  ads: [{ price: "£1", title: "t", by: "b", text: "x" }],
  reply: null,
});
async function setup() {
  const state = {
    mold: { saved: null as { id: string; date: string } | null, day: null as unknown },
    wakesOn: "2026-12-28",
    made: [] as string[],
    gone: [] as string[],
    breaks: false,
  };
  const mold = await answering(() => state.mold),
    copy = await answering(() => ({ today: state.wakesOn })),
    file = join(await mkdtemp(join(tmpdir(), "newest-")), "newest.json");
  const fleet = {
    copy: async (who: "gary" | "linda", name: string, saved?: string) => {
      state.made.push(`${name} ${saved}`);
      if (state.breaks) throw new Error("the copy never woke up");
      return { name, who, url: copy, screen: null, copiedAt: "", tookMs: 1 };
    },
    destroy: async (name: string) => {
      state.gone.push(name);
    },
  };
  return { state, open: (first = "ready-1") => Newest.open({ file, mold, fleet, first }) };
}

test("a new morning is tried once, then used, and remembered after a restart", async () => {
  const { state, open } = await setup(),
    n = await open();
  assert.equal(await n.look(), "nothing new");
  assert.equal(n.id, "ready-1");
  state.mold = { saved: { id: "v7", date: "2026-12-28" }, day: day("2026-12-28") };
  assert.equal(await n.look(), "switched to v7");
  assert.equal(n.id, "v7");
  assert.equal(n.days[0]?.diary, "It was 2026-12-28.");
  assert.match(state.made[0]!, /^take-[0-9a-f]{6}-gary v7$/);
  assert.deepEqual(state.gone, [state.made[0]!.split(" ")[0]], "the test copy is destroyed");
  assert.equal(await n.look(), "nothing new");
  assert.equal((await open()).id, "v7");
  assert.equal(state.made.length, 1);
});
test("a save that doesn't wake up, or wakes up on the wrong day, is never used, and after three tries it's left alone", async () => {
  for (const break_ of [
    (s: { breaks: boolean }) => {
      s.breaks = true;
    },
    (s: { wakesOn: string }) => {
      s.wakesOn = "2026-12-27";
    },
  ]) {
    const { state, open } = await setup(),
      n = await open();
    break_(state);
    state.mold = { saved: { id: "v8", date: "2026-12-28" }, day: day("2026-12-28") };
    for (let go = 1; go <= 3; go++) {
      await assert.rejects(n.look(), /stayed with ready-1/);
      assert.equal(n.id, "ready-1");
      assert.equal(n.days.length, 0);
      assert.equal(state.gone.length, go);
    }
    assert.match(await n.look(), /didn't work before/);
    assert.match(await (await open()).look(), /didn't work before/);
    assert.equal(state.made.length, 3, "and isn't tried every hour for good");
  }
});
test("one unlucky copy on a good morning doesn't cost him the day", async () => {
  const { state, open } = await setup(),
    n = await open();
  state.breaks = true;
  state.mold = { saved: { id: "v9", date: "2026-12-28" }, day: day("2026-12-28") };
  await assert.rejects(n.look(), /stayed with ready-1/);
  state.breaks = false;
  assert.equal(await n.look(), "switched to v9");
  assert.equal(n.days[0]?.date, "2026-12-28");
});
test("new code starts from its own save, not yesterday's, and keeps the diary", async () => {
  const { state, open } = await setup(),
    n = await open();
  state.mold = { saved: { id: "v7", date: "2026-12-28" }, day: day("2026-12-28") };
  await n.look();
  const later = await open("ready-2");
  assert.equal(later.id, "ready-2");
  assert.equal(later.days.length, 1);
});
test("a deploy just after his morning still puts that morning on the front page", async () => {
  const { state, open } = await setup(),
    n = await open();
  state.mold = { saved: { id: "v7", date: "2026-12-28" }, day: day("2026-12-28") };
  await n.look();
  state.mold = { saved: null, day: day("2026-12-29") };
  assert.equal(await n.look(), "nothing new", "not until copies are made from the new code");
  const later = await open("ready-2");
  assert.match(await later.look(), /2026-12-29 came with the new code/);
  assert.equal(later.id, "ready-2");
  assert.deepEqual(
    later.days.map((d) => d.date),
    ["2026-12-29", "2026-12-28"],
  );
  assert.equal(await later.look(), "nothing new");
  assert.equal(state.made.length, 1, "nothing was copied to find that out");
});
