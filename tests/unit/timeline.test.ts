import { expect, it, vi } from "vitest";
import {
  startRun,
  stepRun,
  rewindRun,
  type Plan,
  type Command,
  emptyPlan,
} from "../../src/model";
import {
  futurePlan,
  committedActions,
  reviseRun,
  replayTo,
} from "../../src/timeline";
import {
  actionAt,
  editAction,
  scheduleAction,
  undoAction,
  visibleLength,
} from "../../src/actions";
import { Playback } from "../../src/playback";
import { stage, solution, collisionExample } from "../../src/stage";
import { draftCodec } from "../../src/plans";

const right = (count: number): Command => ({
  kind: "move",
  direction: "right",
  count,
});
const up: Command = { kind: "move", direction: "up", count: 1 };
const wait = (steps: number): Command => ({ kind: "wait", steps });
const wide = {
  ...stage,
  rows: Array(5).fill(".".repeat(25)),
  people: [{ ...stage.people[0], x: 1, y: 3 }],
  exits: [],
  doors: [],
  switches: [],
};
const route = (plan: Plan, steps: number) => {
  const run = startRun(wide, plan, 13);
  for (let n = 0; n < steps; n++) stepRun(run);
  return run;
};
it("edits only action 7 after committing 4 of 10, then rewinds across the edit", () => {
  const old = route({ A: [right(10)] }, 4);
  const edit = futurePlan(old);
  expect(edit.A).toEqual([right(6)]);
  edit.A = editAction(edit.A, 2, up);
  const next = reviseRun(old, edit);
  expect(next.plan.A).toEqual([right(6), up, right(3)]);
  expect(old.plan.A).toEqual([right(10)]);
  edit.A.length = 0;
  expect(next.seed).toBe(13);
  expect(next.state).toEqual(old.state);
  rewindRun(next);
  for (let i = 3; i < 10; i++) stepRun(next);
  expect(next.state.people[0]).toMatchObject({ x: 10, y: 2 });
  expect(next.state).toEqual(route(next.plan, 10).state);
  expect(next.logs).toEqual(route(next.plan, 10).logs);
});
it("inserts and removes one action without mutating the program or predicting dynamic duration", () => {
  const prog: Command[] = [right(3), { kind: "go", x: 8, y: 3 }, up];
  expect(editAction(prog, 1, null)).toEqual([right(2), ...prog.slice(1)]);
  expect(editAction(prog, 1, wait(1), true)).toEqual([
    right(1),
    wait(1),
    right(2),
    ...prog.slice(1),
  ]);
  expect(editAction(prog, 3, null)).toEqual([right(3), up]);
  expect(actionAt(prog, 4)).toBeUndefined();
  expect(() => editAction(prog, 4, up)).toThrow();
  expect(prog[0]).toEqual(right(3));
});
it("materializes just the remaining turns on a running route and leaves the other actor's route alone", () => {
  const old = startRun(stage, solution);
  for (let n = 0; n < 3; n++) stepRun(old);
  const edit = futurePlan(old);
  expect(edit.A).toEqual([right(4)]);
  expect(reviseRun(old, edit)).toBe(old);
  edit.A = editAction(edit.A, 1, wait(1), true);
  const next = reviseRun(old, edit);
  expect(next.plan.B).toEqual(solution.B);
  expect(next.state.step).toBe(3);
  expect(next.state.doors).toEqual(old.state.doors);
  expect(next.state.people[0]).toMatchObject({
    x: 4,
    y: 3,
    path: null,
    progress: 0,
  });
  expect(stepRun(next).state.people[0].x).toBe(5);
  expect(stepRun(next).state.people[0].x).toBe(5);
  expect(old.state.people[0].path).toHaveLength(6);
  let value = "";
  const store = {
    getItem: () => value,
    setItem: (_: string, s: string) => {
      value = s;
    },
  };
  const codec = draftCodec(stage);
  codec.save(store, next.plan, next.seed);
  expect(codec.load(store)?.plan).toEqual(next.plan);
});
it("keeps delayed signals, executed waits and idle time when replacing an open condition", () => {
  const delayed = { ...stage, doors: [{ ...stage.doors[0], delay: 3 }] };
  const old = startRun(delayed, {
    A: [
      solution.A[0],
      { kind: "until", condition: { kind: "door", door: "gate", open: true } },
    ],
    B: [solution.B[0]],
  });
  for (let n = 0; n < 3; n++) stepRun(old);
  const edit = futurePlan(old);
  expect(edit.A[0].kind).toBe("until");
  edit.A = [right(1)];
  edit.B = [right(1)];
  const next = reviseRun(old, edit);
  expect(next.state.pending).toEqual(old.state.pending);
  expect(next.plan.A[1]).toEqual(wait(2));
  expect(next.plan.B[1]).toEqual(wait(2));
  stepRun(next);
  expect(next.state.people.map((p) => p.x)).toEqual([3, 3]);
  expect(next.state.doors[0].open).toBe(true);
});
it("keeps the edit paused and isolated, validates before committing, and repairs a conflict in place", () => {
  const playback = new Playback(
    stage,
    { plan: collisionExample, seed: 7 },
    vi.fn(),
  );
  playback.step();
  const before = playback.run!;
  expect(before.conflict?.kind).toBe("same-cell");
  playback.beginEdit();
  playback.editing!.A = [];
  playback.toggle();
  playback.step();
  playback.restart();
  playback.rewind();
  playback.advance(5);
  expect(playback.run).toBe(before);
  playback.finishEdit(false);
  expect(playback.run?.conflict).toBeTruthy();
  playback.beginEdit();
  playback.editing!.A = [wait(101)];
  expect(() => playback.finishEdit(true)).toThrow();
  expect(playback.run).toBe(before);
  playback.editing!.A = [right(1)];
  playback.finishEdit(true);
  expect(playback.paused).toBe(true);
  expect(playback.run?.logs).toEqual([]);
  expect(playback.run?.conflict).toBeNull();
  playback.step();
  expect(playback.world.people.map(({ x, y }) => [x, y])).toEqual([
    [3, 3],
    [2, 4],
  ]);
});
it("seeks outside the history ring, including idle actors, without intermediate notifications", () => {
  const notify = vi.fn();
  const p = new Playback(stage, { plan: emptyPlan(stage), seed: 12 }, notify);
  for (let i = 0; i < 450; i++) p.step();
  notify.mockClear();
  p.seek(-1);
  p.seek(451);
  p.seek(3.5);
  expect(notify).not.toHaveBeenCalled();
  p.seek(121);
  expect(notify).toHaveBeenCalledTimes(1);
  expect(p.world.step).toBe(121);
  p.beginEdit();
  p.editing!.A = [right(1)];
  p.finishEdit(true);
  expect(p.run!.plan.A).toEqual([wait(100), wait(21), right(1)]);
  expect(p.world.people[0].x).toBe(2);
  p.step();
  expect(p.world.people[0].x).toBe(3);
  p.seek(0);
  expect(p.world.step).toBe(0);
  expect(p.run!.logs).toHaveLength(0);
});
it("blocks changes to escaped actors, overflow and future seeks", () => {
  const r = startRun(stage, solution);
  for (let i = 0; i < 7; i++) stepRun(r);
  const future = futurePlan(r);
  future.A = [up];
  expect(() => reviseRun(r, future)).toThrow("脱出済み");
  expect(() => replayTo(r, 8)).toThrow();
  expect(() =>
    editAction(
      Array.from({ length: 50 }, (_, i) => (i % 2 ? up : right(1))),
      0,
      wait(1),
      true,
    ),
  ).toThrow("50");
});

