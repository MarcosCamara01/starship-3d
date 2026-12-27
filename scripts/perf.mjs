// Frame cost of the heavy states in a real browser window size: median and p95 of the CPU+GPU time per frame.
// usage: node scripts/perf.mjs
import { chromium } from "playwright";
const states = {
  "stack idle orbit": [{}, {}],
  "booster firing": [{ focus: "booster" }, { firing: true }],
  "exploded stack": [{ tab: "exploded" }, {}],
  "raptor cutaway firing": [{ tab: "mechanics" }, { firing: true }],
  "raptor exploded firing": [{ part: { id: "raptor3", placement: "isolated", display: "exploded" } }, { firing: true }],
  "cluster firing sweep": [{ tab: "mechanics", mechanics: { view: "cluster", cutaway: false } }, { firing: true, gimbalSweep: true }],
  "pez": [{ part: { id: "pez", placement: "isolated", display: "cutaway" } }, {}],
};
const browser = await chromium.launch({ args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
await page.goto(process.env.URL ?? "http://localhost:5191/");
await page.waitForFunction(() => window.__archive, null, { timeout: 15_000 });
const gpu = await page.evaluate(() => {
  const gl = window.__archive.viewer.renderer.getContext();
  return gl.getParameter(gl.getExtension("WEBGL_debug_renderer_info").UNMASKED_RENDERER_WEBGL);
});
console.log(gpu);
for (const [name, [state, bench]] of Object.entries(states)) {
  const r = await page.evaluate(
    async ([state, bench]) => {
      const { store, viewer } = window.__archive;
      store.setState((s) => ({ part: null, tab: "exterior", focus: "stack", ...state, bench: { ...s.bench, firing: false, gimbalSweep: false, ...bench } }));
      await new Promise((r) => setTimeout(r, 300));
      const gl = viewer.renderer.getContext();
      const pixel = new Uint8Array(4);
      const times = [];
      for (let i = 0; i < 70; i++) {
        const t = performance.now();
        viewer.rotate(0.5);
        viewer.advance(1 / 60);
        // Reading a pixel waits for the GPU, so the time covers real drawing.
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        if (i >= 10) times.push(performance.now() - t);
      }
      times.sort((a, b) => a - b);
      const { calls, triangles } = viewer.renderer.info.render;
      return { median: times[30], p95: times[56], calls, triangles };
    },
    [state, bench],
  );
  console.log(`${name.padEnd(24)} median ${r.median.toFixed(1)} ms  p95 ${r.p95.toFixed(1)} ms  calls ${r.calls}  tris ${(r.triangles / 1e3).toFixed(0)}k (shadow pass included)`);
}
await browser.close();
