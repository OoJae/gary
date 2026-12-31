import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const top = new URL("../", import.meta.url).pathname;
const kept = (() => {
  try {
    return new Set(
      execFileSync("git", ["ls-files"], { cwd: top, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).split(
        "\n",
      ),
    );
  } catch {
    return null;
  }
})();
// Being on this computer isn't enough: a file git ignores is a dead link for everybody else.
test(
  "every file the README points to is one that gets published",
  { skip: kept?.has("README.md") ? false : "not a git checkout" },
  () => {
    const links = [...readFileSync(`${top}README.md`, "utf8").matchAll(/\]\((?!https?:|#)([^)#]+)/g)].map((m) => m[1]!);
    assert.ok(links.length > 5);
    assert.deepEqual(
      links.filter((l) => !kept!.has(l)),
      [],
    );
  },
);
