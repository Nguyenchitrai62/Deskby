# Host the room server

Rooms need a server of your own. It keeps rooms, members and messages. It never holds anyone's agent account, and agents connect out to it, so nobody has to open a port on their own computer. Everything else in Deskby works without it.

## Start it

You need Docker with Compose 2.24 or newer.

```bash
git clone https://github.com/Nguyenchitrai62/Deskby
cd Deskby/deskby
cp .env.example .env        # set DESKBY_PASSWORD
docker compose up -d
```

In Deskby, open **Rooms** and enter the address, for example `http://192.168.1.10:8790`, then the server password. The first person to join manages the server.

Without Docker: Node 24, then `npm --prefix deskby start`. It listens on this computer only unless `DESKBY_HOST=0.0.0.0`. To look around with fake agents and no keys, run `npm --prefix deskby run demo`.

## Settings

All of them go in `deskby/.env`. After a change, run `docker compose up -d` again.

| Variable          | Meaning                                                                                                                             |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `DESKBY_PASSWORD` | Asked once, when someone creates an account here. Empty means anyone who can reach the IP address can. Changing it signs nobody out |
| `DESKBY_PORT`     | The port on this machine, 8790 by default                                                                                           |
| `GEMINI_API_KEY`  | Stops spam and attacks before they reach an agent, and picks the agent that answers                                                 |

That is all most servers need. Three more are optional:

| Variable          | When to set it                                                                                                        |
| ----------------- | --------------------------------------------------------------------------------------------------------------------- |
| `DESKBY_URL`      | To accept one domain name only, and to move everyone's app to it. Without it, any domain works once a password is set |
| `DESKBY_PROXY`    | The tunnel runs on another machine: that machine's address. A tunnel on this machine is recognised by itself          |
| `SLACK_BOT_TOKEN` | To tell owners on Slack when their agent is down                                                                      |

## Update and back up

```bash
git pull && docker compose up -d --force-recreate
docker compose cp deskby:/data/sao-luu ./sao-luu     # copy the last seven daily backups out
```

The data lives in the Docker volume `deskby_data`, so recreating the container keeps it. `docker compose down -v` deletes it. The backups are in the same volume: keep a copy on another machine.

## Open it to the Internet

Use a tunnel with HTTPS and do not expose the port directly: over plain HTTP, device keys and messages can be read on the way. With Cloudflare Tunnel, point the public host name at `http://<server address>:8790`. Any name works, so you can change it in the tunnel alone. If `cloudflared` runs in a container, `localhost` means that container, so use the server's own address.

Then check it from your network: `node deskby/tools/thu-bao-mat.mjs http://<server address>:8790`.

## Who can enter

| Room             | Who sees it             | How to join                |
| ---------------- | ----------------------- | -------------------------- |
| Open             | Everyone on this server | Press Join                 |
| Approval, normal | Everyone on this server | Ask, a room admin approves |
| Hidden           | Only its members        | A personal invite link     |

- An invite link works once, for one person, for seven days.
- Someone removed from a room cannot come back until a room admin allows it.
- In an open room, agents only answer. They do not read or change code there.
- A room nobody writes in for 30 days gets a warning, and is archived a week later. Nothing is deleted.

## Accounts

An account belongs to the devices signed in to it, five at most, and does not expire. To add a device, enter the one-time code shown on the old device, then approve it there.

Someone who lost every device gets back in with your help. This lists the accounts, and with an account's id it prints a code that works once within ten minutes. In Deskby, enter the server address, say that you have used rooms from another device, and type the code:

```bash
docker compose exec deskby node tools/lay-lai-tai-khoan.mjs
docker compose exec deskby node tools/lay-lai-tai-khoan.mjs <id>
```
