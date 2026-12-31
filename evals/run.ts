/**
 * Score the minds on the pitches. Results go to evals/results/<name>.json.
 *   node evals/run.ts --name dev1 --set single,pairs --at-once 6
 */
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync, existsSync, appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import type { SealedFive, Verdict } from "../packages/shared/types.ts";
import { violations } from "../packages/mind/jargon.ts";
import { lindaDecides } from "../packages/mind/linda.ts";
import { lexicalSearch, sealFive } from "../packages/mind/neighbours.ts";
import { hearing, type Hearing } from "./hearing.ts";
import { localClaude, pool, spent } from "./local-claude.ts";
import { loadPeople } from "../packages/mind/people.ts";
import { pineconeSearch } from "../packages/mind/pinecone.ts";

const { values: opt } = parseArgs({
  options: {
    name: { type: "string", default: "dev" },
    set: { type: "string", default: "single,pairs" },
    "at-once": { type: "string", default: "6" },
    gary: { type: "string", default: "claude-haiku-5-5" },
    linda: { type: "string", default: "claude-haiku-5-5" },
    file: { type: "string", default: "pitches.json" },
    pinecone: { type: "string" },
  },
});

interface Job {
  id: string;
  kind: string;
  pitch: string;
  need: string;
}
interface Row extends Job {
  five: SealedFive;
  h: Hearing;
  silent: Verdict;
  jargon: string[];
  ms: number;
  code?: string;
}
const data = JSON.parse(readFileSync(new URL(`./data/${opt.file}`, import.meta.url), "utf8")) as {
  single: Job[];
  pairs: Array<{ id: string; need: string; confusing: string; plain: string }>;
  companies: Array<Omit<Job, "kind">>;
};
const sets = opt.set.split(",");
const jobs: Job[] = [
  ...(sets.includes("single") ? data.single : []),
  ...(sets.includes("pairs")
    ? data.pairs.flatMap((p) => [
        { id: `${p.id}-confusing`, kind: "pair: confusing", pitch: p.confusing, need: p.need },
        { id: `${p.id}-plain`, kind: "pair: plain", pitch: p.plain, need: p.need },
      ])
    : []),
  ...(sets.includes("companies") ? data.companies.map((c) => ({ ...c, kind: "company" })) : []),
];

const dir = fileURLToPath(new URL("./results/", import.meta.url));
mkdirSync(`${dir}raw`, { recursive: true });
const rawPath = `${dir}raw/${opt.name}.jsonl`;
const done = new Map<string, Row>(
  existsSync(rawPath)
    ? readFileSync(rawPath, "utf8")
        .trim()
        .split("\n")
        .filter(Boolean)
        .map((l) => {
          const r = JSON.parse(l) as Row;
          return [r.id, r];
        })
    : [],
);
const before = done.size;
/** Which Gary this was: a fingerprint of his code, his word lists and Linda's people. */
const code = (() => {
  const h = createHash("sha256"),
    at = (p: string) => fileURLToPath(new URL(`../packages/${p}`, import.meta.url));
  for (const d of ["mind", "mind/data", "shared"])
    for (const f of readdirSync(at(d)).sort())
      if (/\.(ts|txt|json)$/.test(f) && !f.endsWith(".test.ts")) h.update(f).update(readFileSync(`${at(d)}/${f}`));
  return h.digest("hex").slice(0, 12);
})();
const minds = { gary: localClaude(opt.gary), linda: localClaude(opt.linda) };
const people = loadPeople();
/** With --pinecone, a search that answers like Pinecone (see pinecone-local.py). It has to answer: no quiet fallback in a test. */
const search = opt.pinecone ? pineconeSearch(opt.pinecone, people, { timeoutMs: 180_000 }) : lexicalSearch(people);
const started = Date.now();

