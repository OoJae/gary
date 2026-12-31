import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { lexicalSearch, sealFive } from "../../packages/mind/neighbours.ts";
import { loadPeople } from "../../packages/mind/people.ts";
import type { VisitEvent } from "../../packages/shared/messages.ts";
import { LocalFleet } from "./fleet.ts";
import { Visits } from "./visits.ts";

/** Claude and Deepgram as they answer when nobody has paid, or when the month's limit is spent. */
let asks = 0,
  claude: [number, string] = [400, "Your credit balance is too low to access the Anthropic API."],
  deepgram = 402;
const server = createServer(async (req, res) => {
  for await (const _ of req);
  const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    json = (code: number, b: unknown) =>
      res.writeHead(code, { "content-type": "application/json" }).end(JSON.stringify(b));
  if (req.url === "/list")
    return json(200, {
      connections: [
        { provider: "anthropic", gateway_base_url: `${at}/claude` },
        { provider: "deepgram", gateway_base_url: `${at}/dg` },
      ],
    });
  if (req.url!.startsWith("/claude")) {
    asks++;
    return json(claude[0], { type: "error", error: { type: "invalid_request_error", message: claude[1] } });
  }
  json(deepgram, { err_code: "INSUFFICIENT_CREDITS" });
});
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
process.env.GATEWAY_LIST = `http://127.0.0.1:${(server.address() as AddressInfo).port}/list`;
after(() => {
  server.closeAllConnections();
  server.close();
});
const search = lexicalSearch(loadPeople());
async function visit(mind: string, pitch: Parameters<Visits["pitch"]>[1]) {
  let now = Date.now();
  const visits = new Visits({
      fleet: new LocalFleet(await mkdtemp(join(tmpdir(), "gary-")), { MIND: mind, PACE: "0" }),
      seal: (s) => sealFive(search, s),
      now: () => now,
    }),
    v = visits.open("me");
  let last: VisitEvent | null = null;
  assert.equal(visits.status().off, false);
  visits.pitch(v.id, pitch);
  visits.need(v.id, "whose boiler is broken");
  for await (const e of v.feed.read()) {
    last = e;
    if (e.type === "result" || e.type === "problem") break;
  }
  const off = visits.status().off;
  now += 601_000;
  const later = visits.status().off;
  await visits.closeAll();
  return { last: last as VisitEvent | null, off, later };
}

test("with no credit left for Claude, the visitor is told, and so is everyone for ten minutes", async () => {
  const { last, off, later } = await visit("", {
    kind: "text",
    text: "I'm a plumber. I fix leaking pipes and broken boilers.",
  });
  assert.ok(
    last?.type === "problem" && last.why === "mind" && !last.canRetry && /our fault, not yours/.test(last.message),
  );
  assert.equal(asks, 1, "asking again wouldn't help, so he doesn't");
  assert.equal(off, true);
  assert.equal(later, false, "then somebody gets to try again");
});
test("a spending limit counts too, whichever kind it is. An ordinary busy moment doesn't", async () => {
  const text = { kind: "text" as const, text: "I'm a plumber. I fix leaking pipes and broken boilers." };
  for (const [status, message, mind] of [
    [400, "You have reached your specified API usage limits. You will regain access on 2027-02-01 at 00:00 UTC.", true],
    [
      429,
      "You have reached your API usage limits: your organization has crossed its monthly API usage threshold.",
      true,
    ],
    [429, "This request would exceed your organization's rate limit.", false],
    [529, "Overloaded", false],
  ] as const) {
    claude = [status, message];
    const { last, off } = await visit("", text);
    assert.ok(last?.type === "problem");
    assert.equal(last.why === "mind", mind, message);
    assert.equal(off, mind);
    if (!mind) assert.match(last.message, /Give him a minute/);
  }
});
test("when Deepgram can't or won't, he says to type it", async () => {
  for (deepgram of [402, 429, 500]) {
    const { last, off } = await visit("pretend", { kind: "audio", audio: Buffer.from("sound"), type: "audio/webm" });
    assert.ok(last?.type === "problem" && last.canRetry && /Type it instead/.test(last.message), String(deepgram));
    assert.equal(off, false);
  }
});
