import { describe, expect, it } from "vitest";
import {
  advance,
  emptyPlan,
  initialWorld,
  startRun,
  rewindRun,
  stepRun,
  type Command,
  type Plan,
  type Run,
  type Stage,
} from "../../src/model";
import { stage, solution } from "../../src/stage";
const move = (
  direction: "up" | "right" | "down" | "left",
  count = 1,
): Command => ({ kind: "move", direction, count });
const room = (): Stage => ({
  id: "fixture",
  title: "Fixture",
  rows: ["#######", "#.....#", "#.....#", "#.....#", "#.....#", "#######"],
  people: [
    { id: "A", name: "A", x: 1, y: 2, color: 0 },
    { id: "B", name: "B", x: 3, y: 2, color: 0 },
  ],
  switches: [{ id: "s", name: "S", x: 1, y: 1 }],
  doors: [
    {
      id: "d",
      name: "D",
      x: 4,
      y: 2,
      switches: ["s"],
      mode: "any",
      delay: 0,
      duration: 3,
    },
  ],
  exits: [{ x: 5, y: 2 }],
  boxes: [],
});
const ticks = (run: Run, n: number) => {
  for (let i = 0; i < n; i++) run = stepRun(run);
  return run;
};
describe("world transactions", () => {
  it("advances the shared clock with waiting and exhausted programs", () => {
    let r = startRun(room(), { A: [{ kind: "wait", steps: 3 }], B: [] });
    r = ticks(r, 2);
    expect(r.state.step).toBe(2);
    expect(r.state.people[0].pc).toBe(0);
    r = ticks(r, 3);
    expect(r.state.step).toBe(5);
    expect(r.state.people[0].pc).toBe(1);
  });
  it("commits independent simultaneous moves", () => {
    const r = stepRun(startRun(room(), { A: [move("up")], B: [move("down")] }));
    expect(r.state.people.map((p) => p.y)).toEqual([1, 3]);
    expect(r.state.step).toBe(1);
  });
  it("rejects same-destination moves and retains the exact previous state", () => {
    const r = startRun(room(), { A: [move("right")], B: [move("left")] });
    const result = advance(r.stage, r.plan, r.state);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.conflict.kind).toBe("same-cell");
    expect(result.state).toBe(r.state);
    expect(result.conflict.commands).toHaveLength(2);
    expect(result.logs.map((l) => l.kind)).toEqual(["conflict"]);
  });
  it.each([
    ["right", 3, 2],
    ["up", 2, 1],
    ["down", 2, 3],
  ] as const)("enters the cell B vacates by moving %s", (direction, x, y) => {
    const s = room();
    s.people[1].x = 2;
    const r = startRun(s, { A: [move("right")], B: [move(direction)] });
    stepRun(r);
    expect(r.conflict).toBeNull();
    expect(r.state.people).toMatchObject([
      { x: 2, y: 2 },
      { x, y },
    ]);
    const moved = r.state;
    expect(rewindRun(r)).toBe(true);
    expect(r.state).toBe(r.initial);
    expect(stepRun(r).state).toEqual(moved);
  });
  it.each([
    ["swap", [move("left")]],
    ["exhausted", []],
    ["waiting", [{ kind: "wait", steps: 1 }]],
    ["operating", [{ kind: "interact", target: "s" }]],
    ["already at the goal", [{ kind: "go", x: 2, y: 2 }]],
  ] as [string, Command[]][])(
    "rejects entry when B is %s",
    (scenario, commands) => {
      const s = room();
      s.people[1].x = 2;
      s.switches[0].x = 2;
      const r = stepRun(startRun(s, { A: [move("right")], B: commands }));
      expect(r.conflict).toMatchObject({
        kind: "occupied",
        actors: ["A", "B"],
      });
      expect(r.conflict?.cells).toHaveLength(scenario === "swap" ? 2 : 1);
      expect(r.state).toBe(r.initial);
      expect(r.logs.map((e) => e.kind)).toEqual(["conflict"]);
    },
  );
  it("retains the follower's occupancy across multiple moves and a branch", () => {
    const s = room();
    s.people[1].x = 2;
    s.people.push({ ...s.people[1], id: "C", x: 3 });
    const r = startRun(s, {
      A: [move("right")],
      B: [move("right"), move("left")],
      C: [move("down")],
    });
    stepRun(r);
    expect(r.conflict).toBeNull();
    expect(r.state.people).toMatchObject([
      { x: 2, y: 2 },
      { x: 3, y: 2 },
      { x: 3, y: 3 },
    ]);
    const base = r.state;
    for (let i = 0; i < 2; i++) {
      stepRun(r);
      expect(r.conflict).toMatchObject({
        kind: "occupied",
        actors: ["B", "A"],
      });
      expect(r.state).toBe(base);
      expect(rewindRun(r)).toBe(true);
    }
  });
  it("rolls everyone back if a leader cannot leave", () => {
    const s = room();
    s.people[1].x = 2;
    s.boxes.push({ id: "box", x: 3, y: 2 });
    const r = stepRun(startRun(s, { A: [move("right")], B: [move("right")] }));
    expect(r.conflict).toMatchObject({ kind: "blocked", actors: ["B"] });
    expect(r.state).toBe(r.initial);
  });
  it("checks the follower on a gate as the leader escapes", () => {
    const s = room();
    s.people[0].x = 2;
    s.switches[0].x = 2;
    s.doors[0].duration = 2;
    const plan = {
      A: [{ kind: "interact" as const, target: "s" }, move("right", 2)],
      B: [{ kind: "wait" as const, steps: 1 }, move("right", 2)],
    };
    const r = ticks(startRun(s, plan), 2);
    const previous = r.state;
    stepRun(r);
    expect(r.conflict).toMatchObject({ kind: "door-closing", actors: ["A"] });
    expect(r.state).toBe(previous);
    s.doors[0].duration = 3;
    const pass = ticks(startRun(s, plan), 3);
    expect(pass.conflict).toBeNull();
    expect(pass.state.people).toMatchObject([
      { x: 4, escaped: false },
      { x: 5, escaped: true },
    ]);
  });
  it.each(["wall", "outside", "box"])(
    "rejects blocked direct movement: %s",
    (type) => {
      const s = room();
      if (type === "outside") {
        s.rows[2] = "......#";
        s.people[0].x = 0;
      }
      if (type === "box") s.boxes.push({ id: "box", x: 2, y: 2 });
      const r = stepRun(
        startRun(s, { A: [move(type === "box" ? "right" : "left")], B: [] }),
      );
      expect(r.conflict?.kind).toBe("blocked");
    },
  );
  it.each([0, -1, 1.5, 7])(
    "rejects a starting cell on a wall or off the grid at x = %s",
    (x) => {
      const s = room();
      s.people[0].x = x;
      expect(() => initialWorld(s)).toThrow("Stage object outside floor");
    },
  );
  it("rolls back movement, operations, progress, signals, and logs as a whole", () => {
    const s = room();
    s.people[1].x = 5;
    const r = startRun(s, {
      A: [{ kind: "interact", target: "s" }],
      B: [move("right")],
    });
    const result = advance(s, r.plan, r.state);
    expect(result.ok).toBe(false);
    expect(result.state).toBe(r.initial);
    expect(result.state.pending).toEqual([]);
    expect(result.state.people[0].pc).toBe(0);
    expect(result.logs).toHaveLength(1);
  });
  it("applies an operation only on the following world step", () => {
    const s = room();
    const p: Plan = {
      A: [{ kind: "interact", target: "s" }],
      B: [move("right")],
    };
    const r = stepRun(startRun(s, p));
    expect(r.conflict?.kind).toBe("blocked");
    expect(r.state.doors[0].open).toBe(false);
    p.B.unshift({ kind: "wait", steps: 1 });
    const good = ticks(startRun(s, p), 2);
    expect(good.conflict).toBeNull();
    expect(good.state.people[1].x).toBe(4);
  });
  it("opens steps 6,7,8 after an operation at 5 and closes for 9", () => {
    const s = room();
    let r = startRun(s, {
      A: [
        { kind: "wait", steps: 4 },
        { kind: "interact", target: "s" },
      ],
      B: [],
    });
    r = ticks(r, 4);
    expect(r.state.doors[0].open).toBe(false);
    r = stepRun(r);
    expect(r.state.step).toBe(5);
    expect(r.state.doors[0]).toMatchObject({ open: true, until: 8 });
    r = ticks(r, 2);
    expect(r.state.doors[0].open).toBe(true);
    r = stepRun(r);
    expect(r.state.step).toBe(8);
    expect(r.state.doors[0].open).toBe(false);
  });
  it("delays door signals and keeps their complete duration", () => {
    const s = room();
    s.doors[0].delay = 2;
    let r = startRun(s, { A: [{ kind: "interact", target: "s" }], B: [] });
    r = ticks(r, 2);
    expect(r.state.doors[0].open).toBe(false);
    expect(r.state.pending).toHaveLength(1);
    r = stepRun(r);
    expect(r.state.doors[0]).toMatchObject({ open: true, until: 6 });
    r = ticks(r, 3);
    expect(r.state.doors[0].open).toBe(false);
  });
  it("rejects a closing door occupied by a person and rolls back the entire closing step", () => {
    const s = room();
    s.doors[0].duration = 2;
    let r = ticks(
      startRun(s, {
        A: [{ kind: "interact", target: "s" }, move("down")],
        B: [
          { kind: "wait", steps: 1 },
          move("right"),
          { kind: "wait", steps: 2 },
        ],
      }),
      2,
    );
    const previous = r.state;
    r = stepRun(r);
    expect(r.conflict?.kind).toBe("door-closing");
    expect(r.state).toBe(previous);
    expect(r.state.step).toBe(2);
  });
  it("accepts leaving a door on its final open step", () => {
    const s = room();
    s.doors[0].duration = 2;
    const r = ticks(
      startRun(s, {
        A: [{ kind: "interact", target: "s" }],
        B: [{ kind: "wait", steps: 1 }, move("right", 2)],
      }),
      3,
    );
    expect(r.conflict).toBeNull();
    expect(r.state.people[1].escaped).toBe(true);
    expect(r.state.doors[0].open).toBe(false);
  });
  it("aggregates duplicate and independent simultaneous signals without conflicts", () => {
    const s = room();
    s.people[1] = { ...s.people[1], x: 2, y: 1 };
    const r = stepRun(
      startRun(s, {
        A: [{ kind: "interact", target: "s" }],
        B: [{ kind: "interact", target: "s" }],
      }),
    );
    expect(r.conflict).toBeNull();
    expect(r.state.doors[0].open).toBe(true);
  });
  it("requires both stage switches in the same step", () => {
    const r = ticks(
      startRun(stage, {
        A: [{ kind: "interact", target: "s1" }],
        B: [
          { kind: "wait", steps: 1 },
          { kind: "interact", target: "s2" },
        ],
      }),
      2,
    );
    expect(r.state.doors[0].open).toBe(false);
  });
  it("evaluates conditions using start state and uses one step to release", () => {
    let r = startRun(room(), {
      A: [{ kind: "interact", target: "s" }],
      B: [
        { kind: "until", condition: { kind: "door", door: "d", open: true } },
        move("down"),
      ],
    });
    r = stepRun(r);
    expect(r.state.people[1].pc).toBe(0);
    r = stepRun(r);
    expect(r.state.people[1].pc).toBe(1);
    expect(r.state.people[1].y).toBe(2);
    r = stepRun(r);
    expect(r.state.people[1].y).toBe(3);
    expect(r.logs.some((l) => l.kind === "release" && l.step === 2)).toBe(true);
  });
  it("freezes the execution plan and stage independently of edits", () => {
    const s = room(),
      plan: Plan = { A: [move("up")], B: [] };
    const r = startRun(s, plan);
    plan.A[0] = move("down");
    s.people[0].y = 4;
    const result = stepRun(r);
    expect(result.state.people[0].y).toBe(1);
    expect(r.stage.people[0].y).toBe(2);
    expect(Object.isFrozen(r.plan.A[0])).toBe(true);
  });
  it("reproduces state, logs, and history exactly from the same inputs", () => {
    expect(ticks(startRun(stage, solution, 42), 20)).toEqual(
      ticks(startRun(stage, solution, 42), 20),
    );
  });
  it("is independent of character processing order", () => {
    const s = room(),
      reversed = structuredClone(s);
    reversed.people.reverse();
    const p = { A: [move("up")], B: [move("down")] };
    const a = advance(s, p, initialWorld(s)),
      b = advance(reversed, p, initialWorld(reversed));
    expect(a.logs).toEqual(b.logs);
    expect(
      [...a.state.people].sort((a, b) => a.id.localeCompare(b.id)),
    ).toEqual([...b.state.people].sort((a, b) => a.id.localeCompare(b.id)));
  });
  it("completes the original two-person puzzle in nine shared steps", () => {
    const r = ticks(startRun(stage, solution), 30);
    expect(r.conflict).toBeNull();
    expect(r.state.cleared).toBe(true);
    expect(r.state.step).toBe(9);
    expect(r.history.size).toBe(10);
    expect(
      r.logs.filter((l) => l.kind === "escape").map((l) => l.step),
    ).toEqual([7, 9]);
    expect(r.logs.at(-1)?.kind).toBe("clear");
  });
  it("mixes direct moves and pathfinding; unreachable paths never auto-wait", () => {
    const r = stepRun(
      startRun(stage, { A: [{ kind: "go", x: 8, y: 3 }], B: [] }),
    );
    expect(r.conflict?.kind).toBe("unreachable");
    expect(r.state.step).toBe(0);
  });
  it("does not route around people", () => {
    const s = room();
    s.people[1].x = 2;
    const r = stepRun(startRun(s, { A: [{ kind: "go", x: 3, y: 2 }], B: [] }));
    expect(r.conflict?.kind).toBe("occupied");
  });
  it("records starts/completions exactly once and conflict attempts separately from history", () => {
    const r = ticks(
      startRun(room(), { A: [move("up"), move("up")], B: [] }),
      3,
    );
    expect(r.history.size).toBe(2);
    expect(r.logs.filter((l) => l.kind === "start")).toHaveLength(1);
    expect(r.logs.filter((l) => l.kind === "complete")).toHaveLength(1);
    expect(r.logs.at(-1)?.step).toBe(2);
    expect(r.logs.at(-1)?.kind).toBe("conflict");
    expect(stepRun(r)).toBe(r);
  });
  it("starts a long move once and completes it once", () => {
    const s = room();
    const r = ticks(startRun(s, { A: [move("down", 2)], B: [] }), 2);
    expect(r.logs.filter((l) => l.kind === "start")).toHaveLength(1);
    expect(r.logs.filter((l) => l.kind === "complete")).toHaveLength(1);
  });
  it("validates command values and interaction ranges", () => {
    expect(
      stepRun(startRun(room(), { A: [move("up", 0)], B: [] })).conflict?.kind,
    ).toBe("invalid-command");
    expect(
      stepRun(
        startRun(room(), { A: [], B: [{ kind: "interact", target: "s" }] }),
      ).conflict?.kind,
    ).toBe("out-of-range");
  });
  it("supports waiting for another person or position", () => {
    const s = room();
    let r = startRun(s, {
      A: [{ kind: "until", condition: { kind: "at", actor: "B", x: 3, y: 3 } }],
      B: [move("down")],
    });
    r = stepRun(r);
    expect(r.state.people[0].pc).toBe(0);
    r = stepRun(r);
    expect(r.state.people[0].pc).toBe(1);
  });
  it("has an empty, independent initial state", () => {
    const r = startRun(stage, emptyPlan(stage));
    expect(r.state.step).toBe(0);
    expect(r.history.size).toBe(1);
    expect(r.state.people.every((p) => !p.escaped)).toBe(true);
  });
});

