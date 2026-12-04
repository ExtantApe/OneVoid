package com.extantape.onevoid.trip;

import com.extantape.onevoid.Text;
import com.extantape.onevoid.OneVoidPlugin;
import java.util.HashSet;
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
 * and last longer. Either way the player respawns on their own island, bed or not (see {@link RespawnChoice}).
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
     * Within a block of the landing, in its world: where a respawn should leave them. Not more: the step into the
     * OneBlock gate is only about two blocks from the landing.
     */
    static boolean atLanding(Location at, Location landing) {
        return at.getWorld() != null && at.getWorld().equals(landing.getWorld()) && at.distanceSquared(landing) <= 1.0;
    }

    /**
     * Respawn on the player's own island, even with a bed or anchor set (D431, 2026-12-04). Runs after OneBlock's own
     * handler. Respawning at the Waycave made a death loop on a real server (2026-12-03): Multiverse-Inventories put
     * the respawned player on the step into the OneBlock gate, and walking back in put them at their last OneBlock
     * spot, which was where they fell into the void. Staying in the OneBlock world takes Multiverse-Inventories out of it.
     */
    @EventHandler(priority = EventPriority.HIGHEST)
    public void onRespawn(PlayerRespawnEvent e) {
        Player p = e.getPlayer();
        if (!diedHere.remove(p.getUniqueId())) return;
        RespawnChoice.Choice<Location> home = plugin.trips.home(p);
        e.setRespawnLocation(home.where());
        if (home.kind() == RespawnChoice.Kind.WORLD_SPAWN)
            plugin.getLogger().warning(p.getName() + " died in OneBlock, and neither their island nor the Waycave's gate was safe, "
                    + "so they respawned at the main world's spawn. Check that Waycave gives a landing and that OneBlock is set up.");
        Bukkit.getScheduler().runTask(plugin, () -> {
            if (!p.isOnline()) return;
            p.setFallDistance(0);
            p.saveData();
            plugin.trips.tellWhere(p, home.kind(), "");
        });
        // Another plugin can still move a player after the respawn (seen on real servers, not in this repo's tests).
        // Put them back where OneVoid chose, and say so in the console, so an admin can find which plugin did it
        // (start Java with -Donevoid.trace=true to log every teleport). If they were moved over the void, this also
        // stops a fall.
        Location promised = home.where().clone();
        Bukkit.getScheduler().runTaskLater(plugin, () -> {
            if (!p.isOnline() || p.isDead() || atLanding(p.getLocation(), promised)) return;
            Location at = p.getLocation();
            plugin.getLogger().warning("Something moved " + p.getName() + " away from where OneVoid respawned them (" + Trips.describe(home.kind())
                    + ") to " + at.getWorld().getName() + " " + at.getBlockX() + ", " + at.getBlockY() + ", " + at.getBlockZ() + ". Putting them back."
                    + " Multiverse-Inventories' apply-last-location-for-all-teleports can do this; -Donevoid.trace=true shows any other cause.");
            p.setFallDistance(0);
            p.teleportAsync(promised, org.bukkit.event.player.PlayerTeleportEvent.TeleportCause.PLUGIN);
        }, 10L);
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
