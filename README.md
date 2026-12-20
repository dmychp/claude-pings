# Claude pings

A card in the top right corner when a Claude Code session stops. It says which session it was,
what happened, and takes you back to exactly that session when you click it.

https://github.com/user-attachments/assets/2578daf2-4cd4-4d0d-ba91-94f5125daa0b

![The card in its four states](preview.png)

| Sign | Meaning | Sound |
|---|---|---|
| green check | done | a win |
| amber ring | partly done | a small win |
| blue prompt | waiting for you | a call |
| red cross | failed | a loss |

## Sounds

Out of the box you get casino sounds: a jackpot when it worked, a sad trombone when it didn't. The joke comes from the
meme of [people in a row at slot machines](https://knowyourmeme.com/memes/old-people-playing-slots), pressing the button
all day. Approving an agent's commands [looks about the same](https://programmerhumor.io/ai-memes/approve-all-commands-vmmr).

![A long row of people at slot machines, all pressing the button again and again](slot-machines.gif)


Open `sounds/listen.html` to hear them all. They are made by code (`src/make-sounds-casino.mjs`), not recorded.

Want something else? Ask your agent, for example:

> Replace the sounds in `~/.claude/hooks/sounds` with soft wooden clicks. Keep the folders `done`, `partial`,
> `input` and `failed`.

Or drop your own `.wav`, `.mp3`, `.aiff` or `.m4a` files into those folders. Each folder plays its files in turn, and
running the installer again keeps your sounds.

## Where a click takes you

| The session runs in | You land in |
|---|---|
| Claude Desktop | that session |
| Apple Terminal | that tab |
| a VS Code or Cursor terminal | that terminal, in the right window |
| another terminal app | the app |
| a script that a Claude Desktop session started | the session that started it |
| any other script with no window | `claude --resume` in a new Terminal window; a copy if it is still running |

One-shot runs (`claude -p`) may give no ping: Claude quits right away and cancels it.

Esc closes all cards. A card leaves after a minute; the clock stops while the mouse is on it.

## Install

Needs macOS, Node and the Xcode command line tools. Liquid Glass needs macOS 26; older versions get a plain blur.

```bash
git clone https://github.com/dmychp/claude-pings.git
cd claude-pings
./install.sh
```

Then turn the pings on in `~/.claude/settings.json`. If the file is missing or empty, put this in it:

```json
{
  "hooks": {
    "Stop": [{ "hooks": [{ "type": "command", "command": "node \"$HOME/.claude/hooks/notify-done.mjs\"", "async": true }] }]
  }
}
```

If you already have settings there, add only the `hooks` part, or ask Claude to do it. Start a new session, and you get
a ping when it stops.

## How it works

Claude Code runs `hooks/notify-done.mjs` on its `Stop` hook. Haiku reads the last message and gives a
verdict with a one-line summary. Then three things start at once: the card (`src/cc-popup.swift`), a soft
light along the screen edges (`src/screen-fx.swift`) and a sound. A click runs `hooks/open-session.mjs`.

- Mute until the end of a day: `echo 2026-12-24 > ~/.claude/hooks/.mute-until`
- See what a ping would say without showing it: set `CC_NOTIFY_DRY_RUN=1`

## License

[MIT](LICENSE)
