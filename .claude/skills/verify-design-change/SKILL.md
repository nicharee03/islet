---
name: verify-design-change
description: Verify any change to how the World looks (islets, Islands, Home, buildings, plants, paths, water, the --world-* palette, World labels) before calling it done or opening a PR.
---

# Verifying a design change to the World

A successful edit or green unit tests don't prove the World looks right. Check it the way mai
checks it: by looking at it, before and after, against the issue.

This covers everything drawn in `apps/web/src/features/world/` and the `--world-*` tokens in
`apps/web/src/shared/styles/tokens.css`. It doesn't cover the tracker screens yet.

## 1. Static checks (must pass)

In `apps/web`: `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test`.

## 2. Palette check (must pass)

```sh
git diff main -- apps/web/src/features/world ':!*.test.*' | grep -E '^\+' | grep -nE "#[0-9a-fA-F]{3,8}\b|0x[0-9a-fA-F]{6}\b"
```

No output. Every colour comes from a `--world-*` token, read through `TOKENS` in `theme.ts`.
Add a new token only when the issue asks for one, and then add it in `tokens.css` and `TOKENS`.

## 3. Screenshots, before and after

From `e2e/` (run `npm ci` there and in `apps/web` once):

```sh
npm run shots -- --ref main   # before: world-shots/out/main/
npm run shots                 # after, the working tree: world-shots/out/now/
```

In a cloud session, prefix both with `PW_CHROMIUM=/opt/pw-browsers/chromium`.

The script (`e2e/world-shots/shoot.mjs`) starts Vite only, with no Docker or database, answers
every `/api` call from `e2e/world-shots/fixture.mjs`, and turns on reduced motion so the shots
are stills. The sample World has Home, Islands at Island tiers 0, 2 and 4 in both building
styles, a Dormant Island, a crowded Zone with a Cluster, closed Items of both Outcome kinds,
and a long Stage name. If the change needs something the fixture lacks (a new tier, many
closed Items), add it to the fixture first, in its own commit.

Each run writes `landscape.png`, `portrait.png`, `home.png`, `home-open.png`,
`home-detail.png`, `home-new.png`,
`island-sprout.png`, `island-grove.png`, `island-canopy.png` and `report.json`.

## 4. Look at every pair

Open each before and after image with the Read tool and write one line for each of these:

- Each acceptance criterion in the issue: met or not, and which shot shows it
- Each rule under "Lessons" below: still holds, or what broke
- Anything that changed that the issue didn't ask for

## 5. Numbers (must pass)

Compare `world-shots/out/now/report.json` with `world-shots/out/main/report.json`:

- `console`: no entry that isn't also in `main`
- `problems`: empty
- `overlappingLabels` in each view: no pair that isn't also in `main`
- `drawCalls`: at most 10% above `main`; `triangles`: at most 20% above `main`
- `frameMsP95`: note it, but don't gate on it. Headless Chromium draws on the CPU, so it is
  slow and noisy. Real frame rates are measured by hand (`docs/world-performance.md`).

## 6. If anything fails

Fix it and rerun from step 1. Don't hand back partly checked work. After 3 full rounds that
still fail, stop and report what fails, with the shots.

## 7. Hand back

In the PR's **Evidence** section, list the checks above with their results, the before and
after numbers, and what each shot showed. Under **Limitations**, say what wasn't checked:
a real phone, Firefox, real data.

When mai turns down a look, add the reason to "Lessons" in the same PR, so later changes
get it right without being told.

## Lessons

From past World issues. Each one is a rule a change must not break.

- `docs/world-islet.md` is the agreed design for an Island's Islet (#279). Where an older
  lesson below speaks of one islet per Zone with one building, it now holds for the Zone
  view's ground, which keeps today's islet; on the Island's Islet the doc wins (#276, #279)

