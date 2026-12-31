import { test } from "node:test";
import assert from "node:assert/strict";
import type { ChildProcess } from "node:child_process";
import { createServer } from "node:http";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { VisitEvent } from "../../packages/shared/messages.ts";
import type { Take } from "../../packages/shared/takes.ts";
import { Feed } from "../common/server.ts";
import { boxLocal } from "../../evals/box-local.ts";
import { program } from "../local.ts";
import { freePort } from "../porter/fleet.ts";

const people = ["whose tap drips", "who can't sleep", "whose dog bites", "whose roof leaks", "who is lost"].map(
  (someone, i) => ({ id: `aaaaaaa${i}`, someone, area: "" }),
);
/** A porter that plays out a visit as soon as it has a pitch and someone who needs it. */
async function fakePorter() {
  const visits = new Map<string, { feed: Feed<VisitEvent>; need: string; type: string; lane: string; left: boolean }>();
  let n = 0,
    silent = false;
  const say = (id: string, asset: string, text: string, right: number) => {
    const f = visits.get(id)!.feed;
    for (const e of [
      { type: "arrived", asset, gary: "g", linda: "l", copiedAt: "2026-12-27T10:00:00Z", tookMs: 900, waitedMs: 0 },
      { type: "heard", words: text.split(" ").map((t, i) => ({ text: t, startMs: i, endMs: i + 1 })), cut: false },
      { type: "wrote", note: { kind: "got", text: "Fixes taps", quote: "fix taps", phrase: 0 } },
      { type: "wrote", note: { kind: "lost", words: "SSO", phrase: 0 } },
      { type: "voicemail", text: "Met someone today who fixes taps.", audio: null, tries: 1 },
      {
        type: "result",
        verdict: { choices: [], right, sent: people[right ? 0 : 1]!.id, line: "Taps, clearly." },
        yours: people[0]!.id,
        people: [{ ...people[0]!, someone: visits.get(id)!.need || "whose tap drips" }, ...people.slice(1)],
      },
    ] as VisitEvent[])
      f.push(e);
  };
  const server = createServer(async (req, res) => {
    const parts: Buffer[] = [];
    for await (const c of req) parts.push(c as Buffer);
    const body = Buffer.concat(parts),
      json = (code: number, b: unknown) =>
        res.writeHead(code, { "content-type": "application/json" }).end(JSON.stringify(b));
    if (req.url === "/status") return json(200, { working: 0, queued: 0 });
    if (req.url === "/visits") {
      const id = String(++n).padStart(16, "0");
      visits.set(id, { feed: new Feed(), need: "", type: "", lane: JSON.parse(body.toString()).lane, left: false });
      return json(201, { id });
    }
    const [, id, what] = req.url!.match(/^\/visits\/([0-9a-f]+)\/(\w+)/)!,
      v = visits.get(id!)!;
    if (what === "events") {
      res.writeHead(200);
      for await (const e of v.feed.read(0)) res.write(JSON.stringify(e) + "\n");
      return res.end();
    }
    if (what === "need") v.need = JSON.parse(body.toString()).someone;
    if (what === "pitch") {
      v.type = String(req.headers["content-type"]);
      if (silent) v.feed.push({ type: "problem", message: "I couldn't hear anything.", canRetry: true });
      else say(id!, `A${id!.slice(-1)}`, "I fix taps", 5);
    }
    if (what === "leave") {
      v.left = true;
      v.feed.close();
    }
    json(200, { ok: true });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return {
    url: `http://127.0.0.1:${(server.address() as { port: number }).port}`,
    visits,
    say,
    quiet: (on: boolean) => (silent = on),
    stop: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}
async function site(env: Record<string, string>): Promise<{ base: string; home: string; child: ChildProcess }> {
  const home = env.WEB_HOME ?? (await mkdtemp(join(tmpdir(), "site-"))),
    { base, child } = await program("web", { NO_CONNECTORS: "1", ...env, WEB_HOME: home });
  return { base, home, child };
}
const get = async (url: string) => (await fetch(url)).json() as Promise<any>;
const post = (url: string, body: unknown = {}, headers: Record<string, string> = {}) =>
  fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
const until = async (ok: () => Promise<boolean>) => {
  for (let i = 0; i < 100; i++) {
    if (await ok()) return;
    await new Promise((r) => setTimeout(r, 40));
  }
  throw new Error("it never happened");
};

test("the office keeps your takes, publishes only what you choose, and hears memos from Box", async (t) => {
  const porter = await fakePorter(),
    account = await mkdtemp(join(tmpdir(), "box-")),
    box = await boxLocal(account),
    counterPort = await freePort();
  const shop = await site({ PORTER_URL: porter.url, COUNTER_PORT: String(counterPort) });
  const env = {
    PORTER_URL: porter.url,
    OFFICE: "on",
    COUNTER_URL: `http://127.0.0.1:${counterPort}`,
    BOX_URL: box.url,
  };
  let mine = await site(env);
  t.after(() => {
    shop.child.kill("SIGKILL");
    mine.child.kill("SIGKILL");
    porter.stop();
    box.server.close();
  });

  await t.test("every telling is kept, and the public page learns only the number", async () => {
    const { id } = (await (await post(`${mine.base}/api/visit`)).json()) as { id: string };
    assert.equal(porter.visits.get(id)!.lane, "owner");
    porter.say(id, "AAA", "We do SSO for taps", 2);
    porter.say(id, "AAA", "I fix taps", 5);
    await until(async () => (await get(`${mine.base}/api/office`)).takes.length === 2);
    const o = (await get(`${mine.base}/api/office`)) as {
      takes: Take[];
      never: Array<{ words: string; times: number }>;
    };
    assert.deepEqual(
      o.takes.map((x) => [x.words, x.right, x.first]),
      [
        ["I fix taps", 5, false],
        ["We do SSO for taps", 2, true],
      ],
    );
    assert.deepEqual(o.never, [{ words: "SSO", times: 2 }]);
    await until(async () => (await get(`${shop.base}/api/takes`)).count === 2);
    assert.deepEqual((await get(`${shop.base}/api/takes`)).takes, []);
  });
  await t.test("publishing one shows that one, and taking it back removes it", async () => {
    const [last] = (await get(`${mine.base}/api/office`)).takes as Take[];
    assert.deepEqual(await (await post(`${mine.base}/api/office/takes/${last!.id}`, { published: true })).json(), {
      ok: true,
      reached: true,
    });
    const p = await get(`${shop.base}/api/takes`);
    assert.equal(p.takes.length, 1);
    assert.equal(p.takes[0].words, "I fix taps");
    assert.equal(p.takes[0].notes, undefined);
    await post(`${mine.base}/api/office/takes/${last!.id}`, { published: false });
    assert.equal((await get(`${shop.base}/api/takes`)).takes.length, 0);
    // Two clicks in the same moment both count.
    const both = (await get(`${mine.base}/api/office`)).takes as Take[];
    for (let i = 0; i < 10; i++) {
      const rs = await Promise.all(
        both.map((x) =>
          post(`${mine.base}/api/office/takes/${x.id}`, { published: i % 2 === 0 }).then((r) => r.json()),
        ),
      );
      assert.ok(rs.every((r) => (r as { reached: boolean }).reached));
    }
    assert.equal((await get(`${shop.base}/api/takes`)).takes.length, 0);
    assert.equal(
      (
        await post(
          `${mine.base}/api/office/takes/${last!.id}`,
          { published: true },
          { origin: "https://elsewhere.example" },
        )
      ).status,
      403,
    );
  });
  await t.test("the public site has no office, and its second door checks what it's given", async () => {
    assert.equal((await fetch(`${shop.base}/api/office`)).status, 404);
    assert.equal((await fetch(`${shop.base}/published`, { method: "PUT", body: "{}" })).status, 404);
    for (const bad of ["{}", '{"count":1,"since":"","takes":[{"id":"x"}]}', '{"count":-1,"since":"","takes":[]}'])
      assert.equal(
        (await fetch(`http://127.0.0.1:${counterPort}/published`, { method: "PUT", body: bad })).status,
        400,
        bad,
      );
  });
  await t.test("each take is a page in Box too", async () => {
    await until(async () => (await readdir(join(account, "From Gary")).catch(() => [])).length >= 1);
    const [name] = await readdir(join(account, "From Gary"));
    assert.match(name!, /^\d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d \d out of 5\.md$/);
    assert.match(
      await readFile(join(account, "From Gary", name!), "utf8"),
      /\*\*Gary told her:\*\* "Met someone today who fixes taps\."/,
    );
  });
  await t.test("a memo is told once, with who needs it from its name or from what you said before", async () => {
    await mkdir(join(account, "For Gary"), { recursive: true });
    await writeFile(join(account, "For Gary", "New Recording 4.m4a"), Buffer.alloc(3000, 1));
    await writeFile(join(account, "For Gary", "shopping.txt"), "milk");
    const file = join(account, "For Gary", "who needs me.txt");
    assert.match(
      ((await (await post(`${mine.base}/api/office/check`)).json()) as { note: string }).note,
      /is waiting\. Finish the line in “who needs me\.txt” first/,
    );
    assert.match(await readFile(file, "utf8"), /^# Gary reads this[^]*\nSomeone \n$/, "one is left there to finish");
    await writeFile(file, (await readFile(file, "utf8")).replace(/Someone \n$/, "Someone whose tap drips\r\n"));
    await writeFile(join(account, "For Gary", "whose sink is blocked.m4a"), Buffer.alloc(3000, 2));
    assert.deepEqual(await (await post(`${mine.base}/api/office/check`)).json(), { told: 2, note: "Told 2 Garys." });
    assert.deepEqual(await (await post(`${mine.base}/api/office/check`)).json(), { told: 0, note: "Nothing new." });
    const memos = ((await get(`${mine.base}/api/office`)).takes as Take[]).filter((x) => x.from === "memo");
    assert.deepEqual(memos.map((m) => m.need).sort(), ["whose sink is blocked", "whose tap drips"]);
    const used = [...porter.visits.values()].slice(-2);
    assert.ok(
      used.every((v) => v.type === "audio/mp4" && v.left),
      "each visit is ended, so its computers go",
    );
  });
  await t.test("the file in Box is what Gary goes by, until you throw it away", async () => {
    const file = join(account, "For Gary", "who needs me.txt"),
      check = async () =>
        (await (await post(`${mine.base}/api/office/check`)).json()) as { told: number; note: string },
      office = () => get(`${mine.base}/api/office`);
    assert.deepEqual(
      [(await office()).need, (await office()).note],
      ["whose tap drips", { name: "who needs me.txt", ok: true }],
    );
    assert.equal(
      (await post(`${mine.base}/api/office/need`, { someone: "whose dog bites" })).status,
      409,
      "there's only one place to change it",
    );
    await writeFile(file, "\uFEFF# a note to myself\n\nsomeone   whose dog bites\nand this is ignored\n");
    assert.match((await check()).note, /^Gary has read “who needs me\.txt”\.$/);
    assert.equal((await office()).need, "whose dog bites");
    // He'd rather wait than guess, but a memo that says it in its name still goes.
    await writeFile(file, "# nothing yet\nSomeone\n");
    await writeFile(join(account, "For Gary", "A New Recording 6.m4a"), Buffer.alloc(3000, 6));
    await writeFile(join(account, "For Gary", "who can't sleep.m4a"), Buffer.alloc(3000, 7));
    const half = await check();
    assert.equal(half.told, 1);
    assert.match(half.note, /^Told 1 Gary\. A New Recording 6\.m4a is waiting/);
    assert.equal((await office()).note.ok, false);
    await writeFile(file, `Someone ${"x".repeat(9000)}`);
    assert.match((await check()).note, /is waiting/);
    await writeFile(file, "Someone who is lost");
    assert.equal((await check()).told, 1);
    assert.equal((await office()).takes[0].need, "who is lost");
    await rm(file);
    await check();
    await check();
    assert.ok(!(await readdir(join(account, "For Gary"))).includes("who needs me.txt"), "it isn't put back");
    assert.deepEqual([(await office()).need, (await office()).note], ["who is lost", null]);
    assert.equal((await post(`${mine.base}/api/office/need`, { someone: "someone whose tap drips" })).status, 200);
    await writeFile(file, "Someone whose roof leaks");
    await check();
  });
  await t.test("a silent memo says so and isn't tried forever", async () => {
    porter.quiet(true);
    await writeFile(join(account, "For Gary", "New Recording 5.m4a"), Buffer.alloc(3000, 3));
    assert.match(
      ((await (await post(`${mine.base}/api/office/check`)).json()) as { note: string }).note,
      /couldn't hear anything/,
    );
    assert.deepEqual(await (await post(`${mine.base}/api/office/check`)).json(), { told: 0, note: "Nothing new." });
  });
  await t.test("it all survives a restart, and Box was never asked for anything it wouldn't do", async () => {
    const before = await get(`${mine.base}/api/office`);
    mine.child.kill("SIGKILL");
    mine = await site({ ...env, WEB_HOME: mine.home });
    const after = await get(`${mine.base}/api/office`);
    assert.deepEqual(
      [after.takes, after.need, after.note, after.memos],
      [before.takes, before.need, before.note, before.memos],
    );
    assert.ok(
      box.asked.every((a) =>
        /^GET \/2\.0\/(folders|files)\/|^POST \/2\.0\/folders$|^POST \/upload\/files\/content$/.test(a),
      ),
    );
  });
});
