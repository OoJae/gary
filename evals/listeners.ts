/**
 * People against Gary. Linda gets each listener's voicemail exactly as she gets his: five people, five goes, and no word of who left it.
 * His saved ones go to her again in the same shuffled pile. She has changed since he was tested, so his old scores can't be set beside theirs.
 *   GARY_ORG=... node deploy/build.ts listen --answers evals/private/listeners.json     bring the answers home first
 *   node evals/listeners.ts                                                             score any that are new, then add it all up
 * evals/private stays on this computer. What's written to evals/results has no codes, no dates, and the listeners in a shuffled order.
 */
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import type { SealedFive, Verdict } from "../packages/shared/types.ts";
import type { Listener } from "../sprites/web/listening.ts";
import { violations } from "../packages/mind/jargon.ts";
import { lindaDecides } from "../packages/mind/linda.ts";
import { compare, type Told } from "./compare.ts";
import { localClaude, pool } from "./local-claude.ts";

const { values: o } = parseArgs({
  options: {
    answers: { type: "string", default: "evals/private/listeners.json" },
    gary: { type: "string", default: "fresh2" },
    "at-once": { type: "string", default: "4" },
  },
});
interface Row {
  id: string;
  pitch: string;
  five: SealedFive;
  h: { verdict: Verdict; voicemail: { text: string } };
}
const here = (p: string) => fileURLToPath(new URL(p, import.meta.url)),
  lines = <T>(p: string) =>
    existsSync(p)
      ? readFileSync(p, "utf8")
          .trim()
          .split("\n")
          .filter(Boolean)
          .map((l) => JSON.parse(l) as T)
      : [];
const runs = o.gary
    .split(",")
    .map((name) => ({ name, rows: new Map(lines<Row>(here(`./results/raw/${name}.jsonl`)).map((r) => [r.id, r])) })),
  sealed = runs[0]!.rows;
const kindOf = (id: string) => (id.endsWith("-plain") ? ("plain" as const) : ("confusing" as const)),
  cant = (v: Verdict) => v.choices.filter((c) => c.sent === null).length;

const listeners = (JSON.parse(readFileSync(o.answers, "utf8")) as Listener[]).filter((l) => l.answers.length);
const keyOf = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);
const jobs = listeners.flatMap((l) =>
    l.answers.map((a, n) => ({ key: keyOf(`${l.code}:${n}:${a.text}`), who: l.code, first: n === 0, ...a })),
  ),
  heard = new Set(jobs.map((j) => j.item));
const his = runs.flatMap((run) =>
  [...run.rows.values()]
    .filter((r) => heard.has(r.id))
    .map((r) => ({
      key: keyOf(`${run.name}:${r.id}:${r.h.voicemail.text}`),
      who: run.name,
      item: r.id,
      text: r.h.voicemail.text,
    })),
);
interface Scored {
  key: string;
  right: number;
  cant: number;
  line: string;
}
const kept = here("./private/scored.jsonl"),
  scored = new Map(lines<Scored>(kept).map((s) => [s.key, s])),
  linda = localClaude("claude-haiku-5-5");
// In order of a fingerprint, so his and theirs come mixed.
const pile = [...jobs, ...his].filter((j) => !scored.has(j.key)).sort((a, b) => a.key.localeCompare(b.key));
await pool(pile, Number(o["at-once"]), async (j) => {
  try {
    const v = await lindaDecides(linda, j.text, sealed.get(j.item)!.five),
      s: Scored = { key: j.key, right: v.right, cant: cant(v), line: v.line };
    scored.set(j.key, s);
    appendFileSync(kept, JSON.stringify(s) + "\n");
    console.log(`${j.item.padEnd(16)} ${v.right}/5  ${j.text}`);
  } catch (e) {
    console.log(`${j.item} FAILED ${(e as Error).message}`);
  }
});

const marked = jobs.flatMap((j) => {
  const s = scored.get(j.key);
  return s ? [{ ...j, ...s }] : [];
});
const people: Told[] = marked.map((m) => ({
  item: m.item,
  kind: kindOf(m.item),
  who: m.who,
  right: m.right,
  cant: m.cant,
  first: m.first,
}));
const gary: Told[] = his.flatMap((j) => {
  const s = scored.get(j.key);
  return s ? [{ item: j.item, kind: kindOf(j.item), who: j.who, right: s.right, cant: s.cant, first: true }] : [];
});
const result = compare(people, gary);
// Sorted by a fingerprint, so the order says nothing about who came first.
const anonymous = marked
  .map((m) => ({
    pitch: sealed.get(m.item)!.pitch,
    kind: kindOf(m.item),
    voicemail: m.text,
    right: m.right,
    linda: m.line,
    spoken: m.spoken,
    sort: m.key,
  }))
  .sort((a, b) => a.sort.localeCompare(b.sort))
  .map(({ sort: _, ...r }) => r);
const summary = {
  when: new Date().toISOString().slice(0, 10),
  linda: linda.name,
  gary: o.gary,
  failed: jobs.length - marked.length + his.length - gary.length,
  ...result,
  note: `Gary's voicemails are the ones saved from ${o.gary}, given to today's Linda again in the same pile as the listeners'. So his score here can differ from the README's.`,
  how: {
    spoken: marked.filter((m) => m.spoken).length,
    typed: marked.filter((m) => !m.spoken).length,
    "fixed a misheard word": marked.filter((m) => m.fixed).length,
    "played it more than once": marked.filter((m) => m.plays > 1).length,
    "used a word a stranger wouldn't know": marked.filter((m) => violations(m.text, sealed.get(m.item)!.pitch).length)
      .length,
  },
};
writeFileSync(here("./results/listeners.json"), JSON.stringify(summary, null, 2) + "\n");
writeFileSync(here("./private/voicemails.json"), JSON.stringify(anonymous, null, 1) + "\n");
console.table(
  Object.fromEntries(
    (["all", "confusing", "plain", "first one they heard"] as const)
      .flatMap((k) => [
        [`${k}: people`, result[k].people],
        [`${k}: Gary`, result[k].gary],
      ])
      .map(([k, v]) => [k, { ...(v as object), range: (v as { range: number[] }).range.join(" to ") }]),
  ),
);
console.log(result["which way of saying it reached Linda more often"], summary.how, `${result.listeners} listeners`);
console.log("Read evals/private/voicemails.json for names or anything private before publishing any of it.");
