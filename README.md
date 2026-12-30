# snapsort

Rank a list by picking between two things at a time: **https://snapsort.page**

1. Make a list (type it, or import a spreadsheet; pictures are optional).
2. Invite people with a link or by email. No account is needed to rank.
3. Everyone picks between two items until their own ranking is in order.
4. Turn the rankings into a result:
   - **Draft:** hand out the items, so people get what they ranked highest.
   - **Pick one:** a single winner, such as a restaurant.
   - **Pick top N:** a shortlist.

<p>
  <img src="docs/images/rank-phone.png" alt="Ranking on a phone: two games, tap the one you prefer" width="250">
  <img src="docs/images/results-phone.png" alt="Draft results on a phone: the games each person was given, and which choice each one was" width="250">
</p>

![Ranking on a desktop, with the list ranked so far beside the two games](docs/images/rank-desktop.png)

## Stack

- TypeScript throughout, as a Yarn 4 workspace.
- Web: Vite, React, Tailwind, Motion, dnd-kit, TanStack Router and Query.
- Backend: Hono on AWS Lambda, DynamoDB, S3 and SES, behind CloudFront.
- Infrastructure: AWS CDK.

| Package                   | What                                      |
| ------------------------- | ----------------------------------------- |
| `packages/web`            | the app                                   |
| `packages/backend`        | the API and the mail Lambdas              |
| `packages/shared`         | types, schemas and the ranking and voting |
| `packages/allocation`     | hands out items from people's rankings    |
| `packages/infrastructure` | the CDK stacks                            |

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

## How it works

- **Ranking** is binary insertion: each answer halves where the current item
  can go, so 100 items take about 530 questions.
  [Ranking](DESIGN.md#ranking)
- **Draft** uses rank-maximal matching: as many people as possible get their
  first choice, then their second, and so on.
  [Allocation](DESIGN.md#round-mode-allocation),
  [research notes](docs/rank-maximal-allocation.md),
  [package](packages/allocation/README.md)
- **Pick one and Pick top N** use the Schulze method, which compares the items
  head to head across everyone's rankings.
  [Voting](DESIGN.md#round-mode-voting-agreed-2026-12-28)

[DESIGN.md](DESIGN.md) records every decision, and [TODO.md](TODO.md) what is
left.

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
