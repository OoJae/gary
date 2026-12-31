/** One visit, from the button to the last computer being destroyed. */
import { randomBytes, randomUUID } from "node:crypto";
import type { Choice, Person, SealedFive } from "../../packages/shared/types.ts";
import type { LindaEvent, VisitEvent } from "../../packages/shared/messages.ts";
import { LIMITS } from "../../packages/shared/limits.ts";
import { notEnglish, visible } from "../../packages/shared/english.ts";
import { HELP, inTrouble } from "../../packages/shared/refuse.ts";
import { tally } from "../../packages/mind/linda.ts";
import { Feed, readLines, Refused } from "../common/server.ts";
import { COPY_PREFIX } from "../common/self.ts";
import type { Copy, Fleet } from "./fleet.ts";

export type Pitch = { kind: "text"; text: string } | { kind: "audio"; audio: Buffer; type: string };
export type Lane = "public" | "judge" | "owner";
export type Seal = (someone: string) => Promise<SealedFive>;
export interface VisitsOptions { fleet: Fleet; seal: Seal; limits?: Partial<Record<keyof typeof LIMITS, number>>; now?: () => number; refuse?: (text: string) => boolean }

const id = () => randomUUID().slice(0, 8);
/** What's painted on the asset tag: short, and the same as the end of the computer's name. */
export const assetOf = (name: string) => name.replace(COPY_PREFIX, "").replace(/-(gary|linda)$/, "").toUpperCase();

class Visit {
  readonly id = id() + id();
  readonly feed = new Feed<VisitEvent>();
  /** When his computer was asked for. Waiting in the queue doesn't count. */
  startedAt: number;
  lane: Lane; visitor: string;
  gary: Copy | null = null; linda: Copy | null = null;
  /** Fetched while they read the result, so nobody waits for him. */
  next: Copy | null = null; coming: Promise<void> | null = null;
  /** How many Garys this visit has had, counting one on his way. */
  garys = 1;
  /** told: this Gary has heard them. anyone: some Gary has. */
  five: SealedFive | null = null;
  told = false; anyone = false; busy = false; over = false; watchers = 0; lastSeen: number; pitched: Pitch | null = null; needed: string | null = null;
  constructor(visitor: string, lane: Lane, now: number) { this.visitor = visitor; this.lane = lane; this.startedAt = this.lastSeen = now; }
}

export class Visits {
  readonly #o: VisitsOptions; readonly #L: Record<keyof typeof LIMITS, number>; readonly #now: () => number;
  readonly #visits = new Map<string, Visit>(); readonly #line: Visit[] = []; #working = 0;
  /** Next Garys still being copied. Closing waits for them, or they'd be left behind. */
  readonly #coming = new Set<Promise<void>>();
  /** When visits started, for the hourly and daily limits. */
  #starts: Array<{ at: number; visitor: string; lane: string; visit: string; free?: true }> = [];

