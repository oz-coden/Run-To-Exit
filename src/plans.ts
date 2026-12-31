import { saveScope } from "./save-scope";
import { SaveCodec, type SaveStorage } from "@simpludify/persistence";
import {
  fields,
  integerIn,
  listOf,
  oneOf,
  recordValue,
  ValidationError,
  type Decoder,
} from "@simpludify/validation";
import type { Command, Condition, Plan, Stage } from "./model";

export interface Program {
  plan: Plan;
  seed: number;
}

export const commandLimit = 50;
export const moveLimit = 50;
export const waitLimit = 100;

// An automatic route can expand beyond the limit in an editable tail.
// Allow edits that do not increase its size. Committing uses the strict limit.
export function checkCommandLimit(
  program: readonly Command[],
  previousLength = 0,
) {
  if (program.length > Math.max(commandLimit, previousLength))
    throw new Error(
      `実行済みの部分を含めて1人${commandLimit}命令までです。命令を減らしてください。`,
    );
}

export const seedValue = integerIn(0, 0xffff_ffff);
export const storageKey = saveScope + ".draft";
export const rulesVersion = 2;
export const stageRevision = 1;

export function planSchema(stage: Stage, limit = commandLimit) {
  const actor = oneOf(...stage.people.map((p) => p.id));
  const target = oneOf(...stage.switches.map((s) => s.id));
  const door = oneOf(...stage.doors.map((d) => d.id));
  const position = {
    x: integerIn(0, stage.rows[0].length - 1),
    y: integerIn(0, stage.rows.length - 1),
  };
  const conditions = {
    at: fields({ kind: oneOf("at"), actor, ...position }),
    escaped: fields({ kind: oneOf("escaped"), actor }),
    door: fields({ kind: oneOf("door"), door, open: oneOf(true, false) }),
  };
  const condition: Decoder<Condition> = (value, path = "$") => {
    const kind = oneOf(
      "at",
      "escaped",
      "door",
    )(recordValue(value, path).kind, path + ".kind");
    return conditions[kind](value, path);
  };
  const commands = {
    move: fields({
      kind: oneOf("move"),
      direction: oneOf("up", "right", "down", "left"),
      count: integerIn(1, moveLimit),
    }),
    wait: fields({ kind: oneOf("wait"), steps: integerIn(1, waitLimit) }),
    go: fields({ kind: oneOf("go"), ...position }),
    interact: fields({ kind: oneOf("interact"), target }),
    until: fields({ kind: oneOf("until"), condition }),
  };
  const command: Decoder<Command> = (value, path = "$") => {
    const kind = recordValue(value, path).kind;
    if (typeof kind !== "string" || !Object.hasOwn(commands, kind))
      throw new ValidationError(path + ".kind", "known command");
    return commands[kind as keyof typeof commands](value, path);
  };
  const program = listOf(command, limit);
  const plan: Decoder<Plan> = fields(
    Object.fromEntries(stage.people.map((p) => [p.id, program])),
  );
  return { actor, program, plan };
}

export function draftCodec(stage: Stage) {
  const { plan } = planSchema(stage);
  // Keep the original key for existing relay-room drafts.
  const key =
    stage.id === "relay-room-v1" ? storageKey : storageKey + "." + stage.id;
  const decode = fields({
    // Version 2 changes only which simultaneous moves are accepted.
    rules: oneOf(1, rulesVersion),
    stage: oneOf(stage.id),
    revision: oneOf(stageRevision),
    seed: seedValue,
    plan,
  });
  const codec = new SaveCodec({
    id: "run-to-exit.plan",
    version: 1,
    decode,
    maxChars: 32_768,
  });
  return {
    save(storage: SaveStorage, draft: Plan, seed: number) {
      codec.save(storage, key, {
        rules: rulesVersion,
        stage: stage.id,
        revision: stageRevision,
        seed,
        plan: draft,
      });
    },
    load(storage: SaveStorage) {
      return codec.load(storage, key);
    },
  };
}
