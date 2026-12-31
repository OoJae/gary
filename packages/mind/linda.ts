import { z } from "zod";
import type { Choice, Person, SealedFive, Verdict } from "../shared/types.ts";
import { LIMITS } from "../shared/limits.ts";
import { NoAnswer, type Model } from "./model.ts";

const WHO = `You are Linda. You're quick, dry and kind, and you know everybody. Your husband Gary leaves you voicemails about people he meets.

Gary met a stranger today who does something for a living. You know five people, each with a problem. Decide which one of them to send to the stranger.

- Go only by what the voicemail says the stranger does.
- Send someone only if what the stranger does would actually help with that person's problem. If the voicemail doesn't tell you enough to know, answer "nobody". Don't guess, and don't work out what a fancy phrase might mean: if Gary couldn't put it plainly, it tells you nothing.
- send: the person, in the exact words of your list, or "nobody".
- line: one dry sentence about why, under 14 words, in your own voice, said to Gary. Neither of you said whether the stranger or the person is a he or a she, so say "they".
- Gary has never seen your list. If your line mentions the person, say what's wrong ("the one with the flooded kitchen"). The trouble is theirs, not Gary's, and the list is all you know about them: don't make them a friend, a neighbour or family.`;

const PLACE =
  /\b(?:number|person|option|choice)\s+(?:one|two|three|four|five|[1-5])\b|(?:#|\bno\.\s?)[1-5]\b|\b(?:first|second|third|fourth|fifth|last)\s+(?:one|person)\b/i;
const KIN =
  /\b(?:your|our|my)\s+(?:[\w'’-]+\s+){0,3}?(neighbour|neighbor|friend|cousin|sister|brother|aunt|uncle|mate|colleague|mum|dad|mother|father|niece|nephew|daughter|son|gran|grandma|grandad)s?\b/i;
/** She's his wife, so "your wife's speech is starting to slur" would be about her. */
const HERSELF = /\byour (?:wife|husband)\b/i;
/** The order changes every time and nobody else sees it, so "number three" means nothing to whoever reads her line. Nor does a friend she made up. */
export function oddLine(line: string, known: string): boolean {
  const kin = line.match(KIN)?.[1];
  return PLACE.test(line) || HERSELF.test(line) || (!!kin && !known.toLowerCase().includes(kin.toLowerCase()));
}

const Pick = z.object({ send: z.string(), line: z.string() });
/** She names people by their trouble. Numbers on the list ended up in what she said to Gary. */
const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/^(?:someone |the one )?(?:(?:who|whose|with) )?/, "");
export function whoIs(said: string, people: Person[]): Person | null {
  const w = words(said);
  if (!w || w === "nobody") return null;
  const exact = people.find((p) => words(p.someone) === w);
  if (exact) return exact;
  // Cut short, or with a word added on the end. Anything looser could send the wrong person.
  if (w.length < 12) return null;
  const cut = people.filter((p) => words(p.someone).startsWith(w));
  if (cut.length) return cut.length === 1 ? cut[0]! : null;
  return (
    people.filter((p) => w.startsWith(words(p.someone))).sort((a, b) => b.someone.length - a.someone.length)[0] ?? null
  );
}

/**
 * Five orders in which each person sits in each place exactly once,
 * so nobody is picked for being at the top of the list.
 */
export function fiveOrders(ids: string[], random: () => number = Math.random): string[][] {
  const shuffled = [...ids];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
  }
  // A wheel: everyone moves one place each turn.
  const n = shuffled.length;
  return Array.from({ length: LIMITS.choices }, (_, turn) => {
    const order: string[] = new Array(n);
    shuffled.forEach((id, k) => {
      order[(k * 2 + turn) % n] = id;
    });
    return order;
  });
}

/**
 * One Linda. She takes one voicemail and five people, and thinks it over five times.
 * She is never told which person the visitor named: whoever asks her keeps that to themselves.
 */
export async function lindaChooses(
  model: Model,
  voicemail: string | null,
  people: Person[],
  opts: { random?: () => number; onChoice?: (c: Choice, i: number) => void } = {},
): Promise<Choice[]> {
  const byId = new Map(people.map((p) => [p.id, p]));
  if (byId.size !== LIMITS.people) throw new Error("Linda needs exactly five different people");
  const orders = fiveOrders([...byId.keys()], opts.random);
  return Promise.all(
    orders.map(async (order, i) => {
      const choice = await choose(
        model,
        voicemail,
        order.map((id) => byId.get(id)!),
        order,
      );
      opts.onChoice?.(choice, i);
      return choice;
    }),
  );
}

/** Her five goes, marked against the answer that was sealed first. */
export async function lindaDecides(model: Model, voicemail: string | null, five: SealedFive): Promise<Verdict> {
  if (!five.people.some((p) => p.id === five.yours)) throw new Error("the visitor's person has to be one of the five");
  return tally(await lindaChooses(model, voicemail, five.people), five.yours);
}

async function choose(model: Model, voicemail: string | null, people: Person[], order: string[]): Promise<Choice> {
  const list = people.map((p) => `- Someone ${p.someone}`).join("\n");
  const call =
    voicemail === null
      ? "Gary's voicemail didn't record, so you have no idea what the stranger does. Just this once, guess: you must send somebody, so don't answer \"nobody\"."
      : `Gary's voicemail:\n"${voicemail}"`;
  try {
    const { value } = await model.ask({
      label: "choose",
      system: WHO,
      user: `${call}\n\nThe people you know:\n${list}\n\nWho do you send?`,
      schema: Pick,
    });
    const sent = whoIs(value.send, people)?.id ?? null;
    const line = value.line.trim(),
      known = [voicemail ?? "", ...people.map((p) => p.someone)].join(" ");
    // Her choice stands. Only the sentence goes, and one of her others is shown instead.
    return { sent, line: oddLine(line, known) ? "" : line, order };
  } catch (e) {
    if (e instanceof NoAnswer) return { sent: null, line: "I couldn't make head nor tail of it.", order };
    throw e;
  }
}

/** What she says when she can't tell. It's always this: a question she made up herself let slip words Gary never said. */
export const ASK = "Ask them what they actually do, love, and who for.";

export function tally(choices: Choice[], yours: string): Verdict {
  const count = new Map<string | null, number>();
  for (const c of choices) count.set(c.sent, (count.get(c.sent) ?? 0) + 1);
  // Most often wins. A draw goes to whichever she said first.
  let sent: string | null = null,
    best = 0;
  for (const c of choices) {
    const n = count.get(c.sent)!;
    if (n > best) {
      best = n;
      sent = c.sent;
    }
  }
  return {
    choices,
    right: count.get(yours) ?? 0,
    sent,
    line: sent ? (choices.find((c) => c.sent === sent && c.line)?.line ?? "That's who I'd send, love.") : ASK,
  };
}
