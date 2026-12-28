// Render the social card from the real model into public/og.png.
// usage: node scripts/og.mjs     (dev server running; URL overrides http://localhost:5191/)
import { chromium } from "playwright";

const browser = await chromium.launch({ args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, locale: "en-US" });
await page.goto(process.env.URL ?? "http://localhost:5191/");
await page.waitForFunction(() => window.__archive, null, { timeout: 15_000 });
await page.addStyleTag({
  content: `
    .app { background: #f2f2f0 !important; }
    .app > :not(.viewport, .og) { display: none !important; }
    .viewport { left: 560px !important; transform: translateX(76px); }
    .og { position: absolute; inset: 0; padding: 56px 64px; color: #111; }
    .og b { display: block; font: 900 40px/1 Archivo, sans-serif; font-stretch: 62%; }
    .og h1 { position: absolute; left: 64px; bottom: 116px; margin: 0; font: 900 208px/0.86 Archivo, sans-serif; font-stretch: 62%; letter-spacing: -0.005em; text-transform: uppercase; }
    .og i { color: #d42a14; font-style: normal; }
    .og p { position: absolute; left: 64px; bottom: 56px; margin: 0; font: 700 24px/1 "Work Sans", sans-serif; letter-spacing: 0.04em; text-transform: uppercase; }`,
});
await page.evaluate(async () => {
  const card = document.createElement("div");
  card.className = "og";
  card.innerHTML = "<b>MPC</b><h1>Starship<br>Block 2<i>.</i></h1><p>Interactive 3D cutaway</p>";
  document.querySelector(".app").append(card);
  window.__archive.store.setState({ part: { id: "raptor3", placement: "isolated", display: "cutaway" } });
  await document.fonts.ready;
});
await page.waitForTimeout(400);
await page.evaluate(() => {
  for (let t = 0; t < 4; t += 1 / 30) window.__archive.viewer.advance(1 / 30);
});
await page.waitForTimeout(250);
await page.screenshot({ path: "public/og.png" });
await browser.close();