describe("timing boundaries and durable trace data", () => {
  it("does not release a condition from another person escaping in the same step", () => {
    const s = room();
    const r = ticks(
      startRun(s, {
        A: [
          { kind: "interact", target: "s" },
          { kind: "until", condition: { kind: "escaped", actor: "B" } },
        ],
        B: [{ kind: "wait", steps: 1 }, move("right", 2)],
      }),
      4,
    );
    expect(r.conflict).toBeNull();
    expect(r.logs.find((l) => l.kind === "release")?.step).toBe(4);
    expect(r.logs.find((l) => l.kind === "escape")?.step).toBe(3);
  });
  it("extends a door pulse to the maximum expiry without closing between pulses", () => {
    const s = room();
    const r = ticks(
      startRun(s, {
        A: [
          { kind: "interact", target: "s" },
          { kind: "interact", target: "s" },
        ],
        B: [],
      }),
      2,
    );
    expect(r.state.doors[0]).toMatchObject({ open: true, until: 5 });
    expect(r.logs.filter((l) => l.kind === "door")).toHaveLength(1);
    expect(ticks(r, 3).state.doors[0].open).toBe(false);
  });
  it("retains pending events when a later transaction fails", () => {
    const s = room();
    s.doors[0].delay = 2;
    s.people[1].x = 5;
    s.exits = [{ x: 5, y: 1 }];
    const r = stepRun(
      startRun(s, {
        A: [{ kind: "interact", target: "s" }],
        B: [{ kind: "wait", steps: 1 }, move("right")],
      }),
    );
    const stopped = stepRun(r);
    expect(stopped.conflict?.step).toBe(2);
    expect(stopped.state).toBe(r.state);
    expect(stopped.state.pending).toEqual([{ at: 4, door: "d", duration: 3 }]);
  });
  it("captures log coordinates before movement without retaining mutable person objects", () => {
    const r = stepRun(startRun(room(), { A: [move("up")], B: [] }));
    expect(r.logs.find((l) => l.kind === "start")?.cells).toEqual([
      { x: 1, y: 2 },
    ]);
    expect(r.logs.find((l) => l.kind === "move")?.cells).toEqual([
      { x: 1, y: 1 },
    ]);
    expect(Object.keys(r.logs[0].cells[0])).toEqual(["x", "y"]);
  });
  it("consumes one step for an already-reached destination", () => {
    const r = stepRun(
      startRun(room(), { A: [{ kind: "go", x: 1, y: 2 }, move("up")], B: [] }),
    );
    expect(r.state.people[0]).toMatchObject({ x: 1, y: 2, pc: 1 });
    expect(stepRun(r).state.people[0].y).toBe(1);
  });
  it("diagnoses an out-of-bounds path target", () => {
    const r = stepRun(
      startRun(room(), { A: [{ kind: "go", x: -1, y: 2 }], B: [] }),
    );
    expect(r.conflict?.kind).toBe("unreachable");
    expect(r.state.step).toBe(0);
  });
});

