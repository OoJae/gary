/** The strip: what you said, what he told his wife, who she sent. */
import type { Piece, Strip } from "../packages/shared/strip.ts";
import { curly, make } from "./desk.ts";

export function pins(right: number): HTMLElement {
  const p = make("p", "", "score"),
    dots = make("span", "", "dots");
  dots.ariaHidden = "true";
  for (let i = 0; i < 5; i++) dots.append(make("span", "", i < right ? "pin" : "pin off"));
  p.append(dots, `5 picks, ${right} right`);
  return p;
}
export function words(said: Piece[], fade = true): HTMLElement {
  const p = make("p");
  p.append("“");
  for (const s of said) {
    if (!s.lost || !fade) {
      p.append(curly(s.text));
      continue;
    }
    const lost = make("s", s.text, "lost");
    lost.append(make("span", " (lost)", "hide"));
    p.append(lost);
  }
  p.append("”");
  return p;
}
export function bit(head: string, cls: string, ...inside: HTMLElement[]): HTMLElement {
  const b = make("div", "", `bit ${cls}`);
  b.append(make("h3", head), ...inside);
  return b;
}
const full = (s: string) => `${s.replace(/[.!?]+$/, "")}.`;
export function verdict(s: Strip, meant: string): HTMLElement[] {
  const right = s.sent === s.meant;
  return [
    make("p", s.sent ? `Someone ${full(s.sent)}` : "Nobody. She couldn’t tell.", "someone-sent"),
    ...(s.line ? [make("p", `“${s.line}”`, "hand")] : []),
    ...(right ? [] : [make("p", `${meant} someone ${full(s.meant)}`, "meant")]),
    pins(s.right),
  ];
}
/** One telling. With more than one, each says which it was. */
export function strip(s: Strip, name = ""): HTMLElement {
  const el = make("article", "", "strip"),
    row = make("div", "", "bits");
  if (name) el.append(make("h3", name));
  row.append(
    bit("You said", "said", words(s.said)),
    bit("He told his wife", "told", make("p", s.told, "hand")),
    bit("She sent you", "sent", ...verdict(s, "You meant")),
  );
  el.append(row);
  return el;
}
