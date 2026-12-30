/** The page: one visit at a time, driven by what the computers report. */
import type { VisitEvent } from "../packages/shared/messages.ts";
import type { Note, Person, Verdict } from "../packages/shared/types.ts";
import { Board } from "./board.ts";
import { calm, clock, Desk, make, tinsel, wait } from "./desk.ts";
import { game } from "./game.ts";
import { picture } from "./picture.ts";
import { showOffice, showPublished } from "./takes.ts";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
interface Telling { asset: string; copiedAt: string; words: string; notes: Note[]; nothing: string[]; voicemail: string; verdict: Verdict | null; fresh: boolean; phrases: string[]; missed: number[] | null }
interface Status { office: boolean; voice: boolean; off?: boolean; search: string; limits: { pitchWords: number }; days?: Array<{ date: string; diary: string }>; once?: { at: string; words: string; voicemail: string; right: number; sent: string; need: string } | null }
let status: Status = { office: false, voice: false, search: "words", limits: { pitchWords: 35 } };
let visit = "", events: EventSource | null = null, people: Person[] = [], board: Board | null = null, tellings: Telling[] = [], mode: "first" | "again" | "fresh" = "first";
let nextGary: { asset: string; copiedAt: string } | null = null, usedFresh = false, needSent = false, over = false, said = { pitch: "", need: "" }, ticking = 0;
let arrived: { asset: string; copiedAt: string; tookMs: number; waitedMs: number } | null = null;
const now = () => tellings.at(-1)!;
const desk = new Desk($("visit-desk")), hero = new Desk($("hero-desk"));

// ---- Judges have a link of their own. It stays after the # so it's never sent to a log.
const invite = new URLSearchParams(location.hash.slice(1)).get("k"); if (invite) { sessionStorage.setItem("invite", invite); history.replaceState(null, "", location.pathname); }

async function ask(path: string, body?: unknown, type = "application/json") {
  const r = await fetch(`/api/visit${path}`, { method: "POST", headers: { "content-type": type, ...(sessionStorage.getItem("invite") ? { "x-invite": sessionStorage.getItem("invite")! } : {}) }, ...(body === undefined ? {} : { body: body instanceof Blob ? body : JSON.stringify(body) }) });
  const j = (await r.json().catch(() => ({}))) as { id?: string; error?: string };
  if (!r.ok) throw new Error(j.error ?? "Something broke. Try again."); return j;
}
function at(stage: "pitch" | "need" | "wait" | "listen" | "call") {
  $("visit").dataset.at = stage;
  for (const s of document.querySelectorAll<HTMLElement>("[data-stage]")) s.hidden = s.dataset.stage !== stage;
  $("call").hidden = stage !== "call";
  document.querySelector<HTMLElement>(stage === "call" ? "#call-title" : `[data-stage=${stage}] h2`)?.focus({ preventScroll: true });
  if (stage === "call") { document.querySelector<HTMLElement>("[data-stage=listen]")!.hidden = false; $("call").scrollIntoView({ block: "start" }); } else scrollTo({ top: 0, behavior: "instant" });
}
const tell = (text: string) => { $("status").textContent = text; };
function trouble(e: unknown, where: HTMLElement) { where.parentElement!.querySelector(".problem.now")?.remove(); const p = make("p", (e as Error).message, "problem now"); p.setAttribute("role", "alert"); where.after(p); }
const clearTrouble = () => { for (const p of document.querySelectorAll(".problem.now")) p.remove(); };

