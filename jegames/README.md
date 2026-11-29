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
| `games/colour/index.js` | Colour Together: tools, palette, zoom, sharing strokes live and saving them |
| `games/colour/painter.js` | The colour layer and "stay inside the lines" |
| `games/colour/pictures/` | The colouring pictures: `art.png` (the lines) and `walls.png` (the outline map) |
| `sound.js` | Sound effects, generated in code |
| `util.js` | Small shared helpers |

## How rooms work

- A room is a lobby. Several games can run in it at once, and the room shows who is in each one.
  Everyone picks which game to join, and "Back to lobby" brings just you back out while everyone
  else carries on. Nobody can end a game on anyone else.
- A game that nobody is playing starts afresh when someone opens it. The colouring is kept for good.
- The public room is always there. Private rooms get a 5-character code, and the invite link is the
  page address with `?room=CODE` on the end. Adding `&play=colour` (or another game's id) takes
  people straight into that game.
- When someone closes their tab, Firebase removes them from the room automatically.

Database layout, under `rooms/<CODE>`: `members/<id>` (with `in` saying which game they're in),
`games/<game>` (each game's own state), `colour` (the saved colouring) and `best` (high scores).

## How Bannerfall stays in sync

Both players run the same battle on their own device and only send each other their orders,
five times a second. The battle rules are deterministic, so both devices always agree. Every few
seconds they compare a fingerprint of the battle to prove it. All orders are saved, so a player
who refreshes, or someone who joins late to watch, replays them to catch up.

To rebalance the game, change the numbers in `games/bannerfall/sim.js`.

## How Colour Together saves the picture

Each stroke is saved in small pieces as it's drawn, under `rooms/<CODE>/colour/<picture>/strokes`,
so others see it appear straight away and it's all still there next time. A new room starts with a
fresh copy of the picture; the public room keeps one shared copy. Private rooms that hold a picture
in progress are kept when everyone leaves, so you can come back to them with the same code.

To add a picture, put its line art in `games/colour/pictures/<name>/` and add it to `PICTURES`
in `games/colour/index.js`.

## Publishing an update

Change `JEGAMES_VERSION` in `index.html` whenever you update any code or styling. Browsers then
fetch all the new files together, rather than mixing new files with old copies they saved earlier.
If you add a new `.js` file, add it to the list of files next to `JEGAMES_VERSION` too.

## Adding a new game

1. Create `games/yourgame.js` that exports an object with `id`, `name`, `blurb`, `icon`, `accent`, `newState()` and `start(context)`. Use `games/swarm.js` as the pattern.
2. Import it in `app.js` and add it to the `GAMES` list.
