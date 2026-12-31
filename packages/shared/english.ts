/** Letters that can't be seen, which come along when text is pasted. They split a word in two for anyone looking it up. */
export const visible = (text: string) => text.replace(/[\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/gu, "");

const ENGLISH = new Set(
  "i i'm i've we we're the a an and for to of in on with that who you your it is am are my our they people help make fix when so or if at do does".split(
    " ",
  ),
);
/** Small words that do the same work in other languages, leaving out any that English spells the same way. */
const OTHERS = new Set(
  "je suis nous les des et une le la du pour dans avec qui est mon ma vos votre el los las y que para con una un soy es mi en del por ich und der das ein eine bin wir für mit ist nicht eu sou uma os da não com meu il lo gli che sono per di ik een het voor mijn jag och att är mo ni wa ń àwọn ti ati ṣe jẹ́ máa sí".split(
    " ",
  ),
);
/**
 * True only when it's plainly another language: mostly another alphabet, or three or more of its small words and hardly an English one.
 * In doubt it says no, because a trade nobody has heard of is exactly what Gary is for.
 */
export function notEnglish(text: string): boolean {
  const letters = text.match(/\p{L}/gu) ?? [];
  if (letters.length < 4) return false;
  if (letters.filter((c) => !/\p{Script=Latin}/u.test(c)).length > letters.length / 2) return true;
  const words =
      text
        .normalize("NFC")
        .toLowerCase()
        .replace(/’/g, "'")
        .match(/[\p{L}\p{M}']+/gu) ?? [],
    count = (set: Set<string>) => new Set(words.filter((w) => set.has(w))).size;
  return count(OTHERS) >= 3 && count(ENGLISH) < count(OTHERS) / 2;
}
