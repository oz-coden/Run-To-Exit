import { SnapshotHistory } from "@simpludify/history";
import { findRoute } from "@simpludify/pathfinding";
import { Grid } from "@simpludify/grid";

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
export interface Person extends Point {
  id: string;
  name: string;
  color: number;
}
export interface Switch extends Point {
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
export interface Stage {
  id: string;
  title: string;
  rows: string[];
  people: Person[];
  switches: Switch[];
  doors: Door[];
  exits: Point[];
  boxes: (Point & { id: string })[];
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
  doors: DoorState[];
  pending: Signal[];
  cleared: boolean;
}
export type LogKind =
  | "start"
  | "complete"
  | "move"
  | "operate"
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
interface Frame {
  state: World;
  logCount: number;
  importantCount: number;
}
const keepFrame = (frame: Frame) => frame;

/** Mutable playback owner. Plans and committed World snapshots remain immutable. */
export interface Run {
  version: 1;
  seed: number;
  stage: Stage;
  plan: Plan;
  initial: World;
  state: World;
  history: SnapshotHistory<Frame>;
  important: LogEntry[];
  logs: LogEntry[];
  conflict: Conflict | null;
}

export const directions: Record<Direction, Point> = {
  up: { x: 0, y: -1 },
  right: { x: 1, y: 0 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
};
export const same = (a: Point, b: Point) => a.x === b.x && a.y === b.y;
export const key = (p: Point) => `${p.x},${p.y}`;
const copy = <T>(value: T): T => structuredClone(value);
export function freeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}
export function terrain(stage: Stage): Grid<string> {
  return Grid.generate(
    stage.rows[0].length,
    stage.rows.length,
    (x, y) => stage.rows[y][x],
  );
}
function indexStage(stage: Stage) {
  return {
    grid: terrain(stage),
    actorOrder: stage.people.map((p) => p.id).sort(),
    boxes: new Set(stage.boxes.map(key)),
    exits: new Set(stage.exits.map(key)),
    doors: new Map(stage.doors.map((d) => [key(d), d.id])),
    byDoor: new Map(stage.doors.map((d) => [d.id, d])),
    switches: new Map(stage.switches.map((s) => [s.id, s])),
  };
}
// Only snapshots created here can enter this cache. Mutable stage inputs are re-indexed.
const indexes = new WeakMap<Stage, ReturnType<typeof indexStage>>();
function indexFor(stage: Stage) {
  return indexes.get(stage) ?? indexStage(stage);
}
export function initialWorld(stage: Stage): World {
  if (
    !stage.rows.length ||
    !stage.rows[0].length ||
    stage.rows.some((r) => r.length !== stage.rows[0].length)
  )
    throw new Error("Stage must be rectangular");
  const { grid, switches } = indexFor(stage);
  if (!stage.people.length) throw new Error("Stage needs a person");
  for (const group of [
    stage.people,
    stage.switches,
    stage.doors,
    stage.boxes,
  ]) {
    const ids = group.map((item) => item.id);
    if (ids.some((id) => !id) || new Set(ids).size !== ids.length)
      throw new Error("Object IDs must be nonempty and unique within a group");
  }
  if (new Set(stage.doors.map(key)).size !== stage.doors.length)
    throw new Error("Door positions must be unique");
  const occupied = [...stage.people, ...stage.boxes];
  if (new Set(occupied.map(key)).size !== occupied.length)
    throw new Error("Initial occupants overlap");
  for (const p of [
    ...occupied,
    ...stage.exits,
    ...stage.switches,
    ...stage.doors,
  ]) {
    if (!grid.inBounds(p.x, p.y) || grid.get(p.x, p.y) === "#")
      throw new Error("Stage object outside floor");
  }
  for (const door of stage.doors) {
    if (
      !Number.isSafeInteger(door.delay) ||
      door.delay < 0 ||
      !Number.isSafeInteger(door.duration) ||
      door.duration < 1
    )
      throw new Error("Invalid door timing");
    if (!door.switches.length || door.switches.some((id) => !switches.has(id)))
      throw new Error("Invalid door wiring");
    if (occupied.some((p) => same(p, door)))
      throw new Error("Initial closed door is occupied");
  }
  return commit({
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
    pending: [],
    cleared: false,
  });
}
export function emptyPlan(stage: Stage): Plan {
  return Object.fromEntries(stage.people.map((p) => [p.id, []]));
}
export function startRun(stage: Stage, plan: Plan, seed = 0): Run {
  const snapshot = freeze(copy(stage));
  if (snapshot.rows.length && snapshot.rows[0].length)
    indexes.set(snapshot, indexStage(snapshot));
  const initial = initialWorld(snapshot);
  const history = new SnapshotHistory<Frame>(201, keepFrame);
  history.record({ state: initial, logCount: 0, importantCount: 0 });
  return {
    version: 1,
    seed,
    stage: snapshot,
    plan: freeze(copy(plan)),
    initial,
    state: initial,
    history,
    important: [],
    logs: [],
    conflict: null,
  };
}
function passability(
  { grid, boxes, doors }: ReturnType<typeof indexStage>,
  world: World,
) {
  const open = new Set(world.doors.filter((d) => d.open).map((d) => d.id));
  return (p: Point) => {
    if (!grid.inBounds(p.x, p.y) || grid.get(p.x, p.y) === "#") return false;
    const cell = key(p),
      door = doors.get(cell);
    return !boxes.has(cell) && (door === undefined || open.has(door));
  };
}

// People deliberately remain visible to the simultaneous conflict check.
function route(
  from: Point,
  to: Point,
  walkable: (p: Point) => boolean,
): Point[] | null {
  if (!walkable(to)) return null;
  return (
    findRoute<Point>(from, to, {
      key,
      *neighbors(p) {
        for (const delta of Object.values(directions)) {
          const next = { x: p.x + delta.x, y: p.y + delta.y };
          if (walkable(next)) yield next;
        }
      },
    })?.steps ?? null
  );
}
export function findPath(stage: Stage, world: World, from: Point, to: Point) {
  return route(from, to, passability(indexFor(stage), world));
}
export function conditionMet(world: World, condition: Condition): boolean {
  if (condition.kind === "door")
    return world.doors.some(
      (d) => d.id === condition.door && d.open === condition.open,
    );
  const actor = world.people.find((p) => p.id === condition.actor);
  return (
    !!actor &&
    (condition.kind === "escaped"
      ? actor.escaped
      : !actor.escaped && same(actor, condition))
  );
}
function valid(command: Command, stage: Stage): boolean {
  switch (command.kind) {
    case "move":
      return (
        Object.hasOwn(directions, command.direction) &&
        Number.isSafeInteger(command.count) &&
        command.count > 0
      );
    case "go":
      return Number.isSafeInteger(command.x) && Number.isSafeInteger(command.y);
    case "wait":
      return Number.isSafeInteger(command.steps) && command.steps > 0;
    case "interact":
      return stage.switches.some((s) => s.id === command.target);
    case "until": {
      const c = command.condition;
      if (!c) return false;
      if (c.kind === "door")
        return (
          stage.doors.some((d) => d.id === c.door) &&
          typeof c.open === "boolean"
        );
      if (c.kind === "at")
        return (
          stage.people.some((p) => p.id === c.actor) &&
          Number.isSafeInteger(c.x) &&
          Number.isSafeInteger(c.y)
        );
      return c.kind === "escaped" && stage.people.some((p) => p.id === c.actor);
    }
  }
}

// Only committed snapshots may share routes and pending signals. A caller
// can also supply a mutable World to advance, which must stay caller-owned.
const snapshots = new WeakSet<World>();
function commit(world: World) {
  snapshots.add(world);
  return freeze(world);
}
function fork(state: World): World {
  if (!snapshots.has(state)) return copy(state);
  return {
    ...state,
    people: state.people.map((person) => ({ ...person })),
    doors: state.doors.map((door) => ({ ...door })),
    pending: [...state.pending],
  };
}

/** A transaction: only a successful result publishes the candidate or its events. */
export function advance(stage: Stage, plan: Plan, state: World): StepResult {
  if (state.cleared) return { ok: true, state, logs: [] };
  const step = state.step + 1,
    candidate = fork(state),
    logs: LogEntry[] = [],
    index = indexFor(stage),
    walkable = passability(index, state);
  const byActor = new Map(candidate.people.map((p) => [p.id, p]));
  const ordered = index.actorOrder.map((id) => byActor.get(id)!);
  const intents: {
    person: PersonState;
    target: Point;
    command: Command;
    complete: boolean;
    operating?: string;
  }[] = [];
  const log = (
    kind: LogKind,
    text: string,
    actors: string[] = [],
    cells: Point[] = [],
    command?: number,
    effectiveStep?: number,
  ) =>
    logs.push({
      step,
      kind,
      text,
      actors,
      cells: cells.map((p) => ({ x: p.x, y: p.y })),
      ...(command === undefined ? {} : { command }),
      ...(effectiveStep === undefined ? {} : { effectiveStep }),
    });
  const fail = (
    kind: Conflict["kind"],
    message: string,
    actors: string[],
    cells: Point[],
  ): StepResult => {
    const conflict: Conflict = {
      step,
      kind,
      message,
      actors,
      cells: cells.map((p) => ({ x: p.x, y: p.y })),
      commands: actors.map((actor) => {
        const p = state.people.find((p) => p.id === actor)!;
        return { actor, index: p.pc, command: plan[actor]?.[p.pc] ?? null };
      }),
    };
    return {
      ok: false,
      state,
      conflict,
      logs: [
        {
          step,
          kind: "conflict",
          text: message,
          actors,
          cells: cells.map((p) => ({ x: p.x, y: p.y })),
        },
      ],
    };
  };
  // Sorting IDs makes outcome and log ordering independent of the stage's person roster.
  for (const person of ordered) {
    if (person.escaped) continue;
    const command = plan[person.id]?.[person.pc];
    if (!command) continue; // The clock advances even if every program is exhausted.
    if (!valid(command, stage))
      return fail(
        "invalid-command",
        "命令の値または対象が正しくありません。",
        [person.id],
        [person],
      );
    if (!person.progress)
      log(
        "start",
        `命令 ${person.pc + 1} を開始`,
        [person.id],
        [person],
        person.pc,
      );
    let target = { x: person.x, y: person.y },
      complete = false,
      operating: string | undefined;
    switch (command.kind) {
      case "move": {
        const d = directions[command.direction];
        target = { x: person.x + d.x, y: person.y + d.y };
        complete = person.progress + 1 >= command.count;
        break;
      }
      case "go": {
        if (!person.path) person.path = route(person, command, walkable);
        if (!person.path)
          return fail(
            "unreachable",
            `目的地 (${command.x}, ${command.y}) への道がありません。閉じた扉も経路を遮ります。`,
            [person.id],
            [command],
          );
        target = person.path[person.progress] ?? target;
        complete = person.progress + 1 >= person.path.length;
        break;
      }
      case "wait":
        complete = person.progress + 1 >= command.steps;
        log(
          "wait",
          `待機 ${person.progress + 1}/${command.steps}`,
          [person.id],
          [person],
          person.pc,
        );
        break;
      case "until":
        complete = conditionMet(state, command.condition);
        log(
          complete ? "release" : "wait",
          complete ? "条件が成立。待機を解除" : "条件待機中",
          [person.id],
          [person],
          person.pc,
        );
        break;
      case "interact": {
        const device = index.switches.get(command.target)!;
        if (Math.abs(device.x - person.x) + Math.abs(device.y - person.y) > 1)
          return fail(
            "out-of-range",
            `${device.name} は操作範囲外です。同じマスか上下左右の隣まで移動してください。`,
            [person.id],
            [device],
          );
        complete = true;
        operating = device.id;
        break;
      }
    }
    if (!same(target, person) && !walkable(target))
      return fail(
        "blocked",
        "移動先は壁・閉じた扉・箱・マップの外です。",
        [person.id],
        [target],
      );
    intents.push({ person, target, command, complete, operating });
  }
  const moving = intents.filter((i) => !same(i.person, i.target));
  const occupied = new Map(
    state.people.filter((p) => !p.escaped).map((p) => [key(p), p]),
  );
  const destinations = new Map<string, typeof moving>();
  for (const intent of moving) {
    const cell = key(intent.target);
    const group = destinations.get(cell);
    if (group) group.push(intent);
    else destinations.set(cell, [intent]);
  }
  for (const a of moving) {
    const shared = destinations.get(key(a.target))!;
    if (shared.length > 1)
      return fail(
        "same-cell",
        "同じマスへの同時進入です。待機や経路でタイミングを調整してください。",
        shared.map((i) => i.person.id),
        [a.target],
      );
    const occupant = occupied.get(key(a.target));
    if (occupant)
      return fail(
        "occupied",
        "ステップ開始時に人物がいるマスには進めません。位置交換・追従する連鎖移動も禁止です。",
        [a.person.id, occupant.id],
        [a.target],
      );
  }
  const signals = new Set<string>();
  for (const intent of intents) {
    const { person, target, complete, operating } = intent;
    if (!same(person, target)) {
      person.x = target.x;
      person.y = target.y;
      log(
        "move",
        `(${target.x}, ${target.y}) へ移動`,
        [person.id],
        [target],
        person.pc,
      );
    }
    if (operating) {
      signals.add(operating);
      log(
        "operate",
        `${index.switches.get(operating)!.name} に信号を送信`,
        [person.id],
        [target],
        person.pc,
      );
    }
    person.progress++;
    if (complete) {
      log(
        "complete",
        `命令 ${person.pc + 1} を完了`,
        [person.id],
        [target],
        person.pc,
      );
      person.pc++;
      person.progress = 0;
      person.path = null;
    }
  }
  for (const person of ordered) {
    if (!person.escaped && index.exits.has(key(person))) {
      person.escaped = true;
      log("escape", "出口に到達。脱出しました", [person.id], [person]);
    }
  }
  for (const door of stage.doors) {
    const activated =
      door.mode === "all"
        ? door.switches.every((s) => signals.has(s))
        : door.switches.some((s) => signals.has(s));
    if (activated)
      candidate.pending.push({
        at: step + 1 + door.delay,
        door: door.id,
        duration: door.duration,
      });
  }
  // Candidate door values describe passability at the *next* step's start.
  const nextStep = step + 1;
  const opening = new Map<string, number>();
  for (const signal of candidate.pending) {
    if (signal.at === nextStep)
      opening.set(
        signal.door,
        Math.max(
          opening.get(signal.door) ?? 0,
          signal.at + signal.duration - 1,
        ),
      );
  }
  let occupants: Map<string, string> | undefined;
  for (const door of candidate.doors) {
    const config = index.byDoor.get(door.id)!;
    door.until = Math.max(door.until, opening.get(door.id) ?? 0);
    const open = door.until >= nextStep;
    if (door.open && !open) {
      occupants ??= new Map(
        candidate.people.filter((p) => !p.escaped).map((p) => [key(p), p.id]),
      );
      const occupant = occupants.get(key(config));
      if (occupant || index.boxes.has(key(config)))
        return fail(
          "door-closing",
          `${config.name} が次ステップに閉じますが、マスが占有されています。`,
          occupant ? [occupant] : [],
          [config],
        );
    }
    if (open !== door.open)
      log(
        "door",
        `${config.name} は Step ${nextStep} から${open ? `開放（Step ${door.until} まで）` : "閉鎖"}`,
        [],
        [config],
        undefined,
        nextStep,
      );
    door.open = open;
  }
  candidate.pending = candidate.pending.filter((s) => s.at > nextStep);
  candidate.step = step;
  candidate.cleared = candidate.people.every((p) => p.escaped);
  if (candidate.cleared) log("clear", "全員脱出！ 計画成功");
  return { ok: true, state: commit(candidate), logs: freeze(logs) };
}
export function stepRun(run: Run): Run {
  if (run.conflict || run.state.cleared) return run;
  const result = advance(run.stage, run.plan, run.state);
  run.logs.push(...result.logs);
  for (const entry of result.logs)
    if (!["start", "complete", "move", "wait"].includes(entry.kind))
      run.important.push(entry);
  if (result.ok) {
    run.state = result.state;
    run.history.record({
      state: run.state,
      logCount: run.logs.length,
      importantCount: run.important.length,
    });
  } else run.conflict = result.conflict;
  return run;
}
/** First discard a failed attempt, otherwise restore one committed step. */
export function rewindRun(run: Run): boolean {
  const frame = run.conflict ? run.history.current : run.history.undo();
  if (!frame) return false;
  run.conflict = null;
  run.state = frame.state;
  run.logs.length = frame.logCount;
  run.important.length = frame.importantCount;
  return true;
}
export function commandText(command: Command): string {
  const arrows: Record<Direction, string> = {
    up: "↑ 上",
    right: "→ 右",
    down: "↓ 下",
    left: "← 左",
  };
  switch (command.kind) {
    case "move":
      return `${arrows[command.direction]}へ ${command.count} マス`;
    case "go":
      return `(${command.x}, ${command.y}) まで自動移動`;
    case "interact":
      return `スイッチ ${command.target.toUpperCase()} を操作`;
    case "wait":
      return `${command.steps} ステップ待機`;
    case "until": {
      const c = command.condition;
      return c.kind === "door"
        ? `扉が${c.open ? "開く" : "閉じる"}まで待機`
        : c.kind === "escaped"
          ? `${c.actor} の脱出を待機`
          : `${c.actor} が (${c.x}, ${c.y}) に来るまで待機`;
    }
  }
}
