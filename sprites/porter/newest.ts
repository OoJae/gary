/**
 * Which saved Gary the copies are made from. Each morning the mold saves a new one with the original's day on it.
 * The porter tries one copy of it first, and only switches if that copy wakes up with the right day on its desk. Three tries, an hour apart.
 */
import { randomBytes } from "node:crypto";
import { readFile, rename, writeFile } from "node:fs/promises";
import { checkDay, type Day } from "../../packages/shared/day.ts";
import { COPY_PREFIX } from "../common/self.ts";
import type { Fleet } from "./fleet.ts";

interface Kept {
  id: string;
  days: Array<Pick<Day, "date" | "diary" | "sticky">>;
  bad: string[];
}
export interface NewestOptions {
  file: string;
  mold: string;
  fleet: Pick<Fleet, "copy" | "destroy">;
  first: string;
}

export class Newest {
  readonly #o: NewestOptions;
  #kept: Kept;
  #looking: Promise<string> | null = null;
  private constructor(o: NewestOptions, kept: Kept) {
    this.#o = o;
    this.#kept = kept;
  }
  static async open(o: NewestOptions) {
    let kept: Kept = { id: o.first, days: [], bad: [] };
    try {
      const was = JSON.parse(await readFile(o.file, "utf8")) as Kept & { first?: string };
      if (was.first === o.first) kept = { id: was.id, days: was.days, bad: was.bad };
      else kept.days = was.days;
    } catch {
      /* the first time */
    }
    return new Newest(o, kept);
  }
  get id() {
    return this.#kept.id;
  }
  /** The last few days of the original's diary, newest first. */
  get days() {
    return this.#kept.days;
  }

  look(): Promise<string> {
    return (this.#looking ??= this.#look().finally(() => {
      this.#looking = null;
    }));
  }
  async #look(): Promise<string> {
    const r = await fetch(`${this.#o.mold}/health`, { signal: AbortSignal.timeout(70_000) });
    if (!r.ok) throw new Error(`the mold answered ${r.status}`);
    const { saved, day } = (await r.json()) as { saved?: { id: string; date: string } | null; day?: unknown },
      d = checkDay(day);
    // New code is saved with whatever day was on the desk, and the mold forgets its own save. So this day is already in use.
    if (!saved && d && this.#kept.id === this.#o.first && d.date > (this.#kept.days[0]?.date ?? "")) {
      this.#remember(d);
      await this.#save();
      return `the diary for ${d.date} came with the new code`;
    }
    if (!saved || !d || saved.date !== d.date || !/^[\w.-]{1,64}$/.test(saved.id)) return "nothing new";
    if (saved.id === this.#kept.id) return "nothing new";
    if (this.#kept.bad.filter((id) => id === saved.id).length >= 3) return `${saved.id} didn't work before`;
    const name = `${COPY_PREFIX}${randomBytes(3).toString("hex")}-gary`;
    try {
      const copy = await this.#o.fleet.copy("gary", name, saved.id),
        woke = (await (await fetch(`${copy.url}/health`, { signal: AbortSignal.timeout(10_000) })).json()) as {
          today?: string;
        };
      if (woke.today !== d.date) throw new Error(`it woke up on ${woke.today ?? "no day at all"}`);
    } catch (e) {
      this.#kept.bad = [...this.#kept.bad, saved.id].slice(-20);
      await this.#save();
      throw new Error(`stayed with ${this.#kept.id}, because ${saved.id} failed its test: ${(e as Error).message}`);
    } finally {
      await this.#o.fleet.destroy(name).catch(() => {});
    }
    this.#kept.id = saved.id;
    this.#remember(d);
    await this.#save();
    return `switched to ${saved.id}`;
  }
  #remember(d: Day) {
    this.#kept.days = [
      { date: d.date, diary: d.diary, sticky: d.sticky },
      ...this.#kept.days.filter((x) => x.date !== d.date),
    ].slice(0, 7);
  }
  async #save() {
    await writeFile(`${this.#o.file}.new`, JSON.stringify({ first: this.#o.first, ...this.#kept }));
    await rename(`${this.#o.file}.new`, this.#o.file);
  }
}
