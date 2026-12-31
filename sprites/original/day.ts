/**
 * The one Gary who isn't a copy. Once a day his computer wakes, he has a small morning, and it goes back to sleep.
 * He keeps his whole diary. The copies are given today's page, today's adverts and the note on his screen.
 * Nothing can reach him: this script only ever talks outwards, to the mold.
 */
import { existsSync } from "node:fs";
import { appendFile, mkdir, readFile } from "node:fs/promises";
import type { Day } from "../../packages/shared/day.ts";
import { gary } from "../../packages/mind/day.ts";
import { mind } from "../common/mind.ts";

const HOME = process.env.ORIGINAL_HOME ?? "/home/sprite/gary",
  MOLD = process.env.MOLD_URL ?? "http://home--gary-mold.sprite.internal";
const date = process.env.TODAY ?? new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
// Once he has heard someone, nothing of his may reach the copies again. They have to be people who never have.
if (existsSync(`${HOME}/once.json`)) {
  console.log("he's met someone now, so the copies carry on from the morning before");
  process.exit(0);
}
await mkdir(HOME, { recursive: true });
const diary = (await readFile(`${HOME}/diary.jsonl`, "utf8").catch(() => ""))
  .split("\n")
  .filter(Boolean)
  .map((l) => JSON.parse(l) as Day);
let today = diary.find((d) => d.date === date);
if (!today) {
  today = await gary(
    await mind(),
    date,
    diary.filter((d) => d.date < date),
  );
  await appendFile(`${HOME}/diary.jsonl`, JSON.stringify(today) + "\n");
}
console.log(`${date}: ${today.diary}`);
// Running it twice in a day sends the same day again.
const r = await fetch(`${MOLD}/home`, {
  method: "PUT",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(today),
  signal: AbortSignal.timeout(240_000),
});
const said = await r.text();
if (!r.ok) throw new Error(`the mold answered ${r.status}: ${said.slice(0, 200)}`);
console.log(`the mold has it: ${said}`);
