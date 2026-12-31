/**
 * Everything on Fly, from one blank Sprite.
 *   GARY_ORG=... node deploy/build.ts base --blank gary-blank2   install the desktop and the code on a blank Sprites 2 Sprite
 *   GARY_ORG=... node deploy/build.ts all --blank gary-blank2    make gary-mold, gary-original, linda-mold, porter, web and office from it, join them up, and send
 *       them today's code. Afterwards: people, judges, open
 *   GARY_ORG=... node deploy/build.ts code                       send new code to all of them
 *       Voices are on whenever Deepgram is connected to the Gary mold, and memos whenever Box is connected to the office
 *       --pretend for a scripted mind, to try the computers without Claude. Run it again without, to go back
 *   GARY_ORG=... node deploy/build.ts morning                    give the original Gary his morning now
 *   GARY_ORG=... node deploy/build.ts once --words "..." --need "whose ..."    tell the original, once and for good
 *   GARY_ORG=... node deploy/build.ts people                     put Linda's people in Pinecone
 *   GARY_ORG=... node deploy/build.ts listen [--shut]            open the listening test and print its link, or shut it
 *       --answers evals/private/listeners.json   bring the answers home, for evals/listeners.ts
 *   GARY_ORG=... node deploy/build.ts judges                     a private link for each partner company, and one for the hourly check
 *   GARY_ORG=... node deploy/build.ts keep                       bring home what can't be made again: the private links, first guesses, his diary, your takes
 *   GARY_ORG=... node deploy/build.ts check                      is everything well, and is anything left over?
 *   GARY_ORG=... node deploy/build.ts open | close               let the public in, or shut the door
 * Add --dry to see what it would do. It never deletes a Sprite and never touches one it doesn't name.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { api, copies, DRY, exec, find, grant, policy, put, remove } from "./sprites.ts";

const {
  values: o,
  positionals: [what = "check"],
} = parseArgs({
  allowPositionals: true,
  options: {
    blank: { type: "string", default: "gary-base" },
    dry: { type: "boolean" },
    voice: { type: "boolean" },
    box: { type: "boolean" },
    pretend: { type: "boolean" },
    words: { type: "string" },
    need: { type: "string" },
    shut: { type: "boolean" },
    answers: { type: "string" },
  },
});
const NODE = "/usr/bin/env node",
  APP = "/home/sprite/app";
/** Each mold carries a label of its own, and the label is what every permission below is written against. */
const ROLES = {
  "gary-mold": "gary",
  "gary-original": "gary-original",
  "linda-mold": "linda",
  "gary-porter": "gary-porter",
  "gary-web": "gary-web",
  "gary-office": "gary-office",
} as const;
type Name = keyof typeof ROLES;
/** A connector has one rule, and a Sprite must carry every label in it. So everyone who needs Claude shares a label, and so do the two who speak.
 *  In the dashboard: Anthropic asks for `uses-claude`, Pinecone for `uses-pinecone`, Deepgram for `gary-voice`, Box for `gary-office`. Copies inherit all of these.
 *  The first two connectors are shared with another project, whose Sprites carry the same two labels. */
