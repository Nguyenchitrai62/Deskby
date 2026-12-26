# Contributing to Deskby

Bug reports, translations, documentation and focused fixes are all welcome. Vietnamese and English are both fine.

## Where a change belongs

Deskby is a layer on top of [Paseo](https://github.com/getpaseo/paseo).

| You want to change                                                                | Send it to                                           |
| --------------------------------------------------------------------------------- | ---------------------------------------------------- |
| Rooms, schedules, the phone layout, scenes, Vietnamese, the Deskby desktop window | Here                                                 |
| Agents, providers, terminals, pairing, the relay                                  | Paseo first. Deskby picks it up with the next update |

Keeping edits to Paseo's own files small makes those updates easy. New code goes in `packages/app/src/office-app`, `plugins/paseo-office`, `office-desktop` or `deskby`.

## Report a bug

Open an [issue](https://github.com/Nguyenchitrai62/Deskby/issues/new/choose) with the steps, what you expected, what happened, the Deskby version (Settings, About) and the device. Remove tokens, pairing links and private paths from logs and screenshots.

Security problems go through [SECURITY.md](SECURITY.md), not public issues.

## Set up

Node 24 or newer.

```bash
npm ci
npm run build:server        # the daemon, with rooms built in
npm run build:app-deps      # packages the app needs
```

Try your change without touching the Paseo or Deskby you use every day:

```bash
npm i --prefix deskby/data/lab puppeteer-core
node deskby/tools/lab/dung-web.mjs     # build the web app
node deskby/tools/lab/up.mjs           # a separate daemon, web app and room server with fake agents
node deskby/tools/lab/down.mjs
```

## Before you open a pull request

```bash
npm run typecheck
npm run lint
npm run format
npm test --prefix deskby
cd packages/app && npx vitest run --project unit src/office-app src/i18n
```

- One change per pull request, with a screenshot for anything visible.
- Every sentence a person can read needs both English and Vietnamese. The tests fail if one is missing.
- A change to what an agent may do in a room needs a test in `deskby/tests/build.test.mjs`.
- Comments may be in English or Vietnamese. Names in code are English.

## Internal names

`paseo-office`, `office-app`, `OFFICE_*` and `vn.trainc.office` are left over from the project's first name. Renaming them would make installed apps lose their data, so please leave them.

By contributing you agree that your work is licensed under the [Apache License 2.0](LICENSE).
