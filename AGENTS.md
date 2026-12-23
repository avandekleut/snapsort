# snapsort: notes for agents

- `DESIGN.md` holds every decision agreed so far. Read it before changing
  behaviour, and update it in the same change when a decision changes.
- `docs/rank-maximal-allocation.md` holds the research behind the allocation
  algorithm and its test cases.
- Node 22 (`.nvmrc`), Yarn 4. Run `yarn test:unit` and `yarn type-check`
  before calling work done.
- Write the allocation tests listed in `DESIGN.md` before the allocation code.
- Commit straight to `main` as work goes, in small commits. No branches or
  pull requests. There is no remote yet, so don't push.
