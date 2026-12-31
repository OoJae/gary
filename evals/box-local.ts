/**
 * Stands in for Box on a laptop, for development and tests. A folder on disk is the account.
 * It answers the paths the connector forwards, and refuses the ones it doesn't: no deleting, moving or sharing.
 *   node evals/box-local.ts FOLDER 8097      then BOX_URL=http://127.0.0.1:8097
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync, existsSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { join } from "node:path";

export function boxLocal(root: string, port = 0): Promise<{ url: string; server: Server; asked: string[] }> {
  mkdirSync(root, { recursive: true });
  // Ids are the names, made safe for an address.
  const idOf = (path: string) => (path ? Buffer.from(path).toString("base64url") : "0"),
    pathOf = (id: string) => (id === "0" ? "" : Buffer.from(id, "base64url").toString());
  const asked: string[] = [];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url!, "http://x"),
      parts: Buffer[] = [];
    for await (const c of req) parts.push(c as Buffer);
    const body = Buffer.concat(parts);
    const json = (code: number, b: unknown) =>
      res.writeHead(code, { "content-type": "application/json" }).end(JSON.stringify(b));
    asked.push(`${req.method} ${url.pathname}`);
    let m: RegExpMatchArray | null;
    if (req.method === "GET" && (m = url.pathname.match(/^\/2\.0\/folders\/([\w-]+)\/items$/))) {
      const at = pathOf(m[1]!);
      if (!existsSync(join(root, at))) return json(404, { code: "not_found" });
      const all = readdirSync(join(root, at))
        .filter((n) => !n.startsWith("."))
        .sort()
        .map((name) => {
          const p = join(root, at, name),
            s = statSync(p);
          return s.isDirectory()
            ? { type: "folder", id: idOf(join(at, name)), name }
            : {
                type: "file",
                id: idOf(join(at, name)),
                name,
                size: s.size,
                sha1: createHash("sha1").update(readFileSync(p)).digest("hex"),
              };
        });
      const from = Number(url.searchParams.get("offset") ?? 0);
      return json(200, {
        total_count: all.length,
        entries: all.slice(from, from + Number(url.searchParams.get("limit") ?? 100)),
      });
    }
    if (req.method === "POST" && url.pathname === "/2.0/folders") {
      const { name, parent } = JSON.parse(body.toString()) as { name: string; parent: { id: string } },
        p = join(pathOf(parent.id), name);
      if (existsSync(join(root, p))) return json(409, { code: "item_name_in_use" });
      mkdirSync(join(root, p));
      return json(201, { type: "folder", id: idOf(p), name });
    }
    if (req.method === "GET" && (m = url.pathname.match(/^\/2\.0\/files\/([\w-]+)\/content$/))) {
      const p = join(root, pathOf(m[1]!));
      return existsSync(p) ? res.writeHead(200).end(readFileSync(p)) : json(404, { code: "not_found" });
    }
    if (req.method === "POST" && url.pathname === "/upload/files/content") {
      const form = await new Response(new Uint8Array(body), {
        headers: { "content-type": req.headers["content-type"]! },
      }).formData();
      if ([...form.keys()][0] !== "attributes")
        return json(400, { code: "bad_request", message: "attributes must come first" });
      const { name, parent } = JSON.parse(String(form.get("attributes"))) as { name: string; parent: { id: string } },
        p = join(root, pathOf(parent.id), name);
      if (existsSync(p)) return json(409, { code: "item_name_in_use" });
      writeFileSync(p, Buffer.from(await (form.get("file") as File).arrayBuffer()));
      return json(201, { entries: [{ type: "file", id: idOf(join(pathOf(parent.id), name)), name }] });
    }
    json(403, { code: "forbidden", message: "the connector doesn't forward that" });
  });
  return new Promise((r) =>
    server.listen(port, "127.0.0.1", () =>
      r({ url: `http://127.0.0.1:${(server.address() as { port: number }).port}`, server, asked }),
    ),
  );
}
if (process.argv[1]?.endsWith("box-local.ts")) {
  const { url } = await boxLocal(process.argv[2] ?? "/tmp/gary-box", Number(process.argv[3] ?? 8097));
  console.log(`Box, more or less, at ${url}`);
}