const ALSO: Partial<Record<Name, string[]>> = {
  "gary-mold": ["uses-claude", "gary-voice"],
  "linda-mold": ["uses-claude", "gary-voice"],
  "gary-original": ["uses-claude"],
  "gary-porter": ["uses-claude", "uses-pinecone"],
};
const labelsOf = (name: Name) => [ROLES[name], ...(ALSO[name] ?? [])];
const NAMES = Object.keys(ROLES) as Name[];
const PORTER = "http://porter--gary-porter.sprite.internal";
const env = (e: Record<string, string>) => e;
const service = (main: string, port: number, extra: Record<string, string> = {}) => ({
  endpoint: { port, protocol: "http" },
  process: {
    argv: ["node", `sprites/${main}`],
    cwd: APP,
    env: env({ PORT: String(port), NODE_NO_WARNINGS: "1", ...(o.pretend ? { MIND: "pretend" } : {}), ...extra }),
  },
  restart: "always",
});
const servicesOf = (name: Name, marks: { gary: string; linda: string }): Record<string, unknown> =>
  ({
    "gary-mold": {
      desktop: { process: { argv: ["bash", "sprites/gary/desktop.sh"], cwd: APP }, restart: "always" },
      screen: service("gary/screen.ts", 6080),
      gary: service("gary/main.ts", 8081, { GARY_DISPLAY: ":1", HOME_PORT: "8085" }),
      // Where the original leaves his day. Copies have this door too, and refuse anyone who knocks.
      home: { endpoint: { port: 8085, protocol: "http" }, description: "The original Gary's day, once a morning" },
    },
    // No services at all. He wakes, writes, tells the mold and goes back to sleep; nobody can call him.
    "gary-original": {},
    "linda-mold": { linda: service("linda/main.ts", 8082) },
    "gary-porter": {
      porter: service("porter/main.ts", 8083, { GARY_CHECKPOINT: marks.gary, LINDA_CHECKPOINT: marks.linda }),
    },
    "gary-web": {
      http: service("web/main.ts", 8080, {
        PORTER_URL: PORTER,
        COUNTER_PORT: "8084",
        PUBLIC_URL: site,
        ...(o.voice ? { VOICE: "on" } : {}),
      }),
      // The same program, behind a second door. It has no public address, and only the office has a key to it.
      counter: { endpoint: { port: 8084, protocol: "http" }, description: "Takes the owner chose to publish" },
    },
    "gary-office": {
      http: service("web/main.ts", 8080, {
        OFFICE: "on",
        PORTER_URL: PORTER,
        COUNTER_URL: "http://counter--gary-web.sprite.internal",
        WEB_HOME: "/home/sprite/office",
        PUBLIC_URL: site,
        ...(o.voice ? { VOICE: "on" } : {}),
      }),
    },
  })[name]!;

/** The page's own address, for link previews and the pictures people share. */
let site = "";
const say = (s: string) => console.log(s);
const stamp = () => new Date().toISOString().replace(/[-:T]/g, "").slice(0, 12);

const SHUT = [{ domain: "*", action: "deny" }];
/** Only what runs on Fly. The scoring, its results and anything untracked stay here. */
async function sendCode(name: string) {
  const root = fileURLToPath(new URL("../", import.meta.url)),
    tar = join(mkdtempSync(join(tmpdir(), "gary-code-")), "app.tgz");
  const git = (...more: string[]) => {
    const l = spawnSync(
      "git",
      [
        "ls-files",
        "-z",
        ...more,
        "--",
        "package.json",
        "package-lock.json",
        "tsconfig.json",
        "packages",
        "sprites",
        "web",
        "deploy",
      ],
      { cwd: root, encoding: "utf8" },
    );
    if (l.status !== 0) throw new Error(`couldn't list the code: ${l.stderr}`);
    return l.stdout;
  };
  const left = git("--others", "--exclude-standard").split("\0").filter(Boolean);
  if (left.length) say(`  staying here, because git doesn't know them: ${left.join(", ")}`);
  const r = spawnSync("tar", ["--no-xattrs", "--exclude", "*.test.ts", "-czf", tar, "-C", root, "--null", "-T", "-"], {
    input: git(),
    encoding: "utf8",
    env: { ...process.env, COPYFILE_DISABLE: "1" },
  });
  if (r.status !== 0) throw new Error(`couldn't pack the code: ${r.stderr}`);
  // Uploads arrive owned by root. In his own folder he can still delete them; in /tmp he can't.
  await put(name, "/home/sprite/app.tgz", tar);
  await exec(
    name,
    `mkdir -p ${APP} && cd ${APP} && rm -rf packages sprites web deploy && tar xzf ~/app.tgz && rm -f ~/app.tgz && npm ci --omit=dev --no-audit --no-fund --silent && ${NODE} --version`,
  );
}
async function putServices(name: Name, marks = { gary: "", linda: "" }) {
  for (const [s, body] of Object.entries(servicesOf(name, marks)))
    await api("PUT", `/sprites/${name}/services/${s}`, body);
}
/** A saved copy of a mold's disk. Every Gary and Linda is made from one of these. */
async function mark(name: Name) {
  const id = `ready-${stamp()}`;
  await exec(name, "rm -rf ~/gary-desk ~/linda-desk ~/gary-life/saved.json; sync");
  await api("POST", `/sprites/${name}/checkpoint`, { id });
  say(`  ${name} saved as ${id}`);
  return id;
}

