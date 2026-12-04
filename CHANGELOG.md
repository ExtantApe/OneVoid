# Changelog

## Unreleased

- A death in OneBlock now respawns the player on top of their own one block, even with a bed or anchor set (D431). The way bell takes them out. If the block isn't safe they go to their bell spot, then the Waycave's gate, then the world spawn, and never onto another player's island. Fixes a death loop seen on a real server: the respawn at the Waycave was moved onto the step into the gate, and walking back in put the player where they had fallen into the void.
- A player who arrives in the OneBlock world, or logs in there, with nothing under them but the void is moved to their island before they fall.
- Tested: unit tests for the respawn choice (island missing, spot over the void, bed or anchor set, no island yet, never another player's island, not a member, no Waycave) and the over-the-void check. The bot suite is updated for the new respawn but has not been run on 26.1.2, 26.2 or 26.3 yet. Not tried in a real game client or on a copy of the real server.
