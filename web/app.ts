/** The page: one visit at a time, driven by what the computers report. */
import { landed, outcome, pieces, type Strip } from "../packages/shared/strip.ts";
import type { VisitEvent } from "../packages/shared/messages.ts";
import type { Note, Person, Verdict } from "../packages/shared/types.ts";
import { Board } from "./board.ts";
import { firstCall, stopCall } from "./call.ts";
import { calm, clock, curly, Desk, make, tinsel, viewer, wait } from "./desk.ts";
import { game } from "./game.ts";
import { picture } from "./picture.ts";
import { aloud, answered, hush, mp3, mute, ring, wakeOnTap } from "./sound.ts";
import { strip } from "./strip.ts";
import { showOffice, showPublished } from "./takes.ts";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
/** Why he's being told: the first time, to answer her question, or in the words on your website. */
type Why = "first" | "answer" | "website";
interface Telling {
  why: Why;
  words: string;
  phrases: string[];
  notes: Note[];
  missed: number[] | null;
  voicemail: string;
  line: string;
  verdict: Verdict | null;
  strip: Strip | null;
}
interface Status {
  office: boolean;
  voice: boolean;
  off?: boolean;
  full?: number | null;
  search: string;
  site: string | null;
  limits: { pitchWords: number; garys: number };
  days?: Array<{ date: string; diary: string }>;
  once?: { at: string; words: string; voicemail: string; right: number; sent: string; need: string } | null;
}
let status: Status = { office: false, voice: false, search: "words", site: null, limits: { pitchWords: 35, garys: 3 } };
let visit = "",
  events: EventSource | null = null,
  people: Person[] = [],
  board: Board | null = null,
  tellings: Telling[] = [],
  why: Why = "first";
/** True when there's no visit to add to: it ran out, broke, or has had all its Garys. The next thing they say starts another. */
let over = true,
  garys = 0,
  needSent = false,
  said = { pitch: "", need: "" },
  ticking = 0,
  seen = Date.now();
let last: { text: string } | Blob = { text: "" };
let arrived: { asset: string; copiedAt: string; tookMs: number; waitedMs: number } | null = null;
/** The tags they’ve seen. The next Gary may be destroyed without ever meeting them, and that isn’t news. */
const met = new Set<string>();
const now = () => tellings.at(-1)!;
const desk = new Desk($("visit-desk"));

