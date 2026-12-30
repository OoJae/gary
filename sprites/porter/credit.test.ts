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

/** Claude and Deepgram as they answer when nobody has paid. */
let asks = 0;
const server = createServer(async (req, res) => {
  for await (const _ of req); const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`, json = (code: number, b: unknown) => res.writeHead(code, { "content-type": "application/json" }).end(JSON.stringify(b));
  if (req.url === "/list") return json(200, { connections: [{ provider: "anthropic", gateway_base_url: `${at}/claude` }, { provider: "deepgram", gateway_base_url: `${at}/dg` }] });
  if (req.url!.startsWith("/claude")) { asks++; return json(400, { type: "error", error: { type: "invalid_request_error", message: "Your credit balance is too low to access the Anthropic API." } }); }
  json(402, { err_code: "INSUFFICIENT_CREDITS" });
});
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r)); process.env.GATEWAY_LIST = `http://127.0.0.1:${(server.address() as AddressInfo).port}/list`; after(() => { server.closeAllConnections(); server.close(); });
const search = lexicalSearch(loadPeople());
async function visit(mind: string, pitch: Parameters<Visits["pitch"]>[1]) {
  let now = Date.now(); const visits = new Visits({ fleet: new LocalFleet(await mkdtemp(join(tmpdir(), "gary-")), { MIND: mind, PACE: "0" }), seal: (s) => sealFive(search, s), now: () => now }), v = visits.open("me"); let last: VisitEvent | null = null;
  assert.equal(visits.status().off, false); visits.pitch(v.id, pitch); visits.need(v.id, "whose boiler is broken");
  for await (const e of v.feed.read()) { last = e; if (e.type === "result" || e.type === "problem") break; }
  const off = visits.status().off; now += 601_000; const later = visits.status().off; await visits.closeAll(); return { last: last as VisitEvent | null, off, later };
}

test("with no credit left for Claude, the visitor is told, and so is everyone for ten minutes", async () => {
  const { last, off, later } = await visit("", { kind: "text", text: "I'm a plumber. I fix leaking pipes and broken boilers." });
  assert.ok(last?.type === "problem" && last.why === "mind" && !last.canRetry && /our fault, not yours/.test(last.message)); assert.equal(asks, 1, "asking again wouldn't help, so he doesn't");
  assert.equal(off, true); assert.equal(later, false, "then somebody gets to try again");
});
test("with no credit left for Deepgram, he says to type it", async () => {
  const { last, off } = await visit("pretend", { kind: "audio", audio: Buffer.from("sound"), type: "audio/webm" });
  assert.ok(last?.type === "problem" && last.canRetry && /Type it instead/.test(last.message)); assert.equal(off, false);
});
