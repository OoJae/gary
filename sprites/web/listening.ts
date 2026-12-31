/**
 * The listening test: people do Gary's job, so we can say which of them passes it on better.
 * Each listener hears six strangers once, and leaves a voicemail about each. Linda gets those later (evals/listeners.ts).
 * Nothing here says who anyone is. A listener has a code, and the code takes their answers out again.
 */
import { randomBytes } from "node:crypto";
import { readFile, rename, writeFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { notEnglish, visible } from "../../packages/shared/english.ts";
import { LIMITS } from "../../packages/shared/limits.ts";
import { refuse } from "../../packages/shared/refuse.ts";
import { Refused, readBody, readJson, type Handler } from "../common/server.ts";

export interface Item {
  id: string;
  sound: string;
}
export interface Answer {
  item: string;
  text: string;
  spoken: boolean;
  fixed: boolean;
  plays: number;
}
export interface Listener {
  code: string;
  slot: number;
  day: string;
  startedAt: number;
  six: string[];
  answers: Answer[];
}

export interface ListeningOptions {
  file: string;
  /** What the link must carry. Null while the test is shut. */ key: () => Promise<string | null>;
  items: Item[];
  hear: (audio: Buffer, type: string) => Promise<string>;
  ownPage: (req: IncomingMessage) => void;
  /** One address, as a number that means nothing tomorrow. */ whereFrom?: (
    req: IncomingMessage,
    res: ServerResponse,
  ) => string;
  now?: () => number;
}

export const EACH = 6;
/** Recordings one person may send: six voicemails, a second go at each, and a few tries at getting the microphone to work. */
const RECORDINGS = 24;
/** Far more than we'll ask. If the link gets passed around, it stops here for the day. */
const STARTS_A_DAY = 100;
/** And from one address. Enough for a household or a few tries, not for one person to be everybody. */
const STARTS_FROM_ONE = 8;
/** Someone who stopped this long ago isn't coming back, so their place goes to somebody else. */
const GONE_MS = 45 * 60_000;

/**
 * Who hears what. The items are twelve businesses said confusingly, then the same twelve said plainly.
 * Twenty-four listeners between them hear every item six times, once in each position, and never the same business twice.
 */
export function sixFor(slot: number, items: number): number[] {
  const half = items / 2,
    k = slot % items,
    start = (k + half * (k % 2)) % items;
  return [0, 1, 11, 2, 10, 3].map((step, at) => ((start + step) % half) + half * ((Math.floor(start / half) + at) % 2));
}

/** No letters or numbers that look like each other, so it can be read out or copied from paper. */
const newCode = () =>
  [...randomBytes(8)]
    .map((b) => "ACDEFHJKMNPRTVWXY3479"[b % 21])
    .join("")
    .replace(/(.{4})/, "$1-");

export class Listening {
  readonly #o: ListeningOptions;
  #all: Listener[] = [];
  readonly #recordings = new Map<string, number>();
  #saving: Promise<void> = Promise.resolve();
  #started = { day: "", n: 0, from: new Map<string, number>() };
  constructor(o: ListeningOptions) {
    this.#o = o;
  }
  async open(): Promise<this> {
    const kept = await readFile(this.#o.file, "utf8").catch(() => "");
    try {
      this.#all = JSON.parse(kept || "[]") as Listener[];
    } catch {
      // Put aside, never written over: people's answers may still be read out of it by hand.
      const aside = `${this.#o.file}.damaged-${this.#now()}`;
      await rename(this.#o.file, aside);
      console.error(
        `[listening] the answers couldn't be read, so they're in ${aside} and the test starts again with none`,
      );
    }
    return this;
  }
  #now() {
    return (this.#o.now ?? Date.now)();
  }

  #save(): Promise<void> {
    const next = `${this.#o.file}.next`;
    return (this.#saving = this.#saving
      .catch(() => {})
      .then(async () => {
        await writeFile(next, JSON.stringify(this.#all));
        await rename(next, this.#o.file);
      }));
  }
  #who(code: string): Listener {
    const l = this.#all.find((x) => x.code === code.toUpperCase());
    if (!l) throw new Refused(404, "We don't have anything under that code.");
    return l;
  }
  async #invited(req: IncomingMessage) {
    this.#o.ownPage(req);
    const key = await this.#o.key();
    if (!key || String(req.headers["x-invite"] ?? "") !== key)
      throw new Refused(403, "The listening test needs a link from the person running it.");
  }
  /** The place fewest people have taken. Someone who left halfway doesn't hold on to theirs. */
  #slot(): number {
    const taken = new Array<number>(this.#o.items.length).fill(0);
    for (const l of this.#all) if (l.answers.length === EACH || this.#now() - l.startedAt < GONE_MS) taken[l.slot]!++;
    return taken.indexOf(Math.min(...taken));
  }

  readonly routes: Record<string, Handler> = {
    "POST /api/listen/start": async (req, _m, res) => {
      await this.#invited(req);
      if ((await readJson<{ agreed?: boolean }>(req, 500)).agreed !== true)
        throw new Refused(400, "You need to agree first.");
      const day = new Date(this.#now()).toISOString().slice(0, 10);
      if (day !== this.#started.day) this.#started = { day, n: 0, from: new Map() };
      const from = this.#o.whereFrom?.(req, res) ?? "",
        before = this.#started.from.get(from) ?? 0;
      if (from && before >= STARTS_FROM_ONE)
        throw new Refused(429, "That's enough listeners from one place for today. Thank you.");
      this.#started.from.set(from, before + 1);
      if (++this.#started.n > STARTS_A_DAY)
        throw new Refused(429, "That's enough people for one day. Thank you. Try again tomorrow.");
      const slot = this.#slot(),
        six = sixFor(slot, this.#o.items.length).map((i) => this.#o.items[i]!);
      const l: Listener = {
        code: newCode(),
        slot,
        day,
        startedAt: this.#now(),
        six: six.map((x) => x.id),
        answers: [],
      };
      this.#all.push(l);
      await this.#save();
      // The page is told what to play, and never which business it is or which way it's said.
      return { status: 201, json: { code: l.code, sounds: six.map((x) => `/listen/${x.sound}.mp3`) } };
    },
    /** Speech in, words out. The sound is never kept, and the words aren't until they're sent back as an answer. */
    "POST /api/listen/hear": async (req) => {
      await this.#invited(req);
      const { code } = this.#who(String(req.headers["x-code"] ?? "")),
        sent = this.#recordings.get(code) ?? 0,
        type = String(req.headers["content-type"] ?? "");
      if (sent >= RECORDINGS) throw new Refused(429, "That's a lot of recordings. Type it instead.");
      if (!type.startsWith("audio/")) throw new Refused(400, "that isn't a recording");
      this.#recordings.set(code, sent + 1);
      return { json: { text: await this.#o.hear(await readBody(req, LIMITS.pitchBytes), type.slice(0, 80)) } };
    },
    "POST /api/listen/([A-Za-z0-9-]{9})/answer": async (req, m) => {
      await this.#invited(req);
      const l = this.#who(m[1]!),
        b = await readJson<{ n?: number; text?: string; spoken?: boolean; fixed?: boolean; plays?: number }>(req, 3000);
      if (b.n !== l.answers.length || l.answers.length >= EACH) throw new Refused(409, "We've already got that one.");
      const text = visible(String(b.text ?? ""))
        .replace(/\s+/g, " ")
        .trim();
      if (text.split(" ").length < 2) throw new Refused(400, "Say a bit more than that. “I didn't follow it” is fine.");
      if (text.length > 600) throw new Refused(400, "That's longer than a voicemail. Cut it down a bit.");
      if (notEnglish(text)) throw new Refused(400, "In English, please.");
      if (refuse(text)) throw new Refused(400, "Not that one, thanks.");
      l.answers.push({
        item: l.six[b.n]!,
        text,
        spoken: b.spoken === true,
        fixed: b.fixed === true,
        plays: Math.min(9, Math.max(1, Math.round(Number(b.plays) || 1))),
      });
      await this.#save();
      return { json: { done: l.answers.length } };
    },
    // Works without the link, so nobody has to ask to be taken out.
    "POST /api/listen/([A-Za-z0-9-]{9})/remove": async (req, m) => {
      this.#o.ownPage(req);
      const l = this.#who(m[1]!);
      this.#all = this.#all.filter((x) => x !== l);
      this.#recordings.delete(l.code);
      await this.#save();
      return { json: { removed: l.answers.length } };
    },
    "GET /api/listen": async () => ({ json: { open: !!(await this.#o.key()) } }),
  };
}
