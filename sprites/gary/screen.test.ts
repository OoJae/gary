import { test } from "node:test";
import assert from "node:assert/strict";
import { watchOnly } from "./screen.ts";
const hello = Buffer.concat([Buffer.from("RFB 003.008\n"), Buffer.from([1, 1])]);
const encodings = Buffer.from([2, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 7]),
  show = Buffer.from([3, 1, 0, 0, 0, 0, 4, 96, 2, 188]);
const key = Buffer.from([4, 1, 0, 0, 0, 0, 0, 97]),
  mouse = Buffer.from([5, 1, 0, 10, 0, 10]),
  paste = Buffer.concat([Buffer.from([6, 0, 0, 0, 0, 0, 0, 5]), Buffer.from("rm -r")]);
const resize = Buffer.concat([Buffer.from([251, 0, 4, 0, 4, 0, 1, 0]), Buffer.alloc(16)]);

test("watching gets through; typing, clicking, pasting and resizing don't", () => {
  const f = watchOnly();
  assert.deepEqual(
    f.pass(Buffer.concat([hello, encodings, key, show, mouse, paste, resize, show])),
    Buffer.concat([hello, encodings, show, show]),
  );
  assert.equal(f.dropped, 4);
});
test("the same, one byte at a time", () => {
  const f = watchOnly();
  const out: Buffer[] = [];
  for (const b of Buffer.concat([hello, encodings, paste, key, show])) out.push(f.pass(Buffer.from([b])));
  assert.deepEqual(Buffer.concat(out), Buffer.concat([hello, encodings, show]));
});
test("anything unknown ends it", () => {
  const f = watchOnly();
  f.pass(hello);
  assert.throws(() => f.pass(Buffer.from([99, 1, 2, 3])));
});
