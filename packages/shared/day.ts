/** One day in the life of the original Gary. It's what his copies wake up to. */
export interface Ad {
  price: string;
  title: string;
  by: string;
  text: string;
}
export interface Day {
  /** 2026-12-28 */
  date: string;
  /** Two or three sentences in his notebook. */
  diary: string;
  /** What's on the yellow note stuck to his screen. */
  sticky: string;
  ads: Ad[];
  /** Which advert he wrote under, and what he put. */
  reply: { ad: number; text: string } | null;
}
const text = (x: unknown, max: number): x is string => typeof x === "string" && x.length > 0 && x.length <= max;
/** Checked field by field, because it arrives from another computer. */
export function checkDay(v: unknown): Day | null {
  const d = v as Day;
  if (
    !d ||
    !/^\d{4}-\d\d-\d\d$/.test(d.date) ||
    !text(d.diary, 500) ||
    !text(d.sticky, 60) ||
    !Array.isArray(d.ads) ||
    d.ads.length < 1 ||
    d.ads.length > 10
  )
    return null;
  const ads = d.ads.map((a) => ({ price: a.price, title: a.title, by: a.by, text: a.text }));
  if (!ads.every((a) => text(a.price, 20) && text(a.title, 90) && text(a.by, 40) && text(a.text, 220))) return null;
  const r =
    d.reply && Number.isInteger(d.reply.ad) && d.reply.ad >= 0 && d.reply.ad < ads.length && text(d.reply.text, 160)
      ? { ad: d.reply.ad, text: d.reply.text }
      : null;
  return { date: d.date, diary: d.diary, sticky: d.sticky, ads, reply: r };
}
const safe = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** The forum page on his screen, as it looked that morning. */
export function forumPage(shell: string, d: Day): string {
  const posts = d.ads
    .map(
      (a, i) =>
        `<div class="post"><span class="price">${safe(a.price)}</span><h2>${safe(a.title)}</h2><div class="meta">posted by ${safe(a.by)}</div><p>${safe(a.text)}</p>${d.reply?.ad === i ? `<p class="reply"><b>facilities_g</b> ${safe(d.reply.text)}</p>` : ""}</div>`,
    )
    .join("\n");
  return shell.replace(/<!--posts-->[\s\S]*<!--\/posts-->/, () => `<!--posts-->\n${posts}\n<!--/posts-->`);
}
