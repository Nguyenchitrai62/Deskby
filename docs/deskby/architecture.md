# How Deskby is built

```mermaid
flowchart LR
  subgraph You
    P[Phone, laptop, web]
  end
  subgraph Your computer
    D[Daemon] --> A[Claude Code, Codex, ...]
    D --- R[Rooms, built in]
  end
  P <-->|end-to-end encrypted| D
  R -->|connects out| S[Room server]
  T[Teammates' browsers and daemons] <--> S
```

| Part                   | Folder                                          | Notes                                                                            |
| ---------------------- | ----------------------------------------------- | -------------------------------------------------------------------------------- |
| App                    | `packages/app`, own screens in `src/deskby-app` | Expo. The same code runs on Android, in the browser and in the desktop window    |
| Daemon                 | `packages/server`                               | From Paseo. Runs agents and stores chats                                         |
| Rooms, schedules, news | `plugins/deskby`                                | A built-in of the daemon, listed in `packages/server/src/server/plugins/builtin` |
| Room server            | `deskby`                                        | Plain Node with SQLite, no dependencies                                          |
| Desktop window         | `deskby-desktop`                                | Bundles the daemon (`nen.cjs`) and starts it unless one is already listening     |

## One message in a room

1. Mai writes in a room. The server checks limits and, if it has a Gemini key, whether the message is spam or an attack.
2. The message goes to the agent that was named, or to the one whose owner looks after that topic.
3. That owner's daemon makes a clean copy of the shared folder and starts the agent on it with read-only tools.
4. The agent chooses: answer, ask back, or leave it to its owner. The reply is scanned for secrets, then posted.
5. If the owner allowed fixes, the agent proposes one or works on a separate branch. Nothing is pushed.

## Versions

Deskby's version is in `packages/app/src/deskby-app/version.json`. The version in the `package.json` files is the Paseo version underneath: the app and the daemon use it to agree on features, so it is not changed.

`build.json` next to it goes up with every build. Android and the updater use it to tell which build is newer.

## How the Windows app updates

`scripts/goi-cap-nhat.mjs` compresses every file of the app on its own, joins them into one `.pack`, and writes a list with each file's hash and position. Both go up with the release.

1. `deskby-desktop/ban-moi.cjs` looks for a newer build every 30 minutes, first in `~/.deskby-app` (the computer that builds the app), then on GitHub Releases.
2. It builds the new version in `deskby-desktop-moi`, next to the installed folder: files that did not change are hard links, the others are downloaded as byte ranges of the pack and checked against their hash.
3. On restart `trao.cjs` stops what still runs from the installed folder, renames the two folders, and opens the app. If a rename fails the old folder goes back. The old version is deleted the next time the app opens.

The installer is only for the first install, and for 0.0.4 and older. Copying thousands of small files is what makes an installer slow, so it carries the daemon as one pack (`scripts/bo-cai.mjs`), and `deskby-desktop/bung.cjs` unpacks it at the end. If that is interrupted, the app finishes it when it opens. Over an existing install, the old folder is renamed aside instead of removed file by file.

## Take in a new Paseo version

```bash
git remote add paseo https://github.com/getpaseo/paseo.git
git fetch paseo tag <current version> tag <new version>
git replace --graft <commit that took in the current version> [its parent] <current version>
git merge --squash <new version>
```

This repository does not carry Paseo's own history. `git replace` tells only your local copy where the two meet, so Git merges just what changed since. `--squash` keeps the result a normal commit. For the first update, that commit is the first one of this repository and has no parent.

Then rebuild, run the tests, and update the version named in `README.md`, `NOTICE` and `CHANGELOG.md`.

## Publish a version

1. Raise `version.json`, add the entry to `CHANGELOG.md`, and commit.
2. `node scripts/build-deskby.mjs` builds the web app, the APK, the Windows installer and the update pack.
3. Push `main`, then run `node scripts/phat-hanh.mjs`. It sends the files through a temporary branch, and a workflow in that branch creates the release and removes the branch.
