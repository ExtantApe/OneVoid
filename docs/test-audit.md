# Test audit

Kept by this repo's owning lead (Minecraft: Plugins Lead), per `~/Code/CLAUDE.md`, "Test self-audits". Newest first.

## 2026-11-10: the respawn, for real (0.1.2)

0.1.1's trace on the Server lead's copy found the cause: Multiverse-Inventories' `apply-last-location-for-all-teleports` restored a respawned player's last spot in the station, the step into the OneBlock gate, and the gate fired.

| Promise | Covered by |
| --- | --- |
| A respawned player put on the step into the gate ends at the landing, not on the island | bots "put on the step into the gate after the respawn, they end at the landing…", "and the gate did not take them" (the console plays Multiverse-Inventories) |
| OneVoid's check needs them within a block of the landing, not merely out of OneBlock | the same check: 0.1.1's rule let the gate step pass, because it's two blocks away |

The bot tests found one more thing: right after a teleport, a bot's position can bounce back to where it was once, which is why the check runs at half a second, before any step, and why Waystation 0.7.0's step-clear rule is the second line, not the only one.


## 2026-11-10: the respawn after a bell trip (0.1.1)

The server session's rehearsal on a copy of the real server (Paper 26.2, Waystation 0.6.0, OneBlock 1.6.4) found a void death after a bell trip and a return putting the player on their island while OneVoid said "You're back at the Waystation", in 3 of 3 runs. In this repo's suite the same steps respawn at the gate; a teleport trace showed only OneVoid's respawn there. So something on the real server moves the player afterwards.