// Both halves of a pair face the same five people, or the comparison means nothing.
const fives = new Map<string, Promise<SealedFive>>();
for (const r of done.values()) fives.set(r.need, Promise.resolve(r.five));
const fiveFor = (need: string) => {
  let f = fives.get(need);
  if (!f) {
    fives.set(need, (f = sealFive(search, need, { model: minds.gary })));
    f.catch(() => fives.delete(need));
  }
  return f;
};

await pool(
  jobs.filter((j) => !done.has(j.id)),
  Math.max(1, Math.floor(Number(opt["at-once"]) / 2)),
  async (j) => {
    const t = Date.now();
    try {
      const five = await fiveFor(j.need);
      const h = await hearing(minds, j.pitch, five);
      const silent = await lindaDecides(minds.linda, null, five);
      const row: Row = {
        ...j,
        five,
        h,
        silent,
        jargon: violations(h.voicemail.text, j.pitch),
        ms: Date.now() - t,
        code,
      };
      done.set(j.id, row);
      appendFileSync(rawPath, JSON.stringify(row) + "\n");
      console.log(`${j.id.padEnd(14)} ${h.verdict!.right}/5  (guessing ${silent.right}/5)  ${h.voicemail.text}`);
    } catch (e) {
      console.log(`${j.id.padEnd(14)} FAILED ${(e as Error).message}`);
    }
  },
);

const rows = jobs.flatMap((j) => done.get(j.id) ?? []);
const pct = (rs: Row[], f: (r: Row) => number) =>
  rs.length ? Math.round((100 * rs.reduce((n, r) => n + f(r), 0)) / (rs.length * 5)) : 0;
const cant = (r: Row) => r.h.verdict!.choices.filter((c) => c.sent === null).length;
const kinds = [...new Set(rows.map((r) => r.kind))];
const table = Object.fromEntries(
  kinds.map((k) => {
    const rs = rows.filter((r) => r.kind === k);
    return [
      k,
      {
        pitches: rs.length,
        "right %": pct(rs, (r) => r.h.verdict!.right),
        "can't tell %": pct(rs, cant),
        "wrong %": pct(rs, (r) => 5 - r.h.verdict!.right - cant(r)),
        "guessing %": pct(rs, (r) => r.silent.right),
      },
    ];
  }),
);
const pairs = data.pairs.flatMap((p) => {
  const c = done.get(`${p.id}-confusing`),
    q = done.get(`${p.id}-plain`);
  return c && q ? [{ id: p.id, confusing: c.h.verdict!.right, plain: q.h.verdict!.right }] : [];
});
const summary = {
  name: opt.name,
  when: new Date().toISOString(),
  code: [...new Set(rows.map((r) => r.code ?? "before fingerprints"))],
  gary: minds.gary.name,
  linda: minds.linda.name,
  set: opt.file,
  people: `${people.length} people, ${opt.pinecone ? "closest by meaning (Pinecone's hosted model, run locally)" : "closest by shared words"}`,
  table,
  pairs: {
    plainWins: pairs.filter((p) => p.plain > p.confusing).length,
    draws: pairs.filter((p) => p.plain === p.confusing).length,
    confusingWins: pairs.filter((p) => p.plain < p.confusing).length,
    of: pairs.length,
    detail: pairs,
  },
  jargonLeaks: rows.filter((r) => r.jargon.length).map((r) => ({ id: r.id, words: r.jargon })),
  failed: jobs.length - rows.length,
};
// Only added up again? Then what was published keeps its date, and the search that was really used.
const file = `${dir}${opt.name}.json`;
if (done.size > before || !existsSync(file)) writeFileSync(file, JSON.stringify(summary, null, 2) + "\n");
else console.log(`Nothing new was asked, so results/${opt.name}.json is left as it was.`);
console.table(table);
console.log(
  "pairs: plain wins",
  summary.pairs.plainWins,
  "draws",
  summary.pairs.draws,
  "confusing wins",
  summary.pairs.confusingWins,
  "of",
  pairs.length,
  "| jargon leaks",
  summary.jargonLeaks.length,
  "| failed",
  summary.failed,
);
console.log(spent, `${Math.round((Date.now() - started) / 1000)}s`);
