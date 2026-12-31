/**
 * Turn recorded scoring runs into the front page: the call you can play, and the game.
 *   node evals/make-game.ts --name dev8 --rounds p8-confusing,p8-plain,o5
 *   --call and --from pick the call. --missed is which phrases never reached her, from Gary.missed(). The voices are recorded separately, in web/call.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { parseArgs } from "node:util";
import { pieces } from "../packages/shared/strip.ts";
const { values: o } = parseArgs({
  options: {
    name: { type: "string", default: "dev8" },
    rounds: { type: "string", default: "p8-confusing,p8-plain,o5" },
    call: { type: "string", default: "gp15-confusing" },
    from: { type: "string", default: "fresh2" },
    missed: { type: "string", default: "0,1" },
  },
});
const read = (name: string) =>
  new Map(
    readFileSync(new URL(`./results/raw/${name}.jsonl`, import.meta.url), "utf8")
      .trim()
      .split("\n")
      .map((l) => {
        const r = JSON.parse(l);
        return [r.id, r];
      }),
  );
const rows = read(o.name!);
const ids = o.rounds!.split(",");
const out = ids.map((id, i) => {
  const r = rows.get(id);
  if (!r) throw new Error(`${id} isn't in ${o.name}`);
  // Older runs gave the visitor's person a telling id.
  const ids2 = new Map<string, string>(r.five.people.map((p: { id: string }) => [p.id, randomUUID().slice(0, 8)])),
    re = (x: string | null) => (x === null ? null : ids2.get(x)!);
  const people = r.five.people
    .map((p: { id: string; someone: string }) => ({ id: re(p.id), someone: p.someone, area: "" }))
    .sort((a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id));
  const choices = r.h.verdict.choices.map((c: { sent: string | null; line: string }) => ({
    sent: re(c.sent),
    line: c.line,
    order: [],
  }));
  const same = i > 0 && id.split("-")[0] === ids[i - 1]!.split("-")[0],
    next = ids[i + 1];
  return {
    id,
    before: same
      ? "Same business, new Gary. This time they said it in plain words. Who do you send?"
      : i
        ? "Someone else entirely. Who do you send?"
        : "",
    said: r.pitch,
    voicemail: r.h.voicemail.text,
    people,
    yours: re(r.five.yours),
    choices,
    right: r.h.verdict.right,
    next: next ? (next.split("-")[0] === id.split("-")[0] ? "Now try it in plain words" : "One more") : "",
  };
});
writeFileSync(new URL("../web/game.json", import.meta.url), JSON.stringify(out, null, 1) + "\n");
console.log(out.map((r) => `${r.id} ${r.right}/5 ${r.voicemail}`).join("\n"));

// The call on the first screen: one recorded run, with the parts that never reached her marked.
const c = read(o.from!).get(o.call);
if (!c) throw new Error(`${o.call} isn't in ${o.from}`);
const who = (id: string | null) => c.five.people.find((p: { id: string }) => p.id === id)?.someone ?? "",
  v = c.h.verdict;
writeFileSync(
  new URL("../web/call.json", import.meta.url),
  JSON.stringify(
    {
      from: o.from,
      id: o.call,
      said: pieces(c.h.phrases, c.h.notes, o.missed!.split(",").filter(Boolean).map(Number)),
      told: c.h.voicemail.text,
      line: v.line,
      sent: who(v.sent),
      meant: who(c.five.yours),
      right: v.right,
      picked: v.choices.filter((x: { sent: string | null }) => x.sent === v.sent).length,
    },
    null,
    1,
  ) + "\n",
);
