import assert from "node:assert/strict";
import { test } from "node:test";
import { compare, line, type Told } from "./compare.ts";
const row = (who: string, b: number, kind: Told["kind"], right: number, first = false): Told => ({
  who,
  item: `b${b}-${kind}`,
  kind,
  right,
  cant: 5 - right,
  first,
});
test("shares add up, and the range is the same every time", () => {
  const rows = [
      row("a", 1, "plain", 5),
      row("a", 2, "confusing", 0),
      row("b", 1, "plain", 5),
      row("b", 2, "confusing", 2),
    ],
    l = line(rows);
  assert.equal(l["right %"], 60);
  assert.equal(l["can't tell %"], 40);
  assert.equal(l["wrong %"], 0);
  assert.ok(l.range[0] <= 60 && l.range[1] >= 60);
  assert.deepEqual(line(rows), l);
  assert.equal(line([]).voicemails, 0);
});
test("everybody right every time leaves no room in the range", () =>
  assert.deepEqual(line([row("a", 1, "plain", 5), row("b", 2, "plain", 5)]).range, [100, 100]));
test("one person's six answers don't count as six people", () => {
  const six = (who: string, right: number) => Array.from({ length: 6 }, (_, i) => row(who, i, "plain", right)),
    few = line([...six("a", 5), ...six("b", 0)]).range;
  assert.ok(few[1] - few[0] >= 90, `with two people it could be anything: ${few}`);
});
test("Gary is marked on the pitches people heard, and no others", () => {
  const c = compare(
    [row("a", 1, "confusing", 1, true), row("a", 1, "plain", 5)],
    [row("gary", 1, "confusing", 0, true), row("gary", 1, "plain", 5, true), row("gary", 2, "confusing", 5, true)],
  );
  assert.equal(c.all.gary.voicemails, 2);
  assert.equal(c.confusing.gary["right %"], 0);
  assert.equal(c["first one they heard"].people.voicemails, 1);
  assert.deepEqual(c["which way of saying it reached Linda more often"], {
    businesses: 1,
    people: { plain: 1, same: 0, confusing: 0 },
    gary: { plain: 1, same: 0, confusing: 0 },
  });
});
