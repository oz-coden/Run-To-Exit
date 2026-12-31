export interface Point {
  x: number;
  y: number;
}
export type Direction = "up" | "right" | "down" | "left";
export type Condition =
  | { kind: "door"; door: string; open: boolean }
  | { kind: "escaped"; actor: string }
  | { kind: "at"; actor: string; x: number; y: number };
export type Command =
  | { kind: "move"; direction: Direction; count: number }
  | { kind: "go"; x: number; y: number }
  | { kind: "interact"; target: string }
  | { kind: "wait"; steps: number }
  | { kind: "until"; condition: Condition };
export type Plan = Record<string, Command[]>;
export const traits = ["small", "strong", "operator"] as const;
export type Trait = (typeof traits)[number];
export interface Person extends Point {
  traits?: Trait[];
  id: string;
  name: string;
  color: number;
}
export interface Switch extends Point {
  operatorOnly?: boolean;
  id: string;
  name: string;
}
export interface Door extends Point {
  id: string;
  name: string;
  switches: string[];
  mode: "all" | "any";
  delay: number;
  duration: number;
}
export interface Crate extends Point {
  id: string;
  pushable?: boolean;
  heavy?: boolean;
}
export interface Stage {
  id: string;
  title: string;
  rows: string[];
  people: Person[];
  switches: Switch[];
  doors: Door[];
  exits: Point[];
  boxes: Crate[];
  narrow?: Point[];
  plates?: Switch[];
  detectors?: { id: string; actor: string }[];
}
export interface PersonState extends Point {
  id: string;
  escaped: boolean;
  pc: number;
  progress: number;
  /** Fixed go route. progress is the next point, including after rewind. */
  path: readonly Readonly<Point>[] | null;
}
export interface DoorState {
  id: string;
  open: boolean;
  until: number;
}
export interface Signal {
  at: number;
  door: string;
  duration: number;
}
export interface World {
  step: number;
  people: PersonState[];
  boxes: Crate[];
  doors: DoorState[];
  pending: Signal[];
  cleared: boolean;
}
export type LogKind =
  | "start"
  | "complete"
  | "move"
  | "operate"
  | "push"
  | "plate"
  | "door"
  | "wait"
  | "release"
  | "escape"
  | "clear"
  | "conflict";
export interface LogEntry {
  step: number;
  kind: LogKind;
  text: string;
  actors: string[];
  cells: Point[];
  command?: number;
  effectiveStep?: number;
}
export interface Conflict {
  step: number;
  kind:
    | "blocked"
    | "occupied"
    | "same-cell"
    | "unreachable"
    | "trait-required"
    | "out-of-range"
    | "door-closing"
    | "invalid-command";
  message: string;
  actors: string[];
  cells: Point[];
  commands: { actor: string; index: number; command: Command | null }[];
}
export type StepResult =
  | { ok: true; state: World; logs: LogEntry[] }
  | { ok: false; state: World; logs: LogEntry[]; conflict: Conflict };
