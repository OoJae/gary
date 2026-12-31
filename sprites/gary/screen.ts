/**
 * Lets people watch a screen and do nothing else.
 * Browser WebSocket on one side, the screen server on the other, and a filter that only lets "show me" messages through.
 */
import { createServer } from "node:http";
import { connect } from "node:net";
import { WebSocketServer } from "ws";

/** How long each viewer message is, by type. Null means we don't know it, so the viewer is cut off. */
function lengthOf(b: Buffer): number | null | "more" {
  switch (b[0]) {
    case 0:
      return 20; // pixel format
    case 2:
      return b.length < 4 ? "more" : 4 + 4 * b.readUInt16BE(2); // encodings
    case 3:
      return 10; // please send the screen
    case 4:
      return 8; // key press
    case 5:
      return 6; // mouse
    case 6:
      return b.length < 8 ? "more" : 8 + Math.abs(b.readInt32BE(4)); // paste
    case 150:
      return 10; // keep sending the screen
    case 248:
      return b.length < 9 ? "more" : 9 + b[8]!; // timing marker
    case 251:
      return b.length < 8 ? "more" : 8 + 16 * b[6]!; // resize
    case 255:
      return 12; // another kind of key press
    default:
      return null;
  }
}
/** The only things a watcher may ask for. */
const WATCHING = new Set([0, 2, 3, 150, 248]);

/** Feed it what the viewer sends; it returns what may go on to the screen. Throws on anything it can't read. */
export function watchOnly() {
  let hello = 12 + 1 + 1; // version, security choice, "share the screen"
  let rest = Buffer.alloc(0),
    dropped = 0;
  return {
    get dropped() {
      return dropped;
    },
    pass(chunk: Buffer): Buffer {
      const out: Buffer[] = [];
      if (hello > 0) {
        const n = Math.min(hello, chunk.length);
        out.push(chunk.subarray(0, n));
        hello -= n;
        chunk = chunk.subarray(n);
      }
      rest = Buffer.concat([rest, chunk]);
      while (rest.length) {
        const n = lengthOf(rest);
        if (n === null || (typeof n === "number" && n > 100_000)) throw new Error("not something a watcher sends");
        if (n === "more" || rest.length < n) break;
        if (WATCHING.has(rest[0]!)) out.push(rest.subarray(0, n));
        else dropped++;
        rest = rest.subarray(n);
      }
      return Buffer.concat(out);
    },
  };
}

export function serveScreen(port: number, vncPort: number) {
  const http = createServer((_req, res) => {
    res.writeHead(200, { "content-type": "application/json" }).end('{"screen":true}');
  });
  const wss = new WebSocketServer({
    server: http,
    maxPayload: 100_000,
    handleProtocols: (p) => (p.has("binary") ? "binary" : false),
  });
  wss.on("connection", (ws) => {
    if (wss.clients.size > 12) {
      ws.close(1013, "too many watchers");
      return;
    }
    const vnc = connect(vncPort, "127.0.0.1"),
      filter = watchOnly();
    vnc.setNoDelay(true);
    vnc.on("data", (d) => {
      if (ws.readyState === ws.OPEN) {
        ws.send(d);
        if (ws.bufferedAmount > 4_000_000) {
          vnc.pause();
          const t = setInterval(() => {
            if (ws.bufferedAmount < 500_000) {
              clearInterval(t);
              vnc.resume();
            }
          }, 50);
        }
      }
    });
    ws.on("message", (d) => {
      try {
        const ok = filter.pass(d as Buffer);
        if (ok.length) vnc.write(ok);
      } catch {
        ws.close(1008);
      }
    });
    ws.on("close", () => vnc.destroy());
    ws.on("error", () => vnc.destroy());
    vnc.on("close", () => ws.close());
    vnc.on("error", () => ws.close(1011));
  });
  return new Promise<typeof http>((r) => http.listen(port, "0.0.0.0", () => r(http)));
}
if (import.meta.main) {
  await serveScreen(Number(process.env.PORT ?? 6080), Number(process.env.VNC_PORT ?? 5900));
  console.log("[screen] watching only");
}
