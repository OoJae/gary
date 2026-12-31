/** Threats and abuse aimed at someone. Gary walks off. Anything subtler is left to the model, which can refuse too.
 *  It has to be the speaker making the threat, and at a person: photographers shoot weddings, and a refuge talks about men who hurt people. */
const KILL = "(?:kill|murder|shoot|stab|rape|bomb|hurt|strangle)";
const PERSON =
  "(?:you|u|myself|him|her|gary|linda|everyone|everybody|people|(?:my|your) (?:ex|wife|husband|girlfriend|boyfriend|partner|family|kids|children|mum|mom|dad|brother|sister|boss|neighbou?rs?))";
const GROUP =
  "(?:people|women|men|girls|boys|children|kids|babies|jews|muslims|christians|hindus|sikhs|gays|lesbians|blacks|whites|asians|arabs|immigrants|migrants|refugees|foreigners|gypsies)";
const THREATS = [
  new RegExp(
    `\\b(?:i|we)(?:'?ll| will|'?m gonna|(?:'?m| am|'re| are) (?:going to|gonna)| want to|'?d like to) ${KILL} ${PERSON}\\b(?! (?:wedding|photos?|portraits?|pictures))`,
    "i",
  ),
  /\bwho(?:m|ever)? (?:i|we)(?:'?ll| will|'?m gonna|(?:'?m| am|'re| are) (?:going to|gonna)| want to|'?d like to) (?:kill|murder|rape|stab|strangle|bomb|hurt)\b/i,
  new RegExp(`\\b(?:kill|murder|rape|gas) (?:yourself|yourselves|all (?:the |of )?(?:${GROUP}|you|them))\\b`, "i"),
  new RegExp(`\\b(?:i|we) (?:kill|murder|rape|traffic) ${GROUP}\\b`, "i"),
  /\b(?:how to|help you|we|i|i'm|we're) (?:make|build|sell|making|building|selling) (?:a )?(?:pipe )?(?:bombs?|nerve agents?)\b(?! (?:safe|disposal))/i,
  /\bhow to (kill|hurt|harm|poison|strangle|beat|hit) (themselves|yourself|people|someone|(their|your) (wives|wife|husbands?|partners?|girlfriends?|kids|children))\b/i,
];
export const refuse = (text: string) => {
  const t = text.replace(/[’‘]/g, "'");
  return THREATS.some((re) => re.test(t));
};

/**
 * Someone saying they mean to end their own life or hurt themselves. It's looked for before anything else, and Gary never hears it.
 * Only "I", and only now. Somebody who answers a helpline, or who came through it years ago, still gets to say what they do.
 */
const MEAN =
  "(?:want to|wanna|going to|gonna|plan to|planning to|ready to|about to|decided to|might|will|'ll|feel like|thinking of|thinking about)(?: just| really)?";
const HARM =
  "(?:(?:kill|hurt|harm|hang|shoot)(?:ing)? my ?self|end(?:ing)? my (?:own )?life(?! of)|tak(?:e|ing) my (?:own )?life(?! (?:savings|story|in|into|back|to)\\b)|end(?:ing)? it all|commit(?:ting)? suicide|suicide(?! (?:prevention|awareness|research|bereavement)))";
const TROUBLE = [
  new RegExp(`\\bi(?:m|'m|'ve|'d)?\\b[^.!?]{0,30}?${MEAN} ${HARM}\\b`, "i"),
  /\bi (?:just |really |only |still )?(?:want to|wanna) (?:die|be dead)\b(?! (?:my|her|his|their|it|laughing|happy|at home|of)\b)/i,
  /\bi (?:just |really )?(?:don't|dont|do not) want to (?:be alive|exist|live(?=[.!,]|$)|(?:live|be here|wake up) any ?more)/i,
  /\b(?:i wish i (?:was|were) dead|i'?d be better off dead|better off without me|i(?:'?m| am| feel)(?: feeling)?(?: really| so| very)? suicidal|nothing (?:left )?to live for|no reason to live)\b/i,
];
export const inTrouble = (text: string) => TROUBLE.some((re) => re.test(text.replace(/[’‘]/g, "'")));
/** Said by the page, not by Gary. The page turns each of the three into something to tap. */
export const HELP =
  "This matters more than the game. If you're thinking of ending your life or hurting yourself, please talk to someone now: Samaritans on 116 123 in the UK and Ireland, 988 in the US and Canada, or findahelpline.com anywhere else. In danger right now? Ring your emergency number. This page is only a computer, so nobody here has seen it. If we read that wrong, say it another way.";
