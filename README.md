# Starship V3 3D

Starship V3 3D is an interactive 1:1 technical cutaway of the SpaceX Starship V3 full stack, modeled on Booster 23 and Ship 43 from Flight 16 (124.4 m tall). It builds every component procedurally with Three.js, React, and TypeScript, with zero external 3D model files.

Open the live application at [starship.marcoscamara.com](https://starship.marcoscamara.com).

[![Starship V3 interactive 3D cutaway](public/og.png)](https://starship.marcoscamara.com)

## What is included

The viewer provides five main modes, 24 numbered plates across 7 categories, 9 isolated mechanical assemblies, and a live test bench.

- **Exterior.** Switch between **Full Stack**, **Ship**, and **Booster** with numbered part hotspots and live engine plumes.
- **Interior.** Move the camera inside the **Payload Bay**, **Propellant Tanks**, and **Engine Bay**, with a toggleable interior light.
- **Mechanics.** Inspect **Raptor 3**, the **33-Engine Cluster** (**All**, **Center 3**, **Inner 10**, and **Outer 20** rings), and the **Flap Drive** in closed or cutaway mode.
- **Exploded.** Separate all 10 axial sections of the **Full Stack** or **Ship** from 0% to 100%, with the leeward panels lifted clear.
- **Controls.** Fire engines, set throttle from 40% to 100%, enable 0.1x slow motion, and tilt gimbaled engines (±8°) or run a gimbal sweep. Deflect flaps from 0 to 90°, steer grid fins (±25°), step through hot-staging separation, and toggle the re-entry thermal map (20 to 1,400 °C).
- **24 plates and 9 isolated assemblies.** Open any plate in context or isolated, switch between **Closed**, **Cutaway**, and **Exploded** states, toggle 3D callout labels, and turn the Raptor turbopump shaft by hand.
- **Six languages.** The interface and all 24 plates are translated into English (`en`), Spanish (`es`), French (`fr`), German (`de`), Italian (`it`), and Portuguese (`pt`), with browser language detection.

| Exploded stack | Raptor 3 cutaway | Test bench and hot-staging |
| --- | --- | --- |
| ![Exploded stack view](docs/exploded-stack.jpg) | ![Raptor 3 cutaway with labels and plate inspector](docs/raptor-cutaway.jpg) | ![Controls test bench during hot-staging](docs/test-bench.jpg) |

### Modeled vehicle summary

| Subsystem | Specification in model |
| --- | --- |
| Vehicle configuration | Starship V3 (Flight 16, Booster 23 and Ship 43) |
| Full stack dimensions | 124.4 m tall (Booster 72.3 m, Ship 52.1 m), 9 m diameter |
| Booster propulsion | 33 Raptor 3 engines (3 center and 10 inner gimbaled, 20 outer fixed), 8,240 tf liftoff thrust |
| Ship propulsion | 3 gimbaled sea-level Raptor 3 and 3 fixed Raptor Vacuum (275 tf each), 1,614 tf vacuum estimate |
| Propellant capacity | 3,650 t booster (about 3 m CH4 downcomer), 1,600 t ship (including 36.4 t nose headers), 3.6 O/F |
| Aerodynamics and recovery | 3 steel waffle grid fins in a T layout (90°, 90°, 180°) with internal tank drives and integrated catch points |
| Staging structure | Welded 2.3 m integrated hot-staging V-truss with blast dome shield plates |
| Payload and TPS | 24 Starlink V3 satellites on a Pez dispenser rack, about 18,000 hexagonal ceramic tiles on the windward hull |

## Controls and shortcuts

Use a pointer or touch screen to move the camera, or use single-key shortcuts on a keyboard.

| Action | Pointer or touch | Keyboard |
| --- | --- | --- |
| Orbit camera | Drag | |
| Zoom | Scroll or pinch | |
| Pan | Right-drag or two fingers | |
| Switch view | Click tab in bottom dock | `1` `2` `3` `4` `5` |
| Fire or cut off engines | Click **Fire engines** | `F` |
| Toggle hotspots | Toggle **Hotspots** | `H` |
| Toggle 3D labels (when plate is open) | Click labels button | `L` |
| Open parts index | Click index button | `I` |
| Frame current subject | Click frame button | `0` |
| Previous or next plate | Click sheet arrows | `ArrowLeft` `ArrowRight` |
| Open help dialog | Click `?` button | `?` |
| Close open plate or dialog | Click close button | `Esc` |

## Architecture and engineering

The application runs on React 19, TypeScript, Vite 8, Zustand 5, and Three.js 0.188.

- **Procedural geometry.** Code under `src/scene/` constructs every hull ring, common dome, Raptor 3 powerhead, turbopump impeller, waffle grid fin, and Starlink V3 satellite directly in Three.js. The repository contains zero `.glb`, `.gltf`, or `.obj` files.
- **Procedural PBR textures.** `src/scene/textures.ts` paints stainless steel weld seams, cast alloys, copper channels, and ceramic tiles on 2D canvases with meter-scale UVs. Relief and roughness maps use `R8` and `RG8` formats, paint on first GPU upload, and cap at 1024 px on phones.
- **Geometry packing and alloy batching.** `src/scene/pack.ts` welds identical vertices into indexed buffers, and `src/scene/alloys.ts` merges flat, cast, and brushed metals per section into one draw call. Exploded-stack draw calls drop from 498 to 232.
- **Idle warm-up and on-demand rendering.** `src/scene/warmup.ts` builds, compiles, and uploads the 9 isolated assemblies one step at a time while the page rests. Clicking a part early moves it to the front of the queue. `src/scene/viewer.ts` stops drawing once the camera and pose settle, skips shadow passes when shapes do not move, and draws 3D label leader lines on a 2D canvas. After visiting all 9 assemblies, measured GPU memory is 113 MB on desktop and 63 MB on mobile.
- **Geometric volume verification.** `src/dimensions.ts` defines every axial station in meters. `scripts/volumes.mjs` integrates the modeled tank domes, header tanks, downcomer, and fin-drive displacement. It fails if any tank drifts more than 1% from its plate propellant mass or the 3.6 O/F ratio.
- **Cookieless EU analytics.** `src/analytics.ts` loads `posthog-js` only when `VITE_POSTHOG_KEY` is set. It enables `cookieless_mode: "always"` with in-memory persistence, strips query strings and URL hashes, and disables autocapture and session recording. Production deploys proxy `/ingest` to PostHog EU through `vercel.json`. The application sets zero cookies and stores only `starship.locale` in `localStorage`.
- **Typography and layout.** `src/styles.css` implements the B4 Heavy Type system using self-hosted `Archivo`, `Work Sans`, and `IBM Plex Mono` fonts in `public/fonts/`.

```text
src/
├── dimensions.ts          # 1:1 physical stations and proportions in meters
├── partsCatalog.ts        # 24 plate definitions, categories, and isolated targets
├── simulation.ts          # Pure frame simulation (spool, throttle, gimbal, staging, thermal)
├── store.ts               # Zustand application state
├── viewSpec.ts            # Resolves UI state into stage, pose, and camera targets
├── analytics.ts           # Optional cookieless PostHog EU setup
├── analyticsEvents.ts     # Store-to-analytics event mapping
├── i18n/                  # Six synchronized language catalogs (en, es, fr, de, it, pt)
├── scene/                 # Procedural Three.js geometry, PBR textures, packing, and viewer
└── ui/                    # React HUD, part sheets, test bench, and overlays
scripts/                   # Verification, screenshot, volume, i18n, and performance tools
public/                    # Self-hosted WOFF2 fonts, favicon, and social card (og.png)
vercel.json                # Production /ingest rewrites to PostHog EU
```

## Quick start

You need Node.js 22 or newer and `pnpm`.

1. Install dependencies:

   ```bash
   pnpm install
   ```

2. Start the development server on `http://localhost:5191`:

   ```bash
   pnpm dev
   ```

3. Build and preview the production bundle on `http://localhost:5192`:

   ```bash
   pnpm build
   pnpm preview
   ```

### Optional environment variables

Copy `.env.example` to `.env.local` if you want to enable cookieless PostHog EU analytics locally. Leave `VITE_POSTHOG_KEY` blank to disable analytics.

| Variable | Default | Purpose |
| --- | --- | --- |
| `VITE_POSTHOG_KEY` | Blank (disabled) | Public PostHog EU project token (`phc_...`) |
| `VITE_POSTHOG_HOST` | `/ingest` in production, `https://eu.i.posthog.com` in development | Ingestion endpoint override |

## Verification scripts

Run these commands to validate types, builds, localization, tank volumes, browser behavior, performance, and analytics privacy.

| Command | Requires dev server | What it verifies |
| --- | --- | --- |
| `pnpm typecheck` | No | TypeScript compilation via `tsc --noEmit` |
| `pnpm build` | No | Typecheck followed by Vite production bundle |
| `pnpm check:i18n` | No | Checks all 5 translations against `en.ts` for empty strings, numeric parity, and em dashes |
| `node scripts/volumes.mjs` | No | Integrates tank geometry from `src/dimensions.ts` against mass and 3.6 O/F targets |
| `node scripts/clicks.mjs` | Yes (`pnpm dev`) | Playwright acceptance suites for engine spool, camera, controls, clearance, fittings, panels, and languages |
| `node scripts/perf.mjs` | Yes (`pnpm dev`) | Playwright frame-time (median and p95), draw-call, and triangle benchmark across 7 heavy states |
| `node scripts/analytics.mjs` | No (spawns Vite) | Playwright tests for enabled, ad-blocked, and disabled analytics plus zero cookies and PII stripping |
| `pnpm shot <name>` | Yes (`pnpm dev`) | Captures headless desktop or mobile screenshots into `shots/` |

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request. All participation follows [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md). Report vulnerabilities according to [SECURITY.md](SECURITY.md).

## License

This repository is released under the [MIT License](LICENSE). Copyright (c) 2026 Marcos Cámara.

## Disclaimer

This project is an independent engineering visualization and has no affiliation with SpaceX. It uses published dimensions where available. Internal layouts, component counts, and values marked "est." are reconstructions from public specifications and photography.
