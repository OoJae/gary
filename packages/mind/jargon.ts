/**
 * The jargon rule. Pure code, no model: it decides what Gary may not say.
 *
 * In order: ordinary words are always safe, listed tech terms are always banned,
 * words with two lives are banned only when they are used the tech way,
 * and anything very rare that isn't an ordinary thing, job, food, animal or ailment is banned too.
 */
import { readFileSync } from "node:fs";

const data = (name: string) => readFileSync(new URL(`./data/${name}`, import.meta.url), "utf8");
const lines = (name: string) => new Set(data(name).split("\n").filter(Boolean));

interface JargonFile {
  terms: string[];
  phrases: string[];
  homographs: { words: Record<string, string[]>; unless: Record<string, string> };
  ordinary: { words: string[]; shortForms: string[] };
  names: { ordinaryWordBrands: string[]; allowed: string[] };
}
const file = JSON.parse(data("jargon.json")) as JargonFile;
const common = lines("common-words.txt");
const ordinaryNouns = lines("ordinary-nouns.txt");
const everyday = lines("everyday-words.txt");
const familiar = lines("familiar-words.txt");
/** How many grown-ups in a hundred could say what each word means, for every word under 60. Made once by evals/label-words.ts. */
const knownBy = new Map(
  [...lines("known-by.txt")].map((l) => {
    const [w, n] = l.split(" ") as [string, string];
    return [w, Number(n)];
  }),
);
/** Fewer than this, and he'd have to ask. */
const ASKS = 32;
/** The word itself first. A common word that isn't in the list was graded above it, so "horses" is never looked up as "hors".
 *  A word that was never graded takes after its family: "underwrite" goes by "underwriter". */
