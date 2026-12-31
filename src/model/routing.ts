import { findRoute } from "@simpludify/pathfinding";
import type { Point, Stage, World } from "./types";
import { directions, key, indexWorld, isFloor, type StageIndex } from "./stage";

export function passability(
  { grid, doors, doorSlots }: StageIndex,
  world: World,
) {
  const boxes = world.boxes.length ? new Set(world.boxes.map(key)) : undefined;
  return (p: Point): boolean => {
    if (!isFloor(grid, p)) return false;
    const cell = key(p),
      door = doors.get(cell);
    return (
      !boxes?.has(cell) &&
      (door === undefined || world.doors[doorSlots.get(door)!]?.open === true)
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
export function forPerson(
  index: StageIndex,
  actor: string | undefined,
  free: (p: Point) => boolean,
) {
  if (!index.narrow.size || (actor && index.traits.get(actor)?.has("small")))
    return free;
  return (p: Point) => !index.narrow.has(key(p)) && free(p);
}
export function findPath(
  stage: Stage,
  world: World,
  from: Point,
  to: Point,
  actor = world.people.find((p) => !p.escaped && key(p) === key(from))?.id,
) {
  const index = indexWorld(stage, world);
  return route(from, to, forPerson(index, actor, passability(index, world)));
}
