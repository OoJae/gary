/** Be his wife. Recorded runs, so it works even when every computer is out. */
import type { Choice, Person } from "../packages/shared/types.ts";
import { Board } from "./board.ts";
import { make } from "./desk.ts";

export interface Round {
  id: string;
  before: string;
  said: string;
  voicemail: string;
  people: Person[];
  yours: string;
  choices: Choice[];
  right: number;
  next: string;
}
const $ = (id: string) => document.getElementById(id)!;

export async function game(onDone: () => void) {
  const rounds = (await (await fetch("/game.json")).json()) as Round[];
  let n = 0;
  const show = () => {
    const r = rounds[n]!,
      after = $("play-after");
    after.replaceChildren();
    if (r.before) $("play-intro").textContent = r.before;
    $("play-slip").textContent = r.voicemail;
    const board = new Board($("play-board"), r.people, async (id) => {
      board.lock();
      board.mark(id, "picked", "Your pick");
      board.mark(r.yours, "yours", "The one they can help");
      for (const c of r.choices) board.pin(c.sent);
      for (const p of [...r.people.map((p) => p.id), "nobody"])
        board.count(p, r.choices.filter((c) => (c.sent ?? "nobody") === p).length);
      const box = make("div", "", "after"),
        left = make("div"),
        side = make("div");
      left.append(make("p", "What the stranger actually said", "label"), make("q", r.said));
      const crowd = make("p");
      side.append(
        make(
          "h3",
          id === r.yours
            ? "You got it."
            : id === "nobody"
              ? r.right > 2
                ? "She could."
                : "Nor could she."
              : "Not them.",
        ),
        make("p", `The pins are his wife’s. She got it right ${r.right} ${r.right === 1 ? "time" : "times"} out of 5.`),
        crowd,
      );
      const last = n === rounds.length - 1,
        go = make("button", last ? "Now tell Gary what you do" : r.next, "go");
      go.type = "button";
      go.style.marginTop = "18px";
      go.onclick = () => {
        if (last) return onDone();
        n++;
        show();
        $("play-title").focus({ preventScroll: true });
        $("play").scrollIntoView();
      };
      side.append(go);
      box.append(left, side);
      after.replaceChildren(box);
      try {
        const res = await fetch("/api/guess", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ round: r.id, pick: id }),
        });
        const all = (await res.json()) as Record<string, number>,
          total = Object.values(all).reduce((a, b) => a + b, 0);
        if (res.ok && total >= 10) crowd.textContent = `${all[r.yours] ?? 0} of ${total} visitors got it.`;
      } catch {
        /* the game works without the count */
      }
    });
  };
  show();
}
