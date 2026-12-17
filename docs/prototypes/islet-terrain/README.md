# Islet terrain designs

Throwaway design page for the Islet's ground ([`docs/world-islet.md`](../../world-islet.md)). Not part of the app.

Open `index.html` in a browser. It is the built page. It loads three.js from jsDelivr, so it needs an internet connection.

Six islets, land and water only, two for each size: 1 to 3 Stages, 4 to 6, and 7 or 8. The checkbox shows the path and the place for each Stage building. The page checks itself: each place must be level, dry, inside the rim and clear of the others, and the ground must climb in Stage order and end at the harbour. A failed check shows under the islet.

`terrain.ts` and `terrain.html` are the source. To rebuild, bundle `terrain.html` with Vite, with `three` marked external, and inline the script and styles into `index.html`.
