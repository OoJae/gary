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
  /** Pairs of computers copied at once. The rest queue. Hearings aren't counted here: every open visit may be heard at the same time. */
  atOnce: 8,
  /** Times the public may be heard, by any Gary. This is what costs money, about 2 cents each. Whoever is already here may finish. */
  perHour: 120,
  perDay: 900,
  /** The last third of both is kept for people he hasn't met this hour, so a few can't use it all up. */
  keptForNew: 1 / 3,
  /** Taps on the button, spoken or not. An empty one costs two computers for a minute. */
  startsPerHour: 240,
  startsPerDay: 1800,
  /** All lanes together, the private links and the owner too. More than they can use, unless something has gone wrong. */
  everyonePerDay: 1800,
  visitsPerVisitorHour: 3,
  /** An office or a phone company is many people at one address. An open visit counts as three of these, because it may yet need them. */
  perAddressHour: 18,
  /** Three computers each, and Fly runs 100 at once for us. */
  waitingGarys: 24,
  /** When every place is taken, someone who has been here this long without telling him anything makes way. */
  silentMs: 2 * 60_000,
  /** Each partner company has a link of its own. It skips the queue this many times a day, and four places are always kept back for them. */
  judgePerDay: 40,
  keptForJudges: 4,
} as const;
