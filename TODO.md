# To do

Work agreed or found but not scheduled yet. `DESIGN.md` holds the decisions;
this is the backlog. Remove an item in the same commit that does it.

## Next

1. Home loads every list's items and ranking (one request pair per list).
   Add a ranking-summary endpoint (name, item count, progress) so the home
   page is one request.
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
6. Add ESLint and knip.
7. Simplify `packages/infrastructure/lib/bundle.ts` if the stray `~/.pnp.cjs`
   goes away.

## Going live

8. Per-IP limit on creating anonymous users (CloudFront WAF rule).
9. Site deploy step (the stack only outputs bucket names), set `AppUrl` after
   the first deploy, SES production access; run the SES and Lambda code paths
   for real.
10. Privacy page (see `DESIGN.md` "Privacy").

## Ranking screen

11. "Restart the pass" action; turning the narrow-down setting off mid-pass should end it.
12. Test on a real phone: touch, landscape, pull-to-refresh on iPhone Safari.

- Keyboard reorder: space, arrow, space sent in one burst does nothing (one at a
  time works). Check whether the key queue drops the pickup.
- Untested in a browser: replacing or removing an item's image in the item
  editor, a spreadsheet upload on the edit screen, reduced motion.

## Images

13. Remove a single image from the edit screen's add-items box before adding.

## Edit screen

15. Round setup (invites, progress, run allocation) goes on the edit screen
    (marked by a comment in `pages/edit-list.tsx`).
16. Reordering items on the edit screen; editing an item's image link.

## Allocation

14. Confirm: someone locked to an unwanted item counts it at the unwanted rank
    in their "done worst so far" average (helps them in later tie-breaks).
