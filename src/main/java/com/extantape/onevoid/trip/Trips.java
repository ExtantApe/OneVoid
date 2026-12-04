package com.extantape.onevoid.trip;

import com.extantape.onevoid.Text;
import com.extantape.onevoid.OneVoidPlugin;
import com.extantape.onevoid.store.PlayerData;
import com.extantape.onevoid.store.PlayerData.Spot;
import com.extantape.waycave.LandingService;
import java.util.Optional;
import org.bukkit.Bukkit;
import org.bukkit.Location;
import org.bukkit.World;
import org.bukkit.block.Block;
import org.bukkit.block.BlockFace;
import org.bukkit.entity.Player;
import org.bukkit.event.player.PlayerTeleportEvent.TeleportCause;

/** Getting into OneBlock from the Waycave, and back out by the way bell. */
public final class Trips {
    private final OneVoidPlugin plugin;

    public Trips(OneVoidPlugin plugin) {
        this.plugin = plugin;
    }

    /** The spot in front of the OneBlock gate at the Waycave. Asked fresh every time, never cached. */
    public Optional<Location> landing() {
        World w = plugin.bridge.world();
        if (w == null) return Optional.empty();
        LandingService service = Bukkit.getServicesManager().load(LandingService.class);
        if (service == null) return Optional.empty();
        return service.landing(w.getName());
    }

    /**
     * Where this player belongs if they die in OneBlock or turn up over its void: their own island when it's safe,
     * otherwise the Waycave's gate, otherwise the main world's spawn. See {@link RespawnChoice}.
     */
    public RespawnChoice.Choice<Location> home(Player p) {
        PlayerData d = plugin.store.get(p.getUniqueId());
        Location worldSpawn = Bukkit.getWorlds().get(0).getSpawnLocation();
        return RespawnChoice.choose(p.getUniqueId(), toLocation(d.lastSpot), landing(), worldSpawn, facts);
    }

    private final RespawnChoice.Facts<Location> facts = new RespawnChoice.Facts<>() {
        @Override
        public int islandOf(java.util.UUID player) {
            return plugin.bridge.islandOf(player);
        }

        @Override
        public boolean isMember(int island, java.util.UUID player) {
            return plugin.bridge.members(island).contains(player);
        }

        @Override
        public Optional<Location> islandTop(int island) {
            if (plugin.bridge.world() == null || island < 0 || island >= plugin.bridge.islandCount()) return Optional.empty();
            return Optional.of(plugin.bridge.oneBlock(island).add(0.5, 1, 0.5));
        }

        @Override
        public int islandAt(Location place) {
            return plugin.bridge.inWorld(place) ? plugin.bridge.islandAt(place) : -1;
        }

        @Override
        public boolean safe(Location place) {
            return Trips.safe(place);
        }
    };

    /**
     * A player in the OneBlock world with nothing under them but the void: put them where a respawn would, before
     * they fall. This catches a log-in mid-fall, and a plugin that drops them back at the spot where they last died
     * (Multiverse-Inventories' last location can do that). Players who can fly are left alone.
     */
    public void catchOverVoid(Player p) {
        if (!p.isOnline() || !plugin.bridge.inWorld(p.getLocation()) || p.getAllowFlight()) return;
        if (p.getGameMode() == org.bukkit.GameMode.SPECTATOR || p.getGameMode() == org.bukkit.GameMode.CREATIVE) return;
        Location at = p.getLocation();
        World w = at.getWorld();
        if (!RespawnChoice.overVoid(at.getBlockY(), w.getMinHeight(),
                y -> !w.getBlockAt(at.getBlockX(), y, at.getBlockZ()).getType().isAir())) return;
        RespawnChoice.Choice<Location> to = home(p);
        plugin.getLogger().info(p.getName() + " was over the void in OneBlock at " + at.getBlockX() + ", " + at.getBlockY()
                + ", " + at.getBlockZ() + ". Moving them to " + describe(to.kind()) + " before they fall.");
        p.setFallDistance(0);
        p.teleportAsync(to.where(), TeleportCause.PLUGIN).thenAccept(ok -> {
            if (!ok) return;
            p.setFallDistance(0);
            tellWhere(p, to.kind(), "You were over the void, so OneVoid moved you. ");
        });
    }

    static String describe(RespawnChoice.Kind kind) {
        return switch (kind) {
            case ISLAND -> "their one block";
            case SAVED_SPOT -> "their way bell";
            case WAYCAVE -> "the Waycave's OneBlock gate";
            case WORLD_SPAWN -> "the main world's spawn";
        };
    }

