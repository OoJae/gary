import { hostname } from "node:os";

/** Which computer this is. A copy inherits everything from its mold except its name. */
export function myName(): string {
  return process.env.SPRITE_NAME ?? hostname();
}
/** Only computers whose name starts with this may meet a visitor, and only they are ever destroyed. */
export const COPY_PREFIX = "take-";
export const isCopy = (name = myName()) => name.startsWith(COPY_PREFIX);
/** Where another computer's service lives. On a laptop the porter hands out real addresses instead. */
export const serviceUrl = (service: string, sprite: string) =>
  /^https?:/.test(sprite) ? sprite : `http://${service}--${sprite}.sprite.internal`;