it("preserves command boundaries, even when the revised direction matches a completed move", () => {
  const old = route({ A: [right(1), up] }, 1);
  const next = reviseRun(old, { A: [right(1)] });
  expect(next.plan.A).toEqual([right(1), right(1)]);
  expect(next.logs).toEqual(old.logs);
  expect(next.state.people[0].pc).toBe(1);
  expect(stepRun(next).state.people[0].x).toBe(3);
});

it("keeps a conflict when the same action is selected again beside a matching command", () => {
  const down = collisionExample.A[0];
  const run = startRun(stage, { A: [down, down], B: [up] });
  stepRun(run);
  expect(run.conflict?.kind).toBe("same-cell");
  const edit = futurePlan(run);
  edit.A = editAction(edit.A, 0, { ...down });
  const revised = reviseRun(run, edit);
  expect(revised.conflict?.kind).toBe("same-cell");
  expect(revised).toBe(run);
  expect(edit.A).toEqual([down, down]);
});

it("allows a full detailed command to replace one action in a long wait", () => {
  const old = route({ A: [wait(10)] }, 4);
  const edit = futurePlan(old);
  edit.A = editAction(edit.A, 2, right(2));
  const next = reviseRun(old, edit);
  expect(next.plan.A).toEqual([wait(6), right(2), wait(3)]);
  for (let n = 4; n < 8; n++) stepRun(next);
  expect(next.state.people[0].x).toBe(3);
  expect(next.state.step).toBe(8);
});

