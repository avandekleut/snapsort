# To do

Work agreed or found but not scheduled yet. `DESIGN.md` holds the decisions;
this is the backlog. Remove an item in the same commit that does it.

## Next

2. Rounds, remaining: the owner overriding items per person when handing out
   leftovers; undoing a hand-out (only a rerun does it now); emailing "Results
   are in"; storing the chosen mode.

- Results tab follow-ups: email reminders to people who haven't finished (after
  SES); Pick one and Pick top N modes; live results (maybe).

- Copy reminder was clicked in a real tab but the clipboard text was not read
  back (the permission prompt blocked `readText`); the code path is the shared
  `copyText`. The summary and the "Draft setup" section were checked at 330px
  only; 320 and 375 were measured for overflow, not screenshotted.

- Draft results keep user ids: a sign-in merge after a run leaves the merged
  person's id stale in that run, and a removed member stays in it until rerun.

## Sharing follow-ups

- Public, searchable lists are parked (need reporting, takedown, spam, search).
- Let a member leave a list.
- The members-per-list cap is not enforced in join (and wouldn't be atomic).
- The sidebar toggle is a personal display preference but is locked for
  non-owners with the other settings; make it per person.
- `joinCount` isn't decremented when a sign-in merge drops a duplicate
  membership.
- Removed members can rejoin through a link that is still on.
- Email invites: an invite for an address someone else already used on another
  account isn't linked to that account.
- Delete list, Undo, then delete again: the home page still showed the list for a
  while after the second delete (gone after reload). Check the summary refresh.
- In the new-link form the "(optional...)" hint wraps onto its own line.

## Backend

5. Clean up orphan rows if a list delete fails between its `META` row and its
   children.
6. Add ESLint and knip.
7. Simplify `packages/infrastructure/lib/bundle.ts` if the stray `~/.pnp.cjs`
   goes away.

## Going live

8. Per-IP limit on creating anonymous users (CloudFront WAF rule).
9. Verify the owner's address in SES (ca-central-1) so sign-in emails send
   (the deploy already uses it as MailFrom); then a sending domain
   (snapsort.page, to be bought) with DKIM/DMARC, SES production access, and a
   CloudFront alias, certificate and `AppUrl` for it.
   Sign-in and invites are untested end to end until SES sends.
10. Fill in the contact address on the privacy page (marked `TODO` in
    `packages/web/src/pages/privacy.tsx`).

## Ranking screen

11. "Restart the pass" action; turning the narrow-down setting off mid-pass should end it.
12. Test on a real phone: touch, landscape, pull-to-refresh on iPhone Safari.

- Keyboard reorder: space, arrow, space sent in one burst does nothing (one at a
  time works). Check whether the key queue drops the pickup.
- Untested in a browser: replacing or removing an item's image in the item
  editor, a spreadsheet upload on the Items tab, reduced motion.

## Images

13. Remove a single image from the Items tab's add-items box before adding.

## Items tab

15. Round setup (invites, progress, run allocation) goes on the People tab.
16. Reordering items on the Items tab; editing an item's image link.

## Allocation
