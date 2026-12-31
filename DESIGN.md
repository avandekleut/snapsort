# snapsort design

What snapsort is, and the decisions agreed so far. Update this file when a
decision changes, in the same change as the code.

## What it is

People make lists of items, optionally with images, and rank them by picking
between two at a time. A **round** takes several people's rankings of one list
and turns them into a result: an allocation (who gets what) or a vote.

## Ranking

1. **Binary insertion.** Items are placed one at a time into a ranked list,
   best first. Each question halves the range of places the item can go, so
   placing an item into k ranked items takes about log2(k + 1) questions:
   about 530 in total for 100 items. Code: `packages/shared/src/insertion.ts`.
2. **Random order.** Items are placed in a random order, so the order of an
   uploaded list doesn't bias the questions.
3. **Can't decide** places the item right above the one it was compared with.
4. **Progress** is a bar to done, based on the worst-case number of questions
   left. Undo goes back one answer.
   **Milestones** for long rankings, by the estimated comparisons
   (`estimateQuestions`) of the items being ranked: under 30 (about 12
   items), none; from 30, "25%", "Halfway" and "75%" (threshold in
   `lib/milestones.ts`). Crossing one glows the bar strongly once (~750ms), pops a
   label in above it (bigger text, scales up then settles, fades by ~1.2s) and
   buzzes briefly (Android only, `lib/haptics.ts`). It never blocks answering
   or covers a tap area (pointer-events off), and with reduced motion only
   the label shows (no scale or glow). Each fires once per list: the fired ones are stored on the list
   (`milestones`), so undoing past one and crossing it again is silent; re-sort
   clears them. A jump over two announces only the higher and marks both. The
   total is re-estimated on each change, so Not interested or added items change which
   milestones exist, and one only fires when progress actually crosses it.
   **Finish moment:** when the last item is placed on the compare screen (any
   length, including the "N new items to place" flow), the bar fills to 100%
   and a check and "All ranked" pop in for ~1s (with a buzz) before the results
   page. Undo during it cancels the navigation and undoes as usual; a tap
   elsewhere skips ahead. Not for rank-again runs (they have their own finish)
   or the end of triage; opening an already-ranked list doesn't show it
   (`startsFinish` in `lib/finish.ts`). Reduced motion: shown without animation.
5. **After ranking**, drag to reorder or "move to #…" edits the list directly.
   It doesn't record new comparisons.
6. **Re-sort / Start over** starts your own comparisons again from scratch. It is
   personal (it never touches anyone else's ranking), so it is a quiet "Start
   over" text link at the bottom of the Ranking tab for everyone who has started
   (owner and participants), plus Re-sort in the compare screen's gear. Not on
   the Settings tab. Acts at once with an Undo toast.
7. **Rank again** sends ranked items back through the search from scratch.
   - **Entry points** (results page): tap a row to open its item sheet
     (see "Results rows and the item sheet" below) and press "Rank again",
     or use "Select" mode (checkboxes, drag off) with "Rank N again".
   - **Mechanics** (`rankAgain` in `insertion.ts`, `startRankAgain` in
     `lists.ts`): the items leave the sorted list and wait as pending, in
     random order (like normal insertion, not selection order), and are placed
     one after another by ordinary binary insertion over everything that
     remains, with no head start near the old position. One item takes about
     log2(n) questions.
   - **Screen:** the normal compare screen. The overall progress bar is
     replaced by "Ranking Cherry again: about 6 questions" (or "Ranking 3 again:
     about 18 questions"), the worst case left, counting down. No milestones
     for these runs. A Cancel button sits in the header. On finishing, it
     returns to the results page, scrolls to and briefly rings the new
     positions, and shows a "Ranked … again" undo toast.
   - **Undo and cancel:** answers undo as usual; the run keeps its own history.
     Cancel, or undoing past the first answer, restores the whole list as it
     was (positions, not interested, milestones, history). A finished run is one
     undo step on the results page. Not interested during a run works as usual (on the item
     being re-ranked it goes to Not interested; undo brings it back). Adding,
     removing or re-sorting items, or moving one back from Not interested,
     ends the run's cancel/undo ability (history is cleared, as it already is
     for those).
8. **Adding items later** places only the new ones, about 7 questions each for
   100 items. In a round, someone who already finished gets a short task for
   the new items, and their ranking counts as incomplete until they do it.
9. Not doing: a score model (Elo, Bradley–Terry) or "keep refining" mode.

### Compare screen on phones

1. **Layout:** held upright, the screen splits into a top half and a bottom
   half, each filled by one item. Landscape, tablets and desktop show the two
   side by side.
2. **Pick by tapping** anywhere in a half, including its empty space. Because
   each half reaches the middle of the screen, the top item can be tapped just
   above the centre, within reach of a thumb. No flick or swipe gesture to pick.
3. A bar at the bottom holds a small Undo icon button on the left, a centred
   "Can't decide" pill (at least 48px tall, about half the screen wide, where
   the thumb rests) and a settings button on the right.
4. Full-height layout with `dvh` units and safe-area padding, no page scroll,
   and no pull-to-refresh on this screen.
5. The next question is always against one of two possible items, so both of
   their images load while you decide.
6. Not now: installing as an app (PWA) and offline use.

### Progress sidebar

While ranking, a sidebar shows the ranked list so far, to make progress less
abstract than the bar.

1. It shows a bracket over the range where the current item can still go,
   narrowing with each answer; the item it is being compared with, marked
   inside the bracket; a brief highlight where each item lands ("Mango → #4");
   and the count of items still to place. The progress bar stays.
2. Collapsible. On desktop and tablets it is open by default and scrolls to
   keep the bracket in view. On phones there is no rail and no landing
   message: the progress bar shows progress, and a small "12 ranked" button
   next to it opens a bottom sheet with the full list, the bracket and
   dragging. (A slim rail was built first and dropped: too little room, and
   initials or tiny thumbnails don't identify items.)
3. Placed items can be dragged in it at any time during ranking. This changes
   the list directly, like the drag at the end; nothing is re-sorted. If the
   moved item was inside or at the edge of the current item's search range,
   that search restarts (at most about log2(n) more questions); otherwise the
   range just shifts. A move is one step for Undo.
   Built slightly differently: the search only knows two direct answers (worse
   than the item at lo − 1, better than the item at hi), so only moving one of
   those two items restarts it. Moving any other item keeps both answers true,
   so the range follows them (it grows or shrinks if the item was dragged into
   or out of it). Same result, fewer questions. See `moveMidSort`.
   **Dragging** (here and on the results page, `components/sortable-row.tsx`):
   the whole row is the handle. Touch: press and hold 300ms (moving over 5px
   first cancels it, so a normal swipe scrolls the list and the sheet); the
   row lifts with a shadow and slight scale, and the phone buzzes 10ms where
   supported. Mouse: drag from anywhere on the row after 5px, so the buttons in
   rows still click (text fields in rows are left alone). Grip dots show
   faintly on hover only with a fine pointer, never on touch. Keyboard: rows are
   focusable; space picks up, arrows move, space drops, Escape cancels
   (dnd-kit announcements). Keys are queued and taken one step at a time, each
   after the screen has caught up (`lib/key-queue.ts`), and keys right behind
   the pickup key are caught too: dnd-kit works each step out from the last
   rendered position and starts listening a tick late, so fast keys used to
   drop or repeat a step. Rows disable the iOS long-press callout and text
   selection. A one-time hint above the list ("Tap an item for options, hold and drag to reorder" on touch,
   "Click an item for options, drag to reorder" with a mouse) stays until the first move or a
   dismissal, remembered in localStorage (`lib/drag-hint.ts`).
   **Drag feedback** (`useDragRanks`, `lib/drag-rank.ts`): while dragging, the
   lifted row's rank number shows where it would land, in the primary colour,
   and the rows sliding out of the way show their shifted numbers live (no
   divider, no "→ #n" label). The lifted row also gets a faint primary tint on
   top of its shadow and 1.02 lift. On drop the row just lands: no glow (tried
   and dropped as too slow), no ripple. Touch drags buzz briefly on lift and on
   drop where the browser allows it (`navigator.vibrate`: Android Chrome, not
   iOS Safari). Keyboard drags get the same live number.
4. A setting: people can turn it on or off for their own lists, and a round's
   organiser can turn it off for everyone in the round, for blind answers.

### The list page and its tabs

One page per list, `/lists/$listId` (`pages/list-page.tsx`). Tapping a list on
home always opens it, and owners always stay there (participants part way
through go on into the comparisons, below). Top: a "‹ Your lists" back link and the list name.

- **Participants** (anyone who isn't the owner) see no tabs, just the Ranking
  content. Agreed 2026-12-27: a participant part way through a ranking
  (started, not done, not a rank-again run) who opens the list goes straight
  into the comparisons (`lib/auto-enter.ts`, replacing the history entry).
  Not before starting, so "order them yourself" stays on offer, and not within
  3 seconds of leaving the ranking screen, so its back link stays on the list
  page. Not once the draft is over and its results are shared with them (their
  my-results says shared): they land on the list page and see what they got.
- **Owners** get four tabs under the name: **Ranking | Items | People |
  Results** (`components/list-tabs.tsx`; agreed 2026-12-27, Results replaced
  a Settings tab, which became a gear in the title row): four equal columns, text only, 44px
  tall, underline on the current one, sticky under the page top. They fit a
  320px phone without scrolling. Each tab is a route (`/lists/$listId`,
  `/items`, `/people`, `/results`; the gear opens `/settings`) and switching replaces the history entry,
  so back from a tab leaves the list and reload keeps the tab. A non-owner
  opening an owner tab is sent to Ranking.
- **Ranking** (`pages/ranking-tab.tsx`): where this person is, then their
  ranking. A card on top, primary button bottom right: "Not started · about C
  comparisons" with **Start ranking**; "N% ranked · K of M placed" with
  **Continue** (also for an unfinished pass, a rank-again run and "N new items
  to place" with **Place them**). Shared results (the participant card, and
  the owner's own when they rank) sit above this when there is nothing to do,
  and below it when there is, so the action is on the first screen. Then: the
  ranking so far, or the full
  results once done (drag to reorder, item sheet with Rank again, Move to, Not
  interested; Rank it / Keep on Not interested rows; Select). These only change
  this person's own ranking. A list with under 2 items shows the owner "Add at
  least two items" with a button to Items, and a participant "Nothing to rank
  yet".
- **Items** (`pages/items-tab.tsx`): just the items as rows (picture, name,
  details, copies, ⋮; "Item rows" below) with an add row at the end
  (`components/add-items.tsx`). An item count and Sort sit above once there are
  items; an empty list is only the add row, focused. Enter adds the item at
  once and leaves the field ready for the next; tapping away leaves an empty
  field as a quiet "Add item" row, and Escape clears it. Pasting several lines
  adds one item each, with an "Added N items" undo toast; a line ending in an
  image link gets that picture. Typed items are sent one request at a time so
  they keep their order. **Photos** (agreed 2026-12-30): a button at the left
  of the row ("Add photos") picks one or several (no `capture`, so a phone
  offers its library, camera and files); pasting pictures, or dropping them on
  the page, does the same. They become items at once, in order, with an "Added
  N photos" undo toast that takes the whole batch back: no naming step and
  nothing to save. Text already typed in the row names a single photo;
  otherwise each is "Item N" (below). Photos are never named after their
  files. A picture the browser can't read is left out, and the toasts say how
  many and why. Under the row, a quiet link **Import from a
  spreadsheet** (agreed 2026-12-30) opens the file picker straight away (Excel,
  CSV, TSV, OpenDocument or text; on an iPhone, Files), and dropping such a
  file on the page does the same. A file with only names is added at once, with
  an "Added N items" undo toast. One with more columns opens a sheet
  (`components/import-sheet.tsx`) with the column roles and its own Add button.
  "Only names" (`needsColumns` in `lib/import.ts`) means every other column is
  empty or says the same thing in every row. The sheet also says what will be
  skipped or changed ("1 row skipped: no name", "1 row's copies wasn't a
  number, so it's 1"; also copies under 1 or over the limit, and decimals,
  which are rounded down), and a file with
  such rows opens it even with only names; nothing blocks adding
  (`importNotes`). A file that can't be read, or has
  no items, says why in the error toast. From 2 items, **Start ranking** sits under the list until ranking has
  started (in the page, not a fixed bar).
- **Item rows** (agreed 2026-12-30, `components/item-row.tsx`): every row is
  the same size, whatever it holds, so the names line up. From the left: a
  square, the name, the copies pill (under the name in a large row) and a **⋮**
  button. **The rest of the row
  does nothing on a tap;** holding it (mouse: dragging it) reorders, and fields
  and buttons never start a drag. In a compact row a long name stops short of
  the ⋮, and a large row is tall enough around the name, so there is always
  some row to hold. The one-time hint here reads "Hold and drag a row to
  reorder".
  - **The square:** with a photo, a tap opens the item detail view. Without one
    it is a dashed square with a photo icon (no letter tile here; ranking and
    results screens keep the letters): a tap picks one image, which is resized,
    uploaded and attached to that item, with a spinner on the square meanwhile.
    A failure is an error toast with the reason.
  - **The name** is a field on every row (`components/item-name-field.tsx`). It
    looks like plain text (a faint underline on mouse hover) until tapped, with
    a small grey pencil just after it as the "tap to edit" hint (agreed
    2026-12-30; always there, since phones have no hover). Tapping the name or
    the pencil starts editing, and the pencil goes while typing. A long name is
    cut short before the pencil. Enter or leaving saves, Escape gives up, and
    an empty field keeps the old name.
  - **⋮** ("Options for <name>") opens the same action sheet People rows use:
    **Copies and details…** (the editor), **Add photo** or **Change photo**,
    **Remove photo** (when there is one; undo toast, as in the editor) and
    **Remove item** (undo toast).
  - **Compact or large:** two icon buttons beside Sort. Compact squares are
    40px, large ones 96px. The default is large when more than half the items
    have a picture, worked out when the tab is opened and again when items are
    added (not when one gets a picture, so rows don't grow under the finger).
    The choice is remembered on the device for each list (`lib/row-size.ts`):
    what suits a list of photos doesn't suit a list of words.
    A name takes two lines before it is cut short (one while being typed in);
    in a compact row with details, a two-line name makes the row taller. Large rows put the copies pill under
    the name and keep no drag room beside it, so the name has the width even
    on a 320px phone. A compact row with copies keeps the pill beside the name
    but no drag room either: the pill is the room to drag by.
- **The editor** (`components/item-editor.tsx`, a bottom sheet on phones, from
  ⋮) edits name, copies, details and the picture, with Save bottom right and
  **Remove item** (immediate, undo toast) bottom left. **Remove photo** acts at
  once with an undo toast, and the editor stays open.
- **Details are rows** (agreed 2026-12-30, `components/details-editor.tsx`,
  `lib/detail-fields.ts`), so nobody has to type any syntax: one row per detail
  with a name field, a value field and ✕, and **Add detail** below. Copies keeps
  its own number field.
  - A grip (⠿) at the left of each row moves it: hold and drag on touch, drag
    with a mouse, space then arrows with the keyboard (agreed 2026-12-31; arrow
    buttons were turned down as clutter). The fields never start a drag.
  - Return in a name goes to its value; Return in a value goes to the next row's
    name, adding a row after the last one. Return in a row with both fields
    empty saves, as does Return elsewhere in the editor.
  - Under the name being typed, up to 6 names used by other items in the list
    are offered as buttons (filtered by what is typed, without the ones this
    item already has), so names stay alike.
  - Pasting "Key: value" lines (or tab-separated ones, from a spreadsheet) into
    a name field splits them into rows.
  - A row missing its name or value is dropped on save. A name used twice keeps
    the later value, in the first one's place; a quiet note says so.
  - There is no reordering control: rows keep the order they were added in, and
    removing one and adding it again puts it last.
- **Unnamed photos** (agreed 2026-12-30): "Item N" is the item's real label, so
  emails, toasts, screen readers and exports need nothing special. N is fixed
  when the item is made: past both the number of items and any "Item N" already
  there (`defaultLabels` in `lib/photos.ts`); it doesn't follow position. There
  is no stored flag: an item is unnamed while its label matches "Item N" and it
  has a picture (`isUnnamed`), so someone who types "Item 9" themselves sees it
  as unnamed too. Naming is optional: no red, warning or badge. Its name field
  shows "Item 9" muted and, in place of the pencil, a small "Add a name" in the
  accent colour: a gentle "this one needs a name" (agreed 2026-12-30). Tapping
  either starts editing, and Enter moves to
  the next unnamed row below. Where the two don't fit side by side (large rows
  on a very narrow phone), "Add a name" goes under "Item 9". After photos are added, the first new row's field
  takes the cursor (unless something is being typed) and is scrolled clear of
  the keyboard; an iPhone may not raise the keyboard until it is tapped.
- **People** (`components/people-section.tsx`): the invite link, email invites and
  the people list (see "Sharing and invites").
- **Results:** what everyone's rankings decide. See "The Results tab" under
  Round mode: allocation.
- **Settings** (`pages/settings-tab.tsx`, opened from a gear at the right
  of the title row, owners only): list name (rename here, saved on
  blur or Enter), who can join, "I'm ranking too", narrow down Auto/On/Off,
  the sidebar toggle (your own choice, see Settings below), "Let people order by dragging", and **Delete list** at the bottom (immediate,
  undo toast on the home page; when others have joined, a confirm first and no
  undo, agreed 2026-12-28).
- No pencil on the list page; the only gear is Settings in the title row. The compare
  screen keeps its own gear for mid-ranking settings (sidebar, narrow down,
  re-sort).
- **Dead ends** (`components/dead-end.tsx`): an address with no page says
  "There's no page at this address.", and a list that can't be found (on its
  page or the ranking screen) says "That list doesn't exist or was deleted."
  Both stay put, with a **Your lists** button and the privacy and source links.
- **New list** asks only for a name, creates the list and opens its Items tab.
  Home shows a list with no items as "No items yet". Otherwise each row, own or
  shared, says "not started" (nothing placed, waiting, thrown out or in a pass,
  even if a ranking was saved; no progress bar), "in progress" or "ranked".
- **New items on a ranked list.** Items added on the Items tab wait: the
  Ranking tab shows a banner "N new items to place", a line with the first
  three (pictures or letter squares, their names, "+N more") and a Place them
  button, which places them (swipe pass first if "offer to narrow down" is on) and opens
  the ranking screen. Items added while a narrow-down pass is running join
  the pass at once. On a list not started yet, items are placed when ranking
  starts (`startRanking`: above 20 items the pass is offered). Code:
  `unplacedIds`, `hasStarted`, `placeUnplaced`, `startRanking` in `lib/lists.ts`.

### Ordering them yourself

Someone who doesn't want to compare can take the list's own item order as
their ranking and drag from there.

- **Where:** a quiet link "or order them yourself" under **Start ranking** on
  the Ranking tab's "Not started" card, and only there (not on an unfinished
  ranking). Everyone who can rank sees it, owner or not.
- **What it does:** every item except ones already thrown out goes into the
  ranking in the list's order; the ranking is done (everything in `sorted`,
  nothing pending, no pass). It lands on the results view, where drag to
  reorder and the item sheet work as usual. No milestones, no finish moment.
  It acts at once and shows the shared undo toast "Ordered in list order";
  Undo puts the list back to not started. Start over later brings
  comparisons back as usual, and items added later show "N new items to place".
- **Setting:** `settings.dragToOrder` ("Let people order by dragging", on by
  default, existing lists on). Owner only, like the other list settings. Off:
  the link is hidden for everyone.
- **Enforcement:** the app asks `POST /lists/:id/ranking/order-yourself
{expectedVersion}`; the server builds and saves the state itself
  (`orderedInListOrder` in `shared/src/ranking.ts`), and answers 403 when the
  setting is off, 409 `conflict` when the person has already started and 409
  `version_conflict` when the version moved. Normal comparison saves
  (`PUT /ranking`) are not policed.

### Settings

A list's ranking settings are also in a sheet opened by a gear button on the
compare screen (so the sidebar can be turned off mid-ranking): a bottom sheet
on phones, a popover on desktop. The owner's full settings are the Settings tab. It holds the sidebar and
"offer to narrow down" setting, and re-sort. **The sidebar toggle is personal:**
everyone (owner or not) sets it for themselves, it is saved with their ranking
state (`sidebar`: true, false, or null to follow the list's `settings.sidebar`
default, which only decides for people who haven't chosen and isn't edited any
more), and it is never locked. The narrow-down setting stays the owner's;
others see it locked. Someone invited to rank also gets "Leave this list" here
(see Sharing and invites). Rounds reuse it for
the organiser's settings, showing a lock on settings the organiser has fixed.

### Choosing how to start, and the "not interested" pass

For big lists, a person can narrow the items down before ranking: swipe Keep or
Not interested on each, then rank only the keepers.

- **Offered, not automatic.** The first time someone ranks a list that has
  items neither triaged nor ranked, a short screen asks "How do you want to
  start?" with two choices (labels live in `lib/labels.ts`, so they are easy to
  rename): "Narrow it down first" (subtitle: swipe Keep or Not interested on
  each of the N, then rank only the keepers) and "Rank all N" (subtitle: "About C
  comparisons", the worst-case bound from `estimateQuestions` in
  `packages/shared/src/insertion.ts`). The primary (filled) choice is "Narrow it down first" above
  `PASS_THRESHOLD` (20) items, "Rank all" otherwise. The choice is remembered
  (`list.choice`), so the screen shows once per list. Rounds will not get
  organiser overrides for this yet.
