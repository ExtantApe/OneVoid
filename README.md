# OneVoid

A OneBlock add-on for Paper. Players walk into OneBlock through the Waycave, ring their island's bell to leave, and get something back for whatever they lose to the void.

**Status:** 0.4.1, for Waycave 0.8.0 and Posse 0.11.1. Deaths now respawn on the player's island. 0.4.1 passed every respawn check on Paper 26.1.2 and 26.2, including five deaths in a row with no second death, and its server-only checks on 26.3. One travel test is flaky (see docs/releases/v0.4.1.md). Earlier results: 0.1.1 passed its full bot suite 86/86 on a throwaway Paper 26.2 server; OneBlock 1.6.4, Multiverse-Core 5.8.2, Multiverse-Inventories 5.3.6 and LuckPerms are the tested versions. The bots are 26.1 clients connecting through ViaVersion. On Paper 26.3 it loads, sets up and reports no problems, but no bot could play there: 26.3 disconnects clients that come through ViaVersion ("Invalid move player packet"), even ones standing still. Nothing has been seen in a real game client yet.

## What it does

**In and out.** Waycave's OneBlock gate hands the player to OneVoid. The first time, OneBlock makes their island and they land on it with an empty OneBlock inventory. After that, they come back to the exact spot where they last rang their way bell. Players never type an `/ob` command.

**The way bell.** Every island gets a bell on a crying obsidian post, two blocks from the one block. It never replaces one of the player's blocks: if that spot is taken, the bell goes to the nearest free one. A label above it says what it's for. Ringing it three times within 6 seconds takes the player to the Waycave, outside the OneBlock gate. One ring does nothing. Two rings, or rings too far apart, do nothing. Rings closer together than 8 ticks don't count, so holding the button down rings it only slowly: holding it for about a second does count, which is still a deliberate act. Hitting it, explosions, projectiles, redstone and other players' rings don't count. Nobody can break it, move it or blow it up, operators included. Sneaking and ringing opens the island menu.

**Deaths.** Every death in OneBlock respawns the player on their own island, on top of their one block, even with a bed set. The way bell is the only way out to the Waycave. On an island, items drop as normal and last 30 minutes instead of 5, counted only while the island is loaded. In the void, the items charge the void meter.

**Never left in the void.** No plugin teleport can put a player below the OneBlock world's lowest block: OneVoid sends them to their island instead and tells them. A player who logs back in below that floor, because they left while falling, goes to their island and is told why. An admin's own `/tp` is left alone.

**The void meter.** Items given to the void charge the player's meter. That covers items thrown in, items lost in a void death, and island death drops that roll in later. An item counts only once it's really gone, and only for whoever threw it. Picking it back up first means it never counts. Worth is set by material and enchantments: a diamond chestplate is 56 points, an iron sword 4 and a cobblestone 0.02. Shulker boxes and bundles count with their contents. Damaged gear is worth less. Each repeat of the same item in a day is worth 90% of the one before, so a stack of 64 diamonds is worth about 10 diamonds. A full meter is 100 points. The meter holds up to 200, and a player can charge at most 200 a day. Changes show on the action bar, because OneBlock already uses the boss bar.

**Rewards.** A full meter offers three rewards, rolled once, so reopening the menu can't reroll them. The player clicks one to choose it and clicks again to confirm.

- **Featherfall:** slow falling for 5 minutes.
- **Void-safe:** for 2 minutes, falling into the void lifts the player back to their island with everything they carry.
- **Bountiful block:** their one block drops double for 5 minutes.
- **The void gives back:** a stated 1 in 3 chance that half of the weapons and armor they've given the void come back, each with one enchantment a level past the usual most (Sharpness VI, Protection V and so on). If not, the meter starts again 25% full and the gear stays for another try. Offered only when there's gear to give back.
- **Island travel:** for 5 minutes, visit the islands of players who are online, share a Posse chat circle with them, and have turned visits on.

Powers run in real time, survive a restart, and say when they end.

**Visits and teams.** Visits are off until an island's owner turns them on at the bell. Visitors can look around but can't break, place, open, hurt or pick up anything that isn't theirs, and owners can send them home. From the bell, owners can invite a teammate who shares a circle with them. The invitee gets [Join] and [No thanks] buttons, plus a second warning if joining means leaving an island of their own. Their inventory comes with them. Owners can remove teammates, and teammates can leave.

