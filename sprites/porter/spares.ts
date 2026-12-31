/**
 * Garys and Lindas copied a little early, so nobody waits for theirs. They sleep until someone comes.
 * Each still meets one visitor and is destroyed. If the shelf is empty, one is copied on the spot.
 */
import { randomBytes } from "node:crypto";
import { COPY_PREFIX } from "../common/self.ts";
import { untilReady, type Copy, type Fleet, type Who } from "./fleet.ts";

export interface SparesOptions {
  fleet: Fleet;
  /** The saved disks in use now. A spare made from any other is yesterday's Gary, and is thrown away. */
  saved: () => Record<Who, string>;
  /** How many of each to have waiting. */
  keep: number;
  /** After this long a spare is swapped for a newer one. */
  maxAgeMs?: number;
  now?: () => number;
  wake?: (c: Copy) => Promise<void>;
  /** How long a sleeping one gets to answer before a new one is copied as well. Awake ones answer in under 3 seconds. */
  patienceMs?: number;
}
interface Spare {
  copy: Copy;
  saved: string;
  madeAt: number;
}
const BOTH = ["gary", "linda"] as const;

export class Spares implements Fleet {
  readonly #o: SparesOptions;
  readonly #now: () => number;
  readonly #shelf: Record<Who, Spare[]> = { gary: [], linda: [] };
  /** When each was given to a visitor. The sweep counts from here, not from when it was copied. */
  readonly #given = new Map<string, number>();
  #filling: Promise<void> | null = null;
  #shut = false;
  constructor(o: SparesOptions) {
    this.#o = o;
    this.#now = o.now ?? Date.now;
  }

  get waiting(): Record<Who, number> {
    return { gary: this.#shelf.gary.length, linda: this.#shelf.linda.length };
  }

  /** Someone from the shelf if there is one. The name is only used if a new copy has to be made. */
  async copy(who: Who, name: string, saved?: string): Promise<Copy> {
    // Asked for one disk in particular: that's the test of a new morning, and it has to be a new copy.
    if (saved) return this.#o.fleet.copy(who, name, saved);
    let s = this.#shelf[who].shift();
    for (; s && s.saved !== this.#o.saved()[who]; s = this.#shelf[who].shift()) {
      this.#given.set(s.copy.name, this.#now());
      void this.#drop(s);
    }
    if (!s) {
      void this.fill();
      return this.#o.fleet.copy(who, name);
    }
    const spare = s,
      asked = Date.now();
    this.#given.set(spare.copy.name, this.#now());
    void this.fill();
    const waking = (this.#o.wake ?? ((c: Copy) => untilReady(c.url, 25_000)))(spare.copy).then((): Copy => ({
      ...spare.copy,
      waitedMs: Math.max(1, this.#now() - spare.madeAt),
    }));
    const soon = await Promise.race([
      waking.catch(() => null),
      new Promise<null>((r) => setTimeout(r, this.#o.patienceMs ?? 3000, null)),
    ]);
    if (soon) return soon;
    // One that oversleeps is often not alone, so the next on the shelf isn't trusted either. A new one is copied, and whoever is ready first goes.
    const making = this.#o.fleet.copy(who, name),
      first = await Promise.any([waking, making]).catch((e: AggregateError) => e.errors.at(-1) as Error),
      overslept = !(first instanceof Error) && first.name === spare.copy.name;
    console.error(
      `[porter] spare ${spare.copy.name} overslept: ${overslept ? "it answered" : first instanceof Error ? "nobody came" : "a new one came"} after ${Date.now() - asked} ms`,
    );
    if (overslept)
      void making
        .then((c) => this.destroy(c.name))
        .catch((e) =>
          console.error(`[porter] the extra copy wasn't needed, and: ${(e as Error).message.slice(0, 120)}`),
        );
    else void this.#drop(spare);
    if (first instanceof Error) throw first;
    return first;
  }
  async destroy(name: string) {
    await this.#o.fleet.destroy(name);
    this.#given.delete(name);
  }
  /** Everyone but those on the shelf, who belong here and aren't lost. */
  async living() {
    const here = new Set(BOTH.flatMap((w) => this.#shelf[w].map((s) => s.copy.name)));
    return (await this.#o.fleet.living())
      .filter((c) => !here.has(c.name))
      .map((c) => ({ ...c, madeAt: this.#given.get(c.name) ?? c.madeAt }));
  }

  /** Bring the shelf up to date. Safe to call at any time: only one of these runs at once. */
  fill(): Promise<void> {
    return (this.#filling ??= this.#fill().finally(() => {
      this.#filling = null;
    }));
  }
  async #fill() {
    while (!this.#shut) {
      for (const w of BOTH) {
        const old = this.#shelf[w].filter((s) => s.saved !== this.#o.saved()[w]);
        this.#shelf[w] = this.#shelf[w].filter((s) => !old.includes(s));
        for (const s of old) void this.#drop(s);
      }
      const short = BOTH.filter((w) => this.#shelf[w].length < this.#o.keep || this.#aged(w));
      if (!short.length || !this.#o.keep) return;
      const made = await Promise.allSettled(short.map((w) => this.#make(w)));
      // Not in a hurry: whoever calls this on a timer will try again.
      for (const m of made)
        if (m.status === "rejected")
          console.error(`[porter] couldn't make a spare: ${(m.reason as Error).message.slice(0, 160)}`);
      if (made.some((m) => m.status === "rejected")) return;
    }
  }
  #aged(w: Who) {
    const first = this.#shelf[w][0];
    return !!first && this.#now() - first.madeAt > (this.#o.maxAgeMs ?? 3_600_000);
  }
  async #make(who: Who) {
    const saved = this.#o.saved()[who],
      madeAt = this.#now(),
      copy = await this.#o.fleet.copy(who, `${COPY_PREFIX}${randomBytes(3).toString("hex")}-${who}`, saved),
      s = { copy, saved, madeAt };
    if (this.#shut) return this.#drop(s);
    this.#shelf[who].push(s);
    // The newer one arrives before the older one goes, so the shelf is never bare.
    if (this.#shelf[who].length > this.#o.keep) await this.#drop(this.#shelf[who].shift()!);
  }
  /** If this fails, the sweep finds it: it's no longer on the shelf. */
  async #drop(s: Spare) {
    await this.destroy(s.copy.name).catch((e) =>
      console.error(`[porter] couldn't destroy spare ${s.copy.name}: ${(e as Error).message.slice(0, 160)}`),
    );
  }
  async close() {
    this.#shut = true;
    await this.#filling?.catch(() => {});
    await Promise.all(BOTH.flatMap((w) => this.#shelf[w].splice(0).map((s) => this.#drop(s))));
  }
}
