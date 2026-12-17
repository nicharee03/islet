# Islet

Islet is a personal productivity and tracking tool that shows real-life progress as a world of miniature floating islands. Job application tracking is its first use, but the core concepts are deliberately generic.

## Tracking

**Tracker**:
A named body of things a user is tracking, such as "Job Search 2027".
_Avoid_: Board, project, workspace, list

**Item**:
One tracked thing inside a Tracker, such as a single job application.
_Avoid_: Card, entry, record, application (outside job-specific copy)

**Stage**:
A step in a Tracker's workflow that an Item moves through, such as Applied or Interview.
_Avoid_: Status, column, phase, step

**Template**:
A starting point a Tracker is created from, supplying its initial Stages and Fields. The Tracker gets its own copy, so later changes on either side don't affect the other. "Job Applications" is the first Template.
_Avoid_: Tracker type, blueprint, preset

**Archived**:
A Tracker the user has put away. It is hidden from Conventional views but kept, and can be restored. Permanently deleting a Tracker is a separate action.
_Avoid_: Deleted (for this), hidden, inactive

**Stage change**:
A record that an Item entered a Stage at a given time: either moved there from another Stage, or placed there when it was created. Stage changes are never edited. Together, they form the Item's Stage history.
_Avoid_: Transition, move, status change

**Field**:
A typed piece of information a Tracker records about each of its Items, such as Company or Salary. Each Item holds one value per Field.
_Avoid_: Property, attribute, column

**Closed**:
An Item that has finished its journey. A closed Item keeps the Stage it reached and carries an Outcome.
_Avoid_: Archived, done, finished

**Outcome**:
How a closed Item ended: positive, negative or neutral, labelled by the Template (such as Offer accepted, Rejected or Withdrawn). An Outcome is not a Stage.
_Avoid_: Result, status, resolution

**Task**:
A to-do on an Item, optionally due at a date and time. Deadlines, interviews and assessments are all Tasks.
_Avoid_: Todo, action, event, deadline (as a separate concept)

**Note**:
A timestamped free-text entry on an Item.
_Avoid_: Comment, log, journal

**Email import**:
Bringing information from a user's email into their Trackers, started by the user. Islet only reads the email and never changes it. An Email import produces Suggestions, never changes.
_Avoid_: Sync, email sync, integration

**Suggestion**:
A change Islet proposes from an email, such as a new Item, a Stage change, closing an Item with an Outcome, or a Task. Nothing changes until the user accepts it, possibly after editing it. A rejected Suggestion is gone.
_Avoid_: Proposal, draft, pending change, recommendation

## World

**World**:
The interactive isometric view of a user's progress. It is a live reflection of their Trackers, and the place they visit to see progress and navigate. Work itself is done in conventional views.
_Avoid_: Map, game, scene

**Island**:
The World's representation of one Tracker.
_Avoid_: Level, world (for a single island)

**Home Island**:
The user's own Island at the fixed centre of the World, present from sign-up before any Tracker exists. It represents no Tracker and holds no Items. Stepping stones join it to every Island, Dormant ones included. It grows through the same five tiers as an Island, counted over every Milestone in every Tracker, archived ones included. Suggestions waiting and upcoming Tasks from all Trackers are reached from it. Called Home in the interface.
_Avoid_: Hub, base, centre, dashboard, central islet

**Islet**:
An Island's floating land in the World. Each Island has exactly one, with a Stage building for each of its Stages along a single path.
_Avoid_: Platform, Zone islet

**Zone**:
The part of an Island that represents one Stage. In the World it is that Stage's Stage building on the Island's Islet, and it opens close up in the Zone view, where the Items in that Stage appear.
_Avoid_: District, region, area

**Zone view**:
One Zone opened close up, with the rest of the World faded behind it and out of reach. Its open Items show as objects, with a Cluster for the overflow, and its closed Items as Outcome features. It links to the Board at that Stage. It has no address of its own: a reload shows the World.
_Avoid_: Zone page, zoom, close-up mode

**Stage building**:
The one building that stands for a Zone on its Island's Islet, in Stage order along the path. It is built up by how far through the Stages its Stage comes, using the same four steps as Item tier. Next to each other, Stage buildings are of different kinds. The last Stage's is always the dock house. It is not an Item's object.
_Avoid_: Zone building, Item object

**Cluster**:
A group of Items shown as a single object when a Zone is too crowded to show each one. It opens the Board at that Zone's Stage.
_Avoid_: Stack, group, pile

**Dormant Island**:
The Island of an Archived Tracker. It keeps its growth but no longer changes.
_Avoid_: Dead island, ruin, memorial

**World theme**:
The visual family a user chooses for their whole World, such as overgrown or neon. Every Island theme belongs to one World theme, and the World theme also decides how the Home Island looks. Changing the World theme moves every Island to the matching Island theme in the new family.
_Avoid_: Global theme, skin

**Island theme**:
The visual style a user chooses for an Island, as one variant within their World theme, such as overgrown megacity within overgrown. A new Island starts on the variant the fewest other Islands use. It doesn't affect the Island's growth. It decides the kinds of Stage building and Item object, by position rather than Stage name, so Stages a user adds or renames still fit. So far there is one World theme, overgrown, with two Island themes: nature and tech.
_Avoid_: Skin, biome, style, building style

**Item tier**:
How built-up an Item's object looks in the Zone view, set by how far through its Tracker's Stages the Item has got. The first Stage is always the lowest tier and the last Stage the highest. Stage buildings use the same four steps.
_Avoid_: Item level, stage art

**Island tier**:
How grown an Island is, reached by passing Milestone thresholds. There are five, and the lowest already looks complete. Beyond the top tier, more Milestones add small details instead, so growth never visibly stops.
_Avoid_: Island level, size

**Conventional view**:
A non-game view of tracking data, such as a list, board or table, where day-to-day work is done.
_Avoid_: Classic view, productivity view

## Progression

**Progression**:
The cumulative, automatic growth of the World, earned through Milestones. Progression never decays and is never taken away by bad Outcomes or deletion, except when a mistake is undone shortly after it was made.
_Avoid_: Score, XP, level (until defined)

**Milestone**:
A meaningful real-world step that earns Progression: creating an Item, an Item reaching a Stage for the first time, completing a Task, or closing an Item with any Outcome.
_Avoid_: Achievement, action, event, point