async function base() {
  if (!DRY && !(await find(o.blank!)))
    throw new Error(`there's no Sprite called ${o.blank}. Make a blank one with Sprites 2 on, then come back.`);
  say(`code on ${o.blank}`);
  await sendCode(o.blank!);
  say("desktop, browser and handwriting (a few minutes)");
  say(`  ${(await exec(o.blank!, `cd ${APP} && bash deploy/image/install-desktop.sh`)).trim().split("\n").at(-1)}`);
  await api("POST", `/sprites/${o.blank}/checkpoint`, { id: `base-${stamp()}` });
  say("saved");
}

async function all() {
  const saved = DRY
      ? [{ id: "base-dry" }]
      : await api<{ checkpoints?: Array<{ id: string }> } | Array<{ id: string }>>(
          "GET",
          `/sprites/${o.blank}/checkpoints`,
        ),
    list = (Array.isArray(saved) ? saved : (saved.checkpoints ?? []))
      .filter((c) => c.id.startsWith("base-"))
      .sort((a, b) => a.id.localeCompare(b.id));
  if (!list.length) throw new Error("run `base` first");
  for (const name of NAMES) {
    const there = await find(name),
      same = (l: string[]) => [...l].sort().join() === [...labelsOf(name)].sort().join();
    if (there) {
      if (!same(there.labels ?? [])) await api("PUT", `/sprites/${name}`, { labels: labelsOf(name) });
      say(`${name} is there`);
      continue;
    }
    await api("POST", `/sprites/${o.blank}/fork`, {
      id: list.at(-1)!.id,
      new_sprite_name: name,
      labels: labelsOf(name),
    });
    say(`${name} made`);
  }
  // Nobody here may reach the internet. Models, speech and Pinecone go through connectors, which add the keys on the way.
  await Promise.all(NAMES.map((name) => policy(name, SHUT)));
  say("doors locked");
  const given: Promise<void>[] = [],
    give = (...g: Parameters<typeof grant>) => {
      given.push(grant(...g));
    };
  give("web-to-porter", "porter", "gary-web", "gary-porter", "The page asks for visits");
  give("web-to-gary-screen", "screen", "gary-web", "gary", "The page shows Gary's screen, watch only");
  give("office-to-porter", "porter", "gary-office", "gary-porter", "Your own page asks for visits");
  give("office-to-gary-screen", "screen", "gary-office", "gary", "Your own page shows Gary's screen, watch only");
  give("office-to-counter", "counter", "gary-office", "gary-web", "The office publishes the takes you choose");
  give("porter-to-gary", "gary", "gary-porter", "gary", "The porter gives Gary someone to listen to");
  give("porter-to-linda", "linda", "gary-porter", "linda", "The porter gives Linda five people and hears her choice");
  if (!(await toldAlready()))
    give(
      "original-to-gary",
      "home",
      "gary-original",
      "gary",
      "The Gary who isn't a copy leaves his day for the copies",
    );
  give("gary-to-linda", "linda", "gary", "linda", "Gary leaves Linda one voicemail");
  for (const who of ["gary", "linda"])
    for (const can of ["fork", "destroy"])
      give(
        `porter-${can}-${who}`,
        `sprite.${can}`,
        "gary-porter",
        who,
        `The porter may ${can === "fork" ? "copy" : "destroy"} ${who}s. It holds no token`,
      );
  await Promise.all(given);
  say("permissions set");
  // These two stay up: one answers the public, the other sweeps up after them.
  for (const name of ["gary-porter", "gary-web"])
    await api("PUT", `/sprites/${name}`, { config: { auto_idle: false, max_cpus: 2, max_ram_gb: 2 } });
  // The disk they were made from may be days old.
  await code();
}
/** Once he's met someone, sending new code mustn't open the way back to the copies. */
const toldAlready = async () =>
  !DRY && (await exec("gary-original", "test -f ~/gary/once.json && echo told || echo not")).trim() === "told";
