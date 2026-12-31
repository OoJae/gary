/**
 * Opens the page in a real browser and makes one visit, the way a person does. The tests never run what's in web/, so run this after changing it.
 *   npm run page                  needs Chrome, or CHROME=/path/to/one
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { program, type Program } from "../sprites/local.ts";

const chrome = [
  process.env.CHROME,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].find((p) => p && existsSync(p));
if (!chrome) {
  console.error("There's no Chrome here. Say where it is: CHROME=/path/to/chrome npm run page");
  process.exit(1);
}
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

const home = await mkdtemp(join(tmpdir(), "page-")),
  running: Program[] = [];
const browser = spawn(
  chrome,
  [
    "--headless=new",
    "--disable-gpu",
    "--no-first-run",
    "--mute-audio",
    "--remote-debugging-port=0",
    `--user-data-dir=${join(home, "chrome")}`,
    "about:blank",
  ],
  { stdio: "ignore" },
);
try {
  const porter = await program("porter", {
    FLEET: "local",
    MIND: "pretend",
    PRETEND_MS: "20",
    PACE: "0",
    PORTER_HOME: join(home, "porter"),
  });
  running.push(porter);
  const web = await program("web", { PORTER_URL: porter.base, WEB_HOME: join(home, "web") });
  running.push(web);

  // Chrome writes down which port it took.
  let port = "";
  for (let i = 0; !port && i < 100; i++) {
    port = (await readFile(join(home, "chrome/DevToolsActivePort"), "utf8").catch(() => "")).split("\n")[0]!;
    if (!port) await pause(100);
  }
  const tabs = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()) as Array<{
    type: string;
    webSocketDebuggerUrl: string;
  }>;
  const line = new WebSocket(tabs.find((t) => t.type === "page")!.webSocketDebuggerUrl);
  await new Promise((r) => (line.onopen = r));
  const waiting = new Map<number, (result: any) => void>(),
    broke: string[] = [];
  let n = 0;
  line.onmessage = (m) => {
    const d = JSON.parse(String(m.data));
    waiting.get(d.id)?.(d.result);
    if (d.method === "Runtime.exceptionThrown")
      broke.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text);
  };
  const ask = (method: string, params = {}) =>
    new Promise<any>((r) => {
      waiting.set(++n, r);
      line.send(JSON.stringify({ id: n, method, params }));
    });
  const run = async (js: string) =>
    (await ask("Runtime.evaluate", { expression: js, returnByValue: true })).result?.value;
  const until = async (what: string, js: string) => {
    for (const t = Date.now(); !(await run(js)); await pause(100))
      if (Date.now() - t > 20_000) throw new Error(`never happened: ${what}. ${broke.join(" ")}`);
  };
  const seen = (id: string) => `!!document.getElementById("${id}")?.offsetParent`;
  const say = (id: string, words: string) =>
    run(
      `document.getElementById("${id}").value = ${JSON.stringify(words)}; document.getElementById("${id}-form").requestSubmit()`,
    );

  await ask("Runtime.enable");
  await ask("Page.enable");
  await ask("Page.navigate", { url: web.base });
  await until("the front page", seen("start"));
  await pause(500);
  await run(`document.getElementById("start").click()`);
  await until("What do you do?", seen("pitch"));
  await say("pitch", "I'm a plumber. I fix leaking pipes and broken boilers.");
  await until("Who needs you?", seen("need"));
  await say("need", "whose boiler is broken");
  await until("the result", seen("result"));
  const result = String(await run(`document.getElementById("call").innerText`));
  assert.match(result, /whose boiler is broken/);
  assert.match(result, /leaking pipes/);
  assert.deepEqual(broke, []);
  console.log(
    `ok   from the front page to the result, and nothing broke. It says: ${await run(`document.getElementById("call-title").textContent`)}`,
  );
} catch (e) {
  console.error(`BAD  ${(e as Error).message}`);
  process.exitCode = 1;
} finally {
  const gone = new Promise((r) => browser.once("exit", r));
  browser.kill();
  await gone;
  await Promise.all(running.map((p) => p.stop()));
  await rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
