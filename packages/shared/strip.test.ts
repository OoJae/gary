import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { landed, outcome, pieces } from "./strip.ts";

const show = (p: ReturnType<typeof pieces>) => p.map((x) => (x.lost ? `[${x.text}]` : x.text)).join("");
test("your words are faded where they stopped getting through, and none go missing", () => {
  const phrases = [
    "I'm a canine hydrotherapist.",
    "Underwater treadmill mainly,",
    "post-op TPLOs and FHOs,",
    "plus weight management for the OA dogs,",
    "all on vet referral.",
  ];
  const notes = [
    { kind: "lost" as const, words: "canine hydrotherapist", phrase: 0 },
    { kind: "got" as const, text: "Works with people after surgery.", quote: "post-op", phrase: 2 },
    { kind: "lost" as const, words: "TPLOs, FHOs", phrase: 2 },
    { kind: "lost" as const, words: "OA", phrase: 3 },
  ];
  assert.equal(
    show(pieces(phrases, notes, [1])),
    "I'm a [canine hydrotherapist]. [Underwater treadmill mainly,] post-op [TPLOs] and [FHOs], plus weight management for the [OA] dogs, all on vet referral.",
  );
  assert.equal(
    show(pieces(phrases, notes, [0, 1])),
    "[I'm a canine hydrotherapist. Underwater treadmill mainly,] post-op [TPLOs] and [FHOs], plus weight management for the [OA] dogs, all on vet referral.",
  );
  for (const missed of [null, [], [0, 1, 2, 3, 4]])
    assert.equal(
      pieces(phrases, notes, missed)
        .map((p) => p.text)
        .join(""),
      phrases.join(" "),
    );
  assert.equal(
    show(pieces(["We do SSO (C++)."], [{ kind: "lost", words: "SSO", phrase: 0 }], null)),
    "We do [SSO] (C++).",
  );
  assert.equal(
    show(pieces(["Assorted sso."], [{ kind: "lost", words: "SSO", phrase: 0 }], null)),
    "Assorted [sso].",
    "not the middle of another word",
  );
  assert.equal(
    show(pieces(["TPLOs FHOs, and OA."], [{ kind: "lost", words: "TPLOs, FHOs, OA", phrase: 0 }], null)),
    "[TPLOs] [FHOs], and [OA].",
    "two in a row, and one at the very start",
  );
});
test("the line above the strip says what happened", () => {
  assert.equal(
    outcome({ sent: "whose tap drips", meant: "whose tap drips", right: 5 }),
    "She sent you the right person, all five times.",
  );
  assert.equal(
    outcome({ sent: "who is lost", meant: "whose tap drips", right: 1 }),
    "She sent you someone who is lost.",
  );
  assert.equal(
    outcome({ sent: "who asks who can help?", meant: "whose tap drips", right: 0 }),
    "She sent you someone who asks who can help.",
  );
  assert.equal(
    outcome({ sent: "whose tap drips", meant: "whose tap drips", right: 1 }),
    "She sent you the right person 1 time out of 5.",
  );
  assert.equal(outcome({ sent: "", meant: "whose tap drips", right: 0 }), "She couldn’t tell who to send you.");
  assert.ok(
    !landed({ sent: "whose tap drips", meant: "whose tap drips", right: 2 }) &&
      landed({ sent: "whose tap drips", meant: "whose tap drips", right: 3 }),
  );
});
test("the call on the front page is a real run, word for word", () => {
  const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8"),
    call = JSON.parse(read("../../web/call.json"));
  const run = read(`../../evals/results/raw/${call.from}.jsonl`)
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l))
      .find((r) => r.id === call.id),
    who = (id: string) => run.five.people.find((p: { id: string }) => p.id === id).someone;
  assert.equal(call.said.map((p: { text: string }) => p.text).join(""), run.pitch);
  assert.equal(call.told, run.h.voicemail.text);
  assert.equal(call.line, run.h.verdict.line);
  assert.equal(call.sent, who(run.h.verdict.sent));
  assert.equal(call.meant, who(run.five.yours));
  assert.equal(call.right, run.h.verdict.right);
  // The page has the same words written into it, so they're there before anything runs.
  const page = read("../../web/index.html")
    .match(/id="call-strip">([^]*?)<div class="machine"/)![1]!
    .replaceAll("’", "'");
  for (const words of [run.pitch, call.told, `Someone ${call.sent}.`, `someone ${call.meant}.`])
    assert.ok(page.includes(words), words);
  assert.equal(
    call.picked,
    run.h.verdict.choices.filter((c: { sent: string }) => c.sent === run.h.verdict.sent).length,
  );
});
