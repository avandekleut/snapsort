# allocation

Pure TypeScript, no dependencies. Hands out items to people from their rankings: rank-maximal matching (Irving, Kavitha, Mehlhorn, Michail, Paluch 2006) plus the rounds, copies, unwanted-items and tie-break rules in `DESIGN.md` ("Round mode: allocation"). Background, pseudocode and worked examples: `docs/rank-maximal-allocation.md`.

```ts
import { allocate } from 'allocation';

const result = allocate({
  people: [
    {
      id: 'ann',
      tiers: [['lego-a'], ['lego-b', 'lego-c']],
      unwanted: ['lego-d'],
    },
    { id: 'bo', tiers: [['lego-a'], ['lego-c'], ['lego-b']] },
  ],
  items: [
    { id: 'lego-a', copies: 2 },
    { id: 'lego-b' },
    { id: 'lego-c' },
    { id: 'lego-d' },
  ],
  settings: { itemsPerPerson: 'all', unwanted: 'never', seed: 'round-42' },
});
```

Run `yarn test:unit` and `yarn type-check` in this folder.

## `allocate(input): AllocationResult`

### Input

- `people[]`: `{ id, tiers, unwanted? }`
  - `tiers: string[][]`: wanted item ids, best first. Items in one tier are tied. A full strict ranking is a list of one-item tiers.
  - `unwanted?: string[]`: items they threw out. If an id is in both, `unwanted` wins.
  - An item in neither list counts as **unwanted** for that person: it joins their unwanted set, the shared bottom tier, and follows the `unwanted` setting. With complete rankings that never happens; it covers items added after someone finished ranking.
  - Item ids that aren't in `items` are ignored, but their tiers still count when numbering ranks (so ranks stay comparable after items are used up).
- `items[]`: `{ id, copies? }`, copies default to 1. A person ranks the item once.
- `settings?`
  - `itemsPerPerson`: a number N (default 1) or `'all'` (until items run out).
  - `sameItemTwice`: default `false`. When off, an item a person already has is removed from their list.
  - `unwanted`: `'never'` (default) or `'lastResort'`.
  - `seed`: string or number. If omitted one is drawn and returned.
- `locks?`: `{ personId, itemId }[]`, see "Locks" below.

Duplicate person or item ids, bad `copies` and bad `itemsPerPerson` throw.

### Output

- `locked[]`: the locked assignments (`locked: true`), made before round 1. Empty without locks.
- `seed`: the seed used (as a string). The same input and seed always give the same result, whatever the order of `people` and `items` in the input.
- `rounds[]`: `{ round, assignments, signature, unmatched, standing, leftovers? }` (`leftovers: true` on rounds added by `giveLeftovers`)
  - `assignments[]`: `{ personId, itemId, rank, unwanted }`. `rank` is the 1-based tier; the unwanted tier is `longest list + 1`.
  - `signature`: `signature[k - 1]` = people who got a rank-k item this round. Length is the longest list (+1 for unwanted).
  - `unmatched[]`: people in the running who got nothing, with `reason`: `'nothingAvailable'` (no item they could be given: neutral) or `'missedOut'` (items existed but others got them).
  - `standing`: each person's average rank before this round (`null` when nothing counts yet). Higher is worse. This is what the tie-break used.
- `byPerson`: item ids per person, locked ones first, then in round order. `leftover`: copies not handed out. `finalStanding`.

### Rounds

Each round runs rank-maximal matching with at most one item per person, removes what was given (one copy per item handed out) and repeats, until everyone has their quota, items run out, or nobody can be matched. Everyone ends within one item of each other, and an item that nobody can take (for example every remaining item is unwanted by everyone with "never given") stays in `leftover`.

Unwanted items, with `'lastResort'`, are edges of one shared rank below every wanted rank of every person, so they are used only if that raises the number of people who get something and no wanted item could have gone to them. How many items a person threw out doesn't matter.

## Leftovers: `giveLeftovers(input, result, options?): AllocationResult`

With "up to N" or "until items run out" and `'never'`, rounds stop when nobody can be matched and the rest is in `result.leftover`. `giveLeftovers` hands those out as a last resort and returns an updated result.

