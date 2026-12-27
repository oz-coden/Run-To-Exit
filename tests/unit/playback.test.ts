import { expect, it, vi } from "vitest";
import { emptyPlan } from "../../src/model";
import { Playback } from "../../src/playback";
import { stage, collisionExample, solution } from "../../src/stage";

it("owns pacing, pauses on conflict and rewinds before resuming", () => {
  const notify = vi.fn();
  const playback = new Playback(
    stage,
    { plan: collisionExample, seed: 7 },
    notify,
  );
  playback.advance(1);
  expect(playback.run).toBeNull();
  playback.toggle();
  playback.speed = 2;
  playback.advance(0.325);
  expect(playback.run?.seed).toBe(7);
  for (let i = 0; i < 50 && !playback.paused; i++) playback.advance(0.325);
  expect(playback.run?.conflict).toBeTruthy();
  expect(playback.paused).toBe(true);
  const world = playback.world;
  playback.rewind();
  expect(playback.run?.conflict).toBeNull();
  expect(playback.world).toBe(world);
  expect(notify).toHaveBeenLastCalledWith("rewind");
  playback.step();
  expect(playback.run?.conflict).toBeTruthy();
});
it("discards elapsed time on restart and only caps automatic playback", () => {
  const notify = vi.fn();
  const playback = new Playback(
    stage,
    { plan: emptyPlan(stage), seed: 0 },
    notify,
  );
  playback.restart();
  playback.advance(0.6);
  playback.restart();
  playback.advance(0.05);
  expect(playback.world.step).toBe(0);
  for (let i = 0; i < 201; i++) playback.advance(0.65);
  expect(playback.world.step).toBe(200);
  expect(notify).toHaveBeenLastCalledWith("limit");
  playback.step();
  expect(playback.world.step).toBe(201);
  playback.rewind();
  expect(playback.world.step).toBe(200);
  expect(playback.paused).toBe(true);
});

it("resumes between automatic checkpoints and pauses again after rewinding across one", () => {
  const notify = vi.fn();
  const playback = new Playback(
    stage,
    { plan: emptyPlan(stage), seed: 0 },
    notify,
  );
  playback.restart();
  for (let i = 0; i < 200; i++) playback.advance(0.65);
  playback.toggle();
  for (let i = 0; i < 199; i++) playback.advance(0.65);
  expect(playback.world.step).toBe(399);
  expect(playback.paused).toBe(false);
  playback.advance(0.65);
  expect(playback.world.step).toBe(400);
  expect(playback.paused).toBe(true);
  expect(notify).toHaveBeenLastCalledWith("limit");
  playback.rewind();
  playback.toggle();
  playback.advance(0.65);
  expect(playback.world.step).toBe(400);
  expect(playback.paused).toBe(true);
  expect(notify).toHaveBeenLastCalledWith("limit");
});

it("reports a clear on step 200 instead of a checkpoint pause", () => {
  const plan = emptyPlan(stage);
  for (const id of Object.keys(solution))
    plan[id] = [
      { kind: "wait", steps: 100 },
      { kind: "wait", steps: 91 },
      ...solution[id],
    ];
  const notify = vi.fn();
  const playback = new Playback(stage, { plan, seed: 0 }, notify);
  playback.restart();
  for (let i = 0; i < 200; i++) playback.advance(0.65);
  expect(playback.world).toMatchObject({ step: 200, cleared: true });
  expect(playback.paused).toBe(true);
  expect(notify).toHaveBeenLastCalledWith("step");
});

it("reports a conflict after resuming from a checkpoint", () => {
  const plan = emptyPlan(stage);
  for (const id of Object.keys(collisionExample))
    plan[id] = [
      { kind: "wait", steps: 100 },
      { kind: "wait", steps: 100 },
      ...collisionExample[id],
    ];
  const notify = vi.fn();
  const playback = new Playback(stage, { plan, seed: 0 }, notify);
  playback.restart();
  for (let i = 0; i < 200; i++) playback.advance(0.65);
  playback.toggle();
  playback.advance(0.65);
  expect(playback.run?.conflict?.step).toBe(201);
  expect(playback.world.step).toBe(200);
  expect(playback.paused).toBe(true);
  expect(notify).toHaveBeenLastCalledWith("step");
});

