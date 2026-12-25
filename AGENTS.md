# snapsort: notes for agents

- `DESIGN.md` holds every decision agreed so far. Read it before changing
  behaviour, and update it in the same change when a decision changes.
- `TODO.md` is the backlog of agreed or found work; remove an item in the
  commit that does it.
- `docs/rank-maximal-allocation.md` holds the research behind the allocation
  algorithm and its test cases.
- Node 22 (`.nvmrc`), Yarn 4. Run `yarn test:unit` and `yarn type-check`
  before calling work done.
- Write the allocation tests listed in `DESIGN.md` before the allocation code.
- Commit straight to `main` as work goes, in small commits. No branches or
  pull requests. There is no remote yet, so don't push.

## Running it locally

- `yarn setup` (install, then `yarn db:up`) once; `yarn db:up` starts Docker
  services (DynamoDB Local 8183, MinIO 9030 with console 9031, Mailpit SMTP 1046
  with inbox at http://localhost:8046), keeps `packages/backend/.env` in step
  with `.env.example`, and creates the table and buckets. `yarn db:down` stops them.
- `yarn dev` runs the backend (3183) and web (5183) together. Open
  http://localhost:5183: Vite proxies `/api` and `/img` to the backend, so it is
  one origin, like CloudFront. Magic-link emails show up in Mailpit.
- `yarn test:integration` needs the services up (`yarn db:up`); it uses its own
  table per run and the `snapsort-test` bucket. `yarn test:unit` and
  `yarn type-check` need nothing.
- `yarn synth` runs `cdk synth` (offline, no AWS access). Never deploy from here.
- Shared types and zod schemas: `packages/shared`. It holds a copy of
  `insertion.ts`; the web app still has its own until it moves to the API.
- Esbuild (used by `yarn synth`) trips over a stray `~/.pnp.cjs`; the infra
  bundler resolves imports with Node's algorithm to avoid it.
