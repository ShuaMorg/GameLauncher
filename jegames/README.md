# JEGames

Multiplayer browser games. Create a room, send the link, play together.

Live at: https://shuamorg.github.io/GameLauncher/jegames/

## How it fits together

| File | What it does |
| --- | --- |
| `index.html` | The three screens: lobby, room and game |
| `style.css` | All the styling |
| `app.js` | Lobby and rooms: names, colours, public and private rooms, invite links, picking a game |
| `firebase.js` | Connects to the JEGames Firebase Realtime Database |
| `games/swarm.js` | Sky Swarm, the co-op arcade shooter |
| `games/bannerfall/index.js` | Bannerfall, the two-player tower defence: seats, multiplayer, menus |
| `games/bannerfall/sim.js` | Bannerfall's battle rules and all its balance numbers (`RULES`, `BUILDINGS`, `UNITS`) |
| `games/bannerfall/draw.js` | Bannerfall's artwork, all painted in code |
| `games/bannerfall/bot.js` | The computer opponent for practice battles |
| `sound.js` | Sound effects, generated in code |
| `util.js` | Small shared helpers |

## How rooms work

- The public room is always there. Private rooms get a 5-character code, and the invite link is the page address with `?room=CODE` on the end.
- Anyone in a room can start a game. Everyone in the room switches to it.
- When someone closes their tab, Firebase removes them from the room automatically.

## How Bannerfall stays in sync

Both players run the same battle on their own device and only send each other their orders,
five times a second. The battle rules are deterministic, so both devices always agree. Every few
seconds they compare a fingerprint of the battle to prove it. All orders are saved, so a player
who refreshes, or someone who joins late to watch, replays them to catch up.

To rebalance the game, change the numbers in `games/bannerfall/sim.js`.

## Adding a new game

1. Create `games/yourgame.js` that exports an object with `id`, `name`, `blurb`, `icon`, `accent`, `newState()` and `start(context)`. Use `games/swarm.js` as the pattern.
2. Import it in `app.js` and add it to the `GAMES` list.
