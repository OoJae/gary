/**
 * A copy of the front page that needs no computers: the recorded call, and being his wife. For when Gary's own site is down.
 *   node deploy/spare.ts OUT https://the-real-site
 * It works from any folder on any plain web host. Nothing on it can start a visit, and it says so.
 */
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { dirname, join } from "node:path";

const [out, live] = process.argv.slice(2);
if (!out || !live) throw new Error("where to, and what's the real site?");
const root = new URL("../", import.meta.url).pathname,
  put = async (to: string, text: string) => {
    await mkdir(dirname(join(out, to)), { recursive: true });
    await writeFile(join(out, to), text);
  };
/** Addresses start from this page's own folder, and plain hosts only call a file a script if its name ends in .js. */
const near = (s: string) =>
  s
    .replaceAll('"/', '"./')
    .replaceAll("(/fonts/", "(./fonts/")
    .replaceAll('"../packages/', '"./packages/')
    .replace(/(from "[^"]+)\.ts"/g, '$1.js"')
    .replaceAll('.ts"></script>', '.js"></script>');
for (const f of ["board", "call", "desk", "game", "sound", "strip"])
  await put(`${f}.js`, near(stripTypeScriptTypes(await readFile(`${root}web/${f}.ts`, "utf8"))));
await put(
  "packages/shared/strip.js",
  stripTypeScriptTypes(await readFile(`${root}packages/shared/strip.ts`, "utf8")).replace(
    /(from "[^"]+)\.ts"/g,
    '$1.js"',
  ),
);
await put(
  "spare.js",
  `import { firstCall } from "./call.js";\nimport { game } from "./game.js";\nconst live = () => { location.href = ${JSON.stringify(live)}; };\nfirstCall(live); void game(live);\n`,
);
await put("style.css", near(await readFile(`${root}web/style.css`, "utf8")));
for (const f of ["icon.svg", "card.jpg", "call.json", "game.json", "call"])
  await cp(`${root}web/${f}`, join(out, f), { recursive: true });
for (const [to, from] of [
  ["patrick-hand", "@fontsource/patrick-hand/files/patrick-hand-latin-400-normal"],
  ["overpass", "@fontsource-variable/overpass/files/overpass-latin-wght-normal"],
  ["overpass-mono", "@fontsource/overpass-mono/files/overpass-mono-latin-600-normal"],
]) {
  await mkdir(join(out, "fonts"), { recursive: true });
  await cp(`${root}node_modules/${from}.woff2`, join(out, `fonts/${to}.woff2`));
}

let html = await readFile(`${root}web/index.html`, "utf8");
const swap = (from: RegExp | string, to: string) => {
  const was = html;
  html = html.replace(from, to);
  if (was === html) throw new Error(`the page has changed: ${from}`);
};
swap(/<button class="go" id="start"[^]*?<\/button>/, `<a class="go" id="start" href="${live}">See if Gary's in</a>`);
swap(
  /<p class="lead">[^]*?<\/p>/,
  `<p class="lead">This is a recording, for when his computers are off. You can hear a call he made, and be his wife. To tell him what you do, you need the real one.</p>`,
);
swap(/<script>addEventListener[^]*?<\/script>\n/, "");
swap(/<div id="visit" hidden>[^]*?(?=<\/main>)/, "");
swap(/<p class="small counted">[^]*?<\/p>\n/, "");
swap(/<p class="privacy" data-privacy><\/p>/, "");
swap(/<script type="module" src="\/app\.ts"><\/script>/, '<script type="module" src="./spare.js"></script>');
await put("index.html", near(html.replaceAll("{{SITE}}", live)));
