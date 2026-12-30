import type { Model } from "../../packages/mind/model.ts";
import { anthropicModel } from "../../packages/mind/anthropic.ts";
import { connector } from "./gateway.ts";

/** The model this computer thinks with. In a Sprite: Claude through the connector. On a laptop: whatever MIND names. */
export async function mind(): Promise<Model> {
  const model = (process.env.GARY_MODEL ?? "claude-haiku-5-5") as "claude-haiku-5-5" | "claude-opus-5-6";
  if (process.env.MIND === "claude-code") return (await import("../../evals/local-claude.ts")).localClaude(model);
  if (process.env.MIND === "pretend") return (await import("./pretend.ts")).pretend();
  const gateway = await connector("anthropic");
  if (!gateway) throw new Error("this computer has no mind: the Anthropic connector isn't allowed here");
  return anthropicModel({ model, gateway });
}
