/**
 * Is Gary just a prompt? The same pitches in one ordinary request, the same five people, the same Linda.
 *   node evals/plain-prompt.ts --from dev5
 * Uses the five people an earlier run sealed, so the only thing that changes is how the voicemail was made.
 */
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { z } from "zod";
import type { SealedFive, Verdict } from "../packages/shared/types.ts";
import { violations } from "../packages/mind/jargon.ts";
import { lindaDecides } from "../packages/mind/linda.ts";
import { localClaude, pool } from "./local-claude.ts";

const { values: o } = parseArgs({
  options: { from: { type: "string", default: "dev5" }, "at-once": { type: "string", default: "4" } },
});
interface Row {
  id: string;
  kind: string;
  pitch: string;
  five: SealedFive;
  h: { verdict: Verdict; voicemail: { text: string } };
}
const dir = fileURLToPath(new URL("./results/", import.meta.url)),
  lines = (p: string) => (existsSync(p) ? readFileSync(p, "utf8").trim().split("\n").filter(Boolean) : []);
const rows = lines(`${dir}raw/${o.from}.jsonl`).map((l) => JSON.parse(l) as Row),
  raw = `${dir}raw/${o.from}-plain-prompt.jsonl`;
const done = new Map(
  lines(raw).map((l) => {
    const r = JSON.parse(l) as { id: string; kind: string; text: string; right: number; leaks: string[] };
    return [r.id, r];
  }),
);

const before = done.size;
/** An honest try at the obvious version: the same man, told the same rules, in one go. */
const SYSTEM = `You are Gary, 54, a tired facilities manager who knows nothing about technology or business talk. You're hearing this stranger for the first time.

A stranger tells you what they do. Leave your wife Linda a voicemail about them, starting "Met someone today who".
- Under 35 words, in your own everyday words. No jargon, no brand names, no company names.
- Only repeat what you could follow as a facilities manager. If you didn't follow it, say so. Don't guess.`;
const m = localClaude("claude-haiku-5-5");
await pool(
  rows.filter((r) => !done.has(r.id)),
  Number(o["at-once"]),
  async (r) => {
    try {
      const { value } = await m.ask({
        label: "plain prompt",
        system: SYSTEM,
        user: `The stranger says: "${r.pitch}"`,
        schema: z.object({ voicemail: z.string() }),
      });
      const v = await lindaDecides(m, value.voicemail, r.five),
        row = {
          id: r.id,
          kind: r.kind,
          text: value.voicemail,
          right: v.right,
          leaks: violations(value.voicemail, r.pitch),
        };
      done.set(r.id, row);
      appendFileSync(raw, JSON.stringify(row) + "\n");
      console.log(`${r.id.padEnd(14)} ${v.right}/5 (Gary ${r.h.verdict.right}/5)  ${value.voicemail}`);
    } catch (e) {
      console.log(`${r.id} FAILED ${(e as Error).message}`);
    }
  },
);
/** Worked out again each time, so the rule is today's. "Lin" is only Linda. */
const stopped = (r: Row) => violations(done.get(r.id)!.text.replace(/\bLin\b/g, "Linda"), r.pitch);
const pct = (n: number, of: number) => Math.round((100 * n) / (of * 5)),
  both = rows.filter((r) => done.has(r.id)),
  kinds = [...new Set(both.map((r) => r.kind))];
const table = Object.fromEntries(
  kinds.map((k) => {
    const rs = both.filter((r) => r.kind === k);
    return [
      k,
      {
        pitches: rs.length,
        "one prompt, right %": pct(
          rs.reduce((n, r) => n + done.get(r.id)!.right, 0),
          rs.length,
        ),
        "Gary, right %": pct(
          rs.reduce((n, r) => n + r.h.verdict.right, 0),
          rs.length,
        ),
        "one prompt, used a word Gary's rule stops": rs.filter((r) => stopped(r).length).length,
      },
    ];
  }),
);
const ids = both
  .filter((r) => r.id.endsWith("-plain"))
  .map((r) => r.id.slice(0, -6))
  .filter((p) => done.has(`${p}-confusing`));
const pairs = { of: ids.length, plainWins: 0, draws: 0, confusingWins: 0 };
for (const p of ids) {
  const a = done.get(`${p}-plain`)!.right,
    b = done.get(`${p}-confusing`)!.right;
  if (a > b) pairs.plainWins++;
  else if (a === b) pairs.draws++;
  else pairs.confusingWins++;
}
const summary = {
  from: o.from,
  when: new Date().toISOString(),
  model: m.name,
  prompt: SYSTEM,
  table,
  pairs,
  failed: rows.length - both.length,
};
const file = `${dir}${o.from}-plain-prompt.json`;
if (done.size > before || !existsSync(file)) writeFileSync(file, JSON.stringify(summary, null, 2) + "\n");
else console.log(`Nothing new was asked, so results/${o.from}-plain-prompt.json is left as it was.`);
console.table(table);
console.log("pairs with one prompt:", pairs);
