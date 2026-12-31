/** The strip: what you said, what he told his wife, who she sent. */
import type { Piece, Strip } from "../packages/shared/strip.ts";
import { curly, make } from "./desk.ts";

export function pins(right: number): HTMLElement {
  const p = make("p", "", "score"), dots = make("span", "", "dots"); dots.ariaHidden = "true";
  for (let i = 0; i < 5; i++) dots.append(make("span", "", i < right ? "pin" : "pin off"));
  p.append(dots, `Right ${right} out of 5`); return p;
}
export function words(said: Piece[], fade = true): HTMLElement {
  const p = make("p"); p.append("“"); for (const s of said) p.append(s.lost && fade ? make("span", s.text, "lost") : curly(s.text)); p.append("”"); return p;
}
export function bit(head: string, cls: string, ...inside: HTMLElement[]): HTMLElement { const b = make("div", "", `bit ${cls}`); b.append(make("h4", head), ...inside); return b; }
const full = (s: string) => `${s.replace(/[.!?]+$/, "")}.`;
export function verdict(s: Strip, who: "You" | "They"): HTMLElement[] {
  const right = s.sent === s.meant;
  return [make("p", s.sent ? `Someone ${full(s.sent)}` : "Nobody. She couldn’t tell.", "someone-sent"), ...(right ? [] : [make("p", `${who} meant someone ${full(s.meant)}`, "meant")]), pins(s.right)];
}
/** One telling. With more than one, each says which it was. */
export function strip(s: Strip, name = ""): HTMLElement {
  const el = make("article", "", "strip"), row = make("div", "", "bits"); if (name) el.append(make("h3", name));
  row.append(bit("You said", "said", words(s.said)), bit("He told his wife", "told", make("p", s.told, "hand")), bit("She sent you", "sent", ...verdict(s, "You")));
  el.append(row); return el;
}
