import type { HeardWord } from "../../packages/shared/types.ts";
import { connector } from "./gateway.ts";

/** Deepgram's voices: a tired man in his fifties, and a quick, dry woman. */
const VOICES = { gary: "aura-2-draco-en", linda: "aura-2-pandora-en" } as const;
export class NoVoice extends Error {}

/** Words with timings. Training is opted out on every call. */
export async function listen(audio: Buffer, type: string): Promise<HeardWord[]> {
  const base = await connector("deepgram");
  if (!base) throw new NoVoice("no speech service on this computer");
  const q = new URLSearchParams({ model: "nova-3", smart_format: "true", punctuate: "true", mip_opt_out: "true" });
  const send = () =>
    fetch(`${base}/v1/listen?${q}`, {
      method: "POST",
      headers: { "content-type": type },
      body: new Uint8Array(audio),
      signal: AbortSignal.timeout(15_000),
    }).catch((e) => {
      throw new NoVoice(`speech to text: ${(e as Error).message}`);
    });
  let res = await send();
  if (res.status === 429 || res.status >= 500) {
    await new Promise((r) => setTimeout(r, 600));
    res = await send();
  }
  // A recording that can't be opened has nothing in it to hear.
  if (res.status === 400 || res.status === 415) return [];
  // No credit, a key that's refused, or a bad day. Typing still works, so say that.
  if (!res.ok) throw new NoVoice(`speech to text answered ${res.status}`);
  const body = (await res.json()) as {
    results?: {
      channels?: Array<{
        alternatives?: Array<{ words?: Array<{ word: string; punctuated_word?: string; start: number; end: number }> }>;
      }>;
    };
  };
  return (body.results?.channels?.[0]?.alternatives?.[0]?.words ?? []).map((w) => ({
    text: w.punctuated_word ?? w.word,
    startMs: Math.round(w.start * 1000),
    endMs: Math.round(w.end * 1000),
  }));
}

/** Say it aloud. Null when there is no voice here: the words are always on screen as well. */
export async function speak(text: string, who: keyof typeof VOICES): Promise<Buffer | null> {
  const base = await connector("deepgram");
  if (!base) return null;
  const q = new URLSearchParams({ model: VOICES[who], encoding: "mp3", mip_opt_out: "true" });
  const res = await fetch(`${base}/v1/speak?${q}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    console.error(`[voice] speak answered ${res.status}`);
    return null;
  }
  return Buffer.from(await res.arrayBuffer());
}