// ---- Judges have a link of their own. It stays after the # so it's never sent to a log.
let invite = new URLSearchParams(location.hash.slice(1)).get("k");
if (invite) history.replaceState(null, "", location.pathname);
try {
  if (invite) sessionStorage.setItem("invite", invite);
  else invite = sessionStorage.getItem("invite");
} catch {
  /* cookies are off, so it lasts as long as the page */
}
// Opened in a tab that already has the page, the link only changes what’s after the #, and the browser loads nothing.
addEventListener("hashchange", () => {
  if (/[#&]k=/.test(location.hash)) location.reload();
});

class Failed extends Error {
  readonly status: number;
  readonly full: boolean;
  constructor(status: number, message: string, full = false) {
    super(message);
    this.status = status;
    this.full = full;
  }
}
/** When it's worth coming back, by the visitor's own clock. */
function later(until: number) {
  const d = new Date(Math.ceil(until / 60_000) * 60_000);
  return `Try again after ${d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}${d.toDateString() === new Date().toDateString() ? "" : " tomorrow"}.`;
}
async function ask(path: string, body?: unknown) {
  const type = body instanceof Blob ? body.type : "application/json";
  const r = await fetch(`/api/visit${path}`, {
    method: "POST",
    headers: { "content-type": type, ...(invite ? { "x-invite": invite } : {}) },
    ...(body === undefined ? {} : { body: body instanceof Blob ? body : JSON.stringify(body) }),
    // Long enough for twelve seconds of sound on a slow phone. After that, it isn't coming.
    signal: AbortSignal.timeout(45_000),
  }).catch(() => {
    throw new Failed(0, "We couldn’t reach Gary. Check your connection and try again.");
  });
  const j = (await r.json().catch(() => ({}))) as { id?: string; error?: string; until?: number };
  if (!r.ok)
    throw new Failed(
      r.status,
      (j.error ?? "Something broke. Try again.") + (j.until ? ` ${later(j.until)}` : ""),
      !!j.until,
    );
  return j;
}
function at(stage: "pitch" | "need" | "wait" | "listen" | "call") {
  $("visit").dataset.at = stage;
  for (const s of document.querySelectorAll<HTMLElement>("[data-stage]")) s.hidden = s.dataset.stage !== stage;
  $("call").hidden = stage !== "call";
  document
    .querySelector<HTMLElement>(stage === "call" ? "#call-title" : `[data-stage=${stage}] h2`)
    ?.focus({ preventScroll: true });
  if (stage === "call") {
    document.querySelector<HTMLElement>("[data-stage=listen]")!.hidden = false;
    $("call").scrollIntoView({ block: "start" });
  } else scrollTo({ top: 0, behavior: "instant" });
}
const tell = (text: string) => {
  $("status").textContent = text;
};
/** Somewhere to ring or go, when that's what someone needs. */
const HELPERS: Record<string, string> = {
  "116 123": "tel:116123",
  "988": "tel:988",
  "findahelpline.com": "https://findahelpline.com",
};
function trouble(e: unknown, where: HTMLElement) {
  clearTrouble();
  const p = make("p", "", "problem now");
  p.setAttribute("role", "alert");
  p.append(
    ...(e as Error).message.split(/(116 123|\b988\b|findahelpline\.com)/).map((t) => {
      const to = HELPERS[t];
      if (!to) return curly(t);
      const a = make("a", t) as HTMLAnchorElement;
      a.href = to;
      a.target = "_blank";
      a.rel = "noopener";
      return a;
    }),
  );
  where.after(p);
}
const clearTrouble = () => {
  for (const p of document.querySelectorAll(".problem.now")) p.remove();
};

// ---- Starting and leaving
function leave() {
  events?.close();
  if (visit && !over) void ask(`/${visit}/leave`).catch(() => {});
  over = true;
  arrived = null;
}
/** A new visit, with nothing said in it yet. */
async function open() {
  leave();
  visit = (await ask("")).id!;
  over = false;
  arrived = null;
  garys = 0;
  let q: Promise<void> = Promise.resolve();
  const mine = visit;
  const then = (work: () => unknown) => {
    q = q
      .then(async () => {
        if (mine === visit) await work();
      })
      .catch((err) => console.error(err));
  };
  let next = 0,
    heard = Date.now(),
    opened = false,
    mending = false,
    patience = 15_000;
  const listen = () => {
    const es = (events = new EventSource(`/api/visit/${mine}/events?from=${next}`));
    heard = Date.now();
    opened = false;
    es.onopen = () => {
      heard = Date.now();
      opened = true;
    };
    es.onmessage = (m) => {
      heard = Date.now();
      const n = Number(m.lastEventId);
      if (n < next) return;
      next = n + 1;
      const e = JSON.parse(m.data as string) as VisitEvent;
      then(() => on(e));
    };
    es.addEventListener("beat", () => (heard = Date.now()));
    es.addEventListener("over", () => {
      es.close();
      then(ended);
    });
    // A dropped line mends itself. If it can't, the visit is gone.
    es.onerror = () => {
      if (es.readyState === EventSource.CLOSED) then(ended);
    };
  };
  listen();
  // On bad Wi-Fi a line can die without the browser noticing. The server says something every 5 seconds, so 15 of nothing means it has.
  // Or it's so slow that the voicemail is still coming. So after that the next line gets twice as long.
  const check = setInterval(async () => {
    if (mending) return;
    if (mine !== visit || events!.readyState === EventSource.CLOSED) return clearInterval(check);
    if (Date.now() - heard < (opened ? patience : 8000)) return;
    if (opened) patience *= 2;
    mending = true;
    events!.close();
    await dropDead();
    mending = false;
    if (mine === visit && !over) listen();
  }, 3000);
}
/** A browser keeps up to six lines to a site and uses them again. They die together, so try each one, and it drops any that don't answer. */
const dropDead = () =>
  Promise.allSettled(
    Array.from({ length: 6 }, () => fetch("/icon.svg", { cache: "no-store", signal: AbortSignal.timeout(4000) })),
  );
let starting = false;
async function start(keep = false) {
  if (starting) return;
  starting = true;
  $("start").ariaBusy = "true";
  stopCall();
  hush();
  $("front-problem").hidden = true;
  try {
    await open();
  } catch (e) {
    // Their result stays where it is, so it can still be saved.
    const row = $("result").querySelector<HTMLElement>(".row");
    if ($("front").hidden && row) return trouble(e, row);
    $("front").hidden = false;
    $("visit").hidden = true;
    if ((e as Failed).full) off((e as Error).message);
    else {
      $("front-problem").textContent = curly((e as Error).message);
      $("front-problem").hidden = false;
    }
    scrollTo(0, 0);
    return;
  } finally {
    starting = false;
    $("start").ariaBusy = null;
  }
  tellings = [];
  people = [];
  needSent = false;
  if (!keep) said = { pitch: "", need: status.office ? $<HTMLInputElement>("memo-need").value.trim() : "" };
  $("front").hidden = true;
  $("visit").hidden = false;
  $("destroyed").textContent = "";
  if (!history.state) history.pushState("visit", "");
  $<HTMLTextAreaElement>("need").value = said.need;
  desk.reset("…", "on its way");
  $("visit-caption").textContent = "His computer is on its way.";
  tell("");
  prompt("first", said.pitch);
  void viewer().catch(() => {});
}
// Safari and Firefox don’t say which site a bare one came from, and the server turns those away. They do for JSON.
// Sent even if the visit looks over: on a reload Chrome hangs up the event line first. Leaving twice does no harm.
addEventListener("pagehide", () => {
  if (visit) navigator.sendBeacon(`/api/visit/${visit}/leave`, new Blob(["{}"], { type: "application/json" }));
});
/** Running out while they read or think costs nothing. In the middle of a call, somebody has to say so. */
function ended() {
  if (over) return;
  over = true;
  const s = $("visit").dataset.at;
  if (!$("visit").hidden && tellings.length && !now().verdict && s !== "pitch" && s !== "need")
    back("The line went dead. That was us, not you. Tell him again.");
}
/** Back to the words, with the reason. What they said is still there, and so are their earlier tries. */
function back(message: string) {
  clearInterval(ticking);
  hush();
  leave();
  const t = tellings.at(-1),
    sent = t && !t.verdict;
  if (sent) tellings.pop();
  // Still finding the words? Then there's nothing to tell them yet, and what they send next fetches another Gary.
  if (!sent && $("visit").dataset.at === "pitch") return;
  prompt(why, said.pitch);
  trouble(new Error(message), $("pitch"));
}
/** Someone who's typing hasn't gone away. */
function here() {
  if (over || Date.now() - seen < 30_000) return;
  seen = Date.now();
  void ask(`/${visit}/here`).catch((e: Failed) => {
    if (e.status === 404) over = true;
  });
}

/**
 * Hands over what they said. If the visit has run out, another one is started and told everything again,
 * because the next Gary hasn't met them either.
 */
async function deliver(what: "pitch" | "fresh" | "need") {
  const again = async () => {
    await open();
    await ask(`/${visit}/pitch`, last);
    if (needSent || what === "need") await ask(`/${visit}/need`, { someone: said.need });
  };
  if (over || (what === "fresh" && garys >= status.limits.garys)) return again();
  try {
    await ask(`/${visit}/${what}`, what === "need" ? { someone: said.need } : last);
  } catch (e) {
    if ((e as Failed).status !== 404) throw e;
    over = true;
    await again();
  }
}

// ---- What do you do?
const ASKS: Record<Why, [title: string, how: string]> = {
  first: ["What do you do?", "Say it like you’d say it to a stranger by the coffee machine."],
  answer: ["What do you actually do, and who for?", "One sentence. A new Gary hears this and nothing else."],
  website: [
    "How does your website say it?",
    "Read him the first line, or paste it. A new Gary hears it, and nobody else does.",
  ],
};
function prompt(w: Why, words = "") {
  why = w;
  $("pitch-title").textContent = ASKS[w][0];
  $("pitch-how").textContent = ASKS[w][1];
  $<HTMLTextAreaElement>("pitch").value = words;
  $<HTMLTextAreaElement>("pitch").placeholder = w === "website" ? "We…" : "I’m a…";
  count();
  clearTrouble();
  $("ours").hidden = w !== "first";
  at("pitch");
  $("pitch").focus({ preventScroll: true });
}
/** For anyone who'd rather watch than think of something: the made-up job from the front page, told to a real Gary. */
$("ours").addEventListener("click", () => {
  clearTrouble();
  $<HTMLTextAreaElement>("pitch").value =
    "I’m a canine hydrotherapist. Underwater treadmill mainly, post-op TPLOs and FHOs, plus weight management for the OA dogs, all on vet referral.";
  $<HTMLTextAreaElement>("need").value = "whose Labrador had its leg operated on and still won’t put it down";
  count();
  $("pitch-send").focus();
});
function count() {
  const n = $<HTMLTextAreaElement>("pitch").value.trim().split(/\s+/).filter(Boolean).length,
    max = status.limits.pitchWords;
  $("pitch-count").textContent = n
    ? `${n} of ${max} words${n > max ? ". He’ll only hear the first " + max : ""}`
    : `${max} words at most`;
  $("pitch-count").classList.toggle("over", n > max);
}
$("pitch").addEventListener("input", count);
for (const id of ["pitch", "need"]) {
  $(id).addEventListener("input", here);
  $(id).addEventListener("keydown", (e) => {
    if ((e as KeyboardEvent).key === "Enter" && !(e as KeyboardEvent).shiftKey) {
      e.preventDefault();
      $<HTMLFormElement>(`${id}-form`).requestSubmit();
    }
  });
}
async function sendPitch(body: { text: string } | Blob) {
  const b = $<HTMLButtonElement>("pitch-send");
  if (b.disabled) return;
  clearTrouble();
  last = body;
  b.disabled = true;
  tellings.push({
    why,
    words: body instanceof Blob ? "" : body.text,
    phrases: [],
    notes: [],
    missed: null,
    voicemail: "",
    line: "",
    verdict: null,
    strip: null,
  });
  try {
    if (needSent) waiting();
    await deliver(why === "first" ? "pitch" : "fresh");
    if (!needSent) {
      at("need");
      $("need").focus({ preventScroll: true });
    }
  } catch (e) {
    tellings.pop();
    clearInterval(ticking);
    at("pitch");
    trouble(e, $("pitch"));
  } finally {
    b.disabled = false;
  }
}
$("pitch-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const text = $<HTMLTextAreaElement>("pitch").value.trim();
  if (recorder && !text) return recorder.stop();
  unheard();
  said.pitch = text;
  void sendPitch({ text });
});

// ---- Speaking
let recorder: MediaRecorder | null = null,
  dropped = false;
/** They typed it instead, or went back. Whatever the microphone has isn’t sent. */
function unheard() {
  dropped = true;
  recorder?.stop();
}
/** Shows them they are being heard. Only a dead microphone counts as silent: a quiet one is sent, and Gary does his best. */
function meter(stream: MediaStream, show: (loud: number) => void) {
  try {
    const ctx = new AudioContext(),
      ear = ctx.createAnalyser(),
      buf = new Float32Array(ear.fftSize);
    ctx.createMediaStreamSource(stream).connect(ear);
    let most = 0;
    const t = setInterval(() => {
      ear.getFloatTimeDomainData(buf);
      let sum = 0;
      for (const x of buf) sum += x * x;
      const loud = Math.sqrt(sum / buf.length);
      most = Math.max(most, loud);
      show(Math.min(1, loud * 9));
    }, 80);
    return {
      silent: () => ctx.state === "running" && most < 0.0003,
      stop: () => {
        clearInterval(t);
        void ctx.close().catch(() => {});
      },
    };
  } catch {
    return { silent: () => false, stop: () => {} };
  }
}
$("mic-button").addEventListener("click", async () => {
  const b = $<HTMLButtonElement>("mic-button");
  if (recorder) return recorder.stop();
  if (b.ariaBusy) return;
  clearTrouble();
  b.ariaBusy = "true";
  dropped = false;
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch {
    return trouble(new Error("Your browser didn’t give us the microphone. You can type it instead."), $("mic"));
  } finally {
    b.ariaBusy = null;
  }
  if (dropped) {
    for (const t of stream.getTracks()) t.stop();
    return;
  }
  const type = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"].find((t) => MediaRecorder.isTypeSupported(t)),
    parts: Blob[] = [],
    loud = meter(stream, (n) => b.style.setProperty("--loud", n.toFixed(2)));
  recorder = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 48_000 } : {});
  recorder.ondataavailable = (e) => parts.push(e.data);
  const stop = setTimeout(() => recorder?.stop(), 10_000),
    warn = setTimeout(() => {
      if (recorder && loud.silent()) b.textContent = "We can’t hear you yet. Is your microphone on?";
    }, 2500);
  recorder.onstop = () => {
    clearTimeout(stop);
    clearTimeout(warn);
    const silent = loud.silent();
    loud.stop();
    for (const t of stream.getTracks()) t.stop();
    recorder = null;
    b.classList.remove("on");
    b.textContent = "Speak for 10 seconds";
    const blob = new Blob(parts, { type: type ?? "audio/webm" });
    if (dropped) return;
    if (silent)
      trouble(new Error("We didn’t hear a thing, so we didn’t send it. Check your microphone, or type it."), $("mic"));
    else if (blob.size > 2000) {
      said.pitch = "";
      void sendPitch(blob);
    } else trouble(new Error("That was too short to hear. Try again."), $("mic"));
  };
  recorder.start();
  here();
  b.classList.add("on");
  b.textContent = "Go on, he’s listening. Tap when you’re done";
});