**Kids.** Travel and teams only ever connect two players who are both online and share a circle. If there are no circles, or a check can't be made, the answer is no. Island data stays on the server, and nothing about players is sent anywhere.

## Works with

**Requires**

Waycave 0.8.0 or later, and OneBlock 1.6.4 (plugin name `Oneblock`).

**Works with**

None of these are needed for OneVoid to work.

- **Posse**: its circle permissions decide who may visit or team up with whom. Travel and teams need it.
- **Multiverse-Inventories**: keeps the OneBlock inventory in the OneBlock world.
- **LanternGraves**: OneVoid takes the items of a void death before LanternGraves sees them. Add the OneBlock world to LanternGraves' `disabled-worlds` so other deaths there don't make graves.
- **Rewild**: is told to keep the OneBlock island chunks, once an admin respects OneVoid with `/rewild plugins`.

**Required by**

Nothing requires it.

## Install

With the server stopped:

1. Copy `OneVoid-0.4.1.jar` to `plugins/`.
2. In OneBlock, turn off two settings that fight OneVoid: `/ob autojoin false` and `/ob rebirth_on_the_island false`. With autojoin on, OneBlock cancels the trip back to a player's bell.
3. In Waycave, set the OneBlock world's gate to `hand-over: true` and turn island posts off (`island-posts.enabled: false`). The bell replaces them.
4. Put the OneBlock world in its own Multiverse-Inventories group, and the `waycave` world in a group with the lobby, so the bell trip is a plain OneBlock-to-lobby swap.
5. If LanternGraves is installed, add the OneBlock world to its `disabled-worlds`. Otherwise it puts island deaths in graves. OneVoid takes void-death items before LanternGraves sees them, so the two never both take the same items.
6. Start the server and run `/onevoid status`. It lists anything still wrong.

Players keep OneBlock's `oneblock.join` permission. OneVoid refuses a typed `/ob` and hides it from tab-complete, but runs OneBlock's commands for players when they need them.

## Commands

| Command | Who | What |
|---|---|---|
| `/onevoid` | everyone | Your meter, or your reward choice when it's full |
| `/onevoid reward` | everyone | The reward menu. The chat button uses it |
| `/onevoid team accept/decline` | everyone | Used by the invite's chat buttons |
| `/onevoid status` | admins | What's set up and what isn't |
| `/onevoid reload` | admins | Reload `config.yml` |
| `/onevoid meter <player> <points>` | admins | Set a meter, for support |
| `/onevoid offer <player> <rewards…>` | admins | Offer particular rewards, for support and tests |
| `/onevoid bell <player>` | admins | Put an island's bell back, or show where it is |

## Permissions

| Node | Default | What |
|---|---|---|
| `onevoid.use` | everyone | `/onevoid`. The bell needs no permission |
| `onevoid.admin` | op | Admin commands, and changing things on any island |
| `onevoid.oneblock-commands` | op | Typing OneBlock's `/ob` commands |

## Files

`plugins/OneVoid/config.yml` holds the settings, with notes. `players/<uuid>.yml` holds each player's meter, rewards, powers and last bell spot. `islands.yml` records where each bell is. All of them are plain YAML. Each save writes a temporary file and renames it, so a crash leaves the old file or the new one, never half of each.

## Tested

Unreleased (K1071): LanternGraves is now declared in `paper-plugin.yml` as optional and loading first. With LanternGraves 0.4.0 installed, the server-only checks on Paper 26.3, 26.2 and 26.1.2 (6 of 6 each) saw it start before OneVoid and `/onevoid status` warn that it makes graves in the OneBlock world. Without it, the full bot suite on 26.2 (114 of 114, with the Waycave stand-in) and the server-only checks on 26.3 and 26.1.2 (6 of 6 each) passed. The death tests weren't run with LanternGraves installed.