it("applies a revision to a matching restart draft and keeps the committed run isolated", () => {
  const playback = new Playback(stage, { plan: collisionExample, seed: 7 }, vi.fn());
  playback.step();
  const original = playback.run!;
  playback.beginEdit();
  playback.setCommands("A", [{ kind: "wait", steps: 1 }]);
  expect(playback.draft.plan).toEqual(collisionExample);
  expect(playback.loadDraft(solution)).toBe(false);
  playback.finishEdit(true);
  const revised = playback.run!;
  expect(original.conflict?.kind).toBe("same-cell");
  expect(revised.conflict).toBeNull();
  expect(playback.draft).toEqual({ plan: revised.plan, seed: 7 });
  expect(playback.draftChanged).toBe(false);
  playback.setCommands("A", []);
  expect(playback.draftChanged).toBe(true);
  expect(revised.plan.A).toEqual([{ kind: "wait", steps: 1 }]);
});

it("never replaces an independent draft on cancel, failed edits or success, even if only the seed differs", () => {
  const playback = new Playback(stage, { plan: solution, seed: 7 }, vi.fn());
  playback.step();
  const original = playback.run;
  playback.loadDraft(solution, 8);
  expect(playback.draftChanged).toBe(true);
  playback.beginEdit();
  playback.setCommands("A", []);
  playback.finishEdit(false);
  expect(playback.run).toBe(original);
  playback.beginEdit();
  playback.setCommands("A", [{ kind: "wait", steps: 101 }]);
  expect(() => playback.finishEdit(true)).toThrow();
  expect(playback.run).toBe(original);
  expect(playback.editing).toBeDefined();
  playback.setCommands("A", []);
  playback.finishEdit(true);
  expect(playback.run?.plan.A).toEqual([solution.A[0]]);
  playback.restart();
  expect(playback.run).toMatchObject({ plan: solution, seed: 8 });
  expect(playback.draftChanged).toBe(false);
});

it("blocks editing an escaped person only in the remaining plan", () => {
  const playback = new Playback(stage, { plan: solution, seed: 0 }, vi.fn());
  for (let i = 0; i < 7; i++) playback.step();
  playback.beginEdit();
  expect(() => playback.setCommands("A", [])).toThrow();
  expect(playback.canEdit("B")).toBe(true);
  playback.finishEdit(false);
  playback.setCommands("A", []);
  expect(playback.draft.plan.A).toEqual([]);
  expect(playback.run?.plan.A).toEqual(solution.A);
});

it("allows shortening a long automatic route before enforcing the final plan limit", () => {
  const maze = {
    ...stage,
    rows: ["...##", "##.##", "##..#", "###.."],
    people: [{ ...stage.people[0], x: 0, y: 0 }],
    switches: [],
    doors: [],
    exits: [],
  };
  const plan = emptyPlan(maze);
  plan.A = [
    { kind: "go", x: 4, y: 3 },
    ...Array(49).fill({ kind: "wait", steps: 1 }),
  ];
  const playback = new Playback(maze, { plan, seed: 0 }, vi.fn());
  playback.step();
  playback.beginEdit();
  const tail = playback.editablePlan.A;
  expect(tail.length).toBeGreaterThan(51);
  expect(() => playback.setCommands("A", [...tail, tail[0]])).toThrow("50");
  playback.setCommands("A", tail.slice(0, -1));
  expect(() => playback.finishEdit(true)).toThrow("50");
  playback.setCommands("A", tail.slice(0, 49));
  playback.finishEdit(true);
  expect(playback.run?.plan.A).toHaveLength(50);
  expect(playback.world.step).toBe(1);
});