// ---- Who needs you?
$("need-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const b = $("need-form").querySelector("button")!;
  if (b.disabled) return;
  b.disabled = true;
  clearTrouble();
  said.need = $<HTMLTextAreaElement>("need").value.trim();
  try {
    await deliver("need");
    needSent = true;
    if ($("visit").dataset.at === "need") waiting();
  } catch (err) {
    trouble(err, $("need"));
  } finally {
    b.disabled = false;
  }
});
function waiting() {
  tell("");
  at("wait");
  clearInterval(ticking);
  const from = performance.now();
  $("destroyed").textContent = "";
  $("result").hidden = true;
  $("board").replaceChildren();
  const slip = $("slip");
  slip.hidden = false;
  slip.textContent = "";
  slip.classList.remove("hers");
  $("call-title").textContent = "He’s ringing his wife";
  $("clock").hidden = false;
  $("wait-title").textContent = "Fetching a Gary who has never met you";
  $("wait-text").textContent =
    why === "first"
      ? "His computer is on its way. So is his wife’s."
      : "The last Gary’s computer is being destroyed. This one has an empty notebook.";
  if (why === "first" && arrived) return come();
  ticking = window.setInterval(() => {
    $("clock").textContent = `${((performance.now() - from) / 1000).toFixed(1)} s`;
  }, 100);
}

