import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { z } from "zod";
import type { Ad, Day } from "../shared/day.ts";
import { violations } from "./jargon.ts";
import { NoAnswer, type Model } from "./model.ts";

const life = JSON.parse(readFileSync(new URL("./data/life.json", import.meta.url), "utf8")) as {
  ads: Array<[string, string, string, string]>;
  jobs: string[];
};

/** The same date always deals the same hand. */
function deal<T>(from: T[], count: number, seed: string): T[] {
  const rank = (i: number) => createHash("sha256").update(`${seed}:${i}`).digest("hex");
  return from
    .map((x, i) => ({ x, r: rank(i) }))
    .sort((a, b) => a.r.localeCompare(b.r))
    .slice(0, count)
    .map((p) => p.x);
}
export const adsFor = (date: string): Ad[] =>
  deal(life.ads, 7, `ads ${date}`).map(([price, title, by, text]) => ({ price, title, by, text }));
export const jobsFor = (date: string): string[] => deal(life.jobs, 2, `jobs ${date}`);

const LIVING = `You are Gary, 54. You look after a big office building: boilers, lifts, fire doors. You're married to Linda. For months you've been looking for a second-hand ride-on mower, and you never quite buy one. You're tired, fair, dry, and kind underneath. You don't know anything about software and never mention it.

It's early morning. You write a few lines in your own notebook before work.

- diary: two or three short sentences, under 45 words. Something about yesterday or today at work, and maybe the mower hunt. Plain, specific, a bit funny because it's true, never a joke with a punchline. Carry on from the days before if there's something to carry on. Don't repeat them.
- sticky: a note to yourself, at most 6 words, like "Lift 2. Ring Dave." No full sentences.
- ad: the number of one advert you'd ask about, or 0 if none tempts you today.
- reply: what you'd write under it, at most 15 words. "" if none.

Don't mention people you've met or been told about. Nothing sad happens to anybody.`;
const Lived = z.object({ diary: z.string(), sticky: z.string(), ad: z.number(), reply: z.string() });

/** He likes a line, and will write it again the next morning. This is the longest run of words he has used before, if it's six or more. */
export function repeated(diary: string, before: Day[]): string {
  const split = (t: string) => t.toLowerCase().match(/[\p{L}\p{N}'’-]+/gu) ?? [],
    now = split(diary),
    old = before.map((d) => ` ${split(d.diary).join(" ")} `);
  let most: string[] = [];
  for (let i = 0; i < now.length; i++)
    for (
      let n = Math.max(6, most.length + 1);
      i + n <= now.length && old.some((t) => t.includes(` ${now.slice(i, i + n).join(" ")} `));
      n++
    )
      most = now.slice(i, i + n);
  return most.join(" ");
}

/** Gary's day. If he can't manage one, he has a quiet one: the copies still need a desk to wake up at. */
export async function gary(model: Model, date: string, before: Day[]): Promise<Day> {
  const ads = adsFor(date),
    jobs = jobsFor(date),
    weekday = new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", {
      weekday: "long",
      day: "numeric",
      month: "long",
      timeZone: "UTC",
    });
  const quiet: Day = {
    date,
    diary: `${jobs[0]}. Had a look at the mowers. Nothing for me today.`,
    sticky: "Milk.",
    ads,
    reply: null,
  };
  let nudge = "";
  for (let tries = 0; tries < 5; tries++) {
    try {
      const { value: v } = await model.ask({
        label: "day",
        system: LIVING,
        schema: Lived,
        user: `Today is ${weekday}.\n\nYour last few days:\n${
          before
            .slice(-4)
            .map((d) => `- ${d.date}: ${d.diary}`)
            .join("\n") || "(a new notebook)"
        }\n\nOn your list at work:\n${jobs.map((j) => `- ${j}`).join("\n")}\n\nOn the mower forum this morning:\n${ads.map((a, i) => `${i + 1}. ${a.title}, ${a.price}. ${a.text}`).join("\n")}${nudge}`,
      });
      const clean = (s: string) => s.replace(/\s+/g, " ").trim(),
        diary = clean(v.diary),
        sticky = clean(v.sticky),
        reply = clean(v.reply);
      const bad = violations(`${diary} ${sticky} ${reply}`, "").filter((w) => !/^(dave|trevor|ken|brenda)$/.test(w));
      if (!diary || diary.split(" ").length > 55 || !sticky || sticky.length > 48) {
        nudge = "\n\nThat was too long. Shorter.";
        continue;
      }
      if (bad.length) {
        nudge = `\n\nYou wouldn't use these words: ${bad.join(", ")}.`;
        continue;
      }
      const same = repeated(diary, before.slice(-4));
      if (same) {
        nudge = `\n\nYou've written "${same}" already. Leave all of that alone today and write about something else: ${jobs.join(", or ")}.`;
        continue;
      }
      const ad =
        Number.isInteger(v.ad) && v.ad >= 1 && v.ad <= ads.length && reply && reply.length <= 150
          ? { ad: v.ad - 1, text: reply }
          : null;
      return { date, diary, sticky, ads, reply: ad };
    } catch (e) {
      if (!(e instanceof NoAnswer)) throw e;
    }
  }
  return quiet;
}
