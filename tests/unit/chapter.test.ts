import { expect, it } from "vitest";
import { rooms, completed, unlocked } from "../../src/chapter";
import { startRun, stepRun, rewindRun, emptyPlan } from "../../src/model";
import { planSchema, draftCodec, storageKey } from "../../src/plans";
import { futurePlan } from "../../src/timeline";
import {
  cleared,
  recordClear,
  recordInterruption,
  decodeBook,
  manageSlot,
  newBook,
} from "../../src/progress";
import { Playback } from "../../src/playback";
import { resume, replayLimit, type Interruption } from "../../src/interruption";

function execute(index: number, plan = rooms[index].solution, max = 100) {
  const { stage } = rooms[index];
  const run = startRun(stage, planSchema(stage).plan(plan));
  while (!run.conflict && !run.state.cleared && run.state.step < max)
    stepRun(run);
  return run;
}

it.each([
  [0, 3, "same-cell", 2],
  [1, 7, "blocked", 1],
  [2, 9, "same-cell", 1],
  [3, 5, "same-cell", 2],
  [4, 10, "unreachable", 2],
] as const)(
  "validates both examples and their rewind in room %i",
  (i, length, reason, at) => {
    const success = execute(i);
    expect(success.state.cleared).toBe(true);
    expect(success.state.step).toBe(length);
    expect(success.state.people.every((p) => p.escaped)).toBe(true);
    expect(rewindRun(success)).toBe(true);
    expect(success.state.cleared).toBe(false);
    stepRun(success);
    expect(success.state.cleared).toBe(true);
    const failure = execute(i, rooms[i].failure);
    expect(failure.conflict).toMatchObject({ step: at, kind: reason });
    expect(failure.state.step).toBe(at - 1);
    expect(rewindRun(failure)).toBe(true);
    expect(failure.conflict).toBeNull();
    expect(failure.state.step).toBe(at - 1);
  },
);
it("opens the final pair together and counts each different rescue once", () => {
  const slot = newBook().slots[0];
  const open = () => rooms.map((r) => unlocked(r, cleared(slot)));
  expect(open()).toEqual([true, false, false, false, false]);
  expect(() => recordClear(slot, execute(1))).toThrow();
  expect(() => recordClear(slot, execute(0, rooms[0].failure))).toThrow();
  for (const i of [0, 1, 2]) recordClear(slot, execute(i));
  expect(open()).toEqual([true, true, true, true, true]);
  recordClear(slot, execute(0));
  expect(completed(cleared(slot))).toBe(false);
  for (const i of [4, 3]) {
    const copy = structuredClone(slot);
    recordClear(copy, execute(i));
    expect(completed(cleared(copy))).toBe(true);
  }
  const slower = structuredClone(rooms[0].solution);
  slower.B.unshift({ kind: "wait", steps: 2 });
  recordClear(slot, execute(0, slower));
  expect(slot.best[rooms[0].stage.id]).toMatchObject({
    step: 3,
    plan: rooms[0].solution,
  });
});
it("reconstructs conflicts, independent drafts, unconfirmed edits and delayed signals", () => {
  for (const i of [0, 1, 2, 3, 4]) {
    for (const original of [
      execute(i, rooms[i].failure),
      execute(i, rooms[i].solution, 2),
    ]) {
      const { stage } = rooms[i];
      const saved: Interruption = {
        draft: { plan: emptyPlan(stage), seed: 123 },
        run: {
          plan: original.plan,
          seed: 0,
          step: original.state.step,
          conflict: !!original.conflict,
        },
        editing: futurePlan(original),
        selected: "B",
        speed: 4,
      };
      const value = resume(rooms[i].stage, JSON.parse(JSON.stringify(saved)));
      expect(value.draft).toEqual(saved.draft);
      expect(value.editing).toEqual(saved.editing);
      expect(value.run?.state).toEqual(original.state);
      expect(value.run?.logs).toEqual(original.logs);
      expect(value.run?.conflict).toEqual(original.conflict);
      expect(rewindRun(value.run!)).toBe(true);
      expect(rewindRun(original)).toBe(true);
      expect(value.run?.state).toEqual(original.state);
    }
  }
});
it("resumes a v1 turn conflict before the newly legal step and keeps other saves", () => {
  const old = newBook();
  old.rules = 1;
  const slot = old.slots[0];
  for (const i of [0, 1, 2]) recordClear(slot, execute(i));
  const room = rooms[3];
  const id = room.stage.id;
  const original = execute(3, room.solution, 2);
  const draft = { plan: emptyPlan(room.stage), seed: 42 };
  slot.paused[id] = {
    draft,
    run: { plan: room.solution, step: 2, seed: 0, conflict: true },
    editing: futurePlan(original),
    selected: "B",
    speed: 2,
  };
  const migrated = decodeBook(old);
  expect(migrated.rules).toBe(2);
  expect(slot.paused[id].run?.conflict).toBe(true);
  // Another room can be saved before the old interruption is opened.
  const restored = decodeBook(JSON.parse(JSON.stringify(migrated))).slots[0];
  expect(restored.best).toEqual(slot.best);
  const saved = resume(room.stage, restored.paused[id]);
  expect(saved.draft).toEqual(draft);
  expect(saved.editing).toEqual(futurePlan(original));
  const run = saved.run!;
  expect(run.conflict).toBeNull();
  expect(run.state).toEqual(original.state);
  expect(run.logs).toEqual(original.logs);
  expect(stepRun(run).state.people).toMatchObject([
    { x: 4, y: 3 },
    { x: 4, y: 2 },
  ]);
  expect(stepRun(run).state.people).toMatchObject([
    { escaped: true },
    { x: 4, y: 3 },
  ]);
  expect(stepRun(run).state.cleared).toBe(true);
  expect(run.state.step).toBe(5);
});

