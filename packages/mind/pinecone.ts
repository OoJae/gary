import { setTimeout as sleep } from "node:timers/promises";
import type { Person } from "../shared/types.ts";
import type { PeopleSearch } from "./neighbours.ts";

/**
 * Linda's people live in Pinecone, as plain text that Pinecone turns into meaning itself.
 * The visitor's line goes in, and the people whose problems sit closest come out.
 * Those make a list that belongs together. They don't make it harder: on trade talk she scored about the same with four picked at random.
 */
export const INDEX = "gary-people",
  NAMESPACE = "people",
  MODEL = "multilingual-e5-large";
const HEADERS = { "content-type": "application/json", "x-pinecone-api-version": "2026-10" };

/** `base` is where the index answers. On a Sprite that's the connector, which adds the key. */
export function pineconeSearch(
  base: string,
  people: Person[],
  opts: { headers?: Record<string, string>; timeoutMs?: number; again?: number[] } = {},
): PeopleSearch {
  const known = new Map(people.map((p) => [p.id, p]));
  async function ask(someone: string, count: number, signal: AbortSignal) {
    const res = await fetch(`${base}/namespaces/${NAMESPACE}/documents/search`, {
      method: "POST",
      headers: { ...HEADERS, ...opts.headers },
      signal,
      body: JSON.stringify({
        top_k: count,
        score_by: [{ type: "embed", fields: ["someone"], query: `someone ${someone}` }],
        include_fields: [],
      }),
    });
    if (!res.ok) throw new Error(`Pinecone answered ${res.status}`);
    return (await res.json()) as { matches: Array<{ _id: string; _score: number }> };
  }
  return {
    /** Now and then a search hangs while the next one is quick. So at each of the `again` times it's asked once more, and the first answer wins. */
    async near(someone, count) {
      const started = Date.now(),
        done = new AbortController(),
        signal = AbortSignal.any([done.signal, AbortSignal.timeout(opts.timeoutMs ?? 4000)]);
      try {
        const { matches, go } = await Promise.any(
          [0, ...(opts.again ?? [])].map(async (ms, n) => {
            if (ms) await sleep(ms, undefined, { signal });
            return { ...(await ask(someone, count, signal)), go: n + 1 };
          }),
        );
        if (Date.now() - started > 1000)
          console.error(`[people] Pinecone took ${Date.now() - started} ms, and answered on go ${go}`);
        // The words come from our own list, never from the reply.
        return matches.flatMap((m) => {
          const person = known.get(m._id);
          return person ? [{ person, score: m._score }] : [];
        });
      } catch (e) {
        throw e instanceof AggregateError ? e.errors[0] : e;
      } finally {
        done.abort();
      }
    },
  };
}

/** If the first can't answer, use the second and say so in the log. A visit never fails over this. */
export function orElse(first: PeopleSearch, second: PeopleSearch, needed = 12): PeopleSearch {
  return {
    async near(someone, count) {
      try {
        const found = await first.near(someone, count);
        if (found.length >= Math.min(needed, count)) return found;
        throw new Error(`only ${found.length} people came back`);
      } catch (e) {
        console.error(`[people] ${(e as Error).message.slice(0, 120)}. Matching on words instead.`);
        return second.near(someone, count);
      }
    },
  };
}

/** Create the index once and put everyone in it. `control` and `data` are where Pinecone's two APIs answer. */
export async function fillIndex(o: {
  control: string;
  dataFor: (host: string) => string;
  people: Person[];
  headers?: Record<string, string>;
  log?: (s: string) => void;
}): Promise<string> {
  const headers = { ...HEADERS, ...o.headers },
    log = o.log ?? (() => {});
  const describe = async () => {
    const r = await fetch(`${o.control}/indexes/${INDEX}`, { headers });
    return r.ok ? ((await r.json()) as { host: string; status: { ready: boolean } }) : null;
  };
  let index = await describe();
  if (!index) {
    const r = await fetch(`${o.control}/indexes`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        name: INDEX,
        deployment: { deployment_type: "managed", cloud: "aws", region: "us-east-1" },
        schema: { fields: { someone: { type: "string", embed: { model: MODEL } } } },
      }),
    });
    if (!r.ok) throw new Error(`couldn't create the index: ${r.status} ${(await r.text()).slice(0, 300)}`);
    log(`created ${INDEX}`);
  }
  for (let i = 0; !(index = await describe())?.status.ready; i++) {
    if (i > 60) throw new Error("the index never became ready");
    await new Promise((r) => setTimeout(r, 2000));
  }
  // Text that gets turned into meaning goes in 96 at a time, at most.
  for (let i = 0; i < o.people.length; i += 96) {
    const documents = o.people
      .slice(i, i + 96)
      .map((p) => ({ _id: p.id, someone: `someone ${p.someone}`, area: p.area }));
    const r = await fetch(`${o.dataFor(index.host)}/namespaces/${NAMESPACE}/documents/upsert`, {
      method: "POST",
      headers,
      body: JSON.stringify({ documents }),
    });
    if (!r.ok) throw new Error(`couldn't add people: ${r.status} ${(await r.text()).slice(0, 300)}`);
    log(`added ${Math.min(i + 96, o.people.length)} of ${o.people.length}`);
  }
  return index.host;
}