- **Setting:** "Offer to narrow down before ranking" (`settings.offerNarrowDown`,
  on by default for lists over 20 items). The owner can set it per list on the
  Settings tab as Auto (the default: on above 20 items when ranking starts), On
  or Off; an explicit On or Off is kept. Items added later follow it: with it
  on they go through the swipe pass, as before.
- **The pass** (`triage`) shows one item at a time: swipe right to keep, left
  for not interested, or use the buttons. Keep and Not interested are equal
  halves of the bottom bar: Keep is the filled primary button, Not interested
  is neutral grey. The faint red/green tint behind a dragged card and the
  stamps show which way a swipe goes. Undo is on the left, settings on the right.
  **Restart the pass** is in the settings (gear) once something has been swiped:
  every item the pass saw (kept, thrown out or still waiting) goes back in the
  queue in the list's order and the pass's throw-outs come back (items thrown
  out before the pass stay out); a toast offers Undo. **Turning "offer to
  narrow down" off mid-pass ends the pass** for the person who turned it off
  (the owner): what they kept and what they hadn't swiped yet go on to ranking
  as if kept, and what they threw out stays out. A member's own running pass
  isn't cut short by the owner's change; it finishes as usual.
  The card shows the item's details quietly under its name (as on the Items
  tab). Below 400px the two buttons drop their icons and, below 340px, use
  13px text, so "Not interested" fits a 320px phone without overflow.
  The live card, the next card (waiting underneath, already painted) and a
  card flying off are the same mounted component, so a decision never rebuilds
  a card; drag, rotation, stamps and tints run on motion values only, and
  cards sit on their own compositor layers (`will-change: transform`).
  Linked images are downloaded and decoded a few cards ahead (`lib/preload.ts`).
- **Not interested while ranking.** Each card on the compare screen has a small thumbs-down (a 40px
  target that does not pick the card). It acts at once, with no confirmation:
  on the item being placed it drops it and moves to the next; on the opponent
  it removes the ranked item and shifts the current search range
  (`removeItem`). Either way the item goes to `notInterested`, and the step is
  one Undo that restores the exact earlier state (history entries carry a
  `removed` id). The card shrinks and fades, and the Undo button pulses; no
  toast.
- Thrown-out items stay on the list, are left out of ranking, and appear in a
  collapsed "Not interested (N)" section on the results page. Tapping one
  opens the item sheet, where **"Rank it"** (no pass in progress) puts the item
  in the queue to be placed by comparisons like any added item, and **"Keep"**
  (while the narrow-down pass is in progress) puts it with the kept items.
  Same action (`restoreItem`), named for what happens next.
- Unwanted items form **one shared bottom tier**, below every wanted item of
  every person. So throwing items out never changes the ranks of the items you
  kept, and nobody gets an unwanted item while someone else could get a wanted
  one instead.

### Results rows and the item sheet

Rows on the results page are just rank number, thumbnail, name and copies
pill (no "…" menu, number button or image picker: their touch targets were too
small). The whole row is the target.

- **Tap opens the item sheet; hold drags.** The 300ms touch delay and 5px mouse
  distance stay, so a tap never starts a drag. A click within 300ms of a drag
  ending is ignored, so a drag never opens the sheet. In select mode a tap
  toggles the checkbox instead.
- **The sheet** is `ItemDetail` with `sheet` and `actions`: picture, name,
  details, then the actions (`components/item-actions.tsx`): a grid of equal
  48px buttons with 8px gaps (a last odd button spans both columns).
  ```
  [ Rank again     ] [ Move to…       ]
  [        Not interested             ]
  ```
  Rank again is the filled primary button; the others are outline. Rank again
  and Move to only show once ranking is finished. Removing, renaming and
  pictures are on the Items tab, not here.
- **Move to…** is a normal button until tapped; then that same grid cell
  becomes a compact number field (focused at once, `inputMode="numeric"`,
  placeholder "1–8") and a ✓ button. Enter or ✓ moves (`parseMoveTo` in
  `lib/move-to.ts`; 1 to the list size, otherwise a compact error under the
  grid, never widening the cell); Escape or tapping elsewhere (blur) goes back
  to the button. ✓ keeps the field focused on press so it doesn't count as a
  blur.
- A bottom sheet on phones, a centred dialog on desktop, with the same layout.
  Close with X, the backdrop, swipe down (from the top of its scroll), Escape
  or back; focus returns to the row. Actions that leave the page (Rank again,
  Rank it / Keep) use `hide()` so closing doesn't undo the navigation.
- **Not interested** from the sheet shows a "Moved X to Not interested" undo
  toast (the dismiss is one undo step).
- **Not interested rows** open the same sheet with one button: [ Rank it ] or
  [ Keep ].
- **Tap guard** (`lib/tap-guard.ts`): when the ranking screen goes away (end of
  a ranking or a rank-again run), clicks and Enter on the results page are
  ignored for 400ms, so quick extra taps from the last answer don't open
  sheets or start things.