it("shares a frozen route across history and resumes at the rewound cursor", () => {
  const strip = {
    ...room(),
    rows: [".".repeat(241)],
    switches: [],
    doors: [],
    people: [{ ...room().people[0], x: 0, y: 0 }],
    exits: [{ x: 240, y: 0 }],
  };
  const run = startRun(strip, { A: [{ kind: "go", x: 240, y: 0 }] });
  const first = stepRun(run).state.people[0];
  expect(first.path).toHaveLength(240);
  expect(Object.isFrozen(first.path?.[0])).toBe(true);
  ticks(run, 199);
  expect(run.state.people[0].path).toBe(first.path);
  for (let i = 0; i < 199; i++) expect(rewindRun(run)).toBe(true);
  expect(run.state.people[0]).toBe(first);
  expect(stepRun(run).state.people[0]).toMatchObject({ x: 2, progress: 2 });
  ticks(run, 238);
  expect(run.state.people[0]).toMatchObject({
    x: 240,
    path: null,
    progress: 0,
  });
  expect(run.state.cleared).toBe(true);
});

it("shares idle records, unchanged arrays and immutable history frames", () => {
  const r = startRun(room(), { A: [move("up")], B: [] });
  const before = r.state;
  stepRun(r);
  expect(r.state.people[0]).not.toBe(before.people[0]);
  expect(r.state.people[1]).toBe(before.people[1]);
  expect(r.state.doors).toBe(before.doors);
  expect(r.state.pending).toBe(before.pending);
  const arrived = r.state;
  stepRun(r);
  expect(r.state.people).toBe(arrived.people);
  expect(Object.isFrozen(r.history.current)).toBe(true);
  rewindRun(r);
  expect(r.state).toBe(arrived);
});

