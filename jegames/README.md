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
| `games/starfront/index.js` | Starfront, the 3D space battle: sides, flying, shooting, building, controls and multiplayer |
| `games/starfront/world.js` | Starfront's solar system and all its numbers: ships, enemy craft, towers, waves, credits |
| `games/starfront/host.js` | The computer's side of Starfront: enemy craft, towers, planet guns and waves |
| `games/starfront/render.js` | Starfront's 3D view and heads-up display, drawn with plain shapes |
| `games/notefall/index.js` | Notefall, the music game: song list, parts, timing, scoring, drawing and playing together |
| `games/notefall/songs.js` | Notefall's songs, written out as notes, and how notes are given lanes |
| `games/notefall/audio.js` | Notefall's instruments, synthesised in the browser |
| `admin.html`, `admin.js` | The admin page: who has played which games, and for how long (not linked from the site) |
| `games/homelife/index.js` | Home Life, the family game: the house view, menus, the side panel, saving and sharing the household |
| `games/homelife/sim.js` | Home Life's household: needs, everything people can do, and what they choose to do for themselves |
| `games/homelife/house.js` | Home Life's house: where people can walk, where things are done, and what you can click |
| `games/homelife/store.js` | Saving Home Life's household to the room, and reading it back safely |
| `games/homelife/art/` | Home Life's pictures (the house, the family, Grandma and Matt, their faces, walking frames, and poses for eating, sitting and sleeping) and voices (Josh, Hayley, Edwyn, Sally and Matt) |
| `games/officelife/` | Office Life, Josh at work: the same four files as Home Life, for the office, plus its `art/` (the office, Josh walking and at his desk, his hum and cough) |
| `games/colour/index.js` | Colour Together: tools, palette, zoom, sharing strokes live and saving them |
| `games/colour/painter.js` | The colour layer and "stay inside the lines" |
| `games/colour/pictures/` | The colouring pictures: `art.png` (the lines) and `walls.png` (the outline map) |
| `voice.js` | Voice chat: an open call for everyone in a room who joins it |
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

## How Starfront works

Everyone flies their own ship and shares its position about ten times a second. One player's
device, the host, runs the computer's side of the battle: enemy craft, towers, planet guns and
waves. It shares a snapshot five times a second, and if the host leaves, the next player carries on
from the last snapshot. Each player checks their own shots against what they can see and reports
the hits; each player also checks the computer's shots against their own ship.

Defenders (System Defence) earn credits for kills and build towers that orbit with a planet.
Attackers (the Marauders) can't build, but spend credits calling in reinforcements through the gate.
Credits are kept per player, so you keep them if you leave the battle and come back to the same side.

To rebalance the game, change the numbers in `games/starfront/world.js`. To test a whole battle
without a browser, run the simulation in `host.js` on its own (it has no screen or database code).

Starfront sends more data than the other games. On Firebase's free plan (10 GB of downloads a
month) that's still dozens of hours of play with a few people, but it's the game to watch if you
ever get a usage warning.

## How Notefall works

Notes fall down four lanes, and each one only sounds if you hit it as it reaches the line. Every
song has two parts (a melody and a bass line, or the two voices of a round). One or two people take
a part each; the computer plays any part nobody takes, and anyone else in the game can listen.

The song starts at the same moment on every device, using Firebase's shared clock. Each player
judges their own taps and saves each result (`games/notefall/res`). Everyone hears the other part
on time while its player is hitting their notes; if that player keeps missing, their part drops out.

All the songs are out of copyright; the second parts are arranged for this game. To add a song,
write it out in `games/notefall/songs.js` (the format is explained at the top of the file).

## Who's been playing (admin page)

Each time someone goes into a game, the lobby writes a record to `visits/<key>` in the database:
their name, the room, the game, when they started, a check-in every minute (`last`), and when they
left (`end`, written by the server if the page is simply closed). Nothing on the players' pages
shows these or links to them.

`admin.html` shows them: who's playing now, time by person and by game, and recent visits, for
today, the last 7 or 30 days, or all time. It isn't linked from anywhere, but anyone who knows the
address can open it (and, until the database rules are locked down, read the records directly).
It has its own version number on its script tags, so bump that when changing `admin.js`.

## How Home Life works

Josh, Hayley, Edwyn and Sally the cat live in the house. Everyone in the game looks after the same
family: pick someone, then click things in the house (the fridge, the sofa, the stairs) or other
people to tell them what to do. Their needs slowly fall; left alone they look after themselves, and
Sally does whatever she likes. A day lasts about ten minutes at normal speed, and the night flies
by once everyone's asleep.

