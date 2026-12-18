# Islet structure designs

Throwaway design page for what stands on each Stage's place on the Islet (#294). Not part of the app. The design is not agreed yet.

Open `index.html` in a browser. It is one file with its source inline, so there is nothing to build. It loads three.js from jsDelivr, so it needs an internet connection.

Thirteen structures, and not every one is a building. Each has one theme, and every detail on it serves that theme. They sort into five kinds by where they stand on the climb, from wheels to roots: on wheels (tuktuk flower stall, noodle cart, food truck), came and stayed (bus stop, tram tea house, paddle-boat house), rooted (water tower apiary, conservatory, fish-jaw scrap works), landmark (windmill, observatory, rotor-pod grocery) and harbour (dock house and boat). An Island takes some of each, so Islands differ. Every Island mixes what grows with what was salvaged, so no structure is only nature or only tech.

The look is after the end: each structure is a kitbash of what was left, mended with mismatched sheets, with pipes, aerials, tanks, signs and solar panels bolted on, and plants taking it back.

Each has one outline of its own: two or three big salvaged things stacked off balance, with something tall or overhanging.

They come in three sizes, one for each size of place in the terrain: carts on small places, vehicles and huts on medium ones, landmarks and big houses on large ones.

What the reference images have in common, and what the structures are being reworked towards (done so far: bus stop, tram tea house, water tower apiary, conservatory, windmill, observatory, dock house):

- One mass is plainly the biggest, a second is about half of it, and the rest is small.
- The parts are fat. Roofs, tanks and telescopes are too big for what carries them, and thin masts and ladders are there to show how fat the rest is.
- Each structure keeps to one main colour, one second colour and a little of one bright one.
- Detail is gathered where people are (door, awning, sign, steps, pots) and the big surfaces are left quiet.
- Round shapes sit against square ones.
- Plants come in a few big clumps, not sprinkled everywhere.
- Nothing stands straight or sits in the middle: towers lean, tanks slump, a room hangs off one side.

The surfaces are shaded and worn the way the World's own buildings are in `apps/web/src/features/world/theme.ts`: four flat tones of light, rust flakes and streaks in three warm colours on metal and paint, cracks and dirt on the rest, moss on the broadest tops and vines down the walls. Each structure stands on a patch of worn earth.

Proportions are pushed on purpose: bodies wider at the top than at the foot, thin legs under fat tanks, and on each structure one thing far too big for it (the teapot, the clock, the telescope, the noodle bowl).

Windows, lamps and lenses glow, with a halo round each. Each structure has two light colours of its own, one for its big lights and one for its small ones, taken from the World palette with the colour turned up (aqua at the bus stop, honey gold at the apiary, lime in the conservatory, furnace orange in the scrap works). `docs/world-islet.md` says only the existing lit token is used, so that line changes if this is agreed. Each card also shows the structure quiet, with every light dark: `docs/world-islet.md` says a Stage with no open Items is drawn the same but unlit. There is no unlit token yet, so the quiet state uses the dark glass colour the World's lit material has under its glow.

For the build: each structure here is many separate parts. ADR-0006 keeps draw calls low by merging still parts, so a built structure would be merged per material the way `theme.ts` bakes the old buildings. The three wear materials are shared by every structure so that this stays possible.

They are blockouts: shape, size, colour and the telling details, not finished models.

Each stands on its place from the terrain designs ([`../islet-terrain/`](../islet-terrain/)), at that place's size: radius 0.42 for a medium place, 0.66 for a large one. The checkbox shows the place. The page checks itself: no part of a structure may reach past its place. A failed check shows under the structure. The dock house's pond, boardwalk and boat are off its place, as in terrain, and are left out of the check.

Colours are the `--world-*` tokens, copied from `apps/web/src/shared/styles/tokens.css` into the page.
