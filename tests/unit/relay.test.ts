import { it, expect } from "vitest";
import { second, chapter, unlocked, completed } from "../../src/chapter";
import {
  startRun,
  stepRun,
  rewindRun,
  type Plan,
  type Command,
  type Direction,
} from "../../src/model";
const move =
  (direction: Direction) =>
  (count: number): Command => ({ kind: "move", direction, count });
const r = move("right"),
  l = move("left"),
  d = move("down"),
  u = move("up");
const w: Command = { kind: "wait", steps: 1 },
  op: Command = { kind: "interact", target: "s1" };
const alternate: Plan[] = [
  {
    A: second.rooms[0].solution.A,
    B: [{ kind: "interact", target: "s2" }, l(4), w, l(2)],
  },
  { A: second.rooms[1].solution.A, B: [r(3), d(1), u(1), r(4)] },
  { A: [l(1), u(2), r(7)], B: [w, d(2), r(2), u(2), r(4)] },
  { A: [r(4)], B: [r(1), d(1), r(2), u(1), r(5)] },
  { A: [r(2), u(1), r(1), l(1), r(6)], B: [l(5), d(1), op, u(1), l(5)] },
];
second.rooms.forEach((room, i) => {
  function play(plan: Plan) {
    const run = startRun(room.stage, plan);
    while (!run.state.cleared && !run.conflict && run.state.step < 25)
      stepRun(run);
    return run;
  }
  it(room.stage.title, () => {
    const run = play(room.solution);
    expect(run.conflict).toBeFalsy();
    expect(run.state.cleared).toBe(true);
    expect(run.state.step).toBe(room.target);
    expect(room.qualifies(run.logs)).toBe(false);
    expect(play(room.failure).conflict).toBeTruthy();
    const bonus = play(alternate[i]);
    expect(bonus.conflict).toBeFalsy();
    expect(bonus.state.cleared).toBe(true);
    expect(room.qualifies(bonus.logs)).toBe(true);
  });
});
it("opens the second chapter with four first chapter clears", () => {
  const done = new Set(chapter.required);
  expect(unlocked(second.rooms[0], done)).toBe(false);
  done.add(chapter.rooms[4].stage.id);
  expect(unlocked(second.rooms[0], done)).toBe(true);
  expect(completed(done, second)).toBe(false);
});
it("rewinds a pressure plate and a crate together", () => {
  const room = second.rooms[2],
    run = startRun(room.stage, room.solution);
  stepRun(run);
  stepRun(run);
  const held = run.state;
  expect(held.boxes[0].x).toBe(5);
  expect(held.doors[0].open).toBe(true);
  rewindRun(run);
  expect(run.state.boxes[0].x).toBe(4);
  expect(run.state.doors[0].open).toBe(false);
  stepRun(run);
  expect(run.state).toEqual(held);
});

it("rejects a simultaneous arrival in the box destination but allows a person to leave", () => {
  const stage = structuredClone(second.rooms[2].stage);
  const b = stage.people[1];
  b.x = 4;
  b.y = 3;
  const run = startRun(stage, { A: [r(1)], B: [d(1)] });
  stepRun(run);
  expect(run.conflict?.kind).toBe("same-cell");
  expect(run.state.boxes[0].x).toBe(3);
  expect(run.state.step).toBe(0);
  const other = structuredClone(stage);
  other.people[1].y = 4;
  const follow = startRun(other, { A: [r(1)], B: [u(1)] });
  stepRun(follow);
  expect(follow.state.boxes[0].x).toBe(4);
  expect(follow.state.people[1].y).toBe(3);
});
it("does not let auto-routing push a crate", () => {
  const run = startRun(second.rooms[2].stage, {
    A: [{ kind: "go", x: 3, y: 4 }],
    B: [],
  });
  stepRun(run);
  expect(run.conflict?.kind).toBe("unreachable");
  expect(run.state.boxes[0].x).toBe(3);
});
