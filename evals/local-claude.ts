/**
 * Development only. Asks Claude through the Claude Code command on this machine,
 * because a laptop has no connector gateway. The deployed app uses packages/mind/anthropic.ts.
 */
import { spawn } from "node:child_process";
import { z } from "zod";
import { NoAnswer, NoMind, type Ask, type Model } from "../packages/mind/model.ts";

export const spent = { calls: 0, usd: 0, retries: 0 };

function run(bin: string, args: string[], input: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args, { stdio: ["pipe", "pipe", "pipe"], cwd: "/tmp" });
    let out = "",
      err = "";
    const timer = setTimeout(() => p.kill(), 60_000);
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.on("error", (e) => {
      clearTimeout(timer);
      reject(
        (e as NodeJS.ErrnoException).code === "ENOENT"
          ? new NoMind("Claude Code isn't installed here, or CLAUDE_CODE_EXECPATH is wrong.")
          : e,
      );
    });
    p.on("close", (code) => {
      clearTimeout(timer);
      code === 0 ? resolve(out) : reject(new Error(`claude exited ${code}: ${(err || out).slice(0, 300)}`));
    });
    p.stdin.end(input);
  });
}

export function localClaude(model: string, effort = "low"): Model {
  const bin = process.env.CLAUDE_CODE_EXECPATH ?? "claude";
  return {
    name: `${model} (${effort}, via Claude Code)`,
    async ask<T>(q: Ask<T>) {
      const props = (
        z.toJSONSchema(q.schema) as { properties: Record<string, { type?: string; anyOf?: Array<{ type: string }> }> }
      ).properties;
      const shape = Object.entries(props)
        .map(([k, v]) => `"${k}": <${v.type ?? v.anyOf?.map((a) => a.type).join(" or ")}>`)
        .join(", ");
      const system = `${q.system}\n\nReply with a single line of JSON and nothing before or after it: {${shape}}`;
      const args = [
        "-p",
        "--model",
        model,
        "--effort",
        effort,
        "--tools",
        "",
        "--setting-sources",
        "",
        "--strict-mcp-config",
        "--no-session-persistence",
        "--disable-slash-commands",
        "--output-format",
        "json",
        "--system-prompt",
        system,
      ];
      for (let attempt = 0; ; attempt++) {
        const started = Date.now();
        try {
          const raw = JSON.parse(await run(bin, args, q.user)) as {
            result?: string;
            is_error?: boolean;
            stop_reason?: string;
            total_cost_usd?: number;
            usage: { input_tokens: number; output_tokens: number };
          };
          spent.calls++;
          spent.usd += raw.total_cost_usd ?? 0;
          if (raw.is_error || !raw.result) throw new Error(`model error: ${raw.result ?? raw.stop_reason}`);
          const text = raw.result.slice(raw.result.lastIndexOf("{"), raw.result.lastIndexOf("}") + 1);
          const parsed = q.schema.safeParse(JSON.parse(text));
          if (!parsed.success) throw new NoAnswer("wrong shape");
          return {
            value: parsed.data,
            usage: {
              inputTokens: raw.usage.input_tokens,
              outputTokens: raw.usage.output_tokens,
              ms: Date.now() - started,
            },
          };
        } catch (e) {
          if (e instanceof NoMind) throw e;
          if (attempt >= 2)
            throw e instanceof NoAnswer ? e : new Error(`local model failed three times: ${(e as Error).message}`);
          spent.retries++;
          await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
        }
      }
    },
  };
}

/** At most `n` at a time, so the laptop stays usable. */
export async function pool<A, B>(items: A[], n: number, work: (a: A, i: number) => Promise<B>): Promise<B[]> {
  const out: B[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await work(items[i]!, i);
      }
    }),
  );
  return out;
}