// ---- Starting and leaving
async function start(keep = false) {
  hush();
  events?.close(); if (visit) void ask(`/${visit}/leave`).catch(() => {});
  $("front-problem").hidden = true;
  try { visit = (await ask("")).id!; }
  catch (e) { $("front").hidden = false; $("visit").hidden = true; $("front-problem").textContent = (e as Error).message; $("front-problem").hidden = false; scrollTo(0, 0); return; }
  tellings = []; people = []; nextGary = null; usedFresh = needSent = over = false; arrived = null; mode = "first"; if (!keep) said = { pitch: "", need: "" };
  $("front").hidden = true; $("visit").hidden = false; $("result").hidden = true; $("destroyed").textContent = "";
  $<HTMLTextAreaElement>("pitch").value = said.pitch; $<HTMLTextAreaElement>("need").value = said.need; count();
  desk.reset("…", "on its way"); $("visit-caption").textContent = "His computer is on its way."; tell("");
  at("pitch"); $("pitch").focus({ preventScroll: true });
  let q: Promise<void> = Promise.resolve();
  events = new EventSource(`/api/visit/${visit}/events`);
  const mine = visit;
  events.onmessage = (m) => { const e = JSON.parse(m.data as string) as VisitEvent; q = q.then(() => (mine === visit ? on(e) : undefined)).catch((err) => console.error(err)); };
  events.addEventListener("over", () => { events?.close(); q = q.then(() => { if (mine === visit) ended(); }); });
}
addEventListener("pagehide", () => { if (visit && !over) navigator.sendBeacon(`/api/visit/${visit}/leave`); });
function ended() { over = true; for (const b of document.querySelectorAll<HTMLButtonElement>("[data-needs-visit]")) b.remove(); }

// ---- What do you do?
function count() { const n = $<HTMLTextAreaElement>("pitch").value.trim().split(/\s+/).filter(Boolean).length, max = status.limits.pitchWords; $("pitch-count").textContent = n ? `${n} of ${max} words${n > max ? ". He’ll only hear the first " + max : ""}` : `${max} words at most`; $("pitch-count").classList.toggle("over", n > max); }
$("pitch").addEventListener("input", count);
for (const id of ["pitch", "need"]) $(id).addEventListener("keydown", (e) => { if ((e as KeyboardEvent).key === "Enter" && !(e as KeyboardEvent).shiftKey) { e.preventDefault(); $<HTMLFormElement>(`${id}-form`).requestSubmit(); } });
async function sendPitch(body: { text: string } | Blob) {
  clearTrouble(); const b = $<HTMLButtonElement>("pitch-send"); b.disabled = true;
  try {
    tellings.push({ asset: "", copiedAt: "", words: body instanceof Blob ? "" : body.text, notes: [], nothing: [], voicemail: "", verdict: null, fresh: mode === "fresh", phrases: [], missed: null });
    const path = mode === "first" ? "pitch" : mode;
    if (mode !== "first") { $("result").hidden = true; $("destroyed").textContent = ""; waiting(); }
    await ask(`/${visit}/${path}`, body, body instanceof Blob ? body.type : undefined);
    if (mode === "first" && !needSent) { at("need"); $("need").focus({ preventScroll: true }); }
  } catch (e) { tellings.pop(); at("pitch"); trouble(e, $("pitch")); } finally { b.disabled = false; }
}
$("pitch-form").addEventListener("submit", (e) => { e.preventDefault(); const text = $<HTMLTextAreaElement>("pitch").value.trim(); said.pitch = text; void sendPitch({ text }); });

// ---- Speaking
let recorder: MediaRecorder | null = null;
$("mic-button").addEventListener("click", async () => {
  const b = $<HTMLButtonElement>("mic-button"); if (recorder) return recorder.stop(); clearTrouble();
  let stream: MediaStream; try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); } catch { return trouble(new Error("Your browser didn’t give us the microphone. You can type it instead."), $("mic")); }
  const type = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"].find((t) => MediaRecorder.isTypeSupported(t)), parts: Blob[] = [];
  recorder = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 48_000 } : {}); recorder.ondataavailable = (e) => parts.push(e.data);
  const stop = setTimeout(() => recorder?.stop(), 10_000);
  recorder.onstop = () => { clearTimeout(stop); for (const t of stream.getTracks()) t.stop(); recorder = null; b.classList.remove("on"); b.textContent = "Speak for 10 seconds"; const blob = new Blob(parts, { type: type ?? "audio/webm" }); if (blob.size > 2000) void sendPitch(blob); else trouble(new Error("That was too short to hear. Try again."), $("mic")); };
  recorder.start(); b.classList.add("on"); b.textContent = "Go on, he’s listening. Tap when you’re done";
});