- Plants never share the grass colours (#118)
- Water stays clear: nothing floats in the open water beside an islet (#102, #128)
- Islets are placed on purpose, with room between them (#130)
- An Island is one Islet with one Stage building per Stage, in Stage order along its path.
  In the Zone view the Stage building stands at the back, with the Zone's Items, Cluster and
  Outcome features in front of it (#276, #279, replaces #122 on the Island's Islet)
- The plant cluster stands clear of the upper level (#126)
- Levels read as land with grassy slopes, not cake layers (#124)
- Raised ground matches its islet's colours (#114)
- No paved path on islets. Water and open ground lead the eye from the way in at the front
  left up to the building, and lily pads arrive at the pond (#139, replaces #135). On an
  Island's Islet this is replaced by #285 and #301: the way runs in one gentle S-curve from
  the way in at the front left to the way out at the back right, each Stage building beside
  it in order, so every Islet reads "in at the left, out at the right" on screen (#279). The
  S is a route, not a drawn trail: it is implied, as the #301 lesson below says
- Open ground must not read as a path: no sand colour, no tapering trail, no lined edges.
  A glade is a broad soft patch of lighter grass (#141)
- Islets are composed like the reference pictures: the building stands back and to one side,
  the front is open ground, and water crosses it in a wide bend to a long fall off the rim.
  A building in the middle leaves no room for the eye to travel (#144)
- Every waterfall ends in a pond; none ends in thin air (#146)
- Lotuses afloat on ponds are small; flowers on the ground are the big ones. Flower shape
  differs from islet to islet (#146)
- Nothing that belongs on the ground hangs past a ledge: after moving a building, check what
  was placed relative to it (#146: its doorstep floated)
- No fixed piece repeats at the same place on every islet. The pond shelf is on most islets,
  not all, at its own place on the rim; whatever belongs to it follows it (#148)
- One look per kind of thing: there is one pond platform, the pond shelf. A waterfall runs
  from the rim to it and ends there; no fall passes through a platform (#150)
- Only water is a water colour: nothing that holds things (a boat, a trough) is teal inside,
  or it reads as flooded (#151)
- Animals take colours a real one has: koi are white, red-orange and black, with pale fins (#151)
- A building is one place with a purpose, and shows it from above: a library by its shelves
  of coloured spines, a conservatory by its ribs and the plants bursting out. What tells the
  theme must not hide under a roof or awning from the World's camera (#153)
- Buildings are big: the landmark of their islet. A building's extras stay within reach of
  its own footprint, clear of the dock on the right (#153)
- A reward marker belongs to this World: a golden lotus or a shrine lantern, never a bare
  spike. The boat is wood, with a paler floor so it stays dry to the eye (#156)
- Detail grows from front to back: the front is open, the building stands clear of the plants,
  and the back rim is the fullest part. Back plants are leaves only, to keep triangles down (#156)
- One salvaged-world look on every islet: a ruin at the back rim, a piece of salvage at the left
  rim, old concrete and a drain pipe in the rock, rubble at each building's foot. Man-made things
  are concrete or rust and carry moss. Detail must show from above, not hide under the rim (#158)
- Outcome features stand at the front right of the rim, never on the stream, the glade or the
  way in. A waterfall starts at the rim and falls outside the land, never through it. Lamps are
  old street lamps, rusted and leaning, not a clean pole with a ball. The golden lotus has a
  gradient along its petals (#161)
- Audit every building and prop in the gallery, not only the islets: nothing looks brand new.
  Each building carries rust or moss; rubble is broken pieces, not one clean slab; lights are box
  lanterns or street lamps, never a bare ball (#164)
- The palette is worn: what people made is faded (rust, slate, ochre, mauve, verdigris), what
  grows keeps its colour. No candy-bright man-made colour (#166)
- Big or tall details stand at the back: the front third of an islet stays open and low. Tall
  salvage goes to the back-left rim, lamps to the building's corners (#168)
- The back rim is not only denser but taller: the tallest ruin, a second tall plant and reeds
  stand there, so an islet rises from an open front to a high back (#170)
- Home is all water and plants, not a piece of the old city: no ruin, salvage, rubble or
  concrete on Home. The salvaged-world look is for Islands only (#159)
- Home's pond spills over its rim in thin falls and drips that break into mist. This is asked
  for on Home only; on Islands every waterfall still ends in a pond. Home's edge has no grass,
  no ring of rocks all round, and no green blobs draped over it (#159)
- The last Stage's islet is a harbour: a big pond, a dock house on stilts over the water, a
  boardwalk in and the boat afloat. Its land is flat, and its building is the dock house in both
  building styles (#172). On an Island's Islet the last Stage is always the dock house with
  its boat, in both themes: the path ends at the harbour, where the dock house stands over
  its pond and the boat moors at the rim (#279, replaces #172 there)
- At the harbour the boat is docked, not leaving: moored broadside at the islet's edge, with a
  pier from the deck and steps down over the rim to it. What hangs off the rim is marked
  `adrift` and left out of the camera's frame, so it never shrinks the view (#174, #176)
- Buildings are never one flat colour: each surface is shaded, darker at the foot, with rust
  on metal and moss creeping up from the ground and on roofs (#178)
- Wear on buildings has hard edges, not soft blotches: flaked paint, rust bleeding down from
  each flake, streaks from top edges, cracks (#180)
- Tall props (door lamps) stand clear of the building's walls (#180)
- Building wear stays light and warm: a few flakes in rust red, orange and ochre, brown dirt,
  never one dark rust over everything; the building's own colours lead (#183)
- A boat is moored where the water meets the islet's rim, against its landing: the pier stays
  over water, the steps are short, and the boat floats just off the rim near the pond's level
  (#186, #189, #193)
- Plants are never bare blobs in a row: each has a leaf shape and silhouette, and kind, size
  and spacing vary round an islet and from islet to islet (#191)
- Every plant is one someone can name, never a bare ball or a fan of spikes: grass in tufts,
  round lotus leaves on stalks, lotus at a stage of its life (green bud, bud in colour, half
  open, bloom, seed pod, furled leaf), reeds, sprays of small flowers (#195)
- Small plant parts are cheap: flat leaves, open stalks, few faces. A full lotus bloom costs
  about 800 triangles, so blooms stay rare among the small plants (#195)
- Plants grow in clusters, one kind to a cluster, never as singles in a row. Three tiers step
  down from the back: tall stands at the back rim, mid-height drifts in front, short patches
  nearest. Rim growth hangs in bunches of one kind with bare stone between (#197)
- Nothing small grows behind the building line, sides included: only tall, bold plants there
  (lotus stands with big heads, plumed grass, reeds, big leaves) and hanging stems on the rim.
  Mid-height drifts stand level with the building; short patches and ground grass forward of
  it (#197, #199)
- Heads carry their parts: a bud has sepals and folded petals, a pod has a rim, seeds and a
  withered petal (#197)
- Each tall thing along the back has its own place: no tall plant stands inside another
  (#201)
- A lotus big enough to read is the full flower, tipped toward the front so its open face
  shows; its petals are pale at the foot and coloured at the tip, never a solid pink ball
  (#201)
- Mid-height clusters stand forward of the building line (#201)
- Tall plants at the back are stands of lotus: big round leaves on thin bowed stalks out of
  one clump, low in front and tall behind, buds standing over them (#203)
- A plant made of many pieces is one group at its own spot: an islet sizes each thing about
  where it stands, so loose pieces at the origin fly apart and stretch the camera's frame (#203)
- A lotus leaf is never a flat disc: it dips to its middle, its rim waves, it has one slit and
  pale veins (#205)
- A stand shows the lotus in its forms, each on its own tall stalk over the leaves: closed bud
  (pale, pink at the point), half open, full open, seed pod. No bloom bigger than a leaf (#205)
- "Bigger toward the back" is a half circle round the building, open only at the front: tall
  growth lines it behind and beside the building, tallest at the back, a step lower at the
  sides. Nothing tall stands in front of the building (#207)
- Growth frames the building and never buries it. A stand is tall leaves first: about eight
  leaves and one flower as the accent; a small side stand has leaves only (#209, #213)
- A lotus bloom is a cup of broad petals drawn to a point, pale with pink only at the tips;
  never a star of thin petals (#211)
- Nothing comes up through a lotus leaf: no stalk, reed or frame. A leaf keeps clear of its
  own stand's stalks, and tall things at the back each have a gap of their own (#211)
- No ruins on islets: no wall corner, steel frame or broken columns at the back rim (#211)
- Tall lotus leaves lead the back of an islet: two stands, one big and one smaller so they
  differ. Reeds or plumed grass take the side spot, so the clumps are not all alike (#215, #217)
- On water there are only lily pads and lotuses: no reeds, no drifting petals. Koi swim under
  it and ripples are part of it (#215)
- A cluster mixes plants: the tall one behind, a smaller plant of another kind at its front
  foot. Never the small one behind the tall one (#219)
- Each plant in a cluster stands apart from the next, on a foot of its own: stalks never all
  rise out of one point. "Too tightly packed" means the plants, not their leaves (#221, #225)
- One flower colour and one drift colour to an islet, so its clumps belong together (#223)
- No land plant stands in water: a clump or tuft whose foot is over a pond, pool or stream
  is taken out when the islet is built. Pads and lotuses are the only plants on water (#223)
- A plant is in or out of water as a whole, judged by its foot; never a stalk gone and its
  flower left behind. No grove on the harbour islet: its pond lies there (#225)
- Wide lotus leaves in one stand overlap little: each is small enough to show whole, and the
  one big tall leaf at the back stands over the rest (#227)
- A small lotus bloom is a cup too: with two rings of petals both lean, never a flat star
  with a bud stuck in it (#227)
- No plant part is a squashed sphere or a plain diamond: a flower is a flat face, a bell or a
  cup, and the foot of a tall plant is grass. Check each cluster alone, not only on an islet (#229)
- Leafy plants in a patch stand wider apart than flowers on thin stalks: a patch of young
  lotus is never a pile of leaves (#231)
- Lotus leaves belong to the tall plants only: the stands and the tall plant. A grove is a
  plant of its own: ferns, irises or flower spires (#233)
- Lotus leaves in one stand differ in size and shape: small low in front, big high behind;
  flat, cupped, ruffled or folded; slits narrow and wide. Never a set of copies (#235)
- Small plants carry no lotus leaf either: mid patches are broad-leaf clumps, the low front
  patch is small ferns. The tall plant's leaves each cup and ruffle differently (#237)
- A stand is one clump with a real mix of leaves: very big to small at a glance, and plainly
  different shapes. Subtle differences do not count: they vanish at World size (#239)
- Cohesive beats spread: feet in a stand sit close and leaves layer by height; companions
  sit close to their tall plant. "Apart" meant no two stalks from one point, not a scatter (#239)
- A lotus stand follows the references: one tight base, stalks fanning out, every leaf at a
  level of its own, a skirt of fronds at the foot, a head or two over it. Straight stalks
  side by side at one height are wrong (#241)
- Variety is between clusters too: stands differ in habit (tall and narrow, wide and low) and
  leaf count; companions and patch plants sit unevenly and mix kinds (#241)
- A lotus bloom is rings of broad petals with a short point round a yellow heart that shows:
  outer petals open, each ring inside steeper. Small blooms are built the same way, coarser.
  Never thin petals, never a closed bowl in the middle (#244)
- A rolled young leaf is two rolls meeting along a seam, upright on its stalk. A fern frond
  is widest low down and drawn to a long point, cut into small leaflets (#243, #244)
- The clump right behind a building is a kind of its own: tall leaves and heads only. No
  skirt, no low leaves, no companion plants there: the building hides them (#246)
- Lotus leaves curve as in the references. Seven shapes: flat, deep cup, ruffled, folded,
  heart, a dome whose rim droops, and one swept up on one side like a horn (#246)
- An open lotus is a deep cup, not a flat daisy: each ring of petals stands clearly steeper
  than the one outside it, and petals curve up along their length (#248)
- Crowding comes from count, not closeness: a patch holds two or three plants, a tall clump
  one companion, a stand a light skirt. Thin by taking plants out, never by spreading (#250)
- Tall lotus leaves stay near building height: a stand's big leaf is about 1.15 to 1.3 of its
  size, not more (#254)
- Leaves in one stand are placed first, moved apart as the camera sees them (from in front and
  above), and only then built; random spots alone overlap (#255)
- A lotus stand rises upright: its leaves part up and down more than sideways, so no gap
  opens beside the next cluster (#257)
- Small flower plants (sprays, irises, spires) stay smaller than the lotus (#258)
- If a shot shows another layout, another dev server answered: shoot again before judging
- The building leads on an islet: tall stands stay smaller than it, and their leaves are soft
  greens, not the dark one (#261)
- When plants compete with the building, change the ratio both ways: buildings bigger and
  plants smaller. Calming plant colour alone was not enough (#263)
- The tall plant beside a building stays below its roof and is never the dark green (#265)
- Plant height is set by the buildings: the tallest stand tops the shortest building (about
  1.7 tall) by a little, and nothing rises far above it (#267)
- A thing that moves in parts is baked piece by piece, each piece a child at its joint; one
  bake for the whole leaves nothing to turn (#269)
- Shots are stills: check motion with two live frames some time apart (#269)
- Koi do not all swim alike or at one speed: the tail beat follows the speed, and each koi
  has its own way round, pace and reach (#271)
- A koi has a tapered body, a forked tail and side fins, and its nose follows its course
  (#269)
- Islands ring Home at height levels, so one never hides the next; a second ring starts when
  the first is full, and a dragged Island stays where it was put. Rows, spokes, bent rings and
  straight Islands on a ring were each tried with shots and dropped (#252, #259, #276)
- Each lily pad's stem takes its own pad's green, never one dark stem for every pad (#116)
- Home is a lotus pond, not a world tree (#134; PR #137 was closed unmerged)
- Nothing is planted where the building hides it whole. From the front at 45 degrees a plant
  a step behind shows only over a roof less than that step taller than it (#273)
- Stage buildings are as big as their ground allows; filling only the plot made them too small (#297)
- The dock house is the goal: it stands over its pond, grows like the others, and nothing stands straight in front of the harbour (#299)
- What stands at a Stage need not be a big building: it can be anything, even a tuktuk. Each
  structure has a theme, and its concept is followed consistently. The line-up of kinds in
  `docs/world-islet.md` is on hold until the structure design is agreed (#294)
- The Islet path is implied, never paved: a worn yard at each door, steps only on ramps,
  stones only over water, and open ground between them. On the Islet this replaces #141 (#301)
