/** A picture of your result, drawn in your browser. Nothing is sent anywhere. */
export async function picture(headline: string, voicemail: string, asset: string, right: number) {
  const c = document.createElement("canvas"); c.width = 1200; c.height = 630; const g = c.getContext("2d")!;
  await Promise.all([document.fonts.load('800 60px Overpass'), document.fonts.load('40px "Patrick Hand"')]);
  const lines = (text: string, font: string, width: number) => { g.font = font; const out: string[] = []; let l = ""; for (const w of text.split(" ")) { if (g.measureText(`${l} ${w}`).width > width && l) { out.push(l); l = w; } else l = l ? `${l} ${w}` : w; } out.push(l); return out; };
  g.fillStyle = "#f3c44e"; g.fillRect(0, 0, 1200, 630); g.fillStyle = "#4c6759"; g.fillRect(0, 560, 1200, 70); g.fillStyle = "#2d4036"; g.fillRect(0, 554, 1200, 6);
  let size = 62, head = lines(headline, `800 ${size}px Overpass`, 1080); while (head.length > 3 && size > 36) { size -= 4; head = lines(headline, `800 ${size}px Overpass`, 1080); }
  g.fillStyle = "#18201b"; g.textBaseline = "top"; let y = 52; for (const l of head) { g.fillText(l, 60, y); y += size * 1.08; }
  let hs = 40, hand = lines(voicemail, `${hs}px "Patrick Hand"`, 980); while (hand.length * hs * 1.25 > 470 - y && hs > 22) { hs -= 2; hand = lines(voicemail, `${hs}px "Patrick Hand"`, 980); }
  y += 26; const h = hand.length * hs * 1.25 + 56; g.fillStyle = "#0003"; g.fillRect(64, y + 8, 1080, h); g.fillStyle = "#fffdf6"; g.fillRect(60, y, 1080, h); g.fillStyle = "#18201b"; g.font = `${hs}px "Patrick Hand"`; hand.forEach((l, i) => g.fillText(l, 110, y + 30 + i * hs * 1.25));
  // Linda's five goes, as pins, where there's room.
  const py = y + h + 48; if (py < 525) { for (let i = 0; i < 5; i++) { g.beginPath(); g.arc(78 + i * 46, py, 16, 0, Math.PI * 2); if (i < right) { g.fillStyle = "#f05a0e"; g.fill(); } else { g.strokeStyle = "#18201b88"; g.lineWidth = 3; g.stroke(); } } g.fillStyle = "#18201b"; g.font = "700 26px Overpass"; g.fillText(`Right ${right} out of 5`, 304, py - 12); }
  g.fillStyle = "#f1f5ee"; g.font = "800 28px Overpass"; g.fillText("Gary Has Never Heard This", 60, 583); g.font = "600 22px Overpass"; const tag = `ASSET ${asset}`; g.fillText(tag, 1140 - g.measureText(tag).width, 586);
  const a = document.createElement("a"); a.download = "gary.png"; a.href = c.toDataURL("image/png"); a.click();
}
