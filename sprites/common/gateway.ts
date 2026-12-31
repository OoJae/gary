/**
 * Connectors, from inside a Sprite. The gateway adds the keys, so none are on the machine.
 * On a laptop there is no gateway and everything here answers null.
 */
interface Connection {
  provider: string;
  gateway_base_url: string;
}
const HOST = process.env.GATEWAY_LIST ?? "http://sprite.internal/v1/gateway/list";
let cached: Promise<Connection[]> | null = null;

async function list(): Promise<Connection[]> {
  try {
    const res = await fetch(HOST, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return [];
    return ((await res.json()) as { connections?: Connection[] }).connections ?? [];
  } catch {
    return [];
  }
}
/** The address to call a provider at, or null when this computer may not use it. */
export async function connector(provider: string): Promise<string | null> {
  if (process.env.NO_CONNECTORS) return null;
  cached ??= list();
  const found = (await cached).find((c) => c.provider === provider)?.gateway_base_url ?? null;
  if (!found) cached = null; // Access may be granted later. Ask again next time.
  return found?.replace(/\/$/, "") ?? null;
}
