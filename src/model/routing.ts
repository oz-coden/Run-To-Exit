import { findRoute } from "@simpludify/pathfinding";
import type { Point, Stage, World } from "./types";
import { directions, key, indexWorld } from "./stage";
import { terrainAccess } from "./terrain";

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

export function findPath(
  stage: Stage,
  world: World,
  from: Point,
  to: Point,
  actor = world.people.find((p) => !p.escaped && key(p) === key(from))?.id,
) {
  const index = indexWorld(stage, world);
  return route(from, to, terrainAccess(index, world).walkable(actor));
}
