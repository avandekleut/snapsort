# To do

Work agreed or found but not scheduled yet. `DESIGN.md` holds the decisions;
this is the backlog. Remove an item in the same commit that does it.

## Next

- Live results: not doing it (agreed 2026-12-28); Run again stays the way to
  refresh.

- Copy reminder was clicked in a real tab but the clipboard text was not read
  back (the permission prompt blocked `readText`); the code path is the shared
  `copyText`.

## Sharing follow-ups

- Public, searchable lists are parked (need reporting, takedown, spam, search).
- Public, searchable lists and a PWA (installable app): not doing them
  (agreed 2026-12-28).

## Backend

7. Simplify `packages/infrastructure/lib/bundle.ts` if the stray `~/.pnp.cjs`
   goes away.

## Going live

8. Per-IP limit on creating anonymous users (CloudFront WAF rule).
9. Get SES production access (ca-central-1). Until then SES is in its sandbox
   and only sends to verified addresses, so sign-in and invites are untested
   end to end. To test in the sandbox, verify the recipient and widen
   `SesIdentityArn` to `identity/*`: SES also checks the permission against a
   verified recipient.
10. Inbound mail for snapsort.page (forwarding for `hello@`): replies go nowhere
    yet, and nor do SES's forwarded bounce and complaint notices.
11. Handle bounces and complaints (SES event destination or SNS) and alarm on
    the reputation metrics.
12. DMARC is `p=none` with no report address; tighten it once mail has flowed.
13. Fill in the contact address on the privacy page (marked `TODO` in
    `packages/web/src/pages/privacy.tsx`).

## Ranking screen

12. Test on a real phone: touch, landscape, pull-to-refresh on iPhone Safari.

- Untested in a browser: a spreadsheet upload on the Items tab, reduced motion.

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
