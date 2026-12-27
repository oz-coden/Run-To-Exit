import { SnapshotHistory } from "@simpludify/history";
import type { World, Stage, Plan, LogEntry, Conflict } from "./types";
import { initialWorld, prepareStage } from "./stage";
import { freeze } from "./snapshots";
import { advanceRun } from "./advance";

interface Frame {
  state: World;
  logCount: number;
  importantCount: number;
}
const keepFrame = (frame: Frame) => Object.freeze(frame);

/** Mutable playback owner. Plans and committed World snapshots remain immutable. */
export interface Run {
  version: 1;
  seed: number;
  readonly stage: Stage;
  readonly plan: Plan;
  initial: World;
  state: World;
  history: SnapshotHistory<Frame>;
  important: LogEntry[];
  logs: LogEntry[];
  conflict: Conflict | null;
}

export function startRun(stage: Stage, plan: Plan, seed = 0): Run {
  const snapshot = prepareStage(stage);
  const initial = initialWorld(snapshot);
  const history = new SnapshotHistory<Frame>(201, keepFrame);
  history.record({ state: initial, logCount: 0, importantCount: 0 });
  return {
    version: 1,
    seed,
    stage: snapshot,
    plan: freeze(structuredClone(plan)),
    initial,
    state: initial,
    history,
    important: [],
    logs: [],
    conflict: null,
  };
}
export function stepRun(run: Run): Run {
  if (run.conflict || run.state.cleared) return run;
  const result = advanceRun(run.stage, run.plan, run.state);
  run.logs.push(...result.logs);
  for (const entry of result.logs)
    if (!["start", "complete", "move", "wait"].includes(entry.kind))
      run.important.push(entry);
  if (result.ok) {
    run.state = result.state;
    run.history.record({
      state: run.state,
      logCount: run.logs.length,
      importantCount: run.important.length,
    });
  } else run.conflict = result.conflict;
  return run;
}
/** First discard a failed attempt, otherwise restore one committed step. */
export function rewindRun(run: Run): boolean {
  const frame = run.conflict ? run.history.current : run.history.undo();
  if (!frame) return false;
  run.conflict = null;
  run.state = frame.state;
  run.logs.length = frame.logCount;
  run.important.length = frame.importantCount;
  return true;
}

// Replay only committed steps. A recorded conflict is a separate attempt.
export function replaySteps(stage: Stage, plan: Plan, seed: number, step: number) {
  const next = startRun(stage, plan, seed);
  for (let n = 0; n < step; n++) {
    stepRun(next);
    if (next.state.step !== n + 1)
      throw new Error("過去のステップを再現できません。");
  }
  return next;
}
