import type { Stage, World, PersonState, Crate, Point } from "./types";
import type { StepEvents } from "./events";
import { same } from "./stage";

export function pressed(cell: Point, people: PersonState[], boxes: Crate[]) {
  return (
    people.some((p) => !p.escaped && same(p, cell)) ||
    boxes.some((b) => same(b, cell))
  );
}

// Sample after all moves and exits. A held plate renews its signal every step.
export function sense(
  stage: Stage,
  before: World,
  people: PersonState[],
  boxes: Crate[],
  signals: Set<string>,
  { log }: StepEvents,
) {
  for (const plate of stage.plates ?? []) {
    const active = pressed(plate, people, boxes);
    if (active) signals.add(plate.id);
    if (active !== pressed(plate, before.people, before.boxes))
      log(
        "plate",
        plate.name + (active ? " が沈みました" : " が戻りました"),
        [],
        [plate],
      );
  }
  for (const sensor of stage.detectors ?? []) {
    const i = people.findIndex((p) => p.id === sensor.actor);
    if (people[i].escaped && !before.people[i].escaped) signals.add(sensor.id);
  }
}
