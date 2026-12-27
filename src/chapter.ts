import { freeze, type Command, type Plan, type Stage } from "./model";
import { stage as relay, solution, collisionExample } from "./stage";

export interface Room {
  stage: Stage;
  hint: string;
  lesson: string;
  requires: string[];
  solution: Plan;
  failure: Plan;
}
const move = (direction: "left" | "right", count: number): Command => ({
  kind: "move",
  direction,
  count,
});
const wait = (steps: number): Command => ({ kind: "wait", steps });
const go = (x: number, y: number): Command => ({ kind: "go", x, y });
const signal: Command = { kind: "interact", target: "s1" };
const untilOpen: Command = {
  kind: "until",
  condition: { kind: "door", door: "gate", open: true },
};
const pair = (a: number, b: number, y: number) => [
  { ...relay.people[0], x: a, y },
  { ...relay.people[1], x: b, y },
];
const exit: Stage = {
  id: "one-exit-v1",
  title: "01 / 出口はひとつ",
  rows: ["#########", "#########", "#.......#", "#########", "#########"],
  people: pair(2, 6, 2),
  exits: [{ x: 4, y: 2 }],
  switches: [],
  doors: [],
  boxes: [],
};
const signalRoom: Stage = {
  id: "one-switch-v1",
  title: "02 / ひとつの合図",
  rows: [
    "###########",
    "###########",
    "##.###...##",
    "#.........#",
    "######...##",
    "###########",
  ],
  people: pair(2, 4, 3),
  exits: [{ x: 8, y: 3 }],
  switches: [relay.switches[0]],
  doors: [{ ...relay.doors[0], switches: ["s1"] }],
  boxes: [],
};
const junction: Stage = {
  ...exit,
  id: "merge-lane-v1",
  title: "04 / 一車線",
  rows: [
    "#########",
    "#########",
    "#.......#",
    "####.####",
    "####.####",
    "#########",
  ],
  exits: [{ x: 4, y: 4 }],
};
const delayed: Stage = {
  id: "delayed-signal-v1",
  title: "05 / 遅れて開く扉",
  rows: [
    "###########",
    "##..#######",
    "##..#######",
    "##..####.##",
    "#.........#",
    "##..###...#",
    "###########",
  ],
  people: pair(8, 6, 4),
  exits: [{ x: 2, y: 4 }],
  switches: [{ ...relay.switches[0], x: 8, y: 3 }],
  doors: [{ ...signalRoom.doors[0], y: 4, delay: 2, duration: 5 }],
  boxes: [],
};
export const rooms = freeze<Room[]>([
  {
    stage: exit,
    requires: [],
    lesson: "移動と待機",
    hint: "「命令」で2人を緑の出口へ。同時に着くとぶつかります。",
    solution: { A: [move("right", 2)], B: [wait(1), move("left", 2)] },
    failure: { A: [move("right", 2)], B: [move("left", 2)] },
  },
  {
    stage: signalRoom,
    requires: [exit.id],
    lesson: "設備の操作",
    hint: "S1 の隣から「設備を操作」。ゲートの動きを観察しよう。",
    solution: { A: [signal, go(8, 3)], B: [wait(1), move("right", 4)] },
    failure: { A: [signal, go(8, 3)], B: [move("right", 4)] },
  },
  {
    stage: relay,
    requires: [signalRoom.id],
    lesson: "ふたりの連携",
    hint: "● A と ▲ B を出口へ。設備を試して通り道を探そう。",
    solution,
    failure: collisionExample,
  },
  {
    stage: junction,
    requires: [relay.id],
    lesson: "通路の譲り合い",
    hint: "相手が出ていくマスには、同じステップでは入れません。",
    solution: { A: [go(4, 4)], B: [wait(2), go(4, 4)] },
    failure: { A: [go(4, 4)], B: [wait(1), go(4, 4)] },
  },
  {
    stage: delayed,
    requires: [relay.id],
    lesson: "条件を使った待機",
    hint: "合図のあとも扉は閉じたまま。「待つ条件」を試してみよう。",
    solution: { A: [signal, untilOpen, go(2, 4)], B: [untilOpen, go(2, 4)] },
    failure: { A: [signal, go(2, 4)], B: [wait(1), move("left", 4)] },
  },
]);

export const chapter = {
  name: "管制復旧",
  required: rooms.slice(0, 3).map((r) => r.stage.id),
  minimum: 4,
};
export function unlocked(room: Room, cleared: ReadonlySet<string>) {
  return room.requires.every((id) => cleared.has(id));
}
export function completed(cleared: ReadonlySet<string>) {
  return (
    chapter.required.every((id) => cleared.has(id)) &&
    rooms.filter((r) => cleared.has(r.stage.id)).length >= chapter.minimum
  );
}
