# PR #290, attempt 2f809e4

- **PR:** [#290 feat(web): Zone view: open one Zone close up, and get back (#275)](https://github.com/nicharee03/islet/pull/290)
- **Issue:** [#275](https://github.com/nicharee03/islet/issues/275)
- **Commit:** [`2f809e4`](https://github.com/nicharee03/islet/commit/2f809e4126bc8968a77f51a1a7317a194e93c25f), 2026-12-17T09:01:36Z
- **Before:** `../before/` (PR base `ceb39af`)

## What changed

- `f26f90d` test(e2e): shot fixture names Zone views to shoot and serves Grove's Board (#275)
- `4cf89b3` feat(web): Zone view: open one Zone close up, and get back (#275)
- `1197770` docs: Zone view in the glossary, and ADR-0007 (#275)
- `0f090b2` chore: shots for the PR's Evidence (removed in the next commit)
- `2f809e4` chore: take the PR's shots back out

_11 files changed, 535 insertions(+), 39 deletions(-)_ (against `ceb39af`)

## mai's verdict

**waiting.** The PR is still open. No review, review comment or PR comment from mai on this PR. The Zone view is not in these shots: they were taken with main's shot script, which doesn't shoot Zone views (this PR adds them to the script and fixture); the PR's own Zone shots are in the project files under `design-loop/shots/275/`.

## Shots

11 shots: home-detail.png, home-new.png, home-open.png, home.png, island-canopy.png, island-grove.png, island-harvest.png, island-solo.png, island-sprout.png, landscape.png, portrait.png. The script exited 1 because of console warnings (three.js PCFSoftShadowMap notice); the World drew; report.json lists no problems.

Before: 11 shots: home-detail.png, home-new.png, home-open.png, home.png, island-canopy.png, island-grove.png, island-harvest.png, island-solo.png, island-sprout.png, landscape.png, portrait.png. The script exited 1 because of console warnings (three.js PCFSoftShadowMap notice); the World drew; report.json lists no problems.
