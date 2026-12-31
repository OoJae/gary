/** His wife's five people, and where her five picks land. */
import type { Person } from "../packages/shared/types.ts";
import { make } from "./desk.ts";

export class Board {
  readonly #cards = new Map<string, HTMLElement>();
  readonly #small = new Map<string, HTMLElement>();
  constructor(el: HTMLElement, people: Person[], onPick?: (id: string) => void) {
    const box = make("div", "", "cards");
    const add = (id: string, small: string, text: string, cls = "card") => {
      const c = make(onPick ? "button" : "div", "", cls);
      if (c instanceof HTMLButtonElement) {
        c.type = "button";
        c.onclick = () => onPick!(id);
      }
      const s = make("small", small);
      if (small) c.append(s);
      c.append(make("span", text), make("span", "", "pins"));
      this.#cards.set(id, c);
      this.#small.set(id, s);
      box.append(c);
    };
    for (const p of people) add(p.id, "Someone", p.someone);
    add("nobody", "", onPick ? "I can’t tell from that" : "Couldn’t tell", "card nobody");
    el.replaceChildren(box);
  }
  pin(sent: string | null) {
    this.#cards
      .get(sent ?? "nobody")
      ?.querySelector(".pins")!
      .append(make("span", "", "pin"));
  }
  /** Say it in words too, for anyone who can't see the pins. */
  count(id: string, n: number) {
    if (n)
      this.#cards
        .get(id)
        ?.querySelector(".pins")!
        .append(make("span", `picked ${n} of 5 times`, "hide"));
  }
  /** Marked twice only when their pick was the right one. Kept short, to fit one line. */
  mark(id: string, cls: "yours" | "picked", label: string) {
    const c = this.#cards.get(id),
      s = this.#small.get(id);
    if (!c || !s) return;
    c.classList.add(cls);
    s.textContent = s.textContent && s.textContent !== "Someone" ? `${s.textContent}, and right` : label;
    if (!s.isConnected && id !== "nobody") c.prepend(s);
  }
  lock() {
    for (const c of this.#cards.values()) if (c instanceof HTMLButtonElement) c.disabled = true;
  }
}
