/**
 * One whole visit, from outside, the way a visitor makes one. For checking every hour that the page still works.
 *   GARY_URL=https://... GARY_INVITE=... GARY_WANTS="voice pinecone" node deploy/watch.ts
 * The invite is a judge's link key, so checks never use up a real visitor's place. Exits 1 and says why if anything's wrong.
 * A visit carries on without Deepgram or Pinecone, so they're only missed if GARY_WANTS names them.
 */
import type { VisitEvent } from "../packages/shared/messages.ts";

const URL_ = (process.env.GARY_URL ?? "http://localhost:8090").replace(/\/$/, ""),
  key = process.env.GARY_INVITE,
  wants = (process.env.GARY_WANTS ?? "").split(" ");
const started = Date.now(),
  took = () => `${((Date.now() - started) / 1000).toFixed(1)}s`;
const stop = AbortSignal.timeout(150_000);
const post = async (path: string, body: unknown = {}) => {
  const r = await fetch(`${URL_}/api/visit${path}`, {
      method: "POST",
      signal: stop,
      headers: { "content-type": "application/json", ...(key ? { "x-invite": key } : {}) },
      body: JSON.stringify(body),
    }),
    j = (await r.json().catch(() => ({}))) as { id?: string; error?: string };
  if (!r.ok) throw new Error(`${path || "/"} answered ${r.status}: ${j.error ?? ""}`);
  return j;
};

let visit = "",
  saw: Record<string, string> = {};
try {
  const front = await fetch(URL_, { signal: stop });
  if (!front.ok || !(await front.text()).includes("Gary has never met you"))
    throw new Error(`the front page answered ${front.status}, or isn't ours`);
  const now = (await (await fetch(`${URL_}/api/status`, { signal: stop })).json()) as {
    voice: boolean;
    search: string;
    searchWorks?: boolean;
  };
  if (wants.includes("voice") && !now.voice) throw new Error("the voices are off. Is Deepgram still connected?");
  if (wants.includes("pinecone") && (now.search !== "pinecone" || now.searchWorks === false))
    throw new Error("Pinecone isn't answering, so his wife's five are chosen by matching words");
  visit = (await post("")).id!;
  await post(`/${visit}/pitch`, {
    text: "I'm a plumber. I fix leaking pipes and broken boilers, and I come out at weekends.",
  });
  await post(`/${visit}/need`, { someone: "whose boiler has packed up" });
  const r = await fetch(`${URL_}/api/visit/${visit}/events`, { signal: stop });
  if (!r.ok || !r.body) throw new Error(`events answered ${r.status}`);
  let left = "",
    right = -1,
    voicemail = "";
  read: for await (const bytes of r.body.pipeThrough(new TextDecoderStream())) {
    left += bytes;
    const parts = left.split("\n\n");
    left = parts.pop()!;
    for (const p of parts) {
      const line = p.split("\n").find((l) => l.startsWith("data: "));
      if (!line || p.includes("event: over")) continue;
      const e = JSON.parse(line.slice(6)) as VisitEvent;
      saw[e.type] ??= took();
      if (e.type === "problem") throw new Error(`Gary's page said: ${e.message}`);
      if (e.type === "voicemail") {
        voicemail = e.text;
        if (wants.includes("voice") && !e.audio) throw new Error("Gary's voicemail came without his voice");
      }
      if (e.type === "result") {
        right = e.verdict.right;
        break read;
      }
    }
  }
  if (right < 0) throw new Error("it ended without a result");
  if (right < 3)
    throw new Error(`a plumber got ${right} out of 5, so somebody isn't thinking straight. Voicemail: ${voicemail}`);
  console.log(`ok, ${right}/5 in ${took()} (Gary arrived ${saw.arrived}, voicemail ${saw.voicemail})`);
} catch (e) {
  console.error(
    `BROKEN after ${took()}: ${(e as Error).message}\nit got as far as: ${Object.keys(saw).join(", ") || "nothing"}`,
  );
  process.exitCode = 1;
} finally {
  if (visit) await post(`/${visit}/leave`).catch(() => {});
}
