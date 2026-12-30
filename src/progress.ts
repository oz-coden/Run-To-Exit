import {
  fields,
  integerIn,
  listOf,
  oneOf,
  recordValue,
  type Decoder,
} from "@simpludify/validation";
import { allRooms as rooms, unlocked, type Room } from "./chapter";
import type { Run, Stage } from "./model";
import { replaySteps } from "./model/run";
import { planSchema, rulesVersion, stageRevision, seedValue } from "./plans";
import type { Playback } from "./playback";
import {
  captureInterruption,
  decodeInterruption,
  replayLimit,
  type Attempt,
  type Interruption,
} from "./interruption";

export interface Slot {
  name: string;
  best: Record<string, Attempt>;
  challenges: Record<string, boolean>;
  paused: Record<string, Interruption>;
}
export interface Book {
  version: 2;
  rules: number;
  revision: number;
  sequence: number;
  active: number;
  slots: Slot[];
}
export const maxSlots = 8;

export function newSlot(name: string): Slot {
  return { name: slotName(name), best: {}, challenges: {}, paused: {} };
}
export function newBook(): Book {
  return {
    version: 2,
    rules: rulesVersion,
    revision: stageRevision,
    sequence: 0,
    active: 0,
    slots: [newSlot("セーブ 1")],
  };
}
function slotName(value: unknown) {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > 20 ||
    /[\u0000-\u001f]/.test(value)
  )
    throw Error("名前は1〜20文字で入力してください。");
  return value.trim();
}
export function cleared(slot: Slot) {
  return new Set(Object.keys(slot.best));
}

export type Stars = readonly [
  cleared: boolean,
  onTime: boolean,
  challenge: boolean,
];

// Only the fastest plan survived in old saves. Score it once when its slot
// is opened, without playing sound or mutating the saved plan or interruption.
function previousChallenge(room: Room, best: Attempt) {
  try {
    const run = replaySteps(room.stage, best.plan, best.seed, best.step);
    return run.state.cleared && room.qualifies(run.logs);
  } catch {
    // An unreproducible old plan must not block access to the rest of a slot.
    return false;
  }
}

export function roomStars(slot: Slot, room: Room): Stars {
  const id = room.stage.id;
  const best = slot.best[id];
  if (!best) return [false, false, false];
  slot.challenges[id] ??= previousChallenge(room, best);
  return [true, best.step <= room.target, slot.challenges[id]];
}

export function starCount(slot: Slot) {
  return countStars(slot, rooms);
}
export function countStars(slot: Slot, scope: Room[]) {
  return scope.reduce(
    (n, room) => n + roomStars(slot, room).filter(Boolean).length,
    0,
  );
}

export function recordClear(slot: Slot, run: Run) {
  const id = run.stage.id;
  const room = rooms.find((r) => r.stage.id === id);
  if (!run.state.cleared || !room || !unlocked(room, cleared(slot)))
    throw Error("未クリアの区画です。");
  const before = roomStars(slot, room);
  const previous = slot.best[id];
  slot.challenges[id] = before[2] || room.qualifies(run.logs);
  if (!previous || run.state.step < previous.step)
    slot.best[id] = { plan: run.plan, seed: run.seed, step: run.state.step };
  delete slot.paused[id];
  return before;
}

// Return whether the slot needs a write, including removal of an old draft.
export function recordInterruption(
  slot: Slot,
  playback: Playback,
  selected: string,
) {
  const id = playback.stage.id;
  const saved = captureInterruption(playback, selected);
  if (saved) slot.paused[id] = saved;
  else if (slot.paused[id]) delete slot.paused[id];
  else return false;
  return true;
}

function byStage<T>(
  decoder: (stage: Stage) => Decoder<T>,
): Decoder<Record<string, T>> {
  return (value, path) =>
    Object.fromEntries(
      Object.entries(recordValue(value, path)).map(([id, raw]) => {
        const room = rooms.find((r) => r.stage.id === id);
        if (!room) throw Error("未対応の区画です。");
        return [id, decoder(room.stage)(raw)];
      }),
    );
}
const slotFields = {
  name: slotName,
  best: byStage((stage) =>
    fields({
      plan: planSchema(stage).plan,
      seed: seedValue,
      step: integerIn(1, replayLimit),
    }),
  ),
  paused: byStage(decodeInterruption),
};
const oldSlot = fields(slotFields);
const decodeSlot = fields({
  ...slotFields,
  challenges: byStage(() => oneOf(true, false)),
});
export function decodeBook(raw: unknown): Book {
  const version = oneOf(1, 2)(recordValue(raw).version);
  const slotDecoder: Decoder<Slot> =
    version === 1
      ? (value, path) => ({ ...oldSlot(value, path), challenges: {} })
      : decodeSlot;
  const book = fields({
    version: oneOf(version),
    rules: oneOf(1, rulesVersion),
    revision: oneOf(stageRevision),
    sequence: integerIn(0, Number.MAX_SAFE_INTEGER),
    active: integerIn(0, maxSlots - 1),
    slots: listOf(slotDecoder, maxSlots),
  })(raw);
  if (!book.slots[book.active]) throw Error("セーブ先が見つかりません。");
  for (const slot of book.slots) {
    const done = cleared(slot);
    if (Object.keys(slot.challenges).some((id) => !done.has(id)))
      throw Error("未クリアの区画に目標の記録があります。");
    for (const room of rooms) {
      const id = room.stage.id;
      if ((done.has(id) || slot.paused[id]) && !unlocked(room, done))
        throw Error("区画の進行順が不正です。");
      // Migrate lazily so opening the facility never replays every slot.
      const attempt = slot.paused[id]?.run;
      if (book.rules === 1 && attempt?.conflict) attempt.conflict = "v1";
    }
  }
  return { ...book, version: 2, rules: rulesVersion };
}

export type SlotAction = "create" | "copy" | "rename" | "delete" | "select";
export function manageSlot(
  book: Book,
  action: SlotAction,
  name = "",
  index = 0,
) {
  const current = book.slots[book.active];
  switch (action) {
    case "select":
      if (!Number.isInteger(index) || !book.slots[index])
        throw Error("セーブ先が見つかりません。");
      book.active = index;
      break;
    case "rename":
      current.name = slotName(name);
      break;
    case "create":
    case "copy": {
      if (book.slots.length >= maxSlots) throw Error("セーブは8件までです。");
      const next = newSlot(name);
      book.slots.push(
        action === "create"
          ? next
          : { ...structuredClone(current), name: next.name },
      );
      book.active = book.slots.length - 1;
      break;
    }
    case "delete":
      if (book.slots.length === 1)
        throw Error("最後のセーブは削除できません。");
      book.slots.splice(book.active, 1);
      book.active = Math.min(book.active, book.slots.length - 1);
  }
}
