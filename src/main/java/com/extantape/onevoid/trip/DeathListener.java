package com.extantape.onevoid.trip;

import com.extantape.onevoid.Text;
import com.extantape.onevoid.OneVoidPlugin;
import java.util.HashSet;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.bukkit.Bukkit;
import org.bukkit.Location;
import org.bukkit.NamespacedKey;
import org.bukkit.World;
import org.bukkit.entity.Item;
import org.bukkit.entity.Player;
import org.bukkit.event.EventHandler;
import org.bukkit.event.EventPriority;
import org.bukkit.event.Listener;
import org.bukkit.event.entity.EntityDamageEvent;
import org.bukkit.event.entity.ItemDespawnEvent;
import org.bukkit.event.entity.ItemSpawnEvent;
import org.bukkit.event.entity.PlayerDeathEvent;
import org.bukkit.event.player.PlayerRespawnEvent;
import org.bukkit.inventory.ItemStack;
import org.bukkit.persistence.PersistentDataType;

/**
 * Deaths in the OneBlock world. In the void, the items go to the void meter. On an island, they drop as normal
 * and last longer. Either way the player respawns on their own island, bed or not (D431).
 */
public final class DeathListener implements Listener {
    private final OneVoidPlugin plugin;
    private final Set<UUID> diedHere = new HashSet<>();
    private final NamespacedKey lives, dropOwner;
    /** Who just died where, so the items that spawn from that death this tick can be marked as theirs. */
    private UUID dying;
    private Location dyingAt;

    public DeathListener(OneVoidPlugin plugin) {
        this.plugin = plugin;
        this.lives = new NamespacedKey(plugin, "despawn-count");
        this.dropOwner = new NamespacedKey(plugin, "death-drop-of");
    }

    public NamespacedKey dropOwnerKey() {
        return dropOwner;
    }

    private static boolean voidDeath(Player p) {
        EntityDamageEvent last = p.getLastDamageCause();
        return (last != null && last.getCause() == EntityDamageEvent.DamageCause.VOID)
                || p.getLocation().getY() < p.getWorld().getMinHeight();
    }

    /** Runs before Lantern Graves (HIGHEST), so a void death's items are never also put in a grave. */
    @EventHandler(priority = EventPriority.HIGH, ignoreCancelled = true)
    public void onDeath(PlayerDeathEvent e) {
        Player p = e.getEntity();
        if (!plugin.bridge.inWorld(p.getLocation())) return;
        diedHere.add(p.getUniqueId());
        if (voidDeath(p) && !e.getKeepInventory()) {
            plugin.meter.sacrifice(p.getUniqueId(), new java.util.ArrayList<ItemStack>(e.getDrops()), true);
            e.getDrops().clear();
        } else {
            dying = p.getUniqueId();
            dyingAt = p.getLocation();
            Bukkit.getScheduler().runTask(plugin, () -> dying = null);
        }
    }

