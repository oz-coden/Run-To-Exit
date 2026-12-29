import { expect, it } from "vitest";
import { rooms, completed } from "../../src/chapter";
import {
  startRun,
  stepRun,
  rewindRun,
  type Command,
  type Direction,
  type Plan,
} from "../../src/model";
import { planSchema } from "../../src/plans";
import {
  newBook,
  newSlot,
  roomStars,
  recordClear,
  starCount,
  cleared,
  manageSlot,
  decodeBook,
} from "../../src/progress";

const move = (direction: Direction, count = 1): Command => ({
  kind: "move",
  direction,
  count,
});
const wait = (steps = 1): Command => ({ kind: "wait", steps });
const signal: Command = { kind: "interact", target: "s1" };

// Witnesses are test fixtures, not another set of in-game hints.
const bonus: Plan[] = [
  { A: [wait(), move("right", 2)], B: [move("left", 2)] },
  {
    A: [signal, move("right", 6)],
    B: [
      wait(),
      move("right", 2),
      move("down"),
      wait(),
      move("up"),
      move("right", 2),
    ],
  },
  { A: [signal, wait(), move("right", 6)], B: rooms[2].solution.B },
  {
    A: [move("left"), move("right", 3), move("down", 2)],
    B: [move("left", 2), move("down", 2)],
  },
  {
    A: [move("right"), wait(2), move("left", 7)],
    B: [move("right", 2), signal, move("left", 6)],
  },
];
const quick = rooms.map((r) => r.solution);
quick[4] = {
  A: [signal, wait(), move("left", 6)],
  B: [wait(3), move("left", 4)],
};

function play(i: number, plan: Plan) {
  const stage = rooms[i].stage;
  const run = startRun(stage, planSchema(stage).plan(plan));
  while (!run.conflict && !run.state.cleared && run.state.step < 30)
    stepRun(run);
  expect(run.conflict).toBeNull();
  expect(run.state.cleared).toBe(true);
  return run;
}

it.each([0, 1, 2, 3, 4])(
  "has a playable time target and a separate challenge in sector %i",
  (i) => {
    const room = rooms[i];
    const fast = play(i, quick[i]);
    const special = play(i, bonus[i]);
    expect(fast.state.step).toBe(room.target);
    expect(room.qualifies(fast.logs)).toBe(false);
    expect(room.qualifies(special.logs)).toBe(true);
    for (const order of [
      [fast, special],
      [special, fast],
    ]) {
      const slot = newSlot("試行");
      for (let j = 0; j < i; j++) recordClear(slot, play(j, quick[j]));
      expect(roomStars(slot, room)).toEqual([false, false, false]);
      for (const result of order) recordClear(slot, result);
      expect(roomStars(slot, room)).toEqual([true, true, true]);
      expect(slot.best[room.stage.id].step).toBe(room.target);
      expect(starCount(slot)).toBe(i * 2 + 3);
    }
  },
);

it("keeps a challenge independently of the fastest plan, undo and slot copies", () => {
  const book = newBook();
  const slot = book.slots[0];
  const room = rooms[0];
  const fast = play(0, quick[0]);
  const slow = play(0, { A: [wait(2), move("right", 2)], B: bonus[0].B });
  expect(recordClear(slot, fast)).toEqual([false, false, false]);
  expect(recordClear(slot, slow)).toEqual([true, true, false]);
  expect(rewindRun(slow)).toBe(true);
  expect(slot.best[room.stage.id].plan).toEqual(quick[0]);
  expect(roomStars(slot, room)).toEqual([true, true, true]);
  expect(recordClear(slot, stepRun(slow))).toEqual([true, true, true]);
  manageSlot(book, "copy", "複製");
  manageSlot(book, "create", "新規");
  const read = decodeBook(JSON.parse(JSON.stringify(book)));
  expect(read.slots.map(starCount)).toEqual([3, 3, 0]);
  expect(read.slots[0].challenges).not.toBe(read.slots[1].challenges);
});

it("counts only the final executed path, including route movement, not unused commands", () => {
  const route: Plan = {
    A: [move("left"), { kind: "go", x: 4, y: 4 }, wait()],
    B: [{ kind: "go", x: 4, y: 4 }],
  };
  expect(rooms[3].qualifies(play(3, route).logs)).toBe(true);
  const standStill: Command = { kind: "go", x: 2, y: 2 };
  expect(
    rooms[3].qualifies(play(3, { ...route, A: [standStill, ...route.B] }).logs),
  ).toBe(false);
  expect(
    rooms[4].qualifies(
      play(4, { ...bonus[4], A: [...bonus[4].A, signal] }).logs,
    ),
  ).toBe(true);
});

it("does not require optional objectives for a chapter clear", () => {
  const slot = newSlot("進行");
  for (const i of [0, 1, 2, 3]) {
    const plan = quick[i];
    recordClear(
      slot,
      play(i, { A: [wait(2), ...plan.A], B: [wait(2), ...plan.B] }),
    );
  }
  expect(starCount(slot)).toBe(4);
  expect(completed(cleared(slot))).toBe(true);
});

it("migrates legacy plans lazily and handles broken replays without losing progress", () => {
  const book = newBook();
  const id = rooms[0].stage.id;
  recordClear(book.slots[0], play(0, bonus[0]));
  manageSlot(book, "copy", "旧データ");
  const legacy = {
    ...book,
    version: 1,
    slots: book.slots.map(({ name, best, paused }) => ({ name, best, paused })),
  };
  legacy.slots[1].best[id].step = 4;
  const next = decodeBook(legacy);
  expect(next.version).toBe(2);
  expect(next.slots[0].challenges).toEqual({});
  recordClear(next.slots[0], play(0, quick[0]));
  expect(starCount(next.slots[0])).toBe(3);
  expect(next.slots[1].challenges).toEqual({});
  expect(roomStars(next.slots[1], rooms[0])).toEqual([true, false, false]);
  expect(next.slots[1].best[id].step).toBe(4);
  expect(decodeBook(next)).toEqual(next);
});

it("rejects inconsistent and unknown challenges without changing the old book", () => {
  const book = newBook();
  const slot = book.slots[0];
  const id = rooms[0].stage.id;
  for (const challenges of [{ [id]: true }, { missing: true }, { [id]: 1 }])
    expect(() =>
      decodeBook({ ...book, slots: [{ ...slot, challenges }] }),
    ).toThrow();
  expect(starCount(slot)).toBe(0);
});
