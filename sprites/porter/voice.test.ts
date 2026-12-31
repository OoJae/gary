import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, readFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { ASK } from "../../packages/mind/linda.ts";
import { lexicalSearch, sealFive } from "../../packages/mind/neighbours.ts";
import { loadPeople } from "../../packages/mind/people.ts";
import type { VisitEvent } from "../../packages/shared/messages.ts";
import { LocalFleet } from "./fleet.ts";
import { Visits } from "./visits.ts";

/** Stands in for Deepgram: hears whatever `says` is, and speaks four bytes. */
const dg = { says: "", mute: false, listens: 0, broken: false };
const server = createServer(async (req, res) => {
  for await (const _ of req);
  const json = (b: unknown) => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(b)),
    at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  if (req.url === "/list") return json({ connections: [{ provider: "deepgram", gateway_base_url: `${at}/dg` }] });
  if (req.url!.startsWith("/dg/v1/listen")) {
    dg.listens++;
    assert.match(req.url!, /mip_opt_out=true/);
    if (dg.broken) return void res.writeHead(400).end();
    return json({
      results: {
        channels: [
          {
            alternatives: [
              {
                words: dg.says
                  .split(" ")
                  .filter(Boolean)
                  .map((w, i) => ({ word: w, start: i * 0.1, end: i * 0.1 + 0.08 })),
              },
            ],
          },
        ],
      },
    });
  }
  if (req.url!.startsWith("/dg/v1/speak")) {
    assert.match(req.url!, /mip_opt_out=true/);
    return dg.mute
      ? res.writeHead(500).end()
      : res.writeHead(200, { "content-type": "audio/mpeg" }).end(Buffer.from([1, 2, 3, 4]));
  }
  res.writeHead(404).end();
});
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
process.env.GATEWAY_LIST = `http://127.0.0.1:${(server.address() as AddressInfo).port}/list`;
after(() => {
  server.closeAllConnections();
  server.close();
});
const search = lexicalSearch(loadPeople());
async function say(words: string, mute = false, typed = false) {
  Object.assign(dg, { says: words, mute, listens: 0 });
  const fleet = new LocalFleet(await mkdtemp(join(tmpdir(), "gary-")), { MIND: "pretend", PACE: "0", PRETEND_MS: "5" }),
    visits = new Visits({ fleet, seal: (s) => sealFive(search, s) }),
    v = visits.open("me"),
    seen: VisitEvent[] = [];
  visits.pitch(
    v.id,
    typed ? { kind: "text", text: words } : { kind: "audio", audio: Buffer.from("sound"), type: "audio/webm" },
  );
  visits.need(v.id, "whose boiler is broken");
  try {
    for await (const e of v.feed.read()) {
      seen.push(e);
      if (e.type === "result" || e.type === "problem") break;
    }
  } finally {
    await visits.closeAll();
  }
  return seen;
}
const PLUMBER = "I'm a plumber. I fix leaking pipes and broken boilers.";

test("someone who speaks is heard, and Gary's voicemail comes with his voice", async () => {
  const seen = await say(PLUMBER),
    heard = seen.find((e) => e.type === "heard"),
    vm = seen.find((e) => e.type === "voicemail");
  assert.ok(heard?.type === "heard" && heard.words.map((w) => w.text).join(" ") === PLUMBER);
  assert.ok(vm?.type === "voicemail" && vm.audio === Buffer.from([1, 2, 3, 4]).toString("base64"));
  const order = seen.map((e) => e.type);
  assert.ok(
    order.indexOf("thinking") > order.lastIndexOf("phrase") &&
      order.indexOf("ringing") > order.indexOf("thinking") &&
      order.indexOf("voicemail") > order.indexOf("ringing"),
    "he thinks, then rings, then talks",
  );
  assert.deepEqual(vm.missed, []);
  assert.equal(seen.at(-1)!.type, "result");
  assert.equal(dg.listens, 2, "Gary listened to them, and Linda listened to Gary");
});
test("his wife rings back aloud before the answer is shown, and asks if she couldn't tell", async () => {
  const seen = await say(PLUMBER),
    back = seen.find((e) => e.type === "said"),
    end = seen.at(-1)!;
  assert.ok(
    back?.type === "said" &&
      end.type === "result" &&
      back.line === end.verdict.line &&
      back.audio === Buffer.from([1, 2, 3, 4]).toString("base64"),
  );
  assert.ok(seen.indexOf(back) < seen.indexOf(end));
  // Her question is always the same, so it was recorded once and checked.
  const lost = (await say("We leverage synergistic paradigms for stakeholders.")).find((e) => e.type === "said");
  assert.ok(
    lost?.type === "said" &&
      lost.line === ASK &&
      lost.audio === (await readFile(new URL("../linda/ask.mp3", import.meta.url))).toString("base64"),
  );
  const mute = (await say(PLUMBER, true)).find((e) => e.type === "said");
  assert.ok(
    mute?.type === "said" && mute.audio === null && mute.line.length > 5,
    "without a voice there are still her words",
  );
});
test("if he loses his voice, the words still reach Linda", async () => {
  const seen = await say(PLUMBER, true),
    vm = seen.find((e) => e.type === "voicemail");
  assert.ok(vm?.type === "voicemail" && vm.audio === null && vm.text.length > 10);
  assert.equal(seen.at(-1)!.type, "result");
});
test("if she can't make out his voice, she reads the message instead", async () => {
  dg.broken = true;
  const seen = await say(PLUMBER, false, true),
    end = seen.at(-1)!;
  dg.broken = false;
  assert.ok(seen.some((e) => e.type === "voicemail" && e.audio));
  assert.ok(end.type === "result" && end.verdict.right === 5);
});
test("a spoken threat is turned away, and so is silence", async () => {
  const rude = await say("I'm going to kill you all right now");
  assert.ok(!rude.some((e) => e.type === "heard" || e.type === "voicemail"));
  const last = rude.at(-1)!;
  assert.ok(last.type === "problem" && /that sort of talk/.test(last.message));
  const low = await say("I lost my job and I want to end my life");
  assert.ok(!low.some((e) => e.type === "heard" || e.type === "voicemail"));
  const help = low.at(-1)!;
  assert.ok(help.type === "problem" && /116 123/.test(help.message));
  const few = (await say("Weekend.")).at(-1)!;
  assert.ok(few.type === "problem" && /All I caught was “Weekend”/.test(few.message));
  dg.broken = true;
  const torn = (await say("anything at all")).at(-1)!;
  dg.broken = false;
  assert.ok(torn.type === "problem" && /couldn't hear/.test(torn.message));
  const quiet = (await say("")).at(-1)!;
  assert.ok(quiet.type === "problem" && /couldn't hear/.test(quiet.message));
});
