import type { LogEntry } from "./model";

// Challenge predicates receive the completed run's log, including every escape.
type Log = readonly LogEntry[];

export function escapeStep(log: Log, actor: string) {
  return log.find((e) => e.kind === "escape" && e.actors[0] === actor)!.step;
}

export const exitsBefore = (first: string, second: string) => (log: Log) =>
  escapeStep(log, first) < escapeStep(log, second);

export function exitTogether(log: Log) {
  const steps = log.filter((e) => e.kind === "escape").map((e) => e.step);
  return new Set(steps).size === 1;
}

export function moveEveryStep(log: Log) {
  // Each actor can move at most once per step, including the step they exit.
  let moves = 0,
    required = 0;
  for (const entry of log) {
    if (entry.kind === "move") moves++;
    if (entry.kind === "escape") required += entry.step;
  }
  return moves === required;
}
