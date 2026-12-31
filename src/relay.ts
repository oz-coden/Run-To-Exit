import type { Room } from "./chapter";
import { stage } from "./stage";
import {
  freeze,
  type Command,
  type Direction,
  type Door,
  type LogEntry,
} from "./model";

const point = (x: number, y: number) => ({ x, y });
const pair = (ax: number, ay: number, bx: number, by: number) => [
  { ...stage.people[0], x: ax, y: ay },
  { ...stage.people[1], x: bx, y: by },
];
const gate = (
  id: string,
  x: number,
  y: number,
  source: string,
  duration: number,
): Door => ({
  id,
  name: id + "ゲート",
  x,
  y,
  switches: [source],
  mode: "any",
  delay: 0,
  duration,
});
const pad = (x: number, y: number) => ({ id: "pad", name: "感圧板", x, y });
const box = (x: number, y: number) => ({ id: "cargo", pushable: true, x, y });
const signal = (n: number, x: number, y: number) => ({
  id: "s" + n,
  name: "スイッチ S" + n,
  x,
  y,
});
const rescue = [{ id: "rescue", actor: "A" }];
const move =
  (direction: Direction) =>
  (count: number): Command => ({ kind: "move", direction, count });
const right = move("right"),
  left = move("left"),
  down = move("down"),
  up = move("up");
const wait = (steps: number): Command => ({ kind: "wait", steps });
const use = (target: string): Command => ({ kind: "interact", target });
const out = (logs: readonly LogEntry[], actor: string) =>
  logs.find((e) => e.kind === "escape" && e.actors[0] === actor)!.step;
const wall = "###########",
  wide = "#############";
export const relayRooms = freeze<Room[]>([
  {
    stage: {
      id: "cross-v1",
      title: "06 / 向こう側の合図",
      rows: [
        wall,
        "##.########",
        "#.........#",
        wall,
        "#.........#",
        "########.##",
        wall,
      ],
      people: pair(2, 2, 8, 4),
      exits: [point(8, 2), point(2, 4)],
      switches: [signal(1, 2, 1), signal(2, 8, 5)],
      doors: [gate("上", 4, 2, "s2", 4), gate("下", 5, 4, "s1", 3)],
      boxes: [],
    },
    requires: [],
    lesson: "交差する信号",
    hint: "向かいの通路にも仲間がいる。合図を送って変化を観察しよう。",
    clue: "S1は下の扉を3手、S2は上の扉を4手開く。相手が通る時刻に合わせよう。",
    target: 8,
    challenge: "ふたりが同時に脱出",
    qualifies: (logs) => out(logs, "A") === out(logs, "B"),
    solution: { A: [wait(1), use("s1"), right(6)], B: [use("s2"), left(6)] },
    failure: { A: [use("s1"), right(6)], B: [use("s2"), left(6)] },
  },
  {
    stage: {
      id: "plate-v1",
      title: "07 / あと一歩だけ",
      rows: [
        wall,
        "####.######",
        "####.######",
        "####.######",
        "#.........#",
        "####.######",
        wall,
      ],
      people: pair(4, 1, 1, 4),
      exits: [point(8, 4)],
      plates: [pad(4, 2)],
      switches: [],
      doors: [gate("左", 3, 4, "pad", 1)],
      boxes: [],
    },
    requires: ["cross-v1"],
    lesson: "感圧板",
    hint: "緑の床は感圧板。乗ったときと離れたときの違いを見てみよう。",
    clue: "緑の感圧板に乗ると次の手から開く。ベニが扉を出る手まで、アオは離れるのを待とう。",
    target: 8,
    challenge: "アオが先に脱出",
    qualifies: (logs) => out(logs, "A") < out(logs, "B"),
    solution: { A: [down(1), wait(1), down(2), right(4)], B: [right(7)] },
    failure: { A: [down(3), right(4)], B: [right(7)] },
  },
  {
    stage: {
      id: "weight-v1",
      title: "08 / 箱の重み",
      rows: [
        wall,
        wall,
        "#.........#",
        "#..#.######",
        "#.....#####",
        wall,
        wall,
      ],
      people: pair(2, 4, 2, 2),
      exits: [point(8, 2)],
      plates: [pad(5, 4)],
      switches: [],
      doors: [gate("上", 6, 2, "pad", 1)],
      boxes: [box(3, 4)],
    },
    requires: ["plate-v1"],
    lesson: "箱で感圧板を固定",
    hint: "箱は矢印で押せるよ。自動移動では押さずに避けて進む。",
    clue: "方向命令で箱を押して、緑の感圧板に載せよう。目的地への自動移動では押せない。",
    target: 8,
    challenge: "ベニが箱を押す",
    qualifies: (logs) =>
      logs.some((e) => e.kind === "push" && e.actors[0] === "B"),
    solution: { A: [right(2), up(2), right(4)], B: [right(6)] },
    failure: { A: [right(3)], B: [right(6)] },
  },
  {
    stage: {
      id: "rescue-v1",
      title: "09 / 先に行って",
      rows: [
        wall,
        wall,
        "#.....#####",
        wall,
        "#.........#",
        "##...######",
        wall,
      ],
      people: pair(1, 2, 1, 4),
      exits: [point(5, 2), point(9, 4)],
      switches: [],
      doors: [gate("下", 5, 4, "rescue", 3)],
      boxes: [],
      detectors: rescue,
    },
    requires: ["weight-v1"],
    lesson: "脱出の合図",
    hint: "出口は上下にひとつずつ。先にひとりを脱出させてみよう。",
    clue: "アオが脱出した次の手から、下の扉が3手だけ開く。ベニはどこで時間を合わせる？",
    target: 9,
    challenge: "ふたりとも毎手移動して脱出",
    qualifies: (logs) =>
      logs.filter((e) => e.kind === "move").length ===
      out(logs, "A") + out(logs, "B"),
    solution: { A: [right(4)], B: [wait(1), right(8)] },
    failure: { A: [right(4)], B: [right(8)] },
  },
  {
    stage: {
      id: "handover-v1",
      title: "10 / 最後の引き継ぎ",
      rows: [
        wide,
        wide,
        "####.......##",
        "#.....#######",
        wide,
        "#...........#",
        "######.######",
        wide,
      ],
      people: pair(2, 3, 11, 5),
      exits: [point(10, 2), point(1, 5)],
      switches: [signal(1, 6, 6)],
      doors: [
        gate("右", 8, 5, "pad", 1),
        gate("上", 7, 2, "s1", 4),
        gate("左", 2, 5, "rescue", 3),
      ],
      boxes: [box(3, 3)],
      plates: [pad(5, 3)],
      detectors: rescue,
    },
    requires: ["weight-v1"],
    lesson: "救助の連携",
    hint: "ふたりで合図をつなごう。扉が動いた手はログで確かめられる。",
    clue: "箱で感圧板を押すと右扉、S1で上扉が4手、アオの脱出で左扉が3手開く。どれも次の手から。",
    target: 12,
    challenge: "待機命令を使わず脱出",
    qualifies: (logs) =>
      !logs.some((e) => e.kind === "wait" || e.kind === "release"),
    solution: {
      A: [right(2), up(1), right(2), wait(1), right(4)],
      B: [left(5), use("s1"), left(3), wait(1), left(2)],
    },
    failure: {
      A: [right(2), up(1), right(2), wait(1), right(4)],
      B: [left(5), use("s1"), left(5)],
    },
  },
]);
