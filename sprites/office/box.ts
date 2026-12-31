/**
 * The few things we ask of Box, through its connector. It can read, make folders and add files. It can't delete, move or share,
 * and neither can this. It could put new contents in a file that's there, but this never asks it to. The account it's joined to should be one made only for Gary.
 */
export interface BoxFile {
  id: string;
  name: string;
  sha1: string;
  size: number;
}
interface Item {
  type: string;
  id: string;
  name: string;
  sha1?: string;
  size?: number;
}

export class Box {
  readonly #base: string;
  constructor(base: string) {
    this.#base = base;
  }

  async #get(path: string): Promise<Response> {
    const r = await fetch(`${this.#base}${path}`, { signal: AbortSignal.timeout(20_000) });
    if (!r.ok) throw new Error(`Box answered ${r.status}`);
    return r;
  }
  async #items(folder: string): Promise<Item[]> {
    const out: Item[] = [];
    for (let offset = 0; ; offset += 1000) {
      const page = (await (
        await this.#get(`/2.0/folders/${folder}/items?fields=type,id,name,sha1,size&limit=1000&offset=${offset}`)
      ).json()) as { entries: Item[]; total_count: number };
      out.push(...page.entries);
      if (!page.entries.length || offset + 1000 >= page.total_count) return out;
    }
  }
  /** The folder with this name at the top of the account, made if it isn't there. */
  async folder(name: string): Promise<string> {
    const find = async () => (await this.#items("0")).find((i) => i.type === "folder" && i.name === name)?.id;
    const there = await find();
    if (there) return there;
    const r = await fetch(`${this.#base}/2.0/folders`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name, parent: { id: "0" } }),
      signal: AbortSignal.timeout(20_000),
    });
    // Someone else made it in the meantime.
    if (r.status === 409) {
      const now = await find();
      if (now) return now;
    }
    if (!r.ok) throw new Error(`Box wouldn't make a folder: ${r.status}`);
    return ((await r.json()) as { id: string }).id;
  }
  async files(folder: string): Promise<BoxFile[]> {
    return (await this.#items(folder))
      .filter((i) => i.type === "file")
      .map((i) => ({ id: i.id, name: i.name, sha1: i.sha1 ?? "", size: i.size ?? 0 }));
  }
  async read(file: string): Promise<Buffer> {
    return Buffer.from(await (await this.#get(`/2.0/files/${encodeURIComponent(file)}/content`)).arrayBuffer());
  }
  /** Adds a new file. A name that's taken is left alone: nothing of yours is ever written over. */
  async add(folder: string, name: string, text: string): Promise<boolean> {
    const form = new FormData();
    // Box wants the details before the file.
    form.append("attributes", JSON.stringify({ name, parent: { id: folder } }));
    form.append("file", new Blob([text], { type: "text/markdown" }), name);
    const r = await fetch(`${this.#base}/upload/files/content`, {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(30_000),
    });
    if (r.status === 409) return false;
    if (!r.ok) throw new Error(`Box wouldn't take the file: ${r.status}`);
    return true;
  }
}
