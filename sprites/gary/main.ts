/** The service on Gary's computer. The mold refuses visitors; each copy takes one and then only answers questions about it. */
import type { VisitEvent, HearRequest, VoicemailRequest } from "../../packages/shared/messages.ts";
import { splitPhrases, trimToLimit, wordsFromText } from "../../packages/shared/phrases.ts";
import { LIMITS } from "../../packages/shared/limits.ts";
import { HELP, inTrouble, refuse } from "../../packages/shared/refuse.ts";
import { Gary } from "../../packages/mind/gary.ts";
import { Feed, Refused, readBody, readJson, serve } from "../common/server.ts";
import { isCopy, myName, serviceUrl } from "../common/self.ts";
import { listen, NoVoice, speak } from "../common/voice.ts";
import { mind } from "../common/mind.ts";
import { BusyMind, NoMind } from "../../packages/mind/model.ts";
import { checkDay } from "../../packages/shared/day.ts";
import { desk } from "./desk.ts";
import { lastSaved, moveIn, today } from "./home.ts";

const name = myName();
const bornAt = new Date().toISOString();
const model = mind(true);
model.catch(() => {});
let feed: Feed<VisitEvent> | null = null;
await desk.start(name);

const paceOf = Number(process.env.PACE ?? 1);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms * paceOf));

async function hear(words: ReturnType<typeof wordsFromText>, out: Feed<VisitEvent>, linda: string, code: string) {
  const { words: kept, cut } = trimToLimit(words);
  if (!kept.length) {
    out.push({ type: "problem", message: "I couldn't hear anything. Try again, a bit closer.", canRetry: true });
    return;
  }
  // Another language usually comes through as a stray word or two. So does somebody who stopped too soon.
  if (kept.length < 3) {
    out.push({
      type: "problem",
      message: `All I caught was “${kept
        .map((w) => w.text)
        .join(" ")
        .replace(/[.,!?]+$/, "")}”. Say a bit more, in English.`,
      canRetry: true,
    });
    return;
  }
  // Typed words are checked before they get here. Spoken ones can't be until someone has listened.
  if (inTrouble(words.map((w) => w.text).join(" "))) {
    out.push({ type: "problem", message: HELP, canRetry: true });
    return;
  }
  if (refuse(kept.map((w) => w.text).join(" "))) {
    out.push({ type: "problem", message: "Gary doesn't stay for that sort of talk.", canRetry: true });
    return;
  }
  out.push({ type: "heard", words: kept, cut });
  const gary = new Gary(await model);
  const started = Date.now();
  for (const phrase of splitPhrases(kept)) {
    // He hears it at the speed it was said, never before.
    await wait(Math.max(0, phrase.endMs - (Date.now() - started) / (paceOf || 1)));
    out.push({ type: "phrase", index: phrase.index, text: phrase.text });
    for (const e of await gary.hear(phrase)) {
      out.push(e);
      if (e.type === "wrote") desk.write(e.note);
      if (e.type === "bored") desk.mowers();
    }
  }
  out.push({ type: "thinking" });
  const vm = await gary.voicemail();
  // His voice is made while he finishes writing, and if it can't be, the words still go. What he left out is only for the visitor.
  const voice = speak(vm.text, "gary").catch((e) => {
      console.error(`[voice] ${(e as Error).message.slice(0, 120)}`);
      return null;
    }),
    left = Promise.race([gary.missed(vm.text), new Promise<null>((r) => setTimeout(r, LIMITS.optionalMs, null))]);
  await Promise.race([desk.still(), wait(5000)]);
  out.push({ type: "ringing" });
  const [audio, missed] = await Promise.all([voice, left]);
  await desk.voicemail(vm.text, audio);
  await desk.log("rang Linda");
  // Straight from his computer to hers. The porter never touches it.
  const body: VoicemailRequest = { code, text: vm.text, audio: audio?.toString("base64") ?? null };
  const res = await fetch(`${serviceUrl("linda", linda)}/voicemail`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`Linda's computer answered ${res.status}`);
  out.push({ type: "voicemail", text: vm.text, audio: body.audio, tries: vm.tries, missed });
}

function begin(
  code: string,
  linda: string,
  words: () => Promise<ReturnType<typeof wordsFromText>>,
): AsyncIterable<unknown> {
  if (!isCopy(name)) throw new Refused(403, "this is the one Garys are copied from. He doesn't meet anyone.");
  // Once. After that he's no longer someone who has never heard it.
  if (feed) throw new Refused(409, "he's already met someone. Copy another one");
  if (code.length < 16) throw new Refused(400, "no code");
  const out = (feed = new Feed<VisitEvent>());
  void (async () => {
    try {
      await hear(await words(), out, linda, code);
    } catch (e) {
      console.error(`[gary] hearing failed: ${(e as Error).message.slice(0, 200)}`);
      if (e instanceof NoMind)
        out.push({
          type: "problem",
          message: "Gary can't think straight today, and nor could any other Gary. That's our fault, not yours.",
          canRetry: false,
          why: "mind",
        });
      else
        out.push({
          type: "problem",
          message:
            e instanceof NoVoice
              ? "Gary can't hear audio right now. Type it instead."
              : e instanceof BusyMind
                ? "Gary's lost his train of thought. That's us, not you. Give him a minute, then tell him again."
                : "Gary's computer froze. Get another one.",
          canRetry: true,
        });
    } finally {
      out.close();
    }
  })();
  return out.read();
}

await serve("gary", Number(process.env.PORT ?? 8081), {
  "GET /health": async () => {
    const day = await today();
    return {
      json: {
        name,
        role: isCopy(name) ? "copy" : "mold",
        bornAt,
        ready: true,
        today: day?.date ?? null,
        ...(isCopy(name) ? {} : { day, saved: await lastSaved() }),
      },
    };
  },
  "POST /hear": async (req) => {
    const b = await readJson<HearRequest>(req, 8000);
    if (typeof b.text !== "string" || b.text.length > LIMITS.pitchChars) throw new Refused(400, "too long");
    return { stream: begin(b.code, b.linda, async () => wordsFromText(b.text)) };
  },
  "POST /hear-audio": async (req) => {
    const audio = await readBody(req, 4_000_000);
    const code = String(req.headers["x-code"] ?? ""),
      linda = String(req.headers["x-linda"] ?? "");
    return { stream: begin(code, linda, () => listen(audio, String(req.headers["content-type"] ?? "audio/webm"))) };
  },
  // For the listening test, where people do his job. Only the mold: a copy listens to one person and nobody else.
  "POST /words": async (req) => {
    if (isCopy(name)) throw new Refused(403, "ask the one he was copied from");
    const audio = await readBody(req, LIMITS.pitchBytes);
    try {
      return {
        json: {
          text: (await listen(audio, String(req.headers["content-type"] ?? "audio/webm"))).map((w) => w.text).join(" "),
        },
      };
    } catch (e) {
      if (e instanceof NoVoice) throw new Refused(503, "We can't turn speech into words today. Type it instead.");
      throw e;
    }
  },
});
// Where the original leaves his day. Copies refuse: what they wake up with is what they've got.
if (process.env.HOME_PORT)
  await serve("home", Number(process.env.HOME_PORT), {
    "PUT /home": async (req) => {
      if (isCopy(name)) throw new Refused(403, "this one's only a copy");
      const d = checkDay(await readJson(req, 20_000));
      if (!d) throw new Refused(400, "that isn't one of Gary's days");
      return { json: await moveIn(d) };
    },
  });
console.log(`[gary] ${name} is ${isCopy(name) ? "ready to meet one person" : "a mold: copies only"}`);