/** Some Garys are copied a little early, so nobody has to wait. The page says which kind this one is. */
function made(a: { tookMs: number; waitedMs: number }) {
  const s = Math.round(a.waitedMs / 1000),
    m = Math.round(s / 60);
  return a.waitedMs
    ? `His computer was copied ${s < 90 ? `${s} second${s === 1 ? "" : "s"}` : `${m} minutes`} before you came. Nobody else has met him.`
    : `His computer was copied in ${(a.tookMs / 1000).toFixed(1)} seconds.`;
}
/** He's arrived, and she's getting her five people. */
function come() {
  clearInterval(ticking);
  if (!arrived) return;
  $("clock").hidden = true;
  $("wait-title").textContent = "Gary’s here";
  $("wait-text").textContent =
    `${why === "first" ? `${made(arrived)} ` : ""}His wife’s getting her list of five people. Then he’ll listen.`;
}

// ---- What the computers say
async function on(e: VisitEvent): Promise<void> {
  switch (e.type) {
    case "queued":
      tell(
        e.ahead === 1
          ? "You’re next."
          : e.ahead === 2
            ? "One person is ahead of you."
            : `${e.ahead - 1} people are ahead of you.`,
      );
      return;
    case "fetching":
      tell("");
      return;
    case "arrived": {
      garys++;
      met.add(e.asset);
      arrived = { asset: e.asset, copiedAt: e.copiedAt, tookMs: e.tookMs, waitedMs: e.waitedMs };
      if ($("visit").dataset.at === "wait") come();
      else tell("Gary’s here.");
      desk.reset(`ASSET ${e.asset}`, `COPIED ${clock(e.copiedAt)}`);
      const drawn = () => {
        $("visit-caption").textContent = "A drawing of his screen, from what his computer reports.";
      };
      drawn();
      void desk.live(`/api/visit/${visit}/screen/gary`, drawn).then((ok) => {
        if (ok) $("visit-caption").textContent = "Live from his computer.";
      });
      return;
    }
    case "sealed":
      people = e.people;
      return;
    case "heard":
      clearInterval(ticking);
      $("heard").replaceChildren();
      now().words = e.words.map((w) => w.text).join(" ");
      said.pitch ||= now().words;
      $("listen-title").textContent = "He’s listening";
      at("listen");
      tell(e.cut ? "That was a bit long, so he only hears the start." : "");
      return;
    case "phrase": {
      now().phrases[e.index] = e.text;
      const li = make("li", `“${e.text}”`);
      li.append(make("small", "…"));
      li.dataset.n = String(e.index);
      $("heard").append(li);
      return;
    }
    case "wrote":
      now().notes.push(e.note);
      jotted(
        e.note.phrase,
        e.note.kind === "got" ? "wrote it down" : `didn’t follow “${e.note.words.split(", ").join("” or “")}”`,
      );
      void desk.write(e.note.kind === "got" ? e.note.text : `${e.note.words} ???`);
      return;
    case "nothing":
      jotted(e.phrase, "wrote nothing", true);
      return;
    case "bored":
      tell("He’s looking at lawnmowers.");
      desk.mowers();
      return;
    case "thinking":
      tell("");
      $("heard").append(make("li", "He’s working out what to tell his wife.", "next"));
      return;
    case "ringing":
      await rings();
      return;
    case "voicemail":
      now().missed = e.missed;
      await call(e.text, e.audio);
      return;
    case "choice":
      await wait(calm ? 0 : 650);
      board?.pin(e.sent);
      return;
    case "said":
      now().line = e.line;
      await ringsBack(e.line, e.audio);
      return;
    case "result":
      now().verdict = e.verdict;
      people = e.people;
      await result(e.yours);
      return;
    case "next-ready":
      return;
    case "destroyed":
      if (e.who === "gary" && !met.has(e.asset)) return;
      gone(e.who, clock(e.destroyedAt));
      if (e.who === "gary")
        $("destroyed").textContent =
          `ASSET ${e.asset}. Copied ${clock(e.copiedAt)}. Destroyed ${clock(e.destroyedAt)}.`;
      return;
    // No Gary anywhere can think, so fetching another would only waste a computer. The game needs none.
    case "problem":
      if (e.why === "mind") {
        home();
        off(e.message);
        return;
      }
      back(e.message);
      return;
  }
}
function jotted(phrase: number, text: string, none = false) {
  const li = $("heard").querySelector<HTMLElement>(`[data-n="${phrase}"]`);
  if (!li) return;
  const s = li.querySelector("small")!;
  s.textContent = s.textContent === "…" ? text[0]!.toUpperCase() + text.slice(1) : `${s.textContent}, ${text}`;
  li.classList.toggle("none", none);
}

