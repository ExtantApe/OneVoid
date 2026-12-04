package com.extantape.onevoid.trip;

import static org.junit.jupiter.api.Assertions.*;

import org.bukkit.Location;
import org.junit.jupiter.api.Test;

class VoidFloorTest {
    @Test
    void belowTheFloorMeansUnderTheLowestBlock() {
        assertTrue(Trips.belowFloor(-178.57, -64)); // the login seen on a real server, 2026-12-03
        assertTrue(Trips.belowFloor(-64.01, -64));
        assertFalse(Trips.belowFloor(-64, -64));
        assertFalse(Trips.belowFloor(101.2, -64));
        assertTrue(Trips.belowFloor(-1, 0));
    }

    @Test
    void aSpotWithNoWorldIsNeverNearTheIsland() {
        assertFalse(DeathListener.near(new Location(null, 0, 0, 0), new Location(null, 0, 0, 0)));
    }
}
