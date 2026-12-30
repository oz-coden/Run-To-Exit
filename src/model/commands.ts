import type { World, Command, Condition, Direction } from "./types";
import { directions, same, type StageIndex } from "./stage";

export function conditionMet(
  world: World,
  condition: Condition,
  index?: StageIndex,
): boolean {
  if (condition.kind === "door" && index)
    return (
      world.doors[index.doorSlots.get(condition.door)!]?.open === condition.open
    );
  if (condition.kind === "door")
    return world.doors.some(
      (d) => d.id === condition.door && d.open === condition.open,
    );
  const actor = index
    ? world.people[index.actors.get(condition.actor)!]
    : world.people.find((p) => p.id === condition.actor);
  return (
    !!actor &&
    (condition.kind === "escaped"
      ? actor.escaped
      : !actor.escaped && same(actor, condition))
  );
}
export function valid(command: Command, stage: StageIndex): boolean {
  switch (command.kind) {
    case "move":
      return (
        Object.hasOwn(directions, command.direction) &&
        Number.isSafeInteger(command.count) &&
        command.count > 0
      );
    case "go":
      return Number.isSafeInteger(command.x) && Number.isSafeInteger(command.y);
    case "wait":
      return Number.isSafeInteger(command.steps) && command.steps > 0;
    case "interact":
      return stage.switches.has(command.target);
    case "until": {
      const c = command.condition;
      if (!c) return false;
      if (c.kind === "door")
        return stage.doorSlots.has(c.door) && typeof c.open === "boolean";
      if (c.kind === "at")
        return (
          stage.actors.has(c.actor) &&
          Number.isSafeInteger(c.x) &&
          Number.isSafeInteger(c.y)
        );
      return c.kind === "escaped" && stage.actors.has(c.actor);
    }
  }
}

export function commandText(command: Command): string {
  const arrows: Record<Direction, string> = {
    up: "↑ 上",
    right: "→ 右",
    down: "↓ 下",
    left: "← 左",
  };
  switch (command.kind) {
    case "move":
      return `${arrows[command.direction]}へ ${command.count} マス`;
    case "go":
      return `(${command.x}, ${command.y}) まで自動移動`;
    case "interact":
      return `スイッチ ${command.target.toUpperCase()} を操作`;
    case "wait":
      return `${command.steps} ステップ待機`;
    case "until": {
      const c = command.condition;
      return c.kind === "door"
        ? `${c.door === "gate" ? "" : c.door}扉が${c.open ? "開く" : "閉じる"}まで待機`
        : c.kind === "escaped"
          ? `${c.actor} の脱出を待機`
          : `${c.actor} が (${c.x}, ${c.y}) に来るまで待機`;
    }
  }
}

// Compare the typed fields independently of JSON property order.
export function sameCommand(a: Command, b: Command): boolean {
  switch (a.kind) {
    case "go":
      return b.kind === "go" && a.x === b.x && a.y === b.y;
    case "move":
      return (
        b.kind === "move" && a.direction === b.direction && a.count === b.count
      );
    case "wait":
      return b.kind === "wait" && a.steps === b.steps;
    case "interact":
      return b.kind === "interact" && a.target === b.target;
    case "until": {
      if (b.kind !== "until") return false;
      const x = a.condition,
        y = b.condition;
      switch (x.kind) {
        case "at":
          return (
            y.kind === "at" && x.actor === y.actor && x.x === y.x && x.y === y.y
          );
        case "escaped":
          return y.kind === "escaped" && x.actor === y.actor;
        case "door":
          return y.kind === "door" && x.door === y.door && x.open === y.open;
      }
    }
  }
}