- **Keyboard:** rows are focusable. Enter opens the sheet; space picks up for
  keyboard reorder, arrows move, space or Enter drops (Enter only picks up in
  the ranking sidebar's list).

### App icon

An "S" ribbon of 8 equal segments with a rounded end cap, ending in an arrowhead
that has the top segment's colour. Palette A: the app's violet (hue 275), even
OKLCH lightness steps from dark tail to light head. Gaps are constant-width
bands. Files in `packages/web/public/`: `favicon.svg` (tight, transparent),
`favicon.ico` (16px variant without gaps, plus 32px), `apple-touch-icon.png` and
`icon-192/512.png` (dark `#0d1017` squares), `manifest.webmanifest` (no service
worker). The header shows the icon left of the wordmark. The generator and
regeneration steps are in `packages/web/design/icon/`.

### Icons and undo toasts

- **One meaning per icon.** X means only close or dismiss (sheets, dialogs,
  toasts, the drag hint). Thumbs-down (`ThumbsDown`) means Not interested
  everywhere: compare card corner, the pass, the item sheet and detail view.
  Trash (`Trash2`) means real deletion only: Remove item, Delete list. Icons
  come from lucide-react, not emoji.
- **No "Sure?" two-tap buttons, no button that turns into another button.**
  Destructive actions happen at once and show an undo toast: Remove item
  ("Removed X"), Delete list ("Deleted X", shown on the home page after
  navigating there; the one exception: once anyone else has joined, deleting
  takes their rankings and access too, so it asks "Delete X? N people lose
  their rankings and the list. This can't be undone." and deletes for good,
  with no undo), Re-sort ("Ranking cleared"), Not interested from the
  sheet, and a finished Rank again. Undo restores the exact earlier state
  (a snapshot of the list: `removeFromList`, `deleteList` and `resort` return
  one, `restoreSnapshot` puts it back, a deleted list in its old place).
  Remove photo ("Removed photo") hides the picture and Undo shows it again
  (`hidePicture` in `lists.ts`).
- **One toast** (`lib/toast.ts`, `components/toast-host.tsx`, mounted at the
  root). On phones and touch screens (agreed 2026-12-30) it is at the top, just
  under the header and the safe area, slides down, and stays in view when a
  phone's keyboard pans the page: the bottom is where the work is. On a desktop
  (at least 640px wide with a mouse) it is at the bottom, 5rem up, and slides
  up. **On the ranking screens on a phone** (compare and the pass) it sits at
  the bottom instead, just above the bottom bar, and takes room in the layout,
  so it never covers a card (`ToastSlot`). About 6s; message, Undo and X. A new
  toast replaces the old one (the old change becomes final). Slides with
  opacity; reduced motion fades only.
- **The server delete outlives the toast.** Removing an item or deleting a list
  hides it here at once, but the server still has it (and its images) until the
  toast closes without Undo, including when it is replaced (`finishRemove`,
  `finishDelete` in `lists.ts`). A removed photo is deleted the same way. If the page is hidden or closed mid-toast, the
  `pagehide` handler closes the toast, which sends the delete (with `keepalive`).
  Re-sort is only a ranking-state change, so its Undo restores the saved state.
- **Errors use the same toast** (`showError`, red ring, no Undo). One that
  arrives while an undo toast is up waits until it closes, so it never makes a
  change final early. `showNote` is a plain message with no Undo ("Updated from
  another tab or device").

### Item detail view

Tapping a picture (on the ranking screens, or any photo on the Items
tab) opens a full-screen detail view of that item
(`components/item-detail.tsx`, reusable): the whole image as large as fits,
the label, and the item's key-value details. Items can carry arbitrary
key-value details (the spreadsheet's other columns; Lego items have "Set
number" and "Category"); the view lists them in order, plus "Copies" when
there are more than one (`lib/details.ts`). Items with no image show the label
and details only.

**Details keep their order** everywhere they show (Items rows, the pass card,
this view, the editor): the order they were typed in, or the spreadsheet's
column order. So they are a list of `[name, value]` pairs on the wire and in the
table, not a map: DynamoDB doesn't keep a map's order, and JavaScript moves
number-like keys such as "2024" to the front.

- **Pass:** a tap (moved under 8px, released within 300ms: `isTap` in
  `lib/gesture.ts`) on the card opens it; anything else is the start of a
  swipe. Keep and Not interested buttons at the bottom (same style as the
  pass) close the view and record the decision.
- **Compare:** each card has a small info button (40px target, bottom right,
  not picking the card) that opens it read-only, with no decision buttons.
- **Closing:** the close button, a swipe down, Escape, or back. Opening pushes
  a history entry (`useItemDetail`), so the phone's back gesture closes the
  view instead of leaving the page.

### Speed over flourish

Ranking takes hundreds of comparisons, so answers apply at once and motion
never blocks input: the new question is answerable immediately (~20–30ms),
the card being replaced is `pointer-events: none` while it leaves, the tapped
card presses to 0.97, and rapid taps or keys each register in order (`choose`
reads the stored state). Transform and opacity only.

- **Side chosen per item.** Binary insertion asks about the same item (the
  current one) 4–6 times in a row, so its side (top/bottom, left/right) is
  fixed per item by a hash of its id (`sideOf` in `lib/transition.ts`), not per
  question. Reload and undo give the same side. The current card keeps its DOM
  node and slot through its whole run and does not animate between questions.
- **Same current item, new opponent:** the old opponent slides out left and
  the new one in from the right (40px, ~160–170ms, ease-out); same direction
  stacked or side by side. Undo within a run reverses it (previous opponent
  comes back from the left). Not interested on the opponent looks the same.
- **Current item placed** (new current item): the placed card shrinks to 0.3
  and fades (200ms) toward the "N ranked" button on phones or the sidebar on
  wide screens, while the new pair fades in (150ms). Not interested on the current item
  just fades and shrinks slightly (120ms). Undo across a placement fades the
  pair in. `transitionKind` classifies each change.
- Reduced motion: the app-wide `reducedMotion="user"` drops the movement and
  keeps the opacity fades.

Pass cards fly off in 0.18s. Motion respects `prefers-reduced-motion`.

### Copies pill

An item with more than one copy shows a small muted "×3" pill, right-aligned in
its name bar: on pass and compare cards, and in list rows (results and the
ranking sidebar). Nothing shows for 1 copy or none. Rounds may later let an
organiser hide it (so people don't rank by scarcity). Code: `copies-pill.tsx`.

### Images on ranking screens

Pass and compare cards show the whole image (never cropped to fill), fitted
inside the card on a blurred, dimmed copy of itself. Pictures wider than 2.2:1
or taller than 1:2.2 are cropped to those limits so they do not become thin
strips (`FittedImage` in `thumb.tsx`).

## Accounts

- Anonymous by default: people can make and rank their own lists without an
  account.
- Joining someone else's round asks for an email address and sends a link to
  confirm it.
- No passwords. **A guest (anonymous user) is made by the first write that
  needs one,** never by reading: creating a list, joining through a link (once
  the join is going ahead), naming yourself or asking to sign in. Until then
  every `GET` answers as for someone with nothing (`/me` is `{user: null}`, the
  home lists are empty, a list is 404) and no cookie is set, so crawlers and
  visitors who only look leave nothing in the table. The web app asks `/me`
  again after such a write (`noticeNewGuest`). A cookie whose account no
  longer exists (deleted elsewhere, or a copied cookie) is cleared by `/me`,
  which answers `{user: null}`; the account is never brought back empty
  (2026-12-30). Making the guest sets a signed
  session cookie (`sid`, or `__Host-sid` over https): httpOnly,
  `Secure` except on plain-http localhost, `SameSite=Lax`, about 400 days. The
  cookie is the user id plus an HMAC-SHA256 signature from `SESSION_SECRET`;
  nothing is stored per session.
- **Confirm email:** `POST /api/auth/email` sends a magic link and an 8-digit
  code (Mailpit locally, SES in production). The link and code are one
  credential: single use, 15 minutes, and only hashes are stored (SHA-256 of
  the link token; HMAC-SHA256 keyed by `SESSION_SECRET` and the link's hash for
  the code, since 8 digits would fall to brute force from a leaked table).
  If the mail transport refuses the message (SES `MessageRejected`, an
  unverified sender, a network error), the API answers 502 `email_failed`
  ("We couldn’t send the email. Try again in a bit.", shown as is) and logs the
  real cause server-side; the request still counts against the rate limit.
- **The link is bound to the browser that asked for it.** The request sets a
  random binding cookie (`lb`, or `__Secure-lb` over https): httpOnly,
  `SameSite=Lax` (so it still arrives when the link is opened from an email),
  15 minutes, path `/api/auth`. Only its SHA-256 is stored with the link. It is
  separate from `sid`, which changes at sign-in. A browser keeps its value
  across requests, so earlier links from the same browser still work.
  - **Same browser:** opening the link shows a page with a button (so mail
    scanners that fetch links can't use it up); the button signs in. If nobody
    owns the address, it is attached to the user who asked and the browser is
    signed in as them; if someone owns it, the browser is signed in as them.
  - **Any other browser or device** (including mail apps' built-in browsers):
    the link does nothing there. It shows a "wrong browser" page (403) saying to
    go back to the browser where the link was asked for and type the code. The
    page doesn't show the address or the code, and nothing is used up. The link
    is not usable anywhere else on purpose: any way to sign in from the opening
    browser would again let a stranger's request sign a victim's browser in as
    the requester. Only the requester can finish the flow.
  - **Code:** `POST /api/auth/code` from the requesting browser (it needs the
    binding cookie, which points to its latest link) completes the same flow as
    the button. 5 wrong codes lock the link and the code (the link then fails
    too); each guess is counted before it is compared, so parallel guesses
    can't beat the limit; compared in constant time; single use; same expiry. A
    newer request from the same browser replaces the code's target.
  - "Sign in on another device" is the same flow: the new device asks, so the
    new device is the bound browser. If the mail is opened on the old device,
    the new one types the code.
  - 8 digits, not 6: someone who requests a link for a victim's address (owned
    or not) types codes in their own browser, so the code alone protects the
    account. At 5 guesses per link and 5 links per hour per address, 8 digits
    gives about 25 guesses an hour against 10^8 (a year of nonstop attempts is
    about a 0.2% chance); 6 digits would be about 22%. The mail says never to
    give the code to anyone.
- **Delete my account** (`DELETE /api/me`, for anonymous users too) deletes, in
  this order so a run cut short can simply be repeated: (1) each owned list:
  its images, its rows, then its `META` row last (so the list stays in the
  owner's GSI1 until it is really gone); (2) the person's own rankings on other
  lists (GSI1 `USER#u` / `RANK#`); (3) the email-ownership row, only if it still
  points at this user; (4) the user row last. Magic links and rate counters
  carry a TTL and expire by themselves. It then clears the session cookie; the
  browser is no one until its next write. Repeating it after success, with
  the old cookie, does nothing and still succeeds. The UI offers it only when
  signed in, on the Account page (header user icon → Account); the API still
  accepts it from anonymous users. It asks with a
  confirmation dialog (not an undo toast: it can't be undone) listing what goes,
  with Cancel and a destructive "Delete account" button.
- **Header:** signed out, a "Sign in" link to `/account`, which then shows
  only a small centred card: the app icon (no circle), "Sign in", "We'll email you a link
  and a code. No password.", the email field and the button; then the
  code step in the same card (MailCheck, "Check your email"). Signing in goes
  home. A subtle centred "Privacy" footer shows only where strangers land
  (home, a join link, sign-in), so it can be read before giving an email or
  joining (2026-12-30). Beside it, "Source on GitHub" links the public
  repository (2026-12-31). Signed in, a
  user icon (CircleUser) opens a small menu: the address, Account, Privacy,
  Source on GitHub, Sign out.
  The Account page has the address, Sign out and Delete my account.
- **Sign-in buttons**, wherever the form appears (Account, join page, Keep your
  lists, the People tab's share card, the done prompt): the main button
  ("Email me a code", then "Sign in") is bottom right on its own row, full width
  on phones. "Use another address" sits to its left, or under it on phones.
- **A screen's main action is full width on phones** (2026-12-31), at its
  natural width bottom right from `sm` up: Start ranking (Items tab and the end
  of the pass), Create list, Join, Run / Run draft, and Invite people in the
  Results explainer. Buttons inside cards (Continue, Place them, Save, Send
  invites), groups of buttons and header actions (New list) keep their size.
- **Tell, don't ask, about merging.** On the sign-in card (Account page, and the
  People tab's share card), when this browser's guest owns lists, a line under
  the heading says "Your N lists on this device will move to your account."
  (singular for 1). There is no separate sign-up: the Account card's sub line
  is "New or returning, just enter your email. We'll send a link and a code."
  The "Added N lists from this device" note after sign-in stays.
- **Keep your lists** card: below a guest owner's finished results on the
  Ranking tab (never during comparisons or the finish moment), a quiet card
  "Keep your lists / Add your email to use them on any device." with the email
  field inline and an X to close. Dismissing sets one localStorage key
  (`snapsort.keep-lists-dismissed`, browser-wide) and it never shows again in
  that browser. People who joined a list get their own done prompt (name and
  optional email) instead, not this card.
- **Keep banner:** on the home page, above the lists, a guest (no email) who
  owns 3 or more lists sees one quiet muted line: "Your lists are only on this
  device. Add your email to keep them." "Add your email" links to `/account`
  (the sign-in card, which says the lists will move). An X closes it; that sets
  its own localStorage key (`snapsort.keep-banner-dismissed`, browser-wide,
  separate from the card's) and it never shows again in that browser. Never
  shown when signed in. Uses the `me` and lists-summary queries; the rule is
  `showKeepBanner` in `lib/keep-banner.ts`.
- Limits: 5 link requests per hour per user and per address; one confirmed
  address per account.
- **New guests are limited to 60 an hour per IP address** (`x-viewer-ip`,
  set by CloudFront; an IPv6 address counts as its /64, since one connection
  has that whole block). Past it, a write that needs a new guest answers 429
  "Too many new visitors from your network. Try again in an hour."; guests who
  already exist are unaffected. Loose on purpose, so a class or office behind
  one address isn't stopped. Without the header (local development) everyone
  shares one bucket. `GUESTS_PER_HOUR` overrides it (the tests use this).
- **No AWS WAF** (decided 2026-12-30). This app-level limit replaces the
  planned WAF rate rule: WAF costs about US$6 a month or more, more than the
  rest of the site, and the thing to bound (rows and sessions made by
  strangers) is made by the app, which can count it. It doesn't stop a flood of
  requests as such; the monthly budget alarm is what catches the cost of one.
- Trade-offs: a stolen cookie can't be revoked one by one (rotating
  `SESSION_SECRET` signs everyone out); someone with many addresses can still
  make many guests; anyone can still
  make us email a link and code to any address (limited to 5 an hour per
  address), and someone could talk a victim into reading the code out (the mail
  warns against it); a user who opens the link in a different browser than they
  asked from must type the code; lists that don't fit under the cap when
  merging stay with an anonymous user nobody can sign in as any more (see
  Merging); state-changing requests with a foreign `Origin` are refused.
- **Merging on sign-in.** When the browser signs in as an existing account
  (the address was already owned) and its session user (the `sid` cookie) is
  anonymous (no email) and not that account, its lists and rankings move to the
  account (`db/merge.ts`). A browser whose user already has an email moves
  nothing, and it keeps its old account untouched. Attaching a new address to
  the requester needs no merge (same user).
  - Lists: most recently changed first, as many as fit under the account's cap
    of 100 (its own lists count). Each is one conditional update of the META
    row (`ownerId = from`) that sets `ownerId` and `GSI1PK`. **Cap:** the
    sign-in is never refused; lists that don't fit stay with the anonymous
    user, whose row is kept, and the response says how many (`merged.left`).
    They are not reachable from the browser any more (it is signed in as the
    account now), so the toast tells the person. Cap checks are not atomic: two
    simultaneous merges into one account could exceed 100 by a few.
  - Rankings by the anonymous user (found through GSI1) move to the account,
    except on lists the anonymous user still owns (they stay with their list).
    Each moves in one transaction (put `RANK#to` if absent, delete `RANK#from`).
    If the account already has a ranking on that list, the account's is kept
    and the anonymous one deleted. Later, rankings on other people's lists
    (rounds) follow the same rule.
  - Memberships (lists others invited the anonymous user to) move to the
    account, or are dropped when the account owns the list or is a member
    already. A dropped membership takes one off the list's `memberCount`
    (`dropMember`), so the count stays true. "Removed"
    and "left" records move too, so a removal follows the person.
  - **Draft runs:** a stored run holds user ids (the run row's people, left-out
    people, locks and ranking versions, plus the stored result and snapshot).
    After the move, the anonymous id is swapped for the account's in the run of
    every list the merge touched (`rewriteRunUser`), so the person is still
    themselves in an old run and their locks still hold. If the run already
    holds the account's id (both were in it), it is left as it is. A person who
    is no longer in the list (removed, left, or a deleted account) stays in the
    old run, and the owner's view marks them (`gone`: `removed` or `left`)
    instead of showing a broken row, until the next run. Other members' "see
    everyone" view leaves them out.
  - **Order and retries:** merge, then use up the link, then start the session.
    A merge that fails part way leaves the link unused, so the same code or
    link can be tried again; a rerun re-reads what is left, so it finishes the
    first run (lists move before rankings, and each step is conditional, so
    nothing is in neither place and nothing is moved twice). The anonymous user
    row is deleted last, only when no lists are left behind and it has no email.
    If the link is used by a parallel request first, the merge has still
    happened: same person, same credential, harmless.
  - **Safety:** the merge runs only inside a completed sign-in: the bound
    browser holding the link or the 8-digit code, and its own signed `sid`.
    An attacker who controls the requesting browser could plant lists into a
    victim's account only by finishing the flow for the victim's address, which
    needs the victim's code, the same trust as signing in as them (and then
    they could do anything anyway). Another browser can't trigger a merge, and
    nobody can name a source user: it is always the signed cookie of the
    browser completing the flow, never a request field. An attacker can't pull
    someone else's lists out either, since the source must be the anonymous
    user in their own cookie.
  - The web app refetches everything after sign-in (the code path reads
    `merged` from the response; the emailed button redirects with
    `?signed_in=1&merged=N&left=M`) and shows a note: "Added 3 lists from this
    device".

## Sample lists (agreed 2026-12-31)

So that a first-time visitor can try the app in under a minute without typing
a list, the empty home page has a quiet **Try a sample** button under "No
lists yet" (empty state only; "New list" stays the main button). One tap, `POST
/lists/samples`, makes two lists as the visitor's **own copies**, making them a
guest if need be:

- **Pizza toppings** (8 items with photos) to rank alone, about 15 questions.
- **Team lunch** (6 places with photos) with three made-up people, "Sam
  (sample)", "Priya (sample)" and "Jo (sample)", whose rankings are in. It
  starts on **Pick one**: whatever the visitor ranks, the first Run has a
  single winner, whichever of tacos, ramen and pizza they put highest. Pick
  top N and Draft work on it too.

Pressing it again makes nothing new: each person has one fixed list id per
sample (a hash of their id and the sample), and a list is written in one
transaction, only if it isn't there. So two taps at once can't double it, and a
deleted sample comes back. The list cap applies; if both don't fit, neither is
made (409 `limit_reached`). The questions are only asked of the visitor.

A **sample person** is a member row and a ranking row marked `sample: true`:

- no user row, so they are not a user, have no address and nobody can sign in
  as them;
- no index keys, so they belong to that list only and are deleted with it (and
  with the account);
- never emailed, and left out of the results and reminder mail summaries;
- never offered as people to invite to another list (they have no address);
- counted in the list's `memberCount` like any member, which is far from the
  cap. The owner can rename or remove them like anyone else.

Like anyone's, their rankings stop counting if an item is added (they haven't
placed it), unless the list includes unfinished rankings.

The photos are static files of the web app (`public/samples`, 800px WebP), and
an item's `image` holds the root-relative path, so nothing is copied into the
image bucket per visitor. Only the server writes such a path: the API still
accepts only full http(s) links from people. All are CC0 or public domain,
credited in `docs/sample-photo-credits.md` and at `/photo-credits` (linked from Privacy).

## Sharing and invites

Agreed 2026-12-27. **Built** (members, the invite link, email invites, people list,
re-rank for everyone, "Shared with you", leaving a list).

- **Private by default.** Only people with an invite link or an email invite
  can see a list. Public, searchable lists are dropped for now (they need
  reporting and takedown, spam handling and a search index).
- **Sharing needs a confirmed email** (decided 2026-12-27). Asking for the
  invite link, like sending email invites, is refused with `email_required` (403
  for the link, 409 for email invites) while the owner has no email, so a lost device
  doesn't lose a shared list. The People tab then shows a small sign-in card
  ("Add your email to share this list. So you and everyone you invite don't
  lose it.") in place of the invite tools; after the code is accepted the tab
  stays put and the tools appear. Joining through existing links, the join mode
  and the dev "Add test people" tool are unchanged.
- **Any list can be shared**, not only drafts: sharing means other people rank
  it too. Running a draft is something done on top of a shared list.
- **One invite link per list** (agreed 2026-12-30, replacing several named
  links with limits: too many button presses). No names, expiry or use limit.
  - **Made by itself, lazily.** The owner's screens (People, and Results for
    **Copy reminder**) `POST /lists/:id/invite-link` when the people response has
    none. The POST is idempotent: the row has a fixed key, so calls at the same
    moment get one link. No GET ever writes it, and only an owner with a
    confirmed email gets one, so guests write nothing. Not made with the list:
    most lists are never shared.
  - **Make a new link** (`POST …/invite-link/new`) overwrites the row. The old
    code is then unknown, exactly like one that never existed (it counts against
    the guessing limit). People who joined stay. There is no way to have no link.
- **Invite codes** (agreed 2026-12-29, links and email invites alike): 10
  characters shown as `xxxxx-xxxxx`, from `abcdefghijkmnpqrstuvwxyz23456789`
  (lowercase, no l, 1, o or 0), drawn from a CSPRNG without modulo bias (50
  bits; `newInviteCode` in `backend/src/ids.ts`, shared rules in
  `shared/src/invite-code.ts`). The stored and hashed form has no dash. Before a
  lookup, what was typed is lowercased and stripped of dashes and spaces, so
  `K7M3X Q9TFA`, `k7m3xq9tfa` and `k7m3x-q9tfa` are the same code. Anything
  not 10 characters long is unknown.
- **Link address:** `/j/<code>`, in the app and in emails. The API is
  `/api/join/<code>`.
- **Guessing limit** (agreed 2026-12-29): 30 unknown codes in 10 minutes from
  one IP address, previews and joins counted together, then every join lookup
  from it (good codes too) answers 429 `rate_limited` and the join page says
  "Too many tries. Wait a few minutes and try again." A used email invite is a
  known code and doesn't count. Fixed 10-minute windows, the same
  DynamoDB counters as the other limits (`RATE#join-miss:<ip>:…`, `ttl`). The
  address is `x-viewer-ip`, which a CloudFront function on `/api/*` sets from
  the viewer's address, replacing anything the client sent; locally there is no
  such header and everyone shares one count. An IPv6 caller is counted per full
  address, so this slows guessing rather than stopping it; the 50-bit codes are
  what make guessing hopeless.
- **Email invites:** the owner pastes addresses (one per line, or a column from
  a spreadsheet); each gets an email ("<owner> invited you to rank <list> · N
  items"). Mailpit locally, SES in production. Sending needs the owner's
  confirmed email and is capped (about 50 a day) so the site can't be used to
  mail strangers. An emailed invite link does not sign anyone in; it only
  identifies the invite.
- **Where people came from** is recorded per person (the link, or an email
  invite and its address) but no longer shown.
- **Joining, a per-list setting:**
  - **Anyone with the link** (default for ordinary lists): opening the link
    goes straight into ranking on the anonymous session, with a random name
    ("Blue Otter"). When done: add a name, and optionally an email to come back
    from another device or get results (the normal sign-in flow; the sign-in
    merge carries the ranking over).
  - **Confirmed email required** (needed for drafts): confirm an email first,
    then rank. A draft only runs with this setting, since items go to real
    people and anonymous joining lets one person join several times.
- **Display names.** Everyone has one, the owner too. The owner's is the
  account name (`PATCH /me`, same length rule as members). An owner without one
  gets a random "Colour Animal" the first time it is needed (the People tab or a
  draft where the owner ranks), kept for good, so "The owner" never shows. Set it
  on the Account page, from the pencil on the owner's row (People tab, and the
  Draft setup section), or any time. Participants set theirs in "Done. Add your
  name"; both use `NameInput`. Names are per list: joining copies the person's
  account name (if they have one) onto their membership, unless someone on the
  list (owner included) already goes by it, in which case, or when they have
  none, they get a random "Colour Animal" (`joinName` in `routes/join.ts`).
  Renaming on the list later doesn't change the account name. Results store ids, not names: names resolve at
  read time from current membership, so a rename shows on the next read with no
  rerun. Test people are ordinary members, so the owner can rename them too.
- **The owner's people list:** name (the owner can rename anyone), how they
  joined, progress (joined, N% ranked, done, new items to place), remove.
- **Settings** (`settings.joinMode`: `anyone` | `email`; `settings.ownerRanks`;
  `settings.narrowDown`: `auto` | `on` | `off`) are owner-only; members see
  them locked. `offerNarrowDown` stays as the effective flag the ranking
  screens read (see "Choosing how to start").
- **Email invites are single-user:** each address gets one personal link
  (`EMAILINV#<hash of address>`); the first person to open it joins as that
  invite, and it shows "not joined yet" until then. Capped at 50 a day per
  owner (`countHits`).
- **Removing a person** asks for confirmation (their ranking is deleted and
  can't be undone). It leaves a "removed" record (`GONE#<u>`, `how: removed`):
  joining through any link of that list is refused ("The list owner removed you
  from this list.", 403; the preview says `removed`), even a new link. An email
  invite from the owner to that person lifts it (it is the owner letting them
  back in; the invite they used before is deleted when they are removed, so it
  can't be reused), and so would the owner re-adding them if that ever exists.
  The record is per account: someone on an anonymous session can clear their
  cookies and arrive as a new person, so for a real lockout use "Confirmed email
  required". A new link doesn't let a removed person back in.
- **Members per list** are capped at `LIMITS.membersPerList` (500). The List
  item holds a `memberCount`; joining adds one in the same `TransactWrite` as
  the member row, conditional on `memberCount < cap` (so two people can't take
  the last place together), and removing, leaving and a sign-in merge that drops
  a duplicate membership take one off. A full list answers a join with 409
  `limit_reached` ("This list is full. Ask the list owner to make room.", and
  the preview says `listFull`). The owner doesn't count.
- **Leaving a list.** Anyone invited to rank a list (not its owner) can leave
  it: "Leave this list" in the settings (gear) on the ranking screens, and as a
  quiet link at the bottom of the Ranking tab (people who aren't the owner have
  no People tab, so that is where it lives), each with a confirm ("Your ranking
  of this list is deleted. This can't be undone."). `DELETE
/lists/:id/membership` removes the membership and ranking, takes one off the
  member count, and leaves a `left` record. Unlike a
  removal it doesn't block joining again through a link (they start over). The
  owner can't leave (409 `conflict`: delete the list instead). In an old draft
  run a person who left stays, marked "(left)" in the owner's view, until the
  next run.
- **The owner ranks too** by default ("I'm ranking too", can be turned off, for
  example when only running a draft).
- **Shared lists on the home page** show under "Shared with you" and open the
  ranking screens only (no tabs).

### People tab layout (agreed 2026-12-28)

- **Top: one invite card** (simplified 2026-12-28 and again 2026-12-30): the
  link shown as its address with a **Copy** button (one tap; shows "Copied" for
  2 s) and Share (phones) beside it, a small quiet **Make a new link** under it
  (confirm: "The old link will stop working. People who already joined stay."),
  then **Invite by email** (one button opening a sheet with the address box,
  past-address suggestions and "From your other lists", so there is one email
  path).
- **Then one list of everyone.** Alone: just the owner's row and a quiet line
  "Nobody else yet. Send them the link above.", with no heading. Otherwise the
  heading is the count ("4 people", the owner included). Email invites not yet
  joined are rows in it ("Invited by email · not joined yet"), beside "40%" and
  "Done". Each row's menu has Rename and Remove; a pending invite's has Resend
  and Cancel invite. No always-visible pencil.
- **The owner's row** reads "You" with progress or "not ranking"; the owner's
  name is edited on the Account page (and from Draft setup, where it shows in
  results), not here.
- Dev-only "Add test people" stays at the very bottom. "Who can join" stays in
  Settings.
- **Built (2026-12-28).**
  - **Files:** `invite-card.tsx` (card, Invite by email sheet),
    `invite-link.tsx` (the link), `people-list.tsx` (the one list and row
    menus), `sheet.tsx` (bottom sheet and the row action sheet). "Your name in
    the email" is in the email sheet (it edits the account name). "From your
    other lists" is a button in that sheet; opening it closes the email sheet.
  - **List:** one bordered list with dividers and a small initial circle (a dashed
    mail circle for an invite). The heading counts the owner and members and adds
    "· N invited" for pending invites instead of counting them as people. The
    owner row reads "You" with progress or "Not ranking"; member rows show their
    progress ("Done", "33%", "Not started").
  - **Row menu:** a "more" (three dots) button opens a bottom action sheet on
    every screen size: Rename / Remove, or Resend invite / Cancel invite. Remove
    keeps its confirm; Cancel invite does not (re-inviting is one tap). Rename
    edits in place with Save and Cancel.
  - **Resend / Cancel:** `POST /lists/:id/email-invites/:inviteId/resend` sends a
    fresh link (the old one stops) and counts one against the 50-a-day cap (429
    past it); `DELETE /lists/:id/email-invites/:inviteId` removes a pending invite.
    Both 404 for an invite that has already been joined.

### Inviting people from your other lists (agreed 2026-12-28)

- **Where:** "Invite people from your other lists" beside the email invite box
  on the People tab. A sheet lists people from the owner's other lists, newest
  list first, grouped by list, with checkboxes, "Select all" per list, and a
  search box once it is long.
- **Rows:** the person's name on that list; their email only if the owner
  invited them by email (an address the owner already knows). People who
  joined by link and confirmed an email show by name only and can still be
  invited: the server sends to their address and never shows it to the owner.
- **Who appears:** people with a confirmed email, not on this list already
  (members, pending invites), not removed from this list, and not opted out of
  emails on any of the owner's lists (so a new list can't get round "Stop
  emails"). Anonymous people have no address and don't appear. The owner never
  appears.
- **Sending:** the same invite email, the same 50-a-day cap, the same "not
  joined yet" row as a typed invite. An invite chosen by name shows its name,
  not the address, in the owner's people list.
- **Autocomplete:** the email invite box suggests only addresses the owner
  typed in before.
- **Invites to an address that already has an account** link to that account
  transparently: opening the invite, or signing in with that address later,
  joins the list as that account with no extra step.
- **Resend results:** once results are shared, "Email everyone their results"
  stays available (after a rerun, or for people who joined since), under the
  same 3-a-day cap.
- **Built (2026-12-28).**
  - **Candidates:** `GET /lists/:id/invite-candidates` (owner only) returns
    `{id, name, email, listId, listName}` per person per source list, newest list
    first. `id` is an HMAC (server secret) of owner, target list, source list and
    person, so it is opaque and only valid for that target list; the invite
    endpoint rebuilds the candidates and matches ids (a made-up or other-list id
    is `invalid`). `email` is set only when the person joined by an email invite
    the owner typed. Opt-out on any of the owner's lists hides the person
    everywhere. Code: `db/candidates.ts`.
  - **Inviting:** `POST /lists/:id/email-invites` takes `emails` and/or `people`
    (candidate ids), one shared 50-a-day count and one per-request limit of 100.
    An invite chosen by name stores `byName` and the name on `EMAILINV`; the
    People response gives it `address: null` and `name`, results and the member's
    `joinedVia` carry `address: null`, and the person joins under that name when
    free (else their account name, else a random one). Removing such a member
    deletes the invite through an internal `inviteHash` on the member row.
  - **Autocomplete:** `GET /lists/:id/invite-addresses` returns the addresses the
    owner typed on any list (not those chosen by name); the email box shows up to
    four matching ones as tappable rows under it (no datalist: it can't work in a
    textarea).
  - **Linked invites:** each email invite also writes `INVADDR#<hash>` /
    `LIST#<id>`, so `claimEmailInvites` (`linked-invites.ts`) finds invites for an
    account's address. It runs on sign-in (code, link and form) and on
    `GET /lists/summary`, and joins the account to each unused invite whose list
    exists (a removal is lifted, as before). Opening such an invite in a browser
    with no email of its own joins the account, not the browser: the preview says
    `signInRequired` and the join page asks to sign in with the address. Someone
    signed in with a different email who opens it still joins as themselves
    (single use, as before).
  - **Address filled in:** when the join page asks someone who opened an email
    invite to sign in (`signInRequired` or `needsEmail`), the preview also gives
    `email`, the address the invite went to, and the sign-in field starts with
    it (still editable). Invite links never give one.
  - **Decided differently:** the sheet is only offered when there is at least one
    candidate; the sheet's search appears from 12 people; a failed or capped
    invite reports names, never addresses.
  - **Resend:** the Share card in the Results tab shows "Email everyone their
    results" whenever results are shared (same endpoint and cap).

### Test people (dev only)

"Add test people" (bottom of the People tab) adds eight made-up members to a
list so a shared list can be tried without real people. The button shows only
in dev builds (`import.meta.env.DEV` or `VITE_SAMPLES=1`, so the phone preview
build has it). It calls `POST /api/lists/:id/dev/test-people` (owner only),
which exists only when `deps.devTools` is on: the local Node entry turns it on
for a plain-http `APP_URL`; the Lambda entry never does, so in production the
path is a plain 404 (the route isn't mounted).

- Each person joins through the list's invite link (made if there is none),
  with a random name from the existing name generator.
- Mixed states: 3 finished, 3 partway (when the list uses narrow down, one of
  them is mid-swiping with a triage queue), 1 not started (no ranking row), 1
  finished with some items thrown out (Not interested).
- Rankings are built by answering with the real insertion functions against a
  hidden per-item popularity plus per-person noise (so favourites overlap and
  some items are contested), seeded from the list id and its member count, and
  checked with `validateRankingState` before saving.
- Not idempotent: each call adds another batch of eight.

### Data and API for sharing

Items (see Data model): `MEMBER#<u>` (GSI1 `USER#<u>` / `MEMBER#<l>`: name,
how they joined, email-invite id, joinedAt), `INVITE#current` (the link:
plaintext token; GSI1 `JOIN#<sha256 token>` / `JOIN` finds it),
`EMAILINV#<hash>` (address, token hash, status). Joining is one `TransactWrite`:
member put (if absent), a check that the link still holds that code (or the
email invite's update), `memberCount` increment on the list with the cap
condition, and (for a link) a check that there is no `removed` record for the
person. Routes (all under `/api`):
`GET /join/:token` (preview, no side effects) and `POST /join/:token`;
`GET /lists/:id/people`, `GET /lists/:id/membership`, `PATCH /lists/:id/members/me`
(own name), `PATCH` and `DELETE /lists/:id/members/:userId`;
`POST /lists/:id/invite-link` and `/invite-link/new`; `POST /lists/:id/email-invites`;
`POST /lists/:id/items/:itemId/rerank`; `PATCH /me` (account name).
`GET /lists/summary` returns `{lists, shared}`.

### When the list changes after people ranked it

1. **Items added:** each person's ranking goes back to unfinished with "N new
   items to place" (about log2(n) comparisons each); the owner sees how many
   people still have to place them. Items still unplaced when the draft runs
   count as unwanted (see Round mode, item 4).
2. **Items removed:** they drop out of everyone's ranking; the rest stays valid.
3. **Items edited:** rankings stay. For a real change (a different item, copies
   going from 1 to 3) the owner can press "Ask everyone to re-rank this item",
   which is rank again for that item for everyone.
4. **After a draft has run:** results are a snapshot; a changed list shows
   "The list changed since the draft. Rerun?" (locks are kept).
5. **No Submit step:** whatever someone has ranked when the draft runs counts;
   the owner sees who is done.

## Round mode: allocation

Hands out items to people, like a draft. The algorithm is rank-maximal
matching (Irving, Kavitha, Mehlhorn, Michail, Paluch 2006). It maximises the
number of people who get their first choice, then the number who get their
second, and so on. Research notes, pseudocode and worked examples:
`docs/rank-maximal-allocation.md`.

It replaces an earlier notebook (not part of this repository),
which used the Hungarian algorithm with weights n^(m−i) as Python bigints.
Built in `packages/allocation` (API, tie-break and limits in its `README.md`).
The notebook's later rounds turned out not to be exactly rank-maximal: it
weighted with floats and the number of items left, so the small terms were
lost. Rounds 3 to 6 of the Lego data come out strictly better here.

### Settings

1. **Items per person:** one each, up to N, or until items run out.
2. **Copies per item:** a count on each item. A person ranks the item once,
   however many copies there are. Internally each copy is a separate vertex,
   which is exactly correct for rank-maximal matching.
3. **Same item twice for one person:** off by default. When off, an item is
   removed from a person's list once they have received a copy.
4. **Items someone isn't interested in:** "never given" (default), or "last resort", given only
   when no wanted option is left (useful with "until items run out").
5. **Not interested pass:** see Ranking.

### How several items per person are handed out

- **In rounds.** Each round gives every person at most one item by
  rank-maximal matching, then removes what was given and runs again. Everyone
  ends within one item of each other. One global run with quotas was rejected:
  it can be very lopsided (two people with the same list: "A gets #1 and #2,
  B gets #3 and #4" scores the same as a fair split).
- **Ties between equally good results** go to whoever has done worst so far,
  then to a seeded random draw. The seed is stored with the result so it can be
  reproduced and explained. Exactly: among all rank-maximal matchings, the one
  that matches the worst-off people, then gives them the best ranks. "Done
  worst" is the average rank of what they got in earlier rounds, and getting
  nothing while a wanted item was there counts as the worst rank. The draw is
  not uniform over rank-maximal matchings.
- An item a person left out of both their ranking and their unwanted set
  counts as unwanted for them: the shared bottom tier, following the unwanted
  setting.
- Getting nothing in a round because every item left was unwanted (with
  "never given") counts as neutral, not as doing badly, so being picky doesn't
  win later tie-breaks.
- With more people than items left, the matching decides who misses out, by
  ranks and then the tie-break rule above.

### Setting up a round, results and overrides

1. **Setup:** an admin makes the round from a list, or from a spreadsheet of
   items: name, quantity (copies), optional image link, and any other columns
   kept as details (for example category or set number). The 2023 Lego draft
   workbook's Inventory sheet is the model. Spreadsheets never hold rankings:
   every ranking comes from people sorting on snapsort.
2. **People** join by link or email invite. The spreadsheet does not list them.
3. **Done worst so far** is the average rank of what a person has received;
   a round they missed out on counts as their worst rank. Ranks are a person's
   own (not normalised by list length), matching the matching algorithm.
4. **Unlisted items** (for example items added after someone finished ranking
   and not yet placed by them) count as unwanted: the shared bottom tier.
5. **Leftovers:** with "up to N" and "never given", rounds stop when nobody can
   be matched, and what is left is shown. A "give out leftovers" action
   continues the same rounds (same seed and standing) with "last resort", so
   earlier rounds don't change. It respects items per person unless the admin
   overrides it.
   - **Hand out more (agreed 2026-12-28).** When everyone is at their
     items-per-person limit and copies are left, the leftovers line reads
     "Everyone has 1 copy. 107 copies left." with **Hand out more**. It asks
     "Up to how many each?" (default: the current limit + 1, or Until gone)
     and continues the same rounds on the same snapshot and seed, so nothing
     already given changes. The items-per-person setting follows, so a rerun
     gives the same result. The summary notes each step ("Round 2 added: 1
     more each").
   - **Hand-outs are steps (agreed 2026-12-28).** Each "Hand them out" or
     "Hand out more" is stored as a step on the run; removing the last step
     gives back exactly the result before it. An Undo toast right after
     ("Handed out 17 more · Undo"), and **Remove the last hand-out** in the
     run's setup later, newest first only. When results are shared it asks
     first ("People may have seen these items. Remove them anyway?"). Locks on
     items the step gave are removed with it; the confirm says how many.
   - **Built (2026-12-28).** Both bullets above. Decided in the build:
     - A step is `{id, kind: lastResort | more, at, gave, from, to}`; `from` and
       `to` hold items-per-person before and after, for "more". The run keeps
       its steps and replays them on the stored snapshot, seed and locks, so
       removing the newest is a recompute, not a stored copy.
     - "Hand out more" continues the rounds with a higher limit and stops
       after round N for "up to N" (unwanted items follow the run's setting,
       not last resort), which with no locks is exactly a fresh run with
       that limit (allocation test). With locks the count per person is the
       same but the items can differ, since a lock counts from round 1.
     - It is offered (`canHandMore`) only when everyone counted is at their
       limit and one more each would give someone something. If nobody wants
       what is left, the line says "Nobody wants what is left" and offers
       nothing (the unwanted ones are still "Hand them out" when someone has
       room).
     - The list's items-per-person setting follows the hand-out. Removing the
       step restores it only if the owner hasn't changed it since.
     - A lock made on a row a step gave stores that step's id and goes with it;
       the confirm counts them. A lock may sit above the starting limit
       (allocation `lockLimit`).
     - Only the newest step can be removed (409 otherwise). The Undo toast
       removes with no confirm; **Remove the last hand-out** in Draft setup
       confirms when results are shared.
     - A rerun forgets all steps (the raised setting stays, so the rerun hands
       out the same amount).
6. **Overrides: lock and rerun.** The admin locks assignments ("this person
   gets this item", not tied to a round, since the round is an output of the
   tie-break), and everything else is re-allocated around the locks by the same
   algorithm and seed. A lock uses a copy and counts toward the person's items
   and standing. Invalid locks (too many on an item or a person, the same item
   twice when that is off) are rejected. Unlocking is rerunning without the
   lock and gives back the original result. Locked assignments are marked as
   such in the results. A lock may give someone an item they didn't want; it is
   flagged unwanted.

### The Results tab (agreed 2026-12-27; Draft mode built)

The fourth owner tab, always shown. The name "Draft" means this allocation
mode only; nothing else in the app says "draft" in the sense of unfinished.

- **Modes.** Inside the tab: "What should everyone's rankings decide?"
  **Draft** (hand out the items among people; this section), and later **Pick
  one** (a single winner, e.g. a restaurant) and **Pick top N** (see Round
  mode: voting). Only Draft is built first; the others show as "coming soon".
  The mode can change until the first run. Joining, ranking, running,
  snapshots, sharing and the readiness card are shared by every mode; only the
  step in the middle differs.
- **Nobody joined yet:** a short explainer ("Hand the items out among a group.
  Everyone ranks, then each person gets the items they want most.") and an
  **Invite people** button to People.
- **Readiness card:** "6 of 8 people finished ranking" with a progress bar and
  who isn't done ("Sam 40%, Ola not started"). A **Copy reminder** button
  copies a message with the list's invite link for a group chat ("2 of you
  still need to finish ranking Lego draft: <link>"). Email reminders: later.
- **Draft settings** in the tab: items per person (one / up to N / until
  gone), unwanted items (never given / last resort), same item twice, and
  "Include people who haven't finished" (off by default; when on, partial
  rankings count, unplaced items being unwanted; people who haven't placed
  anything, including someone who has only swiped, are always left out; the
  footer's people count and the run share `countsInDraft` in `shared/ranking.ts`). Then **Run draft**, with a line like "24
  items · 31 copies · 6 people".
- **Snapshot at run.** Running stores a copy of the rankings it used with the
  result and seed. Locks and unlocks rerun on that snapshot, so they are exact
  and reversible. People can still change their rankings; results don't move.
  When rankings changed since, the owner sees "3 people changed their ranking
  since this run" and **Run again with latest rankings** (warns that results
  can change for everyone; keeps locks). Only real changes count: what a run
  would read from that person's ranking differs (`backend/src/changed.ts`).
  Adding or removing items alone counts nobody, though the app saves the
  ranking again then; someone who was left out counts once they would be
  included. The same holds in the voting modes. Live results: maybe later.
- **Layout after a run:** results first; the mode picker, readiness, owner
  name and draft settings fold into a collapsed **Draft setup** section (open
  by default before the first run). A summary card: headline "7 items to 5
  people", stat chips (1st ×2, 2nd ×2, 3rd+ ×1, Not interested, Locked), one
  leftovers line with **Hand them out**. Rows carry one marker: a rank chip,
  which reads "last resort" for handed-out leftovers and "not interested" for
  unwanted items.
- **Owner results:** the summary card, then the **Share results** card (so it
  is found without scrolling past every result), then By person / By item, each
  assignment with its rank and a lock mark. After a run the page scrolls to the
  summary (not with reduced motion), rings it briefly and shows a "Draft run"
  note, since the Run button is far below the results. Item names wrap to two
  lines, never one truncated line. By person is one tight list (name, item,
  rank chip per row) when nobody has more than one item, cards otherwise; the
  owner's own row is tinted. By item lists the items that were given first and
  folds the rest into a collapsed "Not given (N)" with each one's copies left.
  The summary says "copies" when any item has more than one, and when every
  person is at their items-per-person limit the leftovers line says so and
  points at the setting (no Hand them out button then). Tap an assignment to lock it or
  give the item to someone else (a lock), then rerun.
- **Sharing results.** Results are private to the owner until **Share
  results** (optionally emails people "Results are in"). Two settings, both
  changeable any time: **Results shared** (on after Share; turning it off hides
  them again) and **Show everyone's results** (on by default; off shows each
  person only their own). In voting modes everyone sees the winner; the toggle
  covers who ranked what.
- **Participants:** before results are shared, "Ranked. The draft hasn't run
  yet. You'll get 2 items." After: "You got" with their items and ranks on
  top (under the action card when something is waiting on them), then "See
  everyone's results" (folded) when allowed, then their ranking with the items
  they got marked.
- **Built (first pass, 2026-12-27):** the tab and gear, mode picker (Pick one
  and Pick top N disabled, "Coming soon"; enabled on 2026-12-28), explainer, readiness card with Copy
  reminder (with the list's invite link), draft settings (`settings.draft`: `items` one / upTo /
  all, `max`, `unwanted`, `sameItemTwice`, `includeUnfinished`), **Run draft**
  (and Run again, which asks first only while results are shared), the owner
  results (summary, By person / By item, rank per assignment, not-counted list,
  "N people have changed their ranking since this run" with **Run again with
  latest rankings**), Share / Hide results with Undo (`settings.resultsShared`,
  `settings.showEveryone`), and the participant card and Check marks in the
  ranking list. A ranking counts as finished like the people list says; a person
  who placed nothing is always left out. Unplaced, pending and swipe-pass items
  are unlisted, so unwanted. Not built yet: emailing "Results are in".
- **Built (second pass, 2026-12-28):**
  - **Locks.** Tap an assignment: a sheet with **Lock** / **Unlock** and
    **Give to…** (pick a counted person; it locks the item to them, replacing
    the old lock if there was one). Locked rows show a lucide Lock. Each change
    reruns the stored snapshot with the same seed (undo toast puts the old
    locks back). Someone who didn't count in the run can't be given an item.
    A lock to an item the person threw out counts at the unwanted rank, in
    their standing too (allocation test), and shows as not interested.
  - **Hand them out.** With unwanted items "never given" and copies left, the
    summary offers **Hand them out** when someone could take them: it continues
    the same rounds as a last resort, within items per person (to go past it,
    **Hand out more**, above). Handed-out rows say so. A rerun forgets it, so it is
    offered again; locks and unlocks keep it.
  - **Run again keeps locks** that still fit and says which were dropped.
  - **Owner's own "You got"** card and Check marks on their Ranking tab when
    they rank too, shared or not ("Only you can see this until you share the
    results").
  - **Summary** counts clearly: "13 items to 7 people · 5 first choices · 3
    second · 5 third or later", then locks and leftovers.
  - **Spreadsheets:** see "Importing a spreadsheet" below.
- **Rule for every setting:** a choice that can be reversed is a setting that
  can be changed later, not only a one-off step.

## Round mode: voting (agreed 2026-12-28)

**Pick one** (a single winner) and **Pick top N** (a shortlist) are two cuts of
one group ranking, so switching between them or changing N needs no rerun.

1. **Method: Schulze** (a Condorcet method) for both. If one item beats every
   other head to head it wins; cycles are settled by Schulze's strongest paths.
   It gives a full group order, resists near-duplicate items splitting the vote
   and is hard to game. Rejected: Borda (clone-sensitive, burying), instant
   runoff (wastes the pairwise data). Top N is the group's top N, not
   proportional (no STV).
   **Ties Schulze leaves are broken by head-to-head record:** more wins first
   (Copeland), then fewer losses. Schulze decides first; the record only orders
   items it leaves level. A win or loss is a strict majority of the ballots that
   decide that pair. With small groups many pairs split or are never compared,
   so without this step items with very different records shared a place.
2. **Partial rankings: count only decided pairs.** For each person, a pair
   counts when their ranking orders it, directly or by inference: a kept item
   beats every Not interested item; two Not interested items, or a pair not yet
   compared, are no vote. Uses the same **Include unfinished rankings** toggle
   as Draft (off by default). Unlike Draft, a swipe-only person counts (kept
   beats not interested); the people count says so. Copies are ignored.
3. **Ties.** Only items level on Schulze, wins and losses are tied. Ties away
   from the cut-off show as shared places ("tied 4th").
   A tie at the cut-off (1st for Pick one, Nth for Pick top N) replaces the
   headline with "Tacos and Sushi are tied for 1st" and lets the owner **pick
   one of them** or **break the tie at random**; Pick top N can also **include
   all of them** (a longer shortlist). The snapshot records how it was settled
   ("tie broken by <owner>" / "at random"), shown to everyone.
4. **Results screen** (Draft's layout: results first, Share card under the
   summary, setup folded below). Pick one: headline "<item> wins", subtitle
   "Beat every other option head to head". Without a Condorcet winner it says
   what decided: "Won the closest calls" (the strongest paths), "Most
   head-to-head wins" (paths left items level and the winner has more wins than
   any other), or "Won on head-to-head record" (level paths, told apart by
   losses, or with as many wins elsewhere). Then run time and people count,
   not-counted line.
   Then **Group ranking**: place, name, "3 wins, 1 loss"; tied places
   bracketed.
   Tap a row for its head-to-head counts ("vs Tacos 5–2"), anonymous. Pick top
   N: headline "Your top 3", numbered list, a cut line, then "The rest (N)"
   folded.
5. **Participants** (after Share): "The group picked <item>" (or the
   shortlist), one personal line, then the group
   ranking read-only, folded behind "See group ranking (N)". A card asking
   them to start, continue or place new items goes above all of this. Everyone sees the winner and group ranking once shared;
   **Show everyone's rankings** only controls a By person view of individual
   rankings.
   - The personal line is about their #1. "Your #1, Thai, came 3rd" ("came
     tied for 1st" while a tie is open). Pick one, when it is the pick,
     settled or not: "Your #1, Thai, won." When the owner settled a tie it was
     in: "made the shortlist", or "tied for 1st and lost the tie-break" (Pick
     top N: "tied for 3rd and missed the shortlist").
6. **Settings.** N (number field, default 3; changing it re-cuts, no rerun).
   Switching Draft and voting is free until the first run; after a run it asks
   first ("This replaces the draft results"; while results are shared, "Draft
   results will be deleted and hidden from everyone. Share again after you run
   Pick one.", with the two modes' names), and sharing is turned off with the
   old run. Draft-only settings (copies,
   items per person, unwanted, locks) are hidden in voting modes. Run needs at
   least 2 counted people ("Need at least 2 people's rankings").
7. **Snapshots, rerun, sharing, readiness card** work as in Draft.
8. **Not now:** vote weights, anonymous voting, live results before a run.

**Built (2026-12-28).** Pick one and Pick top N work end to end. Decisions
beyond the text above:

- **Schulze** is in `shared/src/schulze.ts` (tested first). Places come from
  repeatedly taking the items nothing left beats and ordering those by record
  (more wins, then fewer losses); items level on both share a place (1, 1, 3).
  "3 wins, 1 loss" counts head-to-head results, not path results. Items with no
  head-to-head information tie.
- **Stored runs** keep the places they were ranked with. A settlement of a tie
  that no longer exists is ignored.
- **Ballots** (`ballotOf`) are read from the saved ranking: placed items are in
  their order; kept items (including those still pending) beat Not interested
  items; the item being placed is better than what lies below its search range
  and worse than what lies above it. Two not-interested items, uncompared pairs
  and copies give no vote. A swipe-only person therefore counts.
- **Who counts:** at least one decided pair, and finished unless Include
  unfinished is on (the Draft setting `settings.draft.includeUnfinished`, shared
  by both modes). `personProgress.votes` says whether a person has a decided
  pair. Needs 2 counted people (422 "Need at least 2 people's rankings"), and
  at most 300 items (cost grows with the cube of the items).
- **Settings:** `settings.mode` (`draft` | `pickOne` | `topN`, default draft)
  and `settings.topN` (1 to 100, default 3). Changing the mode between Draft and
  a voting mode deletes the old run on `PATCH` (the page asks first), and the
  same `PATCH` sets `resultsShared` to false, whatever it was sent, so the next
  run isn't shown to everyone before the owner has seen it. Pick one, Pick top
  N and changing N keep the run and re-cut it on the client, still shared.
- **Run storage:** the same `RESULT` row and `RESULTDATA#` chunks as Draft, with
  `kind: 'voting'` (the ranking and matrix in `a`, the ballots in `s`).
  `GET /results` returns `kind` and `voting`; `GET /my-results` returns
  `voting` (group ranking, the person's own top item's place, By person only
  when Show everyone's rankings is on and results are shared).
- **Ties at the cut:** `PUT /lists/:id/results/tie` with `how` of `picked`
  (with `itemIds`, exactly as many as fit; for Pick top N the owner picks
  "Choose N of them"), `random` (seeded, the seed is stored) or `all` (Pick top
  N only); `DELETE` reopens it. A settlement is stored per cut with who and
  when, applies only while the same items are still tied at that cut, and is
  kept by a rerun when it still applies. Draft's lock and hand-out endpoints
  answer 422 on a voting run.
- **Web:** the mode picker is live, with a confirm dialog when it would replace
  results. Voting setup shows N (Pick top N), Include unfinished, a people count
  ("3 people (1 only swiped)") and Run. The owner sees a headline or the tie
  card, the Share card, the group ranking (tied brackets, cut line, folded "The
  rest"; tap a row for anonymous head-to-head counts) and By person. People see
  "The group picked X" or the shortlist, "Your #1, Thai, came 3rd", the folded
  group ranking, and By person only when allowed. Draft-only settings are hidden.

## Stack

- **Frontend:** Vite, React, TypeScript single-page app; Tailwind and
  shadcn-style components; Motion; dnd-kit; TanStack Router and Query; SheetJS
  for Excel and CSV import in the browser. Text fields are 16px below the
  `sm` breakpoint (14px above), because iOS Safari zooms in on any field
  under 16px when it gets focus and stays zoomed.
- **Backend:** Hono on one Lambda (Function URL, Node 22, arm64) behind the
  same CloudFront as the site (`/api/*` to the Lambda, `/img/*` to the image
  bucket, the rest to the S3 site with an index.html fallback for routes),
  DynamoDB, SES for mail, AWS CDK (`packages/infrastructure`). Zod schemas and
  the ranking logic live in `packages/shared`; the Hono app's type
  (`import type { App } from 'backend'`) feeds `hc<App>()` for typed calls. The
  Lambda only accepts requests that carry CloudFront's secret header.
  Locally: the same app on Node (`packages/backend/src/node.ts`), DynamoDB
  Local, MinIO and Mailpit in Docker. See Data model and API below.
- **Domain (2026-12-30): `snapsort.page`,** registered in Route 53 in the
  account the site is deployed to. CloudFront serves the apex; a
  viewer-request function on every behaviour sends `www` there (301, path and
  query kept). The certificate is in its own us-east-1 stack (`SnapsortCert`),
  as CloudFront requires, passed to `Snapsort` by a weak cross-region
  reference. `AppUrl` is `https://snapsort.page`. The `*.cloudfront.net`
  address still serves the site and may make changes and upload (the
  `ExtraOrigin` parameter), but it is a separate browser origin: a session or
  guest lists made there don't carry over, email links point at the domain, and
  signing in from there works only by typing the code.
- **Mail** goes from `snapsort <hello@snapsort.page>` through SES in
  ca-central-1: Easy DKIM, custom MAIL FROM `mail.snapsort.page` (MX and SPF),
  DMARC `p=none` with no report address yet.
- **Inbound mail** (2026-12-30): the apex MX points at SES receiving in
  ca-central-1. Mail to `hello@`, `postmaster@` and `abuse@` is stored in a
  private bucket (deleted after 30 days) and a Lambda forwards it to the owner
  (`ForwardTo`, from `FORWARD_TO` in `deploy.env`; not in the repo). The
  forward comes from `hello@snapsort.page` with the sender's address in the
  display name, Reply-To set to the sender (or their Reply-To), subject and body
  unchanged. Mail SES marks as spam or a virus isn't forwarded. Over 10 MB, the
  owner gets a short notice naming the stored copy instead. Replying from the
  owner's mailbox sends from the owner's own address, not `hello@`.
- **Bounces and complaints:** the domain identity's default configuration set
  publishes them to SNS, and a Lambda records hard (permanent) bounces and
  complaints as a hash of the address (`SUPPRESS#`, kept after account
  deletion). The app's mailer checks it before every send: sign-in answers 422
  `email_failed` saying the address can't be emailed, an invite is reported as
  failed, and reminders and results count them as `suppressed`. SES's account
  suppression list (bounces and complaints) backs it up. Email feedback
  forwarding is off and nobody is mailed per event. To allow an address again,
  delete its `SUPPRESS#` row and remove it from SES's suppression list.
- **Reputation alarms:** CloudWatch emails the owner when the account's bounce
  rate passes 5% or its complaint rate 0.1%.
- **Cost alarm** (2026-12-30): an AWS Budgets monthly cost budget of US$10 for
  the whole account emails the owner at 80% spent and when the month is
  forecast to pass 100%.
- **Deploy settings** that are about one account (account number, profile,
  hosted zone, secrets, the owner's address) are in `deploy.env`, outside the
  repository, which is meant to be public (MIT licence);
  `scripts/deploy.env.example` lists the names.
- Not used: NestJS, Kysely and Postgres (cost of an always-on database), and
  ts-rest (archived in October 2026).
- **Where things live in the web app.** `lib/api.ts` is the Hono RPC client
  (`hc<App>`) and `ApiFailure`; `lib/query.ts` the one TanStack Query client
  (no refetch by itself, so a refetch can't overwrite unsaved answers);
  `lib/lists.ts` the app's `List` model, built from the server's list, items and
  ranking (`buildList`) and all the changes to it; `lib/ranking-sync.ts` the
  background saver; `lib/undo-store.ts` undo history in this browser;
  `lib/images.ts` resizing and uploads; `lib/me.ts` and `pages/account.tsx`
  sign-in. The insertion code is shared with the backend in `packages/shared`.
- **Saved on the server** (ranking state, per list and person): `sort`,
  `notInterested`, `triage`, `choice`, `milestones`, `again` (a "rank again" run
  with the state it came from, without history) and `lastAgain`. `sidebar` (this person's own choice, or null) too. **List
  settings** (`offerNarrowDown`, the `sidebar` default) are saved with `PATCH /lists/:id`.
  **Browser only:** the undo `history` (and the history inside an `again` run),
  in localStorage `snapsort.undo.<listId>`, used on load only if its sort state
  equals the saved one (otherwise another device changed it and the old steps no
  longer fit). Lists and images are not kept in the browser.
- **Saving answers.** An answer changes the app's copy at once and marks the
  list dirty; the saver sends the whole state about 0.4 s later (at most 3 s
  while answers keep coming), one request at a time, with `expectedVersion`.
  The next question never waits on the network. Offline or a 5xx: the answers are
  kept, one error toast, retry with backoff. A 409 (`version_conflict`) adopts
  the server's ranking and items, clears undo history and shows "Updated from
  another tab or device". A 422 shows an error and waits for the next change.
  On `pagehide`/hidden, unsaved state is sent at once through the same saver
  (with `keepalive` when small enough), so a page that stays open knows the new
  version. A 409 whose `current` is a state this page sent itself is not a
  conflict: the version is taken and nothing else changes.
  When the page becomes visible again, lists with nothing unsaved are refetched.
  Items the server has but the ranking doesn't mention (`unplacedItemIds`) are
  placed like added items.
- **Home page summaries.** The home page makes one request, `GET /lists/summary`,
  on every visit (and when the page becomes visible again). The server computes
  each row with `summarizeList` (`packages/shared/src/ranking.ts`) from the list
  and the saved state; items the state doesn't mention count as unplaced, going
  into the pass if the list offers one, else waiting to be ranked. The app
  uses the same function for lists it holds, so coming back from ranking
  shows answers not saved yet. Unplaced items are counted as the list's
  `itemCount` minus the ids the state mentions, so an item deleted elsewhere
  but still in a stale state makes it slightly off until the next save.
- **Running it over Wi-Fi (phone testing).** `yarn dev` (web 5183) or
  `vite preview` (4183, with a production build) serve one origin on the LAN
  address: both proxy `/api` and `/img` to the backend and `/s3` to MinIO. The
  backend runs with a plain-http `APP_URL`, so the session cookie is not
  `Secure` (it works from `http://192.168.x.x`), and `allowRequestHost` accepts
  an `http:` Origin equal to the request's own Host (the proxy passes the
  original in `X-Forwarded-Host`; never on https). Upload URLs would point at
  MinIO on `localhost:9030`, which a phone can't reach, so `S3_PUBLIC_PATH=/s3`
  makes them relative and Vite forwards `/s3` to MinIO. Magic-link emails point
  at `APP_URL`; on a phone type the code from Mailpit instead.

## Data model

One DynamoDB table, `snapsort` (on demand), with `PK` and `SK` (strings), one
global secondary index `GSI1` (`GSI1PK`, `GSI1SK`, all attributes projected),
and TTL on the attribute `ttl` (epoch seconds). Plain `DocumentClient`, with a
small hand-written repository layer (`packages/backend/src/db`) and zod at the
edges, not ElectroDB: there are only seven kinds of item, the interesting writes
are explicit transactions and conditions that are clearer written out, and it
keeps the Lambda bundle small. The key helpers in one file are the single place
that knows the layout.

### Access patterns

1. Get a user by id.
2. Find the user who owns an email address (sign-in by magic link), and make
   sure two users can't own the same address.
3. Consume a magic-link token exactly once, until it expires.
4. Count magic-link requests per user and per email in the last hour.
5. List a user's lists (home page), with each list's ranking progress: two
   GSI1 queries on `USER#<u>` (prefixes `LIST#` and `RANK#`), joined by list id.
6. Get one list with all its items (list page, ranking, allocation input).
7. Add, change and delete single items; keep the list's item count right.
8. Get and save one person's ranking state for one list, rejecting stale writes.
9. List the lists a person has ranked, and (12) the lists shared with them.
10. Get every person's ranking state for one list (later: a round's input).
11. Delete a list with everything under it.
12. Lists shared with a person: `Query GSI1 USER#u, begins_with MEMBER#`.
13. Resolve an invite link: `Query GSI1 JOIN#<hash>`, then the list's
    `INVITE#` rows to check it is still the link.

### Items

| Item         | PK             | SK                            | GSI1PK                | GSI1SK       | Holds                                                                             |
| ------------ | -------------- | ----------------------------- | --------------------- | ------------ | --------------------------------------------------------------------------------- |
| User         | `USER#<u>`     | `PROFILE`                     |                       |              | email (once confirmed), createdAt                                                 |
| Email        | `EMAIL#<e>`    | `EMAIL`                       |                       |              | userId (uniqueness and lookup by address)                                         |
| Magic link   | `LINK#<hash>`  | `LINK`                        |                       |              | userId of the requester, email, `ttl` (SHA-256 of the token)                      |
| Rate counter | `RATE#<s>`     | `RATE`                        |                       |              | count, `ttl`; `<s>` is `<what>:<who>:<window>`, e.g. `join-miss:<ip>:600:<n>`     |
| List         | `LIST#<l>`     | `META`                        | `USER#<owner>`        | `LIST#<l>`   | name, settings, itemCount, memberCount, ownerId, timestamps                       |
| Item         | `LIST#<l>`     | `ITEM#<i>`                    |                       |              | label, copies, details (ordered pairs), image link, imageKey, thumbhash, position |
| Ranking      | `LIST#<l>`     | `RANK#<u>`                    | `USER#<u>`            | `RANK#<l>`   | the person's whole ranking state, `version`, updatedAt                            |
| Member       | `LIST#<l>`     | `MEMBER#<u>`                  | `USER#<u>`            | `MEMBER#<l>` | name, how they joined (link or email invite), joinedAt                            |
| Gone         | `LIST#<l>`     | `GONE#<u>`                    | `USER#<u>`            | `GONE#<l>`   | `how` (`removed` or `left`), at: why a person isn't in the list any more          |
| Draft run    | `LIST#<l>`     | `RESULT`                      |                       |              | latest run: runId, seed, settings used, who counted, counts, ranking versions     |
| Run data     | `LIST#<l>`     | `RESULTDATA#<run>#<a\|s>#<n>` |                       |              | chunks of JSON: the result (`a`) and the rankings it used (`s`)                   |
| Invite link  | `LIST#<l>`     | `INVITE#current`              | `JOIN#<sha256 token>` | `JOIN`       | token, createdAt                                                                  |
| Email invite | `LIST#<l>`     | `EMAILINV#<hash>`             |                       |              | address, token hash, sentAt, joined user                                          |
| Suppressed   | `SUPPRESS#<h>` | `SUPPRESS`                    |                       |              | reason (bounce or complaint), at; `<h>` is SHA-256 of the address                 |

How each pattern is served:

1. `GetItem USER#u / PROFILE`.
2. `GetItem EMAIL#e / EMAIL`. Attaching an email is a transaction: put the
   Email item `if not exists`, update the User, delete the link `if exists`.
3. The link's delete is conditional on it existing, so two clicks can't both win.
   Expiry is also checked in code, because TTL deletion lags by up to days.
4. `UpdateItem ADD count` on a counter item with a one-hour bucket in its key.
5. `Query GSI1 USER#u, begins_with LIST#`.
6. `Query PK=LIST#l, begins_with ITEM#` plus `GetItem META` (two reads).
7. `TransactWrite`: the item and the list's META (`ADD itemCount`, with
   `itemCount + n <= 2000` as the condition). Batches go in chunks of 50.
8. `GetItem LIST#l / RANK#u`; save is `PutItem` with the condition
   `attribute_not_exists(PK) OR version = :expected`.
9. `Query GSI1 USER#u, begins_with RANK#`.
10. `Query PK=LIST#l, begins_with RANK#`.
11. Query the partition and batch-delete it (META first, so the list disappears
    at once), then delete the list's S3 folder.

### Size limits

DynamoDB's limit is **400 KB per item** (and 1 MB per query page, which the
code pages through). The design keeps every item far below it:

- Items are separate DynamoDB items, not an array inside the list, so a list's
  size never counts against one item. A full list of 2000 items is about 2000
  small items (a few hundred bytes each, at most about 4 KB with long details).
- The biggest single item is a ranking state: ids are 12 characters, and each
  item id appears in at most one of `sorted`, `pending` and `notInterested`,
  plus at most once each in the pass's `kept` and `log`. For a list of 500 items
  that is about 20 KB; for the cap of 2000 it is under 150 KB with the extra
  saved fields too (`choice`, `milestones`, a rank-again run). A rank-again run
  keeps the sort state it started from (`before`, without history), which at
  most doubles the sort part. A unit test checks a deliberately oversized case
  (every list at its cap, a full run, a full pass log; about 270 KB) stays
  under 300 KB. Lists are capped at
  2000 items and 100 lists per user so these numbers hold.
- History for undo is not stored on the server: snapshots of the whole state
  would grow with the square of the list size. Undo stays in the browser.

### Draft runs

A run is stored under the list's partition: one `RESULT` row (small: id, time,
seed, the draft settings used, who counted and who was left out and why,
counts, and each candidate's ranking version at run time) and the data in
`RESULTDATA#<run>#a#<n>` (assignments, item labels and copies, copies left) and
`#s#<n>` (the snapshot: each counted person's ranked ids and unwanted ids)
chunks of 200,000 characters, so 100 people with 300 items each (about 400 KB
of snapshot) never meets the 400 KB item limit. Data is written first and
`RESULT` last, so a cut-short run leaves the old result whole; the old run's
chunks are deleted after. A run over 5,000,000 characters is refused (409
`limit_reached`). Only the latest run is kept. Deleting the list removes it
with the partition.

The `RESULT` row also holds the owner's **locks** (`{userId, itemId}` pairs, at
most 2000), `steps` (the hand-outs, oldest first), `handedOut`, `canHandOut` and `canHandMore`. A lock or hand-out change rereads the
snapshot and reruns it with the same seed, then stores the run again under a new
`runId` (same `ranAt`, same seed); no locks and no hand-out is exactly the
original result. `canHandOut` is worked out at each run: unwanted is "never
given", copies are left and the allocation's `giveLeftovers` would give someone
something, so it is false when everyone is full. Lock checks are done in the
backend with names, before the allocation's own: unknown person (not counted in
the run) or item, the person's items per person, the same item twice when off,
and copies. A rerun keeps the previous run's locks in order, drops any that no
longer fit and returns them as `dropped` (name, item, reason); it also forgets
the hand-out, so it is offered again.

### Rounds: where they will plug in

A round is a list that other people rank. Their states fit: a `RANK#<user>`
item under the list's partition, found by pattern 10. Membership is built
(`MEMBER#<u>`, see Sharing and invites); what is missing is the round's own
settings on the List item. The backend has one function per question,
`canView`, `canEdit` and `canRank` (`packages/backend/src/authz.ts`); they
check ownership and membership.

## API

All under `/api`, JSON, errors as `{ "error": { "code", "message" } }`. Anything
under `/api` except `health` and the link routes needs the session (made on first
use). Schemas: `packages/shared/src/schemas.ts`. Someone who can't see a list gets
404, not 403.

| Route                                                         | What                                                                                                                                                                                       |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /health`                                                 | liveness, no session                                                                                                                                                                       |
| `GET /me`                                                     | `{user}`: null before the first write, else the user (`email` null until confirmed)                                                                                                        |
| `POST /auth/email` `{email}`                                  | send a magic link (202; 429 over the limit; 409 if account has another email)                                                                                                              |
| `GET /auth/verify?token=`                                     | requesting browser: page with a Continue button (does not use the link); other browsers: "wrong browser" page (403)                                                                        |
| `POST /auth/verify` `{token}`                                 | use the link, set the cookie, return the user (403 `wrong_browser` from another browser)                                                                                                   |
| `POST /auth/code` `{code}`                                    | the requesting browser's alternative to the link: 8-digit code, spaces ok; 400 `invalid_link` if wrong, used, expired or locked                                                            |
| `POST /auth/verify-form`                                      | the page's form: use the link, 303 to the app                                                                                                                                              |
| `POST /auth/signout`                                          | drop the cookie                                                                                                                                                                            |
| `DELETE /me`                                                  | delete the account and everything it owns (see Accounts); clears the cookie; safe to repeat                                                                                                |
| `GET /lists`, `POST /lists`                                   | my lists; create (name, items, settings)                                                                                                                                                   |
| `GET /lists/summary`                                          | the home page in one request: per list name, `itemCount`, `notInterestedCount`, `placedCount`, `done`, `inPass`, `progress`, `questionsLeft`, `updatedAt`, `rankedAt` (no items or states) |
| `GET/PATCH/DELETE /lists/:id`                                 | list with items; rename or change settings; delete with images                                                                                                                             |
| `POST /lists/:id/items`                                       | add up to 500 items (list holds at most 2000: 409 `limit_reached`)                                                                                                                         |
| `PATCH/DELETE /lists/:id/items/:itemId`                       | edit (label, copies, details, image link; a new link replaces an upload and deletes its files); delete                                                                                     |
| `PUT /lists/:id/items-order` `{order}`                        | owner only: item ids first to last; they take the positions they already held, in that order (unnamed or unknown ids are left alone); returns the items                                    |
| `GET /lists/:id/people`                                       | owner only: owner, members with progress, the link (`link`, null until asked for) and email invites                                                                                        |
| `POST /lists/:id/invite-link`                                 | owner only: the list's one invite link, made if there is none (403 `email_required`)                                                                                                       |
| `POST /lists/:id/invite-link/new`                             | owner only: a new link; the old one stops working                                                                                                                                          |
| `GET/POST /join/:token`                                       | preview an invite (no writes) / join through it (see Sharing and invites)                                                                                                                  |
| `GET /lists/:id/ranking`                                      | my state, `version`, and `unplacedItemIds` (items added since)                                                                                                                             |
| `PUT /lists/:id/ranking` `{expectedVersion, state}`           | save the whole state. 409 `version_conflict` with `current` if the version moved; 422 if the state doesn't fit the list                                                                    |
| `POST /lists/:id/ranking/order-yourself` `{expectedVersion}`  | save a finished ranking in the list's own order (not started yet only). 403 if `dragToOrder` is off; 409 `conflict` if already started                                                     |
| `POST /lists/:id/results/run`                                 | run the draft with the list's draft settings and a fresh seed (owner only; 20 an hour; 422 `invalid_state` if nobody counts); returns the owner's results                                  |
| `PUT /lists/:id/results/locks` `{locks}`                      | owner only: replace the locks (400 with a message naming the person and item if one doesn't fit; 422 before the first run); reruns on the stored snapshot and seed; 300 changes an hour    |
| `POST /lists/:id/results/hand-out`                            | owner only: give the leftovers out as a last resort, stored as a step (422 when no one could take any); the earlier rounds don't change                                                    |
| `POST /lists/:id/results/hand-out-more` `{upTo}`              | owner only: raise items per person to `upTo` (2 to 100, or `'all'`) and continue the same rounds; also sets the list's setting (422 unless higher and `canHandMore`)                       |
| `DELETE /lists/:id/results/steps/:stepId`                     | owner only: remove the newest hand-out (409 if it isn't the newest) and its locks; the result and the setting go back                                                                      |
| `GET /lists/:id/results`                                      | the owner's view of the latest run: summary, every assignment, items with copies left, `changedSince`                                                                                      |
| `GET /lists/:id/my-results`                                   | what this person may see: nothing until `resultsShared`; then their own items, and everyone's only if `showEveryone`; the owner always gets their own items                                |
| `POST /lists/:id/images`                                      | two presigned POSTs (full, thumb) under `tmp/`: WebP only, 1 byte to 2 MB, fixed keys, 5 minutes                                                                                           |
| `PUT /lists/:id/items/:itemId/image` `{uploadId, thumbhash?}` | check both files (size, type, WebP header), move them to `img/lists/<l>/<key>/{full,thumb}`, delete the old image and clear any link                                                       |
| `DELETE /lists/:id/items/:itemId/image`                       | remove the picture: an upload (files deleted) and any link                                                                                                                                 |
| `GET /img/*` (local only)                                     | proxies MinIO; CloudFront serves it in production                                                                                                                                          |

Ranking saves are whole-state with an optimistic version, so a second tab or
device can't silently overwrite the first: the loser gets the winner's state and
reloads. Reads reconcile the saved state with the list's items (deleted items
drop out; new ones come back as `unplacedItemIds` for the client to place).

## Images

An item has a label and optionally an image: an uploaded one (`imageKey`) or a
link to one on another site (`image`). The compare screen and list rows show
the uploaded image first, then the link, then the label's first letter.

**Final design**

- Resize in the browser to two files: about 1200px for the compare screen,
  about 200px for list rows. WebP where the browser can encode it; Safari
  (iPhone and Mac) can't, and sends JPEG, with transparent areas made white.
- Upload straight to S3 with a presigned POST: one WebP or JPEG file of the
  type named when asking, under 2 MB, at a fixed key under the list's folder.
  The server checks the first bytes match the type before attaching it. Keys
  have no extension; the stored Content-Type is what `/img` serves.
- The browser tries to open any picture file, HEIC included, and says why when
  it can't.
- Serve through the site's CloudFront at `/img/*`, cached for a year, with
  immutable keys.
- DynamoDB stores only the image key plus an optional ~30-byte thumbhash
  placeholder.
- Uploads start under `tmp/`; an S3 lifecycle rule deletes unattached ones
  after a day. Deleting a list deletes its folder.
- Image links from spreadsheets stay as links: no server-side fetching, to
  avoid SSRF.
- Locally the backend uses MinIO in Docker and serves `/img/*` itself.
- Not base64 in DynamoDB: 400 KB item limit, reads billed per 4 KB, and no CDN
  caching.

**In the web app** (`lib/images.ts`): the browser resizes a picture to two WebP
files (1200 and 200 px), asks `POST /lists/:id/images` for presigned POSTs,
uploads both straight to storage, then attaches them with
`PUT /lists/:id/items/:itemId/image`. On the Items tab the
resized files wait in the form (shown from object URLs) and upload in the
background (three at a time) once the items exist; a failed one shows an error
and can be retried from the item. Nothing is kept in the browser afterwards:
pictures are shown from `/img/...`. Deleting an item or list deletes its images
on the server; replacing an item's image deletes the old one.

### Editing items: order and picture (agreed 2026-12-28)

- **Order.** The list's own order sets the swipe pass order and the start of
  "or order them yourself". The owner can drag to reorder on the Items tab
  (same drag and hold-to-drag as the ranking list) and use a **Sort** menu: A–Z
  or Shuffle. Saved as one request with new positions. It never changes
  anyone's ranking, only order for what hasn't started.
- **Picture.** The item editor offers **Upload** or **Paste link**. A link must
  be `https://`, previews at once, and says "Couldn't load this image" when
  broken but can still be saved (still shown straight from its address, never
  fetched by the server). An item has one picture: uploading replaces a link
  and the other way round. **Remove picture** clears either. A spreadsheet
  re-import doesn't fix links on existing items.

**As built:** rows drag by the whole row (hold on touch, 5px with a mouse,
space or Enter and arrows on a keyboard), and a tap on the row itself does
nothing ("Item rows"). **Sort** (A to Z, numbers in order and case ignored, or
Shuffle) shows the undo toast "Sorted A to Z" or "Shuffled". The new order
shows at once and is saved with `PUT /lists/:id/items-order` (one request,
the full order; saves go one at a time; the old order comes back if it
fails). Undo sends the old order again. A plain drag has no toast. In the
editor the link field is applied by **Save** (it must be `https://`, with a
live preview and "Couldn't load this image. You can still save the link."),
while **Upload** and **Remove picture** act at once. The server enforces one
picture: attaching an upload clears the link, and a new link deletes the
upload's files.

### Importing a spreadsheet

A spreadsheet whose first row is a header (an exact Name/Label/Title/Item,
Quantity/Qty/Copies/Count/Amount or Image/Picture/Photo/URL heading, or one
ending in "name" such as "Set Name") shows a **column picker** in the
import sheet (`components/column-picker.tsx`, `lib/import.ts`): one row per
column, its heading on the left and a role select on the right (native
`<select>`, 16px below `sm`; the list scrolls past 8 columns).

- **Roles:** Name, Copies, Picture, Detail, Skip. Prefilled by `guessRoles`
  from the headings and values; the person can change any of them.
- **One of each:** at most one column each for Name, Copies and Picture.
  Choosing one for a column makes the previous holder a **Detail** (never
  Skip, so nothing disappears unless the person chooses it).
- **Name is required.** With no Name column the picker says "Pick a Name
  column to add these items" and the Add button stays disabled.
- **Guesses:** a column that is empty in every row starts as Skip; so does a
  Detail column with the same value in every row, a column that repeats the
  Copies column row for row, a column with no heading, and any other
  quantity-like heading ("Total Quantity", "Quantity Per Lot") when a Copies
  column exists. A Name column is kept even if its value never changes, if it
  is the only candidate. (The 2023 Lego draft becomes Name = Set Name,
  Copies = Quantity, Detail = Set Number + Category, the rest Skip.)
- **Live result:** each change updates the item count and a sample row (the
  first item: name, details joined with " · ", copies pill).
- Detail columns keep their order in the file.
- Plain text, pasted lines and a single column without a heading have no
  picker: they are just names. Several columns without a header row get the
  picker with untitled columns; a column of links starts as Picture.
- CSV and TSV are read as UTF-8 (else UTF-16 or Windows-1252) and values stay
  as written.

**In the app:** spreadsheets and text files go through **Import from a
spreadsheet** on the Items tab; photos go through the add row (see "The list page and its tabs"). The item
editor adds, replaces or removes one item's image.

## Emails (agreed 2026-12-28)

- **Look.** One shell for every email: a single narrow column (max ~520px),
  inline styles, readable with styles stripped; the snapsort mark as a PNG
  beside a text wordmark ("snap" plus "sort" in the brand indigo), so it reads
  with images blocked; light background with a `prefers-color-scheme` dark
  version; one indigo button with the raw link under it. Every email has a
  plain-text part. Tone matches the app: short, plain, friendly, no
  exclamation marks.
- **Sign in** (subject "Your snapsort code: 1234 5678", so it reads from the
  notification): the code large, a **Sign in** button, one line on using the
  same browser.
- **Invite:** "Alex invited you to rank <list>", item count, **Open the list**,
  and the existing line that opening the link doesn't sign you in.
- **Results are in:** sent on Share when the owner ticks email everyone. Draft:
  "You got <item> (your 1st choice)"; voting: "The group picked <item>" or the
  shortlist. **See results**.
- **Reminder:** only when the owner taps **Email reminder** on the readiness
  card, never automatic. "<Owner> is waiting on your ranking for <list>.
  You're 40% done." **Continue ranking**. At most one per person per list per
  day.
- **Built (2026-12-28).** Code in `packages/backend/src/email/` (shell and
  templates) and `routes/mailing.ts`. Colours are the app's tokens converted to
  hex; the logo is `web/public/email-logo.png` (96px, shown at 32), loaded from
  `APP_URL`. Dark mode via `prefers-color-scheme` plus Outlook's `data-ogsc`
  selectors. Sign-in no longer says "link": the subject carries the code, the
  body has the code box and the **Sign in** button.
  - **Who gets them.** Results and reminders go to list members who have an
    email address (signed in with one), not opted out; the owner never gets
    them. The result says what that person got (draft: item and choice number;
    Pick one: the pick, noting an unsettled tie; Pick top N: the shortlist);
    people not counted in the run get nothing. The reminder goes only to people
    who haven't finished.
  - **Opt-out** is `mailOptOut` on the membership. The link carries an HMAC
    token for one person on one list (no sign-in, never expires): a GET stops
    the emails at once and shows a confirmation with **Turn emails back on**;
    a POST does the same for mail clients' one-click unsubscribe
    (`List-Unsubscribe` and `List-Unsubscribe-Post` headers are on both mails).
  - **Limits.** One reminder per person per list per 24 hours, a conditional
    write on `lastReminderAt` (released if the send fails); results can be
    emailed 3 times a day per list.
  - **UI.** Share results has an "Email everyone their results" box (shown
    until shared); the readiness card has **Email reminder** next to **Copy
    reminder**. Both show one line saying who got it and who was skipped.
  - `yarn workspace backend mail:preview` sends one of each to Mailpit.
- **Footer:** "You're getting this because you're on <list>." Results and
  reminder emails add **Stop emails about this list** (one click, that list
  only, no sign-in). Sign-in and invite emails have no opt-out.

## Privacy

1. **No cookie banner.** The only cookie is a first-party, httpOnly session
   cookie that keeps a person's lists and rankings theirs, which is strictly
   necessary for the service they asked for (exempt from consent under the
   EU and UK ePrivacy rules; implied consent under PIPEDA). The same goes for
   the browser storage the app uses (localStorage for undo history and small
   preferences).
2. **No third-party trackers,** advertising or tracking embeds. Analytics, if
   any, are cookieless (Plausible or CloudFront logs). Adding anything that
   tracks would need a consent banner, so it is a design change, not a tweak.
3. **The privacy page** (`/privacy`, linked from the account page and under
   the home page) says in plain words what is stored (lists, items, images,
   rankings, an email address if given), the two cookies (session; 15-minute
   sign-in binding), that new visitors and wrong invite codes are counted per
   IP address for a short while, no trackers, that linked images load from other sites
   (which see the viewer's IP address), that data lives with AWS, that a
   hashed copy of a bounced or complained address is kept, that mail to us is
   forwarded and stored 30 days, and how to delete it ("Delete my account").
   The contact address is `hello@snapsort.page`; it doesn't name the owner.

## Still to discuss

1. Going live: SES production access, deploy pipeline (account, domain and
   mail are done).
2. Voting modes (built, see Round mode: voting).
3. Installing as an app (PWA) and offline use (later).

## Tests

### Ranking (done: `insertion.test.ts`)

Recovers a hidden true order for 0–60 items within the worst-case bound;
ties; adding items to a finished ranking; removing an item mid-search; moves.

### Allocation (to write, before the code)

Examples (from `docs/rank-maximal-allocation.md` section 8, with expected
signatures):

1. The seven worked examples, including ties, the greedy trap, and a matching
   that is rank-maximal but not maximum in size.
2. Copies: three copies of one item and five people who all want it first.
3. Same item twice: off gives each person at most one copy across rounds; on
   allows several.
4. Unwanted tier: person A throws out 3 items and B throws out 60; B never gets
   an unwanted item while A could get a wanted one, and vice versa.
5. "Never given": a person whose remaining items are all unwanted gets nothing
   that round, and that round doesn't count against them in tie-breaks.
6. "Last resort": every item goes out when items per person is "until items
   run out".
7. More people than items, fewer people than items, and items not dividing
   evenly across rounds.
8. Tie-break: the person who has done worst so far wins; the same seed gives
   the same result.
9. Regression against the notebook's Lego data: dropped (2026-12-30). The
   data was real people's rankings, so it left the repository and its
   history; the oracles and property tests below cover correctness.

Properties, over thousands of random small instances (seeded):

1. The signature equals the brute-force best signature.
2. The signature equals the weighted Hungarian method's result (weights with
   base min(people, items) + 1, using BigInt).
3. The signature is never worse than the round-robin draft's.
4. The result is a valid matching: no person over their quota, no item over
   its copies, no unwanted item when "never given".
5. Reordering people or items doesn't change the signature.
