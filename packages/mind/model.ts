import type { z } from "zod";

export interface Ask<T> {
  /** Short name for logs and for the fake used in tests. */
  label: string;
  system: string;
  user: string;
  schema: z.ZodType<T>;
  maxTokens?: number;
}
export interface Usage {
  inputTokens: number;
  outputTokens: number;
  ms: number;
}

/** Anything that can answer a question in a fixed shape. Gary and Linda don't care which. */
export interface Model {
  readonly name: string;
  ask<T>(q: Ask<T>): Promise<{ value: T; usage: Usage }>;
}

/** The model answered, but not in a way we can use: refused, cut off, or the wrong shape. */
export class NoAnswer extends Error {
  readonly reason: string;
  constructor(reason: string) {
    super(`no usable answer: ${reason}`);
    this.reason = reason;
  }
}

/** Nobody can think: the key is refused, or the credit or the month's limit has run out. Asking again won't help. */
export class NoMind extends Error {}
/** Claude is busy, or too slow for somebody who's waiting. Another Gary now would be no better, but in a minute he might. */
export class BusyMind extends Error {}