0.4.1 ran its full bot suite against the real Waycave 0.8.0 and Posse 0.11.1 jars on 2026-12-04: Paper 26.2 100 of 101 and Paper 26.1.2 93 of 98, with every respawn check passing on both, and the server-only checks on Paper 26.3 (5 of 5). The failures were in payouts, crash and travel tests this release doesn't change. Payouts and crashes passed on a rerun. The travel test is flaky at the step where the owner tosses an apple, and passed 2 of 7 runs.

Bot tests (`test/suite.mjs`) on Paper 26.2 and 26.1.2, on 127.0.0.1, counting items after each step:

- First visit, the bell (one ring, slow rings, hitting it, TNT), the trip out and back, with the same inventory, XP, health and hunger.
- Island and void deaths: respawn on the island despite a respawn point set elsewhere, drops kept for 25 minutes and gone after 30, and the lobby inventory untouched.
- Five OneBlock deaths in a row, with Multiverse-Inventories set up as on the main server: each respawns on the island once, and the bell out and the gate back in land on the island with no further death.
- After a death: the bell still goes to the Waycave, and the gate brings the player back to their bell spot. With Multiverse-Inventories set up to apply a saved spot in the void, they land on their island instead. A player who logs in below the floor is put on their island.
- With no island to stand on, or the one block missing, a death or a login below the floor goes to the Waycave, never above the void, and the player is told why.
- Void deaths and throwing: exact meter values, nothing counted until it's gone, picking items back up, a stack of cobblestone, other players' items.
- Every reward, ending on time. "The void gives back" both ways: a loss gives nothing and starts the meter again 25% full, and the same gear then comes back on a win. Travel between two kids, an adult never offered a kid's island or the other way round, visitors unable to break blocks, sending visitors home. Teams: an invite from the bell, joining, leaving through the shared bell.
- `/ob` refused and hidden for players, still there for admins.
- `kill -9` right after a death, right after the bell (including after picking a death's drops back up), and in the middle of "the void gives back". Nothing was lost or duplicated. A clean restart keeps meters, bells and running powers.

Not tested yet:

- Anything with a player on Paper 26.3, for the reason above. It awaits a newer bot client or a real one.
- A real client: whether the bell looks and feels deliberate and is easy to find, how the meter and labels read day and night and for color-blind players, whether payouts feel exciting and a void death feels like a consolation.

## Troubleshooting

- **A player isn't on their island after a OneBlock death.** OneVoid sets the respawn on their island and checks half a second later that they're within a block and a half of it. If another plugin has moved them, OneVoid puts them back and writes a console warning saying where they'd been moved. To find the cause, start the server with `-Donevoid.trace=true`: every teleport and respawn is then logged with the code that caused it. Leave it off otherwise.
- **"A teleport would have put … below the OneBlock world's floor" in the console.** Multiverse-Inventories, with the `last_location` share and `apply-last-location-for-all-teleports: true`, still remembers a spot in the void from before 0.4.1, when deaths respawned at the Waycave. OneVoid sent the player to their island instead. It clears itself: the next trip out by the bell saves a new spot.

## Build

```bash
./gradlew build
```

The jar is `build/libs/OneVoid-0.4.1.jar`. To run the bot tests: `cd test && npm install && node fetch.mjs && ONEVOID_WAYCAVE_JAR=<path to Waycave-0.8.0.jar> node suite.mjs 26.2`. Without `ONEVOID_WAYCAVE_JAR` they use a small stand-in for Waycave (`test/standin`) instead.

## License

GPL 3.0 only (GPL-3.0-only). Copyright (C) 2026 EXTANT APE. See [LICENSE](LICENSE) and [NOTICE](NOTICE). Releases before this change were MIT and stay MIT.

OneBlock is MrMarL's, under the MIT License. OneVoid calls it but includes none of its code.

### What this means for you

A plain summary, not the license itself. The LICENSE file is what counts.

- **Players and server owners:** use it for anything, free, including on a public or paid server. Running it for other people doesn't mean you have to share anything.
- **If you change it for yourself:** go ahead. Changes you keep to yourself stay yours.
- **If you share or sell a copy, changed or not:** give everyone who gets it the full source code under GPL 3.0, and keep the copyright and license notices.
- **If you build it into your own plugin and share that:** your whole plugin has to be GPL 3.0 too.
- **Businesses:** you can use it freely, but you can't ship a closed version.
