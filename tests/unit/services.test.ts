import { localPair } from "@simpludify/network";
import { expect, it } from "vitest";
import {
  emptyPlan,
  initialWorld,
  rewindRun,
  startRun,
  stepRun,
} from "../../src/model";
import { draftCodec, planSchema, rulesVersion } from "../../src/plans";
import { planningRoom } from "../../src/planning-room";
import { collisionExample, solution, stage } from "../../src/stage";

it("validates a saved draft before replacing anything, including the stage and rules", () => {
  let data: string | null = null;
  const store = {
    getItem: () => data,
    setItem: (_: string, value: string) => {
      data = value;
    },
  };
  const saves = draftCodec(stage);
  expect(saves.load(store)).toBeNull();
  saves.save(store, solution, 42);
  expect(saves.load(store)).toMatchObject({ seed: 42, plan: solution });
  const original = JSON.parse(String(data));
  expect(original.data.rules).toBe(rulesVersion);
  data = JSON.stringify({ ...original, data: { ...original.data, rules: 1 } });
  expect(saves.load(store)).toMatchObject({ seed: 42, plan: solution });
  for (const patch of [
    { rules: rulesVersion + 1 },
    { stage: "other" },
    { revision: 2 },
    { seed: -1 },
    { plan: { A: [] } },
  ]) {
    data = JSON.stringify({
      ...original,
      data: { ...original.data, ...patch },
    });
    expect(() => saves.load(store)).toThrow();
  }
  expect(() => saves.save(store, solution, -5)).toThrow();
});

it("rejects invalid programs and unknown fields but allows blocked destinations", () => {
  const { plan } = planSchema(stage);
  const move = { kind: "move", direction: "up", count: 1 };
  for (const bad of [
    null,
    { ...move, count: 0 },
    { ...move, count: 1.5 },
    { ...move, direction: "constructor" },
    { ...move, extra: 1 },
    { kind: "wait", steps: 101 },
    { kind: "go", x: 11, y: 1 },
    { kind: "until", condition: null },
    { kind: "until", condition: { kind: "escaped", actor: "C" } },
    { kind: "interact", target: "missing" },
  ])
    expect(() => plan({ A: [bad], B: [] })).toThrow("$.A[0]");
  expect(() => plan({ A: Array(51).fill(move), B: [] })).toThrow();
  expect(() => plan({ A: [], B: [], C: [] })).toThrow();
  expect(plan({ A: [{ kind: "go", x: 0, y: 0 }], B: [] })).toBeDefined();
});

it("rewinds the world and both log views and never commits a conflict", () => {
  const run = startRun(stage, solution);
  for (let i = 0; i < 9; i++) stepRun(run);
  const final = run.state,
    logs = [...run.logs],
    important = [...run.important];
  for (let i = 0; i < 9; i++) expect(rewindRun(run)).toBe(true);
  expect(run.state).toBe(run.initial);
  expect(run.logs).toEqual([]);
  expect(run.important).toEqual([]);
  expect(rewindRun(run)).toBe(false);
  for (let i = 0; i < 9; i++) stepRun(run);
  expect(run.state).toEqual(final);
  expect(run.logs).toEqual(logs);
  expect(run.important).toEqual(important);
  const failed = stepRun(startRun(stage, collisionExample));
  expect(rewindRun(failed)).toBe(true);
  expect(failed.conflict).toBeNull();
  expect(failed.logs).toEqual([]);
  expect(failed.state).toBe(failed.initial);
});

it("bounds rewind to 200 committed steps", () => {
  const run = startRun(stage, emptyPlan(stage));
  for (let i = 0; i < 250; i++) stepRun(run);
  expect(run.history.size).toBe(201);
  for (let i = 0; i < 200; i++) expect(rewindRun(run)).toBe(true);
  expect(rewindRun(run)).toBe(false);
  expect(run.state.step).toBe(50);
});

it("rejects duplicate device identities and ambiguous doors", () => {
  const s = structuredClone(stage);
  s.switches[1].id = s.switches[0].id;
  expect(() => initialWorld(s)).toThrow(/unique/);
  const t = structuredClone(stage);
  t.doors.push({ ...t.doors[0], id: "second" });
  expect(() => initialWorld(t)).toThrow(/positions/);
});

