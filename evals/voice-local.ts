/**
 * Stands in for Deepgram on a laptop, for development only. It answers in the same shape, at the same paths, behind the same kind of gateway.
 * Speaking uses the Mac's own voices. Listening checks there's real sound, then gives back HEARS, or the words it spoke itself.
 *   HEARS="I'm a plumber." node evals/voice-local.ts 8098      then GATEWAY_LIST=http://127.0.0.1:8098/list VOICE=on
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const port = Number(process.argv[2] ?? 8098),
  dir = mkdtempSync(join(tmpdir(), "gary-voice-"));
const spoken = new Map<string, string>(),
  key = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const run = (cmd: string, args: string[]) => {
  const r = spawnSync(cmd, args, { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`${cmd}: ${r.stderr.slice(-300)}`);
  return r.stdout + r.stderr;
};

createServer(async (req, res) => {
  const url = new URL(req.url!, "http://x"),
    parts: Buffer[] = [];
  for await (const c of req) parts.push(c as Buffer);
  const body = Buffer.concat(parts),
    json = (code: number, b: unknown) => {
      res.writeHead(code, { "content-type": "application/json" });
      res.end(JSON.stringify(b));
    };
  try {
    if (url.pathname === "/list")
      return json(200, {
        connections: [{ provider: "deepgram", gateway_base_url: `http://127.0.0.1:${port}/deepgram` }],
      });
    if (url.searchParams.get("mip_opt_out") !== "true") return json(400, { err_msg: "training opt-out is missing" });
    if (url.pathname === "/deepgram/v1/speak") {
      const { text } = JSON.parse(body.toString()) as { text: string },
        aiff = join(dir, "s.aiff"),
        mp3 = join(dir, "s.mp3");
      run("say", ["-v", "Daniel", "-r", "175", "-o", aiff, text]);
      run("ffmpeg", ["-y", "-loglevel", "error", "-i", aiff, "-b:a", "48k", mp3]);
      const out = readFileSync(mp3);
      spoken.set(key(out), text);
      console.log(`spoke ${out.length} bytes: ${text}`);
      res.writeHead(200, { "content-type": "audio/mpeg" });
      return res.end(out);
    }
    if (url.pathname === "/deepgram/v1/listen") {
      const f = join(dir, "in");
      writeFileSync(f, body);
      const seen = run("ffmpeg", ["-hide_banner", "-i", f, "-af", "volumedetect", "-f", "null", "-"]);
      const time = [...seen.matchAll(/time=(\d+):(\d+):([\d.]+)/g)].at(-1),
        seconds = time ? Number(time[1]) * 3600 + Number(time[2]) * 60 + Number(time[3]) : 0,
        loud = Number(seen.match(/max_volume: (-?[\d.]+)/)?.[1] ?? -99);
      const text = loud < -50 ? "" : (spoken.get(key(body)) ?? process.env.HEARS ?? ""),
        words = text.split(" ").filter(Boolean),
        each = seconds / Math.max(1, words.length);
      console.log(
        `heard ${req.headers["content-type"]}, ${seconds.toFixed(1)} s, loudest ${loud} dB: ${text || "(silence)"}`,
      );
      return json(200, {
        results: {
          channels: [
            {
              alternatives: [
                {
                  transcript: text,
                  words: words.map((w, i) => ({
                    word: w.toLowerCase().replace(/[^\w']/g, ""),
                    punctuated_word: w,
                    start: i * each,
                    end: (i + 1) * each,
                  })),
                },
              ],
            },
          ],
        },
      });
    }
    json(404, { err_msg: "not here" });
  } catch (e) {
    console.error((e as Error).message);
    json(400, { err_msg: "that isn't audio" });
  }
}).listen(port, "127.0.0.1", () => console.log(`voices ready on ${port}`));