// ---- Who needs you?
$("need-form").addEventListener("submit", async (e) => {
  e.preventDefault(); clearTrouble(); const someone = $<HTMLTextAreaElement>("need").value.trim(); said.need = someone;
  try { await ask(`/${visit}/need`, { someone }); needSent = true; if (!now().asset || !people.length) waiting(); } catch (err) { trouble(err, $("need")); }
});
function waiting() {
  tell(""); at("wait"); clearInterval(ticking); const from = performance.now();
  const h = $("wait-title"), p = $("wait-text"); $("clock").hidden = false;
  h.textContent = mode === "again" ? "Fetching a new Linda" : "Fetching a Gary who has never met you"; p.textContent = mode === "again" ? "Same Gary. He’s heard you once already." : mode === "fresh" ? "The last Gary’s computer is being destroyed. This one has an empty notebook." : "His computer is on its way. So is Linda’s.";
  if (mode === "first" && arrived) return here();
  ticking = window.setInterval(() => { $("clock").textContent = `${((performance.now() - from) / 1000).toFixed(1)} s`; }, 100);
}

/** Some Garys are copied a little early, so nobody has to wait. The page says which kind this one is. */
function made(a: { tookMs: number; waitedMs: number }) {
  const s = Math.round(a.waitedMs / 1000), m = Math.round(s / 60);
  return a.waitedMs ? `His computer was copied ${s < 90 ? `${s} second${s === 1 ? "" : "s"}` : `${m} minutes`} before you came. Nobody else has met him.` : `His computer was copied in ${(a.tookMs / 1000).toFixed(1)} seconds.`;
}
/** He's arrived, and Linda is getting her five people. */
function here() {
  clearInterval(ticking); if (!arrived) return; $("clock").hidden = true; $("wait-title").textContent = "Gary’s here";
  $("wait-text").textContent = `${mode === "first" ? `${made(arrived)} ` : ""}Linda’s getting her list of five people. Then he’ll listen.`;
}

// ---- What the computers say
async function on(e: VisitEvent): Promise<void> {
  switch (e.type) {
    case "queued": tell(e.ahead === 1 ? "You’re next." : `${e.ahead - 1} people are ahead of you.`); return;
    case "fetching": tell(""); return;
    case "arrived": {
      const again = arrived?.asset === e.asset; arrived = { asset: e.asset, copiedAt: e.copiedAt, tookMs: e.tookMs, waitedMs: e.waitedMs };
      if ($("visit").dataset.at === "wait") here(); else if (!again) tell("Gary’s here."); if (again) return;
      desk.reset(`ASSET ${e.asset}`, `COPIED ${clock(e.copiedAt)}`);
      $("visit-caption").textContent = "A drawing of his screen, from what his computer reports.";
      void desk.live(`/api/visit/${visit}/screen/gary`).then((ok) => { if (ok) $("visit-caption").textContent = "Live from his computer."; });
      return;
    }
    case "sealed": people = e.people; if (arrived) Object.assign(now(), { asset: arrived.asset, copiedAt: arrived.copiedAt }); return;
    case "heard": clearInterval(ticking); $("heard").replaceChildren(); now().words = e.words.map((w) => w.text).join(" "); $("listen-title").textContent = "He’s listening"; at("listen"); tell(e.cut ? "That was a bit long, so he only hears the start." : ""); return;
    case "phrase": { now().phrases[e.index] = e.text; const li = make("li", `“${e.text}”`); li.append(make("small", "…")); li.dataset.n = String(e.index); $("heard").append(li); return; }
    case "wrote": now().notes.push(e.note); outcome(e.note.phrase, e.note.kind === "got" ? "wrote it down" : `didn’t follow “${e.note.words}”`); void desk.write(e.note.kind === "got" ? e.note.text : `${e.note.words} ???`); return;
    case "nothing": now().nothing.push($("heard").querySelector(`[data-n="${e.phrase}"]`)?.firstChild?.textContent ?? ""); outcome(e.phrase, "wrote nothing", true); return;
    case "bored": tell("He’s looking at lawnmowers."); desk.mowers(); return;
    case "thinking": tell(""); $("heard").append(make("li", "He’s working out what to tell Linda.", "next")); return;
    case "ringing": await ring(); return;
    case "voicemail": now().missed = e.missed; await call(e.text, e.audio); return;
    case "choice": await wait(calm ? 0 : 650); board?.pin(e.sent); return;
    case "result": now().verdict = e.verdict; people = e.people; await wait(calm ? 0 : 500); result(e.yours); return;
    case "next-ready": nextGary = { asset: e.asset, copiedAt: e.copiedAt }; if (now().verdict) actions(); return;
    case "destroyed": if (e.who === "gary") $("destroyed").textContent = `ASSET ${e.asset}. Copied ${clock(e.copiedAt)}. Destroyed ${clock(e.destroyedAt)}.`; return;
    // No Gary anywhere can think, so fetching another would only waste a computer. The game needs none.
    case "problem": if (e.why === "mind") { home(); off(e.message); return; } clearInterval(ticking); events?.close(); { const why = e.message; await start(true); if (visit) trouble(new Error(why), $("pitch")); } return;
  }
}
function outcome(phrase: number, text: string, none = false) { const li = $("heard").querySelector<HTMLElement>(`[data-n="${phrase}"]`); if (!li) return; const s = li.querySelector("small")!; s.textContent = s.textContent === "…" ? text[0]!.toUpperCase() + text.slice(1) : `${s.textContent}, ${text}`; li.classList.toggle("none", none); }

