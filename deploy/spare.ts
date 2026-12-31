/**
 * A copy of the front page that needs no computers: the recorded call, and being his wife. For when Gary's own site is down.
 *   node deploy/spare.ts OUT https://the-real-site https://where-this-one-goes
 * It works from any folder on any plain web host. Nothing on it can start a visit, and it says so.
 * GitHub makes it again and puts it on Pages whenever the front page changes (.github/workflows/spare.yml).
 */
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { dirname, join } from "node:path";

const [out, live, own] = process.argv.slice(2).map((a) => a.replace(/\/$/, ""));
if (!out || !live || !own) throw new Error("where to, what's the real site, and where will this one be?");
const root = new URL("../", import.meta.url).pathname,
  put = async (to: string, text: string) => {
    await mkdir(dirname(join(out, to)), { recursive: true });
    await writeFile(join(out, to), text);
  };
/** Stops if the page has changed so much that this copy would say something untrue. */
const swap = (text: string, from: RegExp | string, to: string) => {
  const now = text.replace(from, () => to);
  if (now === text) throw new Error(`the page has changed: ${from}`);
  return now;
};
/** Addresses start from this page's own folder, and plain hosts only call a file a script if its name ends in .js. */
const near = (s: string) =>
  s
    .replaceAll('"/', '"./')
    .replaceAll("(/fonts/", "(./fonts/")
    .replaceAll('"../packages/', '"./packages/')
    .replace(/(from "[^"]+)\.ts"/g, '$1.js"')
    .replaceAll('.ts"></script>', '.js"></script>');
for (const f of ["board", "call", "desk", "game", "sound", "strip"]) {
  let code = await readFile(`${root}web/${f}.ts`, "utf8");
  if (f === "game") {
    // Nobody here to count first guesses.
    code = swap(code, / {6}try \{\n {8}const res = await fetch\("\/api\/guess"[^]*?\n {6}\}\n/, "");
    code = swap(code, "Now tell Gary what you do", "See if Gary’s in");
  }
  if (f === "call") code = swap(code, "Now tell him what you do", "See if Gary’s in");
  await put(`${f}.js`, near(stripTypeScriptTypes(code)));
}
await put(
  "packages/shared/strip.js",
  stripTypeScriptTypes(await readFile(`${root}packages/shared/strip.ts`, "utf8")).replace(
    /(from "[^"]+)\.ts"/g,
    '$1.js"',
  ),
);
await put(
  "spare.js",
  `import { firstCall } from "./call.js";
import { game } from "./game.js";
const live = () => { location.href = ${JSON.stringify(live)}; };
firstCall(live);
game(live).catch(() => { document.getElementById("play").hidden = true; });
// A tap that came before this was ready still counts.
removeEventListener("click", globalThis.early);
if (globalThis.tapped) { tapped.ariaBusy = null; tapped.click(); }
`,
);
// The main button is a link here.
await put(
  "style.css",
  `${near(await readFile(`${root}web/style.css`, "utf8"))}a.go{text-align:center;text-decoration:none}\n`,
);
for (const f of ["icon.svg", "call.json", "game.json", "call"])
  await cp(`${root}web/${f}`, join(out, f), { recursive: true });
await cp(`${root}web/card-recording.jpg`, join(out, "card.jpg"));
for (const [to, from] of [
  ["patrick-hand", "@fontsource/patrick-hand/files/patrick-hand-latin-400-normal"],
  ["overpass", "@fontsource-variable/overpass/files/overpass-latin-wght-normal"],
  ["overpass-mono", "@fontsource/overpass-mono/files/overpass-mono-latin-600-normal"],
]) {
  await mkdir(join(out, "fonts"), { recursive: true });
  await cp(`${root}node_modules/${from}.woff2`, join(out, `fonts/${to}.woff2`));
}

let html = await readFile(`${root}web/index.html`, "utf8");
const page = (from: RegExp | string, to: string) => (html = swap(html, from, to));
page("<title>Gary Has Never Heard This</title>", "<title>Gary Has Never Heard This: a recording</title>");
page(
  /(?<=<meta name="description" content=")[^"]*/,
  "A recording of Gary, an AI stranger, for when his computers are off.",
);
page(
  /(?<=<meta property="og:description" content=")[^"]*/,
  "A recording, for when his computers are off. Hear him tell his wife about somebody he’s just met.",
);
// Searches should find the real one.
page('<meta name="theme-color"', '<meta name="robots" content="noindex">\n<meta name="theme-color"');
page(/<button class="go" id="start"[^]*?<\/button>/, `<a class="go" id="start" href="${live}">See if Gary’s in</a>`);
page(
  /<p class="lead">[^]*?<\/p>/,
  `<p class="lead">Gary is an AI stranger. You tell him what you do, he tells his wife, and she picks who needs you. This is a recording, for when his computers are off. Hear a call he made, or be his wife. To tell him what you do, you need the real one.</p>`,
);
page(
  "He lives on a computer copied for one visitor. When you’ve finished, it’s destroyed.",
  "The real one lives on a computer copied for one visitor. When that visitor has finished, it’s destroyed.",
);
page(
  "So every Gary is a new computer, copied from one that has never met anyone. What he knows about you is a file",
  "So on the real site every Gary is a new computer, copied from one that has never met anyone. What he hears about you goes in a file",
);
page("<p>You say who needs you first.", "<p>On the real site, you say who needs you first.");
page(
  "Gary needs JavaScript to hear you. Turn it on for this page and he’ll listen.",
  "The call and the game need JavaScript. Turn it on for this page to try them.",
);
page(
  "<p>Real. Your Gary and his wife",
  "<p>Real, but none of them is behind this page. On the real site, your Gary and his wife",
);
page('closest("#start,#call-play")', 'closest("#call-play")');
page(/<div id="visit" hidden>[^]*?(?=<\/main>)/, "");
for (const part of ["mine", "takes"]) page(new RegExp(` *<section class="${part}"[^]*?</section>\\n`), "");
// His diary sits beside this on the real one.
page('<div class="wide two">', '<div class="wide">');
page(/ *<p class="small counted">[^]*?<\/p>\n/, "");
page(/ *<p class="privacy" data-privacy><\/p>\n/, "");
page(
  /(?<=<p class="privacy">)Everyone gets three visits an hour[^]*?(?=<\/p>)/,
  'This copy sits on GitHub, which keeps a record of your internet address for security (<a href="https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages">what it says</a>). The page itself sets no cookies and keeps nothing about you.',
);
page(/<script type="module" src="\/app\.ts"><\/script>/, '<script type="module" src="./spare.js"></script>');
await put("index.html", near(html.replaceAll("{{SITE}}", own)));
