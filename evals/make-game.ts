/** Turn recorded scoring runs into the front-page game. node evals/make-game.ts --name dev2 --rounds p1-confusing,p1-plain,o5 */
import { readFileSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { parseArgs } from "node:util";
const { values: o } = parseArgs({ options: { name: { type: "string", default: "dev2" }, rounds: { type: "string", default: "p1-confusing,p1-plain,o5" }, hero: { type: "string", default: "o1" }, about: { type: "string", default: "a plumber" } } });
const rows = new Map(readFileSync(new URL(`./results/raw/${o.name}.jsonl`, import.meta.url), "utf8").trim().split("\n").map((l) => { const r = JSON.parse(l); return [r.id, r]; }));
const ids = o.rounds!.split(",");
const out = ids.map((id, i) => {
  const r = rows.get(id); if (!r) throw new Error(`${id} isn't in ${o.name}`);
  // Older runs gave the visitor's person a telling id.
  const ids2 = new Map<string, string>(r.five.people.map((p: { id: string }) => [p.id, randomUUID().slice(0, 8)])), re = (x: string | null) => (x === null ? null : ids2.get(x)!);
  const people = r.five.people.map((p: { id: string; someone: string }) => ({ id: re(p.id), someone: p.someone, area: "" })).sort((a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id));
  const choices = r.h.verdict.choices.map((c: { sent: string | null; line: string }) => ({ sent: re(c.sent), line: c.line, order: [] }));
  const same = i > 0 && id.split("-")[0] === ids[i - 1]!.split("-")[0], next = ids[i + 1];
  return { id, before: same ? "Same business, new Gary. This time they said it in plain words. Who do you send?" : i ? "Someone else entirely. Who do you send?" : "", said: r.pitch, voicemail: r.h.voicemail.text, people, yours: re(r.five.yours), choices, right: r.h.verdict.right, next: next ? (next.split("-")[0] === id.split("-")[0] ? "Now hear it said plainly" : "One more") : "" };
});
writeFileSync(new URL("../web/game.json", import.meta.url), JSON.stringify(out, null, 1) + "\n"); console.log(out.map((r) => `${r.id} ${r.right}/5 ${r.voicemail}`).join("\n"));

// The front screen replays one recorded run, note for note.
const h = rows.get(o.hero); if (!h) throw new Error(`${o.hero} isn't in ${o.name}`);
writeFileSync(new URL("../web/hero.json", import.meta.url), JSON.stringify({ asset: "ASSET DEMO", copied: "A TEST RUN", caption: `A drawing of Gary’s screen, from a test run. He’s hearing about ${o.about}.`, lines: h.h.notes.map((n: { kind: string; text?: string; words?: string }) => (n.kind === "got" ? n.text : `${n.words} ???`)) }) + "\n");
