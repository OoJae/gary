/**
 * One player for the whole page. Phones only let a page make sound if the player was first started by a tap,
 * so a tap on any button starts it with a moment of silence, and it's ready when he rings.
 */
import { calm, curly, wait } from "./desk.ts";

const player = new Audio();
let woken = false,
  ringing = 0;
const SILENCE = "data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAAAA==";
/** Only worth doing on a page where somebody will speak later. */
export function wakeOnTap(voices: () => boolean) {
  addEventListener(
    "click",
    () => {
      if (woken || !voices() || !player.paused) return;
      woken = true;
      player.src = SILENCE;
      player.play().catch((e: Error) => {
        if (e.name !== "AbortError") woken = false;
      });
    },
    true,
  );
}

/** Starts it, and answers how long it lasts in milliseconds, or 0 if the browser wouldn't play it. */
async function play(src: string): Promise<number> {
  player.src = src;
  try {
    await player.play();
    woken = true;
    return Number.isFinite(player.duration) ? player.duration * 1000 : 0;
  } catch {
    return 0;
  }
}
export function hush() {
  player.loop = false;
  player.pause();
  ringing = 0;
}

/** A sound made here, so there's nothing to fetch: each part is so many seconds of these notes together, or of nothing. */
function tone(...parts: Array<[seconds: number, ...hz: number[]]>): string {
  const rate = 8000,
    sound = parts.flatMap(([secs, ...hz]) => {
      const n = Math.round(secs * rate);
      return Array.from(
        { length: n },
        (_, i) =>
          128 +
          Math.round(
            hz.reduce((sum, f) => sum + Math.sin((2 * Math.PI * f * i) / rate), 0) *
              (20 / (hz.length || 1)) *
              Math.min(1, i / 80, (n - i) / 80),
          ),
      );
    });
  const wav = new Uint8Array(44 + sound.length),
    v = new DataView(wav.buffer),
    put = (at: number, s: string) => {
      for (let i = 0; i < s.length; i++) wav[at + i] = s.charCodeAt(i);
    };
  put(0, "RIFF");
  v.setUint32(4, 36 + sound.length, true);
  put(8, "WAVEfmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate, true);
  v.setUint16(32, 1, true);
  v.setUint16(34, 8, true);
  put(36, "data");
  v.setUint32(40, sound.length, true);
  wav.set(sound, 44);
  let s = "";
  for (const b of wav) s += String.fromCharCode(b);
  return `data:audio/wav;base64,${btoa(s)}`;
}
/** A British phone ringing, and the beep before you leave a message. */
const RINGING = tone([0.4, 400, 450], [0.2], [0.4, 400, 450], [1]),
  BEEP = tone([0.3, 1000], [0.2]);

/** It rings until somebody answers, or for fifteen seconds. */
export async function ring() {
  player.loop = true;
  const at = (ringing = (await play(RINGING)) ? Date.now() : 0);
  setTimeout(() => {
    if (at && ringing === at) hush();
  }, 15_000);
}
/** At least one whole ring, then she's picked up. The beep is for leaving a message. */
export async function answered(beep: boolean) {
  if (!ringing) return;
  await wait(Math.max(0, 1000 - (Date.now() - ringing)));
  hush();
  if (beep) await wait(await play(BEEP));
}
export async function beep() {
  await wait(await play(BEEP));
}

/** Says it, with the words appearing as they're said. If there's no sound they go at reading speed. */
export async function aloud(el: HTMLElement, text: string, src: string | null, still = () => true) {
  text = curly(text);
  const lasts = src ? await play(src) : 0,
    words = text.split(" ");
  el.textContent = "";
  if (calm) {
    el.textContent = text;
    await wait(lasts || 1200);
    return;
  }
  for (const w of words) {
    if (!still()) return;
    el.textContent += `${w} `;
    await wait(lasts ? lasts / words.length : 130);
  }
  await wait(lasts ? 250 : 900);
}
export const mp3 = (base64: string | null) => (base64 ? `data:audio/mpeg;base64,${base64}` : null);

/** The one switch for all of it, remembered on this device. */
let set = (off: boolean) => {
  player.muted = off;
};
export function mute(button: HTMLButtonElement) {
  set = (off) => {
    player.muted = off;
    button.textContent = off ? "Turn the sound on" : "Turn the sound off";
    try {
      localStorage.setItem("gary-quiet", off ? "1" : "");
    } catch {
      /* private window */
    }
  };
  button.addEventListener("click", () => set(!player.muted));
  try {
    set(localStorage.getItem("gary-quiet") === "1");
  } catch {
    set(false);
  }
}
/** Pressing play means they want to hear it. */
export const unmute = () => set(false);
