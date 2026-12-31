/** The first thing on the page: a call Gary really made. The words are from our tests. The voices were recorded afterwards. */
import type { Strip } from "../packages/shared/strip.ts";
import { calm, make, wait } from "./desk.ts";
import { aloud, beep, hush, unmute } from "./sound.ts";
import { bit, verdict, words } from "./strip.ts";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
let run = 0;
export function stopCall() { if (!$("call-play").dataset.on) return; run++; hush(); idle("Play it from the start"); }
function idle(text: string) { const b = $("call-play"); delete b.dataset.on; b.textContent = text; }

export function firstCall(onDone: () => void) {
  const button = $<HTMLButtonElement>("call-play"), box = $("call-strip"), [said, , unsent] = [...box.children] as [Element, Element, Element];
  button.addEventListener("click", async () => {
    if (button.dataset.on) return stopCall();
    const mine = ++run, still = () => mine === run, follow = () => $("machine").scrollIntoView({ block: "nearest" }); button.dataset.on = "1"; button.textContent = "Stop"; $("call-lamp").textContent = "0"; unmute();
    const c = (await fetch("/call.json").then((r) => r.json()).catch(() => null)) as (Strip & { line: string }) | null; if (!still()) return; if (!c) return idle("That didn’t load. Try again");
    const told = make("p", "", "hand"), line = make("p", "", "hand");
    box.replaceChildren(said, bit("Gary told his wife", "told", told), unsent); said.querySelector("p")!.replaceWith(words(c.said, false)); follow();
    await beep(); if (!still()) return;
    await aloud(told, c.told, "/call/gary.mp3", still); follow(); await wait(calm ? 0 : 350); if (!still()) return;
    const sent = bit("She sent", "sent", make("p", `Someone ${c.sent}.`, "someone-sent"), line); unsent.replaceWith(sent); follow();
    await aloud(line, `“${c.line}”`, "/call/wife.mp3", still); await wait(calm ? 0 : 350); if (!still()) return;
    sent.append(...verdict(c, "They").slice(1)); said.querySelector("p")!.replaceWith(words(c.said));
    follow(); idle("Play it again"); button.classList.replace("go", "quiet");
    if (!$("call-yours")) { const b = make("button", "Now tell him what you do", "go"); b.id = "call-yours"; b.type = "button"; b.onclick = onDone; button.before(b); }
  });
}
