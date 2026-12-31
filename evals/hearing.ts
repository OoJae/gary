import type { Note, SealedFive, Verdict, Voicemail } from "../packages/shared/types.ts";
import { splitPhrases, trimToLimit, wordsFromText } from "../packages/shared/phrases.ts";
import { Gary } from "../packages/mind/gary.ts";
import { lindaDecides } from "../packages/mind/linda.ts";
import type { Model } from "../packages/mind/model.ts";

export interface Hearing {
  phrases: string[];
  notes: Note[];
  bored: boolean;
  voicemail: Voicemail;
  verdict: Verdict | null;
}

/** One whole hearing without the computers: pitch in, voicemail out, and Linda's choice if there are people. */
export async function hearing(
  minds: { gary: Model; linda: Model },
  pitch: string,
  five: SealedFive | null,
): Promise<Hearing> {
  const phrases = splitPhrases(trimToLimit(wordsFromText(pitch)).words);
  const gary = new Gary(minds.gary);
  let bored = false;
  for (const p of phrases) for (const e of await gary.hear(p)) if (e.type === "bored") bored = true;
  const voicemail = await gary.voicemail();
  return {
    phrases: phrases.map((p) => p.text),
    notes: gary.notebook.notes,
    bored,
    voicemail,
    verdict: five ? await lindaDecides(minds.linda, voicemail.text, five) : null,
  };
}
