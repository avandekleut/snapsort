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

## Sharing follow-ups

- Public, searchable lists are parked (need reporting, takedown, spam, search).
- Email invites: an invite for an address someone else already used on another
  account isn't linked to that account.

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

12. Test on a real phone: touch, landscape, pull-to-refresh on iPhone Safari.

- Keyboard reorder: space, arrow, space sent in one burst does nothing (one at a
  time works). Check whether the key queue drops the pickup.
- Untested in a browser: replacing or removing an item's image in the item
  editor, a spreadsheet upload on the Items tab, reduced motion.

## Images


## Items tab

15. Round setup (invites, progress, run allocation) goes on the People tab.
16. Reordering items on the Items tab; editing an item's image link.

## Allocation

## Later modes: Make groups (deferred 2026-12-28)

- Participants are the items: everyone ranks everyone else (not themselves; an
  owner not taking part isn't an option), and the list's items follow its
  members as people join and leave.
- Pairs: maximum-weight matching on mutual preference (not stable roommates,
  which can have no answer). Groups of exactly N or up to N: NP-hard, so a
  greedy start plus swap-based local search.
- Privacy is the hard part: rankings of people are never shown to anyone, not
  even as head-to-head counts. Also: "must be with" / "can't be with"
  constraints, and someone leaving after groups are made.
- Size: a design session, then pairs, then groups of N. After going live and
  Draft follow-ups; build only if real groups ask for it.
