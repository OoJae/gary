import assert from "node:assert/strict";
import { test } from "node:test";
import { searchTakes, type Take } from "./takes.ts";

const take = (id: string, words: string, more: Partial<Take> = {}): Take => ({
  id,
  at: "2026-12-30T10:00:00Z",
  from: "page",
  words,
  need: "whose boiler has packed up",
  notes: [],
  voicemail: "Met someone today who fixes boilers.",
  people: [{ id: "a", someone: "whose dog bites" }],
  yours: "b",
  right: 0,
  sent: null,
  line: "No idea, love.",
  first: true,
  asset: "AAAAAA",
  copiedAt: "2026-12-30T09:59:00Z",
  ...more,
});
const all = [
    take("1", "I'm a plumber"),
    take("2", "I run a café", { sent: "a" }),
    take("3", "We do SSO", { notes: [{ kind: "lost", words: "SSO", phrase: 0 }], line: "Couldn't tell." }),
  ],
  ids = (q: string) => searchTakes(all, q).map((t) => t.id);

test("your takes can be searched by anything said, written or sent", () => {
  assert.deepEqual(ids(""), ["1", "2", "3"]);
  assert.deepEqual(ids("  plumber "), ["1"]);
  assert.deepEqual(ids("sso"), ["3"]);
  assert.deepEqual(ids("dog bites"), ["2"], "who she sent");
  assert.deepEqual(ids("boiler love"), ["1", "2"], "every word has to be there, in any order");
  assert.deepEqual(ids("cafe"), ["2"], "accents don't matter");
  assert.deepEqual(ids("couldn’t"), ["3"], "nor does the kind of apostrophe");
  assert.deepEqual(ids("zebra"), []);
});
