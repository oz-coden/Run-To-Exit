import { commandLimit, planSchema } from "./plans";
import { replaySteps } from "./model/run";
import { sameCommand } from "./model/commands";
import {
  directions,
  type Command,
  type Direction,
  type PersonState,
  type Point,
  type Plan,
  type Run,
} from "./model";

export function sameProgram(a: Command[], b: Command[]) {
  return a.length === b.length && a.every((c, i) => sameCommand(c, b[i]));
}

// A variable-duration command has a known first action, but no known end yet.
export function duration(c: Command) {
  switch (c.kind) {
    case "move":
      return c.count;
    case "wait":
      return c.steps;
    case "interact":
      return 1;
    default:
      return null;
  }
}

function repeat(c: Command, length: number): Command {
  if (c.kind === "move") return { ...c, count: length };
  if (c.kind === "wait") return { ...c, steps: length };
  return c;
}

export type ActionSlot = { command: Command; index: number; offset: number };
export function actionAt(
  program: Command[],
  offset: number,
): ActionSlot | undefined {
  if (!Number.isSafeInteger(offset) || offset < 0) return;
  for (let index = 0; index < program.length; index++) {
    const command = program[index];
    const size = duration(command);
    if (size === null)
      return offset === 0 ? { command, index, offset } : undefined;
    if (offset < size) return { command, index, offset };
    offset -= size;
  }
}

export function appendAction(program: Command[], c: Command) {
  const prev = program.at(-1);
  if (
    c.kind === "move" &&
    prev?.kind === "move" &&
    c.direction === prev.direction &&
    c.count + prev.count <= 50
  )
    program[program.length - 1] = { ...prev, count: prev.count + c.count };
  else if (
    c.kind === "wait" &&
    prev?.kind === "wait" &&
    c.steps + prev.steps <= 100
  )
    program[program.length - 1] = { kind: "wait", steps: prev.steps + c.steps };
  else program.push(c);
}

// A blank cell is a future start time. Pad only on confirmation, and never
// guess the end of an automatic route or conditional wait.
export function scheduleAction(
  program: Command[],
  at: number,
  action: Command,
) {
  if (actionAt(program, at)) return editAction(program, at, action);
  if (!Number.isSafeInteger(at) || at < 0) throw Error("手数が不正です。");
  let gap = at;
  for (const item of program) {
    const n = duration(item);
    if (n === null) throw Error("この手の開始時刻は未確定です。");
    gap -= n;
  }
  const next = program.slice();
  while (gap > 0) {
    const last = next.at(-1);
    const available =
      last?.kind === "wait" && last.steps < 100 ? 100 - last.steps : 100;
    const steps = Math.min(gap, available);
    appendAction(next, { kind: "wait", steps });
    checkSize(next);
    gap -= steps;
  }
  appendAction(next, action);
  checkSize(next);
  return next;
}

// Split only the run containing the selected action. Do not allocate per tick.
export function editAction(
  program: Command[],
  at: number,
  replacement: Command | null,
  insert = false,
) {
  const slot = actionAt(program, at);
  if (!slot) throw new Error("指定した行動がありません。");
  const { index, command, offset } = slot;
  // Re-selecting the same action must not coalesce separate commands.
  // Command boundaries identify the failed instruction in the run log.
  if (!insert && replacement && sameCommand(repeat(command, 1), replacement))
    return program.slice();
  const rest = (duration(command) ?? 1) - offset - Number(!insert);
  const result = program.slice(0, index);
  if (offset) appendAction(result, repeat(command, offset));
  if (replacement) appendAction(result, replacement);
  if (rest) appendAction(result, repeat(command, rest));
  if (program[index + 1]) appendAction(result, program[index + 1]);
  result.push(...program.slice(index + 2));
  checkSize(result);
  return result;
}

function checkSize(program: Command[]) {
  if (program.length > commandLimit)
    throw new Error(
      `実行済みの部分を含めて1人${commandLimit}命令までです。命令を減らしてください。`,
    );
}

function moveBetween(from: Point, to: Point): Command {
  const direction = (Object.keys(directions) as Direction[]).find(
    (d) =>
      from.x + directions[d].x === to.x && from.y + directions[d].y === to.y,
  );
  if (!direction) throw new Error("移動経路が不正です。");
  return { kind: "move", direction, count: 1 };
}

// A route advances on every committed tick. Its origin is either its start
// event or the preceding tick's move. Never expand or replay the entire run.
export function committedActions(run: Run, first: number, last: number) {
  const { logs, plan } = run;
  const positions = new Map<string, Point>();
  const actions = new Map<number, Map<string, Command>>();
  let low = 0,
    high = logs.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (logs[mid].step < first - 1) low = mid + 1;
    else high = mid;
  }
  for (let i = low; i < logs.length && logs[i].step <= last; i++) {
    const { actors, command, cells, kind, step } = logs[i];
    if (command === undefined || kind === "complete") continue;
    const id = actors[0];
    const prev = positions.get(id);
    if (kind === "start" || kind === "move") positions.set(id, cells[0]);
    if (step < first) continue;
    const action = plan[id][command];
    const row = actions.get(step) ?? new Map<string, Command>();
    row.set(
      id,
      kind === "move" && action.kind === "go" && prev
        ? moveBetween(prev, cells[0])
        : action,
    );
    actions.set(step, row);
  }
  return actions;
}