- It **continues** the result: the earlier rounds are kept exactly, and new rounds (numbered on from the last, `leftovers: true`) run with the same seed and standing, with unwanted items as the shared bottom tier. It is not "rerun everything with `lastResort`": that would change the earlier rounds (someone who got nothing in round 1 under `'never'` would instead get an unwanted item in round 1, and others' tie-breaks would shift).
- It **respects `itemsPerPerson`**: a person at their quota gets nothing more, so with the default of one item each only people who got nothing are served. Pass `options.itemsPerPerson` (a number or `'all'`) to override the quota and give out everything.
- Same input and result always give the same output. After a `'lastResort'` allocation it changes nothing. Locks in the result stay.
- Rerunning `allocate` (for example after a change to locks) discards the leftover rounds: call `giveLeftovers` again on the new result.

## Locks

`input.locks` is a list of `{ personId, itemId }`: "this person gets this item". A lock is **not tied to a round**. The round someone would get an item in is an output (it depends on the tie-break and on everything else), and with locks everything else is re-allocated, so an admin choosing a round would be fixing something that has no stable meaning. Locks are made before round 1.

- A lock uses one copy and counts toward the person's items (it can use their whole quota) and their standing (its rank is in their average from round 1, so a person locked to a poor item wins later tie-breaks). Locked items are removed from that person's list when `sameItemTwice` is off.
- Everything else is allocated by the same rounds, rank-maximal matching and tie-break over the remaining people, copies and quotas, with the same seed. Locks are not part of the seed, so no locks gives exactly the original result: unlocking is rerunning without the lock.
- The result lists them in `locked` (every assignment there has `locked: true`) and first in `byPerson`. They are not in `rounds`.
- An admin override may lock an item the person didn't want or didn't list: it is allowed and flagged `unwanted: true` with the unwanted rank, even with `'never'`.
- Rejected with an error: unknown person or item; more locks on an item than it has copies; more locks on a person than `itemsPerPerson`; the same person and item locked twice when `sameItemTwice` is off.
- The order of `locks` does not matter.

## Rank-maximal matching: `rankMaximalMatching(graph, options?)`

`graph = { nLeft, nRight, edges: { left, right, rank }[] }` with `rank >= 1` (ties share a rank, gaps are fine, a repeated pair keeps its best rank). Returns `{ matching: [left, right][], signature }`. `options.priority` (left vertices, best claim first) and `options.rightOrder` drive the tie-break below. Without options the result is deterministic by index.

Steps (`src/rankMaximal.ts`): per rank, add that rank's edges (skipping frozen vertices), augment with Hopcroft-Karp from the current matching, label vertices E/O/U against it, freeze everything that is not E, and delete edges between two O vertices or an O and a U vertex. About `O(min(n + C, C·sqrt(n)) · m)`.

## The tie-break, and how it is exact

Rank-maximal matchings share one signature but are usually not unique, so something must choose. DESIGN.md asks for: whoever has done worst so far wins, then a seeded random draw. Rank-maximal matching has no secondary objective built in, so this is done in two parts.

**Priority.** Before each round people are ordered by `standing` (worst first, i.e. highest average rank). People with equal standing are in a seeded random order (a hash of seed, round and id, so input order never matters). People with no counted history count as the average of the others. A round that someone sat out with `nothingAvailable` adds nothing to their history, so being picky doesn't help them in later tie-breaks; `missedOut` counts as the worst rank (the unwanted tier). The standing is the mean rank over counted rounds.

**Choosing among all rank-maximal matchings.** Two facts make it exact:

1. After the algorithm finishes, the matchings that are rank-maximal are exactly the maximum matchings of the final graph G' that also cover every vertex the algorithm froze. (A maximum matching of G' alone can be worse. This is not stated in the paper in this form. It is checked by the property tests, and follows because a frozen vertex has only edges of rank ≤ its freezing phase.)
2. Which people are matched is a matroid problem (matching matroid, contracted by the frozen people), so a greedy in priority order is exact: an unmatched person takes over from the lowest-priority matched person reachable by an even alternating path.

Then, with the matched people fixed:

3. In priority order, each person gets the best rank such that everyone else can still be matched. Fixing a _rank_, not an item, keeps a tie between two items from blocking someone later. "Everyone else can still be matched" is two independent checks (all remaining people matchable, all remaining frozen items matchable), which suffices by the Mendelsohn-Dulmage theorem.
4. Items among equal ranks are picked in a seeded random order, again checking that the rest can be completed.

**Result:** among all rank-maximal matchings, it maximises the matched people lexicographically in priority order, then minimises the ranks lexicographically in priority order. A test compares this with exhaustive search on thousands of random instances.

**Limits.**

- It is a rule on top of one round at a time. The rounds are greedy: nothing looks ahead to later rounds, and nothing compensates in round 2 for an unlucky round 1 except through the tie-break priority.
- "Done worst so far" is the mean rank over counted rounds. Other definitions (sum, worst single round) would be a one-line change in `allocate.ts`.
- The random part is not uniform over rank-maximal matchings. Don't tell users it is.
- Tie-break ranks are the person's own tier numbers, so a person with a long list who gets their 40th choice looks worse than someone with a short list who gets their 3rd. With one shared list that is the intended reading.

## Tests

`test/helpers/oracles.ts` holds the test-only oracles: brute force over all matchings, an exact max-weight Hungarian solver on BigInt weights `B^(r - rank)` with `B = min(people, items) + 1`, and a round-robin draft. `test/rankMaximal.test.ts` has the seven worked examples, edge cases and property tests; `test/allocate.test.ts` the allocation rules; `test/locks.test.ts` and `test/leftovers.test.ts` the two overrides (locked rounds are checked against the brute-force oracle); `test/lego.test.ts` the notebook regression.

### Notebook regression: where it differs, and why

The notebook's `ranks.json` has duplicate copies of a set as extra items ranked after every first copy. Here each is its own one-copy item with its own tier, which is the same model. Round 1 from scratch gives exactly the notebook's signature, and starting from the notebook's own state, rounds 1, 2 and 7 agree exactly.

Rounds 3 to 6 do **not**: this implementation is strictly better there (for example round 3 has two people at ranks 33 and 37 where the notebook has ranks 94 and 116). The exact BigInt Hungarian solver agrees with this implementation in every round, so the notebook is the one that is off. Its weights are `n^(m - rank)` with `m` the number of items _left_ and `rank` the item's position in the full list, held as floats. From round 2 on `m - rank` is mostly negative, so weights are tiny floats whose sums lose the smaller terms, and the result is no longer rank-maximal. The test pins this: equal in rounds 1, 2, 7 and strictly better in 3 to 6.
