import { test } from "node:test";
import assert from "node:assert/strict";
import { gary, repeated } from "./day.ts";
import type { Ask, Model } from "./model.ts";
import type { Day } from "../shared/day.ts";

const day = (date: string, diary: string): Day => ({ date, diary, sticky: "Milk.", ads: [], reply: null });
const before = [
  day("2026-12-29", "The smell on the ground floor came back at lunch and left before I could find it."),
  day("2026-12-30", "Lift two is fine."),
];
test("a line he has used before is spotted, and one he hasn't is let through", () => {
  assert.equal(
    repeated("Smell on the ground floor came back at lunch, again.", before),
    "smell on the ground floor came back at lunch",
  );
  assert.equal(repeated("The ground floor is quiet and lift two is fine.", before), "");
});
test("he's asked again when he writes the same morning twice", async () => {
  const asked: string[] = [],
    lines = ["The smell on the ground floor came back at lunch and left.", "Eleven tins of magnolia came."];
  const model: Model = {
    name: "test",
    async ask<T>(q: Ask<T>) {
      asked.push(q.user);
      return {
        value: q.schema.parse({ diary: lines[asked.length - 1], sticky: "Paint.", ad: 0, reply: "" }),
        usage: { inputTokens: 0, outputTokens: 0, ms: 0 },
      };
    },
  };
  assert.equal((await gary(model, "2026-12-31", before)).diary, lines[1]);
  assert.equal(asked.length, 2);
  assert.match(asked[1]!, /came back at lunch and left" already/);
});
