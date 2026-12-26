export function freeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

// Base records are immutable. Copy the slot array only on the first write,
// and copy each touched record at most once. Nested values remain shared.
export class DraftList<T extends object> {
  private changed?: T[];
  private readonly edits: T[] = [];
  constructor(private readonly base: T[]) {}
  get rows() {
    return this.changed ?? this.base;
  }
  edit(slot: number): T {
    this.changed ??= this.base.slice();
    const rows = this.changed;
    if (rows[slot] === this.base[slot]) {
      rows[slot] = { ...this.base[slot] };
      this.edits.push(rows[slot]);
    }
    return rows[slot];
  }
  finish(): T[] {
    if (!this.changed) return this.base;
    for (const row of this.edits) freeze(row);
    Object.freeze(this.changed);
    return this.changed;
  }
}
