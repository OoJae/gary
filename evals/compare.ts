/** People against Gary, on the same pitches with the same five people and the same Linda. Pure sums, no model. */
export interface Told {
  /** Which pitch. */ item: string;
  kind: "confusing" | "plain";
  /** Who passed it on: a listener, or one of Gary's runs. */ who: string;
  right: number;
  cant: number;
  first: boolean;
}
export interface Line {
  voicemails: number;
  "right %": number;
  range: [number, number];
  "can't tell %": number;
  "wrong %": number;
}

/** Repeatable, so the same answers always give the same range. */
function dice(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * How often Linda sent the right person, and the range it would probably fall in with other people and other pitches.
 * Both are drawn again, because six answers from one person aren't six people, and twelve businesses aren't all businesses.
 */
export function line(rows: Told[], draws = 2000): Line {
  const share = (rs: Told[], f: (r: Told) => number) =>
    rs.length ? (100 * rs.reduce((n, r) => n + f(r), 0)) / (rs.length * 5) : 0;
  const random = dice(7),
    whos = [...new Set(rows.map((r) => r.who))],
    items = [...new Set(rows.map((r) => r.item))],
    got: number[] = [];
  for (let d = 0; d < draws && rows.length; d++) {
    const w = new Map<string, number>(),
      i = new Map<string, number>();
    for (const _ of whos) {
      const k = whos[Math.floor(random() * whos.length)]!;
      w.set(k, (w.get(k) ?? 0) + 1);
    }
    for (const _ of items) {
      const k = items[Math.floor(random() * items.length)]!;
      i.set(k, (i.get(k) ?? 0) + 1);
    }
    let sum = 0,
      of = 0;
    for (const r of rows) {
      const n = (w.get(r.who) ?? 0) * (i.get(r.item) ?? 0);
      sum += n * r.right;
      of += n * 5;
    }
    if (of) got.push((100 * sum) / of);
  }
  got.sort((a, b) => a - b);
  const at = (q: number) => Math.round(got[Math.min(got.length - 1, Math.floor(q * got.length))] ?? 0);
  return {
    voicemails: rows.length,
    "right %": Math.round(share(rows, (r) => r.right)),
    range: [at(0.025), at(0.975)],
    "can't tell %": Math.round(share(rows, (r) => r.cant)),
    "wrong %": Math.round(share(rows, (r) => 5 - r.right - r.cant)),
  };
}

export function compare(people: Told[], gary: Told[]) {
  // Only pitches that somebody heard. Otherwise he'd be marked on a different paper.
  const heard = new Set(people.map((r) => r.item)),
    his = gary.filter((r) => heard.has(r.item));
  const both = (keep: (r: Told) => boolean, garyToo = keep) => ({
    people: line(people.filter(keep)),
    gary: line(his.filter(garyToo)),
  });
  const mean = (rows: Told[], item: string) => {
    const rs = rows.filter((r) => r.item === item);
    return rs.length ? rs.reduce((n, r) => n + r.right, 0) / rs.length : NaN;
  };
  const businesses = [...new Set([...heard].map((i) => i.replace(/-(confusing|plain)$/, "")))].filter(
    (b) => heard.has(`${b}-confusing`) && heard.has(`${b}-plain`),
  );
  const wins = (rows: Told[]) => {
    const n = { plain: 0, same: 0, confusing: 0 };
    for (const b of businesses) {
      const p = mean(rows, `${b}-plain`),
        c = mean(rows, `${b}-confusing`);
      if (Number.isNaN(p) || Number.isNaN(c)) continue;
      n[p > c ? "plain" : p < c ? "confusing" : "same"]++;
    }
    return n;
  };
  return {
    listeners: new Set(people.map((r) => r.who)).size,
    all: both(() => true),
    confusing: both((r) => r.kind === "confusing"),
    plain: both((r) => r.kind === "plain"),
    /** Before anyone had practised. Every one of Gary's is his first. */
    "first one they heard": both(
      (r) => r.first,
      () => true,
    ),
    "which way of saying it reached Linda more often": {
      businesses: businesses.length,
      people: wins(people),
      gary: wins(his),
    },
    pitches: [...heard].sort().map((item) => ({
      item,
      people: Number(mean(people, item).toFixed(1)),
      from: people.filter((r) => r.item === item).length,
      gary: Number(mean(his, item).toFixed(1)),
    })),
  };
}
