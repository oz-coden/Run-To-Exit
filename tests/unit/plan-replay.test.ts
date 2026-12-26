import { expect, it } from "vitest";
import { startRun, stepRun, type Plan } from "../../src/model";
import { collisionExample, solution, stage } from "../../src/stage";

// Trusted fixtures only. A network receiver must validate inputs before replay.
function replay(plan: Plan, attempts: number) {
  const seed = 17;
  let reference = startRun(stage, plan, seed);
  const encoded = JSON.stringify({ B: plan.B, A: plan.A });
  let replica = startRun(stage, JSON.parse(encoded), seed);
  for (let i = 0; i < attempts; i++) {
    reference = stepRun(reference);
    replica = stepRun(replica);
    expect(replica.state).toStrictEqual(reference.state);
    expect(replica.logs).toStrictEqual(reference.logs);
    expect(replica.conflict).toStrictEqual(reference.conflict);
  }
  return replica;
}

it("reproduces all nine steps from the two plans in reverse arrival order", () => {
  const run = replay(solution, 9);
  expect(run.state.cleared).toBe(true);
  expect(run.history).toHaveLength(9);
});

it("reproduces a rejected step without committing either move", () => {
  const run = replay(collisionExample, 1);
  expect(run.conflict).not.toBeNull();
  expect(run.state).toBe(run.initial);
  expect(run.history).toHaveLength(0);
});
