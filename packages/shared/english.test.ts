import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { notEnglish, visible } from "./english.ts";

test("another language is noticed", () => {
  for (const t of [
    "Je suis plombier. Je répare les fuites et les chaudières en panne.",
    "Soy fontanero. Arreglo tuberías que gotean y calderas rotas.",
    "Mo jẹ́ oníṣẹ́ omi. Mo máa ń tún àwọn páìpù tó ń jò ṣe.",
    "我是水管工。我修理漏水的管道",
    "أنا سباك. أصلح الأنابيب",
    "Ich bin Klempner und repariere die Heizung für das Haus.",
    "Eu sou encanador e conserto uma caldeira.",
    "Я сантехник, чиню трубы",
    "Sono un idraulico e riparo gli scarichi per il quartiere",
  ])
    assert.ok(notEnglish(t), t);
});
test("English never is, whatever the trade", () => {
  for (const t of [
    "I'm a plombier. I fix leaking tuyaux and broken chaudières.",
    "I run a café in La Paz",
    "Plumber.",
    "🔧 🚿 🏠",
    "I teach el sistema, y'know, the violin thing",
    "SOC 2, SSO, SCIM",
    "Los Angeles la la land tours",
    "We sell pain au chocolat and une petite tarte",
  ])
    assert.ok(!notEnglish(t), t);
  let n = 0;
  for (const f of ["pitches", "fresh", "fresh2"]) {
    const d = JSON.parse(readFileSync(new URL(`../../evals/data/${f}.json`, import.meta.url), "utf8")) as {
      single: Array<{ pitch: string }>;
      companies: Array<{ pitch: string }>;
      pairs: Array<{ confusing: string; plain: string }>;
    };
    for (const t of [...d.single, ...d.companies]
      .map((p) => p.pitch)
      .concat(d.pairs.flatMap((p) => [p.confusing, p.plain]))) {
      n++;
      assert.ok(!notEnglish(t), t);
    }
  }
  assert.ok(n > 200, `${n} pitches`);
});
test("letters nobody can see are taken out", () =>
  assert.equal(visible("plu\u200bmber\ufeff bo\u00adiler"), "plumber boiler"));
