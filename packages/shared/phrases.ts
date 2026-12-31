import type { HeardWord, Phrase } from "./types.ts";
import { LIMITS } from "./limits.ts";

/** About how fast people talk, for typed words that have no timings. */
const WORDS_PER_SECOND = 2.7;
const STARTS_A_PHRASE = new Set([
  "and",
  "but",
  "so",
  "because",
  "when",
  "if",
  "which",
  "who",
  "that",
  "then",
  "or",
  "where",
  "while",
]);

/** Give typed text the timings it would have if someone said it. The page promises so many words, so that many always fit: a full answer is said a bit faster. */
export function wordsFromText(text: string): HeardWord[] {
  const parts = text.trim().split(/\s+/).filter(Boolean);
  let t = 0;
  const words = parts.map((w) => {
    const length = 1000 / WORDS_PER_SECOND;
    const word = { text: w, startMs: Math.round(t), endMs: Math.round(t + length * 0.9) };
    t += length + (/[.!?]$/.test(w) ? 450 : /[,;:]$/.test(w) ? 200 : 0);
    return word;
  });
  const last = words[Math.min(words.length, LIMITS.pitchWords) - 1],
    room = LIMITS.pitchSeconds * 1000 - 1;
  if (!last || last.startMs <= room) return words;
  const faster = room / last.startMs;
  return words.map((w) => ({ ...w, startMs: Math.floor(w.startMs * faster), endMs: Math.floor(w.endMs * faster) }));
}

/** Split speech into the pieces Gary hears one at a time: at punctuation, at pauses, or when one gets long. */
export function splitPhrases(words: HeardWord[]): Phrase[] {
  const out: HeardWord[][] = [];
  let now: HeardWord[] = [];
  const flush = () => {
    if (now.length) out.push(now);
    now = [];
  };
  words.forEach((w, i) => {
    const before = words[i - 1];
    const paused = before !== undefined && w.startMs - before.endMs >= LIMITS.phrasePauseMs;
    const turn = now.length >= 5 && STARTS_A_PHRASE.has(w.text.toLowerCase());
    if (now.length && (paused || turn || now.length >= LIMITS.phraseWords)) flush();
    now.push(w);
    if (/[.!?;:,]["')\]]?$/.test(w.text) && now.length >= 3) flush();
  });
  flush();
  // A dangling word or two belongs to the phrase before it.
  for (let i = out.length - 1; i > 0; i--) {
    const cur = out[i]!,
      prev = out[i - 1]!;
    if (cur.length <= 2 && prev.length + cur.length <= LIMITS.phraseWords + 2) {
      prev.push(...cur);
      out.splice(i, 1);
    }
  }
  return out.map((ws, index) => ({
    index,
    text: ws.map((w) => w.text).join(" "),
    startMs: ws[0]!.startMs,
    endMs: ws[ws.length - 1]!.endMs,
  }));
}

/** Keep only what fits the limit. Returns whether anything was cut, because the result has to say so. */
export function trimToLimit(words: HeardWord[]): { words: HeardWord[]; cut: boolean } {
  const kept = words.filter((w, i) => i < LIMITS.pitchWords && w.startMs < LIMITS.pitchSeconds * 1000);
  return { words: kept, cut: kept.length < words.length };
}
