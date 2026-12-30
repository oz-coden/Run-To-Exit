import { Occupancy } from "./occupancy";
import type { Plan, Stage, StepResult, World } from "./types";
import { commit, indexWorld, key, owned } from "./stage";
import { DraftList, freeze } from "./snapshots";
import { stepEvents } from "./events";
import { movePeople } from "./movement";
import { sense } from "./sensors";
import { updateDoors } from "./doors";

// Only runs with a privately frozen plan can retire exhausted programs.
// A world can also be replayed with a different plan or stage.
interface Schedule {
  plan: Plan;
  stage: Stage;
  slots: readonly number[];
  remaining: number;
}
const schedules = new WeakMap<World, Schedule>();

export function advance(stage: Stage, plan: Plan, state: World): StepResult {
  return transact(stage, plan, state, false);
}
export function advanceRun(stage: Stage, plan: Plan, state: World): StepResult {
  return transact(stage, plan, state, true);
}

function transact(
  stage: Stage,
  plan: Plan,
  state: World,
  cache: boolean,
): StepResult {
  if (state.cleared) return { ok: true, state, logs: [] };
  const base = owned(state);
  const index = indexWorld(stage, base);
  const saved = cache ? schedules.get(base) : undefined;
  const schedule =
    saved?.plan === plan && saved.stage === stage ? saved : undefined;
  const slots = schedule?.slots ?? index.order;
  let remaining =
    schedule?.remaining ??
    base.people.reduce((n, p) => n + Number(!p.escaped), 0);
  const events = stepEvents(state, plan);
  const people = new DraftList(base.people);
  const boxes = new DraftList(base.boxes);
  const occupancy = new Occupancy(base);
  const signals = movePeople(
    base,
    plan,
    index,
    slots,
    people,
    boxes,
    events,
    occupancy,
  );
  if (!(signals instanceof Set)) return signals;
  const nextSlots: number[] = [];
  for (const slot of slots) {
    const person = people.rows[slot];
    if (person.escaped) continue;
    if (index.exits.has(key(person))) {
      people.edit(slot).escaped = true;
      remaining--;
      events.log("escape", "出口に到達。脱出しました", [person.id], [person]);
    } else if (cache && plan[person.id]?.[person.pc]) nextSlots.push(slot);
    occupancy.move(slot, people.rows[slot]);
  }
  sense(stage, base, people.rows, boxes.rows, signals, events);
  const doors = updateDoors(
    stage,
    index,
    base,
    people.rows,
    boxes.rows,
    signals,
    events,
    occupancy,
  );
  if ("ok" in doors) return doors;
  const next = commit(
    {
      ...base,
      ...doors,
      people: people.finish(),
      boxes: boxes.finish(),
      step: base.step + 1,
      cleared: remaining === 0,
    },
    index,
  );
  occupancy.commit(next);
  if (cache)
    schedules.set(next, {
      plan,
      stage,
      slots: nextSlots.length === slots.length ? slots : nextSlots,
      remaining,
    });
  if (next.cleared) events.log("clear", "全員脱出！ 計画成功");
  return { ok: true, state: next, logs: freeze(events.logs) };
}
