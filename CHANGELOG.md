# Changelog

Deskby has its own version numbers. The Paseo release it is built on is written with each version, and Paseo's own history is in [CHANGELOG.paseo.md](CHANGELOG.paseo.md).

## 0.0.6 - 2026-12-29

Keep the chats you follow at the top, and agents that carry on after a restart. Installs over 0.0.5.

### Added

- On the computer, drag a chat from any project into Pinned, at the place you want it. While nothing is pinned, or when you have scrolled past Pinned, a strip at the top of the list takes it. On the phone, hold a chat and choose Pin

### Changed

- Agents that were working when the app restarts, for an update or after a crash, continue on their own. A command that was running is cut off and may run again. Turn it off in the computer's settings, under Resume agents after restart. The update from 0.0.5 to this version is the exception: 0.0.5 does not note which agents were working unless that switch was already on

### Fixed

- Words typed after a list dash with an input method, such as a Vietnamese one, no longer stay invisible until the word is finished
- "Choose project" in a new chat follows the app's language

## 0.0.5 - 2026-12-29

A clearer message box, and updates that take seconds. Installs over 0.0.4.

### Changed

- The Windows app updates in the background: it downloads only the files that changed, prepares the new version beside the current one, and switches when you restart. If the switch cannot happen, the current version stays. Going from 0.0.4 to this version still runs the installer once
- An update that is ready is also applied the next time the computer starts
- The Windows installer is much faster, for a first install and over an older version
- A new chat shows the folder it works in, instead of the words "Project directory"
- Thinking effort is a slider: drag it, tap a stop, or use the arrow keys. The model's name sits above it on the computer; click it to change the model
- The message box on the computer hides Markdown signs once a word is styled, and shows them again when the caret touches it. Lists get real bullets. The text sent is unchanged

### Fixed

- On the phone, the project, folder and options above the message box have a surface of their own, so they stay readable over a scene

## 0.0.4 - 2026-12-28

Less typing, and the small annoyances of 0.0.3 fixed. Installs over 0.0.3.

### Added

- Your agent in a room can look at the real state of things: read files on this computer, run read-only commands and use ssh on the machines you allow. The knowledge folder guides it. Only the final answer goes to the room, commands that change anything and key files are blocked, and in open rooms it still reads only the folder. Off until you turn it on under My agent
- A log of every run of your agent: who asked, each file and command with its output, and what was sent to the room, live while it works. It stays on your computer
- Choose folders by tapping, from the computer or the phone: recent projects first, then the drives. Pasting a path works too, with or without quotes
- Markdown shows its shape while you type a message on the computer: bold, code, headings, quotes, lists and code blocks. The text sent is unchanged. Shift+Enter continues a list
- Remove a chat from Deskby, for example one imported by mistake: right-click it on the computer, hold it on the phone. The original session stays and can be imported again
- Import sessions from the Antigravity app and the Antigravity IDE, not only from its command line
- The Windows and Android apps find new versions on GitHub by themselves, without a room server
- An eye button shows the password you are typing

### Changed

- Turning on your agent in a room is one tap. The knowledge folder is optional and can be chosen later
- Pasting works as copied: quoted paths when adding a project, and invite links with the text around them
- A schedule can be created for any project, without opening a chat there first
- My agent saves every change at once and shows the common choices first
- Adding a room while you are on a server only asks for the invite link
- Rooms on wide screens have a proper list beside the conversation, and the latest room opens by itself
- Joining a server explains that the room account is kept on the computer, and phones connected to it share it

### Fixed

- The phone keyboard covered the field being typed in
- Changing the language did nothing until a restart if a new version had been built on the same computer
- Menus over a scene let the text below show through, and labels on the new chat screen were hard to read
- Switches that are off no longer look like they are on
- The up and down arrows in a chat: up goes to the message above what you are reading and loads older ones when needed, a tap while the phone is still scrolling is no longer lost, and each arrow keeps its place
- In a narrow window the rooms and schedule screens left almost no space for the conversation
- The message box in rooms grew to four lines after one letter, and picking an agent from the suggestions put the cursor in the wrong place
- The first message of a new user failed with "select a model"; an installed agent is now chosen
- Limits kept showing the old percentage for minutes after they had reset
- A chat waiting for its limit to reset could lose its turn when a background task finished
- Bold, italic, strikethrough and inline code in room messages people write now render properly in both the app and the room website
- Settings → Notifications no longer shows internal plugin names under the Rooms and schedules switch
- Copy buttons in chat messages and code blocks now show clear confirmation (green check, "Copied" feedback, and touch haptics on mobile)
- Content areas over scenes and custom photos now sit on a high-contrast tinted surface so text stays readable on every theme, and floating pills/jump buttons no longer blend into scrolling text
- Antigravity session import no longer drops app and IDE sessions on Windows when `HOME` differs from `USERPROFILE` or when cold-starting multiple stores
- Windows desktop in-app updates now stop the bundled daemon cleanly and close processes inside the install folder before installing, preventing silent aborts

## 0.0.3 - 2026-12-28

Rooms now live on a server you run yourself. **Uninstall the old app before installing this version**: internal names changed, so it does not update over 0.0.2. Phones need to scan the QR code again.

### Added

- Join rooms by entering a server address and its password. No server address is built in, and everything else works without one
- Run a room server from a plain clone: copy `.env.example` to `.env`, then `docker compose up -d`
- One room account on up to five devices. A one-time code adds a device, and two accounts can be merged
- Open, approval and hidden rooms, room admins, bans, muting and deleting messages. Invite links work once, for one person
- On computers, a labelled menu at the top of the sidebar with rooms, schedules and notifications. Settings is at the bottom

### Changed

- Your agent stays out of a room until you turn it on there. In open rooms it only answers and never touches code
- Rooms are part of the app and no longer ask for permission to run
- Rooms nobody writes in are archived instead of deleted
- The app no longer mentions Paseo. Deskby is still built on it, and phones still reach your computer through Paseo's relay

### Fixed

- A chat imported from Claude stopped at the moment of the import. It now follows the original session, and opening it no longer writes to that session

## 0.0.2 - 2026-12-28

Paseo is no longer needed on Windows.

### Added

- The Windows app includes the backend, so one install is enough. It still connects to Paseo when Paseo is already running
- **Connect your phone with a QR code**, a button on the home screen of the Windows app
- The Windows app starts with Windows and is listed under Startup apps in Task Manager
- Links, code blocks and inline code in room messages people write

### Changed

- The welcome screen explains how to get Deskby on Windows, Mac and Linux instead of Paseo
- The phone chat box always shows the model instead of shrinking to one line
- Living scenes show behind chats on desktop and web
- The room website opens the latest room on wide screens when nothing is waiting for you

### Fixed

- The Windows app stayed on the welcome screen when the backend had a password or was still starting. It now signs in by itself. Other devices still need the password or an invitation
- The jump-up button covered the turn's time on phones, and text showed through the header and the side menu
- Chats finished earlier were labelled "Just finished"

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