it("binds each seat to one link, resynchronizes, and freezes a single approved plan", () => {
  const room = planningRoom(stage, "trial");
  const connect = (id: string) => {
    const [client, server] = localPair<string>((s) => s);
    const inbox: string[] = [];
    client.subscribe((text) => inbox.push(text));
    room.connect(id, server);
    return {
      client,
      current: () => JSON.parse(inbox[inbox.length - 1]),
      send(request: number, revision: number, actor?: string) {
        client.send(
          JSON.stringify({
            request,
            revision,
            attempt: "trial",
            ...(actor
              ? { kind: "edit", actor, program: solution[actor] }
              : { kind: "ready" }),
          }),
        );
        return this.current();
      },
    };
  };
  const a = connect("A"),
    b = connect("B");
  expect(a.current()).toMatchObject({ revision: 2, stage: stage.id });
  a.client.send("{");
  expect(a.current().reason).toBe("invalid");
  a.client.send(
    JSON.stringify({ attempt: "old", kind: "ready", request: 1, revision: 2 }),
  );
  expect(a.current().reason).toBe("invalid");
  expect(a.send(1, 2, "B").reason).toBe("forbidden");
  const result = a.send(2, 2, "A");
  expect(result.accepted).toBe(true);
  expect(a.send(2, 2, "A")).toEqual(result);
  expect(a.send(1, 2, "A").reason).toBe("sequence");
  expect(b.current().state.plan.A).toEqual(solution.A);
  expect(b.send(1, 2, "B").reason).toBe("stale");
  expect(a.send(3, 3).state.ready).toEqual(["A"]);
  expect(b.send(2, 4, "B").state.ready).toEqual([]);
  expect(room.replay()).toBeNull();
  expect(a.send(4, 4).reason).toBe("stale");
  const a2 = connect("A");
  expect(a.client.closed).toBe(true);
  expect(a2.current()).toMatchObject({
    revision: 5,
    state: { plan: solution },
  });
  expect(a2.send(5, 5).state.locked).toBe(false);
  expect(b.send(3, 6).state.locked).toBe(true);
  expect(b.send(4, 7, "B").reason).toBe("forbidden");
  const run = room.replay();
  if (!run) throw new Error("Expected a committed plan");
  for (let i = 0; i < 9; i++) stepRun(run);
  expect(run.state.cleared).toBe(true);
  room.dispose();
  expect(b.client.closed && a2.client.closed).toBe(true);
});

it("closes every seat before reporting a failing close listener", () => {
  const room = planningRoom(stage, "trial");
  const [a, serverA] = localPair<string>((s) => s);
  const [b, serverB] = localPair<string>((s) => s);
  room.connect("A", serverA);
  room.connect("B", serverB);
  const failure = new Error("close A");
  a.onClose(() => {
    throw failure;
  });
  expect(() => room.dispose()).toThrow(failure);
  expect(a.closed && b.closed).toBe(true);
  expect(() => room.dispose()).not.toThrow();
});

it("reports all close failures after disposing both seats", () => {
  const room = planningRoom(stage, "trial");
  const errors = [new Error("close A"), new Error("close B")];
  for (const [i, actor] of ["A", "B"].entries()) {
    const [client, server] = localPair<string>((s) => s);
    room.connect(actor, server);
    client.onClose(() => {
      throw errors[i];
    });
  }
  expect(() => room.dispose()).toThrow(expect.objectContaining({ errors }));
  expect(() => room.dispose()).not.toThrow();
});

it("delivers an accepted revision even if the sender fails during disconnect", () => {
  const room = planningRoom(stage, "trial");
  const [a, serverA] = localPair<string>((s) => s);
  const [b, serverB] = localPair<string>((s) => s);
  room.connect("A", serverA);
  room.connect("B", serverB);
  let snapshot;
  b.subscribe((text) => {
    snapshot = JSON.parse(text);
  });
  a.subscribe(() => {
    throw new Error("delivery failed");
  });
  a.onClose(() => {
    throw new Error("close A");
  });
  const message = JSON.stringify({
    attempt: "trial",
    kind: "ready",
    request: 1,
    revision: 2,
  });
  expect(() => a.send(message)).toThrow("close A");
  expect(snapshot).toMatchObject({ revision: 3, state: { ready: ["A"] } });
  room.dispose();
});
