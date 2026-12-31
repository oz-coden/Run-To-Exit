import type { LogEntry, Plan, Stage } from "./model";
import { campaign } from "./campaign";
export interface Room {
  stage: Stage;
  hint: string;
  clue?: string;
  lesson: string;
  requires: string[];
  solution: Plan;
  failure: Plan;
  target: number;
  challenge: string;
  qualifies: (logs: readonly LogEntry[]) => boolean;
}

export interface Chapter {
  number: number;
  code: string;
  name: string;
  rooms: Room[];
  required: string[];
  minimum: number;
  messages: string[];
}
export const [chapter, second] = campaign;
export const rooms = chapter.rooms;
export const allRooms = campaign.flatMap((c) => c.rooms);
const byId = new Map(
  campaign.flatMap((c) => c.rooms.map((r) => [r.stage.id, c] as const)),
);
export function chapterOf(room: Room) {
  const area = byId.get(room.stage.id);
  if (!area) throw Error("Unknown room");
  return area;
}
export function availableChapters(done: ReadonlySet<string>) {
  const result: Chapter[] = [];
  for (const c of campaign) {
    result.push(c);
    if (!completed(done, c)) break;
  }
  return result;
}
export function unlocked(room: Room, cleared: ReadonlySet<string>) {
  return (
    availableChapters(cleared).includes(chapterOf(room)) &&
    room.requires.every((id) => cleared.has(id))
  );
}
export function completed(cleared: ReadonlySet<string>, area = chapter) {
  return (
    area.required.every((id) => cleared.has(id)) &&
    area.rooms.filter((r) => cleared.has(r.stage.id)).length >= area.minimum
  );
}
