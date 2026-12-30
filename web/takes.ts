/** Times you told Gary what you do: the public few on the front page, and all of them in your office. */
import { searchTakes, type Published, type Take } from "../packages/shared/takes.ts";
import { make } from "./desk.ts";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const day = (at: string) => new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "long" });
const times = (n: number) => (n === 1 ? "once" : n === 2 ? "twice" : `${n} times`);
interface Row { at: string; words: string; voicemail: string; right: number; sent: string; first: boolean; need: string }
interface OfficeView { takes: Take[]; chosen: string[]; need: string; box: boolean; folder: string; never: Array<{ words: string; times: number }>; memos: Array<{ name: string; state: string; why?: string }> }

function row(t: Row): HTMLLIElement {
  const li = make("li", "", "take") as HTMLLIElement, said = make("div"), told = make("div"), pins = make("p", "", "score"), dots = make("span", "", "dots"); dots.ariaHidden = "true";
  for (let i = 0; i < 5; i++) dots.append(make("span", "", i < t.right ? "pin" : "pin off"));
  pins.append(dots, t.right ? `The right person, ${t.right} out of 5` : t.sent ? `Sent someone ${t.sent}` : "Linda couldn’t tell");
  said.append(make("p", `${day(t.at)}${t.first ? "" : ". He’d heard it once already"}`, "when"), make("p", `“${t.words}”`, "words"), make("p", `For someone ${t.need}`, "for"));
  told.append(make("p", t.voicemail, "hand"), pins); li.append(said, told); return li;
}

export async function showPublished() {
  const p = (await (await fetch("/api/takes")).json()) as Published; if (!p.count || !p.takes.length) return;
  $("takes-title").textContent = `I’ve told Gary what I do ${times(p.count)}.`;
  $("takes-intro").textContent = `${p.takes.length === p.count ? "Here’s every one" : p.takes.length === 1 ? "Here’s one of them" : `Here are ${p.takes.length} of them`}, in order: what I said, then what he told Linda.`;
  $("takes-list").replaceChildren(...p.takes.map(row)); $("takes").hidden = false;
}

export async function showOffice() {
  document.body.classList.add("in-office"); $("mine").hidden = false;
  const o = (await (await fetch("/api/office")).json()) as OfficeView, chosen = new Set(o.chosen);
  const send = async (path: string, body: unknown = {}) => { const r = await fetch(`/api/office/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), j = (await r.json().catch(() => ({}))) as { error?: string; note?: string; reached?: boolean }; if (!r.ok) throw new Error(j.error ?? "That didn’t work. Try again."); return j; };
  const best = Math.max(0, ...o.takes.map((t) => t.right));
  $("mine-title").textContent = o.takes.length ? `You’ve told Gary what you do ${times(o.takes.length)}.` : "Your takes will be kept here.";
  $("mine-intro").textContent = o.takes.length ? `Your best so far is ${best} out of 5. The public page shows how many times you’ve told him, and only the takes you put there.` : "Every time you tell Gary what you do on this page, the take is saved on this computer. Nobody else can open it.";
  const never = o.never.slice(0, 6); $("mine-never").hidden = !never.length; $("mine-never").textContent = never.length ? `Words that never reach Linda: ${never.map((w) => (w.times > 1 ? `${w.words} (${w.times} times)` : w.words)).join(", ")}.` : "";
  const list = o.takes.map((t) => {
    const li = row({ ...t, sent: t.people.find((p) => p.id === t.sent)?.someone ?? "" }), b = make("button", "", "quiet") as HTMLButtonElement; b.type = "button";
    const word = () => { const on = chosen.has(t.id); b.textContent = on ? "Take it off the public page" : "Show it on the public page"; li.classList.toggle("shown", on); }; word();
    b.onclick = async () => { b.disabled = true; try { const on = !chosen.has(t.id), r = await send(`takes/${t.id}`, { published: on }); if (on) chosen.add(t.id); else chosen.delete(t.id); word(); if (!r.reached) b.textContent += ". The public page isn’t answering, so it will change later"; } catch (e) { b.textContent = (e as Error).message; } finally { b.disabled = false; } };
    if (t.from === "memo") li.firstElementChild!.firstElementChild!.textContent += ", from your phone"; li.lastElementChild!.append(b); return li;
  });
  // A handful can be read. More than that and you'll want to look.
  const find = $<HTMLInputElement>("find"), look = () => { const hits = new Set(searchTakes(o.takes, find.value).map((t) => t.id)); for (const [i, t] of o.takes.entries()) list[i]!.hidden = !hits.has(t.id); $("find-note").textContent = find.value.trim() ? (hits.size ? `${hits.size} of ${o.takes.length}` : "Nothing with those words.") : ""; };
  $("mine-find").hidden = o.takes.length < 4; $<HTMLFormElement>("mine-find").onsubmit = (e) => e.preventDefault(); find.oninput = look;
  $("mine-list").replaceChildren(...list); look();
  // Memos from a phone
  $("memo").hidden = false; const need = $<HTMLInputElement>("memo-need"), note = $("memo-note"), check = $<HTMLButtonElement>("memo-check"); if (!need.value) need.value = o.need; check.hidden = !o.box;
  $("memo-how").textContent = o.box ? `Record ten seconds on your phone and save it to the “${o.folder}” folder in Box. A new Gary hears it within five minutes, and what Linda decided is written to “From Gary”.` : "Connect Box and you can do this from your phone: record ten seconds, save it to Box, and a new Gary hears it.";
  const failed = o.memos.find((m) => m.state === "failed"); if (failed && !note.textContent) note.textContent = `${failed.name}: ${failed.why ?? "it didn’t work"}`;
  $<HTMLFormElement>("memo-form").onsubmit = async (e) => { e.preventDefault(); try { await send("need", { someone: need.value }); note.textContent = "Saved."; } catch (err) { note.textContent = (err as Error).message; } };
  check.onclick = async () => { check.disabled = true; note.textContent = "Looking in Box…"; try { const r = await send("check"); await showOffice(); note.textContent = r.note ?? ""; } catch (e) { note.textContent = (e as Error).message; } finally { check.disabled = false; } };
}
