import { expect, it } from "vitest";
import {
  advance,
  initialWorld,
  startRun,
  stepRun,
  type Stage,
  type Command,
} from "../../src/model";
import { person, right, down, weight } from "../../src/crew";

const open: Stage = {
  id: "movement-test",
  title: "Open floor",
  rows: Array(6).fill("......"),
  people: [
    person("A", 2, 2),
    person("B", 3, 2),
    person("C", 3, 3),
    person("D", 2, 3),
  ],
  boxes: [],
  switches: [],
  doors: [],
  exits: [],
};

it("permits departures in any direction except swaps and duplicate destinations for all 625 inputs", () => {
  const state = initialWorld(open);
  const actions: [Command, number, number][] = [
    [{ kind: "wait", steps: 1 }, 0, 0],
    [{ kind: "move", direction: "right", count: 1 }, 1, 0],
    [{ kind: "move", direction: "down", count: 1 }, 0, 1],
    [{ kind: "move", direction: "left", count: 1 }, -1, 0],
    [{ kind: "move", direction: "up", count: 1 }, 0, -1],
  ];
  const cell = (x: number, y: number) => x + 6 * y;
  const from = open.people.map(({ x, y }) => cell(x, y));
  for (let index = 0; index < actions.length ** open.people.length; index++) {
    const plan: Record<string, Command[]> = {};
    const to = open.people.map(({ id, x, y }, i) => {
      const [command, dx, dy] =
        actions[Math.floor(index / actions.length ** i) % actions.length];
      plan[id] = [command];
      return cell(x + dx, y + dy);
    });
    const overlap = new Set(to).size !== to.length;
    const swap = to.some((dest, i) =>
      to.some((other, j) => i < j && dest === from[j] && other === from[i]),
    );
    const result = advance(open, plan, state);
    expect(result.ok, JSON.stringify(plan)).toBe(!overlap && !swap);
    if (result.ok)
      expect(result.state.people.map(({ x, y }) => cell(x, y))).toEqual(to);
    else expect(result.state).toBe(state);
  }
});

it("rechecks a fixed automatic route after a box enters its next cell", () => {
  const stage = {
    ...open,
    people: [person("A", 1, 2, "strong"), person("B", 3, 0, "strong")],
    boxes: [weight(3, 1)],
  };
  const run = startRun(stage, {
    A: [{ kind: "go", x: 4, y: 2 }],
    B: [down(1)],
  });
  stepRun(run);
  const before = run.state;
  expect(before.boxes[0]).toMatchObject({ x: 3, y: 2 });
  stepRun(run);
  expect(run.conflict?.kind).toBe("blocked");
  expect(run.state).toBe(before);
});

it.each(["narrow", "exits"] as const)(
  "never pushes a crate into %s, even for a small strong actor",
  (field) => {
    const stage = {
      ...open,
      people: [person("A", 1, 2, "small", "strong")],
      boxes: [weight(2, 2)],
      [field]: [{ x: 3, y: 2 }],
    };
    const result = advance(stage, { A: [right(1)] }, initialWorld(stage));
    expect(result).toMatchObject({ ok: false, conflict: { kind: "blocked" } });
  },
);
