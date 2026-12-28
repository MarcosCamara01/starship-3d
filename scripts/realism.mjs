// URL=http://localhost:5191/ node scripts/realism.mjs before [view]
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const output = `shots/realism/${process.argv[2] ?? "current"}`;
mkdirSync(output, { recursive: true });
const cutaway = (id) => ({ part: { id, placement: "isolated", display: "cutaway" } });
const firing = { firing: true };
const views = {
  stack: {},
  chines: { state: { focus: "booster" }, camera: [7.6, 32, 7, 31, 57] },
  fairings: { state: { focus: "booster" }, camera: [19, 186, 8, 84, 98] },
  hull: { camera: [77.8, 84, 9, 29, 38], bench: { flaps: 24 } },
  fins: { state: { focus: "booster" }, camera: [67, 12, 24, 39, 107] },
  cluster: { state: { tab: "mechanics", mechanics: { view: "cluster", cutaway: false } }, bench: firing },
  raptor: { state: { tab: "mechanics" }, bench: firing },
  rvac: { state: cutaway("rvac"), bench: firing },
  truss: { state: { part: { id: "hotStage", placement: "isolated", display: "closed" } }, bench: { ...firing, stageSep: 0.12 } },
  thermal: { state: { tab: "controls" }, bench: { thermal: true } },
  tiles: { state: cutaway("tps") },
  staging: { bench: { ...firing, stageSep: 0.12 }, camera: [71, 54, 6, 32, 63] },
  separated: { bench: { ...firing, stageSep: 0.7 }, camera: [77, 54, 6, 51, 72] },
  exploded: { state: { part: { id: "tps", placement: "isolated", display: "exploded" } }, bench: { thermal: true } },
};
const browser = await chromium.launch({ args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });
for (const mobile of [false, true]) {
  const page = await browser.newPage({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    isMobile: mobile, hasTouch: mobile, deviceScaleFactor: mobile ? 2 : 1, locale: "en-US",
  });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
  await page.goto(process.env.URL ?? "http://localhost:5191/");
  await page.waitForFunction(() => window.__archive);
  await page.evaluate(async () => {
    await document.fonts.ready;
    const { viewer, store } = window.__archive;
    cancelAnimationFrame(viewer.raf);
    window.initial = store.getState();
  });
  for (const [name, view] of Object.entries(views)) {
    if (process.argv[3] && !new RegExp(process.argv[3]).test(name)) continue;
    await page.evaluate(({ state, bench }) => {
      const { store } = window.__archive;
      store.setState({ ...window.initial, ...state, bench: { ...window.initial.bench, ...bench } });
    }, view);
    await page.waitForTimeout(350);
    await page.evaluate(({ camera, mobile }) => {
      const { viewer } = window.__archive;
      viewer.invalidateLayout();
      viewer.advance(0);
      viewer.frame();
      if (camera) {
        const [y, az, el, desktopDistance, mobileDistance] = camera;
        viewer.goal.target.set(0, y, 0);
        viewer.goal.azimuth = az * Math.PI / 180;
        viewer.goal.elevation = el * Math.PI / 180;
        viewer.goal.distance = mobile ? mobileDistance : desktopDistance;
      }
      viewer.simulation.frame.time = 0;
      for (let i = 0; i < 32; i++) viewer.advance(0.1);
      const gl = viewer.renderer.getContext();
      if (gl.isContextLost() || gl.getError()) throw new Error("WebGL failure");
    }, { camera: view.camera, mobile });
    await page.screenshot({ path: `${output}/${mobile ? "mobile" : "desktop"}-${name}.png`, animations: "disabled" });
  }
  if (errors.length) throw new Error(errors.join("\n"));
  await page.close();
}
await browser.close();
console.log(output);
