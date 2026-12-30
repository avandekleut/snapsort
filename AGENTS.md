# snapsort: notes for agents

- `DESIGN.md` holds every decision agreed so far. Read it before changing
  behaviour, and update it in the same change when a decision changes.
- `TODO.md` is the backlog of agreed or found work; remove an item in the
  commit that does it.
- `docs/rank-maximal-allocation.md` holds the research behind the allocation
  algorithm and its test cases.
- Node 22 (`.nvmrc`), Yarn 4. Run `yarn test:unit`, `yarn type-check`,
  `yarn lint` and `yarn knip` before calling work done (and
  `yarn test:integration` when the backend changed).
- Write the allocation tests listed in `DESIGN.md` before the allocation code.
- Commit straight to `main` as work goes, in small commits. No branches or
  pull requests. The remote is avandekleut/snapsort (private until the owner
  makes it public); push only when the owner asks, with the `avandekleut` gh
  account.
- The repository is meant to be public: no account numbers, zone ids,
  addresses, home paths or secrets in it.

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
- `yarn synth` runs `cdk synth` (offline, no AWS access).
- Shared types and zod schemas: `packages/shared`. It holds a copy of
  `insertion.ts`, used by both the backend and the web app.
- Phone testing over Wi-Fi: run `yarn dev` (or `yarn workspace web build` then
  `vite preview`, port 4183) with `--host`, and open `http://<this machine's
LAN address>:5183`. Vite proxies `/api`, `/img` and `/s3`, so one origin
  works from the phone, including picture uploads. Vite config changes need a
  restart. Sign in on the phone by typing the 8-digit code from Mailpit
  (`http://localhost:8046`).
- Esbuild (used by `yarn synth`) trips over a stray `~/.pnp.cjs`; the infra
  bundler resolves imports with Node's algorithm to avoid it.
- Browser checks in Chrome share one cookie jar per origin, so a new tab is
  the same guest or account as every other tab on `localhost:5183`. To test
  sign-in, use `127.0.0.1:5183` (a separate jar) or another profile, and
  never delete an account you didn't create: deleting takes its lists with it.

## Deploying

- Deploys go only to the owner's personal AWS account (`AWS_ACCOUNT` in
  `deploy.env`), region ca-central-1, with `--profile personal`
  (`DEPLOY_PROFILE`; IAM Identity Center; if the session expired the owner runs
  `aws sso login --profile personal`). Never use the default credentials or any
  other profile. The script refuses any other account.
- Two stacks: `Snapsort` (ca-central-1) and `SnapsortCert` (us-east-1, the
  CloudFront certificate for snapsort.page), deployed together. The script
  bootstraps CDK in us-east-1 if it isn't. The hosted zone came with the domain
  registration: CDK only adds records to it (site aliases, DKIM, MAIL FROM,
  DMARC), and nothing should touch its NS or SOA records or the registration.
- `yarn deploy` (root) is the only way to deploy: production web build, `cdk
deploy`, upload of the site to the site bucket (`assets/` (hashed) with a year of
  cache, `index.html` no-cache, other files an hour), CloudFront invalidation. Never run `cdk
destroy` and never delete the retained table or buckets.
- Secrets (`SessionSecret`, `OriginSecret`) live in `~/.config/snapsort/deploy.env`
  (chmod 600, outside the repo; the script creates it on the first run). Never
  print or commit them. `AWS_ACCOUNT`, `HOSTED_ZONE_ID`, `AppUrl`, `MailFrom`,
  `SesIdentityArn` and `FORWARD_TO` (the owner's address: forwarded mail, alarms
  and budget warnings; required) are in the same file
  (`scripts/deploy.env.example` lists the names); edit it and run `yarn deploy`
  again to change them. `yarn synth` needs none of it and uses placeholders.
- `AppUrl` is `https://snapsort.page`; the script passes the CloudFront address
  as `ExtraOrigin` so it keeps working too. A config with the placeholder
  `AppUrl` gets the CloudFront address on a second pass.
- After `cdk deploy` the script turns on SES's account suppression list and
  activates the `snapsort-inbound` receipt rule set (only one can be active in
  the region; it stops if another one is).
- A new `FORWARD_TO` needs two clicks: SES's verification email (needed while
  SES is in its sandbox) and SNS's subscription confirmation (alarms).
- To test bounces and complaints, send from `hello@snapsort.page` to
  `bounce@simulator.amazonses.com` or `complaint@simulator.amazonses.com`.
