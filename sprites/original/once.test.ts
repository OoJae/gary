import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const run = (script: string, args: string[], env: Record<string, string>) =>
  new Promise<{ code: number | null; out: string; err: string }>((ok) => {
    const p = spawn(process.execPath, [fileURLToPath(new URL(script, import.meta.url)), ...args], {
      env: { ...process.env, MIND: "pretend", ...env },
    });
    let out = "",
      err = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.on("close", (code) => ok({ code, out, err }));
  });

test("he can be told once, the five are sealed once, and nothing of his reaches the copies afterwards", async () => {
  const dir = await mkdtemp(join(tmpdir(), "once-")),
    env = { ORIGINAL_HOME: join(dir, "original"), PORTER_HOME: join(dir, "porter"), FLEET: "local" },
    file = join(dir, "in.json");
  const knocks: string[] = [],
    mold = createServer((q, r) => {
      knocks.push(`${q.method} ${q.url}`);
      r.end("{}");
    });
  await new Promise<void>((ok) => mold.listen(0, "127.0.0.1", ok));
  try {
    await writeFile(file, JSON.stringify({ need: "whose boiler has packed up" }));
    const s = await run("../porter/once.ts", ["seal", file], env);
    assert.equal(s.code, 0, s.err);
    assert.equal(s.out.trim().split("\n").length, 5);
    assert.equal(
      (await run("../porter/once.ts", ["seal", file], env)).out,
      s.out,
      "running it again after a hiccup changes nothing",
    );
    await writeFile(file, JSON.stringify({ need: "whose dog limps" }));
    assert.notEqual((await run("../porter/once.ts", ["seal", file], env)).code, 0, "no choosing easier people");
    await writeFile(file, JSON.stringify({ words: "I fix leaking pipes and broken boilers. I come out at weekends." }));
    const told = await run("./once.ts", [file], env);
    assert.equal(told.code, 0, told.err);
    const once = JSON.parse(told.out.trim());
    assert.match(once.voicemail, /^Met someone today/);
    const twice = await run("./once.ts", [file], env);
    assert.equal(twice.code, 3);
    assert.match(twice.err, /already been told/);
    await writeFile(file, told.out);
    const d = await run("../porter/once.ts", ["decide", file], env);
    assert.equal(d.code, 0, d.err);
    const kept = JSON.parse(await readFile(join(dir, "porter/once.json"), "utf8"));
    assert.equal(kept.need, "whose boiler has packed up");
    assert.ok(kept.right >= 0 && kept.right <= 5);
    const morning = await run("./day.ts", [], {
      ...env,
      MOLD_URL: `http://127.0.0.1:${(mold.address() as AddressInfo).port}`,
      TODAY: "2027-01-01",
    });
    assert.equal(morning.code, 0, morning.err);
    assert.deepEqual(knocks, []);
  } finally {
    mold.close();
  }
});
