import type { Command, Direction, Door, Person, Trait } from "./model";
const point = (x: number, y: number) => ({ x, y });
const roster = {
  A: ["アオ", 0x75d5ef],
  B: ["ベニ", 0xf3b479],
  C: ["スミ", 0xcbb2ff],
  D: ["ワカ", 0xa7ed9d],
} as const;
function member(id: keyof typeof roster, x: number, y: number): Person {
  const [name, color] = roster[id];
  return { id, name, color, x, y };
}

export const pair = (ax: number, ay: number, bx: number, by: number) => [
  member("A", ax, ay),
  member("B", bx, by),
];

export function person(
  id: keyof typeof roster,
  x: number,
  y: number,
  ...traits: Trait[]
): Person {
  return { ...member(id, x, y), traits };
}
function gate(
  id: string,
  x: number,
  y: number,
  signal: string | string[],
  duration = 1,
): Door {
  return {
    id,
    name: id + "ゲート",
    x,
    y,
    mode: Array.isArray(signal) ? "all" : "any",
    switches: Array.isArray(signal) ? signal : [signal],
    duration,
    delay: 0,
  };
}
export const centralGate = (sources: string[]): Door => ({
  ...gate("gate", 5, 3, sources, 6),
  name: "中央ゲート",
});
export const signal = (n: number, x: number, y: number) => ({
  id: "s" + n,
  name: "スイッチ S" + n,
  x,
  y,
});
const pad = (x: number, y: number) => ({ id: "pad", name: "感圧板", x, y });
const terminal = (x: number, y: number) => ({
  id: "s1",
  name: "専用端末 S1",
  operatorOnly: true,
  x,
  y,
});
const weight = (x: number, y: number) => ({
  id: "weight",
  x,
  y,
  pushable: true,
  heavy: true,
});
const move =
  (direction: Direction) =>
  (count: number): Command => ({ kind: "move", direction, count });
const right = move("right"),
  down = move("down"),
  left = move("left"),
  up = move("up");
export const go = (x: number, y: number): Command => ({ kind: "go", x, y });
const wait = (steps: number): Command => ({ kind: "wait", steps });
const interact = (target: string): Command => ({ kind: "interact", target });
const use = interact("s1");
const wall = "###########",
  hall = "#.........#";

export {
  point,
  gate,
  pad,
  terminal,
  weight,
  right,
  down,
  wait,
  use,
  interact,
  wall,
  hall,
  left,
  up,
};
