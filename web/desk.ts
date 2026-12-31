/** Gary's screen: the real one when it's connected, a drawing of it when it isn't. */
const POSTS = [
  [
    "£640",
    "38-inch ride-on, runs lovely, seat torn",
    "Seat has a rip but it doesn't bother me and it won't bother you.",
  ],
  ["£400", "Ride-on, cuts left only", "Steering's gone one way. If your garden is round you're laughing."],
  ["£900 ono", "Garden tractor with cup holder", "Cup holder fitted by my late father. Mower works too."],
  ["swap", "Will swap ride-on for a boat", "Moved to a flat by the sea. No lawn. Regret nothing."],
  ["free", "Free ride-on. Has wasps.", "You take the mower, you take the wasps."],
];
export const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
export const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
export function make<K extends keyof HTMLElementTagNameMap>(tag: K, text = "", cls = ""): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (text) e.textContent = curly(text);
  if (cls) e.className = cls;
  return e;
}
/** One kind of apostrophe, whoever typed it. */
export const curly = (text: string) => text.replaceAll("'", "’");
export const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-GB");

interface Viewer {
  default: new (
    el: HTMLElement,
    url: string,
    o: object,
  ) => EventTarget & { disconnect(): void; viewOnly: boolean; scaleViewport: boolean; background: string };
}
/** The part that shows a real screen. It's big, so it's fetched while they're still thinking what to say. */
export const viewer = () => import(`${location.origin}/screen-viewer/core/rfb.js`) as Promise<Viewer>;
/** Waits for a picture that fills the screen, for eight seconds at most. */
async function painted(holder: HTMLElement): Promise<boolean> {
  const tiny = document.createElement("canvas");
  tiny.width = 16;
  tiny.height = 9;
  const g = tiny.getContext("2d", { willReadFrequently: true })!;
  for (let i = 0; i < 80; i++) {
    const c = holder.querySelector("canvas");
    if (c?.width && c.height) {
      g.clearRect(0, 0, 16, 9);
      g.drawImage(c, 0, 0, 16, 9);
      const d = g.getImageData(0, 0, 16, 9).data;
      let filled = 0;
      for (let p = 0; p < d.length; p += 4) if (d[p + 3]! && d[p]! + d[p + 1]! + d[p + 2]!) filled++;
      if (filled > 136) return true;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  return false;
}
/** A strand of tinsel over the top of a monitor. Drawn once, the same every time. */
export function tinsel(monitor: HTMLElement) {
  const colours = ["#dfe9e3", "#a9bdb2", "#f7fbf8", "#7f978a", "#f05a0e"];
  let seed = 7,
    d: string[] = colours.map(() => "");
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let x = 0; x <= 1000; x += 2.2) {
    const y = 14 + 24 * Math.abs(Math.sin((x / 1000) * Math.PI * 3)),
      a = rnd() * Math.PI * 2,
      l = 7 + rnd() * 9,
      k = rnd() < 0.09 ? 4 : Math.floor(rnd() * 4);
    d[k] += `M${x.toFixed(1)} ${y.toFixed(1)}l${(Math.cos(a) * l).toFixed(1)} ${(Math.sin(a) * l).toFixed(1)}`;
  }
  monitor.insertAdjacentHTML(
    "beforeend",
    `<svg class="tinsel" viewBox="0 0 1000 74" preserveAspectRatio="none" aria-hidden="true">${d.map((p, i) => `<path d="${p}" fill="none" stroke="${colours[i]}" stroke-width="1.9" stroke-linecap="round"/>`).join("")}</svg>`,
  );
}

export class Desk {
  readonly #el: HTMLElement;
  readonly #view: HTMLElement;
  readonly #page: HTMLElement;
  readonly #mower: HTMLElement;
  readonly #tag: HTMLElement;
  readonly #copied: HTMLElement;
  #hands: Promise<void> = Promise.resolve();
  #run = 0;
  #viewer: { disconnect(): void } | null = null;
  constructor(el: HTMLElement) {
    this.#el = el;
    const notes = make("div", "", "win notes");
    this.#page = make("div");
    notes.append(make("b", "notebook.txt"), this.#page);
    this.#mower = make("div", "", "win mower");
    const forum = make("div"),
      list = make("ul");
    for (const [price, title, body] of POSTS) {
      const li = make("li");
      li.append(make("i", price), make("b", title), body!);
      list.append(li);
    }
    forum.append(make("header", "Ride-On Owners' Forum"), list);
    this.#mower.append(make("b", "Second-hand mowers"), forum);
    this.#tag = make("div", "", "tag");
    this.#copied = make("small");
    // On a phone only half his screen fits, so the page looks from one window to the other.
    this.#view = make("div", "", "view");
    this.#view.append(notes, this.#mower);
    el.append(this.#view, this.#tag);
  }
  reset(asset: string, copied: string) {
    this.#run++;
    this.#hands = Promise.resolve();
    this.#viewer?.disconnect();
    this.#viewer = null;
    this.#el.querySelector(".real")?.remove();
    this.#page.replaceChildren(make("p"));
    this.#front(false);
    this.#tag.textContent = asset;
    this.#copied.textContent = copied;
    this.#tag.append(this.#copied);
  }
  /** Type a line, one key at a time. */
  write(line: string): Promise<void> {
    const run = this.#run;
    return (this.#hands = this.#hands.then(async () => {
      this.#front(false);
      const p = this.#page.lastElementChild!;
      for (const ch of calm ? [line] : line) {
        if (run !== this.#run) return;
        p.textContent += ch;
        if (!calm) await wait(28);
      }
      if (run !== this.#run) return;
      this.#page.append(make("p"));
      this.#page.scrollTop = 1e6;
    }));
  }
  mowers() {
    const run = this.#run;
    void this.#hands.then(() => {
      if (run === this.#run) this.#front(true);
    });
  }
  #front(mowers: boolean) {
    this.#mower.classList.toggle("front", mowers);
    this.#view.classList.toggle("away", mowers);
  }
  /** Try to show the real screen. Resolves to false when there isn't one. Says so if it goes away later. */
  async live(path: string, gone: () => void): Promise<boolean> {
    const run = this.#run;
    try {
      const { default: RFB } = await viewer();
      const holder = make("div", "", "real");
      Object.assign(holder.style, { position: "absolute", inset: "0", zIndex: "9", opacity: "0" });
      this.#view.append(holder);
      const rfb = new RFB(holder, `${location.origin.replace(/^http/, "ws")}${path}`, {
        shared: true,
        wsProtocols: ["binary"],
      });
      rfb.viewOnly = true;
      rfb.scaleViewport = true;
      rfb.background = "transparent";
      const ok = await new Promise<boolean>((r) => {
        rfb.addEventListener("connect", () => r(true));
        rfb.addEventListener("disconnect", () => r(false));
        setTimeout(() => r(false), 12_000);
      });
      // Joined up isn't the same as showing. Until his picture has really arrived, the drawing stays, and so does its label.
      if (!ok || !(await painted(holder)) || run !== this.#run) {
        rfb.disconnect();
        holder.remove();
        return false;
      }
      holder.style.opacity = "1";
      this.#viewer = rfb;
      rfb.addEventListener("disconnect", () => {
        holder.remove();
        if (run === this.#run) gone();
      });
      return true;
    } catch {
      this.#el.querySelector(".real")?.remove();
      return false;
    }
  }
}
