/**
 * The porter's part of that night. The five people are sealed before he hears anything, as always.
 *   node sprites/porter/once.ts seal FILE       FILE: {"need": "whose ..."}    asking again for the same person shows the same five
 *   node sprites/porter/once.ts decide FILE     FILE: what the original printed
 */
import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import type { Choice, SealedFive } from "../../packages/shared/types.ts";
import type { LindaEvent } from "../../packages/shared/messages.ts";
import { tally } from "../../packages/mind/linda.ts";
import { COPY_PREFIX } from "../common/self.ts";
import { readLines } from "../common/server.ts";
import { LocalFleet, SpriteFleet, type Fleet } from "./fleet.ts";
import { toldFrom } from "./told.ts";

const HOME = process.env.PORTER_HOME ?? "/home/sprite/porter",
  [what, file] = process.argv.slice(2),
  given = JSON.parse(await readFile(file!, "utf8"));
await mkdir(HOME, { recursive: true });
if (what === "seal") {
  const kept = JSON.parse(await readFile(`${HOME}/once-five.json`, "utf8").catch(() => "null")) as {
    need: string;
    five: SealedFive;
  } | null;
  // Sealing for somebody else would let someone shop for easier people.
  if (kept && kept.need !== given.need) throw new Error(`the five are already sealed, for someone ${kept.need}`);
  const five = kept?.five ?? (await (await import("./seal.ts")).seal(String(given.need)));
  if (!kept) await writeFile(`${HOME}/once-five.json`, JSON.stringify({ need: given.need, five }), { flag: "wx" });
  console.log(five.people.map((p) => `Someone ${p.someone}`).join("\n"));
} else if (what === "decide") {
  const { need, five } = JSON.parse(await readFile(`${HOME}/once-five.json`, "utf8")) as {
    need: string;
    five: SealedFive;
  };
  const fleet: Fleet =
    process.env.FLEET === "local"
      ? new LocalFleet(`${HOME}/copies`)
      : new SpriteFleet({
          molds: { gary: "gary-mold", linda: "linda-mold" },
          journal: `${HOME}/once-copies.log`,
          checkpoint: async () => ({ gary: "", linda: await readFile(`${HOME}/linda-saved`, "utf8") }),
        });
  // In a list of her own. The porter destroys anyone on its list that no visit owns, 45 seconds after she's made.
  const name = `${COPY_PREFIX}${randomBytes(3).toString("hex")}-linda`,
    code = randomBytes(24).toString("base64url");
  try {
    const linda = await fleet.copy("linda", name),
      send = async (path: string, body: unknown) => {
        const r = await fetch(`${linda.url}${path}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(20_000),
        });
        if (!r.ok) throw new Error(`${path} answered ${r.status}`);
      };
    await send("/five", { code, people: five.people });
    await send("/voicemail", { code, text: given.voicemail, audio: null });
    let choices: Choice[] | null = null;
    for await (const e of readLines<LindaEvent>(
      await fetch(`${linda.url}/choices`, { headers: { "x-code": code }, signal: AbortSignal.timeout(60_000) }),
    )) {
      if (e.type === "done") choices = e.choices;
      if (e.type === "problem") throw new Error(e.message);
    }
    if (!choices) throw new Error("Linda never decided");
    const v = tally(choices, five.yours),
      t = toldFrom(given, need, v, five.people.find((p) => p.id === v.sent)?.someone ?? "");
    await writeFile(`${HOME}/once.json`, JSON.stringify(t), { flag: "wx" });
    console.log(JSON.stringify(t));
  } finally {
    await fleet.destroy(name);
  }
} else throw new Error("seal or decide?");
