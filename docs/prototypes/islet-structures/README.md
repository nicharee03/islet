# Islet structure designs

Throwaway design page for what stands on each Stage's place on the Islet (#294). Not part of the app. The design is not agreed yet.

Open `index.html` in a browser. It is one file with its source inline, so there is nothing to build. It loads three.js from jsDelivr, so it needs an internet connection.

Eight structures in Stage order, and not every one is a building. Each has one theme, and every detail on it serves that theme. The line-up runs from wheels to roots: light things that could still drive off stand low at the front, lived-in rooms higher up, one landmark on the summit, and the dock house at the harbour. Every Island mixes what grows with what was salvaged, so no structure is only nature or only tech. There are three landmarks, the windmill, the observatory and the ferris wheel house, and an Island has one of them.

The look is after the end: each structure is a kitbash of what was left, mended with mismatched sheets, with pipes, aerials, tanks, signs and solar panels bolted on, and plants taking it back.

Each has one outline of its own: two or three big salvaged things stacked off balance, with something tall or overhanging.

They are blockouts: shape, size, colour and the telling details, not finished models.

Each stands on its place from the terrain designs ([`../islet-terrain/`](../islet-terrain/)), at that place's size: radius 0.42 for a medium place, 0.66 for a large one. The checkbox shows the place. The page checks itself: no part of a structure may reach past its place. A failed check shows under the structure. The dock house's pond, boardwalk and boat are off its place, as in terrain, and are left out of the check.

Colours are the `--world-*` tokens, copied from `apps/web/src/shared/styles/tokens.css` into the page.
