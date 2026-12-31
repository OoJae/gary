/** What came of the one time the original Gary was told. Written by once.ts, shown on the front page. */
import { readFile } from "node:fs/promises";
import type { Verdict } from "../../packages/shared/types.ts";
export interface Told {
  at: string;
  words: string;
  notes: string[];
  voicemail: string;
  need: string;
  right: number;
  sent: string;
  line: string;
}
export const toldFrom = (
  o: { at: string; words: string; notes: string[]; voicemail: string },
  need: string,
  v: Verdict,
  sent: string,
): Told => ({
  at: o.at,
  words: o.words,
  notes: o.notes,
  voicemail: o.voicemail,
  need,
  right: v.right,
  sent,
  line: v.line,
});
export async function told(home: string): Promise<Told | null> {
  try {
    return JSON.parse(await readFile(`${home}/once.json`, "utf8")) as Told;
  } catch {
    return null;
  }
}
