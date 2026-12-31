import type { Choice, Note, Person, Verdict } from "./types.ts";

/** Everything a visitor's page is told, in order. One JSON object per line. */
export type VisitEvent =
  | { type: "queued"; ahead: number }
  | { type: "fetching" }
  /** tookMs is how long Gary's computer took to copy. waitedMs is how long ago that was, if he was copied early, or 0. */
  | { type: "arrived"; asset: string; gary: string; linda: string; copiedAt: string; tookMs: number; waitedMs: number }
  | { type: "heard"; words: Array<{ text: string; startMs: number; endMs: number }>; cut: boolean }
  | { type: "phrase"; index: number; text: string }
  | { type: "wrote"; note: Note }
  | { type: "nothing"; phrase: number }
  | { type: "bored"; phrase: number }
  | { type: "sealed"; people: Person[] }
  /** He's heard it all and is working out what to say. Then he picks up the phone. */
  | { type: "thinking" }
  | { type: "ringing" }
  /** missed is which phrases Linda couldn't know about from this, or null if nobody checked. */
  | { type: "voicemail"; text: string; audio: string | null; tries: number; missed: number[] | null }
  | { type: "choice"; index: number; sent: string | null; line: string }
  /** She rings back. What she says never gives the answer away: her computer doesn't know it. */
  | { type: "said"; line: string; audio: string | null }
  | { type: "result"; verdict: Verdict; yours: string; people: Person[] }
  | { type: "next-ready"; asset: string; copiedAt: string }
  | { type: "destroyed"; asset: string; who: "gary" | "linda"; copiedAt: string; destroyedAt: string }
  /** why is "mind" when Claude won't answer for anyone, so another Gary would be no better. */
  | { type: "problem"; message: string; canRetry: boolean; why?: "mind" };

/** What Gary's computer is given to start work. The code pairs him with one Linda. */
export interface HearRequest {
  code: string;
  linda: string;
  kind: "text";
  text: string;
}
/** Linda gets this once, before anything else. */
export interface FiveRequest {
  code: string;
  people: Person[];
}
/** And this once, from Gary. */
export interface VoicemailRequest {
  code: string;
  text: string;
  audio: string | null;
}
export type LindaEvent =
  | { type: "listening"; text: string }
  | { type: "choice"; index: number; choice: Choice }
  | { type: "said"; line: string; audio: string | null }
  | { type: "done"; choices: Choice[] }
  | { type: "problem"; message: string };