/** He's picked up the phone. It rings until the message is ready to play. */
async function rings() {
  await wait(calm ? 0 : 500);
  $("heard").querySelector(".next")?.remove();
  $("listen-title").textContent = "What he heard";
  at("call");
  if (status.voice) await ring();
}
async function call(text: string, audio: string | null) {
  now().voicemail = text;
  await answered(!!audio);
  await aloud($("slip"), text, mp3(audio));
  $("call-title").textContent = "She knows five people. Who does she send you?";
  board = new Board($("board"), people);
  $("board").prepend(make("p", "She picks five times. Each pin is one pick.", "picks"));
  // There was nothing down there to scroll to until now.
  $("board").scrollIntoView({ block: "nearest" });
  await wait(calm ? 0 : 600);
}
/** She says who she'd send and why, before anyone sees whether she's right. */
async function ringsBack(line: string, audio: string | null) {
  await wait(calm ? 0 : 500);
  $("call-title").textContent = "She’s ringing him back";
  const slip = $("slip");
  slip.textContent = "";
  slip.classList.add("hers");
  $("call").scrollIntoView({ block: "start" });
  await aloud(slip, line, mp3(audio));
}

// ---- The result
const someone = (id: string | null) => people.find((p) => p.id === id)?.someone ?? "";
const NTH = ["First try", "Second try", "Third try"],
  nameOf = (t: Telling, i: number) =>
    t.why === "website" ? "The way your website says it" : (NTH[i] ?? `Try ${i + 1}`);