  constructor(o: VisitsOptions) { this.#o = o; this.#L = { ...LIMITS, ...o.limits }; this.#now = o.now ?? Date.now; }

  get(idOf: string): Visit { const v = this.#visits.get(idOf); if (!v) throw new Refused(404, "that visit is over"); v.lastSeen = this.#now(); return v; }
  /** When a Gary last said none of them can think. Cleared by the next one who can. */
  #mindless = 0;
  status() { return { working: this.#working, queued: this.#line.length, open: this.#visits.size, today: this.#starts.length, off: this.#mindless > 0 && this.#now() - this.#mindless < 600_000 }; }

  open(visitor: string, lane: Lane = "public"): Visit {
    const now = this.#now(), hour = now - 3_600_000;
    this.#starts = this.#starts.filter((s) => s.at > now - 86_400_000);
    // A link that has had its share for the day still works, like anybody else's.
    if (lane === "judge" && this.#starts.filter((s) => s.lane === "judge" && s.visitor === visitor).length >= this.#L.judgePerDay) lane = "public";
    if (lane === "public") {
      const pub = this.#starts.filter((s) => s.lane === "public");
      if (pub.filter((s) => s.at > hour && s.visitor === visitor && !s.free).length >= this.#L.visitsPerVisitorHour) throw new Refused(429, "You've met three Garys this hour. Give him a bit.");
      if (pub.length >= this.#L.perDay || pub.filter((s) => s.at > hour).length >= this.#L.perHour) throw new Refused(503, "Too many people are talking to Gary right now.");
    }
    if (this.#visits.size >= this.#L.waitingGarys - (lane === "public" ? this.#L.keptForJudges : 0)) throw new Refused(503, "Every spare computer is out. Try again in a minute.");
    const v = new Visit(visitor, lane, now); this.#visits.set(v.id, v);
    this.#starts.push({ at: now, visitor, lane, visit: v.id });
    // Judges and the owner go to the front. Everyone else waits their turn.
    if (lane !== "public") this.#line.unshift(v); else this.#line.push(v);
    this.#next(); return v;
  }

  #next() {
    while (this.#working < this.#L.atOnce && this.#line.length) {
      const v = this.#line.shift()!; if (v.over) continue;
      this.#working++;
      void this.#fetch(v).finally(() => { this.#working--; this.#next(); });
    }
    this.#line.forEach((v, i) => v.feed.push({ type: "queued", ahead: i + 1 }));
  }

  async #fetch(v: Visit) {
    v.startedAt = v.lastSeen = this.#now();
    v.feed.push({ type: "fetching" });
    try { await this.#pair(v); }
    catch (e) { this.#broke(v, e, "The computer didn't arrive. Try again."); await this.end(v.id); return; }
    if (v.over) return this.#clear(v);
    v.feed.push({ type: "arrived", asset: assetOf(v.gary!.name), gary: v.gary!.name, linda: v.linda!.name, copiedAt: v.gary!.copiedAt, tookMs: v.gary!.tookMs, waitedMs: v.gary!.waitedMs ?? 0 });
    await this.#maybeStart(v);
  }

  /** A Gary and a Linda. He's the one already waiting, if there is one. */
  async #pair(v: Visit) {
    const tag = randomBytes(3).toString("hex"), waiting = async () => { await v.coming; const c = v.next; if (c) { v.gary = c; v.next = null; } return c; };
    const made = await Promise.allSettled([waiting().then((c) => c ?? this.#o.fleet.copy("gary", `${COPY_PREFIX}${tag}-gary`)), this.#o.fleet.copy("linda", `${COPY_PREFIX}${tag}-linda`)]);
    const [g, l] = made;
    if (g.status === "fulfilled") v.gary = g.value;
    if (l.status === "fulfilled") v.linda = l.value;
    const bad = made.find((m) => m.status === "rejected"); if (bad) throw (bad as PromiseRejectedResult).reason;
  }

  need(visitId: string, someone: string) {
    const v = this.get(visitId); const clean = visible(someone).replace(/\s+/g, " ").trim().replace(/^someone\s+/i, "").replace(/[.!]+$/, "");
    if (v.five || v.needed) throw new Refused(409, "You've already said who needs you. It can't be changed now.");
    if (clean.split(" ").length < 2) throw new Refused(400, "Say a bit more. Someone who…");
    if (inTrouble(clean)) throw new Refused(400, HELP);
    if (notEnglish(clean)) throw new Refused(400, "Linda only speaks English, sorry. Try it in English.");
    if (clean.length > this.#L.needChars || clean.split(" ").length > this.#L.needWords) throw new Refused(400, "A bit shorter, please.");
    if (this.#o.refuse?.(clean)) throw new Refused(400, "Not that one, thanks.");
    v.needed = clean; void this.#maybeStart(v);
  }
  pitch(visitId: string, p: Pitch) {
    const v = this.get(visitId);
    if (v.busy) throw new Refused(409, "He's still listening.");
    if (v.told) throw new Refused(409, "He's already heard you.");
    v.pitched = this.#fit(p); void this.#maybeStart(v);
  }
  #fit(p: Pitch): Pitch {
    if (p.kind === "text") {
      const t = visible(p.text).replace(/\s+/g, " ").trim();
      if (inTrouble(t)) throw new Refused(400, HELP);
      if (notEnglish(t)) throw new Refused(400, "Gary only speaks English, sorry. Try it in English.");
      if (t.split(" ").length < 3) throw new Refused(400, "Tell him a bit more than that.");
      if (t.length > this.#L.pitchChars) throw new Refused(400, "That's too long. Ten seconds' worth.");
      if (this.#o.refuse?.(t)) throw new Refused(400, "Gary doesn't stay for that sort of talk.");
      return { kind: "text", text: t };
    }
    return p;
  }

  /** Gary hears nothing until he's here, you've spoken, and you've said who needs you. */
  async #maybeStart(v: Visit) {
    if (v.busy || v.over || !v.gary || !v.linda || !v.pitched || !v.needed) return;
    v.busy = true; const pitch = v.pitched; v.pitched = null;
    // A Sprite nobody has asked for anything goes to sleep after 30 seconds, and on some of Fly's machines she'd wake up without her five.
    const awake = setInterval(() => void (v.linda && fetch(`${v.linda.url}/health`, { signal: AbortSignal.timeout(10_000) }).then((r) => r.text()).catch(() => {})), 12_000);
    try {
      const code = randomBytes(16).toString("hex");
      // Sealed first, without looking at the pitch. From here the answer can't change.
      v.five ??= await this.#o.seal(v.needed);
      const people = shuffled(v.five.people);
      const res = await this.#send(v.linda, "/five", { code, people });
      if (!res.ok) throw new Error(`Linda refused the five: ${res.status}`);
      v.feed.push({ type: "sealed", people });
      v.told = v.anyone = true;
      const rang = await this.#listen(v, pitch, code);
      if (rang) await this.#wait(v);
    } catch (e) { this.#broke(v, e, "Something went wrong with the computers. Nobody kept what you said. Tell him again."); }
    finally { clearInterval(awake); v.busy = false; v.lastSeen = this.#now(); if (v.linda) await this.#destroy(v, "linda"); if (v.over) await this.#clear(v); }
  }

  #send(c: Copy, path: string, body: unknown) { return fetch(`${c.url}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(90_000) }); }

  async #listen(v: Visit, p: Pitch, code: string): Promise<boolean> {
    const where = v.linda!.url.startsWith("http://127.") ? v.linda!.url : v.linda!.name;
    const res = p.kind === "text"
      ? await this.#send(v.gary!, "/hear", { kind: "text", code, linda: where, text: p.text })
      : await fetch(`${v.gary!.url}/hear-audio`, { method: "POST", headers: { "content-type": p.type, "x-code": code, "x-linda": where }, body: new Uint8Array(p.audio), signal: AbortSignal.timeout(90_000) });
    if (!res.ok) throw new Error(`Gary refused: ${res.status}`);
    let rang = false;
    for await (const e of readLines<VisitEvent>(res)) {
      if (e.type === "voicemail") { rang = true; this.#mindless = 0; }
      if (e.type === "problem" && e.why === "mind") { this.#mindless = this.#now(); console.error("[porter] Claude isn't answering anyone. Is there credit left?"); }
      if (e.type === "problem") this.#forgive(v);
      v.feed.push(e);
    }
    return rang;
  }

  async #wait(v: Visit) {
    const res = await fetch(`${v.linda!.url}/choices`, { signal: AbortSignal.timeout(60_000) });
    let choices: Choice[] | null = null;
    for await (const e of readLines<LindaEvent>(res)) {
      if (e.type === "choice") v.feed.push({ type: "choice", index: e.index, sent: e.choice.sent, line: e.choice.line });
      if (e.type === "said") v.feed.push(e);
      if (e.type === "done") choices = e.choices;
      if (e.type === "problem") throw new Error(e.message);
    }
    if (!choices) throw new Error("Linda never decided");
    // Only here, on the porter, do her choices meet the sealed answer.
    v.feed.push({ type: "result", verdict: tally(choices, v.five!.yours), yours: v.five!.yours, people: v.five!.people });
    if (v.garys >= this.#L.garys || v.over) return;
    v.garys++; const coming = (v.coming = this.#fetchNext(v)); this.#coming.add(coming); void coming.finally(() => this.#coming.delete(coming));
  }

  /** Tell a Gary who has never heard it. The last one is destroyed first. The five people stay, so the two can be compared. */
  fresh(visitId: string, p: Pitch) {
    const v = this.get(visitId);
    if (v.busy) throw new Refused(409, "He's still listening.");
    if (!v.told || !v.five) throw new Refused(409, "He hasn't heard you once yet.");
    if (!v.next && !v.coming) throw new Refused(409, "That's all the Garys for one visit. Start again to get another.");
    void this.#retell(v, this.#fit(p));
  }
  async #retell(v: Visit, p: Pitch) {
    v.busy = true;
    try {
      v.feed.push({ type: "fetching" });
      if (v.gary) await this.#destroy(v, "gary");
      await this.#pair(v); v.coming = null; v.told = false;
      v.feed.push({ type: "arrived", asset: assetOf(v.gary!.name), gary: v.gary!.name, linda: v.linda!.name, copiedAt: v.gary!.copiedAt, tookMs: v.gary!.tookMs, waitedMs: v.gary!.waitedMs ?? 0 });
    } catch (e) { this.#broke(v, e, "The computer didn't arrive. Try again."); return; }
    finally { v.busy = false; if (v.over) await this.#clear(v); }
    if (v.over) return;
    v.pitched = p; void this.#maybeStart(v);
  }
  /** Copied as the result appears. If it fails, another is copied when they ask for him. */
  async #fetchNext(v: Visit) {
    try {
      const c = await this.#o.fleet.copy("gary", `${COPY_PREFIX}${randomBytes(3).toString("hex")}-gary`);
      v.next = c;
      if (v.over) return void await this.#destroy(v, "next");
      v.feed.push({ type: "next-ready", asset: assetOf(c.name), copiedAt: c.copiedAt });
    } catch (e) { console.error(`[porter] the next Gary didn't arrive: ${(e as Error).message.slice(0, 160)}`); }
  }

  async end(visitId: string) { const v = this.#visits.get(visitId); if (!v || v.over) return; v.over = true; if (!v.busy) await this.#clear(v); }
  async #clear(v: Visit) {
    // They thought about it for too long, or changed their mind. Nobody was heard, so it isn't one of their three.
    if (!v.anyone) this.#forgive(v);
    for (const who of ["linda", "gary", "next"] as const) if (v[who]) await this.#destroy(v, who);
    v.pitched = null; v.needed = null; v.five = null;
    this.#visits.delete(v.id); v.feed.close(); this.#next();
  }
  async #destroy(v: Visit, who: "gary" | "linda" | "next") {
    const c = v[who]!; v[who] = null;
    try { await this.#o.fleet.destroy(c.name); v.feed.push({ type: "destroyed", asset: assetOf(c.name), who: c.who, copiedAt: c.copiedAt, destroyedAt: new Date(this.#now()).toISOString() }); }
    catch (e) { console.error(`[porter] couldn't destroy ${c.name}, the sweep will: ${(e as Error).message.slice(0, 160)}`); }
  }
  #broke(v: Visit, e: unknown, message: string) { console.error(`[porter] visit failed: ${(e as Error).message.slice(0, 200)}`); this.#forgive(v); v.feed.push({ type: "problem", message, canRetry: true }); }
  /** A visit that broke doesn't use up one of theirs. After a few in an hour it does, or silence would be a way round the limit. */
  #forgive(v: Visit) {
    const hour = this.#now() - 3_600_000, mine = this.#starts.find((s) => s.visit === v.id);
    if (mine && this.#starts.filter((s) => s.visitor === v.visitor && s.at > hour && s.free).length < 3) mine.free = true;
  }

  #sweeping: Promise<void> | null = null;
  /** Every few seconds: end quiet and overdue visits, then destroy any copy nobody owns. One at a time, however slow Fly is today. */
  sweep(): Promise<void> { return (this.#sweeping ??= this.#sweep().finally(() => { this.#sweeping = null; })); }
  async #sweep() {
    const now = this.#now();
    for (const v of [...this.#visits.values()]) {
      const quiet = !v.busy && v.watchers === 0 && now - v.lastSeen > this.#L.quietMs;
      const idle = !v.busy && now - v.lastSeen > this.#L.idleMs && v.gary !== null;
      // Nobody is cut off in the middle of a call. One that's still going after three more minutes is stuck.
      const old = now - v.startedAt > this.#L.copyMaxMs + (v.busy ? 180_000 : 0);
      if (quiet || idle || old) { v.over = true; await this.#clear(v); }
    }
    const owned = new Set([...this.#visits.values()].flatMap((v) => [v.gary?.name, v.linda?.name, v.next?.name]));
    const lost = (await this.#o.fleet.living()).filter((c) => !owned.has(c.name) && now - c.madeAt > 45_000);
    await Promise.all(lost.map((c) => this.#o.fleet.destroy(c.name).catch((e) => console.error(`[porter] sweep: ${(e as Error).message.slice(0, 160)}`))));
  }
  async closeAll() { for (const v of [...this.#visits.values()]) { v.over = true; await this.#clear(v); } await Promise.allSettled([...this.#coming]); for (const c of await this.#o.fleet.living()) await this.#o.fleet.destroy(c.name).catch(() => {}); }
}
export type { Visit };

function shuffled(people: Person[]): Person[] { const a = [...people]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j]!, a[i]!]; } return a; }