function routeTail(p: PersonState) {
  const tail: Command[] = [];
  let prev = { x: p.x, y: p.y };
  for (let i = p.progress; i < p.path!.length; i++) {
    const next = p.path![i];
    appendAction(tail, moveBetween(prev, next));
    prev = next;
  }
  return tail;
}

function remaining(program: Command[], p: PersonState): Command[] {
  if (p.escaped) return [];
  if (!p.progress) return program.slice(p.pc);
  const c = program[p.pc];
  const tail =
    c.kind === "go"
      ? routeTail(p)
      : [repeat(c, (duration(c) ?? p.progress + 1) - p.progress)];
  return tail.concat(program.slice(p.pc + 1));
}

export function futurePlan(run: Run): Plan {
  return structuredClone(
    Object.fromEntries(
      run.state.people.map((p) => [p.id, remaining(run.plan[p.id], p)]),
    ),
  );
}

// Preserve exactly the elapsed part, including idle ticks after program end.
// A shortest BFS path to the current cell is a prefix of the original route
// under the same deterministic neighbor order and initial passability.
function prefix(run: Run, p: PersonState) {
  const program = run.plan[p.id];
  const before = program.slice(0, p.pc);
  const c = program[p.pc];
  let waited = 0;
  if (!c) {
    let end = 0;
    if (p.pc) {
      for (let i = run.logs.length - 1; i >= 0; i--) {
        const entry = run.logs[i];
        if (entry.kind === "complete" && entry.actors[0] === p.id) {
          end = entry.step;
          break;
        }
      }
    }
    waited = run.state.step - end;
  } else if (p.progress) {
    if (c.kind === "go") before.push({ kind: "go", x: p.x, y: p.y });
    else if (c.kind === "move") before.push({ ...c, count: p.progress });
    else waited = p.progress;
  }
  for (; waited > 0; waited -= 100) {
    before.push({ kind: "wait", steps: Math.min(waited, 100) });
    checkSize(before);
  }
  return before;
}

// Only explicit seeks outside the ring and applying a changed plan need a
// silent replay. Neither path runs the presentation, input or audio callbacks.
export function replayTo(run: Run, step: number, plan = run.plan) {
  if (!Number.isSafeInteger(step) || step < 0 || step > run.state.step)
    throw new RangeError("確定済みのステップを指定してください。");
  return replaySteps(run.stage, plan, run.seed, step);
}

export function reviseRun(run: Run, future: Plan): Run {
  if (run.state.cleared) throw new Error("脱出前まで戻してください。");
  const plan = { ...run.plan };
  let changed = false;
  for (const p of run.state.people) {
    const tail = future[p.id];
    if (sameProgram(remaining(plan[p.id], p), tail)) continue;
    if (p.escaped) throw new Error("脱出済みの人物は編集できません。");
    const program = prefix(run, p);
    // Finished commands retain their identity even if the next move is identical.
    // Only join a split run with its own remainder.
    if (p.progress && tail.length) {
      appendAction(program, tail[0]);
      program.push(...tail.slice(1));
    } else program.push(...tail);
    checkSize(program);
    plan[p.id] = program;
    changed = true;
  }
  if (!changed) return run;
  const next = replayTo(run, run.state.step, planSchema(run.stage).plan(plan));
  const { doors, pending, boxes } = next.state;
  if (
    boxes.length !== run.state.boxes.length ||
    boxes.some(({ id, x, y }, i) => {
      const b = run.state.boxes[i];
      return b.id !== id || b.x !== x || b.y !== y;
    }) ||
    doors.length !== run.state.doors.length ||
    pending.length !== run.state.pending.length ||
    doors.some(
      ({ open, until }, i) =>
        open !== run.state.doors[i].open || until !== run.state.doors[i].until,
    ) ||
    pending.some(
      ({ door, at, duration }, i) =>
        door !== run.state.pending[i].door ||
        at !== run.state.pending[i].at ||
        duration !== run.state.pending[i].duration,
    )
  )
    throw new Error("設備の状態を保持できませんでした。");
  // Only instruction cursors may change. Never publish a displaced actor.
  for (const [i, p] of run.state.people.entries()) {
    const q = next.state.people[i];
    if (q.x !== p.x || q.y !== p.y || q.escaped !== p.escaped)
      throw new Error("人物の位置を保持できませんでした。");
  }
  return next;
}
