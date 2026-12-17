---
status: accepted
---

# One Islet per Island, and an Item is seen in its Zone view

Each Island is one Islet, with one Stage building per Stage along a single path. In the World an Island shows its Stage buildings; a person sees its Items by opening a Zone, which shows that Zone close up in a Zone view, with its open Items, its Cluster and its Outcome features, and the rest of the World faded behind it.

ADR-0006 drew each Island as a group of islets, one per Zone, joined by stepping stones, with every Item's object on its Zone's islet. That made Islands with many Stages sprawl, crowded the World with small objects, and left Stage names hidden so the World stayed readable (#252). One Islet per Island keeps every Island the same kind of thing at World size, and the Zone view gives Items the room they need. The agreed look is in `docs/world-islet.md`.

The Zone view is a state of the World page, not a page of its own:

- **No address.** Opening a Zone doesn't change the URL, and a reload shows the World. The Zone view is a way to look, not a place to link to; its Board link is the place to link to.
- **A cut, not a camera flight.** Going in and out is instant, so it is safe for reduced motion and never makes anyone wait.
- **Drawn over the World.** The World is drawn, faded under a veil of sky, and the Zone's islet is drawn again over it. Nothing outside the Zone can be chosen or moved while it is open.
- **Getting back** is "Back to World" or Escape, to the World as it was, with focus on the Zone's name.

## Considered options

- **A route per Zone** (`/world/zones/:id`): rejected for now. A shared link would open on one Zone with no World behind it, and going back would rebuild the whole World.
- **Zooming the World's camera onto the islet**: rejected. Neighbouring islets stay in the way, and a flight is motion that reduced-motion users would have to skip.

## Consequences

- The Zone view is built first on today's islets (#275); one Islet per Island follows (#276), and the Zone view then shows the Zone's Stage building at the back as its landmark.
- An open Zone view draws the World twice in a frame. Only while it is open, so the World's own numbers don't change.
- A Dormant Island's Zones don't open a Zone view yet (#278).
