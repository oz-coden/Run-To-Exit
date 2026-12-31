import type {
  Command,
  Direction,
  Door,
  LogEntry,
  Person,
  Trait,
} from "./model";
const point = (x: number, y: number) => ({ x, y });
const roster = {
  A: ["アオ", 0x75d5ef],
  B: ["ベニ", 0xf3b479],
  C: ["スミ", 0xcbb2ff],
  D: ["ワカ", 0xa7ed9d],
} as const;
export function person(
  id: keyof typeof roster,
  x: number,
  y: number,
  ...traits: Trait[]
): Person {
  const [name, color] = roster[id];
  return { id, name, color, x, y, traits };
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
const wait = (steps: number): Command => ({ kind: "wait", steps });
const use: Command = { kind: "interact", target: "s1" };
const out = (log: readonly LogEntry[], id: string) =>
  log.find((e) => e.kind === "escape" && e.actors[0] === id)!.step;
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
  out,
  wall,
  hall,
  left,
  up,
};
