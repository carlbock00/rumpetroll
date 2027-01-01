# Edicaria

A game about early life, played in the browser together with everybody else who is there. You begin as a tadpole in a prehistoric sea, eat plankton, turn into cells, join them into bodies, research a tree for your whole colony, and defend all of it against the sea and against other players. Your colony stays in the sea while you are away.

## Run it on your computer

```bash
npm install
npm start
```

Then open http://localhost:3000. On your own computer everybody may cheat; the list of cheats is at the top right.

```bash
npm test
```

starts servers of its own with empty data folders and checks accounts, security, the world and moving old data over. It takes less than a minute.

## Settings

All of them are environment variables, and all are optional.

| Name | What for |
| --- | --- |
| `SITE_URL` | The address people use, e.g. `https://example.com`. Links in mails start with it |
| `GAME_PASSWORD` | A password in front of the game. Without one it is open to everybody |
| `SITE_NAME` | The name shown on all pages (default: Edicaria) |
| `CONTACT_EMAIL` | Shown on the privacy page. Without it no address is shown |
| `ADMIN_EMAILS` | Accounts that may keep order and cheat, separated by commas. Sign up first and set it afterwards: these addresses can't be used to sign up |
| `RESEND_API_KEY`, `MAIL_FROM` | Sends the mails for lost passwords through [Resend](https://resend.com), e.g. from `Edicaria <hello@example.com>`. Without them nobody can set a new password by mail |
| `DATA_DIR` | Where accounts and colonies are kept (default: `/data` if there is one, else this folder) |
| `SESSION_SECRET` | Signs the login cookies. Made up and kept in the data folder if missing |
| `CHEATS` | `on` or `off` for everybody (default: only on your own computer) |
| `BEGINNER_MINUTES` | No player can attack a new colony for so long, whether its owner is there or not, but for those it has attacked itself (default: 60) |
| `PORT` | Default: 3000 |

## Going live on Render

1. **Service**: a web service from this repository, in the region closest to the players (it can't be changed later), branch `main`, build command `npm install`, start command `npm start`, health check path `/healthz`. Every push to `main` puts the new version online. `.node-version` says which Node it runs on.
2. **Disk**: accounts and colonies need a disk mounted at `/data`; 1 GB is plenty. Render only offers disks with paid instances. Without one, everything is lost at every restart. `https://your-address/healthz` says `"keepsData":true` when it is there.
3. **Settings**: at least `SITE_URL`, `CONTACT_EMAIL` and `ADMIN_EMAILS`, under *Environment*.
4. **Domain**: under *Settings → Custom Domains* add the domain. At the company where you bought it, point the root (`ALIAS`, `ANAME` or, at Cloudflare, `CNAME`) and `www` (`CNAME`) to the `onrender.com` address, and remove any `AAAA` records. The certificate comes by itself. Then set `SITE_URL` to the new address.
5. **Mails**: at Resend add the domain, copy the DNS records it shows, and set `RESEND_API_KEY` and `MAIL_FROM`.

`./deploy.sh` runs the tests, commits everything and pushes it.

**One colony.** `node tools/colony.js <name>` writes what a colony has into a file on the desktop, without anything about the account.

**Backups.** Once a day a copy of the database goes to `backups/` in the data folder, and the last seven are kept. To go back to one, stop the server and put it in the place of `rumpetroll.db`, without the `-wal` and `-shm` files next to it.

## Keeping order

Admins write these into the chat:

| Order | What it does |
| --- | --- |
| `/who` | Who is here |
| `/say text` | Says something as the server |
| `/kick name` | Closes somebody's windows |
| `/silence name 30` | Can't talk for 30 minutes (default: 60) |
| `/ban name 7`, `/unban name` | Can't log in for 7 days (default: 365) |

## How it works

The server owns the sea: wild creatures, plankton, items, breakable things, who is where. A player's own creatures live in the player's browser, so that they answer at once, and are reported to the server a few times a second. While a player is away they sleep in the sea as creatures of the server.

The server doesn't believe everything: it knows who somebody is from the login and not from the message, cuts reports down to what the game allows, and checks how far, how hard and how often somebody strikes and how fast a colony can have grown. What a player's own creatures eat, spend and suffer is still worked out in the browser, so somebody determined can cheat with their own colony.

A browser is only told about what its creatures could see, and only what it can't know by itself. That is about 4 KB a second for each player.

**Nobody sees the past.** News of a creature is always a little old when it arrives. So it says when it was true, how fast the creature swam and how its way bent, and every browser knows the server's clock. Creatures glide, which makes it possible to work out almost to the pixel where one is at this moment, however long the line is (`public/motion.js`). Whoever tells works out the same and speaks up as soon as the others would be wrong. Players' own creatures go to the server the same way, and a wild creature only begins to strike when its prey can see it.

`/ping` in the chat shows how long the line is, how busy the server is and how long it was held up. `https://your-address/healthz` shows the same for all who play. More than a few dozen ms of hold-up can be felt; with a line over 100 ms, the server stands too far away.

| Server | |
| --- | --- |
| `server.js` | Puts everything together; wild creatures and plankton |
| `people.js` | Who is here, which window plays, what stays when somebody leaves, saving |
| `creature.js` | What a creature is, and what a browser may say about one |
| `sight.js` | What each browser gets to know, and when |
| `pulse.js` | How busy the server is, and how long it was held up |
| `fights.js` | Blows, eating, dying |
| `combat.js` | How wild creatures strike, circle and dodge |
| `wildlife.js` | Hunters, amoebas, snares and other wild creatures with ways of their own: where they live and what they do |
| `behemoth.js` | The Behemoth and its outriders: when it comes by, whom it fights, its wave |
| `door.js` | The password in front of the game, if there is one |
| `gate.js` | Limits, and which messages are let in at all. **A new message has to be listed here** |
| `auth.js`, `sessions.js`, `mail.js`, `chat.js` | Accounts, logins, mails, chat |
| `vents.js` | Who holds the great vents, and what they get for it |
| `wild.js` | The wild colonies on the ore fields: what one of each level looks like, when it is in the sea, and what becomes of it once somebody has beaten it |
| `ranks.js`, `badges.js` | The ranks, and what others may know about a colony; who has earned which badge |
| `pages.js`, `portrait.js`, `html.js` | The pages around the game |
| `db.js`, `oldsaves.js` | The database; bringing over data of older versions |
| `night.js` | What protects a colony: the first hour, the bubble of a Protector while its owner is away, guards on their rounds, gatherers, sleepers that fight back |
| `absence.js`, `looks.js` | The story of what happened to a colony while its owner was away; what creatures look like, for pictures of them |
| `world.js`, `items.js`, `guards.js`, `colonies.js`, `expansion.js` | Landmarks, items, guards, raids, events and levels |

| Browser (`public/`) | |
| --- | --- |
| `loading.js` | The egg that covers the game until everything is there. Loaded first |
| `pictures/` | The creatures that show up in that egg. Painted by `node tools/pictures.js`, to be run again when cells look different |
| `net.js`, `login.js` | The line to the server and its clock; logging in |
| `ranks.js` | The window with the ranks, and with each colony in them |
| `game.js` | The game loop, input and menus |
| `zoom.js` | The camera: it draws back when there is more to see, and comes closer when it is calm |
| `hover.js` | Things in the sea that explain themselves to whoever points at them or taps them |
| `groups.js`, `bodies.js`, `jobs.js` | Groups, joined cells, special cells |
| `combat.js` | Strikes, dodges, wounds |
| `tadpoles.js` | How wild tadpoles look, and the sticky arms one can take from a grabber |
| `wildlife.js`, `jellyfish.js`, `behemoth.js`, `species.js` | How those creatures look, and what their darts, grips and bursts do; what they are called, and the first time one is discovered |
| `home.js` | The base: a Protector's bubble and its wall, the ATP that all in it share, everybody called home, guards and gatherers |
| `works.js` | What a base is doing: streams in the tubes, how far each worker is, what a Protector has left, signs for what is missing |
| `soap.js`, `bubbles.js` | The colours of a soap bubble; what one sees when somebody comes in, leaves, is struck behind its film, or loses its protection |
| `safety.js`, `tips.js` | The clock of new colonies, a word of warning for those who leave too early; the first steps |
| `sound.js` | The music, five calm pieces that belong to the biomes and flow into each other, and all sounds. The browser makes them as it goes. `M` turns them off |
| `phone.js` | Where things are on a small screen: what one looks at at the top, what one taps at the bottom |
| `growth.js`, `growth.css` | The upgrades page: a creature as the root of a tree of all that it can grow into |
| `map.js` | The small map and the large one it opens into: pushing them about, and what they say about the things on them |
| `vents.js` | The great vents: the ring around them, whose they are, the way there. Their rules are in `greatvents.js`, shared with the server |
| `alerts.js` | The call of a creature that is attacked out of view |
| `journeys.js` | Creatures sent far away by a click on the large map: their way around all rock, and when they arrive |
| `factory.js`, `workshops.js`, `convoys.js` | What drills and workshops make, what there is in store and how fast it comes; how those cells look; tadpoles that carry goods from one base to another |
| `wild.js`, `orefields.js` | The wild colonies and their fields as one sees them; how the ore looks |
| `lasso.js` | The box one drags around several creatures to select them |
| `badges.js` | The next goal, the page with all badges, the moment one is earned. What there is to earn is in `goals.js`, `medal.css` is how they look |
| `farewell.js`, `portraits.js` | The page for creatures that died while their player was away; living pictures of creatures, for it and the ranks |
| `expansion.js`, `items.js`, `hold.js`, `world.js` | Tree, upgrades, items, what the selected creature holds, landmarks |
| `biomes.js`, `terrain.js`, `landmarks.js`, `ores.js`, `structures.js`, `base.js`, `strikes.js`, `goals.js` | Rules shared with the server. What a job makes of what, and how things move through nanotubes, is in `structures.js` |
| `motion.js`, `memory.js` | Where others are right now; remembering what was worked out. Also shared |
| `idling.js`, `away.js` | How creatures swim about while their player is away (the first one is shared); is anybody at the keyboard? |
| `scenery.js`, `seafloor.js` | Things to look at: what grows here and there in the sea, and what lies or stands on its floor since long ago, such as skeletons, armour, dead cells, basalt columns and clams |
| `sea.js`, `cells.js`, `look.js` and the rest | How it all looks |
| `account.js`, `site.css` | The pages around the game |

The scripts of the game share one scope and are loaded in the order given in `index.html`. The page only runs scripts from files, none written into the page.

## License

MIT
