/** Run on the porter, which is allowed to use Pinecone: puts everyone Linda knows into the index. */
import { connector } from "../sprites/common/gateway.ts";
import { loadPeople } from "../packages/mind/people.ts";
import { fillIndex, INDEX } from "../packages/mind/pinecone.ts";
const base = await connector("pinecone");
if (!base) throw new Error("the porter isn't allowed to use Pinecone yet");
// The connector finds the index's own address from the name in the path.
const host = await fillIndex({
  control: base,
  dataFor: () => `${base}/indexes/${INDEX}`,
  people: loadPeople(),
  log: console.log,
});
console.log(`everyone is in. The index answers at ${host}`);