it("preserves real collisions in old saves and rejects spurious ones", () => {
  const old = newBook();
  old.rules = 1;
  const room = rooms[0];
  const id = room.stage.id;
  const draft = { plan: room.failure, seed: 0 };
  const run = { ...draft, step: 1, conflict: true };
  old.slots[0].paused[id] = {
    draft,
    run,
    editing: null,
    selected: "A",
    speed: 1,
  };
  const restore = () => resume(room.stage, decodeBook(old).slots[0].paused[id]);
  expect(restore().run?.conflict?.kind).toBe("same-cell");
  run.step = 0;
  expect(restore).toThrow("停止理由を再現できません。");
});

it("rejects corrupt, mismatched or excessive replays and closed-room progress", () => {
  const { stage, solution } = rooms[0];
  const draft = { plan: solution, seed: 0 };
  const base = { draft, editing: null, selected: "B", speed: 1 };
  for (const step of [-1, 3, replayLimit + 1]) {
    expect(() =>
      resume(stage, { ...base, run: { ...draft, step, conflict: false } }),
    ).toThrow();
  }
  expect(() =>
    resume(stage, { ...base, run: { ...draft, step: 1, conflict: true } }),
  ).toThrow();
  expect(() =>
    resume(stage, { ...base, editing: emptyPlan(stage), run: null }),
  ).toThrow();
  const book = newBook();
  expect(() => decodeBook({ ...book, rules: book.rules + 1 })).toThrow();
  expect(() => decodeBook({ ...book, active: 1 })).toThrow();
  book.slots[0].best[rooms[4].stage.id] = { ...draft, step: 3 };
  expect(() => decodeBook(book)).toThrow();
});
it("keeps independent slots, supports copy and refuses to remove the only slot", () => {
  const book = newBook();
  recordClear(book.slots[0], execute(0));
  manageSlot(book, "copy", "試行");
  expect(book.active).toBe(1);
  recordClear(book.slots[1], execute(1));
  expect(cleared(book.slots[0]).size).toBe(1);
  manageSlot(book, "create", "別");
  expect(cleared(book.slots[2]).size).toBe(0);
  manageSlot(book, "select", "", 1);
  manageSlot(book, "rename", "検証");
  expect(book.slots[1].name).toBe("検証");
  expect(decodeBook(structuredClone(book))).toEqual(book);
  expect(() => manageSlot(book, "rename", "  ")).toThrow();
  manageSlot(book, "delete");
  manageSlot(book, "delete");
  expect(() => manageSlot(book, "delete")).toThrow();
});
it("round trips a separate manual draft for each room using the old key for relay", () => {
  const items = new Map<string, string>();
  const storage = {
    getItem: (k: string) => items.get(k) ?? null,
    setItem: (k: string, v: string) => items.set(k, v),
  };
  rooms.forEach(({ stage, solution }, i) =>
    draftCodec(stage).save(storage, solution, i),
  );
  expect(items.size).toBe(5);
  expect(JSON.parse(items.get(storageKey)!).data.stage).toBe("relay-room-v1");
  rooms.forEach(({ stage, solution }, i) =>
    expect(draftCodec(stage).load(storage)).toMatchObject({
      plan: solution,
      seed: i,
    }),
  );
});

it("saves a detached conflict, revision and independent restart draft together", () => {
  const { stage, solution, failure } = rooms[0];
  const book = newBook();
  const player = new Playback(stage, { plan: failure, seed: 11 }, () => {});
  player.step();
  player.step();
  player.speed = 4;
  player.loadDraft(solution, 12);
  player.beginEdit();
  player.setCommands("B", [{ kind: "wait", steps: 2 }]);
  expect(recordInterruption(book.slots[0], player, "B")).toBe(true);
  player.setCommands("B", []);
  player.finishEdit(false);
  player.setCommands("A", []);
  player.rewind();
  const saved = decodeBook(JSON.parse(JSON.stringify(book))).slots[0].paused[stage.id];
  const restored = resume(stage, saved);
  expect(restored).toMatchObject({
    selected: "B",
    speed: 4,
    run: { seed: 11, state: { step: 1 }, conflict: { kind: "same-cell" } },
    draft: { plan: solution, seed: 12 },
    editing: { B: [{ kind: "wait", steps: 2 }] },
  });
  const notifications: string[] = [];
  const next = new Playback(stage, restored.draft, () => {
    notifications.push(next.editing ? "editing" : "ordinary");
  });
  next.restore(restored.run, restored.speed, restored.editing);
  expect(notifications).toEqual(["editing"]);
  next.finishEdit(true);
  expect(next.draft).toEqual(restored.draft);
  expect(next.run?.conflict).toBeNull();
});

it("only retains an independent draft after clear and removes empty interruptions", () => {
  const { stage, solution, failure } = rooms[0];
  const slot = newBook().slots[0];
  const player = new Playback(stage, { plan: solution, seed: 0 }, () => {});
  const save = () => recordInterruption(slot, player, "A");
  expect(save()).toBe(true);
  expect(slot.paused[stage.id].run).toBeNull();
  for (let i = 0; i < 3; i++) player.step();
  recordClear(slot, player.run!);
  expect(save()).toBe(false);
  player.loadDraft(failure, 5);
  expect(save()).toBe(true);
  expect(slot.paused[stage.id]).toMatchObject({
    draft: { plan: failure, seed: 5 },
    run: null,
  });
  player.loadDraft(emptyPlan(stage));
  expect(save()).toBe(true);
  expect(slot.paused[stage.id]).toBeUndefined();
  expect(slot.best[stage.id].step).toBe(3);
});
