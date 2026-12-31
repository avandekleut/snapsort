# To do

Work agreed or found but not scheduled yet. `DESIGN.md` holds the decisions;
this is the backlog. Remove an item in the same commit that does it.

## Next

- Copy reminder was clicked in a real tab but the clipboard text was not read
  back (the permission prompt blocked `readText`); the code path is the shared
  `copyText`.

## Backend

7. Simplify `packages/infrastructure/lib/bundle.ts` if the stray `~/.pnp.cjs`
   goes away.

## Going live

9. Test forwarding end to end: send mail to hello@ from an outside mailbox.
10. DMARC is `p=none` with no report address; tighten it once mail has flowed.

- No AWS WAF (2026-12-30): the planned rate rule was replaced by the app's own
  limit on new guests (DESIGN, "Accounts"). Look again only if a request flood
  trips the budget alarm.

## Ranking screen

11. Test on a real phone: touch, landscape, pull-to-refresh on iPhone Safari.

- Untested in a browser: reduced motion.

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
