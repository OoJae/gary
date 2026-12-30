/** Finding the four people most easily confused with the one you named. */
import { lexicalSearch, sealFive } from "../../packages/mind/neighbours.ts";
import { loadPeople } from "../../packages/mind/people.ts";
import { INDEX, orElse, pineconeSearch } from "../../packages/mind/pinecone.ts";
import { connector } from "../common/gateway.ts";
import { mind } from "../common/mind.ts";

const people = loadPeople(), words = lexicalSearch(people);
/** Where Pinecone answers for this computer: through its connector, or a stand-in on a laptop. */
const gateway = await connector("pinecone"), pinecone = process.env.PINECONE_URL ?? (gateway ? `${gateway}/indexes/${INDEX}` : null);
/**
 * Left quiet for a few minutes, the connector's link to Pinecone goes stale: the next search hangs for 15 seconds and fails, and so does
 * anything asked alongside it. The one after is quick. So the porter asks something small every 45 seconds, and is nearly always the one who waits.
 * It still happens a few times an hour at worst (27 times in the nine hours to 30 December, 15:41). A visitor caught in one waits 4 seconds, then gets word matching.
 */
export function stayAwake(everyMs = 45_000) {
  if (!pinecone) return; const small = pineconeSearch(pinecone, people, { timeoutMs: 20_000 });
  const ask = () => { const t = Date.now(); small.near("who needs a hand", 1).catch((e) => console.error(`[people] the small search failed after ${Date.now() - t} ms: ${(e as Error).message.slice(0, 100)}`)); };
  ask(); setInterval(ask, everyMs).unref();
}
const search = pinecone ? orElse(pineconeSearch(pinecone, people, { again: [1000, 2200] }), words) : words, model = mind().catch(() => undefined);
export const searching = pinecone ? "pinecone" : "words";
export const seal = async (someone: string) => { const m = await model; return sealFive(search, someone, m ? { model: m } : {}); };
