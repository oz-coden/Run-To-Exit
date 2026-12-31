import { it, expect } from "vitest";
import { roles } from "../../src/roles";
import { type Command, type Plan, type Direction } from "../../src/model";
import { chapter, second, unlocked, completed } from "../../src/chapter";
import { playRoom, testChapter } from "../fixtures/chapter-tests";
import {
  newBook,
  decodeBook,
  recordClear,
  starCount,
} from "../../src/progress";
const move =
  (direction: Direction) =>
  (count: number): Command => ({ kind: "move", direction, count });
const r = move("right"),
  d = move("down"),
  u = move("up");
const w = (steps: number): Command => ({ kind: "wait", steps });
const use: Command = { kind: "interact", target: "s1" };
const alternates: Plan[] = [
  { B: [d(1), u(1), w(1), r(6)], C: [r(2), w(1), r(5)] },
  { A: [w(3), r(7)] },
  { A: [r(6), w(1), r(1)], B: [r(5), w(2), r(1)] },
  { C: [d(1), w(1), d(2), w(2), d(2)] },
  { A: [w(2), r(8)], B: [r(2), d(2), r(5)], C: [r(5), d(1), use, u(1), r(3)] },
];
const play = (i: number, plan: Plan) => playRoom(roles.rooms[i], plan);
testChapter(roles, alternates);
it("preserves earlier saves and awards the third chapter stars independently", () => {
  const book = newBook();
  const s = book.slots[0];
  for (const area of [chapter, second])
    for (const room of area.rooms.slice(0, 4)) {
      const id = room.stage.id;
      s.best[id] = { plan: room.solution, step: room.target, seed: 0 };
    }
  const slot = decodeBook(structuredClone(book)).slots[0];
  const prior = starCount(slot);
  const done = () => new Set(Object.keys(slot.best));
  expect(unlocked(roles.rooms[0], done())).toBe(true);
  expect(unlocked(roles.rooms[3], done())).toBe(false);
  for (const [i, room] of roles.rooms.entries()) {
    if (i === 3) {
      expect(unlocked(roles.rooms[4], done())).toBe(true);
      expect(completed(done(), roles)).toBe(false);
    }
    recordClear(slot, play(i, room.solution));
    recordClear(slot, play(i, { ...room.solution, ...alternates[i] }));
    if (i === 3) expect(completed(done(), roles)).toBe(true);
  }
  expect(starCount(decodeBook({ ...book, slots: [slot] }).slots[0])).toBe(
    prior + 15,
  );
});
