import { key } from "./stage";
import type { PersonState, World } from "./types";

// Only a live step owns this derived map. Rewind, forks and failed commits
// can rebuild it from the immutable world without copying it into history.
const positions = new WeakMap<World, Map<string, string>>();
export class Occupancy {
  private cells?: Map<string, string>;
  constructor(private readonly before: World) {
    this.cells = positions.get(before);
    positions.delete(before);
  }
  at(cell: string, people: PersonState[]) {
    if (!this.cells) {
      this.cells = new Map();
      for (const person of people)
        if (!person.escaped) this.cells.set(key(person), person.id);
    }
    return this.cells.get(cell);
  }
  move(slot: number, after: PersonState) {
    if (!this.cells) return;
    const before = this.before.people[slot];
    if (!after.escaped && before.x === after.x && before.y === after.y) return;
    // A follower processed earlier may already own the vacated cell.
    const from = key(before);
    if (this.cells.get(from) === before.id) this.cells.delete(from);
    if (!after.escaped) this.cells.set(key(after), after.id);
  }
  commit(world: World) {
    if (this.cells) positions.set(world, this.cells);
  }
}