async function finish() {
  site = (await find("gary-web"))?.url ?? "";
  // Fly leaves a service alone when its settings haven't changed, so the molds would go on running the code from before.
  const ready = async (name: Name) => {
    await putServices(name);
    for (const s of Object.keys(servicesOf(name, { gary: "", linda: "" })))
      await api("POST", `/sprites/${name}/services/${s}/restart`);
    return mark(name);
  };
  const [gary, linda] = await Promise.all([ready("gary-mold"), ready("linda-mold")]);
  await Promise.all([putServices("gary-porter", { gary, linda }), putServices("gary-web"), putServices("gary-office")]);
  // Its address stays private: Fly signs in whoever opens it, and only the organization's admins get through.
  await api("PUT", "/sprites/gary-office", { url_settings: { auth: "sprite" } });
  // Never on the mold: a copy takes its mold's timetable with it, and every copy would have mornings.
  if (!(await toldAlready()))
    await api("PUT", "/sprites/gary-original/automations/morning", {
      when: { type: "cron", expression: "10 6 * * *", timezone: "Europe/London" },
      action: { type: "exec", argv: ["node", `${APP}/sprites/original/day.ts`], after: "sleep_if_woken", timeout: 600 },
    });
  if (o.box)
    await api("PUT", "/sprites/gary-office/automations/memos", {
      when: { type: "cron", expression: "*/5 * * * *", timezone: "UTC" },
      action: {
        type: "exec",
        argv: ["curl", "-sS", "-m", "280", "-X", "POST", "http://localhost:8080/api/office/check"],
        after: "sleep_if_woken",
        timeout: 290,
      },
    });
  await Promise.all(
    [
      ["gary-porter", "porter"],
      ["gary-web", "http"],
      ["gary-office", "http"],
    ].map(([n, s]) => api("POST", `/sprites/${n}/services/${s}/restart`)),
  );
  await check();
}
async function code() {
  // Stopped halfway, their doors would stay open.
  process.once("SIGINT", () => {
    say("stopping, and shutting the doors");
    void Promise.allSettled(NAMES.map((n) => policy(n, SHUT))).then((all) => {
      say(
        all.every((d) => d.status === "fulfilled")
          ? "shut. Run this again before 06:10, when the mold saves whatever is on its disk"
          : "some wouldn't shut. Run `check`",
      );
      process.exit(130);
    });
  });
  const done = await Promise.allSettled(
    NAMES.map(async (n) => {
      await policy(n, [{ include: "package-registries" }]);
      try {
        await sendCode(n);
        say(`code to ${n}`);
      } finally {
        await policy(n, SHUT);
      }
    }),
  );
  const failed = done.flatMap((d, i) =>
    d.status === "rejected" ? [`${NAMES[i]}: ${(d.reason as Error).message}`] : [],
  );
  if (failed.length)
    throw new Error(
      `the code didn't reach everyone, so nothing was restarted. Some have it on their disks though, and the mold saves its disk at 06:10, so run this again before then\n${failed.join("\n")}`,
    );
  await finish();
}

// What each one is connected to. The gateway's list also names everything Fly could connect, which proves nothing.
const connected = async (n: string) =>
  (
    await exec(
      n,
      `curl -sS -m 15 http://sprite.internal/v1/gateway/list | node -e 'let t="";process.stdin.on("data",d=>t+=d).on("end",()=>console.log((JSON.parse(t).connections??[]).map(c=>c.provider).sort().join(" ")))'`,
      30_000,
    )
  )
    .trim()
    .split(" ")
    .filter(Boolean);
