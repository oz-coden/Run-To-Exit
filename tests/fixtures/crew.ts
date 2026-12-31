import { person } from "../../src/crew";
import {
  freeze,
  type Command,
  type Door,
  type LogEntry,
} from "../../src/model";
import type { Chapter, Room } from "../../src/chapter";

const right = (count: number): Command => ({
  kind: "move",
  direction: "right",
  count,
});
const wait = (steps: number): Command => ({ kind: "wait", steps });
const operate: Command = { kind: "interact", target: "s1" };
const down: Command = { kind: "move", direction: "down", count: 1 };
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
const exitTime = (logs: readonly LogEntry[], id: string) =>
  logs.find((e) => e.kind === "escape" && e.actors[0] === id)!.step;
const wall = "###########",
  lane = "#.........#";
export const trio: Room = freeze<Room>({
  stage: {
    id: "lab-trio-v1",
    title: "01 / 狭い抜け道",
    rows: [wall, "####.######", lane, wall, lane, wall],
    people: [person("A", 2, 2, "small"), person("B", 1, 4), person("C", 2, 4)],
    narrow: [{ x: 3, y: 2 }],
    switches: [{ id: "s1", name: "スイッチ S1", x: 4, y: 1 }],
    doors: [gate("下", 4, 4, "s1", 4)],
    boxes: [],
    exits: [
      { x: 8, y: 2 },
      { x: 8, y: 4 },
    ],
  },
  lesson: "小柄な人物と追従移動",
  hint: "小柄なアオは紫の通路を通れる。",
  clue: "アオが通路の先でS1を操作。スミとベニは2手待ってから列を作ろう。",
  target: 9,
  challenge: "アオとスミが同時に脱出",
  qualifies: (logs) => exitTime(logs, "A") === exitTime(logs, "C"),
  requires: [],
  solution: {
    A: [right(2), operate, right(4)],
    B: [wait(2), right(7)],
    C: [wait(2), right(6)],
  },
  failure: { A: [right(2), operate, right(4)], B: [right(7)], C: [right(6)] },
});
export const squad: Room = freeze<Room>({
  stage: {
    id: "lab-squad-v1",
    title: "02 / 四人の連携",
    rows: [wall, lane, "###.#######", lane, wall, "##....#####", lane, wall],
    people: [
      person("A", 2, 1, "small"),
      person("B", 2, 5, "strong"),
      person("C", 2, 3, "operator"),
      person("D", 1, 6),
    ],
    narrow: [{ x: 4, y: 1 }],
    switches: [{ id: "s1", name: "端末 S1", operatorOnly: true, x: 3, y: 2 }],
    doors: [gate("上", 6, 1, "s1", 4), gate("下", 3, 6, "pad", 1)],
    plates: [{ id: "pad", x: 5, y: 5, name: "感圧板" }],
    boxes: [{ id: "load", x: 3, y: 5, pushable: true, heavy: true }],
    exits: [
      { x: 8, y: 1 },
      { x: 8, y: 3 },
      { x: 8, y: 6 },
    ],
  },
  lesson: "力持ちは重い箱を押せる。設備操作で端末を使える。",
  hint: "人物を選んで特性を確認しよう。",
  clue: "スミは右に1歩進んで端末を操作。ベニが重い箱を2回押すまで、ワカが扉に入らないようにしよう。",
  target: 8,
  challenge: "ワカがベニより先に脱出",
  qualifies: (logs) => exitTime(logs, "D") < exitTime(logs, "B"),
  requires: [],
  solution: {
    A: [right(6)],
    B: [right(2), down, right(4)],
    C: [right(1), operate, right(5)],
    D: [wait(1), right(7)],
  },
  failure: {
    A: [right(1), operate],
    B: [right(2)],
    C: [right(1)],
    D: [wait(2)],
  },
});
export const campaign: Chapter[] = [
  {
    number: 1,
    code: "CREW",
    name: "連携訓練",
    rooms: [trio, squad],
    minimum: 2,
    required: [trio.stage.id, squad.stage.id],
    messages: [
      "3人と4人の訓練区画。好きな区画から始められます。",
      "もうひとつの訓練区画にも挑戦しよう。",
      "全員の脱出を確認。連携訓練を完了しました。",
    ],
  },
];
