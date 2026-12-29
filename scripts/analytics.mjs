import assert from "node:assert/strict";
import { gunzipSync } from "node:zlib";
import { chromium } from "playwright";
import { createServer } from "vite";

const browser = await chromium.launch({ args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });
try {
  for (const scenario of ["enabled", "blocked", "disabled", "sampled_out"]) {
    const server = await createServer({
      define: {
        "import.meta.env.VITE_POSTHOG_KEY": JSON.stringify(scenario === "disabled" ? "" : "phc_test"),
        "import.meta.env.VITE_POSTHOG_HOST": JSON.stringify("https://eu.i.posthog.com"),
        "import.meta.env.VITE_ANALYTICS_SAMPLE_RATE": JSON.stringify(scenario === "sampled_out" ? "0" : ""),
      },
      server: { host: "127.0.0.1", port: 0 },
    });
    await server.listen();
    const page = await browser.newPage({
      locale: "en-US",
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36",
    });
    try {
      const errors = [];
      const diagnostics = [];
      const events = [];
      let requests = 0;
      page.on("console", (msg) => {
        if (msg.type() !== "error" && msg.type() !== "warning") return;
        if (scenario === "blocked" && msg.location().url.includes("eu.i.posthog.com") &&
            msg.text().startsWith("Failed to load resource: net::ERR_BLOCKED_BY_CLIENT")) {
          diagnostics.push(msg.text());
        } else errors.push(msg.text());
      });
      page.on("pageerror", (error) => errors.push(error.message));
      await page.addInitScript(() => {
        // Exercise the production bot filter with a regular browser identity.
        Object.defineProperty(navigator, "webdriver", { value: false });
        Object.defineProperty(navigator, "userAgentData", { value: undefined });
        window.rejections = [];
        window.addEventListener("unhandledrejection", (e) => window.rejections.push(String(e.reason)));
      });
      await page.route(/\/ingest\/|\.posthog\.com\//, async (route) => {
        requests++;
        if (scenario === "blocked") return route.abort("blockedbyclient");
        const request = route.request();
        const body = request.postDataBuffer();
        if (body) {
          const data = body[0] === 31 ? gunzipSync(body).toString() : body.toString();
          const json = data.startsWith("[") || data.startsWith("{") ? data : Buffer.from(data, "base64").toString();
          events.push(...JSON.parse(json).batch);
        }
        await route.fulfill({ json: { status: 1 } });
      });
      const silent = scenario === "disabled" || scenario === "sampled_out";
      const ready = silent ? null : page.waitForRequest((req) => req.url().includes("eu.i.posthog.com"));
      await page.goto(server.resolvedUrls.local[0] + "?email=private-test#private-test");
      await page.waitForFunction(() => window.__archive);
      if (ready) await ready;
      await page.locator(".tabs button").nth(1).click();
      await page.evaluate(() => {
        const { store } = window.__archive;
        const s = store.getState();
        s.setTab("interior");
        s.setOverlay("index");
        s.openPart("raptor3");
        s.setPart({ placement: "context" });
        s.setPart({ placement: "context" });
        s.setBench({ firing: true });
        s.setBench({ firing: true });
        s.setBench({ slowMotion: true });
        for (let i = 1; i <= 100; i++) s.setBench({ flaps: i, gimbal: i, throttle: i / 100 });
        s.setBench({ firing: false });
        s.deploy();
        s.setLocale("es");
      });
      await page.waitForTimeout(silent ? 3500 : 1200);
      assert.equal(await page.evaluate(() => window.__archive.store.getState().locale), "es");

      assert.deepEqual(await page.evaluate(() => [document.cookie, ...Object.keys(localStorage), ...Object.keys(sessionStorage)]), ["", "starship.locale"]);
      await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide")));
      await page.waitForTimeout(500);
      assert.deepEqual(await page.evaluate(() => window.rejections), []);
      const names = events.map((e) => e.event);
      console.log(scenario, requests, names, { errors, diagnostics });
      assert.deepEqual(errors, []);
      assert.equal(requests > 0, !silent);
      if (scenario === "enabled") {
        assert.deepEqual(names.filter((name) => name !== "$web_vitals").sort(), [
          "$pageview", "$pageleave", "view_changed", "overlay_opened", "part_inspected",
          "part_inspected", "simulation_changed", "simulation_changed", "simulation_changed", "satellite_deployed", "language_changed",
        ].sort());
        assert.ok(names.includes("$web_vitals"));
        assert.deepEqual(events.filter((e) => e.event === "part_inspected").map(({ properties: p }) => [p.part_id, p.mode]),
          [["raptor3", "isolated"], ["raptor3", "in_context"]]);
        assert.ok(events.every(({ properties: p }) => p.initial_language === "en" && p.viewport === "desktop"));
        assert.ok(!JSON.stringify(events).includes("private-test"));
      }
    } finally {
      await page.close();
      await server.close();
    }
  }
} finally {
  await browser.close();
}