const strips = () => tellings.flatMap((t, i) => (t.strip ? [{ strip: t.strip, name: nameOf(t, i) }] : []));
async function result(yours: string) {
  const t = now(),
    v = t.verdict!,
    s = (t.strip = {
      said: pieces(t.phrases, t.notes, t.missed),
      told: t.voicemail,
      sent: someone(v.sent),
      meant: someone(yours),
      right: v.right,
      line: t.line,
    });
  for (const id of [...people.map((p) => p.id), null])
    board?.count(id ?? "nobody", v.choices.filter((c) => c.sent === id).length);
  // First the card that was yours, on her board. Then what it came to.
  board?.mark(yours, "yours", "Yours");
  $("call-title").textContent = outcome(s);
  await wait(calm ? 0 : 1500);
  const all = strips(),
    box = $("result"),
    lost = all.some((x) => x.strip.said.some((p) => p.lost));
  $("slip").hidden = true;
  box.replaceChildren(
    ...all.map((x) => strip(x.strip, all.length > 1 ? x.name : "")),
    ...(lost ? [make("p", "Crossed-out parts didn’t get through to her, as near as we can tell.", "small key")] : []),
    actions(s, v, yours),
  );
  box.hidden = false;
  $("call").scrollIntoView({ block: "start" });
}
function actions(s: Strip, v: Verdict, yours: string) {
  const box = make("div", "", "actions"),
    row = make("div", "", "row"),
    end = make(
      "p",
      "His wife’s computer is being destroyed. Gary’s goes when you do, and his notebook with it.",
      "small",
    ),
    won = landed(s),
    site = tellings.some((t) => t.why === "website");
  const button = (text: string, cls: string, go: () => void) => {
    const b = make("button", text, cls);
    b.type = "button";
    b.onclick = go;
    row.append(b);
    return b;
  };
  const next = (w: Why) => {
    desk.reset("NEXT", "nobody has met him");
    $("visit-caption").textContent = "The next Gary’s notebook. There’s nothing in it.";
    $("destroyed").textContent = "";
    tell("");
    said.pitch = "";
    prompt(w);
  };
  const all = strips(),
    before = all.at(-2)?.strip,
    changed = !!before && before.right !== s.right,
    share = (cls: string) =>
      button(
        matchMedia("(pointer: coarse)").matches ? "Share this" : "Save this as a picture",
        cls,
        () =>
          void picture(
            beaten ? "I explain my job better than my website does." : changed ? SAME : outcome(s),
            all.slice(-2),
            status.site ?? location.origin,
          ),
      );
  // Their own words worked and their website's didn't. There's nothing to fix here, only somebody to show.
  const beaten = !won && now().why === "website" && all.some((x) => landed(x.strip));
  let note = "";
  if (beaten) {
    share("go");
    button("Tell a new Gary something else", "quiet", () => void start());
  } else if (!won) {
    button(s.sent ? "Say it plainer" : "Answer her", "go", () => next("answer"));
    note =
      last instanceof Blob
        ? "That might be Gary, not you. If he misheard you, type it this time."
        : "That might be Gary, not you. Another Gary might follow it.";
  } else if (!site) {
    button("Now say it the way your website does", "go", () => next("website"));
    note = status.office
      ? "A new Gary hears the first line of it."
      : "A new Gary hears the first line of it. Nobody else does, and we don’t keep it.";
  } else button("Tell a new Gary something else", "go", () => void start());
  if (changed) note = SAME;
  if (!beaten) share("quiet");
  if (won && !site) button("Tell a new Gary something else", "quiet", () => void start());
  if (s.sent && s.sent !== s.meant) {
    const b = button("I could help them too", "quiet", () => {
      const n = v.choices.filter((c) => c.sent === yours || c.sent === v.sent).length;
      b.replaceWith(make("span", `Fair enough. Counting both, that’s ${n} out of 5.`));
    });
  }
  if (status.office) button("Your takes", "quiet", home);
  else {
    const a = make("a", "Back to the front page", "quiet") as HTMLAnchorElement;
    a.href = "/";
    row.append(a);
  }
  end.id = "end";
  box.append(...(note ? [make("p", note, "note")] : []), row, end);
  return box;
}
const SAME = "Same business. Only the words changed.";
/** Hers is destroyed as soon as she's decided. His goes when they leave, or tell somebody new, or say nothing for a few minutes. */
function gone(who: "gary" | "linda", at: string) {
  if (who === "gary" && $("visit").dataset.at === "wait")
    $("wait-text").textContent = `The last Gary’s computer was destroyed at ${at}. This one has an empty notebook.`;
  const end = document.getElementById("end");
  if (end)
    end.textContent =
      who === "gary"
        ? `Gary’s computer was destroyed at ${at}, and his notebook with it.`
        : `His wife’s computer was destroyed at ${at}. Gary’s goes when you do, and his notebook with it.`;
}