/**
 * One player for the whole visit. Phones only let a page make sound if the player was first started by a tap,
 * so a tap on any button starts it with a moment of silence, and it's ready when he rings.
 */
const player = new Audio(); let woken = false;
const SILENCE = "data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAAAA==";
addEventListener("click", () => { if (woken || !status.voice) return; woken = true; player.src = SILENCE; player.play().catch(() => { woken = false; }); }, true);
/** Starts it, and answers how long it lasts in milliseconds, or 0 if the browser wouldn't play it. */
async function play(src: string): Promise<number> {
  player.src = src;
  try { await player.play(); return Number.isFinite(player.duration) ? player.duration * 1000 : 0; } catch { return 0; }
}

/** A sound made here, so there's nothing to fetch: each part is so many seconds of these notes together, or of nothing. */
function tone(...parts: Array<[seconds: number, ...hz: number[]]>): string {
  const rate = 8000, sound = parts.flatMap(([secs, ...hz]) => { const n = Math.round(secs * rate); return Array.from({ length: n }, (_, i) => 128 + Math.round(hz.reduce((sum, f) => sum + Math.sin((2 * Math.PI * f * i) / rate), 0) * (20 / (hz.length || 1)) * Math.min(1, i / 80, (n - i) / 80))); });
  const wav = new Uint8Array(44 + sound.length), v = new DataView(wav.buffer), put = (at: number, s: string) => { for (let i = 0; i < s.length; i++) wav[at + i] = s.charCodeAt(i); };
  put(0, "RIFF"); v.setUint32(4, 36 + sound.length, true); put(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); put(36, "data"); v.setUint32(40, sound.length, true); wav.set(sound, 44);
  let s = ""; for (const b of wav) s += String.fromCharCode(b); return `data:audio/wav;base64,${btoa(s)}`;
}
/** A British phone ringing, and the beep before you leave a message. */
const RINGING = tone([0.4, 400, 450], [0.2], [0.4, 400, 450], [1]), BEEP = tone([0.3, 1000], [0.2]);
let rangAt = 0;
function hush() { player.loop = false; player.pause(); rangAt = 0; }
const quiet = $<HTMLButtonElement>("sound");
function sound(off: boolean) { player.muted = off; quiet.textContent = off ? "Turn the sound on" : "Turn the sound off"; try { localStorage.setItem("gary-quiet", off ? "1" : ""); } catch { /* private window */ } }
quiet.addEventListener("click", () => sound(!player.muted));
try { sound(localStorage.getItem("gary-quiet") === "1"); } catch { sound(false); }

