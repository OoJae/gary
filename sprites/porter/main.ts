/** The porter: the only computer that can make or destroy the others. It holds no token and shows nothing to the public. */
import { mkdir, writeFile } from "node:fs/promises";
import { LIMITS } from "../../packages/shared/limits.ts";
import { refuse } from "../../packages/shared/refuse.ts";
import { Refused, readBody, readJson, serve } from "../common/server.ts";
import { LocalFleet, SpriteFleet, type Fleet } from "./fleet.ts";
import { Newest } from "./newest.ts";
import { Spares } from "./spares.ts";
import { told } from "./told.ts";
import { seal, searching, searchWorks, stayAwake } from "./seal.ts";
import { Visits } from "./visits.ts";

const HOME = process.env.PORTER_HOME ?? "/home/sprite/porter";
await mkdir(HOME, { recursive: true });
// Which Linda is in use, for once.ts, which runs beside this program.
await writeFile(`${HOME}/linda-saved`, process.env.LINDA_CHECKPOINT ?? "v1");
const making: Fleet =
  process.env.FLEET === "local"
    ? new LocalFleet(`${HOME}/copies`)
    : new SpriteFleet({
        molds: { gary: "gary-mold", linda: "linda-mold" },
        journal: `${HOME}/copies.log`,
        checkpoint: async () => ({ gary: newest.id, linda: process.env.LINDA_CHECKPOINT ?? "v1" }),
      });
/** Two of each, asleep, so nobody waits ten seconds for a computer. On a laptop, none unless asked for. */
const fleet = new Spares({
  fleet: making,
  keep: Number(process.env.SPARES ?? (process.env.FLEET === "local" ? 0 : 2)),
  saved: () => ({ gary: newest.id, linda: process.env.LINDA_CHECKPOINT ?? "v1" }),
});
const newest = await Newest.open({
  file: `${HOME}/newest.json`,
  mold: process.env.MOLD_URL ?? "http://gary--gary-mold.sprite.internal",
  fleet,
  first: process.env.GARY_CHECKPOINT ?? "v1",
});
let looked: Promise<unknown> = Promise.resolve();
/** Once an hour, so a new morning is picked up without keeping the mold awake. */
const look = () =>
  newest.look().then(
    (s) => {
      if (s !== "nothing new") console.log(`[porter] ${s}`);
    },
    (e) => console.error(`[porter] ${(e as Error).message.slice(0, 200)}`),
  );
if (process.env.FLEET !== "local" || process.env.MOLD_URL) {
  looked = look();
  setInterval(() => void look(), 3_600_000).unref();
}

stayAwake();
const visits = new Visits({ fleet, refuse, seal });
// Also swaps the spares after a new morning, and any that have waited too long.
void looked.then(() => fleet.fill());
setInterval(() => void fleet.fill(), 20_000).unref();

setInterval(
  () => void visits.sweep().catch((e) => console.error(`[porter] sweep failed: ${(e as Error).message}`)),
  5000,
).unref();
let leaving = false;
for (const sig of ["SIGTERM", "SIGINT"] as const)
  process.on(sig, () => {
    if (leaving) return;
    leaving = true;
    void Promise.all([visits.closeAll(), fleet.close()]).finally(() => process.exit(0));
  });

const MOLD = process.env.MOLD_URL ?? (process.env.FLEET === "local" ? null : "http://gary--gary-mold.sprite.internal");
const laneOf = (v: unknown) => (v === "judge" || v === "owner" ? v : ("public" as const));
await serve("porter", Number(process.env.PORT ?? 8083), {
  "GET /status": async () => ({
    json: {
      ...visits.status(),
      spares: fleet.waiting,
      search: searching(),
      searchWorks: searchWorks(),
      once: await told(HOME),
      days: newest.days.slice(0, 3),
      limits: LIMITS,
    },
  }),
  // For the listening test. The page's computer has no connections, so the sound goes to the Gary mold, which can hear, and only the words come back.
  "POST /words": async (req) => {
    const audio = await readBody(req, LIMITS.pitchBytes);
    const r = await (
      MOLD
        ? fetch(`${MOLD}/words`, {
            method: "POST",
            headers: { "content-type": String(req.headers["content-type"] ?? "audio/webm") },
            body: new Uint8Array(audio),
            signal: AbortSignal.timeout(25_000),
          })
        : Promise.reject(new Error("no mold"))
    ).catch(() => {
      throw new Refused(503, "We couldn't turn that into words. Type it instead.");
    });
    return { status: r.status, json: await r.json() };
  },
  "POST /visits": async (req) => {
    const b = await readJson<{ visitor?: string; address?: string; lane?: string }>(req, 1000),
      who = String(b.visitor ?? "someone").slice(0, 64);
    return { status: 201, json: { id: visits.open(who, laneOf(b.lane), String(b.address ?? who).slice(0, 64)).id } };
  },
  "POST /visits/([0-9a-f]+)/need": async (req, m) => {
    visits.need(m[1]!, String((await readJson<{ someone?: string }>(req, 2000)).someone ?? ""));
    return { json: { ok: true } };
  },
  "POST /visits/([0-9a-f]+)/(pitch|fresh)": async (req, m) => {
    const type = String(req.headers["content-type"] ?? "");
    const pitch = type.startsWith("audio/")
      ? { kind: "audio" as const, audio: await readBody(req, 4_000_000), type }
      : { kind: "text" as const, text: String((await readJson<{ text?: string }>(req, 4000)).text ?? "") };
    if (m[2] === "fresh") visits.fresh(m[1]!, pitch);
    else visits.pitch(m[1]!, pitch);
    return { json: { ok: true } };
  },
  // They're still typing.
  "POST /visits/([0-9a-f]+)/here": (_req, m) => {
    visits.get(m[1]!);
    return { json: { ok: true } };
  },
  "POST /visits/([0-9a-f]+)/leave": async (_req, m) => {
    await visits.end(m[1]!);
    return { json: { ok: true } };
  },
  "GET /visits/([0-9a-f]+)/screens": (_req, m) => {
    const v = visits.get(m[1]!);
    return { json: { gary: v.gary?.screen ?? null, linda: v.linda?.screen ?? null } };
  },
  "GET /visits/([0-9a-f]+)/events": (req, m, res) => {
    const v = visits.get(m[1]!),
      q = new URL(req.url!, "http://x").searchParams,
      from = Number(q.get("from") ?? 0);
    if (!Number.isInteger(from) || from < 0) throw new Refused(400, "from where?");
    // The office takes notes from the side. Only a page counts as someone being there.
    if (q.get("quiet")) return { stream: v.feed.read(from) };
    v.watchers++;
    const here = setInterval(() => {
      if (v.busy) v.lastSeen = Date.now();
    }, 5000);
    // Two minutes from when they stopped looking, not from the last thing they did.
    res.on("close", () => {
      v.watchers--;
      v.lastSeen = Date.now();
      clearInterval(here);
    });
    return { stream: v.feed.read(from) };
  },
});
console.log(
  `[porter] on duty, ${process.env.FLEET === "local" ? "with processes on this machine standing in for Sprites" : "with Sprites"}`,
);
