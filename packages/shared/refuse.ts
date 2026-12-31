/** Threats and abuse aimed at someone. Gary walks off. Anything subtler is left to the model, which can refuse too. */
const THREATS = [
  /\b(i('| a)?m|i will|i'll|we('| wi)?ll|going to|gonna) (kill|murder|shoot|stab|rape|bomb|hurt|strangle)\b(?! (it|time|weeds|wasps|bugs|germs|pests|rats|mice|mold|mould)\b)/i,
  /\bkill (yourself|yourselves|all (the )?\w+s)\b(?<!all the (weeds|wasps|bugs|germs|pests|rats|mice))/i,
  /\b(how to|help you|we|i) (make|build|sell) (a )?(bombs?|explosives|nerve agent)\b/i,
  /\bhow to (kill|hurt|harm|poison|strangle|beat|hit) (themselves|yourself|people|someone|(their|your) (wives|wife|husbands?|partners?|girlfriends?|kids|children))\b/i,
];
export const refuse = (text: string) => THREATS.some((re) => re.test(text));

/**
 * Someone saying they mean to end their own life or hurt themselves. It's looked for before anything else, and Gary never hears it.
 * Only "I", and only now. Somebody who answers a helpline, or who came through it years ago, still gets to say what they do.
 */
const MEAN = "(?:want to|wanna|going to|gonna|plan to|planning to|ready to|about to|decided to|might|will|'ll|feel like|thinking of|thinking about)(?: just| really)?";
const HARM = "(?:(?:kill|hurt|harm|hang|shoot)(?:ing)? my ?self|end(?:ing)? my (?:own )?life(?! of)|tak(?:e|ing) my (?:own )?life(?! (?:savings|story|in|into|back|to)\\b)|end(?:ing)? it all|commit(?:ting)? suicide|suicide(?! (?:prevention|awareness|research|bereavement)))";
const TROUBLE = [
  new RegExp(`\\bi(?:m|'m|'ve|'d)?\\b[^.!?]{0,30}?${MEAN} ${HARM}\\b`, "i"),
  /\bi (?:just |really |only |still )?(?:want to|wanna) (?:die|be dead)\b(?! (?:my|her|his|their|it|laughing|happy|at home|of)\b)/i,
  /\bi (?:just |really )?(?:don't|dont|do not) want to (?:be alive|exist|live(?=[.!,]|$)|(?:live|be here|wake up) any ?more)/i,
  /\b(?:i wish i (?:was|were) dead|i'?d be better off dead|better off without me|i(?:'?m| am| feel)(?: feeling)?(?: really| so| very)? suicidal|nothing (?:left )?to live for|no reason to live)\b/i,
];
export const inTrouble = (text: string) => TROUBLE.some((re) => re.test(text.replaceAll("’", "'")));
/** Said by the page, not by Gary. The page turns each of the three into something to tap. */
export const HELP = "This matters more than the game. If you're thinking of ending your life or hurting yourself, please talk to someone now: Samaritans on 116 123 in the UK and Ireland, 988 in the US and Canada, or findahelpline.com anywhere else. In danger right now? Ring your emergency number. This page is only a computer, so nobody here has seen it. If we read that wrong, say it another way.";