it("reads actions at either edge of the visible window, including turns in a route", () => {
  const run = route({ A: [{ kind: "go", x: 8, y: 1 }, wait(2)] }, 10);
  const history = committedActions(run, 2, 10);
  expect(history.get(1)).toBeUndefined();
  expect(history.get(2)?.get("A")).toEqual(up);
  expect(history.get(3)?.get("A")).toEqual(right(1));
  expect(history.get(9)?.get("A")).toEqual(right(1));
  expect(history.get(10)?.get("A")).toEqual(wait(2));
  expect(committedActions(run, 6, 6).get(6)?.get("A")).toEqual(right(1));
  rewindRun(run);
  expect(committedActions(run, 10, 14).size).toBe(0);
});

it("never turns failed, idle or post-escape steps into movement", () => {
  const failed = startRun(stage, collisionExample);
  stepRun(failed);
  expect(committedActions(failed, 1, 1).size).toBe(0);
  const run = startRun(stage, solution);
  for (let i = 0; i < 9; i++) stepRun(run);
  const steps = committedActions(run, 1, 9);
  expect(steps.get(1)?.get("B")).toMatchObject({
    kind: "interact",
    target: "s2",
  });
  expect(steps.get(7)?.get("A")).toEqual(right(1));
  expect(steps.get(8)?.has("A")).toBe(false);
  expect(steps.get(9)?.get("B")).toEqual(right(1));
  const idle = route({ A: [{ kind: "go", x: 1, y: 3 }] }, 3);
  expect(committedActions(idle, 1, 3).get(1)?.get("A")).toMatchObject({
    kind: "go",
  });
  expect(committedActions(idle, 2, 3).size).toBe(0);
});

it("pads a selected start time without committing the preview or guessing a route length", () => {
  const base = [right(2), wait(98)];
  expect(scheduleAction(base, 105, up)).toEqual([
    right(2),
    wait(100),
    wait(3),
    up,
  ]);
  expect(base).toEqual([right(2), wait(98)]);
  expect(scheduleAction([right(3)], 1, up)).toEqual([right(1), up, right(1)]);
  expect(scheduleAction([], 0, up)).toEqual([up]);
  expect(() => scheduleAction([{ kind: "go", x: 3, y: 3 }], 1, up)).toThrow(
    /未確定/,
  );
  expect(() =>
    scheduleAction(
      [{ kind: "until", condition: { kind: "escaped", actor: "B" } }],
      1,
      up,
    ),
  ).toThrow(/未確定/);
  expect(() => scheduleAction([], 5000, up)).toThrow(/50命令/);
});

it("lets a player trim an expanded route one action at a time, enforcing the limit on apply", () => {
  const original: Plan = {
    A: [{ kind: "go", x: 1, y: 6 }, ...Array(49).fill(wait(1))],
    B: [],
  };
  const player = new Playback(stage, { plan: original, seed: 0 }, vi.fn());
  player.step();
  player.beginEdit();
  const tail = () => player.editablePlan.A;
  const remove = () => player.setCommands("A", editAction(tail(), 0, null));
  expect(tail()).toHaveLength(51);
  expect(() => editAction(tail(), 0, up, true)).toThrow(/50命令/);
  expect(() => scheduleAction(tail(), 52, up)).toThrow(/50命令/);
  remove();
  expect(tail()).toHaveLength(51);
  expect(tail()[0]).toEqual({ kind: "move", direction: "down", count: 1 });
  remove();
  expect(tail()).toHaveLength(50);
  expect(() => player.finishEdit(true)).toThrow(/50命令/);
  expect(player.run!.plan).toEqual(original);
  expect(player.editing).toBeDefined();
  remove();
  expect(tail()).toHaveLength(49);
  player.finishEdit(true);
  expect(player.run!.plan.A).toHaveLength(50);
  expect(player.world.step).toBe(1);
});

it("undoes the final action without guessing the duration of an earlier automatic route", () => {
  const go: Command = { kind: "go", x: 4, y: 2 };
  const program = [right(2), go, wait(2)];
  expect(visibleLength(program)).toBe(3);
  const shortened = undoAction(program);
  expect(shortened).toEqual([right(2), go, wait(1)]);
  expect(undoAction(undoAction(shortened))).toEqual([right(2)]);
  expect(program).toEqual([right(2), go, wait(2)]);
});
