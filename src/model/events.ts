import type {
  Plan,
  World,
  LogKind,
  LogEntry,
  StepResult,
  Conflict,
  Point,
} from "./types";

export function stepEvents(state: World, plan: Plan) {
  const logs: LogEntry[] = [];
  const step = state.step + 1;
  const log = (
    kind: LogKind,
    text: string,
    actors: string[] = [],
    cells: Point[] = [],
    command?: number,
    effectiveStep?: number,
  ) =>
    logs.push({
      step,
      kind,
      text,
      actors,
      cells: cells.map((p) => ({ x: p.x, y: p.y })),
      ...(command === undefined ? {} : { command }),
      ...(effectiveStep === undefined ? {} : { effectiveStep }),
    });
  const fail = (
    kind: Conflict["kind"],
    message: string,
    actors: string[],
    cells: Point[],
  ): StepResult => {
    const conflict: Conflict = {
      step,
      kind,
      message,
      actors,
      cells: cells.map((p) => ({ x: p.x, y: p.y })),
      commands: actors.map((actor) => {
        const p = state.people.find((p) => p.id === actor)!;
        return { actor, index: p.pc, command: plan[actor]?.[p.pc] ?? null };
      }),
    };
    return {
      ok: false,
      state,
      conflict,
      logs: [
        {
          step,
          kind: "conflict",
          text: message,
          actors,
          cells: cells.map((p) => ({ x: p.x, y: p.y })),
        },
      ],
    };
  };
  return { log, fail, logs };
}
export type StepEvents = ReturnType<typeof stepEvents>;
