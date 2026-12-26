# Security

## Report a vulnerability

Please **do not open a public issue**. Use [Report a vulnerability](https://github.com/Nguyenchitrai62/Deskby/security/advisories/new) so the report stays private until there is a fix.

Say what an attacker could do, how to reproduce it, and which version you used. You will get a first answer within a week.

If the problem is also in Paseo itself, tell the Paseo maintainers as well: Deskby is built on their code.

## Supported versions

Only the latest release gets security fixes.

## What Deskby protects, and what it does not

| Part                             | Protection                                                                                                                                                                   | Limits                                                                              |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Phone or laptop to your computer | End-to-end encrypted by Paseo's relay protocol                                                                                                                               | Anyone holding a pairing link can connect. Treat it like a password                 |
| Your agent in a room             | Works on a copy of the folder you share. `.env` files, keys and anything you mark as hidden are never copied. Replies are scanned for secrets before they leave your machine | It cannot recognize private facts written in plain words. Hide those files yourself |
| Code changes from a room         | Off by default. When on, limited to a separate branch, 5 files and 150 lines, and never pushed or merged                                                                     | You still have to review the branch                                                 |
| Room server                      | Rate limits, hashed keys, join approval, strict host names, read-only container                                                                                              | Messages are **not** end-to-end encrypted: whoever runs the server can read them    |
| Prompt attacks in rooms          | With a Gemini key on the server, checked before they reach an agent                                                                                                          | Without a key, only the fixed limits above apply                                    |
| Windows installer                | Updates are checked against a SHA-256 published by your room server                                                                                                          | The installer is not code-signed yet                                                |

More detail: [hosting the room server](docs/deskby/hosting.md) and [how Paseo connects devices](docs/paseo-security.md).
