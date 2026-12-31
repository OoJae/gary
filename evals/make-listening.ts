/**
 * Choose what people hear in the listening test: twelve businesses, each said confusingly and plainly.
 *   node evals/make-listening.ts            writes sprites/web/listening.json, and prints what needs recording
 * They're picked by a fingerprint of their name, not by how Gary did with them.
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
interface Row {
  id: string;
  pitch: string;
}
const rows = new Map(
  readFileSync(new URL("./results/raw/fresh2.jsonl", import.meta.url), "utf8")
    .trim()
    .split("\n")
    .map((l) => {
      const r = JSON.parse(l) as Row;
      return [r.id, r];
    }),
);
const businesses = [
  ...new Set([...rows.keys()].filter((id) => id.endsWith("-confusing")).map((id) => id.slice(0, -10))),
]
  .sort((a, b) => hash(`listeners:${a}`).localeCompare(hash(`listeners:${b}`)))
  .slice(0, 12);
/** Neither Gary's voice nor Linda's. One person says both versions. */
const VOICES = [
  "thalia",
  "apollo",
  "helena",
  "arcas",
  "luna",
  "orion",
  "cora",
  "zeus",
  "athena",
  "aries",
  "asteria",
  "atlas",
];
const items = ["confusing", "plain"].flatMap((kind) =>
  businesses.map((b, i) => ({
    id: `${b}-${kind}`,
    sound: hash(`sound:${b}:${kind}`).slice(0, 10),
    voice: `aura-2-${VOICES[i]}-en`,
    text: rows.get(`${b}-${kind}`)!.pitch,
  })),
);
writeFileSync(
  new URL("../sprites/web/listening.json", import.meta.url),
  JSON.stringify(
    items.map(({ id, sound }) => ({ id, sound })),
    null,
    1,
  ) + "\n",
);
console.log(JSON.stringify(items, null, 1));
