/** Threats and abuse aimed at someone. Gary walks off. Anything subtler is left to the model, which can refuse too. */
const THREATS = [
  /\b(i('| a)?m|i will|i'll|we('| wi)?ll|going to|gonna) (kill|murder|shoot|stab|rape|bomb|hurt|strangle)\b(?! (it|time|weeds|wasps|bugs|germs|pests|rats|mice|mold|mould)\b)/i,
  /\bkill (yourself|yourselves|all (the )?\w+s)\b(?<!all the (weeds|wasps|bugs|germs|pests|rats|mice))/i,
  /\b(how to|help you|we|i) (make|build|sell) (a )?(bombs?|explosives|nerve agent)\b/i,
];
export const refuse = (text: string) => THREATS.some((re) => re.test(text));
