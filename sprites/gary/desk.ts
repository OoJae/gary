/**
 * What happens on Gary's actual screen. Inside a Sprite this types into a real editor on a real desktop.
 * Without a desktop it only writes the files.
 */
import { appendFile, mkdir, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import type { Note } from "../../packages/shared/types.ts";

const HOME = process.env.GARY_HOME ?? "/home/sprite/gary-desk";
const DISPLAY = process.env.GARY_DISPLAY;

function x(...args: string[]): Promise<void> {
  if (!DISPLAY) return Promise.resolve();
  return new Promise((resolve) => {
    const p = spawn("xdotool", args, { env: { ...process.env, DISPLAY }, stdio: "ignore" });
    const t = setTimeout(() => p.kill(), 6000);
    p.on("close", () => {
      clearTimeout(t);
      resolve();
    });
    p.on("error", () => {
      clearTimeout(t);
      resolve();
    });
  });
}
/** One thing at a time, in order: two hands typing at once makes a mess. */
let hands: Promise<unknown> = Promise.resolve();
const then = (work: () => Promise<unknown>) => (hands = hands.then(work, work));

export const lineFor = (n: Note) => (n.kind === "got" ? n.text : `${n.words} ???`);

export const desk = {
  file: (name: string) => `${HOME}/${name}`,
  async start(asset: string) {
    await mkdir(HOME, { recursive: true });
    await writeFile(this.file("day.log"), `${new Date().toISOString()} woke up as ${asset}\n`);
  },
  log(line: string) {
    return appendFile(this.file("day.log"), `${new Date().toISOString()} ${line}\n`).catch(() => {});
  },
  /** With a desktop, the only way into the notebook is typing it and saving it. Writing the file as well would fight his editor. */
  write(note: Note) {
    const line = lineFor(note);
    if (!DISPLAY) {
      then(() => appendFile(this.file("notebook.txt"), line + "\n"));
      return;
    }
    then(() => x("search", "--name", "notebook", "windowactivate", "--sync"));
    then(() => x("key", "ctrl+End"));
    then(() => x("type", "--delay", "28", "--", line));
    then(() => x("key", "Return"));
    then(() => x("key", "ctrl+s"));
  },
  /** Resolves when his hands are still. */
  still(): Promise<unknown> {
    return hands;
  },
  mowers() {
    then(() => x("search", "--name", "mower", "windowactivate", "--sync"));
    then(() => x("mousemove_relative", "--", "40", "60"));
    then(() => x("click", "--repeat", "4", "--delay", "260", "5"));
  },
  async voicemail(text: string, audio: Buffer | null) {
    await writeFile(this.file("voicemail.txt"), text + "\n");
    if (audio) await writeFile(this.file("voicemail.mp3"), audio);
  },
};
