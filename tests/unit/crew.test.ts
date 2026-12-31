import { expect, it } from "vitest";
import { localPair } from "@simpludify/network";
import { squad, trio } from "../fixtures/crew";
import {
  emptyPlan,
  findPath,
  initialWorld,
  startRun,
  stepRun,
  rewindRun,
  type Plan,
  type Command,
} from "../../src/model";
import { planningRoom } from "../../src/planning-room";
import { planSchema } from "../../src/plans";
import { reviseRun, futurePlan } from "../../src/timeline";
import { resume } from "../../src/interruption";
for (const room of [trio, squad]) {
  const { stage, solution } = room;
  const solve = (plan: Plan) => {
    const run = startRun(stage, planSchema(stage).plan(plan));
    for (let i = 0; i < 15 && !run.state.cleared && !run.conflict; i++)
      stepRun(run);
    return run;
  };
  it(
    stage.title +
      " supports a solution, a separate challenge and atomic failures",
    () => {
      const run = solve(solution);
      expect(run.conflict).toBeFalsy();
      expect(run.state.cleared).toBe(true);
      expect(run.state.step).toBe(room.target);
      expect(room.qualifies(run.logs)).toBe(false);
      const alt = structuredClone(solution);
      if (room === trio) alt.A.splice(2, 0, { kind: "wait", steps: 1 });
      else alt.B.splice(1, 0, { kind: "wait", steps: 2 });
      const bonus = solve(alt);
      expect(bonus.state.cleared).toBe(true);
      expect(room.qualifies(bonus.logs)).toBe(true);
      const failed = solve(room.failure);
      expect(failed.conflict?.kind).toBe(
        room === trio ? "blocked" : "trait-required",
      );
      expect(failed.state.step).toBe(1);
      expect(failed.state.boxes[0]?.x).toBe(room === squad ? 4 : undefined);
      expect(rewindRun(failed)).toBe(true);
      expect(failed.conflict).toBeFalsy();
    },
  );
  it(stage.title + " requires each seat to approve the current plan", () => {
    const server = planningRoom(stage, "crew");
    const ports = stage.people.map((actor) => {
      const [client, host] = localPair<string>((s) => s);
      server.connect(actor.id, host);
      return client;
    });
    let revision = ports.length;
    for (const [i, client] of ports.entries()) {
      const actor = stage.people[i].id;
      client.send(
        JSON.stringify({
          attempt: "crew",
          kind: "edit",
          actor,
          program: solution[actor],
          revision: revision++,
          request: 1,
        }),
      );
    }
    for (const client of ports) {
      expect(server.replay()).toBeNull();
      client.send(
        JSON.stringify({
          attempt: "crew",
          kind: "ready",
          revision: revision++,
          request: 2,
        }),
      );
    }
    expect(server.replay()?.plan).toEqual(solution);
    server.dispose();
  });
}
it("applies the same narrow passage rule to directional and automatic moves, regardless of ID", () => {
  const s = structuredClone(trio.stage);
  s.people[0].traits = [];
  const world = initialWorld(s);
  expect(findPath(s, world, world.people[0], { x: 4, y: 2 })).toBeNull();
  for (const command of [
    { kind: "go", x: 4, y: 2 },
    { kind: "move", direction: "right", count: 1 },
  ] as Command[]) {
    const plan = emptyPlan(s);
    plan.A = [command];
    const r = startRun(s, plan);
    stepRun(r);
    expect(r.conflict).toBeTruthy();
  }
  s.people[0].traits = ["strong", "small"];
  s.people.reverse();
  const r = startRun(s, { ...emptyPlan(s), A: [{ kind: "go", x: 4, y: 2 }] });
  stepRun(r);
  expect(r.state.people.find((p) => p.id === "A")?.x).toBe(3);
});
it("rejects a heavy push without strength and rolls back the other three people", () => {
  const s = structuredClone(squad.stage);
  s.people[1].traits = ["operator"];
  const run = startRun(s, squad.solution);
  const before = run.state;
  stepRun(run);
  expect(run.conflict?.actors).toEqual(["B"]);
  expect(run.state).toBe(before);
});
it("keeps the fourth person's condition, movable box and both gates across editing and reload", () => {
  const { stage, solution } = squad;
  const run = startRun(stage, solution);
  stepRun(run);
  stepRun(run);
  const future = futurePlan(run);
  future.D = [
    { kind: "until", condition: { kind: "escaped", actor: "C" } },
    { kind: "move", direction: "right", count: 6 },
  ];
  const changed = reviseRun(run, future);
  expect(changed.state.boxes).toEqual(run.state.boxes);
  const saved = resume(stage, {
    selected: "D",
    speed: 1,
    draft: { plan: solution, seed: 0 },
    run: { plan: changed.plan, seed: 0, step: 2, conflict: false },
    editing: null,
  });
  expect(saved.run?.state).toEqual(changed.state);
  rewindRun(changed);
  expect(changed.state.boxes[0].x).toBe(4);
  stepRun(changed);
  expect(changed.state.boxes[0].x).toBe(5);
  for (let i = 0; i < 15 && !changed.state.cleared; i++) stepRun(changed);
  expect(changed.state.cleared).toBe(true);
});
it("supports a four-person rotation and rejects an opposite exchange", () => {
  const s = structuredClone(squad.stage);
  s.rows = s.rows.map((row, y) => (y === 2 ? "#.........#" : row));
  s.people.forEach((p, i) => {
    p.x = [1, 2, 2, 1][i];
    p.y = [1, 1, 2, 2][i];
  });
  const plan: Plan = { A: [], B: [], C: [], D: [] };
  (["right", "down", "left", "up"] as const).forEach(
    (direction, i) =>
      (plan[s.people[i].id] = [{ kind: "move", direction, count: 1 }]),
  );
  const run = startRun(s, plan);
  stepRun(run);
  expect(run.state.step).toBe(1);
  const swap = startRun(s, { ...plan, B: plan.C, C: [], D: [] });
  stepRun(swap);
  expect(swap.conflict?.kind).toBe("occupied");
  expect(swap.state.step).toBe(0);
});
