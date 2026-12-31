<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/wordmark-dark.png">
    <img src="docs/screenshots/wordmark-light.png" alt="snapsort" width="260">
  </picture>
</h1>

<p align="center">
  Rank a list by picking between two things at a time, alone or as a group.<br>
  <a href="https://snapsort.page"><strong>snapsort.page</strong></a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/items-dark.webp">
    <img src="docs/screenshots/items.webp" alt="The Items tab of a list of fruit, each with a picture" width="260">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/compare-dark.webp">
    <img src="docs/screenshots/compare.webp" alt="Ranking by tapping the preferred of two items: the next pair appears and the progress moves" width="260">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/results-dark.webp">
    <img src="docs/screenshots/results.webp" alt="Draft results: who got which item, and which choice it was for them" width="260">
  </picture>
</p>

## What it does

1. Make a list: type it, paste it or import a spreadsheet. Pictures are optional.
2. Invite people with a link or by email. By default they can rank without an
   account; the list owner confirms an email address before sharing.
3. Everyone picks between two items until their own ranking is in order.
4. Turn the rankings into a result:
   - **Draft:** hand out the items among people, by rank-maximal allocation.
   - **Pick one:** a single winner, by the Schulze method.
   - **Pick top N:** a shortlist, by the same method.

## Engineering

**Ranking and results**

- **Binary insertion.** Each answer halves the range where the current item can
  go, so 100 items take about 530 questions. The sort state is plain data: it is
  saved after answers, resumes on another device, takes new items without
  starting over, and supports undo.
  ([insertion.ts](packages/shared/src/insertion.ts))
- **Rank-maximal allocation.** As many people as possible get their first
  choice, then their second, and so on, one item per person per round (Irving et
  al., 2006). Ties go to whoever has done worst so far, then to a seeded draw, so
  a run can be reproduced. It is a dependency-free package, checked on random
  instances against brute force and a Hungarian-algorithm oracle.
  ([package](packages/allocation/README.md),
  [research notes](docs/rank-maximal-allocation.md))
- **Schulze voting.** A Condorcet method over every pair of items. A half-finished
  ranking still counts for the pairs it has decided.
  ([schulze.ts](packages/shared/src/schulze.ts))

**Application**

- **Serverless on AWS**, defined in CDK: one CloudFront distribution in front of
  an S3 site, an image bucket and a Hono API on Lambda (Function URL), so the
  browser sees a single origin. SES sends and receives the mail.
- **DynamoDB single-table design.** Conditional writes and transactions guard
  the invariants, and ranking saves carry a version so a second tab or device
  cannot silently overwrite the first. ([data model](DESIGN.md#data-model))
- **Images** are resized in the browser and uploaded straight to S3 with
  presigned POSTs; the API checks the file type before attaching one.
- **No passwords, and no account until needed.** A guest user is created by the
  first write that needs one, never by a page view. Signing in is a single-use
  magic link tied to the browser that asked for it, or an 8-digit code, and the
  guest's lists move to the account. ([accounts](DESIGN.md#accounts))
- **Types end to end.** TypeScript throughout, zod schemas shared by client and
  server, and a typed API client from the Hono app.

**Testing**

- Unit tests (Vitest) for the ranking, voting and allocation logic, the web
  app's state handling and the CDK stacks.
- Integration tests run the API against DynamoDB Local, MinIO and Mailpit.

[DESIGN.md](DESIGN.md) records the decisions behind all of this, and
[TODO.md](TODO.md) what is left.

## Running it locally

Needs Node 22, Yarn 4 (through Corepack) and Docker.

```sh
yarn setup   # install, then start DynamoDB Local, MinIO and Mailpit
yarn dev     # API on 3183, web on 5183
```

Open http://localhost:5183. Sign-in emails arrive in Mailpit at
http://localhost:8046.

```sh
yarn test:unit
yarn test:integration   # needs the services from `yarn setup` or `yarn db:up`
yarn type-check && yarn lint && yarn knip
```

## Repository layout

A Yarn workspace.

| Package                   | What                                                                   |
| ------------------------- | ---------------------------------------------------------------------- |
| `packages/web`            | the app: Vite, React, Tailwind, Motion, dnd-kit, TanStack Router/Query |
| `packages/backend`        | the API and the mail Lambdas                                           |
| `packages/shared`         | types, schemas, ranking and voting                                     |
| `packages/allocation`     | hands out items from people's rankings                                 |
| `packages/infrastructure` | the CDK stacks                                                         |

## Deploying

`yarn deploy` ([scripts/deploy.sh](scripts/deploy.sh)) builds the web app,
deploys the CDK stacks to one AWS account and uploads the site. Its settings are
in `~/.config/snapsort/deploy.env`, outside the repository:
[scripts/deploy.env.example](scripts/deploy.env.example) lists them. `yarn
synth` needs none of them and no AWS access.

The domain (`snapsort.page`) is written into
`packages/infrastructure/bin/app.ts`; change it to deploy your own copy.

## License

[MIT](LICENSE)
