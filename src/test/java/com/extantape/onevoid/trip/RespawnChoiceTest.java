package com.extantape.onevoid.trip;

import static org.junit.jupiter.api.Assertions.*;

import com.extantape.onevoid.trip.RespawnChoice.Choice;
import com.extantape.onevoid.trip.RespawnChoice.Kind;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** Where a player goes after a OneBlock death (D431), with a made-up world of named places. */
class RespawnChoiceTest {
    /** A place: which island's square it's in (-1 for none), and whether it's safe to stand on. */
    record Place(String name, int island, boolean safe) {}

    static final UUID ASH = UUID.randomUUID(), BRYN = UUID.randomUUID(), NEWCOMER = UUID.randomUUID();

    final Map<UUID, Integer> islandOf = new HashMap<>();
    final Map<Integer, Set<UUID>> members = new HashMap<>();
    final Map<Integer, Place> tops = new HashMap<>();

    final Place waycave = new Place("waycave gate", -1, true);
    final Place worldSpawn = new Place("world spawn", -1, true);

    final RespawnChoice.Facts<Place> facts = new RespawnChoice.Facts<>() {
        @Override
        public int islandOf(UUID player) {
            return islandOf.getOrDefault(player, -1);
        }

        @Override
        public boolean isMember(int island, UUID player) {
            return members.getOrDefault(island, Set.of()).contains(player);
        }

        @Override
        public Optional<Place> islandTop(int island) {
            return Optional.ofNullable(tops.get(island));
        }

        @Override
        public int islandAt(Place place) {
            return place.island();
        }

        @Override
        public boolean safe(Place place) {
            return place.safe();
        }
    };

    void island(int id, UUID owner, UUID... team) {
        islandOf.put(owner, id);
        Set<UUID> all = new HashSet<>(List.of(team));
        all.add(owner);
        for (UUID t : team) islandOf.put(t, id);
        members.put(id, all);
        tops.put(id, new Place("top of one block " + id, id, true));
    }

    Choice<Place> choose(UUID who, Place saved) {
        return RespawnChoice.choose(who, saved, Optional.of(waycave), worldSpawn, facts);
    }

    @Test
    void respawnsOnTopOfTheirOwnOneBlock() {
        island(0, ASH);
        Choice<Place> c = choose(ASH, null);
        assertEquals(Kind.ISLAND, c.kind());
        assertEquals(tops.get(0), c.where());
    }

    @Test
    void aTeammateRespawnsOnTheIslandTheyShare() {
        island(3, ASH, BRYN);
        assertEquals(tops.get(3), choose(BRYN, null).where());
    }

    @Test
    void aBedOrAnchorIsNeverUsed() {
        // The choice has no way to take a bed or anchor: the event's own spot is replaced every time.
        // Even with a bed on another island, or a safe saved spot, the island's top comes first.
        island(0, ASH);
        island(1, BRYN);
        Place bedOnBrynsIsland = new Place("bed", 1, true);
        Choice<Place> c = choose(ASH, bedOnBrynsIsland);
        assertEquals(Kind.ISLAND, c.kind());
        assertEquals(0, c.where().island());
    }

    @Test
    void anUnsafeOneBlockFallsBackToTheirSavedSpotByTheBell() {
        island(0, ASH);
        tops.put(0, new Place("one block is air", 0, false));
        Place byTheBell = new Place("by the bell", 0, true);
        Choice<Place> c = choose(ASH, byTheBell);
        assertEquals(Kind.SAVED_SPOT, c.kind());
        assertEquals(byTheBell, c.where());
    }

    @Test
    void aSpawnPointInTheVoidIsNeverChosen() {
        // The live loop: the place they'd go back to was where they fell. Nothing unsafe is ever returned.
        island(0, ASH);
        tops.put(0, new Place("over the void", 0, false));
        Place fellHere = new Place("where they fell", 0, false);
        Choice<Place> c = choose(ASH, fellHere);
        assertEquals(Kind.WAYCAVE, c.kind());
        assertTrue(c.where().safe());
    }

    @Test
    void aMissingIslandGoesToTheWaycave() {
        // OneBlock still names an island for them, but it's gone from the grid.
        islandOf.put(ASH, 7);
        members.put(7, Set.of(ASH));
        Choice<Place> c = choose(ASH, new Place("old bell spot", 7, true));
        // The saved spot is on their island and safe, so they go there; with no saved spot, the Waycave.
        assertEquals(Kind.SAVED_SPOT, c.kind());
        assertEquals(Kind.WAYCAVE, choose(ASH, null).kind());
    }

    @Test
    void aPlayerWithNoIslandYetGoesToTheWaycave() {
        island(0, ASH);
        Choice<Place> c = choose(NEWCOMER, null);
        assertEquals(Kind.WAYCAVE, c.kind());
        assertEquals(waycave, c.where());
    }

    @Test
    void aPlayerWithNoIslandIsNeverPutOnSomeoneElsesEvenWithASavedSpotThere() {
        island(0, ASH);
        Choice<Place> c = choose(NEWCOMER, new Place("on Ash's island", 0, true));
        assertEquals(Kind.WAYCAVE, c.kind());
    }

    @Test
    void neverOntoAnotherPlayersIslandFromAStaleSavedSpot() {
        // Bryn rang the bell from Ash's island while on Ash's team, then got their own island.
        island(0, ASH);
        island(1, BRYN);
        tops.put(1, new Place("Bryn's block is air", 1, false));
        Choice<Place> c = choose(BRYN, new Place("on Ash's island", 0, true));
        assertNotEquals(0, c.where().island());
        assertEquals(Kind.WAYCAVE, c.kind());
    }

    @Test
    void neverOntoAnIslandTheyAreNotAMemberOf() {
        // OneBlock names island 0 for Bryn, but Bryn isn't on its member list (kicked, or a stale record). Fail closed.
        island(0, ASH);
        islandOf.put(BRYN, 0);
        Choice<Place> c = choose(BRYN, new Place("by Ash's bell", 0, true));
        assertEquals(Kind.WAYCAVE, c.kind());
    }

    @Test
    void neverOntoAnotherIslandWhenTheirIslandTopPointsThere() {
        // A grid mix-up where island 2's top is in island 0's square: refused, not trusted.
        island(0, ASH);
        island(2, BRYN);
        tops.put(2, new Place("in Ash's square", 0, true));
        Choice<Place> c = choose(BRYN, null);
        assertEquals(Kind.WAYCAVE, c.kind());
    }

    @Test
    void noSafeIslandAndNoWaycaveGoesToTheWorldSpawn() {
        island(0, ASH);
        tops.put(0, new Place("air", 0, false));
        Choice<Place> c = RespawnChoice.choose(ASH, null, Optional.empty(), worldSpawn, facts);
        assertEquals(Kind.WORLD_SPAWN, c.kind());
        Choice<Place> blocked = RespawnChoice.choose(ASH, null, Optional.of(new Place("gate blocked", -1, false)), worldSpawn, facts);
        assertEquals(Kind.WORLD_SPAWN, blocked.kind());
    }

    @Test
    void overVoidBelowTheFloor() {
        assertTrue(RespawnChoice.overVoid(-178, -64, y -> true));
    }

    @Test
    void overVoidWithNothingUnderneath() {
        assertTrue(RespawnChoice.overVoid(60, -64, y -> false));
    }

    @Test
    void notOverVoidStandingOnABlock() {
        assertFalse(RespawnChoice.overVoid(61, -64, y -> y == 60));
    }

    @Test
    void notOverVoidWithABlockFarBelow() {
        assertFalse(RespawnChoice.overVoid(100, -64, y -> y == -60));
    }
}
