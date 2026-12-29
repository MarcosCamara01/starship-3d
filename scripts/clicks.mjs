// Acceptance by real input: clicks, drags and keys, then reads what the page and the clock did.
// usage: node scripts/clicks.mjs [engine] [camera] [review] [controls] [clearance] [fittings] [panels[:de]] [languages] [theme]   (none = all)
import { chromium } from "playwright";
const browser = await chromium.launch({ args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });
let failed = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name} ${detail}`);
};
/** English unless the case says otherwise, because most cases find controls by their English names. */
const open = async (options) => {
  const page = await browser.newPage({ locale: "en-US", ...options });
  page.setDefaultTimeout(4000);
  page.on("pageerror", (e) => check("no page error", false, e.message));
  await page.goto(process.env.URL ?? "http://localhost:5191/", { timeout: 20_000 });
  await page.waitForFunction(() => window.__archive, null, { timeout: 20_000 });
  await page.waitForTimeout(700);
  return page;
};
const tele = (page) => page.evaluate(() => window.__archive.viewer.simulation.telemetry());
const cam = (page) => page.evaluate(() => window.__archive.viewer.camera.position.toArray());
const dist = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));

async function engine() {
  const page = await open({ viewport: { width: 1440, height: 900 } });
  check("shaft rests at 0", (await tele(page)).shaftDegrees === 0);
  await page.getByRole("button", { name: "Mechanics" }).click();
  // The old view stays up while the engine is built.
  await page.waitForFunction(() => window.__archive.viewer.view.stage.kind === "assembly");
  // Sample the clock inside the page, so CDP latency does not count.
  const ramp = await page.evaluate(async () => {
    const { viewer } = window.__archive;
    const fire = [...document.querySelectorAll("button")].find((b) => b.textContent.includes("Fire engines") && b.offsetParent);
    const until = (test) =>
      new Promise((done) => {
        const t0 = performance.now();
        const off = viewer.onFrame(() => {
          if (!test(viewer.simulation.telemetry())) return;
          off();
          done((performance.now() - t0) / 1000);
        });
      });
    fire.click();
    const up = await until((t) => t.spool >= 0.9999);
    fire.click();
    const down = await until((t) => t.spool <= 0.0001);
    return { up, down };
  });
  check("spool-up about 2.3 s", Math.abs(ramp.up - 2.3) < 0.15, ramp.up.toFixed(2));
  check("spool-down about 1.6 s", Math.abs(ramp.down - 1.6) < 0.15, ramp.down.toFixed(2));

  await page.locator(".dock button", { hasText: "Plate 19" }).click();
  await page.getByRole("button", { name: "Fire engines" }).click();
  await page.waitForTimeout(1200);
  const before = await tele(page);
  await page.locator(".sheet button", { hasText: "Exploded" }).click();
  await page.waitForTimeout(300);
  const after = await tele(page);
  const display = await page.evaluate(() => window.__archive.store.getState().part?.display);
  check("explodes while running", display === "exploded" && after.spool >= before.spool && after.loxRpm > 5000, `${Math.round(after.loxRpm)} rpm`);
  const slider = page.getByRole("slider", { name: /turbopump/i });
  const a = await slider.inputValue();
  await page.waitForTimeout(180);
  const b = await slider.inputValue();
  check("hand slider sweeps live", a !== b, `${a} -> ${b}`);
  await page.getByRole("button", { name: "Cut off" }).click();
  await page.waitForTimeout(2300);
  const box = await slider.boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(100);
  check("hand slider turns a stopped shaft", Math.abs((await tele(page)).shaftDegrees - 180) < 6, (await tele(page)).shaftDegrees.toFixed(1));
  await page.close();
}

async function camera() {
  const page = await open({ viewport: { width: 1440, height: 900 } });
  await page.waitForTimeout(1500);
  const start = await cam(page);
  await page.getByRole("button", { name: "Zoom in" }).click();
  await page.waitForTimeout(900);
  const zoomed = await cam(page);
  check("zoom in moves closer", Math.hypot(...zoomed) < Math.hypot(...start));
  await page.getByRole("button", { name: /^Frame/ }).click();
  await page.waitForTimeout(120);
  await page.mouse.move(1000, 450);
  await page.mouse.down();
  await page.mouse.move(1080, 450, { steps: 4 });
  const chasing = await page.evaluate(() => window.__archive.viewer.chasing);
  check("drag takes over a camera flight at once", chasing === false);
  await page.mouse.up();
  const released = await cam(page);
  await page.waitForTimeout(120);
  check("orbit glides after release", dist(released, await cam(page)) > 0.05);

  await page.getByRole("button", { name: "Interior" }).click();
  await page.waitForTimeout(500);
  await page.getByRole("button", { name: "Engine Bay" }).click();
  await page.getByRole("button", { name: "Interior light" }).click();
  check("interior light toggles", (await page.evaluate(() => window.__archive.store.getState().interiorLight)) === false);
  await page.getByRole("button", { name: "Exploded" }).click();
  check("separation enters at 80 %", (await page.getByRole("slider", { name: "Separation" }).inputValue()) === "80");
  await page.keyboard.press("i");
  await page.getByRole("searchbox").fill("grid");
  await page.waitForTimeout(150);
  await page.locator(".plate").first().click();
  await page.waitForTimeout(300);
  check("index search opens a plate", (await page.evaluate(() => window.__archive.store.getState().part?.id)) === "gridFin");
  await page.close();
}

/** Every size and view, at rest and under the worst case: engines on and the thermal legend up. */
async function panels(lang = "en") {
  const sizes = [[390, 844], [360, 640], [568, 320], [640, 360], [740, 360], [844, 390], [768, 1024], [1024, 700], [1101, 700]];
  // Tabs by position, so the walk works in any language.
  const tab = (id) => (page) => page.locator(".tabs button").nth(["exterior", "interior", "mechanics", "exploded", "controls"].indexOf(id)).click();
  const assembly = (n) => async (page) => {
    await tab("mechanics")(page);
    await page.locator(".bar .segmented").last().locator("button").nth(n).click();
  };
  const plate = (id) => (page) => page.evaluate((part) => window.__archive.store.getState().openPart(part), id);
  const views = {
    interior: tab("interior"), raptor: assembly(0), cluster: assembly(1), flapDrive: assembly(2),
    exploded: tab("exploded"), controls: tab("controls"), exterior: tab("exterior"),
    "raptor sheet": plate("raptor3"), "cluster sheet": plate("cluster"), "dispenser sheet": plate("pez"),
  };
  await Promise.all(sizes.map(async ([width, height]) => {
    const mobile = width < 1000;
    const page = await open({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile, locale: lang });
    const bad = [];
    for (const busy of [false, true]) {
      await page.evaluate((on) => window.__archive.store.setState((s) => ({ labels: true, bench: { ...s.bench, firing: on, thermal: on } })), busy);
      for (const [name, show] of Object.entries(views)) {
        await show(page);
        await page.waitForTimeout(420);
        const clash = await page.evaluate(() => {
          const seen = (el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
          const boxes = [".masthead", ".tools", ".camera", ".bar", ".tabs", ".bench", ".strip.is-shown", ".legend", ".sheet.is-open"]
            .flatMap((q) => [...document.querySelectorAll(q)].map((el) => [q, el]))
            .filter(([, el]) => seen(el))
            .map(([q, el]) => [q, el.getBoundingClientRect(), el]);
          const hits = [];
          boxes.forEach(([n, a, el], i) => {
            if (a.left < -1 || a.top < -1 || a.right > innerWidth + 1 || a.bottom > innerHeight + 1) hits.push(`${n} off screen`);
            if ([".bar", ".tabs", ".bench", ".strip.is-shown"].includes(n) && el.scrollWidth > el.clientWidth + 1) hits.push(`${n} spills`);
            boxes.slice(i + 1).forEach(([m, b]) => {
              if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) hits.push(`${n}/${m}`);
            });
          });

          const rangeOf = (node) => {
            const range = document.createRange();
            range.selectNodeContents(node);
            return range;
          };
          const texts = ".bar button, .tabs button, .segmented button, .bench button, .sheet-bench .switch, .slider-label, .readouts dt, .readouts dd, .masthead h1, .masthead p";
          for (const el of document.querySelectorAll(texts)) {
            if (!seen(el) || !el.innerText.trim()) continue;
            const box = el.getBoundingClientRect();
            const words = rangeOf(el).getBoundingClientRect();
            if (words.left < box.left - 1 || words.right > box.right + 1) hits.push(`"${el.innerText}" clipped`);
            const label = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode();
            if (el.matches("button:not(.bench .switch)") && new Set([...rangeOf(label).getClientRects()].map((r) => Math.round(r.top))).size > 1) hits.push(`"${el.innerText}" wraps`);
          }
          const drawn = [...document.querySelectorAll(".sheet.is-open .path-text > text")].map((el) => [el.textContent, el.getBoundingClientRect()]);
          const frame = document.querySelector(".sheet.is-open .path svg")?.getBoundingClientRect();
          drawn.forEach(([n, a], i) => {
            if (a.left < frame.left - 1 || a.right > frame.right + 1) hits.push(`diagram "${n}" off the edge`);
            drawn.slice(i + 1).forEach(([m, b]) => {
              if (a.left < b.right + 1 && b.left < a.right + 1 && a.top < b.bottom - 3 && b.top < a.bottom - 3) hits.push(`diagram "${n}"/"${m}"`);
            });
          });
          const callouts = [...document.querySelectorAll(".callouts.is-on .callout")].filter((el) => el.style.opacity === "1").map((el) => [el.textContent, el.getBoundingClientRect()]);
          callouts.forEach(([n, a], i) => callouts.slice(i + 1).forEach(([m, b]) => {
            // They ease into place, so a few pixels may still be on the way.
            if (a.left < b.right && b.left < a.right && a.top < b.bottom - 6 && b.top < a.bottom - 6) hits.push(`callouts "${n}"/"${m}"`);
          }));
          for (const el of document.querySelectorAll(".tools > *")) {
            const { width, height } = el.getBoundingClientRect();
            if (width < 36 || height < 40) hits.push(`tool only ${width} x ${height}`);
          }

          // Boxes and texts can both be fine while a wrapped row collapses, so probe what a finger reaches.
          for (const el of document.querySelectorAll(":is(.masthead, .tools, .camera, .bar, .tabs, .sheet-head) :is(a, button)")) {
            if (!seen(el)) continue;
            const { left, top, width, height } = el.getBoundingClientRect();
            const reach = [-17, 17].every((dy) => el.contains(document.elementFromPoint(left + width / 2, top + height / 2 + dy)));
            if (!reach) hits.push(`"${el.getAttribute("aria-label") ?? el.innerText}" is under 34 px tall to a finger`);
          }

          const { free } = window.__archive.viewer;
          if (free.bottom - free.top < 100) hits.push(`only ${Math.round(free.bottom - free.top)} px for the model`);
          return [...hits, ...(document.documentElement.scrollWidth > innerWidth ? ["overflow"] : [])];
        });
        if (clash.length) bad.push(`${name}${busy ? " firing" : ""}: ${clash.join(", ")}`);
        if (name.endsWith("sheet")) await page.evaluate(() => window.__archive.store.getState().closePart());
      }
    }
    check(`${lang} ${width}x${height}: panels apart and texts whole in ${2 * Object.keys(views).length} states`, bad.length === 0, bad.map((b) => `\n       ${b}`).join(""));
    await page.close();
  }));
}

/** The page's own i18n module, so the checks follow the catalogues. */
const I18N = "/src/i18n/index.ts";

async function languages() {
  const desktop = { viewport: { width: 1440, height: 900 } };
  const lang = (page) => page.evaluate(() => document.documentElement.lang);
  const store = (page, pick) => page.evaluate((key) => window.__archive.store.getState()[key], pick);

  const start = async () => {
    const [spanish, japanese, chinese, chineseSg, korean, unknown] = await Promise.all([
      open({ ...desktop, locale: "es-ES" }),
      open({ ...desktop, locale: "ja-JP" }),
      open({ ...desktop, locale: "zh-CN" }),
      open({ ...desktop, locale: "zh-Hans-SG" }),
      open({ ...desktop, locale: "ko-KR" }),
      open({ ...desktop, locale: "sv-SE" }),
    ]);
    check("a Spanish browser starts in Spanish", (await lang(spanish)) === "es" && (await store(spanish, "locale")) === "es");
    check("a Japanese browser starts in Japanese", (await lang(japanese)) === "ja" && (await store(japanese, "locale")) === "ja");
    check("a Simplified Chinese browser starts in Chinese", (await lang(chinese)) === "zh" && (await store(chinese, "locale")) === "zh");
    check("a zh-Hans-SG browser starts in Chinese", (await lang(chineseSg)) === "zh" && (await store(chineseSg, "locale")) === "zh");
    check("a Korean browser starts in Korean", (await lang(korean)) === "ko" && (await store(korean, "locale")) === "ko");
    check("an unknown language starts in English", (await lang(unknown)) === "en");
    await Promise.all([japanese.close(), chinese.close(), chineseSg.close(), korean.close(), unknown.close()]);

    // The first title with an accent, typed without it.
    const wanted = await spanish.evaluate(async (module) => {
      const { parts } = (await import(module)).messagesFor("es");
      const plain = (text) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
      const hit = Object.values(parts).find(({ title }) => plain(title) !== title.toLowerCase());
      return hit && { title: hit.title, query: plain(hit.title) };
    }, I18N);
    await spanish.keyboard.press("i");
    const found = async (query) => {
      await spanish.getByRole("searchbox").fill(query);
      await spanish.waitForTimeout(120);
      return spanish.locator(".plate strong").allTextContents();
    };
    check("Spanish search works without accents", !!wanted && (await found(wanted.query)).includes(wanted.title), wanted?.query ?? "no accented title yet");
    check("Spanish search accepts the English title", (await found("grid fin")).length > 0);
    await spanish.close();
  };

  const change = async () => {
    const page = await open(desktop);
    await page.evaluate(() => {
      const { store } = window.__archive;
      store.getState().openPart("raptor3");
      store.setState((s) => ({ labels: true, bench: { ...s.bench, firing: true } }));
    });
    await page.waitForFunction(() => window.__archive.viewer.simulation.telemetry().spool >= 0.9999, null, { timeout: 10_000 });
    const read = () => page.evaluate(() => ({
      tabs: document.querySelector(".tabs").innerText,
      plate: document.querySelector(".sheet h2").innerText,
      callouts: [...document.querySelectorAll(".callout")].map((el) => el.textContent).join("|"),
      hotspot: document.querySelector(".hotspot").getAttribute("aria-label"),
      description: document.querySelector("meta[name=description]").content,
    }));
    const english = await read();
    await page.evaluate(() => {
      const { viewer } = window.__archive;
      const log = (window.log = { from: viewer.camera.position.clone(), scene: viewer.scene.children.length, moved: 0, rpm: [Infinity, 0] });
      viewer.onFrame(() => {
        const { loxRpm } = viewer.simulation.telemetry();
        log.moved = Math.max(log.moved, viewer.camera.position.distanceTo(log.from) / log.from.length());
        log.rpm = [Math.min(log.rpm[0], loxRpm), Math.max(log.rpm[1], loxRpm)];
      });
    });
    const select = page.locator(".language select");
    await select.focus();
    await page.keyboard.press("d");
    await page.waitForTimeout(700);
    const german = await read();
    const same = Object.keys(english).filter((k) => english[k] === german[k]);
    check("German through the select changes every text", (await lang(page)) === "de" && same.length === 0, same.length ? `unchanged: ${same}` : "");
    const { moved, rpm, scene } = await page.evaluate(() => window.log);
    check("the camera does not move", moved < 1e-4, moved.toExponential(1));
    check("the engine keeps its speed", rpm[0] > 5000 && rpm[0] / rpm[1] > 0.99, rpm.map(Math.round).join(" to "));
    check("the scene is not rebuilt", (await page.evaluate(() => window.__archive.viewer.scene.children.length)) === scene);

    const firing = async () => (await store(page, "bench")).firing;
    await page.keyboard.press("f");
    check("letters in the select do not reach the shortcuts", (await firing()) && (await select.evaluate((el) => el === document.activeElement)));
    await select.click();
    await select.selectOption("de");
    await page.keyboard.press("f");
    check("shortcuts work again after a pointer choice", (await firing()) === false && (await store(page, "locale")) === "de");

    await select.evaluate((el) => {
      dispatchEvent(new PointerEvent("pointerdown"));
      el.focus();
    });
    await page.keyboard.press("f");
    check("a menu closed without a choice gives the keys back", (await firing()) === true && (await store(page, "locale")) === "de");

    await page.reload();
    await page.waitForFunction(() => window.__archive, null, { timeout: 15_000 });
    check("the choice survives a reload", (await lang(page)) === "de");
    await page.close();
  };

  /** Every text node and accessible name of the page, hidden ones included, must come from the current catalogue. */
  const leftovers = async (locale) => {
    const page = await open({ ...desktop, locale });
    const { compared, english } = await page.evaluate(async ([module, locale]) => {
      const { messagesFor } = await import(module);
      const { store } = window.__archive;
      const numbers = Array.from({ length: 24 }, (_, i) => String(i + 1).padStart(2, "0"));
      const collect = (messages) => {
        const out = new Set();
        const walk = (node) => (typeof node === "string" ? out.add(node) : typeof node === "object" && Object.values(node).forEach(walk));
        walk(messages);
        const { ui, parts } = messages;
        Object.values(parts).forEach(({ title }, i) => [ui.plate(numbers[i]), ui.openPlate(numbers[i]), ui.openPlateTitled(numbers[i], title)].forEach((t) => out.add(t)));
        for (const text of [ui.plateCount(24, 24), ui.plateCount(0, 24), ui.aboutIntro(24), ui.noMatch("zzz", null)]) out.add(text);
        return out;
      };
      const own = collect(messagesFor(locale));
      const foreign = new Set([...collect(messagesFor("en"))].filter((text) => !own.has(text)));
      const hits = new Set();
      const look = async (where) => {
        await new Promise((r) => setTimeout(r, 60));
        const texts = [];
        const nodes = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        while (nodes.nextNode()) texts.push(nodes.currentNode.data);
        for (const el of document.querySelectorAll("[aria-label], [title], [placeholder]"))
          texts.push(...["aria-label", "title", "placeholder"].map((name) => el.getAttribute(name) ?? ""));
        for (const text of texts) if (foreign.has(text.trim().replace(/ ×\d+$/, ""))) hits.add(`${where}: ${text}`);
      };
      const set = (patch) => store.setState((s) => ({ ...patch, bench: { ...s.bench, ...patch.bench } }));

      set({ labels: true, bench: { firing: true, thermal: true } });
      for (const focus of ["stack", "ship", "booster"]) { set({ focus }); await look(focus); }
      store.getState().setTab("interior");
      await look("interior");
      store.getState().setTab("mechanics");
      for (const view of ["raptor3", "cluster", "flapDrive"]) { store.getState().setMechanics({ view }); await look(view); }
      store.getState().setTab("exploded");
      await look("exploded");
      store.getState().setTab("controls");
      await look("controls");
      for (const overlay of ["index", "help", "info"]) { store.getState().setOverlay(overlay); await look(overlay); }
      store.getState().setOverlay(null);
      for (const id of Object.keys(messagesFor("en").parts)) { store.getState().openPart(id); await look(id); }
      return { compared: foreign.size, english: [...hits] };
    }, [I18N, locale]);
    await page.keyboard.press("i");
    await page.getByRole("searchbox").fill("zzz");
    const empty = await page.locator(".index-empty p").textContent();
    const expected = await page.evaluate(async ([module, locale]) => (await import(module)).messagesFor(locale).ui.noMatch("zzz", null), [I18N, locale]);
    if (empty !== expected) english.push(`empty search: ${empty}`);
    check(`no English left in ${locale}`, compared > 300 && english.length === 0, `${compared} texts told apart ${english.slice(0, 12).join(" | ")}`);
    await page.close();
  };

  await Promise.all([start(), change(), ...["es", "fr", "de", "it", "pt", "ja", "zh", "ko"].map(leftovers)]);
}

/** One case per finding of the code review. */
async function review() {
  const page = await open({ viewport: { width: 1440, height: 900 } });
  const read = (fn) => page.evaluate(fn);
  const set = (patch) => page.evaluate((p) => window.__archive.store.setState((s) => ({ ...p, bench: { ...s.bench, ...p.bench } })), patch);
  const frame = () => read(() => ({ ...window.__archive.viewer.simulation.frame }));

  await set({ tab: "controls", bench: { firing: true } });
  await page.waitForTimeout(2600);
  const label = () => page.locator(".strip dt").nth(1).textContent();
  const exhaust = () => read(() => {
    const { vehicle } = window.__archive.viewer;
    const counts = {};
    vehicle.root.traverseVisible((o) => {
      if (!o.isInstancedMesh || !o.geometry.hasAttribute("aShell")) return;
      const matrix = o.matrix.clone();
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, matrix);
        if (Math.abs(matrix.determinant()) > 0.0001) counts[o.count] = (counts[o.count] ?? 0) + 1;
      }
    });
    return counts;
  });
  check("all booster nozzles have exhaust", (await exhaust())[33] === 33);
  check("33 engines burn while the ship is attached", (await label()) === "Thrust ×33" && (await frame()).shipPlume === 0);
  await set({ bench: { stageSep: 0.04 } });
  await page.waitForFunction(() => window.__archive.viewer.simulation.frame.cutback > 0.99);
  check("booster falls back to three before ignition", (await label()) === "Thrust ×3" && (await frame()).shipPlume === 0);
  await set({ bench: { stageSep: 0.1 } });
  await page.waitForFunction(() => window.__archive.viewer.simulation.frame.shipPlume > 0.95);
  const gap = () => read(() => {
    const { vehicle } = window.__archive.viewer;
    const y = (id) => vehicle.anchors.find((a) => a.part === id).object.getWorldPosition(vehicle.root.position.clone()).y;
    return y("nose") - y("hotStage");
  });
  const heldGap = await gap();
  const venting = await exhaust();
  check("the joined stack vents with 3 + 6 active plumes", venting[33] === 3 && venting[3] === 6 && venting[20] > 0);
  check("six ship engines light before release", (await label()) === "Thrust ×9" && (await frame()).stageSep <= 0.1);
  await set({ bench: { stageSep: 1 } });
  await page.waitForFunction(() => window.__archive.viewer.simulation.frame.stageSep > 0.995);
  check("vents stop flowing after separation", !(await exhaust())[20]);
  check("ship rises 16 m while the center three keep burning", Math.abs((await gap()) - heldGap - 16) < 0.1 && (await label()) === "Thrust ×9");

  await set({ tab: "interior" });
  await page.waitForTimeout(1500);
  check("interior ignores the separation", (await frame()).stageSep < 0.01);

  await set({ tab: "mechanics", mechanics: { view: "cluster", cutaway: false }, bench: { firing: false, stageSep: 0 } });
  await page.waitForTimeout(1500);
  const height = () => read(() => { const { camera, controls } = window.__archive.viewer; return camera.position.y - controls.target.y; });
  const closed = await height();
  await page.getByRole("switch", { name: "Cutaway" }).click();
  await page.waitForTimeout(1800);
  check("cluster cutaway moves the camera from below to above", closed < 0 && (await height()) > 0, `${closed.toFixed(1)} -> ${(await height()).toFixed(1)} m`);

  await read(() => window.__archive.store.getState().openPart("turbopump"));
  await set({ bench: { firing: true } });
  await page.waitForTimeout(2600);
  const slider = page.getByRole("slider", { name: /turbopump/i });
  await slider.scrollIntoViewIfNeeded();
  const box = await slider.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(60);
  const held = (await frame()).shaftAngle;
  await page.waitForTimeout(400);
  const still = await frame();
  check("held shaft stays put while the burn goes on", still.shaftAngle === held && still.power > 0.9);
  await page.mouse.up();
  await page.waitForTimeout(200);
  check("released shaft turns again", (await frame()).shaftAngle > held);

  const angles = await read(() => new Promise((done) => {
    const { viewer } = window.__archive;
    const drawn = [...document.querySelectorAll(".path-parts g g")].map((g) => Number(/rotate\(([^)]+)/.exec(g.getAttribute("transform"))[1]));
    done({ drawn, shaft: (viewer.simulation.frame.shaftAngle * 180) / Math.PI });
  }));
  const off = (a, b) => Math.abs((((a - b) % 360) + 540) % 360 - 180);
  check("diagram pumps keep the 34:19 ratio", off(angles.drawn[0], angles.shaft) < 0.2 && off(angles.drawn[1], (angles.shaft * 34) / 19) < 0.2);

  check("both turbine shafts turn with their pumps", angles.drawn.length === 4 && angles.drawn[0] === angles.drawn[2] && angles.drawn[1] === angles.drawn[3]);

  await page.locator(".sheet .segmented button").first().focus();
  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(100);
  check("focus stays in the sheet on the next plate", await read(() => !!document.activeElement.closest(".sheet")));
  await page.close();

  const calm = await open({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  const jump = await calm.evaluate(async () => {
    const { store, viewer } = window.__archive;
    store.getState().openPart("raptor3");
    store.setState((s) => ({ part: { ...s.part, placement: "isolated", display: "closed" } }));
    while (viewer.view.stage.kind !== "assembly") await new Promise((r) => setTimeout(r, 50));
    store.setState((s) => ({ part: { ...s.part, display: "exploded" } }));
    return viewer.simulation.frame.explode;
  });
  check("reduced motion explodes at once", jump === 1);
  await calm.close();
}

async function clearance() {
  const page = await open({ viewport: { width: 1280, height: 800 } });
  const result = await page.evaluate(async () => (await import("/scripts/geometry.mjs")).clearance());
  check("all four flaps clear hull and fairings at every whole degree", result.count === 4 && result.margin > 0 && result.contact === null,
    `minimum hull clearance ${result.margin.toFixed(3)} m, fairing contact: ${result.contact ?? "none"}`);
  await page.close();
}

async function fittings() {
  const page = await open({ viewport: { width: 1280, height: 800 } });
  for (const id of ["raptor3", "rvac"]) {
    for (const display of ["closed", "cutaway"]) {
      const hits = await page.evaluate(async ([id, display]) =>
        (await import("/scripts/geometry.mjs")).connections(id, display), [id, display]);
      check(`${id} ${display} return joins both casings`, hits.every(Boolean), hits.join("/"));
    }
  }
  const { counts, gap, aligned } = await page.evaluate(async () => (await import("/scripts/geometry.mjs")).cluster());
  check("TVC rings carry 6 and 20 rods", counts.join() === "6,20", counts.join("/"));
  check("TVC arms reach the puck", Math.abs(gap) < 0.0001, Math.round(gap * 1000) + " mm gap");
  check("TVC rods follow both gimbal limits on fixed pivots", aligned && counts.length === 2);
  await page.close();
}

async function controls() {
  const page = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const state = (fn) => page.evaluate(fn);
  await state(() => window.__archive.store.getState().setTab("controls"));
  const throttle = page.getByRole("slider", { name: /throttle/i });
  const flaps = page.getByRole("slider", { name: /flap/i });
  await throttle.press("Home");
  await flaps.press("End");
  await page.getByRole("switch", { name: /thermal/i }).click();
  await page.waitForTimeout(1400);
  const bench = await state(() => {
    const { viewer, store } = window.__archive;
    const { throttle, flaps, thermal } = viewer.simulation.frame;
    const { focus, explodedFocus } = store.getState();
    return { throttle, flaps, thermal, focus, explodedFocus, sections: viewer.view.stage.sections };
  });
  check("minimum throttle settles at 40%", Math.abs(bench.throttle - 0.4) < 0.002);
  check("full stroke reaches 90 degrees", Math.abs(bench.flaps - Math.PI / 2) < 0.002);
  check("thermal view isolates the ship", bench.thermal > 0.99 && bench.focus === "ship" && bench.explodedFocus === "ship" &&
    bench.sections.length === 5 && bench.sections.every((id) => id.startsWith("ship")));
  await state(() => window.__archive.store.getState().openPart("pez"));
  const heat = await state(() => {
    const { viewer, store } = window.__archive;
    viewer.advance(3);
    const dispenser = viewer.materials.thermal.value;
    store.getState().openPart("tps");
    viewer.advance(3);
    const tile = viewer.materials.thermal.value;
    store.getState().openPart("pez");
    store.getState().setPart({ placement: "context" });
    return { dispenser, tile };
  });
  check("heat is confined to the ship and TPS", heat.dispenser === 0 && heat.tile === 1, `PEZ ${heat.dispenser}, TPS ${heat.tile}`);
  const button = page.getByRole("button", { name: /deploy satellite/i });
  await button.scrollIntoViewIfNeeded();
  const index = await page.locator(".sheet-index").boundingBox();
  const deploy = await button.boundingBox();
  check("deploy leaves the index clear", deploy.y >= index.y + index.height || deploy.x >= index.x + index.width);
  await button.click();
  check("deploy opens the working dispenser from context", await state(() => window.__archive.store.getState().part.placement === "isolated"));
  await button.click();
  const positions = await state(() => {
    const { viewer } = window.__archive;
    const z = () => {
      const satellite = viewer.stageRoot.children.find((o) => o.isGroup && o.visible && o.position.z > 3);
      return satellite?.position.z ?? 0;
    };
    const travel = [];
    for (let i = 0; i < 22; i++) {
      viewer.advance(1);
      travel.push(z());
    }
    return travel;
  });
  check("two commands eject two satellites, then the dispenser stops",
    positions.slice(0, 9).some((z) => z > 4.5) && positions.slice(10, 19).some((z) => z > 4.5) && positions[21] === 0);
  await page.close();
}

async function theme() {
  const page = await open({ viewport: { width: 1440, height: 900 } });
  const url = new URL(page.url());
  const initial = url.searchParams.get("theme") === "light" ? "light" : "dark";
  const other = initial === "light" ? "dark" : "light";
  const verify = async (name, expected) => {
    const actual = await page.evaluate(() => ({
      theme: document.documentElement.dataset.theme,
      color: document.querySelector('meta[name="theme-color"]').content,
    }));
    check(name, actual.theme === expected && actual.color === (expected === "dark" ? "#0e0e0d" : "#f2f2f0"));
  };
  await verify("initial theme", initial);
  await page.getByRole("button", { name: `Switch to ${other} mode` }).press("Enter");
  await verify("keyboard switches theme", other);
  url.searchParams.delete("theme");
  await page.goto(url.href);
  await verify("theme survives navigation", other);
  url.searchParams.set("theme", initial);
  await page.goto(url.href);
  await verify("preview link overrides saved preference", initial);
  check("preview link preserves preference", await page.evaluate(() => localStorage.getItem("starship.theme")) === other);
  await page.close();
}

const suites = { engine, camera, review, controls, clearance, fittings, panels, languages, theme };
const wanted = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(suites);
// Keep the clock checks clear of other suites, especially the nine simultaneous panel views.
for (const name of wanted) {
  const [suite, lang] = name.split(":");
  await suites[suite](lang);
}
await browser.close();
process.exit(failed ? 1 : 0);
