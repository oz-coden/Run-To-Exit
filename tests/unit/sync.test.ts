import { it, expect } from "vitest";
import { sync } from "../../src/sync";
import { roles } from "../../src/roles";
import { chapter, second, unlocked, completed } from "../../src/chapter";
import { advance, initialWorld, type Plan } from "../../src/model";
import {
  right as r,
  left as l,
  up as u,
  down as d,
  wait as w,
  use,
} from "../../src/crew";
import {
  newBook,
  decodeBook,
  recordClear,
  starCount,
  cleared,
} from "../../src/progress";
import { playRoom, testChapter } from "../fixtures/chapter-tests";

const alternates: Plan[] = [
  { D: [l(2), w(3), l(3)] },
  {
    B: [d(1), u(1), l(1), d(1), l(3)],
    C: [l(1), r(1), w(2), l(4)],
    D: [u(1), d(1), w(1), l(3)],
  },
  {
    B: [d(2), u(1), d(4)],
    C: [u(2), d(1), u(4)],
    D: [d(1), u(3)],
  },
  { B: [d(1), w(3), u(1), r(5)], C: [w(3), r(6)] },
  {
    B: [d(2), w(3), r(2), u(2)],
    C: [u(3), use, d(1), w(2), u(3)],
  },
];
testChapter(sync, alternates);

it("only rotations or a full stop are legal first moves in the square", () => {
  const stage = sync.rooms[1].stage;
  const state = initialWorld(stage);
  const actions = [w(1), r(1), d(1), l(1), u(1)];
  const legal = [];
  for (const A of actions)
    for (const B of actions)
      for (const C of actions)
        for (const D of actions) {
          if (advance(stage, { A: [A], B: [B], C: [C], D: [D] }, state).ok)
            legal.push([A, B, C, D]);
        }
  expect(legal).toEqual([
    [w(1), w(1), w(1), w(1)],
    [r(1), d(1), l(1), u(1)],
    [d(1), l(1), u(1), r(1)],
  ]);
});

it("unlocks the two branches and preserves earlier records with all 15 new stars", () => {
  const book = newBook();
  const s = book.slots[0];
  for (const area of [chapter, second, roles]) {
    for (const room of area.rooms.slice(0, 4))
      recordClear(s, playRoom(room, room.solution));
  }
  const slot = decodeBook(structuredClone(book)).slots[0];
  const prior = starCount(slot);
  expect(unlocked(sync.rooms[0], cleared(slot))).toBe(true);
  for (const [i, room] of sync.rooms.entries()) {
    if (i === 2) expect(unlocked(sync.rooms[3], cleared(slot))).toBe(false);
    if (i === 3) expect(unlocked(sync.rooms[4], cleared(slot))).toBe(true);
    recordClear(slot, playRoom(room, room.solution));
    recordClear(slot, playRoom(room, { ...room.solution, ...alternates[i] }));
    expect(completed(cleared(slot), sync)).toBe(i >= 3);
  }
  const saved = decodeBook({ ...book, slots: [slot] }).slots[0];
  expect(starCount(saved)).toBe(prior + 15);
  expect(saved.best).toMatchObject(s.best);
});
