import type { Occupancy } from "./occupancy";
import type {
  Crate,
  World,
  PersonState,
  Point,
  StepResult,
  Plan,
} from "./types";
import { directions, key, same, type StageIndex } from "./stage";
import { passability, route, forPerson } from "./routing";
import { valid, conditionMet } from "./commands";
import type { StepEvents } from "./events";
import type { DraftList } from "./snapshots";

interface Intent {
  person: PersonState;
  target: Point;
  complete: boolean;
  operating?: string;
}

function checkMoves(
  intents: Intent[],
  state: World,
  fail: StepEvents["fail"],
  occupancy: Occupancy,
) {
  const moving = intents.filter((i) => !same(i.person, i.target));
  if (!moving.length) return;
  const destinations = new Map<string, typeof moving>();
  const departures = new Map<string, Point>();
  for (const intent of moving) {
    departures.set(intent.person.id, intent.target);
    const cell = key(intent.target);
    const group = destinations.get(cell);
    if (group) group.push(intent);
    else destinations.set(cell, [intent]);
  }
  for (const a of moving) {
    const shared = destinations.get(key(a.target))!;
    if (shared.length > 1)
      return fail(
        "same-cell",
        "同じマスへの同時進入です。待機や経路でタイミングを調整してください。",
        shared.map((i) => i.person.id),
        [a.target],
      );
    const occupant = occupancy.at(key(a.target), state.people);
    if (!occupant) continue;
    const departure = departures.get(occupant);
    if (!departure)
      return fail(
        "occupied",
        "移動先にいる人物がこの手で動きません。行動のタイミングをずらしてください。",
        [a.person.id, occupant],
        [a.target],
      );
    if (same(departure, a.person))
      return fail(
        "occupied",
        "同じ手で2人の位置は入れ替えられません。片方を別のマスに移してください。",
        [a.person.id, occupant],
        [a.target, departure],
      );
  }
}

function pushCrates(
  intents: Intent[],
  state: World,
  index: StageIndex,
  boxes: DraftList<Crate>,
  occupancy: Occupancy,
  walkable: (p: Point) => boolean,
  { log, fail }: Pick<StepEvents, "log" | "fail">,
) {
  // All push destinations are tested against the same starting world.
  // The person enters the box's old cell, so checkMoves also rejects two pushers.
  if (!state.boxes.length) return;
  const occupied = new Map(intents.map((i) => [key(i.target), i.person.id]));
  for (const { person, target } of intents) {
    const slot = state.boxes.findIndex((b) => same(b, target));
    if (slot < 0) continue;
    const dest = { x: 2 * target.x - person.x, y: 2 * target.y - person.y };
    const cell = key(dest);
    if (state.boxes[slot].heavy && !index.traits.get(person.id)?.has("strong"))
      return fail(
        "trait-required",
        "重い箱を押すには「力持ち」が必要です。",
        [person.id],
        [target],
      );
    if (!walkable(dest) || index.exits.has(cell) || index.narrow.has(cell))
      return fail(
        "blocked",
        "箱の先に空き床がありません。",
        [person.id],
        [target, dest],
      );
    const other = occupancy.at(cell, state.people);
    const blockedBy =
      occupied.get(cell) ??
      (other && !intents.some((i) => i.person.id === other)
        ? other
        : undefined);
    if (blockedBy)
      return fail(
        "same-cell",
        "箱の移動先が重なります。",
        [person.id, blockedBy],
        [dest],
      );
    occupied.set(cell, person.id);
    Object.assign(boxes.edit(slot), dest);
    log(
      "push",
      `箱を (${dest.x}, ${dest.y}) に押しました`,
      [person.id],
      [dest],
      person.pc,
    );
  }
}

