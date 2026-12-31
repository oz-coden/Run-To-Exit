import { traits as knownTraits } from "./types";
import { Grid } from "@simpludify/grid";
import type { Point, Stage, World, Direction, Plan } from "./types";
import { freeze } from "./snapshots";

export const directions: Record<Direction, Point> = {
  up: { x: 0, y: -1 },
  right: { x: 1, y: 0 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
};
export const same = (a: Point, b: Point) => a.x === b.x && a.y === b.y;
export const key = (p: Point) => `${p.x},${p.y}`;
export function isFloor(grid: Grid<string>, { x, y }: Point) {
  const tile = grid.tryGet(x, y);
  return tile !== undefined && tile !== "#";
}
export function terrain(stage: Stage): Grid<string> {
  return Grid.generate(
    stage.rows[0].length,
    stage.rows.length,
    (x, y) => stage.rows[y][x],
  );
}
function indexStage(stage: Stage) {
  const wired = new Map<string, number[]>();
  for (const [slot, door] of stage.doors.entries()) {
    for (const id of door.switches) {
      const group = wired.get(id);
      if (group) group.push(slot);
      else wired.set(id, [slot]);
    }
  }
  const actors = new Map(stage.people.map((p, i) => [p.id, i]));
  const doorSlots = new Map(stage.doors.map((d, i) => [d.id, i]));
  return {
    grid: terrain(stage),
    narrow: new Set((stage.narrow ?? []).map(key)),
    traits: new Map(stage.people.map((p) => [p.id, new Set(p.traits)])),
    wired,
    actors,
    order: [...actors.keys()].sort().map((id) => actors.get(id)!),
    doorSlots,
    configSlots: doorSlots,
    plates: stage.plates ?? [],
    exits: new Set(stage.exits.map(key)),
    doors: new Map(stage.doors.map((d) => [key(d), d.id])),
    switches: new Map(stage.switches.map((s) => [s.id, s])),
  };
}

export type StageIndex = ReturnType<typeof indexStage>;
const snapshots = new WeakSet<World>();
const layouts = new WeakMap<World, StageIndex>();
export function indexWorld(stage: Stage, world: World) {
  const index = indexFor(stage);
  if (layouts.get(world) === index) return index;
  // External worlds may order their rows differently from the stage.
  const actors = new Map(world.people.map((p, i) => [p.id, i]));
  const doorSlots = new Map(world.doors.map((d, i) => [d.id, i]));
  return {
    ...index,
    actors,
    doorSlots,
    order: [...actors.keys()].sort().map((id) => actors.get(id)!),
  };
}
export function commit(world: World, index?: StageIndex) {
  if (index) layouts.set(world, index);
  snapshots.add(world);
  return freeze(world);
}
export function owned(world: World) {
  return snapshots.has(world) ? world : commit(structuredClone(world));
}
// Only snapshots created here can enter this cache. Mutable stage inputs are re-indexed.
const indexes = new WeakMap<Stage, ReturnType<typeof indexStage>>();
export function indexFor(stage: Stage) {
  return indexes.get(stage) ?? indexStage(stage);
}

export function prepareStage(stage: Stage) {
  const snapshot = freeze(structuredClone(stage));
  if (snapshot.rows.length && snapshot.rows[0].length)
    indexes.set(snapshot, indexStage(snapshot));
  return snapshot;
}
export function initialWorld(stage: Stage): World {
  if (
    !stage.rows.length ||
    !stage.rows[0].length ||
    stage.rows.some((r) => r.length !== stage.rows[0].length)
  )
    throw new Error("Stage must be rectangular");
  const index = indexFor(stage);
  const { grid, plates } = index;
  const sources = [...stage.switches, ...plates, ...(stage.detectors ?? [])];
  if (stage.detectors?.some((d) => !index.actors.has(d.actor)))
    throw Error("Unknown exit detector target");
  if (!stage.people.length) throw new Error("Stage needs a person");
  for (const group of [stage.people, sources, stage.doors, stage.boxes]) {
    const ids = group.map((item) => item.id);
    if (ids.some((id) => !id) || new Set(ids).size !== ids.length)
      throw new Error("Object IDs must be nonempty and unique within a group");
  }
  if (new Set(stage.doors.map(key)).size !== stage.doors.length)
    throw new Error("Door positions must be unique");
  const narrow = stage.narrow ?? [];
  if (
    index.narrow.size !== narrow.length ||
    narrow.some((p) => !isFloor(grid, p))
  )
    throw Error("Invalid narrow passage");
  for (const person of stage.people) {
    const traits = index.traits.get(person.id)!;
    if (
      traits.size !== (person.traits ?? []).length ||
      [...traits].some((t) => !knownTraits.includes(t))
    )
      throw Error("Invalid person traits");
    if (index.narrow.has(key(person)) && !traits.has("small"))
      throw Error("Person cannot start in narrow passage");
  }
  if (stage.boxes.some((b) => b.heavy && !b.pushable))
    throw Error("Heavy crate must be pushable");
  if (
    [
      ...stage.boxes,
      ...stage.exits,
      ...stage.doors,
      ...stage.switches,
      ...plates,
    ].some((p) => index.narrow.has(key(p)))
  )
    throw Error("Narrow passage must stay clear");
  const occupied = [...stage.people, ...stage.boxes];
  const occupiedCells = new Set(occupied.map(key));
  if (occupiedCells.size !== occupied.length)
    throw new Error("Initial occupants overlap");
  for (const p of [
    ...occupied,
    ...stage.exits,
    ...stage.switches,
    ...plates,
    ...stage.doors,
  ]) {
    if (!isFloor(grid, p)) throw new Error("Stage object outside floor");
  }
  for (const door of stage.doors) {
    if (
      !Number.isSafeInteger(door.delay) ||
      door.delay < 0 ||
      !Number.isSafeInteger(door.duration) ||
      door.duration < 1
    )
      throw new Error("Invalid door timing");
    if (
      !door.switches.length ||
      door.switches.some((id) => !sources.some((s) => s.id === id))
    )
      throw new Error("Invalid door wiring");
    if (occupiedCells.has(key(door)))
      throw new Error("Initial closed door is occupied");
  }
  return commit(
    {
      step: 0,
      people: stage.people.map((p) => ({
        id: p.id,
        x: p.x,
        y: p.y,
        escaped: false,
        pc: 0,
        progress: 0,
        path: null,
      })),
      doors: stage.doors.map((d) => ({ id: d.id, open: false, until: 0 })),
      boxes: stage.boxes.map((b) => ({ ...b })),
      pending: [],
      cleared: false,
    },
    index,
  );
}
export function emptyPlan(stage: Stage): Plan {
  return Object.fromEntries(stage.people.map((p) => [p.id, []]));
}
