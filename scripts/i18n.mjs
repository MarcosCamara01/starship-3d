// Compare every catalogue with the English source: figures, leftovers and length.
// usage: node scripts/i18n.mjs [es fr ...]     The compiler already checks keys and counts.
import { readdirSync } from "node:fs";
import { en } from "../src/i18n/en.ts";

const translated = readdirSync(new URL("../src/i18n", import.meta.url)).map((f) => f.replace(".ts", "")).filter((l) => l !== "en" && l !== "index");

const wanted = process.argv.slice(2);
const flat = (node, path = [], out = new Map()) => {
  if (typeof node === "string") out.set(path.join("."), node);
  else if (typeof node === "function") out.set(path.join("."), node("07", "09"));
  else for (const [k, v] of Object.entries(node)) flat(v, [...path, k], out);
  return out;
};
/** "1,400", "1.400" and "1 400" are one figure; so are "12.6" and "12,6". */
const figures = (text) =>
  (text.replace(/(\d)[.,\s\u00a0\u202f](?=\d)/g, "$1").match(/\d+/g) ?? []).sort().join(" ");

let failed = 0;
const source = flat(en);
for (const locale of wanted.length ? wanted : translated) {
  const text = flat((await import(`../src/i18n/${locale}.ts`))[locale]);
  const same = [];
  for (const [path, original] of source) {
    const own = text.get(path);
    if (!own?.trim()) { failed++; console.log(`FAIL ${locale} ${path}: empty`); continue; }
    if (figures(original) !== figures(own)) {
      failed++;
      console.log(`FAIL ${locale} ${path}: figures differ\n     ${original}\n     ${own}`);
    }
    if (/—/.test(own)) { failed++; console.log(`FAIL ${locale} ${path}: em dash`); }
    if (own === original && /[a-z]{3}/i.test(original)) same.push(original);
  }
  console.log(`${locale}: ${text.size} texts, ${same.length} equal to English (check that each is meant):\n     ${[...new Set(same)].join(" | ")}`);
}
process.exit(failed ? 1 : 0);
