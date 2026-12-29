## Summary

Describe what changed and why. Include a short diagram, file tree, or diff when it clarifies the scope.

## Verification

- [ ] `pnpm typecheck` passes
- [ ] `pnpm build` passes
- [ ] `pnpm check:i18n` passes (all 6 languages `en`, `es`, `fr`, `de`, `it`, `pt` synchronized)
- [ ] `node scripts/volumes.mjs` passes
- [ ] `node scripts/clicks.mjs` passes (required for 3D scene, camera, control, or UI changes)
- [ ] `node scripts/perf.mjs` checked (required for rendering or geometry changes)
- [ ] `node scripts/analytics.mjs` passes (required for analytics or `vercel.json` changes)
- [ ] Zero browser console errors, page errors, or WebGL warnings

## Visual evidence

Attach desktop and mobile before-and-after screenshots for any UI or 3D scene change (or state "Not applicable" for non-visual changes).

- **Before:**
- **After:**

## Merge risk and rollback

**Door:** Two-way or one-way

**Blast radius:** (for example: rendering, UI, localization, docs)

Describe any edge cases, device testing notes, or rollback steps.
