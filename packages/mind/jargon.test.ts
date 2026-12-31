import { test } from "node:test";
import assert from "node:assert/strict";
import { unknownIn, violations, namesIn } from "./jargon.ts";
import { withGaps } from "./gary.ts";

const words = (t: string) =>
  unknownIn(t)
    .map((b) => b.word)
    .sort();

test("ordinary jobs are never jargon", () => {
  for (const t of [
    "I'm a plumber. I fix leaking pipes and broken boilers, and I come out at weekends.",
    "I'm a children's dentist. I do check-ups and fillings, and I'm good with kids who are scared.",
    "I bake sourdough bread and wedding cakes in a little shop by the station.",
    "I'm a farrier. I shoe horses across three counties.",
    "I'm an upholsterer. I re-cover old armchairs and mend the springs.",
    "I'm a roofer and I also clear gutters.",
    "I'm an estate agent. I sell flats near the harbour.",
    "I run the platform shoes stall on Saturdays.",
    "I'm a chiropodist. I cut toenails for people who can't bend down.",
    "I keep bees and sell honey at the market.",
    "I drive a minicab, mostly airport runs at night.",
    "I do paystubs and holiday pay for small shops.",
    "I'm a midwife. I deliver babies at home.",
    "I'm a tailor. I make bespoke suits.",
    "I fit new dashboards in old cars.",
    "I teach English to grown-ups who have just moved to London.",
    "I'm a tree surgeon. I take down dangerous branches after storms.",
    "I repair wind-up watches and grandfather clocks.",
  ])
    assert.deepEqual(words(t), [], t);
});

test("tech terms are caught", () => {
  assert.deepEqual(
    words(
      "We're a vector database for AI agents. Your app remembers things and finds them by meaning, with low latency.",
    ),
    ["agent", "ai", "database", "latency", "low latency", "vector", "vector database"],
  );
  const sso = words("We handle single sign-on and directory sync, so your enterprise customers can log in on day one.");
  for (const w of ["single sign on", "directory sync", "sync", "enterprise"]) assert.ok(sso.includes(w), w);
  assert.ok(!sso.includes("customers"));
  const waffle = words(
    "We're an AI-native platform that empowers cross-functional teams to unlock value across their workflows.",
  );
  for (const w of ["ai", "native", "platform", "empower", "cross functional", "unlock", "workflows"])
    assert.ok(waffle.includes(w), `${w} in ${waffle}`);
});

test("made-up and rare tech words are caught without being listed", () => {
  for (const w of ["kubernetes", "webhook", "datastore", "servlet", "memoization"])
    assert.ok(words(`It uses ${w} for you.`).length > 0, w);
});

test("names are caught, places and days aren't", () => {
  assert.deepEqual(namesIn("At Fly.io we rent computers."), ["fly.io"]);
  assert.deepEqual(namesIn("I started BreakGlass on Monday in Lagos."), ["breakglass"]);
  assert.deepEqual(namesIn("I work for Pinecone in London."), ["pinecone"]);
  assert.deepEqual(namesIn("Box keeps your files in one place."), ["box"]);
  assert.deepEqual(namesIn("I pack boxes. Box after box, all day."), []);
});

test("a voicemail is checked against what the stranger meant", () => {
  const pitch = "We build AI agents that answer the phone for dentists.";
  assert.ok(violations("Met someone today who builds agents for dentists.", pitch).includes("agent"));
  assert.deepEqual(violations("Met someone today who answers the phone for dentists. Not by hand, mind.", pitch), []);
  assert.deepEqual(
    violations(
      "Met someone today who is an estate agent by the harbour.",
      "I'm an estate agent. I sell flats near the harbour.",
    ),
    [],
  );
  assert.ok(
    violations("Met someone today who runs a database.", "We keep your customer list tidy.").includes("database"),
    "jargon the model adds by itself",
  );
  assert.deepEqual(
    violations("Met someone today who sells shoes for Northwind.", "I sell shoes."),
    ["northwind"],
    "and names",
  );
});

test("an abbreviation he doesn't know is always caught, and the everyday ones aren't", () => {
  for (const t of ["We set SLOs", "I lead an SRE team", "We're an ESCO", "It feeds your FCR", "not ACV"])
    assert.equal(unknownIn(t).length, 1, t);
  for (const t of ["I fix TVs", "I work for the NHS", "I do MOTs", "We fit CCTV", "I DRIVE A VAN AROUND ALL DAY"])
    assert.deepEqual(unknownIn(t), [], t);
});

test("a name made of everyday words doesn't take the word away from him", () => {
  assert.deepEqual(violations("told me all about their work", "We do Skilled Worker applications"), []);
});

test("a word in their name is hidden there, and heard where they use it", () => {
  for (const [said, heard] of [
    ["We're Clean Homes. We clean homes for busy families.", "We're [?]. We clean homes for busy families."],
    ["I'm Mark. I mark exams.", "I'm [?]. I mark exams."],
    [
      "Brightwater Window Cleaning keeps offices sparkling with streak-free glass cleaning.",
      "Brightwater [?] keeps offices sparkling with streak-free glass cleaning.",
    ],
    [
      "We're The Bread Shed. We bake bread for the cafes in town.",
      "We're The [?]. We bake bread for the cafes in town.",
    ],
  ] as const)
    assert.equal(withGaps(said), heard);
  assert.deepEqual(
    violations(
      "Met someone today who cleans homes for busy families.",
      "We're Clean Homes. We clean homes for busy families.",
    ),
    [],
  );
  // A trade word is still a trade word, in the name or out of it.
  assert.equal(withGaps("We're Latency Labs. We fix latency for apps."), "We're [?]. We fix [?] for apps.");
  assert.ok(
    violations("Met someone today who works at Clean Homes.", "We're Clean Homes. We clean homes.").length > 0,
    "he still can't say the name",
  );
});

test("a job with capitals is still a job, and so is a line where every word has one", () => {
  for (const t of [
    "I'm a Teacher.",
    "I'm a Registered Nurse.",
    "I'm a Self-Employed Electrician.",
    "I'm a Dog Walker and I also feed cats.",
    "Quality Plumbing And Heating For Leeds Homes",
  ])
    assert.deepEqual(unknownIn(t), [], t);
  assert.equal(withGaps("We're a Vector Database for AI Agents"), "We're a [?] for [?]");
  assert.deepEqual(namesIn("I'm a Zapier partner"), ["zapier"]);
});

test("faiths, languages, illnesses and shops everybody knows aren't names he has to ask about", () => {
  for (const t of [
    "I run a Jewish bakery.",
    "I look after people with Alzheimer's.",
    "I teach Maths and Russian in Bristol.",
    "I'm an Amazon driver.",
    "I mend iPhones.",
    "I'm a tattooist.",
  ])
    assert.deepEqual(unknownIn(t), [], t);
});
