import { it, expect } from "vitest";
import { startRun, stepRun, rewindRun, type Plan } from "../../src/model";
import type { Room, Chapter } from "../../src/chapter";
import { planSchema } from "../../src/plans";
export function playRoom(room: Room, plan: Plan) {
  const stage = room.stage;
  const run = startRun(stage, planSchema(stage).plan(plan));
  for (let step = 0; step < 20 && !run.conflict && !run.state.cleared; step++)
    stepRun(run);
  return run;
}

export function testChapter(area: Chapter, alternates: Plan[]) {
  area.rooms.forEach((room, i) => {
    it(
      room.stage.title +
        " can be solved, retried, rewound and cleared for its separate goal",
      () => {
        const run = playRoom(room, room.solution);
        expect(run.conflict, run.conflict?.message).toBeFalsy();
        expect(run.state.cleared).toBe(true);
        expect(run.state.step).toBe(room.target);
        expect(room.qualifies(run.logs)).toBe(false);
        const cleared = run.state;
        rewindRun(run);
        stepRun(run);
        expect(run.state).toEqual(cleared);
        const failed = playRoom(room, room.failure);
        expect(failed.conflict).toBeTruthy();
        const prev = failed.state;
        rewindRun(failed);
        expect(failed.state).toEqual(prev);
        const alt = playRoom(room, { ...room.solution, ...alternates[i] });
        expect(alt.conflict, alt.conflict?.message).toBeFalsy();
        expect(alt.state.cleared).toBe(true);
        expect(room.qualifies(alt.logs)).toBe(true);
      },
    );
  });
}
