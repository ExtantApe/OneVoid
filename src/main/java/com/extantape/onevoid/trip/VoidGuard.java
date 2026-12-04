package com.extantape.onevoid.trip;

import com.extantape.onevoid.OneVoidPlugin;
import com.extantape.onevoid.Text;
import java.util.Optional;
import org.bukkit.Bukkit;
import org.bukkit.Location;
import org.bukkit.World;
import org.bukkit.entity.Player;
import org.bukkit.event.EventHandler;
import org.bukkit.event.EventPriority;
import org.bukkit.event.Listener;
import org.bukkit.event.player.PlayerJoinEvent;
import org.bukkit.event.player.PlayerTeleportEvent;
import org.bukkit.event.player.PlayerTeleportEvent.TeleportCause;
import org.bukkit.util.Vector;

/**
 * Nobody is left below the OneBlock world's floor, where nothing can catch them. Two ways it happened on a real
 * server (2026-12-03):
 * <ul>
 *   <li>Multiverse-Inventories, with the {@code last_location} share and {@code apply-last-location-for-all-teleports},
 *       remembered the spot where a player died in the void and put them back there after the gate's trip in.</li>
 *   <li>A player logged out while falling and came back below the floor, only to die again.</li>
 * </ul>
 * Either way they go to their own island, or the Waycave if they have none. If neither is there, nothing moves them
 * somewhere unknown: a teleport is refused, and a login is left as it is with a note in the console.
 */
public final class VoidGuard implements Listener {
    private final OneVoidPlugin plugin;

    public VoidGuard(OneVoidPlugin plugin) {
        this.plugin = plugin;
    }

    private boolean belowFloor(Location l) {
        World w = plugin.bridge.world();
        return w != null && l != null && w.equals(l.getWorld()) && Trips.belowFloor(l.getY(), w.getMinHeight());
    }

    /**
     * A plugin's teleport into the OneBlock world below its floor goes to the player's island instead. An admin's own
     * {@code /tp} is left alone: that's theirs to make, and the tests use it to drop a player into the void.
     */
    @EventHandler(priority = EventPriority.HIGHEST, ignoreCancelled = true)
    public void onTeleport(PlayerTeleportEvent e) {
        if (e.getCause() == TeleportCause.COMMAND || e.getCause() == TeleportCause.SPECTATE || !belowFloor(e.getTo())) return;
        Player p = e.getPlayer();
        Location to = e.getTo();
        Optional<Location> safe = plugin.trips.islandSpot(p.getUniqueId());
        String where = to.getWorld().getName() + " " + to.getBlockX() + ", " + to.getBlockY() + ", " + to.getBlockZ();
        if (safe.isEmpty()) {
            e.setCancelled(true);
            plugin.getLogger().warning("Stopped a teleport that would have put " + p.getName() + " below the OneBlock world's floor ("
                    + where + "). They have no island to go to instead, so they stay where they were.");
            return;
        }
        e.setTo(safe.get());
        plugin.getLogger().warning("A teleport would have put " + p.getName() + " below the OneBlock world's floor (" + where
                + "), so OneVoid put them on their island instead. Multiverse-Inventories' last_location share with"
                + " apply-last-location-for-all-teleports does this with spots saved before OneVoid 0.4.1.");
        Bukkit.getScheduler().runTask(plugin, () -> {
            if (!p.isOnline()) return;
            p.setFallDistance(0);
            Text.tell(p, "That trip would have dropped you into the void, so you're on your island instead.");
        });
    }

    /** Logged in below the floor, most likely still falling from before: back to their island, and told why. */
    @EventHandler(priority = EventPriority.LOW)
    public void onJoin(PlayerJoinEvent e) {
        Player p = e.getPlayer();
        if (!belowFloor(p.getLocation())) return;
        Location was = p.getLocation();
        Optional<Location> island = plugin.trips.islandSpot(p.getUniqueId());
        Optional<Location> dest = island.isPresent() ? island : plugin.trips.landing();
        if (dest.isEmpty()) {
            plugin.getLogger().warning(p.getName() + " logged in below the OneBlock world's floor (y " + was.getBlockY()
                    + "), but has no island and the Waycave gave no landing spot, so OneVoid couldn't move them anywhere safe.");
            Text.warn(p, "You were falling into the void when you left, and there's nowhere safe to put you right now. "
                    + "Please tell an admin.");
            return;
        }
        p.setFallDistance(0);
        p.setVelocity(new Vector());
        p.teleportAsync(dest.get(), TeleportCause.PLUGIN).thenAccept(ok -> {
            if (!ok || !p.isOnline()) {
                plugin.getLogger().warning("Couldn't move " + p.getName() + " up from below the OneBlock world's floor: something stopped the teleport.");
                return;
            }
            p.setFallDistance(0);
            plugin.getLogger().info(p.getName() + " logged in below the OneBlock world's floor (y " + was.getBlockY() + "). Moved them to "
                    + (island.isPresent() ? "their island." : "the Waycave, as they have no island."));
            Text.tell(p, island.isPresent()
                    ? "You were falling into the void when you left, so you're back on your island."
                    : "You were falling into the void when you left, so you're at the Waycave.");
        });
    }
}
