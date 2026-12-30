import type { Occupancy } from "./occupancy";
import type {
  Crate,
  DoorState,
  PersonState,
  Signal,
  Stage,
  World,
} from "./types";
import { key, type StageIndex } from "./stage";
import { DraftList } from "./snapshots";
import type { StepEvents } from "./events";

// Rewind restores both the rows and their derived open-door index.
const opened = new WeakMap<DoorState[], readonly number[]>();

const firstSignal = new WeakMap<Signal[], number>();
function nextSignal(pending: Signal[]) {
  if (!pending.length) return Infinity;
  let time = firstSignal.get(pending);
  if (time === undefined) {
    time = pending.reduce((n, signal) => Math.min(n, signal.at), Infinity);
    firstSignal.set(pending, time);
  }
  return time;
}

export function updateDoors(
  stage: Stage,
  index: StageIndex,
  world: World,
  people: PersonState[],
  boxes: Crate[],
  signals: Set<string>,
  { log, fail }: StepEvents,
  occupancy: Occupancy,
) {
  const nextStep = world.step + 2;
  let pending = world.pending;
  const due = new Map<string, number>();
  function schedule(signal: Signal) {
    if (signal.at === nextStep) {
      due.set(
        signal.door,
        Math.max(due.get(signal.door) ?? 0, signal.at + signal.duration - 1),
      );
    } else if (signal.at > nextStep) {
      if (pending === world.pending) pending = pending.slice();
      pending.push(signal);
    }
  }
  if (nextSignal(pending) <= nextStep) {
    pending = [];
    for (const signal of world.pending) schedule(signal);
  }
  if (signals.size) {
    const triggered = new Set<number>();
    for (const id of signals)
      for (const slot of index.wired.get(id) ?? []) triggered.add(slot);
    for (const slot of [...triggered].sort((a, b) => a - b)) {
      const door = stage.doors[slot];
      if (door.mode === "all" && !door.switches.every((id) => signals.has(id)))
        continue;
      schedule({
        at: nextStep + door.delay,
        door: door.id,
        duration: door.duration,
      });
    }
  }
  let active = opened.get(world.doors);
  if (!active) {
    active = world.doors.flatMap((d, i) =>
      d.open || d.until >= nextStep ? [i] : [],
    );
    opened.set(world.doors, active);
  }
  if (!active.length && !due.size) return { doors: world.doors, pending };
  const slots = new Set(active);
  for (const id of due.keys()) {
    const slot = index.doorSlots.get(id);
    if (slot !== undefined) slots.add(slot);
  }
  const doors = new DraftList(world.doors);
  const nextOpen: number[] = [];

  for (const slot of [...slots].sort((a, b) => a - b)) {
    const door = world.doors[slot];
    const config = stage.doors[index.configSlots.get(door.id)!];
    const until = Math.max(door.until, due.get(door.id) ?? 0);
    const open = until >= nextStep;
    if (open) nextOpen.push(slot);
    if (open === door.open && until === door.until) continue;
    if (door.open && !open) {
      const occupant = occupancy.at(key(config), people);
      if (occupant || boxes.some((b) => key(b) === key(config)))
        return fail(
          "door-closing",
          `${config.name} が次ステップに閉じますが、マスが占有されています。`,
          occupant ? [occupant] : [],
          [config],
        );
    }
    if (open !== door.open)
      log(
        "door",
        `${config.name} は Step ${nextStep} から${open ? "開放" : "閉鎖"}`,
        [],
        [config],
        undefined,
        nextStep,
      );
    Object.assign(doors.edit(slot), { open, until });
  }
  if (doors.rows !== world.doors) opened.set(doors.rows, nextOpen);
  return { doors: doors.finish(), pending };
}
