/** The service on Linda's computer. Exactly two things may arrive: five people, then one voicemail. */
import { timingSafeEqual } from "node:crypto";
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import type { Person } from "../../packages/shared/types.ts";
import { LIMITS } from "../../packages/shared/limits.ts";
import type { FiveRequest, LindaEvent, VoicemailRequest } from "../../packages/shared/messages.ts";
import { ASK, lindaChooses, tally } from "../../packages/mind/linda.ts";
import { Feed, Refused, readJson, serve } from "../common/server.ts";
import { isCopy, myName } from "../common/self.ts";
import { connector } from "../common/gateway.ts";
import { listen, speak } from "../common/voice.ts";
import { mind } from "../common/mind.ts";

const name = myName();
const model = mind(true);
model.catch(() => {});
const HOME = process.env.LINDA_HOME ?? "/home/sprite/linda-desk";
await mkdir(HOME, { recursive: true });
/** Everything that ever reached this computer: what came and when, not what it said. */
const arrivals: Array<{ at: string; what: string }> = [];
const arrived = async (what: string) => {
  const a = { at: new Date().toISOString(), what };
  arrivals.push(a);
  await appendFile(`${HOME}/arrivals.log`, `${a.at} ${what}\n`);
};

let sealed: { code: string; people: Person[] } | null = null;
let called = false;
const feed = new Feed<LindaEvent>();
const same = (a: string, b: string) =>
  typeof b === "string" && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const copyOnly = () => {
  if (!isCopy(name)) throw new Refused(403, "this is the one Lindas are copied from. She doesn't take calls.");
};

/** Her question never changes, so it's one good recording. Everything else she says is new each time. */
const aloud = async (line: string) =>
  line === ASK && (await connector("deepgram"))
    ? readFile(new URL("./ask.mp3", import.meta.url))
    : speak(line, "linda");

async function decide(vm: VoicemailRequest, people: Person[]) {
  try {
    // She listens to it, like anyone would. If there's no sound, she reads the message.
    let words = vm.text;
    if (vm.audio) {
      const heard = await listen(Buffer.from(vm.audio, "base64"), "audio/mpeg").catch(() => []);
      if (heard.length >= 4) words = heard.map((w) => w.text).join(" ");
    }
    await writeFile(`${HOME}/voicemail.txt`, words + "\n");
    feed.push({ type: "listening", text: words });
    const choices = await lindaChooses(await model, words, people, {
      onChoice: (choice, index) => feed.push({ type: "choice", index, choice }),
    });
    // She rings back with what she'd say. Nobody has told her who was right, so she can't give it away.
    const { line } = tally(choices, "");
    const voice = await Promise.race([
      aloud(line).catch((e) => {
        console.error(`[voice] ${(e as Error).message.slice(0, 120)}`);
        return null;
      }),
      new Promise<null>((r) => setTimeout(r, LIMITS.voiceMs, null)),
    ]);
    feed.push({ type: "said", line, audio: voice?.toString("base64") ?? null });
    feed.push({ type: "done", choices });
  } catch (e) {
    console.error(`[linda] couldn't decide: ${(e as Error).message.slice(0, 200)}`);
    feed.push({ type: "problem", message: "Linda's computer froze." });
  } finally {
    feed.close();
  }
}

await serve("linda", Number(process.env.PORT ?? 8082), {
  "GET /health": () => ({ json: { name, role: isCopy(name) ? "copy" : "mold", ready: true } }),
  "GET /arrivals": () => ({ json: { arrivals } }),
  "POST /five": async (req) => {
    copyOnly();
    const b = await readJson<FiveRequest>(req, 8000);
    if (sealed) throw new Refused(409, "she already has her five");
    if (
      typeof b.code !== "string" ||
      b.code.length < 16 ||
      !Array.isArray(b.people) ||
      b.people.length !== LIMITS.people
    )
      throw new Refused(400, "five people and a code, please");
    // Only what she needs: a name for each, and the problem.
    sealed = {
      code: b.code,
      people: b.people.map((p) => ({
        id: String(p.id).slice(0, 20),
        someone: String(p.someone).slice(0, LIMITS.needChars),
        area: "",
      })),
    };
    await arrived("five people, sealed");
    return { json: { ok: true } };
  },
  "POST /voicemail": async (req) => {
    copyOnly();
    const b = await readJson<VoicemailRequest>(req, 3_000_000);
    if (!sealed) throw new Refused(409, "the five people have to come first");
    if (!same(sealed.code, b.code)) throw new Refused(403, "wrong number");
    if (called) throw new Refused(409, "one voicemail is all she takes");
    if (typeof b.text !== "string" || b.text.length > 600) throw new Refused(400, "that isn't a voicemail");
    called = true;
    await arrived("one voicemail, from Gary");
    void decide(b, sealed.people);
    return { status: 202, json: { ok: true } };
  },
  // The same code again. Fly lets every Gary reach every one of her, so this is what keeps somebody else's from hearing your voicemail.
  "GET /choices": (req) => {
    copyOnly();
    if (!sealed || !same(sealed.code, String(req.headers["x-code"] ?? ""))) throw new Refused(403, "wrong number");
    return { stream: feed.read() };
  },
});
console.log(`[linda] ${name} is ${isCopy(name) ? "by the phone" : "a mold: copies only"}`);
