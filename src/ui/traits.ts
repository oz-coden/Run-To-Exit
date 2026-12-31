import type { Person, Trait } from "../model";
export function spriteIndex(id: string) {
	const slot = ["A", "B", "C", "D"].indexOf(id);
	if (slot === -1) throw Error("Unsupported person marker: " + id);
	return slot;
}
const names: Record<Trait, string> = {
	small: "小柄",
	strong: "力持ち",
	operator: "設備操作",
};
export function describeTraits(person: Person) {
	return person.traits?.map((t) => names[t]).join("・") ?? "";
}