/** What someone on the internet gets, from this machine, without signing in. */
const outside = async (n: string) => {
  const url = (await find(n))?.url;
  return url
    ? String(
        (await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(20_000) }).catch(() => ({ status: 0 })))
          .status,
      )
    : "none";
};
async function check() {
  if (DRY) return;
  const ask = async (n: string, url: string) =>
    exec(n, `curl -sS -m 15 ${url} || true`, 30_000)
      .then((s) => s.trim())
      .catch((e) => (e as Error).message);
  const speaks = o.voice ? ["deepgram"] : [],
    wants: Array<[Name, string[]]> = [
      ["gary-mold", ["anthropic", ...speaks]],
      ["linda-mold", ["anthropic", ...speaks]],
      ["gary-original", ["anthropic"]],
      ["gary-porter", ["anthropic", "pinecone"]],
      ["gary-office", o.box ? ["box"] : []],
    ];
  type Line = [ok: boolean, what: string];
  const is = async (what: string, ok: Promise<boolean>): Promise<Line[]> => [[await ok, what]];
  // All asked at once, and told in order. One that can't be asked is bad news, not a crash.
  const asked: Array<[string, Promise<Line[]>]> = [
    ...NAMES.map((n): [string, Promise<Line[]>] => [
      n,
      find(n).then((s) => [
        [!!s, `${n}: ${s?.status ?? "missing"}`],
        ...(s
          ? [[labelsOf(n).every((l) => s.labels?.includes(l)), `${n} carries ${labelsOf(n).join(", ")}`] as Line]
          : []),
      ]),
    ]),
    [
      "page",
      is(
        "the page answers and can reach the porter",
        ask("gary-web", "http://localhost:8080/healthz").then((t) => /"ok":true.*"porter":true/.test(t)),
      ),
    ],
    [
      "counter",
      is(
        "the office can reach the counter, and it only takes deliveries",
        ask("gary-office", "http://counter--gary-web.sprite.internal/api/takes").then((t) => /nothing here/.test(t)),
      ),
    ],
    [
      "office",
      outside("gary-office").then((c) => [
        [
          /^(302|303|307|401|403)$/.test(c),
          c === "0"
            ? "the office didn't answer from here, so whether strangers can open it is unknown"
            : "strangers can't open the office",
        ],
      ]),
    ],
    [
      "search",
      is(
        "the porter looks people up in Pinecone",
        ask("gary-porter", "http://localhost:8083/status").then((t) => /"search":"pinecone"/.test(t)),
      ),
    ],
    [
      "mold",
      is(
        "the Gary mold is a mold",
        ask("gary-mold", "http://localhost:8081/health").then((t) => /"role":"mold"/.test(t)),
      ),
    ],
    [
      "timetable",
      is(
        "the mold has no timetable for its copies to inherit",
        api<{ automations?: unknown[] } | unknown[]>("GET", "/sprites/gary-mold/automations").then(
          (m) => (Array.isArray(m) ? m : (m.automations ?? [])).length === 0,
        ),
      ),
    ],
    [
      "doors",
      Promise.all(
        NAMES.map(async (n) => ({
          n,
          rules: (await api<{ rules?: unknown[] }>("GET", `/sprites/${n}/policy/network`)).rules,
        })),
      ).then((all) => {
        const open = all
          .filter(
            (d) =>
              JSON.stringify(d.rules?.map((r) => Object.entries(r as object).sort())) !==
              JSON.stringify(SHUT.map((r) => Object.entries(r).sort())),
          )
          .map((d) => d.n);
        return [
          [
            !open.length,
            open.length ? `${open.join(", ")} can still reach the internet` : "all six have their doors shut",
          ],
        ];
      }),
    ],
    [
      "internet",
      is(
        "the page's computer can't reach the internet",
        ask("gary-web", "-o /dev/null -w '%{http_code}' https://example.com 2>&1").then((t) =>
          /resolve host|refused|reset|000/i.test(t),
        ),
      ),
    ],
    ...wants.map(([n, who]): [string, Promise<Line[]>] => [
      `${n}'s connections`,
      connected(n).then((has) => {
        const lacks = who.filter((w) => !has.includes(w));
        return [
          [
            !lacks.length,
            `${n} is connected to ${has.join(", ") || "nothing"}${lacks.length ? `, and needs ${lacks.join(" and ")}` : ""}`,
          ],
        ];
      }),
    ]),
    // Being allowed to use a connection says nothing about the key behind it. Listing models or indexes costs nothing.
    ...(
      [
        ["Claude", "anthropic", "/v1/models?limit=1", "anthropic-version", "2023-06-01"],
        ["Pinecone", "pinecone", "/indexes", "x-pinecone-api-version", "2026-10"],
      ] as const
    ).map(([who, provider, path, header, version]): [string, Promise<Line[]>] => [
      `${who}'s key`,
      exec(
        "gary-porter",
        `cd ${APP} && ${NODE} --input-type=module -e 'import { connector } from "./sprites/common/gateway.ts"; const at = await connector("${provider}"); console.log(at ? (await fetch(at + "${path}", { headers: { "${header}": "${version}" }, signal: AbortSignal.timeout(15000) })).status : "no connection")'`,
        30_000,
      ).then((t) => {
        const got = t.trim().split("\n").at(-1);
        return [
          [got === "200", `${who} accepts the key behind its connection${got === "200" ? "" : ` (answered: ${got})`}`],
        ];
      }),
    ]),
    [
      "the page's connections",
      is(
        "the public page's computer holds no connections",
        connected("gary-web").then((has) => has.length === 0),
      ),
    ],
    ...(["gary-mold", "linda-mold", "gary-porter"] as const).map((n): [string, Promise<Line[]>] => [
      n,
      api("GET", `/sprites/${n}/services`).then((s) => {
        const fake = JSON.stringify(s).includes('"MIND":"pretend"');
        return [[!fake || !!o.pretend, `${n} thinks with ${fake ? "a script" : "Claude"}`]];
      }),
    ]),
  ];
  let bad = 0;
  for (const lines of asked.map(([w, p]) =>
    p.catch((e): Line[] => [[false, `${w}: couldn't ask. ${(e as Error).message.slice(0, 200)}`]]),
  ))
    for (const [ok, s] of await lines) {
      if (!ok) bad++;
      say(`${ok ? "ok  " : "BAD "} ${s}`);
    }
  const [left, today] = await Promise.all([copies(), ask("gary-porter", "http://localhost:8083/status")]);
  const spares = (() => {
    try {
      const s = JSON.parse(today).spares as { gary: number; linda: number };
      return s.gary + s.linda;
    } catch {
      return 0;
    }
  })();
  say(
    `     ${left.length} copies exist right now${left.length ? `: ${left.join(", ")}` : ""}. ${spares} of them are spares, asleep until someone comes`,
  );
  say(`     porter: ${today.slice(0, 160)}`);
  process.exitCode = bad ? 1 : 0;
}
async function door(auth: "public" | "sprite") {
  await api("PUT", "/sprites/gary-web", { url_settings: { auth } });
  say(`${auth === "public" ? "open to everyone" : "closed"}: ${(await find("gary-web"))?.url ?? ""}`);
}
async function people() {
  say(await exec("gary-porter", `cd ${APP} && ${NODE} deploy/people.ts`));
}

