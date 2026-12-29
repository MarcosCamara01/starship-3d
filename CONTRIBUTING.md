# Contributing to Starship V3 3D

Pull requests for model accuracy, 3D geometry, accessibility, translations, and rendering performance are welcome. Follow the rules below so changes pass the repository checks.

## Branch and pull request workflow

1. Branch from `main` with a prefix (`feat/`, `fix/`, `perf/`, `docs/`, or `refactor/`). Do not push feature commits to `main`.
2. Write commit messages in Conventional Commits format (`type(scope): subject`), for example `fix(i18n): match French thrust units` or `perf(scene): batch booster stringers`.
3. Limit each pull request to one change.
4. Fill out `.github/PULL_REQUEST_TEMPLATE.md`, including verification output and visual evidence when UI or 3D output changes.

## Project standards

### Procedural geometry only

Build all 3D shapes in TypeScript under `src/scene/`. Do not commit `.glb`, `.gltf`, `.obj`, `.fbx`, or baked texture archives. Generate all textures in `src/scene/textures.ts` with meter-scale UVs so material density matches across assemblies.

### Dimensions and volume verification

Define every vehicle station and dimension in meters in `src/dimensions.ts`. After changing tank spans, dome rises, downcomer radii, header tanks, or internal displacements, run `node scripts/volumes.mjs`. Every tank must stay within 1% of its plate propellant mass (3,650 t booster, 1,600 t ship, 36.4 t headers) and the 3.6 O/F ratio.

### Six synchronized languages

The viewer supports six languages in `src/i18n/`: `en`, `es`, `fr`, `de`, `it`, and `pt`.

- `src/i18n/en.ts` defines the `Messages` TypeScript contract. Update all six files whenever you add, rename, or remove UI copy, 3D callout labels, or part plate specifications.
- Run `pnpm check:i18n` after any copy edit. Every translated string must be non-empty, preserve the same numeric figures as English, and contain no em dashes.

### B4 Heavy Type visual system

Keep the typography, palette, and motion tokens in `src/styles.css`.

- Keep the color tokens (`--page: #f2f2f0`, `--ink: #111111`, `--sub: #454545`, `--signal: #d42a14`) and the motion timing tokens (`--t-press`, `--t-exit`, `--t-hover`).
- Use the self-hosted WOFF2 fonts in `public/fonts/` (`Archivo`, `Work Sans`, `IBM Plex Mono`). Do not introduce external font CDNs.
- Keep keyboard focus styles, reduced-motion behavior, and touch targets intact across desktop and mobile viewports.

### Runtime and WebGL hygiene

- Leave zero console errors, unhandled page errors, or WebGL warnings.
- Dispose GPU geometries, materials, and textures when tearing down or swapping scene resources.
- Route new vehicle metals through `src/scene/pack.ts` and `src/scene/alloys.ts` so sections stay batched into single draw calls.
- Keep `src/scene/viewer.ts` on-demand rendering intact. Stationary scenes must stop drawing once damping finishes.

### Privacy and zero cookies

The application sets zero cookies and collects no personal data.

- Do not introduce cookies, persistent user identifiers, third-party embeds, or external tracking scripts.
- Use `localStorage` only for the `starship.locale` language preference.
- Never include query parameters, URL hashes, or free-text user input (such as part search queries) in analytics payloads.
- If you touch `src/analytics.ts`, `src/analyticsEvents.ts`, or `vercel.json`, verify with `node scripts/analytics.mjs`.

## Verification before opening a pull request

Run these required checks locally before pushing:

```bash
pnpm typecheck
pnpm build
pnpm check:i18n
node scripts/volumes.mjs
```

Run additional checks based on what you changed:

- **3D scene, camera, controls, or UI changes.** Start `pnpm dev` in one terminal, then run `node scripts/clicks.mjs` and `node scripts/perf.mjs`. Capture desktop and mobile screenshots with `pnpm shot` or `node scripts/gallery.mjs`, and attach before and after images to the pull request.
- **Analytics or Vercel rewrite changes.** Run `node scripts/analytics.mjs`.
- **Issue template or workflow YAML changes.** Validate YAML syntax before committing.

## Reporting bugs and security issues

- Open a bug report or feature request using the forms in `.github/ISSUE_TEMPLATE/`.
- Report security vulnerabilities privately according to [SECURITY.md](SECURITY.md).
- Follow [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) in all repository discussions.
