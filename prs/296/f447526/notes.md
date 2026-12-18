# PR #296, attempt f447526

- **PR:** [#296 docs: Islet structure designs as a prototype (#294)](https://github.com/nicharee03/islet/pull/296)
- **Issue:** [#294](https://github.com/nicharee03/islet/issues/294)
- **Commit:** [`f447526`](https://github.com/nicharee03/islet/commit/f447526707ac53908fe6430abab4a64278c1ea6b), 2026-12-18T11:30:22Z
- **Before:** `../before/` (PR base `f6c4865`)

## What changed

- `9882931` docs: each Islet structure has its own light colours (#294)
- `4509518` Merge remote-tracking branch 'origin/main' into claude/project-thread-iguc3v
- `f447526` test(web): World tests wait for the renderer before acting through it

_3 files changed, 1012 insertions(+), 1 deletion(-)_ (against `f6c4865`)

## mai's verdict

**waiting.** The PR is open. No review or review comment from mai; the one PR comment under mai's login is an automated note about a failing check, not a verdict. This push gives each structure its own light colours on the design page, merges main and fixes a World test's timing; no World drawing code changes in the PR's own diff.

## Shots

11 shots: home-detail.png, home-new.png, home-open.png, home.png, island-canopy.png, island-grove.png, island-harvest.png, island-solo.png, island-sprout.png, landscape.png, portrait.png. The script exited 1 because of console warnings (three.js PCFSoftShadowMap notice); the World drew; report.json lists no problems.

Before: 11 shots: home-detail.png, home-new.png, home-open.png, home.png, island-canopy.png, island-grove.png, island-harvest.png, island-solo.png, island-sprout.png, landscape.png, portrait.png. The script exited 1 because of console warnings (three.js PCFSoftShadowMap notice); the World drew; report.json lists no problems.
