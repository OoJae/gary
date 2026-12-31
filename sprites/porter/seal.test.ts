import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, test } from "node:test";

test("a gateway that isn't ready when the porter starts is asked again, so Pinecone isn't off for good", async () => {
  let ready = false,
    searches = 0;
  const s = createServer(async (req, res) => {
    for await (const _ of req);
    const at = `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
    res.setHeader("content-type", "application/json");
    if (req.url === "/list")
      return void (ready
        ? res.end(JSON.stringify({ connections: [{ provider: "pinecone", gateway_base_url: `${at}/pine` }] }))
        : res.writeHead(503).end());
    searches++;
    res.end(JSON.stringify({ matches: [] }));
  });
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  after(() => {
    s.closeAllConnections();
    s.close();
  });
  process.env.GATEWAY_LIST = `http://127.0.0.1:${(s.address() as AddressInfo).port}/list`;
  delete process.env.PINECONE_URL;
  const { seal, searching, stayAwake } = await import("./seal.ts");
  assert.equal(searching(), "words");
  assert.equal((await seal("whose boiler is broken")).people.length, 5);
  assert.equal(searches, 0);
  ready = true;
  stayAwake(20);
  while (searching() === "words") await new Promise((r) => setTimeout(r, 5));
  await seal("whose boiler is broken");
  assert.ok(searches > 0);
});
