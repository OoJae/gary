/**
 * Does it help to be asked again? Takes the pitches that failed the unseen test, and has each told to a new Gary three ways:
 *   r: the same words again, to see how much of a miss was luck
 *   s: said a better way, knowing only what Gary told his wife
 *   q: one sentence, in answer to one fixed question
 * An AI plays the person, and never sees the plain version that did well. Real people may find rewording harder.
 *   node evals/second-try.ts OUT.jsonl
 */
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { z } from "zod";
import { hearing } from "./hearing.ts";
import { localClaude, pool } from "./local-claude.ts";
import type { SealedFive } from "../packages/shared/types.ts";

interface Row {
  id: string;
  kind: string;
  pitch: string;
  need: string;
  five: SealedFive;
  h: { voicemail: { text: string }; verdict: { right: number } };
}
const out = process.argv[2];
if (!out) throw new Error("Say where to write it: node evals/second-try.ts OUT.jsonl");
writeFileSync(out, "");
const mind = localClaude("claude-haiku-5-5"),
  person = localClaude("claude-sonnet-5-6", "low"),
  minds = { gary: mind, linda: mind };
const rows = readFileSync(new URL("./results/raw/fresh2.jsonl", import.meta.url), "utf8")
  .trim()
  .split("\n")
  .map((l) => JSON.parse(l) as Row)
  .filter((r) => r.h.verdict.right <= 2 && r.kind !== "ordinary");
const ME = `You do the job behind the line you just said to a stranger. Speak as that person really would, out loud, off the top of your head. No slogans, no "basically". You may use what someone in that job really does, but nothing grand.`;
const QUESTION = "What is it you actually do, and who do you do it for?";
const say = async (user: string, words: number) =>
  (
    await person.ask({
      label: "be",
      system: `${ME}\n- Under ${words} words.`,
      user,
      schema: z.object({ say: z.string() }),
    })
  ).value.say;
await pool(rows, 6, async (r) => {
  const [s, q] = await Promise.all([
    say(
      `You said: "${r.pitch}"\nHe told his wife: "${r.h.voicemail.text}"\nShe couldn't tell who to send you. There's a new stranger who has never heard you. Say it a better way.`,
      35,
    ),
    say(`You said: "${r.pitch}"\nHe asks: "${QUESTION}"\nAnswer him in one sentence.`, 16),
  ]);
  const [again, better, asked] = await Promise.all([r.pitch, s, q].map((t) => hearing(minds, t, r.five)));
  appendFileSync(
    out,
    JSON.stringify({
      id: r.id,
      kind: r.kind,
      before: r.h.verdict.right,
      pitch: r.pitch,
      need: r.need,
      s,
      q,
      r: again!.verdict!.right,
      sr: better!.verdict!.right,
      qr: asked!.verdict!.right,
      rvm: again!.voicemail.text,
      svm: better!.voicemail.text,
      qvm: asked!.voicemail.text,
      qline: asked!.verdict!.line,
    }) + "\n",
  );
});
