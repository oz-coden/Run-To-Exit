import { freeze, type Command, type Stage } from "./model";
import { stage as relay, solution, collisionExample } from "./stage";

import type { Room } from "./chapter";
import { escapeStep, exitsBefore, moveEveryStep } from "./challenges";
import { right, left, wait, use, go, centralGate, signal, pair } from "./crew";

const untilOpen: Command = {
  kind: "until",
  condition: { kind: "door", door: "gate", open: true },
};
const exit: Stage = {
  id: "one-exit-v1",
  title: "01 / 出口はひとつ",
  rows: ["#########", "#########", "#.......#", "#########", "#########"],
  people: pair(2, 2, 6, 2),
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
  people: pair(2, 3, 4, 3),
  exits: [{ x: 8, y: 3 }],
  switches: [signal(1, 2, 2)],
  doors: [centralGate(["s1"])],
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
  people: pair(8, 4, 6, 4),
  exits: [{ x: 2, y: 4 }],
  switches: [signal(1, 8, 3)],
  doors: [{ ...centralGate(["s1"]), y: 4, delay: 2, duration: 5 }],
  boxes: [],
};
export const rooms = freeze<Room[]>([
  {
    stage: exit,
    requires: [],
    target: 3,
    challenge: "ベニが先に脱出",
    qualifies: exitsBefore("B", "A"),
    lesson: "移動と待機",
    hint: "2人を緑の出口へ。同時に着くとぶつかります。",
    solution: { A: [right(2)], B: [wait(1), left(2)] },
    failure: { A: [right(2)], B: [left(2)] },
  },
  {
    stage: signalRoom,
    requires: [exit.id],
    target: 7,
    challenge: "ベニが脇道に入り、アオが先に脱出",
    qualifies: (logs) =>
      escapeStep(logs, "A") < escapeStep(logs, "B") &&
      logs.some(
        (e) => e.kind === "move" && e.actors[0] === "B" && e.cells[0].y !== 3,
      ),
    lesson: "設備の操作",
    hint: "S1 の隣で「S1 を操作」。ゲートの動きを観察しよう。",
    solution: { A: [use, go(8, 3)], B: [wait(1), right(4)] },
    failure: { A: [use, go(8, 3)], B: [right(4)] },
  },
  {
    stage: relay,
    requires: [signalRoom.id],
    target: 9,
    challenge: "ふたりが1手差で脱出",
    qualifies: (logs) =>
      Math.abs(escapeStep(logs, "A") - escapeStep(logs, "B")) === 1,
    lesson: "ふたりの連携",
    hint: "● A と ▲ B を出口へ。設備を試して通り道を探そう。",
    solution,
    failure: collisionExample,
  },
  {
    stage: junction,
    requires: [relay.id],
    target: 5,
    challenge: "ふたりとも脱出まで毎手移動",
    qualifies: moveEveryStep,
    lesson: "通路の譲り合い",
    hint: "相手が角を曲がるとき、同じ手でそのマスに入れます。",
    solution: { A: [go(4, 4)], B: [wait(1), go(4, 4)] },
    failure: { A: [go(4, 4)], B: [go(4, 4)] },
  },
  {
    stage: delayed,
    requires: [relay.id],
    target: 8,
    challenge: "ベニだけがスイッチを操作",
    qualifies: (logs) =>
      logs.some((e) => e.kind === "operate" && e.actors[0] === "B") &&
      !logs.some((e) => e.kind === "operate" && e.actors[0] === "A"),
    lesson: "条件を使った待機",
    hint: "合図のあとも扉は閉じたまま。「詳細な命令」で条件待機を試そう。",
    solution: { A: [use, untilOpen, go(2, 4)], B: [untilOpen, go(2, 4)] },
    failure: { A: [use, go(2, 4)], B: [wait(1), left(4)] },
  },
]);
