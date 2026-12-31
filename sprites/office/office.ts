/**
 * Your side of it. The same page as the public one, on a computer only you can open, and it remembers.
 * Every time you tell Gary what you do, the take is kept here. You choose which ones the public page shows.
 * Leave a voice memo in Box from your phone and it's told to a new Gary while you get on with your day.
 * Who that Gary's wife should be looking for is a line in a text file beside it. Gary does what the file says.
 */
import { appendFile, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import type { VisitEvent } from "../../packages/shared/messages.ts";
import { asPage, forPublic, neverLand, takesFrom, type Take } from "../../packages/shared/takes.ts";
import { LIMITS } from "../../packages/shared/limits.ts";
import { Refused, readJson, readLines, type Handler } from "../common/server.ts";
import type { Box, BoxFile } from "./box.ts";

export interface OfficeOptions {
  home: string;
  porter: (path: string, init?: RequestInit) => Promise<Response>;
  /** Null until Box is connected. */
  box: () => Promise<Box | null>;
  /** Where the public page takes what you publish. */
  counter: string | null;
  ownPage: (req: Parameters<Handler>[0]) => void;
}
const SOUND = /\.(m4a|mp3|mp4|wav|webm|ogg|oga|opus|aac|flac)$/i;
const TYPES: Record<string, string> = {
  m4a: "audio/mp4",
  mp4: "audio/mp4",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  webm: "audio/webm",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  opus: "audio/ogg",
  aac: "audio/aac",
  flac: "audio/flac",
};
const IN = "For Gary",
  OUT = "From Gary",
  MEMO_BYTES = 3_900_000,
  AT_ONCE = 3;
/** The line about who needs you, kept where you can change it from anywhere. */
const NOTE = "who needs me.txt",
  ISNOTE = /^who needs me\.(txt|md)$/i,
  NOTE_BYTES = 4000;
const page = (need: string) =>
  `# Gary reads this before every voice memo you leave him.\n# Finish the last line with one person, in a few words, like: Someone whose boiler has packed up\n# A memo can also say it in its own name: "whose boiler has packed up.m4a"\n\nSomeone ${need}\n`;
/** One person, in a few words, without the "someone". Null if it's too short or too long to be one. */
function asNeed(said: string): string | null {
  const need = said
      .replace(/\s+/g, " ")
      .trim()
      .replace(/^someone(\s+|$)/i, ""),
    words = need.split(" ").length;
  return need.length > LIMITS.needChars || words > LIMITS.needWords || words < 2 ? null : need;
}
/** The first line that isn't a note to you. */
const lineOf = (text: string) =>
  text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l && !l.startsWith("#")) ?? "";
interface Memo {
  id: string;
  name: string;
  tries: number;
  state: "done" | "failed" | "waiting";
  why?: string;
}

/** What the file in Box last said. A line Gary can't use is kept too, so the page can say what's wrong with it. */
interface Note {
  name: string;
  sha1: string;
  line: string;
  need: string | null;
}

export class Office {
  readonly #o: OfficeOptions;
  #takes: Take[] = [];
  #chosen = new Set<string>();
  #memos = new Map<string, Memo>();
  #need = "";
  #note: Note | null = null;
  #left = false;
  #checking: Promise<{ told: number; note: string }> | null = null;
  /** Writes happen one after another, so two takes landing together can't spoil a file. */
  #writing: Promise<unknown> = Promise.resolve();
  constructor(o: OfficeOptions) {
    this.#o = o;
  }