async function morning() {
  say(await exec("gary-original", `cd ${APP} && ${NODE} sprites/original/day.ts`));
}

const KEPT = new URL("../evals/private/kept/", import.meta.url).pathname;
/** Git ignores this folder. Listeners' answers aren't in it: they can ask for those to be deleted, and a copy here wouldn't know. */
async function keep() {
  mkdirSync(KEPT, { recursive: true, mode: 0o700 });
  for (const [n, f] of [
    ["gary-web", "web/judge-links"],
    ["gary-web", "web/guesses.jsonl"],
    ["gary-web", "web/published.json"],
    ["gary-original", "gary/diary.jsonl"],
    ["gary-office", "office/takes.jsonl"],
    ["gary-office", "office/office.json"],
  ] as const) {
    const text = await exec(n, `cat ~/${f} 2>/dev/null || true`);
    if (!text) {
      say(`${n} has no ${f} yet`);
      continue;
    }
    writeFileSync(join(KEPT, f.replace("/", "-")), text, { mode: 0o600 });
    say(`kept ${f} from ${n}, ${text.trim().split("\n").length} lines`);
  }
}
/** Links that skip the queue. Asking again prints the same ones, and sending new code keeps them. If the page's computer has none and we've kept some, those go back. */
async function judges() {
  const mine = join(KEPT, "web-judge-links");
  if (
    !DRY &&
    existsSync(mine) &&
    (await exec("gary-web", "test -s ~/web/judge-links && echo has || echo none")).trim() === "none"
  ) {
    await put("gary-web", "/home/sprite/kept-links", mine);
    await exec("gary-web", "umask 077; cat ~/kept-links > ~/web/judge-links && rm -f ~/kept-links");
    say("put the old links back");
  }
  const names = ["fly", "box", "pinecone", "workos", "deepgram", "watch"];
  const kept = await exec(
      "gary-web",
      `umask 077; touch ~/web/judge-links; for n in ${names.join(" ")}; do grep -q "^$n " ~/web/judge-links || echo "$n $(head -c 12 /dev/urandom | base64 | tr '+/' '-_')" >> ~/web/judge-links; done; cat ~/web/judge-links`,
    ),
    url = (await find("gary-web"))?.url;
  for (const l of kept.trim().split("\n")) {
    const [name, key] = l.split(" ");
    say(name === "watch" ? `for the hourly check, as the secret GARY_INVITE: ${key}` : `${name}: ${url}/#k=${key}`);
  }
}
/** People do Gary's job at /listen. Only someone with the link can start, and opening it again keeps the same link. */
async function listen() {
  if (o.answers) {
    const kept = (await exec("gary-web", "cat ~/web/listeners.json 2>/dev/null || echo '[]'")).trim(),
      all = JSON.parse(kept) as Array<{ answers: unknown[] }>;
    mkdirSync(dirname(o.answers), { recursive: true });
    writeFileSync(o.answers, kept, { mode: 0o600 });
    say(
      `${all.filter((l) => l.answers.length === 6).length} people finished and ${all.filter((l) => l.answers.length > 0 && l.answers.length < 6).length} stopped partway. Saved to ${o.answers}`,
    );
    return;
  }
  if (o.shut) {
    await exec("gary-web", "rm -f ~/web/listen-key");
    say("the listening test is shut. Listeners can still take their answers out");
    return;
  }
  const key = (
    await exec(
      "gary-web",
      "test -s ~/web/listen-key || (umask 077; head -c 12 /dev/urandom | base64 | tr '+/' '-_' > ~/web/listen-key); cat ~/web/listen-key",
    )
  ).trim();
  say(`send people this link: ${(await find("gary-web"))?.url}/listen#k=${key}`);
}