/** He's picked up the phone. It rings until the message is ready to play. */
async function ring() {
  $("result").hidden = true; $("board").replaceChildren(); $("slip").textContent = ""; $("call-title").textContent = "He’s ringing Linda";
  await wait(calm ? 0 : 500); $("heard").querySelector(".next")?.remove(); $("listen-title").textContent = "What he heard"; at("call");
  if (status.voice) { player.loop = true; const at = rangAt = (await play(RINGING)) ? Date.now() : 0; setTimeout(() => { if (at && rangAt === at) hush(); }, 15_000); }
}

async function call(text: string, audio: string | null) {
  now().voicemail = text;
  // It rings twice at least, then beeps.
  if (rangAt) { await wait(Math.max(0, 1000 - (Date.now() - rangAt))); hush(); if (audio) await wait(await play(BEEP)); }
  const lasts = audio ? await play(`data:audio/mpeg;base64,${audio}`) : 0, words = text.split(" ");
  // The words appear as he says them. If the sound didn't start, they go at reading speed.
  if (calm) $("slip").textContent = text; else for (const w of words) { $("slip").textContent += `${w} `; await wait(lasts ? Math.min(600, lasts / words.length) : 130); }
  $("call-title").textContent = "Linda has five people. Who does she send?"; board = new Board($("board"), people);
  await wait(calm ? 0 : 600);
}

// ---- The result
const someone = (id: string | null) => people.find((p) => p.id === id)?.someone ?? "";
function headline(v: Verdict, yours: string) { return v.right === 5 ? "Linda sent you the right person, every time." : v.sent === yours ? `Linda sent you the right person ${v.right} times out of 5.` : v.sent === null ? "Linda couldn’t tell who to send you." : `Linda sent you someone ${someone(v.sent).replace(/[.!]+$/, "")}.`; }
function notebook(title: string, notes: Note[]) { const b = make("div", "", "book"), p = make("p"); for (const n of notes) p.append(n.kind === "got" ? n.text : `${n.words} ???`, make("br")); b.append(make("h3", title), p); return b; }

