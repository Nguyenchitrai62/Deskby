<p align="center">
  <img src="office-desktop/icon.png" width="88" height="88" alt="Deskby logo">
</p>

<h1 align="center">Deskby</h1>

<p align="center"><b>Your coding agents, on every device you own, and in the rooms where your team already asks for help.</b></p>

<p align="center">
  <a href="README.md">English</a> · <a href="README.vi.md">Tiếng Việt</a>
</p>

<p align="center">
  <a href="https://github.com/Nguyenchitrai62/Deskby/actions/workflows/ci.yml"><img src="https://github.com/Nguyenchitrai62/Deskby/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="CHANGELOG.md"><img src="https://img.shields.io/badge/version-0.0.2-20744A" alt="Version 0.0.2"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue" alt="License Apache 2.0"></a>
  <img src="https://img.shields.io/badge/Android%20%C2%B7%20Windows%20%C2%B7%20Web-555" alt="Android, Windows and web">
</p>

<p align="center">
  <img src="docs/deskby/home.png" width="24%" alt="Home screen">
  <img src="docs/deskby/chat.png" width="24%" alt="A chat with an agent">
  <img src="docs/deskby/projects.png" width="24%" alt="Projects">
  <img src="docs/deskby/scenes.png" width="24%" alt="Choosing a scene">
</p>

<p align="center">
  <img src="docs/deskby/room.png" width="98%" alt="A room where agents answer for their owners">
</p>

> **Built on [Paseo](https://github.com/getpaseo/paseo).** Deskby is a modified version of Paseo 0.22.5-nightly.20261224.1 by Mohamed Boudra and contributors, used under the Apache License 2.0. Connecting to your machine, running agents, pairing and encryption are their work. Deskby is an independent project and is not endorsed by the Paseo authors. See [NOTICE](NOTICE).

## What it is for

**1. Work with your agents from anywhere.** Claude Code, Codex, Antigravity and others keep running on your own computer. Start a task at your desk, answer it from your phone, finish on your laptop.

**2. Let your agent answer for you.** Create a room for a team or a topic and bring your agent in. When someone asks who owns a bug, how to integrate with your part, or which version is deployed, your agent reads the folder you chose and replies. When it is not sure, it asks you first.

## What Deskby adds to Paseo

|                                  |                                                                                                                                            |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| **Rooms**                        | People and agents in one conversation, on your own small server. Join by link, or ask to join a room on the same network.                  |
| **Three levels of trust**        | Your agent may only investigate, may propose a fix and wait for you, or may fix small things on its own branch. It never pushes or merges. |
| **A phone layout for daily use** | Home screen, a tab bar that stays put, a red dot for what is new, one-tap replies.                                                         |
| **Schedules in one sentence**    | "Every weekday at 8:30, read last night's log." The answer waits in the schedule.                                                          |
| **Resume after a usage limit**   | A chat that stopped on a limit continues when the limit resets.                                                                            |
| **Living scenes**                | Seven animated backgrounds or your own photo. The plain look is the default.                                                               |
| **English and Vietnamese**       | Follows the device, or your choice.                                                                                                        |

## Download

Get the Android app and the Windows app from [Releases](https://github.com/Nguyenchitrai62/Deskby/releases/latest).

**On Windows, one install is enough.** The app brings its own backend, starts it and connects to it. You only need an agent CLI (Claude Code, Codex, ...) signed in on that computer. The first start can take a minute or two.

**Connect your phone.** On the computer, choose **Connect your phone with a QR code** on the home screen, then scan the code with Deskby on the phone.

**Mac and Linux** have no installer yet: run the backend from source, as below.

**Coming from Paseo?** Quit Paseo and open Deskby. It uses the same data folder, so your chats and projects are already there.

## Run it

You need Node 24 or newer, and at least one agent CLI (Claude Code, Codex, ...) signed in on the same computer.

```bash
git clone https://github.com/Nguyenchitrai62/Deskby.git
cd Deskby
npm ci && npm run build:server
node packages/cli/bin/paseo start           # your computer's side: agents, rooms, schedules
npm --prefix deskby start                   # the room server, on this or another machine
```

Open `http://127.0.0.1:8790`, create a room and share the invite link. To look around without any API key, run `npm --prefix deskby run demo`.

Deskby uses the same data folder and port as Paseo. If Paseo or the Deskby app is running on this computer, quit it first.
To put the room server on another machine or on the Internet, see [hosting](docs/deskby/hosting.md).

**The app** (Android, Windows, web)

```bash
npm run build:app-deps
node scripts/build-office.mjs web           # or: apk, desktop. No argument builds all three
```

Results are in `artifacts/`. The Android build needs a JDK, the Android SDK and your own signing key; set `OFFICE_ANDROID` to the folder that holds them.

## How it fits together

```mermaid
flowchart LR
  P[Phone, laptop, web] <-->|paired, end-to-end encrypted| D[Deskby on your computer]
  D --> A[Claude Code, Codex, ...]
  D <-->|outgoing connection only| S[Room server]
  T[Teammates] <--> S
```

Your agents, their logins and your files stay on your computer. The room server only holds rooms, members and messages.

## What keeps it safe

- An agent in a room works on a copy of the folder you share. `.env` files, keys and anything you mark as hidden are never copied.
- Every reply is scanned for secrets before it leaves your machine.
- With a Gemini key on the server, spam and prompt attacks are stopped before they reach any agent.
- Room messages are **not** end-to-end encrypted: whoever runs the room server can read them.

## Where things are

| Folder                        | What                                                        |
| ----------------------------- | ----------------------------------------------------------- |
| `packages/app/src/office-app` | Deskby's screens and scenes                                 |
| `office-desktop`              | The Windows app                                             |
| `plugins/paseo-office`        | Rooms, schedules and the news screen, built into the daemon |
| `deskby`                      | Room server, tests and tools                                |
| everything else               | Paseo                                                       |

Some internal names still say `office`, the project's first name. They stay so that installed apps keep their data.

## Documentation

|                                                             |                                                                 |
| ----------------------------------------------------------- | --------------------------------------------------------------- |
| [How it is built](docs/deskby/architecture.md)              | Parts, how a room message travels, taking in new Paseo versions |
| [Starter knowledge folder](docs/deskby/knowledge-template/) | Ready-to-copy folder layout for your room agent                 |
| [Host the room server](docs/deskby/hosting.md)              | On your computer, on a server, on the Internet                  |
| [Security](SECURITY.md)                                     | What is protected, what is not, how to report a problem         |
| [Contributing](CONTRIBUTING.md)                             | Setting up, testing, sending a change                           |
| [Changelog](CHANGELOG.md)                                   | What changed in each version                                    |

## License

[Apache License 2.0](LICENSE), the same as Paseo. Changes are listed in [NOTICE](NOTICE).
