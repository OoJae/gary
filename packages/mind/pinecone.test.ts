import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { lexicalSearch, sealFive } from "./neighbours.ts";
import { fillIndex, INDEX, orElse, pineconeSearch } from "./pinecone.ts";
import { loadPeople } from "./people.ts";

const people = loadPeople();
async function fake(
  handler: (path: string, body: any, headers: Record<string, unknown>) => { status?: number; json: unknown },
) {
  const seen: Array<{ path: string; body: any }> = [];
  const server = createServer(async (req, res) => {
    let b = "";
    for await (const c of req) b += c;
    const body = b ? JSON.parse(b) : null;
    seen.push({ path: `${req.method} ${req.url}`, body });
    const r = handler(`${req.method} ${req.url}`, body, req.headers);
    res.writeHead(r.status ?? 200, { "content-type": "application/json" }).end(JSON.stringify(r.json));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return { base: `http://127.0.0.1:${(server.address() as { port: number }).port}`, seen, stop: () => server.close() };
}

test("asks Pinecone in the documented shape, and only trusts its ids", async (t) => {
  const f = await fake(() => ({
    json: {
      matches: [
        { _id: people[3]!.id, _score: 0.9, someone: "changed" },
        { _id: "stranger", _score: 0.8 },
      ],
      namespace: "people",
    },
  }));
  t.after(f.stop);
  const found = await pineconeSearch(f.base, people).near("whose cow is ill", 40);
  assert.deepEqual(found, [{ person: people[3], score: 0.9 }]);
  assert.equal(f.seen[0]!.path, "POST /namespaces/people/documents/search");
  assert.deepEqual(f.seen[0]!.body, {
    top_k: 40,
    score_by: [{ type: "embed", fields: ["someone"], query: "someone whose cow is ill" }],
    include_fields: [],
  });
});

test("when Pinecone is down, the visit carries on with matching words", async (t) => {
  const f = await fake(() => ({ status: 503, json: {} }));
  t.after(f.stop);
  const five = await sealFive(orElse(pineconeSearch(f.base, people), lexicalSearch(people)), "whose boiler is broken");
  assert.equal(five.people.length, 5);
});

test("fills a new index once, 96 people at a time", async (t) => {
  let made = false;
  const f = await fake((path, _b, h) => {
    assert.equal(h["x-pinecone-api-version"], "2026-10");
    if (path === `GET /indexes/${INDEX}`)
      return made ? { json: { host: "h", status: { ready: true } } } : { status: 404, json: {} };
    if (path === "POST /indexes") {
      made = true;
      return { status: 201, json: {} };
    }
    return { json: { upserted_count: 1 } };
  });
  t.after(f.stop);
  assert.equal(await fillIndex({ control: f.base, dataFor: () => f.base, people }), "h");
  const adds = f.seen.filter((s) => s.path.endsWith("/documents/upsert"));
  assert.ok(adds.every((a) => a.body.documents.length <= 96));
  assert.equal(adds.flatMap((a) => a.body.documents).length, people.length);
});

test("a search that hangs is asked again, a quick one never is, and one that never answers gives up in time", async (t) => {
  let hang = 1,
    asked = 0;
  const reply = JSON.stringify({ matches: [{ _id: people[3]!.id, _score: 0.9 }] });
  const server = createServer((req, res) => {
    req.resume();
    if (asked++ >= hang) res.writeHead(200, { "content-type": "application/json" }).end(reply);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const search = pineconeSearch(`http://127.0.0.1:${(server.address() as { port: number }).port}`, people, {
      again: [200, 400],
      timeoutMs: 1500,
    }),
    wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  assert.equal((await search.near("whose cow is ill", 1)).length, 1);
  await wait(600);
  assert.equal(asked, 2, "asked twice, and not a third time");
  hang = asked = 0;
  await search.near("whose cow is ill", 1);
  await wait(600);
  assert.equal(asked, 1);
  hang = 99;
  asked = 0;
  const from = Date.now();
  await assert.rejects(search.near("whose cow is ill", 1), /timeout/i);
  assert.ok(Date.now() - from < 4000);
  assert.equal(asked, 3);
});