export function movePeople(
  state: World,
  plan: Plan,
  index: StageIndex,
  slots: readonly number[],
  people: DraftList<PersonState>,
  boxes: DraftList<Crate>,
  { log, fail }: StepEvents,
  occupancy: Occupancy,
): StepResult | Set<string> {
  const free = passability(index, state);
  const intents: Intent[] = [];
  // Sorting IDs makes outcome and log ordering independent of the stage's person roster.
  for (const slot of slots) {
    const current = state.people[slot];
    if (current.escaped) continue;
    const command = plan[current.id]?.[current.pc];
    if (!command) continue; // The clock advances even if every program is exhausted.
    const person = people.edit(slot);
    const walkable = forPerson(index, person.id, free);
    if (!valid(command, index))
      return fail(
        "invalid-command",
        "命令の値または対象が正しくありません。",
        [person.id],
        [person],
      );
    if (!person.progress)
      log(
        "start",
        `命令 ${person.pc + 1} を開始`,
        [person.id],
        [person],
        person.pc,
      );
    let target = { x: person.x, y: person.y },
      complete = false,
      operating: string | undefined;
    switch (command.kind) {
      case "move": {
        const d = directions[command.direction];
        target = { x: person.x + d.x, y: person.y + d.y };
        complete = person.progress + 1 >= command.count;
        break;
      }
      case "go": {
        if (!person.path) person.path = route(person, command, walkable);
        if (!person.path)
          return fail(
            "unreachable",
            `目的地 (${command.x}, ${command.y}) への道がありません。閉じた扉も経路を遮ります。`,
            [person.id],
            [command],
          );
        target = person.path[person.progress] ?? target;
        complete = person.progress + 1 >= person.path.length;
        break;
      }
      case "wait":
        complete = person.progress + 1 >= command.steps;
        log(
          "wait",
          `待機 ${person.progress + 1}/${command.steps}`,
          [person.id],
          [person],
          person.pc,
        );
        break;
      case "until":
        complete = conditionMet(state, command.condition, index);
        log(
          complete ? "release" : "wait",
          complete ? "条件が成立。待機を解除" : "条件待機中",
          [person.id],
          [person],
          person.pc,
        );
        break;
      case "interact": {
        const device = index.switches.get(command.target)!;
        if (Math.abs(device.x - person.x) + Math.abs(device.y - person.y) > 1)
          return fail(
            "out-of-range",
            `${device.name} は操作範囲外です。同じマスか上下左右の隣まで移動してください。`,
            [person.id],
            [device],
          );
        complete = true;
        if (
          device.operatorOnly &&
          !index.traits.get(person.id)?.has("operator")
        )
          return fail(
            "trait-required",
            "この端末には「設備操作」が必要です。",
            [person.id],
            [device],
          );
        operating = device.id;
        break;
      }
    }
    if (index.narrow.size && index.narrow.has(key(target)) && !walkable(target))
      return fail(
        "trait-required",
        "狭い通路を通るには「小柄」が必要です。",
        [person.id],
        [target],
      );
    const pushing =
      command.kind === "move" &&
      state.boxes.some((b) => b.pushable && same(b, target));
    if (!same(target, person) && !pushing && !walkable(target))
      return fail(
        "blocked",
        "移動先は壁・閉じた扉・箱・マップの外です。",
        [person.id],
        [target],
      );
    intents.push({ person, target, complete, operating });
  }
  const conflict = checkMoves(intents, state, fail, occupancy);
  if (conflict) return conflict;
  const blocked = pushCrates(intents, state, index, boxes, occupancy, free, {
    log,
    fail,
  });
  if (blocked) return blocked;
  const signals = new Set<string>();
  for (const intent of intents) {
    const { person, target, complete, operating } = intent;
    if (!same(person, target)) {
      person.x = target.x;
      person.y = target.y;
      log(
        "move",
        `(${target.x}, ${target.y}) へ移動`,
        [person.id],
        [target],
        person.pc,
      );
    }
    if (operating) {
      signals.add(operating);
      log(
        "operate",
        `${index.switches.get(operating)!.name} に信号を送信`,
        [person.id],
        [target],
        person.pc,
      );
    }
    person.progress++;
    if (complete) {
      log(
        "complete",
        `命令 ${person.pc + 1} を完了`,
        [person.id],
        [target],
        person.pc,
      );
      person.pc++;
      person.progress = 0;
      person.path = null;
    }
  }
  return signals;
}
