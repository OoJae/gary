import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { serve } from "./server.ts";

test("when something breaks, a visitor isn't told what, and the log doesn't say whose visit it was", async (t) => {
  const printed: string[] = [],
    id = "0123456789abcdef";
  t.mock.method(console, "error", (s: string) => printed.push(s));
  const server = await serve("web", 0, {
    "POST /visits/([0-9a-f]+)/pitch": () => {
      throw new Error("no such file: /home/sprite/x");
    },
  });
  t.after(() => server.close());
  const r = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/visits/${id}/pitch`, {
    method: "POST",
  });
  assert.equal(r.status, 500);
  assert.deepEqual(await r.json(), { error: "something broke here" });
  assert.equal(printed.length, 1);
  assert.match(printed[0]!, /no such file/);
  assert.ok(!printed[0]!.includes(id));
});
