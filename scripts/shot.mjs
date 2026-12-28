// Drive the real app in Chrome and save a PNG.
// usage: node scripts/shot.mjs <name> [--mobile] [--state '<json merged into the store>'] [--bench '<json>']
//        [--lang es] [--seconds 3] [--orbit az,el,zoom] [--js '<code run in page after settling>'] [--no-ui]
import { mkdirSync } from "node:fs";
import { parseArgs } from "node:util";
import { chromium } from "playwright";

const { values: o, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    mobile: { type: "boolean" },
    state: { type: "string", default: "{}" },
    bench: { type: "string", default: "{}" },
    lang: { type: "string", default: "en" },
    seconds: { type: "string", default: "3" },
    orbit: { type: "string" },
    js: { type: "string" },
    "no-ui": { type: "boolean" },
    size: { type: "string" },
    url: { type: "string", default: process.env.URL ?? "http://localhost:5191/" },
  },
});
const name = positionals[0] ?? "shot";
const [width, height] = (o.size ?? (o.mobile ? "390x844" : "1440x900")).split("x").map(Number);
const browser = await chromium.launch({ args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({
  viewport: { width, height },
  deviceScaleFactor: o.mobile ? 2 : 1,
  hasTouch: Boolean(o.mobile),
  isMobile: Boolean(o.mobile),
});
const problems = [];
page.on("console", (m) => ["error", "warning"].includes(m.type()) && problems.push(`${m.type()}: ${m.text()}`));
page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
await page.goto(o.url);
await page.waitForFunction(() => window.__archive, null, { timeout: 15_000 }).catch(async () => {
  console.log(["The app never started.", ...problems].join("\n"));
  await browser.close();
  process.exit(1);
});
if (o["no-ui"]) await page.addStyleTag({ content: ".app > :not(.viewport) { display: none !important; }" });
await page.evaluate(
  ({ state, bench, lang }) => {
    const { store } = window.__archive;
    const { mechanics, ...rest } = state;
    store.setState((s) => ({ locale: lang, ...rest, mechanics: { ...s.mechanics, ...mechanics }, bench: { ...s.bench, ...bench } }));
  },
  { state: JSON.parse(o.state), bench: JSON.parse(o.bench), lang: o.lang },
);
await page.waitForTimeout(350);
// Step the clock directly so slow GPUs still reach the settled pose.
await page.evaluate((s) => {
  const { viewer } = window.__archive;
  for (let t = 0; t < s; t += 1 / 30) viewer.advance(1 / 30);
}, Number(o.seconds));
if (o.orbit) {
  const [az = 0, el = 0, zoom = 1] = o.orbit.split(",").map(Number);
  await page.evaluate(
    ([a, e, z]) => {
      const { viewer } = window.__archive;
      viewer.rotate(a);
      viewer.goal.elevation += (e * Math.PI) / 180;
      viewer.zoom(z);
      for (let t = 0; t < 2.5; t += 1 / 30) viewer.advance(1 / 30);
    },
    [az, el, zoom],
  );
}
if (o.js) console.log(JSON.stringify(await page.evaluate(o.js)));
await page.waitForTimeout(250);
mkdirSync("shots", { recursive: true });
await page.screenshot({ path: `shots/${name}.png` });
if (problems.length) console.log([...new Set(problems)].slice(0, 12).join("\n"));
console.log(`shots/${name}.png`);
await browser.close();
