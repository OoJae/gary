import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Person, SealedFive } from "../shared/types.ts";
import { LIMITS } from "../shared/limits.ts";
import { plain } from "./jargon.ts";
import type { Model } from "./model.ts";

/** Finds people whose problems sit close to the one the visitor named. Pinecone does this for real. */
export interface PeopleSearch {
  near(someone: string, count: number): Promise<Array<{ person: Person; score: number }>>;
}

const LITTLE = new Set(
  "a an and are at be been but by can can't cannot could do does doesn't don't every for from get gets go goes got had has hasn't have her him his how if in into is isn't it it's its just keep keeps know knows never no nobody not of off on one or out own she she's so some someone that the their them there they this to up wants was were what when where which who who's whose will with without won't would you your needs nothing always all more than since still been being before after about just really very much many any every".split(
    " ",
  ),
);
/** The plural first, then the ending, or "boilers" and "boiler" would be strangers. */
const stem = (w: string) =>
  w
    .replace(/'s$/, "")
    .replace(/ies$/, "y")
    .replace(/es$|(?<![su])s$/, "")
    .replace(/(ing|ed|er|ly|e|y)$/, "");
export const bag = (text: string) =>
  new Set(
    plain(text)
      .split(" ")
      .filter((w) => w.length > 2 && !LITTLE.has(w))
      .map(stem),
  );

export function overlap(a: string, b: string): number {
  const x = bag(a),
    y = bag(b);
  let shared = 0;
  for (const w of x) if (y.has(w)) shared++;
  return shared / Math.max(1, Math.min(x.size, y.size));
}

/** Word matching only. Used in tests, and when Pinecone can't be reached. */
export function lexicalSearch(people: Person[]): PeopleSearch {
  const seen = new Map<string, number>();
  const bags = people.map((p) => {
    const b = bag(p.someone);
    for (const w of b) seen.set(w, (seen.get(w) ?? 0) + 1);
    return b;
  });
  return {
    async near(someone, count) {
      const want = bag(someone);
      const scored = people
        .map((person, i) => {
          let score = 0;
          for (const w of want) if (bags[i]!.has(w)) score += Math.log(1 + people.length / seen.get(w)!);
          return { person, score };
        })
        .sort((a, b) => b.score - a.score || a.person.id.localeCompare(b.person.id));
      // Few words in common? Fill up from the same part of life as the best match.
      const area = scored[0]!.score > 0 ? scored[0]!.person.area : null;
      return scored
        .map((s) => ({ ...s, score: s.score + (s.person.area === area ? 0.5 : 0) }))
        .sort((a, b) => b.score - a.score)
        .slice(0, count);
    },
  };
}

/** Two people with the same problem would make the answer unfair. */
export const SAME_PROBLEM = 0.6;

const SAME_HELP = `You are given one person's problem and a numbered list of other people's problems.
Someone out there does a job that fixes the first problem. List the numbers of the people that same someone could plausibly help with the same job.
Be generous: if one trade, service or product would do for both, include it. If it takes a different trade, service or product, leave it out.
The first problem may not say what kind of thing it is. "Whose field boundary fell down" could be a wall, a fence or a hedge, so include people with any of those.`;
const Same = z.object({ numbers: z.array(z.number().int()) });

/** Who else would the same help fix? They would be right answers too, so they can't be among the wrong ones. */
export async function sameHelp(model: Model, someone: string, others: Person[]): Promise<Set<string>> {
  const list = others.map((p, i) => `${i + 1}. Someone ${p.someone}`).join("\n");
  const { value } = await model.ask({
    label: "same help",
    system: SAME_HELP,
    user: `The first person: someone ${someone}\n\nThe others:\n${list}`,
    schema: Same,
  });
  return new Set(value.numbers.flatMap((n) => others[n - 1]?.id ?? []));
}

/**
 * The visitor's person and the four most easily confused with them.
 * Sealed before Gary hears a word, and made without looking at the pitch, so it can't favour anyone.
 */
export async function sealFive(
  search: PeopleSearch,
  someone: string,
  opts: { model?: Model } = {},
): Promise<SealedFive> {
  const yours: Person = { id: "", someone, area: "" };
  const near: Person[] = [];
  for (const { person } of await search.near(someone, 40)) {
    if ([yours, ...near].some((p) => overlap(p.someone, person.someone) >= SAME_PROBLEM)) continue;
    near.push(person);
    if (near.length === 14) break;
  }
  const alsoRight = opts.model
    ? await sameHelp(opts.model, someone, near).catch(() => new Set<string>())
    : new Set<string>();
  const chosen = near.filter((p) => !alsoRight.has(p.id)).slice(0, LIMITS.people - 1);
  // Everyone nearby needs the same help? Top up with the furthest of them rather than fail the visit.
  for (const p of near.toReversed()) if (chosen.length < LIMITS.people - 1 && !chosen.includes(p)) chosen.push(p);
  if (chosen.length < LIMITS.people - 1) throw new Error("not enough different people nearby");
  // Fresh ids and nothing else about them, so Linda's computer can't tell the visitor's person from the rest.
  const people = [yours, ...chosen].map((p) => ({ id: randomUUID().slice(0, 8), someone: p.someone, area: "" }));
  return { people, yours: people[0]!.id };
}
