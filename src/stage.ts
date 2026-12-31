import { freeze, type Plan, type Stage } from "./model";
import {
  pair,
  signal,
  centralGate,
  use,
  interact,
  go,
  right,
  up,
  down,
} from "./crew";

export const stage: Stage = freeze({
  id: "relay-room-v1",
  title: "03 / ふたつの合図",
  rows: [
    "###########",
    "#....#....#",
    "#....#....#",
    "#.........#",
    "#....#....#",
    "#....#....#",
    "#....#....#",
    "###########",
  ],
  people: pair(2, 3, 2, 5),
  switches: [signal(1, 2, 2), signal(2, 2, 6)],
  doors: [centralGate(["s1", "s2"])],
  exits: [{ x: 8, y: 3 }],
  boxes: [],
});
export const solution: Plan = freeze({
  A: [use, go(8, 3)],
  B: [interact("s2"), right(2), up(2), go(8, 3)],
});
export const collisionExample: Plan = freeze({
  A: [down(1)],
  B: [up(1)],
});
