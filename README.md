# Chore Shopping Network

A personal agent that lives on a Fly.io Sprite and sells you your own unfinished chores on late-night television.

Randy Tinsel, your host, reads the open issues in a GitHub repo you use as a to-do list. He decides which chore matters most tonight, puts it on a velvet plinth, and prices it in minutes. You order it, or you change the channel. If you send a chore back twice, the agent takes the hint and only sells you the first five minutes of it.

Built for Fly.io Hack-mas 2026.

## What the agent does

- **Reads** your chores from GitHub through a Sprites connector. The Sprite holds no GitHub token and sends no `Authorization` header.
- **Decides** the running order from age, due date, urgency, size and past returns. Every reason is shown on air under "Coming up tonight".
- **Acts** by posting a receipt on the issue when you order, and the reason when you return it.
- **Remembers** orders, returns and deliveries in a small JSON file on the Sprite, so the pitch changes with your history.
- **Notices** when you close an issue, and moves it to "Delivered".
- **Writes its own patter** if an OpenRouter connector is available. Without one, a built-in script is used. This path has not been tested against the real OpenRouter connector yet.

Visitors without the owner's PIN can play along. Guest orders stay in their browser tab and never reach GitHub.

## Writing a chore

Open an issue. Add a size as a label or in the text (`15m`, `2h`), and a due date in the body (`due: 2027-01-05`). A label such as `urgent` moves it up. Everything is optional.

## Run it

Node 20 or newer, no packages to install.

    npm start        # sample chores at http://localhost:8080
    npm test

On a Sprite:

| Variable | Meaning |
|---|---|
| `CSN_REPO` | The chores repo, as `owner/name` |
| `CSN_PIN` | Owner's PIN, at least 6 characters. Without it, nobody can place real orders |
| `CSN_STATE` | Where to keep the memory file |
| `CSN_MODEL` | OpenRouter model, optional |

A daily automation should run `curl -X POST localhost:8080/api/wake` so the lineup is fresh before you tune in.

MIT licence. Built with Claude Code.
