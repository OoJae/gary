import type { VisitEvent } from "./messages.ts";
import type { Note } from "./types.ts";

/** One time you told Gary what you do, and what came of it. Only your own office keeps these. */
export interface Take {
  id: string;
  at: string;
  from: "page" | "memo";
  words: string;
  need: string;
  notes: Note[];
  voicemail: string;
  people: Array<{ id: string; someone: string }>;
  yours: string;
  /** How many of Linda's five goes sent the right person, who she sent most, and what she said. */
  right: number;
  sent: string | null;
  line: string;
  /** A Gary who had never met you. False when the same one was told again. */
  first: boolean;
  asset: string;
  copiedAt: string;
}
/** What the public page may show. The count is every take. The words are only from takes you chose to publish. */
export interface Published {
  count: number;
  since: string;
  takes: Array<Pick<Take, "id" | "at" | "words" | "need" | "voicemail" | "right" | "first"> & { sent: string }>;
}

/** Follow a visit and hand back a take each time Linda decides. */
export async function* takesFrom(
  events: AsyncIterable<VisitEvent>,
  from: Take["from"],
  visit: string,
  onProblem: (message: string) => void = () => {},
): AsyncGenerator<Take> {
  const met = new Set<string>();
  let asset = "",
    copiedAt = "",
    words = "",
    notes: Note[] = [],
    voicemail = "",
    n = 0;
  for await (const e of events) {
    if (e.type === "arrived") {
      asset = e.asset;
      copiedAt = e.copiedAt;
    } else if (e.type === "heard") {
      words = e.words.map((w) => w.text).join(" ");
      notes = [];
      voicemail = "";
    } else if (e.type === "wrote") notes.push(e.note);
    else if (e.type === "voicemail") voicemail = e.text;
    // Nothing more comes of a visit that broke. The page starts another.
    else if (e.type === "problem") {
      onProblem(e.message);
      return;
    } else if (e.type === "result") {
      yield {
        id: `${visit}-${++n}`,
        at: new Date().toISOString(),
        from,
        words,
        need: e.people.find((p) => p.id === e.yours)?.someone ?? "",
        notes,
        voicemail,
        people: e.people.map(({ id, someone }) => ({ id, someone })),
        yours: e.yours,
        right: e.verdict.right,
        sent: e.verdict.sent,
        line: e.verdict.line,
        first: !met.has(asset),
        asset,
        copiedAt,
      };
      met.add(asset);
    }
  }
}

/** What the public page will accept from the office, checked field by field. Null if it isn't right. */
export function checkPublished(v: unknown): Published | null {
  const p = v as Published,
    text = (x: unknown, max: number) => typeof x === "string" && x.length <= max;
  if (
    !p ||
    !Number.isInteger(p.count) ||
    p.count < 0 ||
    !text(p.since, 40) ||
    !Array.isArray(p.takes) ||
    p.takes.length > p.count ||
    p.takes.length > 500
  )
    return null;
  const takes = p.takes.map((t) => ({
    id: t.id,
    at: t.at,
    words: t.words,
    need: t.need,
    voicemail: t.voicemail,
    right: t.right,
    first: t.first === true,
    sent: t.sent,
  }));
  return takes.every(
    (t) =>
      text(t.id, 40) &&
      text(t.at, 40) &&
      text(t.words, 1000) &&
      text(t.need, 400) &&
      text(t.voicemail, 600) &&
      text(t.sent, 400) &&
      Number.isInteger(t.right) &&
      t.right >= 0 &&
      t.right <= 5,
  )
    ? { count: p.count, since: p.since, takes }
    : null;
}

/** Who Linda sent, in words. */
export const sentTo = (t: Pick<Take, "people" | "sent">) => t.people.find((p) => p.id === t.sent)?.someone ?? "";

export function forPublic(takes: Take[], chosen: ReadonlySet<string>): Published {
  return {
    count: takes.length,
    since: takes[0]?.at ?? "",
    takes: takes
      .filter((t) => chosen.has(t.id))
      .map((t) => ({
        id: t.id,
        at: t.at,
        words: t.words,
        need: t.need,
        voicemail: t.voicemail,
        right: t.right,
        first: t.first,
        sent: sentTo(t),
      })),
  };
}

/** Your takes with all of these words somewhere in them: what you said, what he wrote, what he told her, or who she sent. */
export function searchTakes(takes: Take[], looking: string): Take[] {
  const plain = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").replace(/[’‘]/g, "'").toLowerCase(),
    want = plain(looking).split(/\s+/).filter(Boolean);
  if (!want.length) return takes;
  return takes.filter((t) => {
    const all = plain(
      [
        t.words,
        t.need,
        t.voicemail,
        t.line,
        sentTo(t),
        ...t.notes.map((n) => (n.kind === "got" ? n.text : n.words)),
      ].join(" "),
    );
    return want.every((w) => all.includes(w));
  });
}

/** Words he keeps not knowing, most often first. */
export function neverLand(takes: Take[]): Array<{ words: string; times: number }> {
  const seen = new Map<string, { words: string; times: number }>();
  for (const t of takes)
    for (const w of new Set(t.notes.flatMap((n) => (n.kind === "lost" ? n.words.split(", ") : [])))) {
      const k = w.toLowerCase(),
        s = seen.get(k) ?? { words: w, times: 0 };
      s.times++;
      seen.set(k, s);
    }
  return [...seen.values()].sort((a, b) => b.times - a.times || a.words.localeCompare(b.words));
}

/** A take as a page you can read in Box, on your phone. */
export function asPage(t: Take): string {
  const who = sentTo(t);
  return [
    `# ${t.right === 5 ? "Linda sent the right person, every time" : t.right ? `Linda sent the right person ${t.right} times out of 5` : who ? `Linda sent someone ${who}` : "Linda couldn't tell who to send"}`,
    "",
    `**You said:** "${t.words}"`,
    "",
    `**You meant:** someone ${t.need}`,
    "",
    `**Gary told her:** "${t.voicemail}"`,
    "",
    `**Linda:** "${t.line}"`,
    "",
    "**His notebook**",
    ...t.notes.map((n) => `- ${n.kind === "got" ? n.text : `${n.words} ???`}`),
    ...(t.notes.length ? [] : ["- (nothing)"]),
    "",
    "**Her five people**",
    ...t.people.map((p) => `- Someone ${p.someone}${p.id === t.yours ? " **(yours)**" : ""}`),
    "",
    `Asset ${t.asset}, copied ${t.copiedAt}. ${t.first ? "He had never met you." : "He had heard you once already."}`,
    "",
  ].join("\n");
}
