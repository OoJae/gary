/** The listening test: hear a stranger once, then leave a voicemail about them. Six times. */
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
type Step = "agree" | "check" | "hear" | "tell" | "done" | "gone";
/** Kept in this tab, so a reload carries on from the same place. */
interface Going {
  code: string;
  sounds: string[];
  n: number;
  plays: number;
  heard: boolean;
  typing: boolean;
  checked: boolean;
}
let going: Going | null = null;
const keep = () => {
  try {
    if (going) sessionStorage.setItem("listening", JSON.stringify(going));
    else sessionStorage.removeItem("listening");
  } catch {
    /* private window */
  }
};

// The link carries its key after the #, so it's never sent to a log.
let key = new URLSearchParams(location.hash.slice(1)).get("k") ?? "";
try {
  if (key) {
    sessionStorage.setItem("listen-key", key);
    history.replaceState(null, "", location.pathname);
  } else key = sessionStorage.getItem("listen-key") ?? "";
} catch {
  /* private window */
}
// Opened in a tab that already has the page, the link only changes what’s after the #, and the browser loads nothing.
addEventListener("hashchange", () => {
  if (/[#&]k=/.test(location.hash)) location.reload();
});

async function ask<T>(path: string, body: unknown, headers: Record<string, string> = {}): Promise<T> {
  const r = await fetch(`/api/listen${path}`, {
    method: "POST",
    headers: { "content-type": body instanceof Blob ? body.type : "application/json", "x-invite": key, ...headers },
    body: body instanceof Blob ? body : JSON.stringify(body),
  }).catch(() => {
    throw new Error("The connection dropped. Try that again.");
  });
  const j = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw new Error(j.error ?? "Something broke. Try again.");
  return j;
}
function at(step: Step) {
  $("problem").hidden = true;
  for (const s of document.querySelectorAll<HTMLElement>("[data-step]")) s.hidden = s.dataset.step !== step;
  for (const w of document.querySelectorAll("[data-which]"))
    w.textContent = going ? `Person ${Math.min(going.n + 1, going.sounds.length)} of ${going.sounds.length}` : "";
  // Their code is on every page from the moment they agree, because they can stop at any of them.
  $("yours").hidden = step === "gone";
  $("yours-code").hidden = !going || step === "done";
  $("code-now").textContent = going?.code ?? "";
  $<HTMLInputElement>("leave-code").value = going?.code ?? "";
  scrollTo(0, 0);
  document.querySelector<HTMLElement>(`[data-step=${step}] h1`)?.focus({ preventScroll: true });
}
function trouble(e: unknown) {
  const p = $("problem");
  p.textContent = (e as Error).message;
  p.hidden = false;
  p.scrollIntoView({ block: "nearest" });
}

// ---- Sound out
const player = new Audio();
/** Plays it to the end. Fails if it can't start, or stops halfway. */
function play(src: string): Promise<void> {
  return new Promise((done, fail) => {
    const no = () => fail(new Error("The sound didn’t play. Check your volume and connection, then try again."));
    player.onended = () => done();
    player.onerror = no;
    player.src = src;
    player.play().catch(no);
  });
}

// ---- Sound in
let recorder: MediaRecorder | null = null;
const canRecord = "MediaRecorder" in window && !!navigator.mediaDevices;
/** One recording, from a tap to the words. Null if there was nothing in it. */
async function record(b: HTMLButtonElement, secs: number): Promise<string | null> {
  const label = b.textContent!;
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch {
    throw new Error("Your browser didn’t give us the microphone. You can type instead.");
  }
  const type = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"].find((t) => MediaRecorder.isTypeSupported(t)),
    parts: Blob[] = [];
  const mine = (recorder = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 48_000 } : {}));
  mine.ondataavailable = (e) => parts.push(e.data);
  b.style.setProperty("--secs", `${secs}s`);
  b.classList.add("on");
  b.textContent = "Recording. Tap when you’re done";
  const stop = setTimeout(() => {
    if (mine.state !== "inactive") mine.stop();
  }, secs * 1000);
  await new Promise<void>((done) => {
    mine.onstop = () => done();
    mine.start();
  });
  clearTimeout(stop);
  recorder = null;
  for (const t of stream.getTracks()) t.stop();
  b.classList.remove("on");
  if (!going) return null;
  b.disabled = true;
  b.textContent = "Turning it into words…";
  try {
    const blob = new Blob(parts, { type: type ?? mine.mimeType ?? "audio/webm" });
    return blob.size < 2000
      ? null
      : (await ask<{ text: string }>("/hear", blob, { "x-code": going.code })).text || null;
  } finally {
    b.disabled = false;
    b.textContent = label;
  }
}
/** The same button starts and stops. */
function onSpeak(b: HTMLButtonElement, secs: number, got: (words: string) => void) {
  b.addEventListener("click", async () => {
    if (recorder) {
      if (recorder.state !== "inactive") recorder.stop();
      return;
    }
    $("problem").hidden = true;
    try {
      const words = await record(b, secs);
      if (!going) return;
      if (words) got(words);
      else trouble(new Error("We couldn’t hear anything. Try again, a bit closer."));
    } catch (e) {
      trouble(e);
    }
  });
}

