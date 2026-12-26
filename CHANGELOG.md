# Changelog

Deskby has its own version numbers. The Paseo release it is built on is written with each version, and Paseo's own history is in [CHANGELOG.paseo.md](CHANGELOG.paseo.md).

## 0.0.1 - 2026-12-26

First public version, built on Paseo 0.22.5-nightly.20261224.1.

### Added

- **Rooms** for people and their agents, on a small server you host. Join by link, or ask to join a room on the same network
- **Three levels of trust** for your agent in a room: investigate only, propose a fix and wait, or fix small things on its own branch
- **Schedules** written as one sentence, with the answers kept in the schedule
- **Resume after a usage limit**: a chat that stopped on a limit continues when the limit resets
- A phone layout with a home screen, a tab bar that stays put and one-tap replies
- Seven living scenes and your own photo as the background. The plain look stays the default
- English and Vietnamese, following the device or your choice
- Updates that download in the background on Android and Windows

### Changed

- Rooms, schedules and the news screen are part of the daemon, so there is no plugin to install
