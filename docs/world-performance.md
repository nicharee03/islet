# World performance

Whether a World drawn in 3D with three.js, with its art built in code, runs well enough on ordinary devices (#21). This page is the method and the results. The renderer decision that follows from it goes in an ADR.

## What is tested

The prototype at [`docs/prototypes/world-performance/index.html`](prototypes/world-performance/index.html) is throwaway code, kept here so the results can be reproduced. It isn't part of the app.

It draws more than the MVP will usually show:

- 5 Islands with 4, 5, 6, 7 and 8 Zones. Each Zone is an islet, joined to the next by stepping stones.
- Each Island has its own Island theme (moss garden, neon harbour, meadow farm, blossom village, mushroom hollow), with its own kit of Item tiers and moving parts: windmill sails, boats, a hot-air balloon, hopping critters, petals and fireflies.
- 150 objects per Island (750 in all), at the Item tier for their Zone, plus a Cluster in every Zone
- Waterfalls, clouds, petals and bobbing Islands
- HTML labels over the canvas for every Island, Zone and Cluster, moved every frame
- Shadows on, pixel ratio up to 2

How it keeps the work down: the still scenery of each Island is merged into one mesh per material, and buildings of each Item tier are drawn with instancing.

## Targets

From #21:

| Device | Frame rate | Slowest frames (p95) | Hover |
|---|---|---|---|
| Mid-range laptop with integrated graphics, Chrome and Firefox | About 60 fps | Under 33 ms | Under 100 ms |
| Mid-range phone | About 30 fps | | Under 100 ms |

A screen can't show more frames than its refresh rate, so on a 60 Hz screen the best possible result is 60 fps.

## Method

1. Plug the device in and close other apps and browser tabs.
2. On a laptop with two graphics chips (such as Intel and NVIDIA), make the browser use the integrated one: Windows Settings → System → Display → Graphics → the browser → **Power saving**. The result shows the chip that was used.
3. Open the prototype:
   - **Laptop:** open `docs/prototypes/world-performance/index.html` in the browser. It loads three.js from jsDelivr, so it needs an internet connection.
   - **Phone:** on the laptop, run `python -m http.server 8080 --directory docs/prototypes/world-performance`, then open `http://<laptop's IP address>:8080` on a phone on the same Wi-Fi. Allow the firewall prompt if Windows asks.
4. Leave the settings as they are: Shadows on, Pixel ratio 2.
5. Wait 5 seconds after the page loads, then press **Run benchmark (20 s)** and don't touch the device. It pans for 8 s, zooms for 7 s, then hovers over random buildings for 5 s.
6. Run it 3 times. Record the middle result of the 3 (the median average fps, with that run's other numbers).
7. Press **Copy results** and add a row to the table below. Note the screen's refresh rate.

How the numbers are taken:

- **Frame times** are the gaps between `requestAnimationFrame` calls during the run. Average fps is frames ÷ seconds. p95 is the frame time that 95% of frames beat.
- **Hover** is the time from a pointer event, sent at a random moment, to the end of the next frame that shows the result. It includes the raycast and the wait for the next frame.
- **Draw calls and triangles** are averaged from three.js's `renderer.info` over the run, including the shadow pass.

## Results

| Date | Device | Graphics | Browser | Refresh | Pixel ratio | Avg fps | p95 | Hover p95 | Pass |
|---|---|---|---|---|---|---|---|---|---|
| 2026-12-12 | Laptop, i7-13700H (automated check, one theme) | Intel Iris Xe (integrated) | Chromium 160 (Playwright) | Above 60 Hz | 1 | 102.6 | 11.8 ms | 8.5 ms | Yes |
| 2026-12-12 | Laptop, i7-13700H (automated check, 5 themes, middle of 3 runs: 75.0, 84.6, 89.5 fps) | Intel Iris Xe (integrated) | Chromium 160 (Playwright) | Above 60 Hz | 1 | 84.6 | 12.4 ms | 9.0 ms | Yes |
| 2026-12-12 | Laptop, i7-13700H (by hand, middle of 3 runs: 50.2, 96.0, 98.5 fps) | Intel Iris Xe (integrated) | Chrome 158 | Above 60 Hz | 1.25 | 96.0 | 12.4 ms | 10.9 ms | Yes |
| | Laptop | | Firefox | | | | | | |
| | Phone | | | | | | | | |

The first row is a single automated run by Claude through Playwright, not the 3-run method above, to check the prototype works. It used 750 objects, 221 draw calls and about 143,000 triangles. The other rows still need measuring by hand.

## Decision

Pending: once the rows above are filled in, an ADR records the renderer. If the targets are met, it records three.js with art built in code. If not, it records what changes instead: lower detail settings, or a return to DOM/CSS with pre-rendered images.
