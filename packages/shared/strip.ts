/** One telling in three parts: what you said, what he told his wife, who she sent. The page, the front screen and the picture all draw this. */
import type { Note } from "./types.ts";

/** A run of your words, and whether it got as far as her. */
export interface Piece {
  text: string;
  lost: boolean;
}
export interface Strip {
  said: Piece[];
  told: string;
  /** Who she sent most, in words. Empty when she couldn't tell. */ sent: string;
  /** Who you named. */ meant: string;
  right: number;
  /** What she said when she rang back. */ line?: string;
}

/** What you said, cut where it stopped getting through: words he didn't know, and whole phrases he never passed on. */
export function pieces(phrases: string[], notes: Note[], missed: number[] | null): Piece[] {
  const out: Piece[] = [],
    add = (text: string, lost: boolean) => {
      if (!text) return;
      const last = out.at(-1);
      if (last && last.lost === lost) last.text += text;
      else out.push({ text, lost });
    };
  phrases.forEach((phrase, i) => {
    if (i) add(" ", out.at(-1)!.lost && !!missed?.includes(i));
    if (missed?.includes(i)) return add(phrase, true);
    const words = notes
      .flatMap((n) => (n.kind === "lost" && n.phrase === i ? n.words.split(", ") : []))
      .filter(Boolean)
      .sort((a, b) => b.length - a.length);
    if (!words.length) return add(phrase, false);
    const re = new RegExp(
      `(^|[^\\p{L}\\p{N}])(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?![\\p{L}\\p{N}])`,
      "giu",
    );
    // Splitting on two groups gives the text between, the character before the word, the word, the text between, and so on. Safari before 16.4 can’t look behind.
    phrase.split(re).forEach((part, n) => add(part, n % 3 === 2));
  });
  return out;
}

/** How it went, in a line. */
export const outcome = (s: Pick<Strip, "sent" | "meant" | "right">) =>
  s.right === 5
    ? "She sent you the right person, all five times."
    : s.sent && s.sent === s.meant
      ? `She sent you the right person ${s.right} ${s.right === 1 ? "time" : "times"} out of 5.`
      : s.sent
        ? `She sent you someone ${s.sent.replace(/[.!?]+$/, "")}.`
        : "She couldn’t tell who to send you.";
/** Good enough that the next thing to try is something harder. */
export const landed = (s: Pick<Strip, "sent" | "meant" | "right">) => s.right >= 3 && s.sent === s.meant;
