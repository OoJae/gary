/** The two commands in the README, and one visit from the outside, the way a browser makes it. */
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { VisitEvent } from "../packages/shared/messages.ts";
import { program } from "./local.ts";

/** A copy may be destroyed while we're looking. A file that has just gone is gone. */
const gone = (e: NodeJS.ErrnoException) => {
  if (e.code !== "ENOENT") throw e;
  return null;
};
/** Every file under a folder, and what's in it. */
async function everything(dir: string): Promise<string> {
  const files = await readdir(dir, { recursive: true, withFileTypes: true }).catch(gone);
  if (!files) return everything(dir);
  let out = "";
  for (const f of files) {
    const text = f.isFile() ? await readFile(join(f.parentPath, f.name), "utf8").catch(gone) : null;
    if (text !== null) out += `${f.name}\n${text}\n`;
  }
  return out;
}
/** The visit's story, as the page reads it. */
async function* story(res: Response): AsyncGenerator<{ id: number; event: VisitEvent }> {
  let rest = "";
  const decoder = new TextDecoder();
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    const parts = (rest += decoder.decode(chunk, { stream: true })).split("\n\n");
    rest = parts.pop()!;
    for (const p of parts) {
      const m = p.match(/^id: (\d+)\ndata: (.*)$/);
      if (m) yield { id: Number(m[1]), event: JSON.parse(m[2]!) as VisitEvent };
    }
  }
}

test("a visit from the outside: told, chosen, picked up where it was left, and nothing kept", async (t) => {
  const home = await mkdtemp(join(tmpdir(), "whole-"));
  const porter = await program("porter", {
    FLEET: "local",
    MIND: "pretend",
    PRETEND_MS: "1",
    PACE: "0",
    NO_CONNECTORS: "1",
    PORTER_HOME: join(home, "porter"),
  });
  t.after(porter.stop);
  const web = await program("web", { PORTER_URL: porter.base, WEB_HOME: join(home, "web") });
  t.after(web.stop);
  let cookie = "";
  const post = async (path: string, body: unknown = {}) => {
    const r = await fetch(`${web.base}/api/visit${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: web.base, cookie },
      body: JSON.stringify(body),
    });
    cookie ||= r.headers.get("set-cookie")?.split(";")[0] ?? "";
    return r;
  };
  const { id } = (await (await post("")).json()) as { id: string };

  assert.equal(
    (await post(`/${id}/pitch`, { text: "I'm going to kill you all" })).status,
    400,
    "the porter was started with its rules",
  );
  const said = /zorblatt|leaking pipes/i;
  assert.equal(
    (await post(`/${id}/pitch`, { text: "I'm a plumber called Zorblatt. I fix leaking pipes and broken boilers." }))
      .status,
    200,
  );
  assert.equal((await post(`/${id}/need`, { someone: "whose zorblatt boiler is broken" })).status, 200);

  const events = (from?: number) =>
    fetch(`${web.base}/api/visit/${id}/events`, {
      headers: from === undefined ? {} : { "last-event-id": String(from) },
    });
  const seen: Array<{ id: number; event: VisitEvent }> = [];
  for await (const e of story(await events())) {
    seen.push(e);
    if (e.event.type === "result" || e.event.type === "problem") break;
  }
  const result = seen.at(-1)!.event;
  assert.ok(result.type === "result", JSON.stringify(result));
  assert.equal(result.verdict.choices.length, 5);
  assert.deepEqual(
    seen.map((e) => e.id),
    seen.map((_, i) => i),
  );
  // A phone that lost its line asks from the last thing it heard.
  for await (const e of story(await events(3))) {
    assert.deepEqual(e, seen[4]);
    break;
  }

  // A page that opens a new line, because the old one went quiet, says where to start.
  for await (const e of story(await fetch(`${web.base}/api/visit/${id}/events?from=4`))) {
    assert.deepEqual(e, seen[4]);
    break;
  }

  // The third visit in an hour is one person's last.
  assert.equal((await post("")).status, 201);
  assert.equal((await post("")).status, 201);
  assert.equal((await post("")).status, 429);

  assert.match(await everything(home), said, "it's in his notebook while he's here");
  assert.equal((await post(`/${id}/leave`)).status, 200);
  // His wife may still be on her way out when he goes.
  for (let i = 0; i < 100 && said.test(await everything(home)); i++) await new Promise((r) => setTimeout(r, 50));
  assert.doesNotMatch(await everything(home), said, "and nowhere once he's gone");
  assert.equal((await post(`/${id}/here`)).status, 404);
  assert.doesNotMatch(porter.log() + web.log(), said, "nor in what the two that stay have printed");
});
