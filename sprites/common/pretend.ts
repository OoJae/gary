/** Not a mind. Simple rules that answer in the right shape, so the plumbing can be tested without a model. */
import type { Ask, Model } from "../../packages/mind/model.ts";
import { overlap } from "../../packages/mind/neighbours.ts";
import { GAP } from "../../packages/mind/gary.ts";

export function pretend(delayMs = Number(process.env.PRETEND_MS ?? 60)): Model {
  return {
    name: "pretend",
    async ask<T>(q: Ask<T>) {
      await new Promise((r) => setTimeout(r, delayMs));
      let answer: unknown;
      if (q.label === "hear") {
        const newest = q.user.match(/newest piece: "([^"]*)"/)?.[1] ?? "";
        const quote =
          newest
            .split(GAP)
            .map((s) => s.replace(/^[\s,.]+|[\s,.]+$/g, ""))
            .sort((a, b) => b.length - a.length)[0] ?? "";
        answer =
          quote.split(" ").length >= 3
            ? { puzzling: [], note: quote, quote }
            : { puzzling: [], note: null, quote: null };
      } else if (q.label === "voicemail") {
        const notes = [...q.user.matchAll(/^- ([^(].*)$/gm)].map((m) => m[1]!.replace(/^(i'm|i|we|and) /i, ""));
        answer = {
          voicemail: `Met someone today who said this: ${notes.join(", ")}`.split(" ").slice(0, 30).join(" ") + ".",
        };
      } else if (q.label === "choose") {
        const call = q.user.match(/voicemail:\n"([^"]*)"/)?.[1] ?? "";
        const people = [...q.user.matchAll(/^- Someone (.*)$/gm)].map((m) => ({
          who: m[1]!,
          fit: overlap(call, m[1]!),
        }));
        const best = people.toSorted((a, b) => b.fit - a.fit)[0]!;
        answer = {
          send: best.fit > 0 ? `Someone ${best.who}` : "nobody",
          line: best.fit > 0 ? "That one, by the sound of it." : "Not a clue, love.",
        };
      } else if (q.label === "check") answer = { added: [] };
      else if (q.label === "missed") answer = { missed: [] };
      else answer = { numbers: [] };
      return { value: q.schema.parse(answer), usage: { inputTokens: 0, outputTokens: 0, ms: delayMs } };
    },
  };
}
