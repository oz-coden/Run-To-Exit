import {
	appendAction,
	scheduleAction,
	actionAt,
	editAction,
	undoAction,
	visibleLength,
} from "../actions";
import type { Command, Direction, Plan } from "../model";
import type { Playback } from "../playback";
import { $, guard, click } from "./widgets";
import { renderTimeline, windowSize, pageFor } from "./timeline-view";

export type Timeline = ReturnType<typeof createTimeline>;

export function createTimeline(
	p: Playback,
	initial: string,
	onChoose: (id: string) => void,
	onEdited: () => void,
) {
	const { stage } = p;
	for (const actor of stage.people) {
		const lane = document.createElement("div");
		lane.id = actor.id.toLowerCase();
		lane.className = "lane";
		$("sheet").append(lane);
	}
	let person = initial,
		offset = 0,
		pick: number | null = null;
	function choose(id: string, at: number | null = null) {
		if (!p.canEdit(id)) return;
		if (id !== person && at === null && (!p.run || p.editing)) {
			offset = pageFor(visibleLength(p.editablePlan[id]));
		}
		person = id;
		pick = at;
		onChoose(id);
		draw();
	}
	const slots = () => p.editablePlan[person];
	function setCommands(items: Command[], follow = true) {
		p.setCommands(person, items);
		if (follow && (!p.run || p.editing)) offset = pageFor(visibleLength(items));
		pick = null;
		onEdited();
		draw();
	}
	function add(c: Command, merge = true) {
		if (pick !== null)
			return setCommands(scheduleAction(slots(), pick, c), false);
		const next = slots().slice();
		if (merge) appendAction(next, c);
		else next.push(c);
		setCommands(next);
	}
	function load(plan: Plan, seed = 0) {
		if (!p.loadDraft(plan, seed)) return;
		if (!p.run) offset = 0;
		pick = null;
		onEdited();
		draw();
	}
	for (const device of stage.switches) {
		const b = document.createElement("button");
		const label =
			device.id.toUpperCase() +
			" を操作" +
			(device.operatorOnly ? "（設備操作）" : "");
		if (stage.people.length > 2 && stage.switches.length === 1) {
			b.textContent = device.id.toUpperCase();
			b.setAttribute("aria-label", label);
			b.title = label;
		} else b.textContent = label;
		b.onclick = () => guard(() => add({ kind: "interact", target: device.id }));
		$("devices").append(b);
	}
	for (const el of document.querySelectorAll<HTMLButtonElement>("[data-dir]")) {
		el.onclick = () =>
			guard(() =>
				add({ kind: "move", direction: el.dataset.dir as Direction, count: 1 }),
			);
	}
	click("wait", () => add({ kind: "wait", steps: 1 }));
	click("undo", () => setCommands(undoAction(slots())));
	click("insert", () => {
		if (pick !== null)
			setCommands(
				editAction(slots(), pick, { kind: "wait", steps: 1 }, true),
				false,
			);
	});
	click("remove", () => {
		if (pick !== null) setCommands(editAction(slots(), pick, null), false);
	});
	click("unselect", () => {
		pick = null;
		draw();
	});
	click("earlier", () => {
		offset = Math.max(0, offset - windowSize);
		pick = null;
		draw();
	});
	click("later", () => {
		offset += windowSize;
		pick = null;
		draw();
	});
	function draw() {
		offset = renderTimeline(p, { person, pick, offset }, choose);
	}
	function sync() {
		if (!p.canEdit(person)) {
			person = p.world.people.find((a) => !a.escaped)!.id;
			onChoose(person);
		}
		pick = null;
		offset = p.editing ? 0 : pageFor(p.run?.conflict?.step ?? p.world.step);
		draw();
	}
	return {
		get selected() {
			return person;
		},
		get picked() {
			if (pick === null) return;
			const slot = actionAt(slots(), pick);
			return {
				step: (p.editing ? p.world.step : 0) + pick + 1,
				command: slot?.command,
				gap: Math.max(0, pick - visibleLength(slots())),
			};
		},
		choose,
		setCommands,
		load,
		sync,
		add,
	};
}
