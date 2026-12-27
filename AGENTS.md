# zipcodekit-elasticsearch-connector

The Elasticsearch connector of Zipcode Kit, published to npm as `@zipcodekit/elasticsearch`. The core is
https://github.com/BlueRival/zipcodekit, and its rules for pull requests hold here too.

## What is where

| Path                        | What it holds                                                                   |
| --------------------------- | ------------------------------------------------------------------------------- |
| `src/index.ts`              | `connect`, for apps. It imports nothing of zipcodekit                           |
| `src/connector.ts`          | `connect`, for the command of zipcodekit: the `Connector` interface of the core |
| `src/source.ts`             | What the shared client asks of the database                                     |
| `src/shared`, `test/shared` | The client and its tests, the same for every database: a copy, not committed    |
| `src/layout.ts`             | The indexes, their mappings, and how a record becomes a document                |
| `src/structure.ts`          | What is in the database, and what is missing                                    |
| `src/load.ts`               | One load: new indexes first, then all aliases move to them in one step          |
| `src/lock.ts`               | One load at a time: a lock that runs out when the load that holds it was killed |
| `src/database.ts`           | The requests to the server, and what the errors of Elasticsearch mean           |
| `test/contract`             | The test kit of the core and more tests, on a real Elasticsearch in a container |
| `test/real`                 | A run of the packed package                                                     |

## Rules

- A change of the documents or the mappings raises `LAYOUT` in `src/layout.ts`.
- The queries in `README.md` are run by the tests. Keep the four in their order.
- A test of the client goes into the shared client repository, https://github.com/BlueRival/zipcodekit-client, unless no
  other database has what it tests. What the shared tests need to know of this database is in
  `test/contract/client-target.ts`.
- The major and minor version are those of the core and of the shared client: `test/release/versions.test.mts`.
- The shared client is https://github.com/BlueRival/zipcodekit-client, at the commit that `package.json` names.
  `npm run shared` copies it here. Never edit the copy: change it there, then name the new commit in every
  `@zipcodekit/<database>` package.
- What the client imports never imports `zipcodekit`, except its types. `test/real/run-app.mjs` checks it.
- Needs Docker for the tests. `ZIPCODEKIT_TEST_URL` names a running server in its place; the tests delete its data.

## Pull requests

- An AI agent directed by an owner or a release manager approves its own finished work and internal work with the label
  `release`, without asking anyone. It never approves, labels or merges a pull request from the public: that waits for an
  owner.
- Nobody bypasses a test. Only an owner approves skipping one, case by case.

## Checks

`npm run format:check`, `npm run lint`, `npm run typecheck`, `npm run typecheck:package`, `npm test`,
`npm run test:real`.

## Read when

| Read                     | When                         |
| ------------------------ | ---------------------------- |
| `.agents/change-code.md` | Changing code                |
| `.agents/fix-bug.md`     | Fixing a bug                 |
| `.agents/release.md`     | Making or checking a release |
