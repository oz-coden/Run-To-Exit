import { findRoute } from "@simpludify/pathfinding";
import type { Point, Stage, World } from "./types";
import { directions, key, indexWorld, isFloor, type StageIndex } from "./stage";

export function passability(
  { grid, doors, doorSlots }: StageIndex,
  world: World,
) {
  const boxes = world.boxes.length ? new Set(world.boxes.map(key)) : undefined;
  return (p: Point) => {
    if (!isFloor(grid, p)) return false;
    const cell = key(p),
      door = doors.get(cell);
    return (
      !boxes?.has(cell) &&
      (door === undefined || world.doors[doorSlots.get(door)!]?.open)
    );
  };
}

// People deliberately remain visible to the simultaneous conflict check.
export function route(
  from: Point,
  to: Point,
  walkable: (p: Point) => boolean,
): Point[] | null {
  if (!walkable(to)) return null;
  return (
    findRoute<Point>(from, to, {
      key,
      *neighbors(p) {
        for (const delta of Object.values(directions)) {
          const next = { x: p.x + delta.x, y: p.y + delta.y };
          if (walkable(next)) yield next;
        }
      },
    })?.steps ?? null
  );
}
export function findPath(stage: Stage, world: World, from: Point, to: Point) {
  return route(from, to, passability(indexWorld(stage, world), world));
}
