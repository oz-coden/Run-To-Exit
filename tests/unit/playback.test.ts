import { expect, it, vi } from "vitest";
import { emptyPlan } from "../../src/model";
import { Playback } from "../../src/playback";
import { stage, collisionExample, solution } from "../../src/stage";

it("owns pacing, pauses on conflict and rewinds before resuming", () => {
  const notify = vi.fn();
  const playback = new Playback(
    stage,
    () => ({ plan: collisionExample, seed: 7 }),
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
    () => ({ plan: emptyPlan(stage), seed: 0 }),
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
    () => ({ plan: emptyPlan(stage), seed: 0 }),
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
  const playback = new Playback(stage, () => ({ plan, seed: 0 }), notify);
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
  const playback = new Playback(stage, () => ({ plan, seed: 0 }), notify);
  playback.restart();
  for (let i = 0; i < 200; i++) playback.advance(0.65);
  playback.toggle();
  playback.advance(0.65);
  expect(playback.run?.conflict?.step).toBe(201);
  expect(playback.world.step).toBe(200);
  expect(playback.paused).toBe(true);
  expect(notify).toHaveBeenLastCalledWith("step");
});
