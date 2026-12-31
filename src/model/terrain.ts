import type { Point, World } from "./types";
import { isFloor, key, type StageIndex } from "./stage";

type Entry = "free" | "blocked" | "narrow" | { push: number };

// Evaluate every destination against the same pre-move world. People are
// deliberately absent: a simultaneous departure may free their cell.
export function terrainAccess(index: StageIndex, world: World) {
  const boxes = world.boxes.length
    ? new Map(world.boxes.map((box, slot) => [key(box), slot]))
    : undefined;

  function entry(point: Point, actor?: string, allowPush = false): Entry {
    if (!isFloor(index.grid, point)) return "blocked";
    const cell = key(point);
    if (
      index.narrow.has(cell) &&
      (!actor || !index.traits.get(actor)?.has("small"))
    )
      return "narrow";
    const door = index.doors.get(cell);
    if (door !== undefined && !world.doors[index.doorSlots.get(door)!]?.open)
      return "blocked";
    const slot = boxes?.get(cell);
    if (slot === undefined) return "free";
    return allowPush && world.boxes[slot].pushable ? { push: slot } : "blocked";
  }

  return {
    entry,
    walkable: (actor?: string) => (p: Point) => entry(p, actor) === "free",
    // A crate has no passage trait and may never occupy an exit.
    canPlaceCrate: (p: Point) =>
      entry(p) === "free" && !index.exits.has(key(p)),
  };
}