it("changes only scheduled doors and restores their schedule on rewind", () => {
  const s = room();
  s.doors.push({ ...s.doors[0], id: "later", y: 3, delay: 2 });
  const r = startRun(s, { A: [{ kind: "interact", target: "s" }], B: [] });
  const initial = r.state;
  stepRun(r);
  expect(r.state.doors[1]).toBe(initial.doors[1]);
  const opened = r.state;
  stepRun(r);
  expect(r.state.pending).toBe(opened.pending);
  expect(r.state.doors).toBe(opened.doors);
  stepRun(r);
  expect(r.state.doors[1].open).toBe(true);
  expect(r.state.doors[0]).toBe(opened.doors[0]);
  rewindRun(r);
  expect(r.state.doors).toBe(opened.doors);
  ticks(r, 2);
  expect(r.state.doors.map((d) => d.open)).toEqual([false, true]);
});

it("isolates an external world even if no program runs", () => {
  const s = room();
  const raw = structuredClone(initialWorld(s));
  const result = advance(s, emptyPlan(s), raw);
  raw.people[0].x = 4;
  raw.doors[0].open = true;
  expect(result.state.people[0].x).toBe(1);
  expect(result.state.doors[0].open).toBe(false);
});

it("keeps exhausted actors on the board and handles starting exits", () => {
  const s = room();
  const r = startRun(s, { A: [move("right", 2)], B: [] });
  ticks(r, 2);
  expect(r.conflict?.kind).toBe("occupied");
  s.exits.push({ x: 3, y: 2 });
  const cleared = startRun(s, { A: [move("right", 4)], B: [] });
  ticks(cleared, 4);
  expect(cleared.state.cleared).toBe(true);
  rewindRun(cleared);
  expect(stepRun(cleared).state.cleared).toBe(true);
});

it("indexes mutable world rows by identity and rechecks a replacement plan", () => {
  const s = room();
  const state = structuredClone(initialWorld(s));
  state.people.reverse();
  const idle = advance(s, emptyPlan(s), state);
  const result = advance(s, { A: [move("up")], B: [] }, idle.state);
  expect(result.state.people[1]).toMatchObject({ id: "A", y: 1 });
  expect(result.state.people[0].y).toBe(2);
});

it("rebuilds occupancy when a prior world branches or a failed step rolls back", () => {
  const s = room();
  const base = initialWorld(s);
  const branch = advance(s, { A: [move("right")], B: [] }, base);
  expect(branch.ok).toBe(true);
  const other = advance(s, { A: [], B: [move("left")] }, base);
  expect(other.ok).toBe(true);
  const blocked = { A: [], B: [move("left")] };
  for (let i = 0; i < 2; i++) {
    const failed = advance(s, blocked, branch.state);
    expect(failed).toMatchObject({ ok: false, conflict: { kind: "occupied" } });
  }
  const free = advance(
    s,
    { A: [move("right"), move("left")], B: [] },
    branch.state,
  );
  expect(free.ok).toBe(true);
  expect(advance(s, blocked, free.state).ok).toBe(true);
});