/** Back to the front, leaving the computers behind. */
function home() {
  hush();
  unheard();
  clearInterval(ticking);
  leave();
  visit = "";
  $("visit").hidden = true;
  $("front").hidden = false;
  if (status.office) {
    void showOffice();
    $("mine").scrollIntoView();
  } else scrollTo(0, 0);
}
/** A visit is one step on from the front page, so Back goes there. The skip link is a step too, and stays in the visit. */
addEventListener("popstate", () => {
  if (!$("visit").hidden && !history.state && location.hash !== "#main") home();
});
/** Said on the front page, so nobody works on a sentence he can't hear. */
function off(why = "Gary can’t think straight today. That’s our fault, not yours.") {
  $("front-problem").textContent = curly(
    `${why} You can still be his wife: her five people are further down this page.`,
  );
  $("front-problem").hidden = false;
}

// ---- The front page
$("start").addEventListener("click", () => void start());
tinsel($("visit-monitor"));
tinsel($("machine"));
mute($<HTMLButtonElement>("sound"));
wakeOnTap(() => status.voice);
firstCall(() => void start());
game(() => void start()).catch(() => {
  $("play").hidden = true;
});
// On a slow line the page is readable before it works. A tap in that gap was kept, and it counts.
const before = globalThis as unknown as { early?: EventListener; tapped?: HTMLButtonElement };
if (before.early) removeEventListener("click", before.early);
if (before.tapped) {
  before.tapped.ariaBusy = null;
  before.tapped.click();
}
void (async () => {
  try {
    status = { ...status, ...((await (await fetch("/api/status")).json()) as Partial<Status>) };
  } catch {
    /* the front page and the game still work */
  }
  const [day] = status.days ?? [];
  $("original").hidden = !day;
  if (day) {
    const t = make(
      "time",
      new Date(`${day.date}T12:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }),
    ) as HTMLTimeElement;
    t.dateTime = day.date;
    $("diary").replaceChildren(t, day.diary);
  }
  const o = status.once;
  if (o) {
    $("once").hidden = false;
    $("life").textContent =
      "He woke once a morning, wrote this, and went back to sleep, until the day somebody told him what they do. Your Gary starts from the morning before that.";
    $("once-when").textContent =
      `On ${new Date(o.at).toLocaleDateString("en-GB", { day: "numeric", month: "long" })} the one Gary who isn’t a copy heard: “${o.words}” Then he rang his wife.`;
    $("once-slip").textContent = o.voicemail;
    $("once-sent").textContent =
      o.right > 2
        ? `She sent someone ${o.need}. The right person, ${o.right} times out of 5.`
        : o.sent
          ? `She sent someone ${o.sent}. The right person was someone ${o.need}, and she picked them ${o.right} out of 5.`
          : `She couldn’t tell who to send. It was someone ${o.need}.`;
  }
  if (status.off) off();
  // Someone with a private link still gets in.
  else if (status.full && !status.office && !invite)
    off(`Gary’s met as many people as he can for now. ${later(status.full)}`);
  void (status.office ? showOffice() : showPublished()).catch((e) => console.error(e));
  $("sound").hidden = !status.voice;
  $("mic").hidden = !(status.voice && "MediaRecorder" in window && navigator.mediaDevices);
  count();
  // Each name opens that company's own rules in a new tab, so nobody loses their Gary by reading them.
  const who: Array<[name: string, rules: string, does: string]> = [
    ["Fly.io", "https://fly.io/legal/privacy-policy/", " runs the computers"],
    ...(status.voice
      ? [["Deepgram", "https://deepgram.com/privacy", " turns speech into text and back"] as [string, string, string]]
      : []),
    [
      "Claude",
      "https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data",
      ", from Anthropic, reads the words",
    ],
    ...(status.search === "pinecone"
      ? [
          [
            "Pinecone",
            "https://www.pinecone.io/legal/data-processing-addendum/",
            " gets your “someone who” line as a search",
          ] as [string, string, string],
        ]
      : []),
  ];
  for (const p of document.querySelectorAll("[data-privacy]")) {
    const said = who.flatMap(([name, rules, does], i) => {
      const a = make("a", name) as HTMLAnchorElement;
      a.href = rules;
      a.target = "_blank";
      a.rel = "noopener";
      return [i === 0 ? "" : i === who.length - 1 ? ", and " : ", ", a, does];
    });
    p.replaceChildren(
      status.office ? "Your takes are kept on this computer. " : "We don’t save what you say. ",
      ...said,
      ". They have their own rules about keeping it, so leave out names and secrets.",
    );
  }
})();