One player's device (the first one in the game) runs the household for everyone and saves it under
`rooms/<CODE>/games/homelife` as it goes. If that player leaves, the next one carries on from the
same moment. Nothing runs while nobody's home, so the family is just as you left them next time.
Private rooms with a family in them are kept when everyone leaves, like a picture in progress.

Grandma Edwina visits: look after Josh, click the front door and choose "Pick up Grandma from the
bus". Josh is out for a minute (at normal speed), comes back announcing her, and she follows him in.
Hayley and Edwyn drop what they're doing (unless they're in bed for the night) and come to say hello
while she waits in the hall; anything they'd been asked to do is picked up again afterwards.
She joins in like the rest of the family until you look after her, click the front door and choose
"Go back to check on David". Visitors are only saved under `sims/` while they're in the house
(`GUESTS` in `games/homelife/sim.js`).

Matt visits too: look after anyone in the family, click the front door and choose "Invite Matt over".
He's at the door 10 seconds later (`mattAt`, saved with the house, is when he's due), says hi as he
comes in, and Josh, Hayley and Edwyn come to say hello. While he's round, now and again (in the day)
he goes to the open floor by the treadmill and sings, dancing through the eight moves in
`art/matt-dance.webp` (the `sing` activity, which only he does).

Two elves, Jingle and Tinsel, live in the house too (they share the `elf-*` pictures). In the day
they mostly sit on the mantelpiece or the plate rack watching; they also sneak about, peek round the
living room door and dance, and get up to more at night. Look after one and tap the sink to "Flood
the house": the elf sneaks over, hops up by the sink and turns the tap on full. The water rises
(`tap` and `water`, saved with the house; `WATER` in sim.js sets how fast and deep), the nearest
grown-up wades over to turn it off (getting up if everyone's in bed), Edwyn splashes about, Sally
hides upstairs and the elves dance. Once it's off, the grown-ups mop up until the floors are dry.
The water is drawn over the floor outlines in `FLOOR` (house.js), and anyone standing in it is
tinted below the waterline.
Look after him, click the front door and choose "Go home" to send him home.

The balance numbers (how fast needs fall, what each activity is worth, how long it takes) are in
`ACTIONS` and `NEEDS` at the top of `games/homelife/sim.js`. To add something to do, add it to
`ACTIONS` and to the clickable thing's list in `MENUS`. The walkways, the spots where things are
done and the clickable areas are all in `games/homelife/house.js`, in pixels on `art/house.webp`.

## How Office Life works

A second version of Home Life, set in an open-plan office, with just Josh. It's unlisted: it isn't in the
room's game list and has no Back to lobby button, so the only way in is its own link,
`jegames/?play=officelife`. Five people work there: Josh, Michael, Sheila, Stacey and Kelly,
each with their own desk (`DESK` in `games/officelife/house.js`); each player looks after one of
them, and they can chat, joke and ask each other for help. It's a copy of Home Life's
four files in `games/officelife/`, changed for the office, so changes to one game don't affect the
other. Click his desk (work, emails, a call), the snacks, the kitchen door (coffee), the
noticeboard, the window, the meeting rooms, the toilets or the way out (lunch, or home for the day).
He has an inbox as well as the usual needs: it fills up through the day and working clears it. He's
in from 8am and heads home at 6pm; at home overnight he recovers, and the night flies by.

The office is drawn in perspective, so Josh is drawn smaller further back (`depth()` in
`games/officelife/house.js`, which is 1 at the front). While someone sits at their desk, the front of
the desk is drawn again over them (each desk's `front`), so they're hidden from the waist down. It's saved under
`rooms/<CODE>/games/officelife`, the same way as Home Life.

## How voice chat works

Anyone in a room can press "Join voice chat". It's an open mic: you're heard until you mute or
leave, and the call carries on while you move between games. Each device connects straight to every
other device in the call (WebRTC), so the sound never goes through Firebase; Firebase only carries
the short setup messages (`rooms/<CODE>/voice` for who's in the call, `rooms/<CODE>/voicesig` for
the setup messages). This works best for up to about six people.

Some networks (some mobile data and work Wi-Fi) block direct connections. People on those see
"Can't connect". The fix is a relay (TURN) server, added to `ICE_SERVERS` in `voice.js`.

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
