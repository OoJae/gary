/**
 * How many grown-ups in a hundred know each word? Asked once, offline, and written to a list anyone can read and correct.
 *   node evals/label-words.ts
 * Anything near the line is graded again among different neighbours, and the two are averaged.
 */
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { z } from "zod";
import { localClaude, pool, spent } from "./local-claude.ts";

const at = (p: string) => new URL(p, import.meta.url),
  words = (p: string) =>
    readFileSync(at(`../packages/mind/data/${p}`), "utf8")
      .split("\n")
      .filter(Boolean);
const known = new Set(words("everyday-words.txt")),
  sure = new Set(words("very-common-words.txt"));
const all = [...new Set([...words("common-words.txt"), ...words("ordinary-nouns.txt")])].filter(
  (w) => /^[a-z]{4,}$/.test(w) && !known.has(w) && !sure.has(w),
);
/** Fewer than this many in a hundred know it: Gary would have to ask. */
const LINE = 32;
/** Up to here he may repeat a word but not explain it. The list keeps every word below this. */
const KEEP = 60;
const BATCH = 60,
  log = at("./results/raw/labels.jsonl"),
  m = localClaude("claude-haiku-5-5");
const ASK = `You'll get a numbered list of words. For each one, say how many of 100 ordinary British or American grown-ups could tell you roughly what it means.

Picture people who left school at sixteen: they drive vans, cut hair, look after buildings, work in shops. They know jobs and trades, food, animals, tools, clothes, sport, money, common illnesses, feelings, and the words on the evening news. They don't know words from inside a profession: law, medicine, engineering, finance, science, software, farming, marketing.

Examples: locksmith 97, farrier 60, eczema 95, compassionate 95, businesswoman 99, sourdough 97, tarmac 95, arable 35, retrofit 30, probate 45, testamentary 5, prosthetist 25, geopolymer 2, vestibular 4, biomass 30, intercompany 30, unilateral 40.

grades: every number from the list with its grade, like "1:97 2:60 3:5". All of them, in order. For a name of a person, place or company, grade it 99.`;
/** The same shuffle every time, so a stopped run can carry on. */
const shuffled = (list: string[], seed: number) => {
  let s = seed;
  const r = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648,
    a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
};
const both = new Map<string, number[]>(),
  add = (g: Record<string, number>) => {
    for (const [w, n] of Object.entries(g)) both.set(w, [...(both.get(w) ?? []), n]);
  };
const done = new Map(
  (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").filter(Boolean) : []).map((l) => {
    const r = JSON.parse(l) as { key: string; grades: Record<string, number> };
    return [r.key, r.grades];
  }),
);
async function grade(list: string[]) {
  const { value } = await m.ask({
      label: "label",
      system: ASK,
      user: list.map((w, i) => `${i + 1}. ${w}`).join("\n"),
      schema: z.object({ grades: z.string() }),
    }),
    got = [...value.grades.matchAll(/(\d+)\s*:\s*(\d+)/g)];
  if (got.length !== list.length || got.some((g, i) => Number(g[1]) !== i + 1))
    throw new Error(`graded ${got.length} of ${list.length}`);
  return Object.fromEntries(got.map((g, i) => [list[i]!, Number(g[2])]));
}
async function pass(n: number, list: string[]) {
  const a = shuffled(list, n * 7919),
    jobs = Array.from({ length: Math.ceil(a.length / BATCH) }, (_, i) => ({
      key: `${n}:${i}`,
      list: a.slice(i * BATCH, (i + 1) * BATCH),
    })),
    left = jobs.filter((j) => !done.has(j.key));
  console.log(`pass ${n}: ${list.length} words, ${left.length} calls`);
  let k = 0;
  await pool(left, 10, async (j) => {
    // A batch that won't go through is split, so one bad word can't lose sixty.
    const go = async (l: string[]): Promise<Record<string, number>> => {
      try {
        return await grade(l);
      } catch (e) {
        if (l.length <= 4) {
          console.log(`skipped ${l.join(" ")}: ${(e as Error).message.slice(0, 60)}`);
          return {};
        }
        const h = l.length >> 1;
        return { ...(await go(l.slice(0, h))), ...(await go(l.slice(h))) };
      }
    };
    const g = await go(j.list);
    done.set(j.key, g);
    appendFileSync(log, JSON.stringify({ key: j.key, grades: g }) + "\n");
    if (++k % 50 === 0) console.log(k, "of", left.length);
  });
  for (const j of jobs) add(done.get(j.key) ?? {});
}
await pass(1, all);
await pass(
  2,
  [...both].filter(([, g]) => Math.abs(g[0]! - LINE) <= 20).map(([w]) => w),
);
const list = [...both]
  .map(([w, g]) => [w, Math.round(g.reduce((a, b) => a + b, 0) / g.length)] as const)
  .filter(([, g]) => g < KEEP)
  .sort(([a], [b]) => (a < b ? -1 : 1));
writeFileSync(at("../packages/mind/data/known-by.txt"), list.map(([w, g]) => `${w} ${g}`).join("\n") + "\n");
console.log(
  `${list.filter(([, g]) => g < LINE).length} of ${both.size} words would have to be asked about, ${list.length} written down`,
  spent,
);
