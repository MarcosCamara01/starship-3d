// Visual acceptance run: every state named in the brief, desktop and mobile, through the real app.
// usage: node scripts/gallery.mjs [filter-regex] [--lang es]   -> shots/gallery/*.png and contact sheets, or shots/gallery-es/
import { mkdirSync, readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { chromium } from "playwright";

const part = (id, display, extra = {}, bench = {}, placement = "isolated") => ({
  state: { part: { id, placement, display }, ...extra },
  bench,
});
const run = { firing: true };
const STATES = {
  "exterior-stack": { state: { focus: "stack" } },
  "exterior-ship": { state: { focus: "ship" } },
  "exterior-booster": { state: { focus: "booster" }, bench: run },
  "exploded-stack": { state: { tab: "exploded" } },
  "exploded-ship": { state: { tab: "exploded", explodedFocus: "ship" } },
  "mech-raptor": { state: { tab: "mechanics" }, bench: run },
  "mech-cluster": { state: { tab: "mechanics", mechanics: { view: "cluster", cutaway: false } } },
  "mech-cluster-inner": { state: { tab: "mechanics", mechanics: { view: "cluster", cutaway: false }, engineGroup: "inner" }, bench: { gimbal: 8 } },
  "mech-flap": { state: { tab: "mechanics", mechanics: { view: "flapDrive", cutaway: true } } },
  "interior-payload": { state: { tab: "interior", interior: "payload" } },
  "interior-tanks": { state: { tab: "interior", interior: "tanks" } },
  "interior-engines": { state: { tab: "interior", interior: "engines" } },
  "controls": { state: { tab: "controls" }, bench: { firing: true, stageSep: 0.6, flaps: 40, gridFins: 20 } },
  "controls-thermal": { state: { tab: "controls" }, bench: { thermal: true } },
  "raptor-closed": part("raptor3", "closed"),
  "raptor-cut-run": part("raptor3", "cutaway", { labels: true }, { ...run, gimbal: 6 }),
  "raptor-exp-run": part("raptor3", "exploded", { labels: true }, run),
  "turbopump-cut": part("turbopump", "cutaway", { labels: true }),
  "turbopump-exp": part("turbopump", "exploded"),
  "rvac-cut": part("rvac", "cutaway"),
  "cluster-cut": part("cluster", "cutaway"),
  "cluster-exp": part("cluster", "exploded"),
  "flap-exp": part("flapDrive", "exploded"),
  "gridfin": part("gridFin", "closed", {}, { gridFins: 20 }),
  "gridfin-exp": part("gridFin", "exploded"),
  "tps-cut": part("tps", "cutaway", { labels: true }),
  "tps-exp-hot": part("tps", "exploded", {}, { thermal: true }),
  "hotstage-sep": part("hotStage", "closed", {}, { stageSep: 1 }),
  "pez-cut": part("pez", "cutaway"),
  "chamber": part("chamber", "cutaway"),
  "tvc": part("tvc", "closed", {}, { gimbal: 8 }),
  "ctx-nose": part("nose", "cutaway", {}, {}, "context"),
  "ctx-fwdflaps": part("fwdFlaps", "closed", {}, { flaps: 40 }, "context"),
  "ctx-boosterlox": part("boosterLox", "cutaway", {}, {}, "context"),
  "ctx-cluster": part("cluster", "closed", {}, run, "context"),
  "sec-enginebay": part("shipEngineBay", "cutaway"),
};
const VIEWPORTS = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  mobile: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};
const { values: { lang }, positionals } = parseArgs({ allowPositionals: true, options: { lang: { type: "string" } } });
const filter = new RegExp(positionals[0] ?? ".");
const out = lang ? `shots/gallery-${lang}` : "shots/gallery";
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });
const problems = new Set();

async function lane(kind, names) {
  const page = await browser.newPage(VIEWPORTS[kind]);
  page.on("console", (m) => ["error", "warning"].includes(m.type()) && problems.add(`${kind}: ${m.text()}`));
  page.on("pageerror", (e) => problems.add(`${kind}: ${e.message}`));
  await page.goto(process.env.URL ?? "http://localhost:5191/");
  await page.waitForFunction(() => window.__archive, null, { timeout: 20_000 });
  const initial = await page.evaluate((locale) => {
    window.__archive.store.setState({ locale });
    const s = window.__archive.store.getState();
    return Object.fromEntries(Object.entries(s).filter(([, v]) => typeof v !== "function"));
  }, lang ?? "en");
  for (const name of names) {
    const { state = {}, bench = {} } = STATES[name];
    await page.evaluate(
      ({ initial, state, bench }) => {
        const { store } = window.__archive;
        store.setState({ ...initial, ...state, bench: { ...initial.bench, ...bench } });
      },
      { initial, state, bench },
    );
    await page.waitForTimeout(450);
    const overflow = await page.evaluate(() => {
      for (let t = 0; t < 3.2; t += 1 / 30) window.__archive.viewer.advance(1 / 30);
      return document.documentElement.scrollWidth - innerWidth;
    });
    if (overflow > 0) problems.add(`${kind}/${name}: page is ${overflow}px too wide`);
    await page.screenshot({ path: `${out}/${kind}-${name}.png` });
  }
  await page.close();
}

const names = Object.keys(STATES).filter((n) => filter.test(n));
const half = Math.ceil(names.length / 2);
await Promise.all(
  Object.keys(VIEWPORTS).flatMap((k) => [lane(k, names.slice(0, half)), lane(k, names.slice(half))]),
);

for (const [kind, columns, width, perSheet] of [["desktop", 3, 640, 9], ["mobile", 6, 300, 12]]) {
  for (let i = 0; i * perSheet < names.length; i++) {
    const cells = names.slice(i * perSheet, (i + 1) * perSheet).map((n) => {
      const src = readFileSync(`${out}/${kind}-${n}.png`).toString("base64");
      return `<figure><img src="data:image/png;base64,${src}"><figcaption>${n}</figcaption></figure>`;
    });
    const page = await browser.newPage({ viewport: { width: columns * width, height: 600 } });
    await page.setContent(
      `<style>body{margin:0;display:grid;grid-template-columns:repeat(${columns},1fr);gap:4px;background:#333;color:#fff;font:14px sans-serif}figure{margin:0}img{width:100%;display:block}</style>${cells.join("")}`,
    );
    await page.screenshot({ path: `${out}/_${kind}-${i}.png`, fullPage: true });
    await page.close();
  }
}
await browser.close();
console.log(problems.size ? [...problems].join("\n") : "no console errors, no overflow");