const gradeOf = (word: string) => {
  const w = word.replace(/'s$/, "");
  if (knownBy.has(w)) return knownBy.get(w)!;
  if (common.has(w)) return 100;
  const kin = ["s", "r", "d", "er", "ed", "ing"]
    .map((e) => (e === "ing" || e === "er" || e === "ed" ? w.replace(/e$/, "") : w) + e)
    .filter((k) => knownBy.has(k));
  if (kin.length) return Math.max(...kin.map((k) => knownBy.get(k)!));
  const found = roots(w).filter((r) => common.has(r) || ordinaryNouns.has(r) || knownBy.has(r));
  return found.length ? Math.max(...found.map((r) => knownBy.get(r) ?? 100)) : 100;
};
/** Words he may repeat but wouldn't dare explain, like "arable". */
export const halfKnown = (word: string) => !isOrdinary(plain(word)) && gradeOf(plain(word)) < 60;
const terms = new Set(file.terms);
const ordinary = new Set([...file.ordinary.words, ...file.ordinary.shortForms]);
const brands = new Set(file.names.ordinaryWordBrands);
const allowedNames = new Set(file.names.allowed);
const homographs = Object.entries(file.homographs.words).map(([word, patterns]) => ({
  word,
  patterns: patterns.map((p) => new RegExp(p, "i")),
  unless: (file.homographs.unless[word] ?? "").split(" ").filter(Boolean),
}));
/** Pieces that make a joined-up word technical: "webhook", "datastore". */
const TECH_PIECES =
  /^(web|data|cloud|cyber|micro|crypto|block|dev|code|soft|hyper|multi|auto|meta|tele|nano|info|git|api|bot)|(bot|ware|base|ops|chain|stack|hook|script|tech)$/;

export type Why = "term" | "phrase" | "second meaning" | "rare" | "name";
/** `inUse`: it's in somebody's name, and they also said it as an ordinary word. "We're Clean Homes. We clean homes." */
export interface Banned {
  word: string;
  why: Why;
  inUse?: true;
}

/** Lower case, straight apostrophes, hyphens as spaces, no other punctuation. Letters of every alphabet are kept. */
export function plain(text: string): string {
  return text
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[-‐-―/]/g, " ")
    .normalize("NFC")
    .replace(/[^\p{L}\p{M}\p{N}' &+]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** The forms a word might be listed under: "embeddings" and "embedding", "deployed" and "deploy". */
function roots(word: string): string[] {
  const w = word.replace(/'(s|re|ve|ll|d|t|m)?$/, "");
  const out = [w];
  if (w.endsWith("ies") && w.length > 4) out.push(w.slice(0, -3) + "y");
  if (/(s|x|z|ch|sh)es$/.test(w)) out.push(w.slice(0, -2));
  if (w.endsWith("s") && !w.endsWith("ss") && w.length > 3) out.push(w.slice(0, -1));
  for (const end of ["ing", "ed", "er", "ers"]) {
    if (w.endsWith(end) && w.length > end.length + 3) {
      const base = w.slice(0, -end.length);
      out.push(base, base + "e");
      if (/([b-df-hj-np-tv-z])\1$/.test(base)) out.push(base.slice(0, -1));
    }
  }
  return out;
}
const anyRoot = (word: string, set: Set<string>) => roots(word).some((r) => set.has(r));

/** "doghouse" and "paystub" are fine: two everyday words joined. "datastore" isn't. */
function everydayCompound(word: string): boolean {
  if (word.length < 6 || TECH_PIECES.test(word)) return false;
  for (let i = 3; i <= word.length - 3; i++) {
    // Both halves have to be words by themselves that everybody uses. "geo" and "polymer" don't make "geopolymer" ordinary.
    if (familiar.has(word.slice(0, i)) && anyRoot(word.slice(i), familiar) && word.slice(i).length >= 3) return true;
  }
  return false;
}

/** Accented words that English has made its own. Any other word with an accent, or from another alphabet, is one Gary doesn't know. */
const BORROWED = new Set(
  "cafe fiance fiancee naive entree decor creme brulee jalapeno pinata resume facade souffle puree crepe crepes cafes cliche saute pate matinee soiree ole deja vu senor senora nee".split(
    " ",
  ),
);
const bare = (w: string) => w.normalize("NFD").replace(/\p{M}/gu, "");

function rare(word: string): boolean {
  if (/[^\x00-\x7f]/.test(word)) return !BORROWED.has(bare(word).replace(/'s$/, ""));
  if (/\d/.test(word)) return /[a-z]/.test(word) && !/^\d+(st|nd|rd|th|s|am|pm|p|k|m|kg|km|cm|mm|ml|x)$/.test(word);
  if (word.length < 4 || word.endsWith("n't")) return false;
  if (gradeOf(word) < ASKS) return true;
  return !anyRoot(word, common) && !anyRoot(word, ordinaryNouns) && !everydayCompound(word);
}

const isOrdinary = (w: string) => ordinary.has(w) || (w.endsWith("s") && ordinary.has(w.slice(0, -1)));

/** Company and product names: capitals that aren't the start of a sentence, CamelCase, web addresses, and listed brands. */
export function namesIn(text: string): string[] {
  const found = new Set<string>(),
    all = text.split(/\s+/).filter((t) => /\p{L}/u.test(t));
  // "Quality Plumbing For Leeds Homes": when nearly every word has a capital, a capital tells him nothing.
  const titled = all.length > 4 && all.filter((t) => /^\P{L}*\p{Lu}/u.test(t)).length > all.length * 0.7;
  for (const sentence of text.replace(/[’‘]/g, "'").split(/(?<=[.!?])\s+/)) {
    let job = false;
    sentence.split(/\s+/).forEach((raw, i) => {
      const token = raw.replace(/^[^\p{L}\p{N}_]+|[^\p{L}\p{N}_]+$/gu, "").replace(/'s$/, "");
      if (!token) return;
      const lower = token.toLowerCase();
      // "I'm a Teacher", "a Dog Walker": people give their own job a capital. A name doesn't come after "a".
      if (/^an?$/i.test(token)) {
        job = true;
        return;
      }
      job &&= /^[A-Z][a-z]+(?:-[A-Za-z][a-z]+)*$/.test(token);
      if (
        LITTLE.has(lower) ||
        ((job || titled) &&
          !brands.has(token) &&
          plain(lower)
            .split(" ")
            .every((w) => !rare(w)))
      )
        return;
      if (allowedNames.has(lower)) return;
      if (
        /^[\w-]+\.(com|io|ai|dev|app|co|org|net|sh)$/i.test(token) ||
        /^[a-z]+[A-Z]\w*$/.test(token) ||
        /^[A-Z][a-z]+[A-Z]\w*$/.test(token)
      ) {
        found.add(lower);
        return;
      }
      if (isOrdinary(lower) || PLACES.has(lower) || PLACES.has(lower.replace(/s$/, ""))) return;
      if (
        /^[A-Z][a-z]/.test(token) &&
        (i > 0 ||
          (brands.has(token) &&
            !/^(target|orange|shell|front|square|signal|segment|monday|bubble|render|fly|box|zoom)$/i.test(token)))
      )
        found.add(lower);
      // "Box keeps your files": a listed brand opening a sentence as its subject.
      else if (
        i === 0 &&
        brands.has(token) &&
        /^\w+ (is|keeps|helps|lets|makes|gives|does|has|stores|turns|runs|builds|provides)\b/.test(sentence)
      )
        found.add(lower);
    });
  }
  return [...found];
}

const LITTLE = new Set(
  "a an and are as at be by for from in into is it of on or our that the their them they this to up us we with you your".split(
    " ",
  ),
);
/** Made only of the few thousand commonest words, like "search box". Nobody has to look those up. */
export const isEveryday = (phrase: string) =>
  plain(phrase)
    .split(" ")
    .every((w) => everyday.has(w) || LITTLE.has(w));
export const isLittle = (w: string) => LITTLE.has(plain(w));
const PLACES = new Set(
  (
    "monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december " +
    "english french german spanish italian welsh irish scottish polish chinese indian japanese yoruba igbo hausa pidgin arabic portuguese dutch greek turkish african american european british nigerian kenyan ghanaian canadian australian mexican thai korean vietnamese " +
    "london lagos paris york england scotland wales ireland britain nigeria ghana kenya africa europe america canada india china japan australia france germany spain italy abuja nairobi accra singapore manchester birmingham leeds glasgow edinburgh dublin new york city street road north south east west mr mrs ms dr"
  )
    .split(" ")
    .concat([...lines("places.txt")]),
);

/**
 * What Gary couldn't follow in what the stranger said.
 * These words are then banned from his voicemail.
 */
export function unknownIn(text: string): Banned[] {
  const out = new Map<string, Why>();
  const flat = ` ${plain(text)} `;
  for (const p of file.phrases) if (flat.includes(` ${p} `) || flat.includes(` ${p}s `)) out.set(p, "phrase");
  for (const h of homographs)
    if (!h.unless.some((w) => flat.includes(` ${w} `)) && h.patterns.some((re) => re.test(flat)))
      out.set(h.word, "second meaning");
  // Capital letters standing for something: he'd have to ask, unless it's one everybody uses. Not when it's all in capitals.
  const tokens = text
      .replace(/[’‘]/g, "'")
      .split(/[^\p{L}\p{N}&']+/u)
      .filter(Boolean),
    shouting =
      tokens.filter((t) => t.length > 1 && t === t.toUpperCase()).length > tokens.length / 2 && tokens.length > 4;
  if (!shouting)
    for (const t of tokens)
      if (/^[A-Z][A-Z&\d]{1,5}(s|'s)?$/.test(t)) {
        const w = t.toLowerCase().replace(/'s$/, "");
        if (!isOrdinary(w) && !isOrdinary(w.replace(/s$/, "")) && !PLACES.has(w)) out.set(w, "rare");
      }
  const names = new Set(namesIn(text)),
    inUse = new Set(names.size ? spokenPlainly(text) : []),
    both = (n: string) => roots(n).some((r) => inUse.has(r));
  for (const n of names) if (!out.has(n)) out.set(n, "name");
  for (const word of flat.trim().split(" ")) {
    const w = word.replace(/^'+|'+$/g, "");
    if (!w || isOrdinary(w) || (names.has(w) && !both(w)) || PLACES.has(w) || PLACES.has(w.replace(/s$/, ""))) continue;
    if (anyRoot(w, terms)) out.set(w, "term");
    else if (rare(w) && !file.homographs.words[w] && !anyRoot(w, allowedNames)) out.set(w, "rare");
  }
  return [...out].map(([word, why]) => (why === "name" && both(word) ? { word, why, inUse: true } : { word, why }));
}

/** Every word said without a capital, in each of its forms. */
const spokenPlainly = (text: string) =>
  text
    .replace(/[’‘]/g, "'")
    .split(/[^\p{L}\p{M}\p{N}']+/u)
    .filter((t) => t && t === t.toLowerCase())
    .flatMap(roots);

/**
 * Everything in `said` that Gary may not say, given what the stranger's words meant in `heard`.
 * `puzzled` holds phrases made of ordinary words that still meant nothing to him, like "identity lifecycle management".
 */
export function violations(said: string, heard: string, puzzled: string[] = []): string[] {
  const bad = new Set(
    unknownIn(said)
      .filter((b) => b.why !== "name")
      .map((b) => b.word),
  );
  const flat = ` ${plain(said)} `;
  const tokens = flat.trim().split(" ");
  for (const { word, inUse } of unknownIn(heard)) {
    if (inUse) continue;
    if (word.includes(" ")) {
      if (flat.includes(` ${word} `)) bad.add(word);
      continue;
    }
    // "Skilled Worker" is a name he doesn't know. That doesn't stop him saying "work".
    const banned = new Set(roots(word).filter((r) => r === word || !everyday.has(r)));
    if (tokens.some((t) => roots(t).some((r) => banned.has(r)))) bad.add(word);
  }
  // Any two words in a row from a puzzling phrase count as repeating it.
  for (const phrase of puzzled) {
    const p = plain(phrase).split(" ");
    if (
      p.length === 1
        ? tokens.includes(p[0]!)
        : p.some(
            (w, i) =>
              i < p.length - 1 && flat.includes(` ${w} ${p[i + 1]} `) && !(LITTLE.has(w) || LITTLE.has(p[i + 1]!)),
          )
    )
      bad.add(phrase.toLowerCase());
  }
  // Names the stranger never said are still names.
  for (const n of namesIn(said)) bad.add(n);
  return [...bad];
}
