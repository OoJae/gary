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
  /** Lifetimes. People take a while to find the words, so an open page is given time. Typing gives it more. */
  idleMs: 4 * 60_000,
  /** A phone stops listening when they go and look at their own website. */
  quietMs: 2 * 60_000,
  copyMaxMs: 12 * 60_000,
  /** How many Garys one visit may meet, one after another. */
  garys: 3,
  /** How long his wife's voice gets to be ready. After that her words go without it. */
  voiceMs: 4000,
  /** Questions a visit can do without: which pieces never reached her, and who else the same help would fix. */
  optionalMs: 8000,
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
