import { checkCommandLimit, moveLimit, waitLimit } from "./plans";
import type { Command } from "./model";
import { sameCommand } from "./model/commands";

export function sameProgram(a: Command[], b: Command[]) {
  return a.length === b.length && a.every((c, i) => sameCommand(c, b[i]));
}

// A variable-duration command has a known first action, but no known end yet.
export function duration(c: Command) {
  switch (c.kind) {
    case "move":
      return c.count;
    case "wait":
      return c.steps;
    case "interact":
      return 1;
    default:
      return null;
  }
}

export function repeat(c: Command, length: number): Command {
  if (c.kind === "move") return { ...c, count: length };
  if (c.kind === "wait") return { ...c, steps: length };
  return c;
}

export type ActionSlot = { command: Command; index: number; offset: number };
export function actionAt(
  program: Command[],
  offset: number,
): ActionSlot | undefined {
  if (!Number.isSafeInteger(offset) || offset < 0) return;
  for (let index = 0; index < program.length; index++) {
    const command = program[index];
    const size = duration(command);
    if (size === null)
      return offset === 0 ? { command, index, offset } : undefined;
    if (offset < size) return { command, index, offset };
    offset -= size;
  }
}

// The first variable-duration action is visible, later step numbers are unknown.
export function visibleLength(list: Command[]) {
  let n = 0;
  for (const c of list) {
    const length = duration(c);
    if (length === null) return n + 1;
    n += length;
  }
  return n;
}

// Undo the last command's final action even when an earlier route has
// unknown duration. The last action need not have a known step number.
export function undoAction(program: Command[]) {
  const next = program.slice();
  const last = next.pop();
  if (last) {
    const length = duration(last);
    if (length !== null && length > 1) next.push(repeat(last, length - 1));
  }
  return next;
}

export function appendAction(program: Command[], c: Command) {
  const prev = program.at(-1);
  if (
    c.kind === "move" &&
    prev?.kind === "move" &&
    c.direction === prev.direction &&
    c.count + prev.count <= moveLimit
  )
    program[program.length - 1] = { ...prev, count: prev.count + c.count };
  else if (
    c.kind === "wait" &&
    prev?.kind === "wait" &&
    c.steps + prev.steps <= waitLimit
  )
    program[program.length - 1] = { kind: "wait", steps: prev.steps + c.steps };
  else program.push(c);
}

// A blank cell is a future start time. Pad only on confirmation, and never
// guess the end of an automatic route or conditional wait.
export function scheduleAction(
  program: Command[],
  at: number,
  action: Command,
) {
  if (actionAt(program, at)) return editAction(program, at, action);
  if (!Number.isSafeInteger(at) || at < 0) throw Error("手数が不正です。");
  let gap = at;
  for (const item of program) {
    const n = duration(item);
    if (n === null) throw Error("この手の開始時刻は未確定です。");
    gap -= n;
  }
  const next = program.slice();
  while (gap > 0) {
    const last = next.at(-1);
    const available =
      last?.kind === "wait" && last.steps < waitLimit
        ? waitLimit - last.steps
        : waitLimit;
    const steps = Math.min(gap, available);
    appendAction(next, { kind: "wait", steps });
    checkCommandLimit(next, program.length);
    gap -= steps;
  }
  appendAction(next, action);
  checkCommandLimit(next, program.length);
  return next;
}

// Split only the run containing the selected action. Do not allocate per tick.
export function editAction(
  program: Command[],
  at: number,
  replacement: Command | null,
  insert = false,
) {
  const slot = actionAt(program, at);
  if (!slot) throw new Error("指定した行動がありません。");
  const { index, command, offset } = slot;
  // Re-selecting the same action must not coalesce separate commands.
  // Command boundaries identify the failed instruction in the run log.
  if (!insert && replacement && sameCommand(repeat(command, 1), replacement))
    return program.slice();
  const rest = (duration(command) ?? 1) - offset - Number(!insert);
  const result = program.slice(0, index);
  if (offset) appendAction(result, repeat(command, offset));
  if (replacement) appendAction(result, replacement);
  if (rest) appendAction(result, repeat(command, rest));
  if (program[index + 1]) appendAction(result, program[index + 1]);
  result.push(...program.slice(index + 2));
  checkCommandLimit(result, program.length);
  return result;
}
