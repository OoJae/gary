import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { NoAnswer, NoMind, type Ask, type Model } from "./model.ts";

export interface AnthropicOptions {
  model: "claude-haiku-5-5" | "claude-opus-5-6";
  effort?: "low" | "medium";
  /**
   * Inside a Sprite this is the connector's gateway address. The gateway adds the key,
   * so no key is ever on the machine.
   */
  gateway?: string;
}

export function anthropicModel({ model, effort = "low", gateway }: AnthropicOptions): Model {
  const client = gateway
    ? new Anthropic({ baseURL: gateway, apiKey: "added-by-the-gateway", defaultHeaders: { "x-api-key": null }, timeout: 20_000, maxRetries: 4 })
    : new Anthropic({ timeout: 20_000, maxRetries: 4 });
  return {
    name: `${model} (${effort})`,
    async ask<T>(q: Ask<T>) {
      const started = Date.now();
      const response = await client.messages.parse({
        model,
        // Room for thinking, which counts towards this.
        max_tokens: q.maxTokens ?? 2000,
        thinking: { type: "adaptive" },
        output_config: { effort, format: zodOutputFormat(q.schema) },
        system: q.system,
        messages: [{ role: "user", content: q.user }],
      }).catch((e) => {
        if (e instanceof Anthropic.APIError && ([401, 402, 403].includes(e.status ?? 0) || (e.status === 400 && /credit|billing/i.test(e.message)))) throw new NoMind(`Claude won't answer: ${e.status} ${e.message.slice(0, 160)}`);
        throw e;
      });
      if (response.stop_reason !== "end_turn") throw new NoAnswer(response.stop_reason ?? "unknown");
      if (response.parsed_output == null) throw new NoAnswer("empty");
      return {
        value: response.parsed_output as T,
        usage: { inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens, ms: Date.now() - started },
      };
    },
  };
}
