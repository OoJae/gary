/** The first thing on the page: a call Gary really made. The words are from our tests. The voices were recorded afterwards. */
import type { Strip } from "../packages/shared/strip.ts";
import { calm, make, wait } from "./desk.ts";
import { aloud, beep, hush, unmute } from "./sound.ts";
import { bit, verdict, words } from "./strip.ts";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
let run = 0,
  rest = () => {};
export function stopCall() {
  if (!$("call-play").dataset.on) return;
  run++;
  hush();
  rest();
  idle("Hear the voicemail");
}
function idle(text: string) {
  const b = $("call-play");
  delete b.dataset.on;
  b.textContent = text;
}

/** It starts with the whole story written out, for anyone with the sound off. Playing it tells the story again, in their voices. */
export function firstCall(onDone: () => void) {
  const button = $<HTMLButtonElement>("call-play"),
    box = $("call-strip"),
    written = [...box.children];
  rest = () => box.replaceChildren(...written);
  button.addEventListener("click", async () => {
    if (button.dataset.on) return stopCall();
    const mine = ++run,
      still = () => mine === run,
      follow = () => $("machine").scrollIntoView({ block: "nearest" });
    button.dataset.on = "1";
    button.textContent = "Stop";
    $("call-lamp").textContent = "0";
    unmute();
    const c = (await fetch("/call.json")
      .then((r) => r.json())
      .catch(() => null)) as (Strip & { line: string }) | null;
    if (!still()) return;
    if (!c) return idle("That didn’t load. Try again");
    const voicemail = make("p", c.told, "hand"),
      [who, line, ...truth] = verdict(c, "It should have been") as [HTMLElement, HTMLElement, ...HTMLElement[]];
    const said = bit("Somebody told Gary", "said", words(c.said, false)),
      told = bit("Gary told his wife", "told blank", voicemail),
      sent = bit("So she sent", "sent blank", who, line, ...truth);
    // Laid out in full before anyone speaks, so nothing moves while they do.
    box.replaceChildren(said, told, sent);
    for (const b of [said, told, sent]) b.style.minHeight = `${b.offsetHeight}px`;
    follow();
    await beep();
    if (!still()) return;
    told.classList.remove("blank");
    await aloud(voicemail, c.told, "/call/gary.mp3", still);
    await wait(calm ? 0 : 350);
    if (!still()) return;
    for (const p of truth) p.hidden = true;
    sent.classList.remove("blank");
    await aloud(line, `“${c.line}”`, "/call/wife.mp3", still);
    await wait(calm ? 0 : 350);
    if (!still()) return;
    for (const p of truth) p.hidden = false;
    said.querySelector("p")!.replaceWith(words(c.said));
    for (const b of [said, told, sent]) b.style.minHeight = "";
    idle("Hear it again");
    button.classList.replace("go", "quiet");
    if (!$("call-yours")) {
      const b = make("button", "Now tell him what you do", "go");
      b.id = "call-yours";
      b.type = "button";
      b.onclick = onDone;
      button.before(b);
    }
  });
}
