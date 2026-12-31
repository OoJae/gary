import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import type { Day } from "../../packages/shared/day.ts";
import { freePort } from "../porter/fleet.ts";
import { savedAs } from "./home.ts";

const kids: ChildProcess[] = [];
after(() => kids.forEach((k) => k.kill("SIGKILL")));
const day = (date: string, diary = "Looked for the roof keys."): Day => ({
  date,
  diary,
  sticky: "roof keys??",
  ads: [{ price: "£640", title: "38-inch <b>ride-on</b>", by: "hedge_and_ledge", text: "Seat has a rip." }],
  reply: { ad: 0, text: "Is it still going?" },
});

async function gary(name: string) {
  const dir = await mkdtemp(join(tmpdir(), "gary-home-")),
    port = await freePort(),
    home = await freePort();
  // Stands in for Fly's own command, and counts how often it's asked.
  await writeFile(
    join(dir, "save.mjs"),
    `import { appendFileSync, readFileSync } from "node:fs"; appendFileSync(${JSON.stringify(join(dir, "saves"))}, process.argv[2] + "\\n"); const id = "v" + readFileSync(${JSON.stringify(join(dir, "saves"))}, "utf8").trim().split("\\n").length; const say = (type, data) => console.log(JSON.stringify({ type, data })); say("info", "Creating checkpoint..."); if (process.argv[2].includes("13-01")) say("error", "no room"); else console.log(JSON.stringify({ history: [{ parent_id: null, volume_id: "s2-x-rootfs-y" }], id: "cp:czIteC1yb290ZnMteQ:" + id, type: "checkpoint" }));`,
  );
  const k = spawn(process.execPath, [fileURLToPath(new URL("./main.ts", import.meta.url))], {
    stdio: ["ignore", "ignore", "inherit"],
    env: {
      ...process.env,
      SPRITE_NAME: name,
      PORT: String(port),
      HOME_PORT: String(home),
      GARY_LIFE: join(dir, "life"),
      GARY_HOME: join(dir, "desk"),
      NO_CONNECTORS: "1",
      SAVE_COMMAND: `${process.execPath} ${join(dir, "save.mjs")}`,
    },
  });
  kids.push(k);
  const health = async () =>
    (await fetch(`http://127.0.0.1:${port}/health`)).json() as Promise<{
      today: string | null;
      saved?: { id: string } | null;
      day?: Day;
    }>;
  for (let i = 0; ; i++) {
    try {
      await health();
      break;
    } catch (e) {
      if (i > 100) throw e;
      await new Promise((r) => setTimeout(r, 80));
    }
  }
  const send = (d: unknown) =>
    fetch(`http://127.0.0.1:${home}/home`, {
      method: "PUT",
      body: JSON.stringify(d),
      headers: { "content-type": "application/json" },
    });
  return {
    dir,
    health,
    send,
    saves: async () => (await readFile(join(dir, "saves"), "utf8").catch(() => "")).trim().split("\n").filter(Boolean),
  };
}

test("the mold moves a day in, saves itself once, and says so", async () => {
  const g = await gary("gary-mold");
  assert.equal((await g.health()).today, null);
  const r = await g.send(day("2026-12-28"));
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { id: "v1", date: "2026-12-28" });
  const h = await g.health();
  assert.equal(h.today, "2026-12-28");
  assert.equal(h.saved?.id, "v1");
  assert.equal(h.day?.sticky, "roof keys??");
  await g.send(day("2026-12-28"));
  assert.equal((await g.saves()).length, 1, "the same day twice is one save");
  await g.send(day("2026-12-29"));
  assert.equal((await g.health()).saved?.id, "v2");
  assert.equal((await g.send(day("2026-13-01"))).status, 500);
  assert.equal((await g.health()).saved?.id, "v2", "a save that failed isn't offered to anyone");
  await g.send(day("2026-12-29"));
  const page = await readFile(join(g.dir, "life/mowers.html"), "utf8");
  assert.match(page, /facilities_g/);
  assert.ok(!page.includes("<b>ride-on</b>"), "what he reads can't become part of the page");
  assert.ok(!page.includes("mossy_dave"), "yesterday's adverts are gone");
});
test("the mold only takes one of Gary's days", async () => {
  const g = await gary("gary-mold");
  for (const bad of [{}, { ...day("2026-12-28"), diary: "x".repeat(900) }, { ...day("28 December") }])
    assert.equal((await g.send(bad)).status, 400);
  assert.equal((await g.saves()).length, 0);
});
test("a copy refuses, and never says what the mold saved", async () => {
  const g = await gary("take-abc123-gary");
  assert.equal((await g.send(day("2026-12-28"))).status, 403);
  assert.equal((await g.saves()).length, 0);
  assert.ok(!("saved" in (await g.health())));
});
test("what Fly prints after saving, newer and older", () => {
  assert.equal(
    savedAs('{"history":[{"parent_id":null,"volume_id":"s2-x"}],"id":"cp:czIteC1y:v12","type":"checkpoint"}\n'),
    "v12",
  );
  assert.equal(savedAs('{"id":"ready-202612281015","type":"checkpoint"}'), "ready-202612281015");
  assert.equal(
    savedAs(
      '{"type":"info","data":"Creating checkpoint..."}\n{"type":"info","data":"  ID: v3"}\n{"type":"complete","data":"Checkpoint v3 created successfully"}',
    ),
    "v3",
  );
  assert.equal(savedAs('{"type":"info","data":"  ID: v3"}\n{"type":"error","data":"no room"}'), null);
  assert.equal(savedAs('{"id":"cp:czIteC1y:","type":"checkpoint"}'), null);
  assert.equal(savedAs(""), null);
});
