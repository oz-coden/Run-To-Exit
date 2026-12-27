import { fields, integerIn, oneOf, type Decoder } from "@simpludify/validation";
import { advance, same, stepRun, type Plan, type Run, type Stage } from "./model";
import { replaySteps } from "./model/run";
import { commandLimit, planSchema, seedValue, type Program } from "./plans";
import type { Playback } from "./playback";

export interface Attempt extends Program {
  step: number;
}
export interface Interruption {
  draft: Program;
  run: (Attempt & { conflict: boolean | "v1" }) | null;
  editing: Plan | null;
  selected: string;
  speed: number;
}

// Never let a malformed save request unbounded replay on the UI thread.
export const replayLimit = 20000;

// A cleared run belongs in the results, not in the resume buffer.
// A different draft may still be waiting for the next restart.
export function captureInterruption(
  playback: Playback,
  selected: string,
): Interruption | null {
  const { draft, editing, speed } = playback;
  const run = playback.world.cleared ? null : playback.run;
  if (run && run.state.step > replayLimit)
    throw new Error(
      `中断保存できるのは${replayLimit}ステップまでです。戻り先を指定して巻き戻してください。`,
    );
  if (!run) {
    if (playback.world.cleared && !playback.draftChanged) return null;
    if (!Object.values(draft.plan).some((items) => items.length)) return null;
  }
  return structuredClone({
    draft,
    run: run && {
      plan: run.plan,
      seed: run.seed,
      step: run.state.step,
      conflict: !!run.conflict,
    },
    editing: editing ?? null,
    selected,
    speed,
  });
}

function nullable<T>(decode: Decoder<T>): Decoder<T | null> {
  return (value, path) => (value === null ? null : decode(value, path));
}

export function decodeInterruption(stage: Stage): Decoder<Interruption> {
  const { plan, actor } = planSchema(stage);
  // An in-flight automatic route can expand to several editable commands.
  // Only the temporary tail may exceed the normal executable plan limit.
  const tail = planSchema(
    stage,
    commandLimit + stage.rows.length * stage.rows[0].length,
  ).plan;
  return fields({
    draft: fields({ plan, seed: seedValue }),
    run: nullable(
      fields({
        plan,
        seed: seedValue,
        step: integerIn(0, replayLimit),
        conflict: oneOf<boolean | "v1">(true, false, "v1"),
      }),
    ),
    editing: nullable(tail),
    selected: actor,
    speed: oneOf(0.5, 1, 2, 4),
  });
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
export function resume(stage: Stage, raw: Interruption) {
  const saved = decodeInterruption(stage)(raw);
  const { run: attempt, editing } = saved;
  const run =
    attempt && replaySteps(stage, attempt.plan, attempt.seed, attempt.step);
  if (run && attempt) {
    if (run.state.cleared) throw Error("中断位置を再現できません。");
    const resolved = attempt.conflict === "v1" && isNewlyAllowedMove(run);
    if (attempt.conflict && !resolved) {
      stepRun(run);
      if (!run.conflict) throw Error("停止理由を再現できません。");
    }
  } else if (editing) throw Error("実行前の計画に続きはありません。");
  return { ...saved, run };
}