  async open() {
    await mkdir(this.#o.home, { recursive: true });
    const read = async (name: string) => readFile(`${this.#o.home}/${name}`, "utf8").catch(() => "");
    this.#takes = (await read("takes.jsonl"))
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l) as Take);
    const s = JSON.parse((await read("office.json")) || "{}") as {
      chosen?: string[];
      need?: string;
      memos?: Memo[];
      note?: Note | null;
      left?: boolean;
    };
    this.#chosen = new Set(s.chosen);
    this.#need = s.need ?? "";
    this.#note = s.note ?? null;
    this.#left = s.left ?? false;
    this.#memos = new Map((s.memos ?? []).map((m) => [m.id, m]));
    return this;
  }
  #write(work: () => Promise<unknown>) {
    return (this.#writing = this.#writing.then(work, work));
  }
  #save() {
    const file = `${this.#o.home}/office.json`;
    return this.#write(async () => {
      await writeFile(
        `${file}.new`,
        JSON.stringify(
          {
            chosen: [...this.#chosen],
            need: this.#need,
            note: this.#note,
            left: this.#left,
            memos: [...this.#memos.values()],
          },
          null,
          1,
        ),
      );
      await rename(`${file}.new`, file);
    });
  }
  async #keep(t: Take) {
    if (this.#takes.some((x) => x.id === t.id)) return;
    this.#takes.push(t);
    await this.#write(() => appendFile(`${this.#o.home}/takes.jsonl`, JSON.stringify(t) + "\n"));
    await this.publish();
    const box = await this.#o.box().catch(() => null);
    if (box)
      await box
        .add(
          await box.folder(OUT),
          `${t.at.slice(0, 10)} ${t.at.slice(11, 19).replaceAll(":", ".")} ${t.right} out of 5.md`,
          asPage(t),
        )
        .catch((e) => console.error(`[office] Box: ${(e as Error).message}`));
  }
  /** Watches one of your visits from the side, and keeps each take. */
  async follow(visit: string, from: Take["from"] = "page", onProblem?: (message: string) => void): Promise<Take[]> {
    const out: Take[] = [],
      r = await this.#o.porter(`/visits/${visit}/events?quiet=1`, {
        signal: AbortSignal.timeout(LIMITS.copyMaxMs + 60_000),
      });
    if (!r.ok) return out;
    for await (const t of takesFrom(readLines<VisitEvent>(r), from, visit, onProblem)) {
      await this.#keep(t);
      out.push(t);
      if (from === "memo") break;
    }
    return out;
  }
  /** Tells the public page the count, and the takes you chose. Nothing else about you leaves this computer. */
  async publish(): Promise<boolean> {
    if (!this.#o.counter) return false;
    try {
      const r = await fetch(`${this.#o.counter}/published`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(forPublic(this.#takes, this.#chosen)),
        signal: AbortSignal.timeout(10_000),
      });
      return r.ok;
    } catch (e) {
      console.error(`[office] the public page didn't answer: ${(e as Error).message}`);
      return false;
    }
  }

  /** New memos in Box, oldest first. Each is told to a Gary who has never met you. */
  check(): Promise<{ told: number; note: string }> {
    return (this.#checking ??= this.#check().finally(() => {
      this.#checking = null;
    }));
  }
  async #check() {
    const box = await this.#o.box();
    if (!box) return { told: 0, note: "Box isn't connected yet." };
    const folder = await box.folder(IN),
      all = await box.files(folder),
      changed = await this.#obey(box, folder, all),
      files = all.filter((f) => SOUND.test(f.name));
    // The same recording saved again is still the same recording. A new one under an old name isn't.
    const fresh = files.filter((f) => {
      const m = this.#memos.get(`${f.id}:${f.sha1}`);
      return !m || (m.state === "waiting" && m.tries < 2);
    });
    let told = 0,
      tried = 0,
      waiting = "",
      note = changed || (files.length ? "Nothing new." : `Put a voice memo in the “${IN}” folder in Box.`);
    for (const f of fresh) {
      if (tried >= AT_ONCE) break;
      const key = `${f.id}:${f.sha1}`,
        m: Memo = this.#memos.get(key) ?? { id: key, name: f.name, tries: 0, state: "waiting" };
      this.#memos.set(key, m);
      m.tries++;
      try {
        // A memo can carry its own answer in its name: "whose heating packed up.m4a".
        const named = f.name.replace(SOUND, "").replaceAll(/[_]+/g, " ").trim(),
          need = /^(someone )?(who|whose)\s/i.test(named) ? named : this.#who();
        // The next one may say it in its name.
        if (!need) {
          m.tries--;
          waiting ||= this.#note
            ? `${f.name} is waiting. Finish the line in “${this.#note.name}” first.`
            : `${f.name} is waiting. Say who needs you first.`;
          await this.#save();
          continue;
        }
        tried++;
        if (f.size > MEMO_BYTES) throw new Refused(413, "That memo is too long. Ten seconds is plenty.");
        const [take] = await this.#tell(
          await box.read(f.id),
          TYPES[f.name.split(".").pop()!.toLowerCase()] ?? "audio/mp4",
          need,
        );
        if (!take) throw new Error("no result came back");
        m.state = "done";
        told++;
        note = `Told ${told} ${told === 1 ? "Gary" : "Garys"}.`;
      } catch (e) {
        m.why = e instanceof Refused ? e.message : "Something broke on the way.";
        if (e instanceof Refused || m.tries >= 2) m.state = "failed";
        note = `${f.name}: ${m.why}`;
        console.error(`[office] a memo failed: ${(e as Error).message.slice(0, 160)}`);
      }
      await this.#save();
    }
    return { told, note: waiting ? (told ? `${note} ${waiting}` : waiting) : note };
  }
  /** Who his wife should be looking for: what the file says, or what you typed here if there's no file. */
  #who() {
    return this.#note ? this.#note.need : this.#need || null;
  }
  /** Reads the file if it has changed. The first time, one is left there for you. If you throw it away it isn't put back. */
  async #obey(box: Box, folder: string, all: BoxFile[]): Promise<string> {
    const file = all.find((f) => ISNOTE.test(f.name)),
      last = this.#note;
    if (!file) {
      if (last) {
        if (last.need) this.#need = last.need;
        this.#note = null;
        await this.#save();
        return "";
      }
      if (this.#left) return "";
      const text = page(this.#need);
      if (await box.add(folder, NOTE, text))
        this.#note = { name: NOTE, sha1: "", line: lineOf(text), need: asNeed(lineOf(text)) };
      this.#left = true;
      await this.#save();
      return "";
    }
    if (last && last.name === file.name && last.sha1 === file.sha1) return "";
    const line = file.size > NOTE_BYTES ? "" : lineOf((await box.read(file.id)).toString("utf8")).slice(0, 300),
      need = asNeed(line);
    this.#note = { name: file.name, sha1: file.sha1, line, need };
    this.#left = true;
    await this.#save();
    if (need && need !== (last ? last.need : this.#need)) return `Gary has read “${file.name}”.`;
    return need ? "" : `Gary can’t use “${file.name}” yet. Its last line should be one person, in a few words.`;
  }
  async #tell(audio: Buffer, type: string, need: string): Promise<Take[]> {
    const post = async (path: string, body: BodyInit, kind = "application/json") => {
      const r = await this.#o.porter(path, { method: "POST", headers: { "content-type": kind }, body });
      const j = (await r.json().catch(() => ({}))) as { id?: string; error?: string };
      if (!r.ok)
        throw r.status === 400
          ? new Refused(400, j.error ?? "Gary couldn't take that one.")
          : new Error(j.error ?? `the porter answered ${r.status}`);
      return j;
    };
    const { id } = await post("/visits", JSON.stringify({ visitor: "owner", lane: "owner" }));
    let why = "";
    try {
      const found = this.follow(id!, "memo", (m) => (why = m));
      found.catch(() => {});
      await post(`/visits/${id}/need`, JSON.stringify({ someone: need }));
      await post(`/visits/${id}/pitch`, new Uint8Array(audio), type);
      const takes = await found;
      if (!takes.length && why) throw new Refused(422, why);
      return takes;
    } finally {
      await post(`/visits/${id}/leave`, "{}").catch(() => {});
    }
  }

  readonly routes: Record<string, Handler> = {
    "GET /api/office": async () => ({
      json: {
        takes: [...this.#takes].reverse(),
        chosen: [...this.#chosen],
        need: this.#who() ?? "",
        note: this.#note && { name: this.#note.name, ok: !!this.#note.need },
        box: !!(await this.#o.box().catch(() => null)),
        folder: IN,
        never: neverLand(this.#takes),
        memos: [...this.#memos.values()]
          .reverse()
          .slice(0, 5)
          .map(({ name, state, why }) => ({ name, state, why })),
      },
    }),
    "POST /api/office/takes/([0-9a-f]{16}-\\d)": async (req, m) => {
      this.#o.ownPage(req);
      if (!this.#takes.some((t) => t.id === m[1])) throw new Refused(404, "no such take");
      const { published } = await readJson<{ published?: boolean }>(req, 200);
      if (published) this.#chosen.add(m[1]!);
      else this.#chosen.delete(m[1]!);
      await this.#save();
      return { json: { ok: true, reached: await this.publish() } };
    },
    "POST /api/office/need": async (req) => {
      this.#o.ownPage(req);
      const need = asNeed(String((await readJson<{ someone?: string }>(req, 1000)).someone ?? ""));
      if (this.#note) throw new Refused(409, `Gary goes by “${this.#note.name}” in Box now. Change it there.`);
      if (!need) throw new Refused(400, "One person, in a few words. Someone who…");
      this.#need = need;
      await this.#save();
      return { json: { ok: true, need } };
    },
    // Also run every few minutes by the Sprite's own clock.
    "POST /api/office/check": async (req) => {
      this.#o.ownPage(req);
      return { json: await this.check() };
    },
  };
}
