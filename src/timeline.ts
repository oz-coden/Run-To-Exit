import { checkCommandLimit, planSchema, waitLimit } from "./plans";
import { replaySteps } from "./model/run";
import { sameProgram, repeat, duration, appendAction } from "./actions";
import {
  directions,
  type Command,
  type Direction,
  type PersonState,
  type Point,
  type Plan,
  type Run,
} from "./model";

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
  for (; waited > 0; waited -= waitLimit) {
    before.push({ kind: "wait", steps: Math.min(waited, waitLimit) });
    checkCommandLimit(before);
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
    checkCommandLimit(program);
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
