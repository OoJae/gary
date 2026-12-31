/** Finding the four people most easily confused with the one you named. */
import { lexicalSearch, sealFive } from "../../packages/mind/neighbours.ts";
import { loadPeople } from "../../packages/mind/people.ts";
import type { Model } from "../../packages/mind/model.ts";
import { INDEX, orElse, pineconeSearch } from "../../packages/mind/pinecone.ts";
import { LIMITS } from "../../packages/shared/limits.ts";
import { connector } from "../common/gateway.ts";
import { mind } from "../common/mind.ts";

const people = loadPeople(),
  words = lexicalSearch(people),
  log = (what: string, e: unknown) => console.error(`[people] ${what}: ${(e as Error).message.slice(0, 100)}`);
/** Where Pinecone answers for this computer: through its connector, or a stand-in on a laptop. Null until it's been found. */
let pinecone: string | null = null,
  model: Model | null = null;
/** Asked as the porter starts, and again on the timer below until both are found, so one bad moment at the start isn't for good. */
async function look() {
  const gateway = pinecone ? null : await connector("pinecone");
  pinecone ??= process.env.PINECONE_URL ?? (gateway ? `${gateway}/indexes/${INDEX}` : null);
  model ??= await mind(true).catch((e) => {
    log("nobody to ask who else the same help would fix", e);
    return null;
  });
}
await look();
let failed = 0;
/** False when the small search below has failed three times running, so somebody can be told. One miss is ordinary. */
export const searchWorks = () => failed < 3;
/**
 * Left quiet for a few minutes, the connector's link to Pinecone goes stale: the next search hangs for 15 seconds and fails, and so does
 * anything asked alongside it. The one after is quick. So the porter asks something small every 45 seconds, and is nearly always the one who waits.
 * It still happens a few times an hour at worst (27 times in the nine hours to 30 December, 15:41). A visitor caught in one waits 4 seconds, then gets word matching.
 */
export function stayAwake(everyMs = 45_000) {
  const ask = async () => {
    await look();
    if (!pinecone) return;
    const t = Date.now();
    await pineconeSearch(pinecone, people, { timeoutMs: 20_000 })
      .near("who needs a hand", 1)
      .then(
        () => {
          failed = 0;
        },
        (e) => {
          failed++;
          log(`the small search failed after ${Date.now() - t} ms`, e);
        },
      );
  };
  void ask();
  setInterval(() => void ask(), everyMs).unref();
}
/** Asking who else the same help would fix makes it fairer, but nobody should sit and wait for it. */
const brief = (m: Model): Model => ({
  name: m.name,
  ask: (q) =>
    Promise.race([
      m.ask(q),
      new Promise<never>((_, no) => setTimeout(no, LIMITS.optionalMs, new Error("Claude took too long"))),
    ]).catch((e) => {
      log("the five weren't checked for the same help", e);
      throw e;
    }),
});
export const searching = () => (pinecone ? "pinecone" : "words");
export const seal = (someone: string) =>
  sealFive(
    pinecone ? orElse(pineconeSearch(pinecone, people, { again: [1000, 2200] }), words) : words,
    someone,
    model ? { model: brief(model) } : {},
  );
