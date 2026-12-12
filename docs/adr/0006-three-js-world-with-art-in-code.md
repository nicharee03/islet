---
status: accepted
---

# The World is drawn with three.js, with its art built in code

The World is drawn in 3D with three.js (WebGL). Its art is built in code from simple shapes, cel shading and a colour palette per Island theme, with no image files. Each Island is a group of floating islets, one per Zone, joined by stepping stones.

The first plan was DOM/CSS with pre-rendered images. We moved away from it because nobody on the project can paint or model, and images would need a matching set for every Item tier, Island tier and Island theme. Built in code, a new tier or theme is a palette and a few shapes, and everything shares the same angle and light.

The performance prototype (#21) passed on a laptop with integrated graphics (Intel Iris Xe) in Chrome 158. With 5 Islands, 4 to 8 islets each and 750 objects, the middle of 3 runs was 96 fps, with slowest frames (p95) at 12.4 ms and hover at 10.9 ms. The method and all results are in `docs/world-performance.md`.

## Considered options

- **DOM/CSS with pre-rendered images**: rejected. It needs an artist or image generation, and keeping a large image set matching is hard.
- **PixiJS (2D WebGL)**: rejected. It's still image-based, so it has the same art problem.

## Consequences

- Firefox and phones weren't measured. Phones are covered by #63. One of the three Chrome runs dropped to 50 fps, so the World should offer a lower detail setting (no shadows, pixel ratio 1) if real users hit slow frames.
- WebGL draws to one canvas, so the page can't see its objects. Zone labels and anything interactive need HTML over the canvas, for keyboard and screen reader users and for Playwright tests.
- three.js is loaded only when the World opens, so other pages don't pay for it.
- To keep draw calls low, still parts are merged and repeated objects are instanced (drawn as many copies in one call).