| Promise | Covered by |
| --- | --- |
| After a bell trip and back, a void death still respawns outside the gate, and says so | bots "way bell: after a bell trip and back, a void death still respawns outside the gate", "and says so" (the rehearsal's repro) |
| If another plugin moves the player back into OneBlock after the respawn, OneVoid still ends with them at the gate and the console says so | bots "if another plugin moves them back after the respawn…", "and the console says what happened" (the console plays the other plugin) |

Gap: which plugin on the real server does it isn't known yet. `-Donevoid.trace=true` logs every teleport with its cause, for the server session's next rehearsal.
 Taken over from code-44 with its agreement on 2026-11-10.

## 2026-11-10: first full audit (at 0.1.0)

What OneVoid promises (README "What it does" and "Tested", `docs/decisions.md`), and what proves it. "Bots" is `test/suite.mjs` on a throwaway Paper 26.2 server with the real Waystation (Waycave from 0.4.0), OneBlock, Multiverse, LuckPerms and Posse; "unit" is `src/test`.

### Covered

**Kids first** (always covered)
- **Travel and teams only connect two online players who share a circle; no circles, or a check that can't be made, means no.** Bots: "a kid sees a kid's open island", "a kid never sees an adult's island", "an adult never sees kids", "teams: an adult isn't offered". **New in this audit:** unit `ShareCircleTest` (5 tests) for the cases the bots can't set up: no circles at all, someone offline, nobody in any circle, with a positive control. The rule moved into a static helper so it can be tested without a server; behavior is unchanged.
- **Visitors look but don't touch.** Bots: "a visitor can't break blocks (server's view)", "the owner can send visitors home". Placing, opening, hurting and buckets all go through the same `guarded()` check as breaking, so the break check covers that path.

**Nothing lost or duplicated**
- **Island deaths keep drops for 30 minutes; void deaths charge the meter; the lobby inventory is never touched:** bots, island and void death sections.
- **Crashes:** bots, `kill -9` after a death, after the bell (with drops picked back up), and mid-payout; a clean restart keeps meters, bells and powers.
- **Saves write a temporary file and rename it.** Exercised by the crash checks, which found nothing lost; a kill in the middle of a write isn't tested on its own.

**The meter and rewards**
- **Worth by material and enchantments, repeats worth less, a daily cap, carry-over:** unit `meter` tests (6).
- **An item counts only once it's really gone, and only for whoever threw it:** bots, throwing and abuse sections.
- **Rewards rolled once, chosen then confirmed, each ending on time; "the void gives back" both ways:** bots, payouts section.

**The bell and the way in and out**
- **One ring, slow rings, hitting it and TNT do nothing; three rings go to the Waystation; back where the bell was rung with the same inventory, XP, health and hunger:** bots.
- **`/ob` is refused and hidden for players, still there for admins:** unit `catchesEveryFormOfOb`; bots.

After the refactor, the bot suite's 82 checks all passed on Paper 26.2 (2026-11-10, with the released Waystation 0.5.0), and the 5 new unit tests pass.

### Gaps

- **A visitor picking up an item that isn't theirs:** covered on 2026-11-11 by `travelAndTeams` on 26.2 (19/19).
  - The owner drops a golden apple, which is moved to the visiting kid's feet on a temporary barrier floor. It stays there, and the visitor doesn't get it.
  - Control: the visitor's own drop, moved the same way, comes back to them.
  - What made the earlier tries look wrong: the island is one block wide, so drops fell into the void, and the owner standing at the bell picked their own apple back up. The owner is a spectator during this check, so they can't pick anything up.

- **Anything with a player on Paper 26.3.** ViaVersion clients are disconnected there when they move. Checked again on 2026-11-10: the newest ViaVersion and ViaBackwards builds on Modrinth are the ones already in use, and the bot library has no native 26.3 support. Server-only checks run there. This waits for a newer bot client or a real one (T21).
- **A real client:** how the bell, meter and labels look and feel (T21).

### Skipped, with reasons

- **Each visitor action separately (place, open, hurt, buckets, hanging items).** They share `guarded()` with breaking, which is tested. A bot can't reliably right-click blocks through ViaBackwards.
- **Admins with `onevoid.admin` not being held back on islands.** It's convenience for support, and protects nothing.

## 2026-11-25: Waycave 0.8.0 port (0.4.0)

What changed: the plugin it depends on, and the package and class names it reads (`com.extantape.waycave.WaycaveHandOverEvent`, `LandingService`). Nothing about what OneVoid promises changed.

- **Covered:** every bot section that went through the Waystation gate now goes through Waycave 0.8.0's real OneBlock gate (walked in by the bots), with the same checks. The landing spot, the bell trip out, the respawn at the gate and the step-clear fallback are all asked of the real `LandingService`.
- **Gap found and fixed in the harness:** Waycave lays its cave out again after the OneBlock world comes up, so the first `gate list` answer was the old layout and the bots walked to a gate that wasn't there. The suite now waits for Waycave's "cave is built" line and reads the gates after that. Without it, every section that needs the gate fails.
- **No new unit tests.** The port renames types and strings only. Unit tests (17) still cover the logic.
- **Fail-closed paths:** an empty or missing `LandingService` was already covered by the stand-in run (`/standin landing off`) and still is. There is no run with Waycave missing, because it is a required dependency and Paper refuses to load OneVoid without it.
- **Not tested:** Waycave versions after 0.8.0, and a real game client.

## 2026-12-04: five deaths in a row, and the respawn order in unit tests (0.4.1, K1029)

- **Covered, new (bots):** `deathsInARow` repeats the live loop five times with Multiverse-Inventories set up as on the real server: a death (void, void, a plain kill, void, void), then the bell out and the gate back in. Each death must respawn on the island exactly once, and each trip back must land on the island with no further death.
- **Covered, new (unit):** `RespawnChoiceTest` (7 tests). The order D431 set (island, then the Waycave landing, then the server's own respawn), the spot on top of the one block (centred, 0.2 above it, never below the floor), a missing one block or a block with no world giving no island spot, and what counts as staying near the island after the respawn. The choice and the spot moved into static helpers so they run without a server; behavior is unchanged.
- **Gaps skipped:** the same as the entry below. Anything with a player on Paper 26.3: it disconnects the bots, so 26.3 gets the server-only checks.
- **Runs, 2026-12-04, real Waycave 0.8.0 and Posse 0.11.1:** unit 26/26. 26.2 full 100/101. 26.1.2 full 93/98. 26.3 server-only 5/5. Every respawn, void, login-below-the-floor and fail-closed check passed on both 26.2 and 26.1.2, `deathsInARow` included (5/5 deaths and 5/5 trips each time). The failures were all earlier, in code this change doesn't touch. `payouts` (the 1 in 100 win came up, and a bountiful-block count) and `crashes` (counted items left near the island by the tests that failed before it) passed when rerun on 26.1.2. `travelAndTeams` is flaky at the step where the owner's tossed apple is moved to the visitor: no apple is found to move. It failed 5 of 7 runs on this branch across both versions and passed 2. The same test passed 1 of 1 with the code before this change, and the code it exercises didn't change, so it is logged here as a flaky test to fix separately.

## 2026-12-03: deaths respawn on the island (0.4.1, D431, K1029)

What changed: every OneBlock death respawns on the player's island, and nobody is left below the OneBlock world's floor (a plugin teleport there is sent to the island; a login there is moved to the island).

- **Covered, changed:** `islandDeath` and `voidDeath` now check the respawn is on the island, on top of the one block, despite a respawn point set elsewhere, and that the player is told. The island death happens away from the one block so the respawn can't pick the drops up and spoil the 25- and 30-minute counts. `wayBell` checks a void death after a bell trip respawns on the island, that another plugin moving them right after the respawn is undone with a console warning, and that three rings still go to the Waycave afterwards.
- **Covered, new:** `returnAfterDeath` plays the real server's loop. A void death, the bell out, and the gate back in land on the bell spot with no second death. Then Multiverse-Inventories is set up as on the real server (`last_location` share, `apply-last-location-for-all-teleports: true`) with a spot below the floor already saved; the gate trip in is redirected to the island, the player is told, nobody dies, and the bell still reaches the Waycave world. `loginBelowFloor` logs a bot out at y -150 and back in: it's put on its island, told why, and doesn't die. The test first confirms the login really was below the floor.
- **Covered, unit:** `VoidFloorTest`: what counts as below the floor, including the y -178.57 login from the server log, and that a spot with no world is never taken as near the island.
- **Removed:** the respawn-at-the-gate checks and the "put on the step into the gate after the respawn" check. Both tested the rule D431 replaced.
- **Covered, new (fail closed):** `failClosed` puts a bot with no island into the OneBlock world from the console. A death there respawns at the Waycave landing and says so, and so does a login below the floor. Ash's death with the one block set to air also goes to the Waycave, not above the void, and says why.
- **Gaps skipped:** a below-floor plugin teleport for a player with no island (refused), and a death or login with neither an island nor a Waycave landing (server's own respawn, or left alone and told to tell an admin). The bot tests need the real Waycave or the stand-in to give a landing, so taking it away means a separate server set-up; these are short branches next to tested ones.
- **Runs, 2026-12-04:** 26.2 full 97/99 (island-death count widened, then passed; `travelAndTeams` passed alone), 26.1.2 full 98/99, 26.3 server-only 5/5. `travelAndTeams` failed twice on 26.1.2 at the owner's golden-apple toss, and passed 3 of 3 against 0.4.0. A probe showed the bot could toss before its inventory showed the apple it had just been given. Fixed in the test: both tosses now wait until the bot holds the apple (`holds`). After the fix: `travelAndTeams` alone 3 of 3 on 26.1.2, and the 26.1.2 full suite 111 of 111.
