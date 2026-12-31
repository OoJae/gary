/** A picture of your strip, drawn in your browser. Nothing is sent anywhere unless you share it. */
import type { Piece, Strip } from "../packages/shared/strip.ts";
import { curly } from "./desk.ts";

const INK = "#18201b",
  FADED = "#66706a",
  PAPER = "#fffdf6",
  ORANGE = "#f05a0e";
interface Word {
  text: string;
  colour: string;
  lost?: boolean;
}

/** A word that starts with \0 is stuck to the one before it, like the full stop after a faded word. */
function asWords(said: Piece[]): Word[] {
  const out: Word[] = [];
  let stuck = false;
  for (const p of said)
    for (const t of curly(p.text).split(/(\s+)/)) {
      if (!t) continue;
      const gap = /^\s+$/.test(t);
      if (!gap) out.push({ text: stuck ? `\0${t}` : t, colour: p.lost ? FADED : INK, lost: p.lost });
      stuck = !gap;
    }
  return out;
}

export async function picture(headline: string, strips: Array<{ strip: Strip; name: string }>, site: string) {
  const c = document.createElement("canvas"),
    g = c.getContext("2d")!,
    W = 1200,
    M = 48,
    GAP = 16;
  c.width = W;
  await Promise.allSettled(
    ["800 60px Overpass", "600 24px Overpass", '30px "Patrick Hand"'].map((f) => document.fonts.load(f)),
  );
  const lay = (words: Word[], font: string, width: number) => {
    g.font = font;
    const space = g.measureText(" ").width,
      lines: Array<Array<Word & { x: number }>> = [[]];
    let x = 0;
    for (const w of words) {
      const tied = w.text.startsWith("\0"),
        wide = (t: string) => g.measureText(t).width;
      let text = w.text.replace("\0", ""),
        at = x && !tied ? x + space : x;
      if (at + wide(text) > width && x && !tied) {
        lines.push([]);
        at = 0;
      }
      // A web address can be wider than its column. It runs as far as it fits, then carries on below. A full stop may hang over the edge.
      while (at + wide(text) > width + 12) {
        let n = text.length;
        while (n && at + wide(text.slice(0, n)) > width) n--;
        if (!n && !at) n = 1;
        if (n) lines.at(-1)!.push({ ...w, text: text.slice(0, n), x: at });
        text = text.slice(n);
        lines.push([]);
        at = 0;
      }
      lines.at(-1)!.push({ ...w, text, x: at });
      x = at + wide(text);
    }
    return lines;
  };
  const plain = (t: string, colour = INK): Word[] =>
      curly(t)
        .split(/\s+/)
        .map((text) => ({ text, colour })),
    end = (s: string) => `${s.replace(/[.!?]+$/, "")}.`;
  const wide = [370, 400, W - 2 * M - 2 * GAP - 770],
    PAD = 20,
    many = strips.length > 1;
  const rows = strips.map(({ strip: s, name }) => {
    const said = asWords(s.said);
    if (said[0]) said[0].text = `“${said[0].text}`;
    if (said.at(-1)) said.at(-1)!.text += "”";
    const a = lay(said, "600 23px Overpass", wide[0]! - 2 * PAD),
      b = lay(plain(s.told), '29px "Patrick Hand"', wide[1]! - 2 * PAD),
      d = lay(
        plain(s.sent ? `Someone ${end(s.sent)}` : "Nobody. She couldn’t tell."),
        "800 23px Overpass",
        wide[2]! - 2 * PAD,
      ),
      m =
        s.sent === s.meant
          ? []
          : lay(plain(`I meant someone ${end(s.meant)}`), "600 19px Overpass", wide[2]! - 2 * PAD);
    return {
      s,
      name,
      a,
      b,
      d,
      m,
      high: 58 + Math.max(a.length * 30, b.length * 34, d.length * 29 + (m.length ? 10 + m.length * 25 : 0) + 44) + PAD,
    };
  });
  // Whoever sees this hasn't met her, and it's you who's showing it.
  const head = lay(
      plain(headline.replace(/^She/, "Gary’s wife").replace(/\byou\b/, "me")),
      "800 45px Overpass",
      W - 2 * M,
    ),
    key = lay(
      plain(
        `I told Gary, an AI stranger, what I do. He told his wife, and she picked who to send me, five times.${strips.some(({ strip: s }) => s.said.some((p) => p.lost)) ? " Crossed-out parts didn’t get through to her." : ""}`,
      ),
      "600 23px Overpass",
      W - 2 * M,
    ),
    top = 44 + head.length * 50 + 6 + key.length * 30 + 22;
  const need = top + rows.reduce((h, r) => h + r.high + (many ? 40 : 0) + 22, 0) + 74;
  c.height = Math.max(630, need);
  g.fillStyle = "#f3c44e";
  g.fillRect(0, 0, W, c.height);
  g.fillStyle = "#4c6759";
  g.fillRect(0, c.height - 64, W, 64);
  g.fillStyle = "#2d4036";
  g.fillRect(0, c.height - 70, W, 6);
  g.textBaseline = "top";
  const draw = (lines: ReturnType<typeof lay>, font: string, x: number, y: number, high: number) => {
    g.font = font;
    lines.forEach((l, i) => {
      for (const w of l) {
        g.fillStyle = w.colour;
        g.fillText(w.text, x + w.x, y + i * high);
        if (w.lost) g.fillRect(x + w.x, y + i * high + 11, g.measureText(w.text).width, 1.5);
      }
    });
  };
  draw(head, "800 45px Overpass", M, 44, 50);
  draw(key, "600 23px Overpass", M, 50 + head.length * 50, 30);
  let y = top + Math.max(0, (c.height - need) / 2);
  for (const r of rows) {
    if (many) {
      g.fillStyle = INK;
      g.font = "800 24px Overpass";
      g.fillText(r.name.replace("your", "my"), M, y);
      y += 40;
    }
    let x = M;
    ["I said", "Gary told his wife", "She sent me"].forEach((h, i) => {
      g.fillStyle = "#0002";
      g.fillRect(x + 3, y + 6, wide[i]!, r.high);
      g.fillStyle = PAPER;
      g.fillRect(x, y, wide[i]!, r.high);
      g.fillStyle = "#a83c00";
      g.font = "800 17px Overpass";
      g.fillText(h, x + PAD, y + PAD);
      g.fillRect(x + PAD, y + PAD + 23, wide[i]! - 2 * PAD, 2);
      x += wide[i]! + GAP;
    });
    draw(r.a, "600 23px Overpass", M + PAD, y + 58, 30);
    draw(r.b, '29px "Patrick Hand"', M + wide[0]! + GAP + PAD, y + 56, 34);
    const sx = M + wide[0]! + wide[1]! + 2 * GAP + PAD;
    draw(r.d, "800 23px Overpass", sx, y + 58, 29);
    draw(r.m, "600 19px Overpass", sx, y + 58 + r.d.length * 29 + 10, 25);
    for (let i = 0; i < 5; i++) {
      g.beginPath();
      g.arc(sx + 10 + i * 27, y + r.high - 30, 9, 0, Math.PI * 2);
      if (i < r.s.right) {
        g.fillStyle = ORANGE;
        g.fill();
      } else {
        g.strokeStyle = "#18201b77";
        g.lineWidth = 2;
        g.stroke();
      }
    }
    g.fillStyle = INK;
    g.font = "700 19px Overpass";
    g.fillText(`${r.s.right} out of 5`, sx + 146, y + r.high - 39);
    y += r.high + 22;
  }
  g.fillStyle = "#f1f5ee";
  g.font = "800 25px Overpass";
  g.fillText("Gary has never met you either.", M, c.height - 43);
  g.font = "600 22px Overpass";
  const where = site.replace(/^https?:\/\//, "").replace(/\/$/, "");
  g.fillText(where, W - M - g.measureText(where).width, c.height - 41);
  const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), "image/png")),
    file = new File([blob], "gary.png", { type: "image/png" });
  // Phones have somewhere to send it. Everywhere else it's saved.
  if (matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) {
    const no = await navigator.share({ files: [file], text: `Gary has never met you either. ${site}` }).then(
      () => null,
      (e: Error) => e,
    );
    if (!no || no.name === "AbortError") return;
  }
  const a = document.createElement("a");
  a.download = "gary.png";
  a.href = URL.createObjectURL(blob);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