// ---- Agreeing, or taking it all back
$("agree-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const b = $("agree-form").querySelector("button")!;
  b.disabled = true;
  try {
    const s = await ask<{ code: string; sounds: string[] }>("/start", { agreed: $<HTMLInputElement>("agree").checked });
    going = { ...s, n: 0, plays: 0, heard: false, typing: !canRecord, checked: false };
    keep();
    for (const src of s.sounds) void fetch(src).catch(() => {});
    at("check");
  } catch (err) {
    trouble(err);
  } finally {
    b.disabled = false;
  }
});
$("leave-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const code = $<HTMLInputElement>("leave-code").value.trim().toUpperCase();
  try {
    if (!/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code)) throw new Error("A code looks like ABCD-1234.");
    const { removed } = await ask<{ removed: number }>(`/${code}/remove`, {});
    if (going?.code === code) {
      going = null;
      keep();
      player.pause();
      if (recorder?.state === "recording") recorder.stop();
    }
    $("gone").textContent = removed
      ? "Your answers have been taken out. We’ve kept nothing under that code."
      : "There were no answers under that code yet, and there’s nothing under it now.";
    at("gone");
  } catch (err) {
    trouble(err);
  }
});

// ---- Can you hear, and be heard?
$("check-play").addEventListener("click", async () => {
  const b = $<HTMLButtonElement>("check-play");
  b.disabled = true;
  $("problem").hidden = true;
  try {
    await play("/listen/hello.mp3");
    b.textContent = "Play it again";
    $("check-mic").hidden = !canRecord;
    $("check-on").hidden = false;
    $("check-go").hidden = canRecord;
    if (!canRecord) $("check-type").textContent = "I heard it. I’ll type my answers";
  } catch (e) {
    trouble(e);
  } finally {
    b.disabled = false;
  }
});
onSpeak($("check-speak"), 8, (words) => {
  $("check-heard").textContent = `We heard: “${words}”`;
  $("check-go").hidden = false;
});
const ready = (typing: boolean) => {
  going!.typing = typing;
  going!.checked = true;
  keep();
  at("hear");
};
$("check-go").addEventListener("click", () => ready(false));
$("check-type").addEventListener("click", () => ready(true));

// ---- Six times: hear them once, then tell someone
$("hear").addEventListener("click", async () => {
  const b = $<HTMLButtonElement>("hear"),
    g = going!;
  b.hidden = true;
  $("problem").hidden = true;
  $("hearing").textContent = "They’re talking…";
  g.plays++;
  keep();
  try {
    await play(g.sounds[g.n]!);
    g.heard = true;
    keep();
    telling();
  } catch (e) {
    trouble(e);
  } finally {
    b.hidden = false;
    $("hearing").textContent = "";
  }
});
let spoken = "";
function telling() {
  spoken = "";
  $<HTMLTextAreaElement>("words").value = "";
  $("words-label").textContent = "Your voicemail";
  $("tell-mic").hidden = going!.typing || !canRecord;
  $("speak").textContent = "Speak for up to 15 seconds";
  at("tell");
}
onSpeak($("speak"), 15, (words) => {
  spoken = words;
  $<HTMLTextAreaElement>("words").value = words;
  $("words-label").textContent = "This is what we heard. Fix any word it got wrong, but don’t rewrite it.";
  $("speak").textContent = "Say it again";
  $("send").focus();
});
$("tell-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const g = going!,
    b = $<HTMLButtonElement>("send"),
    text = $<HTMLTextAreaElement>("words").value.trim();
  if (recorder) return;
  b.disabled = true;
  try {
    const { done } = await ask<{ done: number }>(`/${g.code}/answer`, {
      n: g.n,
      text,
      spoken: !!spoken,
      fixed: !!spoken && spoken !== text,
      plays: g.plays,
    });
    g.n = done;
    g.plays = 0;
    g.heard = false;
    keep();
    if (done < g.sounds.length) at("hear");
    else finished();
  } catch (err) {
    trouble(err);
  } finally {
    b.disabled = false;
  }
});
function finished() {
  $("code").textContent = going!.code;
  at("done");
}

// ---- Where were we?
void (async () => {
  const { open } = await (fetch("/api/listen").then((r) => r.json()) as Promise<{ open: boolean }>).catch(() => ({
    open: false,
  }));
  try {
    going = JSON.parse(sessionStorage.getItem("listening") ?? "null") as Going | null;
  } catch {
    /* start from the top */
  }
  if (going) {
    if (going.n >= going.sounds.length) finished();
    else if (going.heard) telling();
    else at(going.checked ? "hear" : "check");
    return;
  }
  // Taking answers out has to work even when the test is shut, so the page says so and still offers it.
  at("agree");
  if (!open || !key) {
    $("agree-form").hidden = true;
    trouble(
      new Error(
        open
          ? "To take part, open this page from the link you were sent."
          : "The test isn’t open right now. You can still take your answers out.",
      ),
    );
  }
})();
