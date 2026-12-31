/** Try one pitch: node evals/hear.ts "what you do" "whose ..." */
import { hearing } from "./hearing.ts";
import { localClaude, spent } from "./local-claude.ts";
import { loadPeople } from "../packages/mind/people.ts";
import { lexicalSearch, sealFive } from "../packages/mind/neighbours.ts";

const [pitch, need] = process.argv.slice(2);
if (!pitch) {
  console.error('node evals/hear.ts "what you do" ["whose heating packed up"]');
  process.exit(1);
}
const m = localClaude(process.env.MODEL ?? "claude-haiku-5-5");
const five = need ? await sealFive(lexicalSearch(loadPeople()), need, { model: m }) : null;
const h = await hearing({ gary: m, linda: m }, pitch, five);
console.log("HEARD    ", h.phrases.join("  |  "));
for (const n of h.notes) console.log("NOTEBOOK ", n.kind === "got" ? `${n.text}   <- "${n.quote}"` : `${n.words} ???`);
console.log("VOICEMAIL", h.voicemail.text, h.voicemail.tries > 1 ? `(${h.voicemail.tries} tries)` : "");
if (h.verdict && five) {
  console.log(
    "LINDA    ",
    `right ${h.verdict.right}/5. Sent: ${five.people.find((p) => p.id === h.verdict!.sent)?.someone ?? "nobody"}. "${h.verdict.line}"`,
  );
}
console.log(spent);
