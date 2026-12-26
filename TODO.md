# To do

Work agreed or found but not scheduled yet. `DESIGN.md` holds the decisions;
this is the backlog. Remove an item in the same commit that does it.

## Next
1. Switch the web app from browser storage to the API (lists, ranking state,
   images, sign-in), and merge the two copies of `insertion.ts` into
   `packages/shared`.
2. Rounds: setup from a spreadsheet of items, invites, each person ranking,
   run the allocation, results, locks. After a rerun, offer "give out
   leftovers" again (a rerun drops leftover rounds).

## Accounts
3. Merge anonymous data on sign-in: signing in on a second device currently
   replaces that device's anonymous lists instead of merging them.
4. "Delete my account" (and its lists, rankings, images), needed before going live.

## Backend
5. Clean up orphan rows if a list delete fails between its `META` row and its
   children.
6. Check `GET /img/*` end to end through the Vite proxy with the real web app.
7. Add ESLint and knip.
8. Simplify `packages/infrastructure/lib/bundle.ts` if the stray `~/.pnp.cjs`
   goes away.
9. Seed lists (`packages/web/src/dev`, the "Load sample lists" button) write to
   localStorage; they need a backend version when the web moves to the API.

## Going live
10. Per-IP limit on creating anonymous users (CloudFront WAF rule).
11. Site deploy step (the stack only outputs bucket names), set `AppUrl` after
    the first deploy, SES production access; run the SES and Lambda code paths
    for real.
12. Privacy page (see `DESIGN.md` "Privacy").

## Ranking screen
13. "Restart the pass" action; turning the narrow-down setting off mid-pass should end it.
14. Test on a real phone: touch, landscape, pull-to-refresh on iPhone Safari.
- Keyboard reorder: space, arrow, space sent in one burst does nothing (one at a
  time works). Check whether the key queue drops the pickup.
- Untested in a browser: image upload from the item sheet, Remove's "Sure?",
  Move back re-ranking, Undo from the Not interested banner, reduced motion.

## Images
15. Remove a single image from the new-list box before creating the list.
16. Two tabs: startup cleanup in one tab can delete images the other is still adding.

## Allocation
17. Confirm: someone locked to an unwanted item counts it at the unwanted rank
    in their "done worst so far" average (helps them in later tie-breaks).
