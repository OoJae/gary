import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

test("the spare page has everything it asks for, and claims nothing that isn't so there", async () => {
  const out = await mkdtemp(join(tmpdir(), "spare-")),
    live = "https://real.test",
    own = "https://spare.test/gary";
  const made = spawnSync(
    process.execPath,
    [fileURLToPath(new URL("../../deploy/spare.ts", import.meta.url)), out, live, `${own}/`],
    { encoding: "utf8" },
  );
  assert.equal(made.status, 0, made.stderr);
  const page = await readFile(join(out, "index.html"), "utf8");
  // It may be opened from any folder, so an address that starts at the top is a dead one.
  const all = [page];
  for (const f of await readdir(out)) if (/\.(js|css)$/.test(f)) all.push(await readFile(join(out, f), "utf8"));
  const asked = all.flatMap((t) => [...t.matchAll(/["'`(](\.\/[\w./-]+)/g)].map((m) => m[1]!));
  assert.ok(asked.length > 12, String(asked.length));
  for (const a of asked) if (!a.endsWith("rfb.js")) assert.ok(existsSync(join(out, a)), a);
  for (const t of all) assert.doesNotMatch(t, /["'`(]\/[a-z]|\{\{SITE\}\}/i);
  // Every part of the page that the scripts or a link look for is there.
  for (const t of all)
    for (const [, a, b] of t.matchAll(/\$\s*\("([\w-]+)"\)|href="#([\w-]+)"/g))
      assert.ok(page.includes(`id="${a ?? b}"`) || t.includes(`.id = "${a}"`), a ?? b);
  assert.match(page, /This is a recording/);
  assert.match(page, new RegExp(`<a class="go" id="start" href="${live}">`));
  assert.match(page, new RegExp(`og:image" content="${own}/card.jpg"`));
  assert.doesNotMatch(page.replace("sets no cookies", ""), /cookie|three visits|We (count|keep)|Speak for 10 seconds/i);
});
