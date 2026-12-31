import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Person } from "../shared/types.ts";

/** Everyone Linda knows. Made up, one problem each. An id comes from the words, so the list can be reordered without anyone being mixed up. */
export function loadPeople(): Person[] {
  let area = "";
  const out: Person[] = [];
  for (const line of readFileSync(new URL("./data/people.txt", import.meta.url), "utf8").split("\n")) {
    if (line.startsWith("# ")) area = line.slice(2).trim();
    else if (line.trim())
      out.push({ id: createHash("sha256").update(line.trim()).digest("hex").slice(0, 10), someone: line.trim(), area });
  }
  return out;
}
