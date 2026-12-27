# starship-3d — Repository Workflow & Agent Rules

This repository hosts **Starship Block 2 3D Interactive Cutaway** (`https://starship.marcoscamara.com`).

## Mandatory Skills

1. **Always use `poteto-mode`** for feature work, refactors, UI/3D changes, and verification:
   - Read and follow `/Users/marcospenelascamara/.local/share/t3-skills/poteto-mode/SKILL.md` and `/Users/marcospenelascamara/.local/share/t3-skills/poteto-mode/worker.md`.
2. **Always use the `pr` skill** whenever creating or updating a Pull Request:
   - Read and follow `/Users/marcospenelascamara/.claude/skills/pr/SKILL.md` (`## Summary` with concise diagram/diff/tree, `## Evidence` with Before/After screenshots or test output, and `## Merge Danger` with Door and Blast Radius).

## Git & Pull Request Workflow

- Remote: `origin` → `https://github.com/MarcosCamara01/starship-3d`
- Default branch: `main` (keep clean; do not push feature work directly to `main`).
- Create a descriptive feature branch (e.g. `feat/...`, `fix/...`), commit logical changes, push to `origin`, and open a Pull Request targeting `main` using the `pr` skill format.

## Required Verification Before Opening / Updating a PR

- `npx tsc --noEmit`
- `pnpm build`
- `node scripts/i18n.mjs`
- `node scripts/volumes.mjs`
- Visual verification on desktop and mobile when UI or 3D scene files change.
