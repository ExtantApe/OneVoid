package com.extantape.onevoid.trip;

import static org.junit.jupiter.api.Assertions.*;

import com.extantape.onevoid.trip.DeathListener.RespawnAt;
import java.lang.reflect.Proxy;
import java.util.Optional;
import org.bukkit.Location;
import org.bukkit.World;
import org.junit.jupiter.api.Test;

/** K1029, D431: where a OneBlock death respawns, in the order the owner decided. */
class RespawnChoiceTest {
    /** A stand-in world: only its identity and floor matter here. */
    private static World world(int minHeight) {
        return (World) Proxy.newProxyInstance(World.class.getClassLoader(), new Class<?>[] {World.class}, (self, m, args) -> switch (m.getName()) {
            case "equals" -> self == args[0];
            case "hashCode" -> System.identityHashCode(self);
            case "toString" -> "test world";
            case "getMinHeight" -> minHeight;
            default -> throw new UnsupportedOperationException(m.getName());
        });
    }

    @Test
    void theIslandWinsWheneverItsOneBlockIsThere() {
        assertEquals(RespawnAt.ISLAND, DeathListener.pick(true, true));
        assertEquals(RespawnAt.ISLAND, DeathListener.pick(true, false));
    }

    @Test
    void noIslandToStandOnGoesToTheWaycave() {
        assertEquals(RespawnAt.WAYCAVE, DeathListener.pick(false, true));
    }

    @Test
    void nothingKnownLeavesTheServersOwnRespawnRatherThanInventingASpot() {
        assertEquals(RespawnAt.SERVER_DEFAULT, DeathListener.pick(false, false));
    }

    @Test
    void theIslandSpotIsOnTopOfTheOneBlockInItsMiddle() {
        World w = world(-64);
        Location block = new Location(w, 0, 100, 0);
        Location spot = Trips.spotAbove(block, true).orElseThrow();
        assertSame(w, spot.getWorld());
        assertEquals(0.5, spot.getX(), 1e-9);
        assertEquals(101.2, spot.getY(), 1e-9);
        assertEquals(0.5, spot.getZ(), 1e-9);
        assertEquals(100, block.getY(), 1e-9, "the one block's own location is left as it was");
        assertFalse(Trips.belowFloor(spot.getY(), w.getMinHeight()));
    }

    @Test
    void aMissingOneBlockGivesNoIslandSpot() {
        assertEquals(Optional.empty(), Trips.spotAbove(new Location(world(-64), 0, 100, 0), false));
    }

    @Test
    void aOneBlockWithNoWorldGivesNoIslandSpot() {
        assertEquals(Optional.empty(), Trips.spotAbove(new Location(null, 0, 100, 0), true));
        assertEquals(Optional.empty(), Trips.spotAbove(null, true));
    }

    @Test
    void aRespawnCountsAsKeptOnlyCloseToTheIslandInTheSameWorld() {
        World w = world(-64), other = world(-64);
        Location promised = new Location(w, 0.5, 101.2, 0.5);
        assertTrue(DeathListener.near(new Location(w, 0.5, 101.0, 0.5), promised), "settled onto the block");
        assertTrue(DeathListener.near(new Location(w, 1.5, 101.0, 0.5), promised));
        assertFalse(DeathListener.near(new Location(w, 0.5, -70, 0.5), promised), "falling into the void");
        assertFalse(DeathListener.near(new Location(w, 3.5, 101.0, 0.5), promised), "the step off the island");
        assertFalse(DeathListener.near(new Location(other, 0.5, 101.2, 0.5), promised), "same numbers, another world");
    }
}