/**
 * His last morning has already gone to the copies. From here on, nothing of his does.
 * If it stops halfway, run it again with the same words. Whatever has happened already stays as it was, and it carries on from there.
 */
async function once() {
  if (!o.words || !o.need) throw new Error("what do you do (--words), and who needs you (--need)?");
  const dir = mkdtempSync(join(tmpdir(), "gary-once-")),
    hand = async (name: string, body: unknown) => {
      const f = join(dir, "x.json");
      writeFileSync(f, JSON.stringify(body));
      await put(name, "/home/sprite/once-in.json", f);
    };
  if (!DRY && (await exec("gary-porter", "test -f ~/porter/once.json && echo done || echo not")).trim() === "done")
    throw new Error("he's already been told, and she's already chosen. That was the deal");
  await hand("gary-porter", { need: o.need });
  say(
    `Linda's five, sealed:\n${await exec("gary-porter", `cd ${APP} && ${NODE} sprites/porter/once.ts seal /home/sprite/once-in.json`)}`,
  );
  // A bad morning after this could reach every copy, so the way out is closed before he's told.
  await remove("/sprites/gary-original/automations/morning");
  await remove("/service-grants/home/original-to-gary");
  say("he can't reach the copies any more");
  let said = DRY ? "" : await exec("gary-original", "cat ~/gary/once.json 2>/dev/null || true");
  if (said.trim()) say("he's been told already, so only his wife is left. What he heard is below");
  else {
    await hand("gary-original", { words: o.words });
    said = await exec("gary-original", `cd ${APP} && ${NODE} sprites/original/once.ts /home/sprite/once-in.json`);
  }
  if (DRY) return;
  say(said);
  await hand("gary-porter", JSON.parse(said.trim().split("\n").at(-1)!));
  say(await exec("gary-porter", `cd ${APP} && ${NODE} sprites/porter/once.ts decide /home/sprite/once-in.json`));
  await api("POST", "/sprites/gary-original/checkpoint", { id: `told-${stamp()}` });
  say("saved, and back to sleep");
}

const jobs: Record<string, () => Promise<unknown>> = {
  base,
  all,
  code,
  people,
  morning,
  once,
  keep,
  check,
  listen,
  judges,
  open: () => door("public"),
  close: () => door("sprite"),
};
if (!jobs[what]) throw new Error(`no job called ${what}`);
// Found out rather than remembered: sending new code without the flag used to be all it took to strike him dumb.
if (!DRY && ["all", "code", "check"].includes(what)) {
  const has = (n: Name, provider: string) =>
    connected(n)
      .catch((e) => {
        if (what === "all") return [] as string[];
        throw e;
      })
      .then((c) => c.includes(provider));
  [o.voice, o.box] = await Promise.all([o.voice || has("gary-mold", "deepgram"), o.box || has("gary-office", "box")]);
}
await jobs[what]!();