    /** After the drops exist: save the player, and the world, so a crash now can't duplicate or lose them. */
    @EventHandler(priority = EventPriority.MONITOR)
    public void afterDeath(PlayerDeathEvent e) {
        Player p = e.getEntity();
        if (!diedHere.contains(p.getUniqueId())) return;
        Bukkit.getScheduler().runTask(plugin, () -> {
            if (p.isOnline()) p.saveData();
            World w = plugin.bridge.world();
            if (plugin.settings.saveWorld && w != null) w.save();
        });
    }

    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true)
    public void onDropSpawn(ItemSpawnEvent e) {
        if (dying == null || dyingAt == null) return;
        Item item = e.getEntity();
        if (item.getWorld() != dyingAt.getWorld() || item.getLocation().distanceSquared(dyingAt) > 9) return;
        item.getPersistentDataContainer().set(dropOwner, PersistentDataType.STRING, dying.toString());
    }

    /**
     * Within a block and a half of where the respawn should leave them, in the same world. A respawn puts them 0.2
     * above the block, and they settle onto it.
     */
    static boolean near(Location at, Location target) {
        return at.getWorld() != null && at.getWorld().equals(target.getWorld()) && at.distanceSquared(target) <= 2.25;
    }

    /** Where a OneBlock death respawns. */
    enum RespawnAt { ISLAND, WAYCAVE, SERVER_DEFAULT }

    /**
     * The order a OneBlock death's respawn is chosen in (D431): the player's own island when its one block is there to
     * stand on, otherwise the Waycave's landing, otherwise the server's own respawn with a console line. A bed or
     * respawn anchor never comes into it, and nothing here can pick a spot above the void.
     */
    static RespawnAt pick(boolean islandReady, boolean waycaveAnswers) {
        if (islandReady) return RespawnAt.ISLAND;
        return waycaveAnswers ? RespawnAt.WAYCAVE : RespawnAt.SERVER_DEFAULT;
    }

    /**
     * D431 (owner, 2026-12-03): every death in the OneBlock world respawns the player on their own island, on top of
     * their one block, bed or not. The way bell is the only way out to the Waycave. Runs after OneBlock's own handler.
     * Staying in the OneBlock world also means Multiverse-Inventories has no world change to act on, so it can't put
     * them back on the step into the gate, or later back at the spot where they died.
     */
    @EventHandler(priority = EventPriority.HIGHEST)
    public void onRespawn(PlayerRespawnEvent e) {
        Player p = e.getPlayer();
        if (!diedHere.remove(p.getUniqueId())) return;
        Optional<Location> home = plugin.trips.islandSpot(p.getUniqueId());
        Optional<Location> gate = home.isPresent() ? Optional.empty() : plugin.trips.landing();
        RespawnAt where = pick(home.isPresent(), gate.isPresent());
        if (where == RespawnAt.ISLAND) {
            e.setRespawnLocation(home.get());
            Bukkit.getScheduler().runTask(plugin, () -> {
                if (!p.isOnline()) return;
                p.saveData();
                Text.tell(p, "You're back on your island. Ring your <aqua>way bell</aqua> " + plugin.settings.rings
                        + " times when you want to go to the Waycave.");
            });
            // Another plugin can still move a player after the respawn. The promise is their island, so put them
            // back there and say so in the console, so an admin can find which plugin did it.
            Location promised = home.get().clone();
            Bukkit.getScheduler().runTaskLater(plugin, () -> {
                if (!p.isOnline() || near(p.getLocation(), promised)) return;
                Location at = p.getLocation();
                plugin.getLogger().warning("Something moved " + p.getName() + " away from their island after their respawn (to "
                        + at.getWorld().getName() + " " + at.getBlockX() + ", " + at.getBlockY() + ", " + at.getBlockZ() + "). Putting them back, as OneVoid promised."
                        + " Start the server with -Donevoid.trace=true to see which plugin did it.");
                p.setFallDistance(0);
                p.teleportAsync(promised, org.bukkit.event.player.PlayerTeleportEvent.TeleportCause.PLUGIN);
            }, 10L);
            return;
        }
        // No island to stand on: they have none (an admin passing through), or their one block isn't there right now.
        // Never respawn them above the void. The Waycave is the next safe place; if it can't answer, the server's own
        // respawn stands and the console says so.
        if (where == RespawnAt.WAYCAVE) {
            e.setRespawnLocation(gate.get());
            Bukkit.getScheduler().runTask(plugin, () -> {
                if (p.isOnline()) Text.warn(p, "Your island isn't ready to stand on, so you're at the Waycave. "
                        + "Walk through the OneBlock gate to go back, and tell an admin if it keeps happening.");
            });
        } else {
            plugin.getLogger().warning(p.getName() + " died in the OneBlock world, but has no island to stand on and the Waycave"
                    + " gave no landing spot. The server's own respawn was used.");
        }
    }

    /** Items in the OneBlock world last {@code item-life-minutes}: each despawn is refused until then. */
    @EventHandler(priority = EventPriority.HIGH, ignoreCancelled = true)
    public void onDespawn(ItemDespawnEvent e) {
        if (!plugin.bridge.inWorld(e.getLocation())) return;
        // Items nobody can pick up are for show, such as the copy /give makes and removes at once.
        // Keeping those would turn them into real, duplicate items.
        if (e.getEntity().getPickupDelay() >= Short.MAX_VALUE || e.getEntity().isUnlimitedLifetime()) return;
        var pdc = e.getEntity().getPersistentDataContainer();
        int done = pdc.getOrDefault(lives, PersistentDataType.INTEGER, 0) + 1;
        if (done < plugin.settings.itemLifeSteps) {
            pdc.set(lives, PersistentDataType.INTEGER, done);
            e.setCancelled(true); // the server starts the item's five minutes again
        }
    }
}
