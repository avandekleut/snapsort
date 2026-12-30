# Rank-maximal allocation: implementation notes

Written 2026-12-23 for snapsort's "round" (draft) mode. Aim: someone can implement this in TypeScript from these notes.

**Provenance.** The algorithm in sections 3 to 5 comes from the Irving et al. paper, which I read in full (journal-version PDF). The Wikipedia article I read through a summarising fetch tool, not verbatim. Paluch's capacitated paper is paywalled and I could **not** read it. Everything I say about it is from its abstract and from Wikipedia, and is marked as such. I also wrote a throwaway Python implementation of section 4 and checked it against brute force on 3000 random small instances (ties, partial lists, 1 to 5 applicants and posts, up to 4 ranks). It found 0 mismatches. The worked examples in section 8 were run through it.

Terminology: the literature says _applicant_ and _post_. Here that is **person** and **item**. In this document, `A` is the person side, `P` is the item side, and `n = |A| + |P|` for complexity.

---

## 1. Problem and definitions

**Input.** A bipartite graph `G = (A ∪ P, E)`. Every edge `(a, p)` has a **rank** `rank(a,p) ∈ {1..r}`. Rank 1 means person `a`'s first choice, and so on.

- Ties: a person may have any number of items at the same rank, including none at some rank. Equal rank means tied in preference.
- The ranks themselves only matter through their order. Dense ranks (1,1,2) and competition ranks (1,1,3) give identical results, and gaps in the numbering are harmless.
- An item that is not on a person's list has no edge.

**Matching.** A set of edges in which each vertex appears at most once. Not every vertex has to be matched.

**Signature (rank profile).** For a matching `M`, `sig(M) = (x_1, ..., x_r)`, where `x_i` is the number of edges of `M` with rank `i`. That is, the number of people who got one of their i-th-choice items.

**Lexicographic order** `≺`: `x ≺ y` iff for some `k`, `x_i = y_i` for all `i < k` and `x_k < y_k`. Compare the first coordinate where they differ.

**Rank-maximal (RM) matching.** A matching whose signature is maximum in `≺`. Equivalently:

- Let `M_1` be the matchings with the most rank-1 edges.
- Let `M_2` be the subset of `M_1` with the most rank-2 edges.
- Continue like this. `M_r` is the RM set.

**Facts from the paper.**

- RM matchings are generally not unique.
- All RM matchings have the same signature, and therefore the same cardinality.
- Naive greedy fails. Taking a maximum matching on rank-1 edges, then maximising rank 2 with the rank-1 matching fixed, then rank 3, and so on can paint you into a corner. Example 3 in section 8 shows this.
- RM is not the same as maximum cardinality. Example 5 in section 8 shows an RM matching that is smaller than the maximum matching.
- **Complete lists give maximum cardinality.** If every person lists every item (an edge for every pair), every RM matching has size `min(|A|,|P|)`. Proof: if `|M| < min(|A|,|P|)`, some person and some item are both free and adjacent. Adding that edge increases some `x_i` and nothing else, so `M` was not maximum in `≺`.
  - snapsort has full orders, so this holds there.
  - It stops holding if the user may leave items unranked or marked unacceptable.

Other names for the same thing: _greedy matching_ (Irving 2003), _rank-maximal allocation_ (Wikipedia, when people can get several items).

## 2. Matching theory needed: the E/O/U partition

Let `H` be a bipartite graph and `M` a **maximum** matching of `H`. Label every vertex relative to `M`:

- **E (even)**: reachable from some free (unmatched) vertex by an even-length alternating path. Free vertices are in E (length 0).
- **O (odd)**: reachable from some free vertex by an odd-length alternating path.
- **U (unreachable)**: neither.

Alternating path means non-matching edge, then matching edge, then non-matching edge, and so on, starting from a free vertex with a non-matching edge. The same facts are known as the Gallai–Edmonds decomposition, and on bipartite graphs as the Dulmage–Mendelsohn decomposition.

**Lemma 1** (Irving et al., Lemma 1; standard). For a maximum matching `M`:

1. E, O and U are disjoint. If a vertex were both, joining the two paths would give an augmenting path.
2. The partition does **not depend on which maximum matching** `M` you picked. Let `N` be any maximum matching of `H`. Then:
   - (b) `N` uses only **UU** edges and **OE** edges.
   - (c) `N` matches every vertex of O and every vertex of U.
   - (d) `|N| = |O| + |U|/2`.
3. `H` has no **EU** edge and no **EE** edge.

Consequences:

- O ∪ U is exactly the set of vertices matched by _every_ maximum matching.
- OO edges and OU edges are used by _no_ maximum matching.
- Each O vertex is matched to an E vertex. Each U vertex is matched to another U vertex.
- The sets O and U contain vertices from both sides.

**Computing the labels, O(|E(H)|).** This is a BFS or "Hungarian forest" from all free vertices on both sides:

```
label(H, M):                       # M maximum in H
  label[v] = UNLABELLED for all v
  queue = []
  for v in all vertices with mate[v] == none:
      label[v] = E; queue.push(v)
  while queue not empty:
      u = queue.pop()                      # u is labelled E
      for v in neighbours of u in H:
          if label[v] == UNLABELLED:
              label[v] = O
              w = mate[v]                  # exists, else M was not maximum
              label[w] = E                 # cannot already be labelled: Lemma 1.1
              queue.push(w)
          # label[v] == O already: nothing to do
          # label[v] == E cannot happen (no EE edges)
  U = every vertex still UNLABELLED
```

Notes for implementing this:

- Only E vertices are expanded, so the search is "from an E vertex, step over any edge to an O vertex, then over its matching edge back to an E vertex".
- Edges from an E vertex to its own mate cannot occur: the mate was labelled O by going through that edge, and O vertices are never expanded.
- Free vertices include free vertices on both sides. A free person and a free item are labelled E in the same pass.
- Add an assertion in debug builds. If an E vertex ever sees an E neighbour, or an O vertex has no mate, the matching was not maximum.

## 3. Why the algorithm works (intuition)

Process ranks one at a time. Let `G_i` be the graph of the edges of rank ≤ i.

1. Take a maximum matching `M_1` on the rank-1 edges. By Lemma 1, the set of vertices that every maximum matching must cover is exactly O_1 ∪ U_1, no matter which `M_1` we found.
2. Any rank-maximal matching has to keep rank-1 edge count at its maximum. So every vertex in O_1 ∪ U_1 must keep its rank-1 edge. Therefore:
   - an edge of rank > 1 touching a vertex of O_1 ∪ U_1 can never be used. Delete it permanently.
   - the OO and OU rank-1 edges are never in a maximum matching of rank-1 edges. Delete them too.
3. Add the rank-2 edges that survive, and **augment** `M_1` to a maximum matching of the new graph. Vertices already matched stay matched, and the deletions force the O_1 and U_1 vertices to keep using rank-1 edges. So the rank-1 count is preserved while rank-2 count is maximised.
4. Repeat. At each step the current matching is a _maximum_ matching of the current pruned graph, which is what makes the labelling in step 1 valid.

## 4. The algorithm (Irving, Kavitha, Mehlhorn, Michail, Paluch 2006)

Notation: `E_i` is the set of rank-i edges, `G'_i` the working graph after phase i, `M_i` the current matching.

```
rankMaximal(A, P, E, r):
    G' = (A ∪ P, E_1)
    M  = any maximum matching of G'                  # Hopcroft-Karp from empty
    for i = 1 .. r-1:
        (E_i, O_i, U_i) = label(G', M)               # section 2
        # 1. kill later-rank edges at vertices that must stay matched
        for every vertex v in O_i ∪ U_i:
            mark v "frozen"                          # permanent
        # 2. kill edges no maximum matching of G' uses
        remove from G' every edge with both endpoints in O_i,
              and every edge with one endpoint in O_i and the other in U_i
        # 3. add next rank, skipping frozen vertices
        for each edge (a,p) in E_{i+1}:
            if a not frozen and p not frozen: add (a,p) to G'
        # 4. augment (M is still valid in G')
        M = maximumMatching(G', warm start = M)      # Hopcroft-Karp phases
    return M
```

Notes on what the pseudocode glosses over:

- **"Delete all edges of rank > i incident to O_i ∪ U_i"** is implemented here as a permanent `frozen` flag on the vertex. Edges are only ever added at the start of a phase, from `E_{i+1}`. So "delete later-rank edges at a frozen vertex" means "never add them". The flag **accumulates** across phases. A vertex frozen at phase 2 must stay frozen at phase 5 even if it is labelled E by then. (My first scratch version used only the latest phase's set and failed 1 of 3000 random cases. The accumulated set fixed it.)
- **Edge deletion in G'.** The OO and OU deletions apply to edges of all ranks ≤ i still in G'. After the deletion G' only has OE and UU edges (and E-side edges to later-rank vertices as they are added). Deleted edges must really be removed from the adjacency used by the next labelling and by Hopcroft–Karp, otherwise the augmentation can undo the guaranteed rank counts.
- **`M` survives deletion.** `M` (a maximum matching of G'_i) only uses UU and OE edges (Lemma 1.2b), so none of its edges are deleted. Adding edges keeps it valid.
- **Augmentation** is Hopcroft–Karp with the current matching as the starting point. Run BFS-layer and DFS phases until no augmenting path exists. Plain Kuhn DFS from each free vertex is also correct, only slower in the worst case. At snapsort's sizes either is instant.
- **Empty ranks.** If `E_{i+1}` is empty nothing changes. You can skip the phase.
- **Output.** `M` after the last phase. The signature of `M` is computed afterwards by counting edge ranks, and equals the signature of every RM matching.
- **Early exit** (the paper's `C` instead of `r`). Before phase `i`, check whether `M` is already a maximum matching of the graph made of all remaining edges that are not touching a frozen vertex. If it is, stop. It saves the phases for ranks beyond the worst rank any RM matching uses.
- **Zero-index vs one-index ranks:** the notebook's ranks are 0-based per person (0 to m-1) and are a strict order. Add one, or just compare order.

**Why it is correct** (paper, Lemmas 2 and 3 and Theorem 1). Invariant after phase `k`: (i) every RM matching of `G_k` is contained in `G'_k` and is a maximum matching of `G'_k`; (ii) `M_k` is an RM matching of `G_k`. The deletions remove only edges that no RM matching can contain (Lemma 2). Augmenting never unmatches a vertex, and the deletions force the O and U vertices to keep their lower-rank edge, so the counts of rank ≤ i edges are preserved (Lemma 3). Then maximum cardinality in `G'_{i+1}` forces the rank-(i+1) count to be as large as possible.

## 5. Complexity

Per phase: labelling O(m), deletion O(m), Hopcroft–Karp warm-started `O(min(√n, |M_{i+1}| − |M_i| + 1) · m)`. Here `m = |E|` and `n` counts vertices.

Total: **O(min(n + C, C·√n) · m)**, where `C ≤ r` is the largest rank used by an RM matching (via the early exit). Compare:

| Method                                                           | Cost                                                                                                                                         |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Irving's original (strict lists only)                            | `O(c² n³)` for lists of length ≤ c                                                                                                           |
| Max-weight matching, weights `B^(r-i)`                           | arithmetic on numbers with about `r·log B` bits. The paper quotes `O(r² √n m log n)` operations for the Gabow–Tarjan scaling version.        |
| Michail 2007, "Reducing rank-maximal to maximum weight matching" | removes the huge numbers, so about `O(r√n m log n)` (Wikipedia gives `O(m·min(n+C, C·n))` with the √ lost in extraction, so check the paper) |
| This algorithm                                                   | `O(min(n + C, C√n) · m)`                                                                                                                     |

For the notebook's data (18 people × 124 items, complete lists, `m = 2232`, `r = 124`) the weights `18^(123−i)` have about 155 decimal digits. The combinatorial version is about 124 phases of `O(m)`-ish work, which is milliseconds.

## 6. Capacities: item copies and person quotas

**Paper's statement** (Irving et al., conclusions): posts with capacity `c(p)` are handled by making `c(p)` copies, each adjacent to the same neighbours with the same ranks, and running the algorithm on the result. This is exactly correct. A matching in the expanded graph corresponds one-to-one to an assignment respecting capacities, and signatures are equal, because each copy edge has the original edge's rank.

The same trick works for people with quota `q(a)`: make `q(a)` copies of person `a`, each with the same list.

**Cost of duplication.** Edges multiply: each original edge becomes `c(a)·c(p)` edges. Vertex count multiplies too. For snapsort, with person quota 1 and a few copies per item, this is negligible. With quotas of several items per person it grows by that factor, still small.

**Direct methods.**

- Mehlhorn and Michail's "Network problems with non-polynomial weights" handles capacities through flow, in `O(C n m log(n²/m) log n)` per Wikipedia.
- Paluch, "Capacitated Rank-Maximal Matchings" (CIAC 2013, LNCS 7878) gives a combinatorial algorithm that extends the Gallai–Edmonds decomposition to the capacitated setting. Wikipedia quotes `O(m·min(B, C√B))` (the √ was lost in extraction, so unverified), where `B` is the smaller of the total person quotas and the total item quotas. That avoids the blow-up in the number of edges: the running time is in the original `m`, not the copied one.
- **I could not read this paper**, so I can't give its algorithm. Since the duplication method is exactly correct and fast enough, I'd start with duplication and only look for the direct method if the instance sizes grow.

**A modelling catch that duplication does not solve: the same person receiving two copies of the same item.** With person copies `A1, A2` and item copies `x1, x2`, the matching `A1–x1, A2–x2` is valid in the expanded graph. So one person can get both copies. Choices:

1. Accept it. Possibly fine for a Lego draft, since people may want two of a set.
2. Forbid it. That is a b-matching with edge capacity 1, which plain duplication does not model. I did not verify that Paluch's formulation forbids it; Wikipedia mentions "multi-edge matchings" which suggests it may be allowed.
3. Penalise it, as the notebook does (see section 9): rank the second and later copies below every first copy, which encodes "second copy of the same set is worth less". This is a modelling decision about preferences, not a property of RM.

**Fairness catch for person quotas in one global RM.** Global RM with person quota `q` is lexicographic over _all_ the pairs. It can be very uneven across people.

- Example: two people with identical strict lists `w > x > y > z`, quota 2 each. Every perfect matching has signature `(1,1,1,1)`, so the matching "A gets w, x; B gets y, z" is rank-maximal, exactly as good as "A gets w, y; B gets x, z".
- So when equal counts and balance matter, the "rounds" approach below is better, or add a secondary criterion (section 10).

## 7. Several items per person: options (brief)

1. **Rounds of RM (what the notebook does).** Run RM with quota 1, remove the allocated items, repeat. Every person gets within one item of the others. Cost: the result is not globally rank-maximal. Round 1 is optimal for first picks, but a person who got a bad deal in round 1 gets no compensation in round 2.
   - With `|P|` not divisible by `|A|`, the last round matches only some people, and RM picks the best set by rank, not the fairest. Worth deciding explicitly (random, or whoever did worst so far).
2. **Global capacitated RM** (section 6). Optimal in the lexicographic sense. Can be lopsided. Needs a rule for the number of items per person (a quota, or equal-ish).
3. **Serpentine or snake draft / round-robin with a random order** (the notebook's `RoundRobin`). Simple and easy to explain, so a good baseline and a possible fallback, but strictly dominated by RM in signature order for one round.
4. No literature was reviewed beyond this. Wikipedia lists _fair matching_ and _maximum-cardinality RM_ as variants. Both are solved by max-weight reductions. The paper says the combinatorial algorithm is not known to extend to them.

## 8. Worked examples (usable as unit tests)

Notation: ranks are 1-based, `rank(person, item)`. "Signature" is `(x_1, …, x_r)`. Where the RM matching is not unique, test the **signature** and validity, or accept any listed matching.

**Example 1 (Wikipedia).** People A, B, C. Items x, y, z. A: x>y>z. B: x>y>z. C: y>x>z.

- Edges: A(x1,y2,z3), B(x1,y2,z3), C(y1,x2,z3).
- Expected signature `(2,0,1)`.
- RM matchings: `{A–x, B–z, C–y}` and `{A–z, B–x, C–y}`. Nothing else is RM; for instance `{A–x, B–y, C–z}` has signature `(1,1,1)`.

**Example 2 (ties).** a1: {p1, p2} tied at rank 1, p3 at rank 2. a2: p1 at rank 1. a3: p1 at rank 1.

- Expected signature `(2,0)`: a1 gets p2, and one of a2 and a3 gets p1, the other is unmatched.
- Two RM matchings (a2 or a3 takes p1). Both are valid. Any code that returns three matched people is wrong, since a3's only listed item is p1.

**Example 3 (the greedy trap, vertices in U).** a1: p1 rank 1, p2 rank 2. a2: p2 rank 1, p3 rank 2. a3: p2 rank 2, p3 rank 2.

- Expected signature `(2,1)`, unique matching `{a1–p1, a2–p2, a3–p3}`.
- Trace: `M_1 = {a1–p1, a2–p2}`. Free vertices: a3 and p3 (they have no rank-1 edges, so they are isolated in G'_1). Nothing is reachable from them, so `a1, a2, p1, p2` are all U. All rank-2 edges touching them are deleted: `(a1,p2)`, `(a2,p3)`, `(a3,p2)`. Only `(a3,p3)` remains, and it is added.
- Without the deletion, `{a1–p1, a2–p3, a3–p2}` has signature `(1,2)`, which is also a maximum matching of the full graph. A "just maximise cardinality at the end" implementation returns that one, and fails the test.

**Example 4 (an O vertex and a U vertex).** a1: p1 rank 1, p2 rank 1, p3 rank 2. a2: p1 rank 1. a3: p1 rank 1.

- Expected signature `(2,0)`. RM matchings: `{a1–p2, a2–p1}` and `{a1–p2, a3–p1}`. p3 stays unmatched.
- Rank-1 graph: p1 is adjacent to a1, a2, a3; p2 only to a1; p3 is isolated. A maximum matching has size 2 and must use `a1–p2` plus one of a2, a3 on p1 (`a1–p1` alone blocks both others, size 1).
- Take `M_1 = {a1–p2, a2–p1}`. Free: a3 and p3. Search: a3 (E) → p1 (O) → its mate a2 (E). So E = {a3, a2, p3}, O = {p1}, U = {a1, p2}.
- Deletions: the rank-1 edge `a1–p1` is an OU edge, so it is deleted. The rank-2 edge `a1–p3` touches U, so it is never added. Nothing is left to augment, so the result is `M_1`.
- Starting from `{a1–p2, a3–p1}` instead must give the same E/O/U sets (with a2 and a3 swapped inside E, so the sets are identical). Use this as the partition-independence test.

**Example 5 (RM is not maximum cardinality).** a1: p1 rank 1, p2 rank 2. a2: p1 rank 2.

- Expected signature `(1,0)`, matching `{a1–p1}` only. Size 1, even though the maximum matching has size 2 (`a1–p2, a2–p1`, signature `(0,2)`).
- A test that asserts "every person gets an item" fails here. That is correct behaviour for partial lists. With complete lists it cannot happen (section 1).

**Example 6 (capacity by copies).** People A, B, C all rank x > y. Item x has 2 copies, item y has 1.

- Expand to x#1, x#2, y with the same ranks.
- Expected signature `(2,1)`. Three RM matchings (any two of the three people get x). The copy labels do not matter. After the run, group by original item.

**Example 7 (person quota, shows the lopsidedness).** Two people with identical lists `w > x > y > z`, each quota 2. Expand each person into two copies.

- Expected signature `(1,1,1,1)`. Any perfect matching is RM, including "A gets w and x, B gets y and z". If the app wants balance, it must add a rule on top. Do not assert a particular split.

**Regression data from the notebook** (`ranks.json`, `matching.json`; real people's rankings, so not kept in this repository): 18 people, 124 items (items with several copies already expanded into `_duplicate_N` columns), each person has a strict order (ranks 0 to 123). `matching.json` is 7 rounds (index = round), 18 items per round except 16 in round 7. The per-round signatures of that output, counting each person's rank (1-based) of the item they got:

| Round | People matched | Signature (rank: count)                                                                |
| ----- | -------------- | -------------------------------------------------------------------------------------- |
| 1     | 18             | 1:8, 2:4, 3:3, 4:2, 5:1                                                                |
| 2     | 18             | 2:1, 3:2, 4:3, 5:3, 6:1, 7:1, 8:1, 9:2, 12:1, 14:1, 15:1, 16:1                         |
| 3     | 18             | 4:2, 5:1, 9:1, 11:1, 13:2, 14:1, 15:1, 16:2, 17:1, 22:1, 23:1, 26:1, 28:1, 94:1, 116:1 |
| 4     | 18             | 12, 19, 22, 27, 31, 33, 37, 47, 61, 65, 73, 83, 84, 96, 104, 107, 117, 123 (1 each)    |
| 5     | 18             | 61:8, 62:3, 68, 83, 88, 94, 99, 109, 111 (1 each)                                      |
| 6     | 18             | 76:7, 77, 78, 89, 93:2, 97, 105:2, 108, 120, 122                                       |
| 7     | 16             | 89:4, 90, 102:4, 103, 105, 115, 117, 119, 121, 123                                     |

Rank numbers here are positions in each person's full order across the whole list (so duplicate copies appear around ranks 60 to 120). A TypeScript round-by-round implementation, rounds run in the notebook's way (section 9), should reproduce **these signatures per round**. It need not reproduce the matching, since RM matchings are not unique. I computed this table from the JSON files, not from running the notebook.

## 9. Notes on the notebook

The notebook isn't in this repository. Useful pieces, and traps:

- **`Profile.compute_profile`**: counts, for each rank position j, how many people got their j-th choice. This is the signature. Keep it as the test oracle. `Profile.compare_profiles` is the lexicographic compare (first differing coordinate decides).
- **`RoundRobin`** (random lottery order, each person takes their best remaining item): a good **baseline**. Property-test "RM signature ≥ RoundRobin signature in `≺`, always" over random instances. The notebook's `Test.compare_algorithms` already does this, averaging `-1/0/1` and printing any counter-example as a bug.
- **`RankMaximalAllocation`**: the weight reduction, with weights `n^(m−rank)` as bigints (Python object arrays) through a copied `linear_sum_assignment`. This is the **second oracle**. For a base use `min(|A|,|P|)+1`, not `n`. The strict inequality needs the base to exceed the largest possible matching size, and Irving's `n^(m-i)` is borderline when `n` equals that size.
- **`MatchingGenerator`**: the multi-item scheme. Run RM, give each person one item, remove those items, rerun. Missing items default to rank `m`.
- **`PreferenceSheetParser.generate_ranks`**: three modelling choices worth knowing about.
  1. Duplicates of a set are ranked after every non-duplicate (`minimum_rank*duplicate + rank`), so a second copy for the same person is deprioritised. This is the "penalise" option of section 6.
  2. Blank preferences are filled with a minimum rank, and `normalize_rank_dict` then turns ranks into positions via double `argsort`. **Ties are broken arbitrarily by the sort**, so true ties never reach the matching code. If snapsort keeps real ties, pass them through as ties.
  3. The result is a strict order per person, so the notebook's data has no ties. It could not test tie handling.

## 10. Non-uniqueness and tie-breaking for a user-facing app

RM matchings are usually non-unique (examples 1, 2, 4, 6, 7). Since all of them are equally optimal in the model, the app needs a policy, since users will notice "why did they get that one".

1. **Determinism.** The result depends on vertex and edge order in the search. Fix the order (for example people sorted by id, items by id) or use a seeded shuffle, and store the seed with the result so a round can be reproduced.
2. **Fairness across equal options: random, with a stated rule.** Shuffle the person order and item order with a seed before running the algorithm. This is **not** uniform over RM matchings (sampling those uniformly is harder; the switching-graph paper, arXiv 1409.4977 by Ghosal, Nasre and Nimbhorkar I believe, characterises the set of RM matchings and may help, but I only saw its listing, not the text). Do not claim uniform randomness to users.
3. **Secondary objective** (an optional second pass). Among RM matchings, pick one that also helps the worst-off. Options: minimise the worst rank used (Wikipedia's _fair matching_ variant is the inverse lexicographic order), or minimise a sum-of-ranks. These need a weighted matching or a repeated-threshold search, not this algorithm. Likely overkill for the first version.
4. **Across rounds**, carry a "how well did you do so far" signal into tie-breaking, so people who got poor picks earlier win ties later. This only helps within the set of RM-equivalent choices.
5. **Explainability.** Because O and U vertices are exactly the people and items forced into the result, you can tell users "this item was always going to be allocated" versus "this was a tie and decided by the seed".

## 11. Testing plan

1. **Oracle: brute force** for tiny sizes (≤ 5 people × ≤ 5 items): enumerate all partial matchings, take the max signature, compare to the algorithm's signature. This is what I used.
2. **Oracle: max-weight matching** with weights `B^(r−i)`, `B = min(|A|,|P|)+1`, using `BigInt`. Any max-weight bipartite matching solver (Hungarian or a simple min-cost-flow) will do; compare signatures, not matchings. Sizes up to about 20 × 30 are fine.
3. **Random instance generators**:
   - strict full orders (the common case);
   - full orders with ties (random tie groups);
   - partial lists;
   - rectangular, both `|A| > |P|` and `|A| < |P|`;
   - with item copies.
4. **Invariants** to assert on every output: a valid matching (no vertex twice, every edge exists, capacities respected); the signature equals the oracle; with complete lists, size `= min(|A|,|P|)`; the E/O/U sets are identical when you start from different maximum matchings; and RM signature ≥ RoundRobin signature for random lotteries.
5. **The fixed examples** in section 8, and the notebook's per-round signatures.
6. **Input edge cases**: a person with an empty list, an item nobody ranked, one person, one item, all ties (rank 1 everywhere, which reduces to maximum matching), `r = 1`.

## 12. References

- Wikipedia, "Rank-maximal allocation": https://en.wikipedia.org/wiki/Rank-maximal_allocation (read through a fetch tool that summarises, so figures such as complexities may have lost symbols).
- Irving, Kavitha, Mehlhorn, Michail, Paluch, "Rank-Maximal Matchings", ACM Transactions on Algorithms 2(4), 2006, 602 to 610. DOI https://doi.org/10.1145/1198513.1198520. Free PDF (journal-version manuscript, 10 pages; **read in full**): https://d-michail.github.io/assets/papers/RankMaximalMatchings-journal.pdf. DBLP: https://dblp.org/rec/journals/talg/IrvingKMMP06. A shorter version appeared at SODA 2004 (not read).
- Irving, "Greedy Matchings", University of Glasgow technical report TR-2003-136, 2003. No URL found. The notebook cites a CiteSeerX copy: https://citeseerx.ist.psu.edu/viewdoc/download?doi=10.1.1.119.1747&rep=rep1&type=pdf (not opened).
- Michail, "Reducing rank-maximal to maximum weight matching", Theoretical Computer Science 389(1), 2007, 125 to 132: https://doi.org/10.1016/j.tcs.2007.08.004 (not read).
- Mehlhorn and Michail, "Network Problems with Non-Polynomial Weights and Applications": https://pure.mpg.de/rest/items/item_2344037/component/file_2344036/content (not read; cited by Wikipedia for the capacitated case).
- Paluch, "Capacitated Rank-Maximal Matchings", CIAC 2013, LNCS 7878, 324 to 335: https://doi.org/10.1007/978-3-642-38233-8_27 (paywalled, abstract only).
- Ghosal, Nasre, Nimbhorkar (authors from memory, not checked), "Rank-Maximal Matchings: Structure and Algorithms" (switching graph characterisation), arXiv: https://arxiv.org/abs/1409.4977 (only the listing seen).
- Hopcroft and Karp, "An n^{5/2} algorithm for maximum matchings in bipartite graphs", SIAM J. Computing 2, 1973, 225 to 231.
- Background for the E/O/U labelling: Gallai–Edmonds and Dulmage–Mendelsohn decompositions (Wikipedia pages exist; not opened). The paper gives its own proof of the facts used (Lemma 1).
