package com.extantape.onevoid.trip;

import java.util.Optional;
import java.util.UUID;
import java.util.function.IntPredicate;

/**
 * Where a player goes after a death in the OneBlock world, or when they turn up over the void (D431, 2026-12-04).
 *
 * <p>In order: the top of their own one block, their saved spot by the way bell (only if it's on their own island),
 * the Waycave's OneBlock gate, and last the main world's spawn. Each is used only if it's safe to stand on. A bed
 * or respawn anchor is never used: one could sit on another player's island, or over the void.
 *
 * <p>Kids' safety: a spot is used only when it lies on the player's own island and the player is one of that
 * island's members. When the check can't say, the answer is no, and the next choice is tried.
 *
 * <p>No Bukkit types here, so the choice can be tested without a server. {@code T} is a place.
 */
public final class RespawnChoice {
    private RespawnChoice() {}

    public enum Kind {
        /** On top of their own one block. */
        ISLAND,
        /** Where they last rang the bell from, on their own island. */
        SAVED_SPOT,
        /** Outside the OneBlock gate at the Waycave. */
        WAYCAVE,
        /** The main world's spawn: nothing better was safe. */
        WORLD_SPAWN
    }

    public record Choice<T>(Kind kind, T where) {}

    /** What the choice needs to know about the world. */
    public interface Facts<T> {
        /** The island the player owns or belongs to, or -1. */
        int islandOf(UUID player);

        /** Whether the player is the owner or a teammate of this island. */
        boolean isMember(int island, UUID player);

        /** Where to stand on top of the island's one block, or empty if the island isn't there any more. */
        Optional<T> islandTop(int island);

        /** The island whose square this place is in, or -1 if it isn't in the OneBlock world. */
        int islandAt(T place);

        /** Feet and head clear, solid ground under them. */
        boolean safe(T place);
    }

    /**
     * @param saved      where the player last rang the bell from, or null
     * @param waycave    the spot outside the OneBlock gate, if the Waycave can say
     * @param worldSpawn the main world's spawn, always there
     */
    public static <T> Choice<T> choose(UUID player, T saved, Optional<T> waycave, T worldSpawn, Facts<T> f) {
        int island = f.islandOf(player);
        if (island >= 0 && f.isMember(island, player)) {
            Optional<T> top = f.islandTop(island);
            if (top.isPresent() && onIsland(top.get(), island, f) && f.safe(top.get()))
                return new Choice<>(Kind.ISLAND, top.get());
            if (saved != null && onIsland(saved, island, f) && f.safe(saved))
                return new Choice<>(Kind.SAVED_SPOT, saved);
        }
        if (waycave.isPresent() && f.safe(waycave.get())) return new Choice<>(Kind.WAYCAVE, waycave.get());
        return new Choice<>(Kind.WORLD_SPAWN, worldSpawn);
    }

    private static <T> boolean onIsland(T place, int island, Facts<T> f) {
        return f.islandAt(place) == island;
    }

    /**
     * Whether a player at this height will fall out of the world: below its floor, or with nothing at all under
     * them down to the floor. {@code blockAt} says whether the block at a height in their column is anything but air.
     */
    public static boolean overVoid(int y, int minY, IntPredicate blockAt) {
        if (y < minY) return true;
        for (int at = y; at >= minY; at--) if (blockAt.test(at)) return false;
        return true;
    }
}
