# Changelog

Releases up to 0.1.2 are described in `docs/releases/`.

## Unreleased

- Bot tests: the crash-after-death check now counts gold ingots instead of treating any item near the island as the nine gold, and clears items left by earlier tests first. A run where an earlier test had failed and left four pieces of gear on the island read as 18 gold; the inventory and the ground held nine. No plugin code changed. The crash test passes on its own on Paper 26.2, with and without stray items placed on the island; the full bot suite wasn't rerun.
- Shorter player messages, most now fit on one chat line. The first-island welcome is two lines, the join warning keeps what's lost and stays up to two lines, and the invite's decline button reads [No]. Lines that say nothing changed, that your meter is still full, or that your island is as you left it still say so. Five lines are still slightly over one chat line with the "OneVoid:" prefix, among them the Waycave-not-ready warning (346 px). Unit tests pass; the bot suite's expected wording was updated but not run, and nothing was seen in a real game client.
