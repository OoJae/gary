/** Every number that limits a visit, in one place. */
export const LIMITS = {
  /** What a visitor may say or type. */
  pitchWords: 35,
  pitchSeconds: 12,
  pitchChars: 400,
  /** Ten seconds from a browser is about 100 KB. Room for a wordy one, but not for an hour on somebody else's bill. */
  pitchBytes: 500_000,
  /** "Someone who ..." */
  needWords: 22,
  needChars: 160,
  /** Gary's message to Linda. */
  voicemailWords: 35,
  voicemailTries: 3,
  /** How many times Linda thinks it over, and how many people she knows. */
  choices: 5,
  people: 5,
  /** A phrase is what Gary hears at once. */
  phraseWords: 9,
  phrasePauseMs: 380,
  /** Two phrases that give him nothing and he looks at lawnmowers. */
  boredAfter: 2,
  /** Lifetimes. */
  idleMs: 90_000,
  copyMaxMs: 8 * 60_000,
  /** Crowd limits. */
  atOnce: 8,
  perHour: 40,
  perDay: 300,
  visitsPerVisitorHour: 3,
  waitingGarys: 24,
  /** Each partner company has a link of its own. It skips the queue this many times a day, and two places are always kept back for them. */
  judgePerDay: 40,
  keptForJudges: 2,
} as const;
