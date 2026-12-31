/**
 * The night the Gary who isn't a copy hears what you do. It can only happen once.
 *   node sprites/original/once.ts FILE      FILE holds the words, as JSON: {"words": "..."}
 * He talks to nobody. He listens, writes in his own notebook, records a voicemail, and prints it.
 */
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { splitPhrases, trimToLimit, wordsFromText } from "../../packages/shared/phrases.ts";
import { Gary } from "../../packages/mind/gary.ts";
import { mind } from "../common/mind.ts";

const HOME = process.env.ORIGINAL_HOME ?? "/home/sprite/gary",
  path = `${HOME}/once.json`;
const before = await readFile(path, "utf8").catch(() => null);
if (before) {
  console.error(`he's already been told: ${(JSON.parse(before) as { at: string }).at}`);
  process.exit(3);
}
const { words } = JSON.parse(await readFile(process.argv[2]!, "utf8")) as { words: string };
if (!words?.trim()) throw new Error("nothing to tell him");
await mkdir(HOME, { recursive: true });
const kept = trimToLimit(wordsFromText(words)).words,
  gary = new Gary(await mind());
for (const p of splitPhrases(kept)) await gary.hear(p);
const vm = await gary.voicemail(),
  notes = gary.notebook.notes.map((n) => (n.kind === "got" ? n.text : `${n.words} ???`));
const once = { at: new Date().toISOString(), words: kept.map((w) => w.text).join(" "), notes, voicemail: vm.text };
// "wx" fails if the file is there, so two tellings at the same moment can't both count.
await writeFile(path, JSON.stringify(once), { flag: "wx" });
await appendFile(`${HOME}/notebook.txt`, notes.join("\n") + "\n");
console.log(JSON.stringify(once));