/** "Right. So." isn't something he missed. */
const FILLER = new Set("right well okay yeah like just really actually basically hello thanks people that this with they them their there these those have from your when what even some more very then also been were will would could about into than only".split(" "));
function result(yours: string) {
  const t = now(), v = t.verdict!, box = $("result"); box.replaceChildren(); box.hidden = false;
  for (const id of [...people.map((p) => p.id), null]) board?.count(id ?? "nobody", v.choices.filter((c) => c.sent === id).length);
  board?.mark(yours, "yours", "Yours"); $("call-title").textContent = headline(v, yours);
  const a = make("div", "", "after"), left = make("div"), side = make("div");
  left.append(make("h3", `“${v.line}”`), make("p", v.sent === yours ? "That’s Linda, on why." : `That’s Linda. She thought it over five times and picked yours ${v.right === 0 ? "in none of them" : v.right === 1 ? "in one of them" : "in two of them"}.`));
  if (v.sent && v.sent !== yours) {
    const take = make("button", "Actually, I could help them too", "quiet"); take.type = "button";
    take.onclick = () => { const n = v.choices.filter((c) => c.sent === yours || c.sent === v.sent).length; take.replaceWith(make("p", `Fair enough. Counting both, that’s ${n} out of 5.`)); }; left.append(take);
  }
  const lost = t.notes.flatMap((n) => (n.kind === "lost" ? [n.words] : []));
  side.append(make("p", "What didn’t reach her", "label"));
  if (lost.length) side.append(make("p", `He didn’t know these words: ${lost.join(", ")}.`));
  // He checked each thing you said against what he told her. If he couldn't, go by the words: used later means not lost.
  const kept = t.notes.map((n) => (n.kind === "got" ? n.text.toLowerCase() : "")).join(" ");
  const quoted = (i: number) => `“${t.phrases[i]!.replace(/[.,;:]$/, "")}”`, muddled = new Set(t.notes.flatMap((n) => (n.kind === "lost" ? [n.phrase] : [])));
  const gone = t.missed ? t.missed.filter((i) => t.phrases[i] && !muddled.has(i)).map(quoted) : t.nothing.filter((q) => { const ws = (q.toLowerCase().match(/[a-z']{4,}/g) ?? []).filter((w) => !FILLER.has(w)); return ws.length > 0 && ws.filter((w) => kept.includes(w.slice(0, 5))).length < ws.length / 2; }).map((q) => q.replace(/[.,;:]”$/, "”"));
  if (gone.length) side.append(make("p", `He didn’t pass on ${gone.length > 1 ? `${gone.slice(0, -1).join(", ")} or ${gone.at(-1)}` : gone[0]}.`));
  if (!lost.length && !gone.length) side.append(make("p", `Nothing that he noticed${v.right > 2 ? "" : ", and it still didn’t tell her who needs you"}. Read his notebook below. Is it what you meant?`));
  a.append(left, side); box.append(a, make("div", "", "actions"), make("div", "", "result-books"));
  if (tellings.filter((x) => x.verdict).length > 1) box.append(compare(yours));
  actions();
}
function compare(yours: string) {
  const two = tellings.filter((x) => x.verdict).slice(-2), d = make("div", "", "twice");
  for (const [i, t] of two.entries()) { const c = make("div"); c.append(make("h3", `${i ? "This time" : "Last time"}: ${t.verdict!.right} out of 5`), make("p", `You said: “${t.words}”`), make("p", t.voicemail, "hand")); if (i && !t.fresh) c.append(make("p", "He’d already heard you once, so this one doesn’t count as a first hearing.")); d.append(c); }
  return d;
}
function actions() {
  const row = document.querySelector<HTMLElement>("#result .actions"), books = document.querySelector<HTMLElement>("#result .result-books"); if (!row || !books) return;
  const button = (text: string, cls: string, go: () => void, needs = true) => { const b = make("button", text, cls); b.type = "button"; b.onclick = go; if (needs) b.dataset.needsVisit = ""; return b; };
  const r = make("div", "", "row"), t = now();
  const more = (m: "again" | "fresh") => { mode = m; if (m === "fresh") { usedFresh = true; nextGary = null; } $<HTMLTextAreaElement>("pitch").value = t.words; count(); at("pitch"); $("pitch").focus({ preventScroll: true }); tell(m === "fresh" ? "This Gary has never heard you. Say it a better way." : "Same Gary. He remembers you."); };
  if (nextGary && !usedFresh && !over) r.append(button("Get a Gary who’s never met you", "go", () => more("fresh")));
  else r.append(button(usedFresh || over ? "Start again with a new Gary" : "The next Gary is on his way…", "go", () => (usedFresh || over ? void start(true) : undefined), !(usedFresh || over)));
  if (tellings.length === 1 || (tellings.length === 2 && t.fresh)) r.append(button("Tell this one again", "quiet", () => more("again")));
  r.append(button("Save a picture of this", "quiet", () => void picture($("call-title").textContent!, t.voicemail, t.asset, t.verdict!.right), false));
  if (status.office) r.append(button("Your takes", "quiet", home, false));
  row.replaceChildren(r);
  const pair = make("div", "", "books"), before = tellings.at(-2); if (t.fresh && before) pair.append(notebook(`The last Gary, asset ${before.asset}, destroyed`, before.notes)); pair.append(notebook(`This Gary, asset ${t.asset}`, t.notes)); if (nextGary) pair.append(notebook(`The next Gary, asset ${nextGary.asset}`, [])); books.replaceChildren(pair);
}

/** Back to the front, leaving the computers behind. */
function home() { hush(); clearInterval(ticking); events?.close(); if (visit) void ask(`/${visit}/leave`).catch(() => {}); visit = ""; $("visit").hidden = true; $("front").hidden = false; if (status.office) { void showOffice(); $("mine").scrollIntoView(); } else scrollTo(0, 0); }
/** Said on the front page, so nobody works on a sentence he can't hear. */
function off(why = "Gary can’t think straight today. That’s our fault, not yours.") { $("front-problem").textContent = `${why} You can still be Linda: her five people are further down this page.`; $("front-problem").hidden = false; }

// ---- The front page
$("start").addEventListener("click", () => void start());
for (const m of document.querySelectorAll<HTMLElement>(".monitor")) tinsel(m);
void game(() => void start());
void (async () => {
  const run = (await (await fetch("/hero.json")).json()) as { asset: string; copied: string; caption: string; lines: string[] };
  for (;;) {
    hero.reset(run.asset, run.copied); $("hero-caption").textContent = run.caption; await wait(900);
    for (const l of run.lines) { await hero.write(l); await wait(700); }
    if (calm) return; await wait(700); hero.mowers(); await wait(5200);
    while ($("front").hidden || document.hidden) await wait(1000);
  }
})();
void (async () => {
  try { status = { ...status, ...((await (await fetch("/api/status")).json()) as Partial<Status>) }; } catch { /* the front page and the game still work */ }
  const days = status.days ?? []; $("original").hidden = !days.length;
  $("diary").replaceChildren(...days.map((d) => { const li = make("li"), t = make("time", new Date(`${d.date}T12:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })) as HTMLTimeElement; t.dateTime = d.date; li.append(t, d.diary); return li; }));
  const o = status.once; if (o) {
    $("once").hidden = false; $("original-title").textContent = "One Gary isn’t a copy. He’s been told once.";
    $("life").textContent = "He has his own computer, and nobody can ring it. It woke him every morning to do his rounds and read about mowers, until the day somebody told him what they do."; $("life-yours").textContent = "Your Gary starts from the morning before that, so he still has no idea who anyone is.";
    $("once-when").textContent = `On ${new Date(o.at).toLocaleDateString("en-GB", { day: "numeric", month: "long" })} he heard: “${o.words}” Then he rang Linda.`; $("once-slip").textContent = o.voicemail;
    $("once-sent").textContent = o.right > 2 ? `She sent someone ${o.need}. The right person, ${o.right} times out of 5.` : o.sent ? `She sent someone ${o.sent}. The right person was someone ${o.need}, and she picked them ${o.right} out of 5.` : `She couldn’t tell who to send. It was someone ${o.need}.`;
  }
  if (status.off) off();
  void (status.office ? showOffice() : showPublished()).catch((e) => console.error(e));
  quiet.hidden = !status.voice; $("mic").hidden = !(status.voice && "MediaRecorder" in window && navigator.mediaDevices); count();
  // Each name opens that company's own rules in a new tab, so nobody loses their Gary by reading them.
  const who: Array<[name: string, rules: string, does: string]> = [["Fly.io", "https://fly.io/legal/privacy-policy/", " runs the computers"], ...(status.voice ? [["Deepgram", "https://deepgram.com/privacy", " turns speech into text and back"] as [string, string, string]] : []), ["Claude", "https://www.anthropic.com/legal/privacy", ", from Anthropic, reads the words"], ...(status.search === "pinecone" ? [["Pinecone", "https://www.pinecone.io/privacy/", " gets your “someone who” line as a search"] as [string, string, string]] : [])];
  for (const p of document.querySelectorAll("[data-privacy]")) {
    const said = who.flatMap(([name, rules, does], i) => { const a = make("a", name) as HTMLAnchorElement; a.href = rules; a.target = "_blank"; a.rel = "noopener"; return [i === 0 ? "" : i === who.length - 1 ? ", and " : ", ", a, does]; });
    p.replaceChildren(status.office ? "Your takes are kept on this computer. " : "We don’t save what you say. ", ...said, ". They have their own rules about keeping it, so leave out names and secrets.");
  }
})();
