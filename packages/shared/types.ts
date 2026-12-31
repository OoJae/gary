/** A word as heard, with when it was said (milliseconds from the start). */
export interface HeardWord {
  text: string;
  startMs: number;
  endMs: number;
}

/** What Gary hears at once. */
export interface Phrase {
  index: number;
  text: string;
  startMs: number;
  endMs: number;
}

/**
 * One line in Gary's notebook.
 * `got`  = something he could follow, in his own words, with the exact words behind it.
 * `lost` = words that meant nothing to him, copied down with question marks.
 */
export type Note =
  { kind: "got"; text: string; quote: string; phrase: number } | { kind: "lost"; words: string; phrase: number };

export interface Notebook {
  notes: Note[];
}

export interface Person {
  id: string;
  someone: string;
  area: string;
}

/** The five people, sealed before Linda hears anything. `yours` is the id the visitor named. */
export interface SealedFive {
  people: Person[];
  yours: string;
}

export interface Voicemail {
  text: string;
  tries: number;
  dropped: string[];
}

/** One of Linda's five goes. `sent` is null when she can't tell. */
export interface Choice {
  sent: string | null;
  line: string;
  order: string[];
}

export interface Verdict {
  choices: Choice[];
  /** How many of the five goes sent the person the visitor named. */
  right: number;
  /** Who she sent most often, or null for "can't tell". */
  sent: string | null;
  line: string;
}
