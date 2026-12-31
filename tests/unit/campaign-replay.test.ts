import { expect, it } from "vitest";
import { allRooms } from "../../src/chapter";
import {
  advance,
  rewindRun,
  startRun,
  stepRun,
  type Run,
} from "../../src/model";
import { Playback } from "../../src/playback";
import { captureInterruption, resume } from "../../src/interruption";
import { futurePlan, reviseRun } from "../../src/timeline";

function expectSameAttempt(actual: Run, expected: Run) {
  expect(actual.state).toEqual(expected.state);
  expect(actual.logs).toEqual(expected.logs);
  expect(actual.important).toEqual(expected.important);
  expect(actual.conflict).toEqual(expected.conflict);
}

function checkResumeAndEdit(player: Playback) {
  const run = player.run!;
  const id = run.state.people.find((p) => !p.escaped)!.id;
  const saved = captureInterruption(player, id)!;
  const restored = resume(run.stage, structuredClone(saved)).run!;
  expectSameAttempt(restored, run);

  const tail = futurePlan(restored);
  tail[id].unshift({ kind: "wait", steps: 1 });
  const revised = reviseRun(restored, tail);
  expect(revised.state.step).toBe(run.state.step);
  expect(revised.conflict).toBeNull();
  const replay = startRun(run.stage, revised.plan, run.seed);
  for (let i = 0; i < run.state.step; i++) stepRun(replay);
  expectSameAttempt(revised, replay);
}

for (const { stage, solution, failure } of allRooms) {
  it(
    stage.title +
      " replays each success and failure step after rewind, resume and editing",
    () => {
      for (const plan of [solution, failure]) {
        const player = new Playback(stage, { plan, seed: 13 }, () => {});
        for (
          let i = 0;
          i < 40 && !player.world.cleared && !player.run?.conflict;
          i++
        ) {
          const before = player.world;
          // A detached world exercises the uncached path independently of Playback.
          const expected = advance(stage, plan, structuredClone(before));
          const previousLogs = player.run?.logs.length ?? 0;
          player.step();
          const run = player.run!;
          expect(run.state).toEqual(expected.state);
          expect(run.logs.slice(previousLogs)).toEqual(expected.logs);
          expect(run.conflict).toEqual(expected.ok ? null : expected.conflict);

          const logs = run.logs.slice();
          expect(rewindRun(run)).toBe(true);
          expect(run.state).toEqual(before);
          stepRun(run);
          expect(run.state).toEqual(expected.state);
          expect(run.logs).toEqual(logs);
          expect(run.conflict).toEqual(expected.ok ? null : expected.conflict);
          if (!run.state.cleared) checkResumeAndEdit(player);
        }
        expect(player.world.cleared).toBe(plan === solution);
        expect(!!player.run?.conflict).toBe(plan === failure);
      }
    },
  );
}
