import {
  fields,
  integerIn,
  listOf,
  oneOf,
  recordValue,
  type Decoder,
} from "@simpludify/validation";
import { rooms, unlocked, type Room } from "./chapter";
import {
  advance,
  same,
  startRun,
  stepRun,
  type Plan,
  type Run,
  type Stage,
} from "./model";
import { commandLimit, planSchema, rulesVersion, stageRevision } from "./plans";

export interface Program {
  plan: Plan;
  seed: number;
}
interface Attempt extends Program {
  step: number;
}
export interface Interruption {
  draft: Program;
  run: (Attempt & { conflict: boolean | "v1" }) | null;
  editing: Plan | null;
  selected: string;
  speed: number;
}
export interface Slot {
  name: string;
  best: Record<string, Attempt>;
  paused: Record<string, Interruption>;
}
export interface Book {
  version: 1;
  rules: number;
  revision: number;
  sequence: number;
  active: number;
  slots: Slot[];
}
export const maxSlots = 8;
// Never let a malformed save request unbounded replay on the UI thread.
export const replayLimit = 20000;

export function newSlot(name: string): Slot {
  return { name: slotName(name), best: {}, paused: {} };
}
export function newBook(): Book {
  return {
    version: 1,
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
export function recordClear(slot: Slot, run: Run) {
  const id = run.stage.id;
  const room = rooms.find((r) => r.stage.id === id);
  if (!run.state.cleared || !room || !unlocked(room, cleared(slot)))
    throw Error("未クリアの区画です。");
  const previous = slot.best[id];
  if (!previous || run.state.step < previous.step)
    slot.best[id] = { plan: run.plan, seed: run.seed, step: run.state.step };
  delete slot.paused[id];
}

const seed = integerIn(0, 0xffffffff);
function nullable<T>(decode: Decoder<T>): Decoder<T | null> {
  return (value, path) => (value === null ? null : decode(value, path));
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
function decodeInterruption(stage: Stage): Decoder<Interruption> {
  const { plan, actor } = planSchema(stage);
  // An in-flight automatic route can expand to several editable commands.
  // Only the temporary tail may exceed the normal executable plan limit.
  const tail = planSchema(
    stage,
    commandLimit + stage.rows.length * stage.rows[0].length,
  ).plan;
  return fields({
    draft: fields({ plan, seed }),
    run: nullable(
      fields({
        plan,
        seed,
        step: integerIn(0, replayLimit),
        conflict: oneOf<boolean | "v1">(true, false, "v1"),
      }),
    ),
    editing: nullable(tail),
    selected: actor,
    speed: oneOf(0.5, 1, 2, 4),
  });
}
const decodeSlot = fields({
  name: slotName,
  best: byStage((stage) =>
    fields({
      plan: planSchema(stage).plan,
      seed,
      step: integerIn(1, replayLimit),
    }),
  ),
  paused: byStage(decodeInterruption),
});
export function decodeBook(raw: unknown): Book {
  const book = fields({
    version: oneOf(1),
    rules: oneOf(1, rulesVersion),
    revision: oneOf(stageRevision),
    sequence: integerIn(0, Number.MAX_SAFE_INTEGER),
    active: integerIn(0, maxSlots - 1),
    slots: listOf(decodeSlot, maxSlots),
  })(raw);
  if (!book.slots[book.active]) throw Error("セーブ先が見つかりません。");
  for (const slot of book.slots) {
    const done = cleared(slot);
    for (const room of rooms) {
      const id = room.stage.id;
      if ((done.has(id) || slot.paused[id]) && !unlocked(room, done))
        throw Error("区画の進行順が不正です。");
      // Migrate lazily so opening the facility never replays every slot.
      const attempt = slot.paused[id]?.run;
      if (book.rules === 1 && attempt?.conflict) attempt.conflict = "v1";
    }
  }
  return { ...book, rules: rulesVersion };
}

// A v1 failure may now be a legal move. Probe it without consuming a step
// or dropping an old rewind frame. Other mismatched saves still fail closed.
function isNewlyAllowedMove(run: Run) {
  const next = advance(run.stage, run.plan, run.state);
  return (
    next.ok &&
    next.state.people.some((after) =>
      run.state.people.some(
        (before) =>
          !before.escaped && before.id !== after.id && same(before, after),
      ),
    )
  );
}

// Derive position, reservations, logs and the rewind buffer from commands.
// Never deserialize a World or invoke presentation / progress callbacks.
export function resume(room: Room, raw: Interruption) {
  const saved = decodeInterruption(room.stage)(raw);
  const { run: attempt, editing } = saved;
  const run = attempt && startRun(room.stage, attempt.plan, attempt.seed);
  if (run && attempt) {
    for (let step = 1; step <= attempt.step; step++) {
      stepRun(run);
      if (run.state.step !== step || run.state.cleared)
        throw Error("中断位置を再現できません。");
    }
    const resolved = attempt.conflict === "v1" && isNewlyAllowedMove(run);
    if (attempt.conflict && !resolved) {
      stepRun(run);
      if (!run.conflict) throw Error("停止理由を再現できません。");
    }
  } else if (editing) throw Error("実行前の計画に続きはありません。");
  return { ...saved, run };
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