    /** Tells the player where they are now and how to carry on, in plain words. */
    public void tellWhere(Player p, RespawnChoice.Kind kind, String before) {
        boolean hasIsland = plugin.bridge.islandOf(p.getUniqueId()) >= 0;
        switch (kind) {
            case ISLAND, SAVED_SPOT -> Text.tell(p, before + "You're back on your island. Ring your <aqua>way bell</aqua> "
                    + plugin.settings.rings + " times to go to the Waycave.");
            case WAYCAVE -> Text.tell(p, before + (hasIsland
                    ? "Your island wasn't safe to stand on, so you're at the Waycave. Walk through the OneBlock gate to go back."
                    : "You're at the Waycave. Walk through the OneBlock gate to get an island of your own."));
            case WORLD_SPAWN -> Text.warn(p, before + "Your island and the Waycave couldn't be reached, so you're at the "
                    + "world spawn. Please tell an admin.");
        }
    }

    /** Through the OneBlock gate. First time: a new island. After that: back where they rang the bell. */
    public void enter(Player p) {
        World w = plugin.bridge.world();
        if (w == null) {
            Text.warn(p, "OneBlock isn't set up yet, so there's nowhere to go. Please tell an admin.");
            return;
        }
        int island = plugin.bridge.islandOf(p.getUniqueId());
        if (island < 0) {
            plugin.bridge.join(p);
            afterArrival(p, true);
            return;
        }
        PlayerData d = plugin.store.get(p.getUniqueId());
        Location back = d.lastIsland == island ? toLocation(d.lastSpot) : null;
        if (back != null && safe(back)) {
            p.teleportAsync(back, TeleportCause.PLUGIN).thenAccept(ok -> {
                if (ok) afterArrival(p, false);
            });
        } else {
            // No saved spot, a spot on an island they've since left, or one that's no longer safe:
            // OneBlock puts them on their island's block.
            plugin.bridge.join(p);
            afterArrival(p, false);
        }
    }

    private void afterArrival(Player p, boolean first) {
        Bukkit.getScheduler().runTaskLater(plugin, () -> {
            if (!p.isOnline() || !plugin.bridge.inWorld(p.getLocation())) return;
            int island = plugin.bridge.islandOf(p.getUniqueId());
            plugin.bells.ensure(island);
            if (first) {
                Text.tell(p, "<green>This is your island.</green> Break the block under you and it comes back as "
                        + "something new. Your <aqua>way bell</aqua> is beside it: ring it " + plugin.settings.rings
                        + " times to go back to the Waycave. Sneak and ring it for your void meter and island options.");
            }
            plugin.rewards.deliver(p);
            plugin.meter.remindOffer(p);
        }, 10L);
    }

    /** Rung the bell: save where they are, then go to the Waycave. */
    public void leave(Player p, int island) {
        Optional<Location> dest = landing();
        if (dest.isEmpty()) {
            Text.warn(p, "The Waycave isn't ready right now, so the bell can't take you there. "
                    + "Nothing has changed. Try again in a minute, and tell an admin if it keeps happening.");
            return;
        }
        PlayerData d = plugin.store.get(p.getUniqueId());
        d.lastSpot = standingOn(p) ? toSpot(p.getLocation()) : null;
        d.lastIsland = island;
        plugin.store.save(d);
        p.sendActionBar(Text.mm("<aqua>The way bell takes you to the Waycave…</aqua>"));
        p.teleportAsync(dest.get(), TeleportCause.PLUGIN).thenAccept(ok -> {
            if (!ok) {
                Text.warn(p, "Something stopped the trip to the Waycave. You're still on your island. Try again.");
                return;
            }
            p.saveData();
            // The inventory on disk now includes anything picked up on the island. Save the island too, or a crash
            // would bring those items back on the ground as well: a duplicate.
            World ob = plugin.bridge.world();
            if (plugin.settings.saveWorld && ob != null) ob.save();
            Text.tell(p, "You're at the Waycave. Walk through the OneBlock gate to go back to your way bell, "
                    + "with everything as you left it.");
        });
    }

    private static boolean standingOn(Player p) {
        Block below = p.getLocation().getBlock().getRelative(BlockFace.DOWN);
        return below.getType().isSolid() && p.getFallDistance() < 1;
    }

    /** Feet and head clear, solid ground under them. */
    public static boolean safe(Location l) {
        if (l.getWorld() == null || !l.isChunkLoaded() && !l.getWorld().loadChunk(l.getBlockX() >> 4, l.getBlockZ() >> 4, false)) return false;
        Block feet = l.getBlock();
        return feet.isPassable() && !feet.isLiquid() && feet.getRelative(BlockFace.UP).isPassable()
                && feet.getRelative(BlockFace.DOWN).getType().isSolid();
    }

    public static Spot toSpot(Location l) {
        return new Spot(l.getWorld().getName(), l.getX(), l.getY(), l.getZ(), l.getYaw(), l.getPitch());
    }

    public static Location toLocation(Spot s) {
        if (s == null) return null;
        World w = Bukkit.getWorld(s.world());
        return w == null ? null : new Location(w, s.x(), s.y(), s.z(), s.yaw(), s.pitch());
    }
}
