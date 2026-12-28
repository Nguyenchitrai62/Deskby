# Starter knowledge folder

Copy this folder to your computer, fill in the Markdown files, and point Deskby's **Knowledge folder** setting to it.

## Setup (3 steps)

1. Copy `docs/deskby/knowledge-template` anywhere on your computer (for example `~/my-agent-knowledge`).
2. Edit `AGENTS.md`, `profile.md`, `systems.md`, and `faq.md` with your own systems, contacts, and rules.
3. In Deskby, open **Rooms → My agent**:
   - Set **Knowledge folder** to your copied folder.
   - Add `private` to **Hide from rooms** so your personal notes are never copied to the agent workspace.
   - Turn **My agent** on.

## What goes where

| File / folder | Purpose                                                          | Visible to room agent?                     |
| ------------- | ---------------------------------------------------------------- | ------------------------------------------ |
| `AGENTS.md`   | Rules for how your agent answers, asks back, or escalates to you | Yes                                        |
| `profile.md`  | Your role, areas you own, how teammates reach you                | Yes                                        |
| `systems.md`  | Services, repositories, environments, and who owns what          | Yes                                        |
| `faq.md`      | Common questions, integration notes, known issues                | Yes                                        |
| `private/`    | Personal notes, drafts, sensitive context                        | No (list `private` in **Hide from rooms**) |

Never put passwords, API keys, or `.env` files in your knowledge folder. Deskby strips `.env`, key files, and matched secrets automatically, and keeping them out in the first place is safer.
