import { appendAction, actionAt, duration, editAction } from "../timeline";
import { commandText, type Command, type Direction, type Plan } from "../model";
import type { Playback } from "../playback";
import { $, btn, icon, guard, click, pad } from "./widgets";

function glyph(c: Command) {
	if (c.kind === "move") return icon(c.direction);
	if (c.kind === "interact") return c.target.toUpperCase();
	return c.kind === "go" ? "自" : c.kind === "wait" ? "待" : "条";
}
function actionLabel(c: Command) {
	if (c.kind === "move")
		return (
			{ left: "左", right: "右", up: "上", down: "下" }[c.direction] + "へ1歩"
		);
	if (c.kind === "wait") return "1ステップ待機";
	return commandText(c);
}
// The first variable-duration action is visible, later step numbers are unknown.
function size(list: Command[]) {
	let n = 0;
	for (const c of list) {
		const length = duration(c);
		if (length === null) return n + 1;
		n += length;
	}
	return n;
}

const windowSize = 5;
const pageFor = (n: number) =>
	Math.floor(Math.max(0, n - 1) / windowSize) * windowSize;
export type Timeline = ReturnType<typeof createTimeline>;

export function createTimeline(
	p: Playback,
	initial: string,
	onChoose: (id: string) => void,
	onEdited: () => void,
) {
	const { stage } = p;
	let person = initial,
		offset = 0,
		pick: number | null = null;
	function choose(id: string, at: number | null = null) {
		if (!p.canEdit(id)) return;
		person = id;
		pick = at;
		onChoose(id);
		draw();
	}
	const slots = () => p.editablePlan[person];
	function setCommands(items: Command[], follow = true) {
		p.setCommands(person, items);
		if (follow && (!p.run || p.editing)) offset = pageFor(size(items));
		pick = null;
		onEdited();
		draw();
	}
	function add(c: Command, merge = true) {
		if (pick !== null) return setCommands(editAction(slots(), pick, c), false);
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
		b.textContent = device.id.toUpperCase() + " を操作";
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
	click("undo", () => {
		const next = slots().slice(),
			last = next.pop();
		if (last?.kind === "move" && last.count > 1)
			next.push({ ...last, count: last.count - 1 });
		if (last?.kind === "wait" && last.steps > 1)
			next.push({ ...last, steps: last.steps - 1 });
		setCommands(next);
	});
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
		const { world, run, editing } = p;
		const conflict = run?.conflict;
		const live = !!run && !editing,
			base = editing ? world.step : 0;
		const plan = live ? run.plan : p.editablePlan;
		const n = world.step;
		const max = Math.max(
			0,
			...Object.values(plan).map(size),
			live ? (conflict?.step ?? n) : 0,
		);
		if (offset >= max) offset = pageFor(max);
		const active = live ? (conflict?.step ?? n) : 0;
		const canPlan = !live && p.canEdit(person);
		const numbers = Array.from(
			{ length: windowSize },
			(_, i) => base + offset + i + 1,
		);
		$("scale").innerHTML =
			"<span></span>" +
			numbers
				.map(
					(t) => `<span class="${active === t ? "lit" : ""}">${pad(t)}</span>`,
				)
				.join("");
		const focused = (document.activeElement as HTMLElement)?.dataset.key;
		for (const actor of stage.people) {
			const row = $(actor.id.toLowerCase()),
				chosen = person === actor.id;
			let label = actor.name;
			if (live && world.people.find((x) => x.id === actor.id)?.escaped)
				label = "脱出";
			const who = document.createElement("button");
			who.className = "person";
			who.dataset.key = actor.id;
			who.setAttribute(
				"aria-label",
				actor.name + "を選ぶ" + (label === "脱出" ? "（脱出済み）" : ""),
			);
			who.setAttribute("aria-pressed", String(chosen));
			who.disabled = !p.canEdit(actor.id);
			who.innerHTML = `<span class="mark">${actor.id}</span>${label}`;
			who.onclick = () => guard(() => choose(actor.id));
			row.replaceChildren(who);
			const items = plan[actor.id];
			const uncertain = items.some((item) => duration(item) === null)
				? size(items)
				: Infinity;
			for (const t of numbers) {
				const at = t - base - 1,
					slot = actionAt(plan[actor.id], at),
					c = slot?.command;
				const selected = chosen && pick === at;
				const cell = document.createElement("button");
				cell.className = "cell";
				cell.dataset.key = actor.id + t;
				cell.classList.toggle("filled", !!c);
				cell.classList.toggle("current", active === t && !conflict);
				cell.classList.toggle("fail", active === t && !!conflict);
				cell.classList.toggle("picked", selected);
				const desc = c ? actionLabel(c) : at >= uncertain ? "未確定" : "空き";
				const variable = at >= uncertain;
				cell.setAttribute("aria-label", `${actor.id}、ステップ${t}、${desc}`);
				cell.title = desc;
				cell.innerHTML = c ? glyph(c) : variable ? "…" : "<i></i>";
				cell.disabled = live || !c || !p.canEdit(actor.id);
				if (!cell.disabled) cell.setAttribute("aria-pressed", String(selected));
				cell.onclick = () =>
					guard(() => {
						choose(actor.id, selected ? null : at);
					});
				row.append(cell);
			}
		}
		if (focused)
			document
				.querySelector<HTMLButtonElement>(`button[data-key="${focused}"]`)
				?.focus({ preventScroll: true });
		$("paging").hidden = max <= windowSize;
		btn("earlier").disabled = !offset;
		btn("later").disabled = offset + windowSize >= max;
		const name = stage.people.find((x) => x.id === person)!.name;
		const prompt = $("instruction");
		prompt.dataset.person = person;
		prompt.textContent =
			pick === null
				? name + "の行動を追加"
				: `${name}の${base + pick + 1}手目を変更`;
		btn("undo").disabled = !slots().length || pick !== null;
		$("keys").hidden =
			$("devices").hidden =
			prompt.parentElement!.hidden =
				!canPlan;
		$("modify").hidden = pick === null || !canPlan;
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
		get step() {
			return pick === null ? null : (p.editing ? p.world.step : 0) + pick + 1;
		},
		choose,
		setCommands,
		load,
		sync,
		add,
	};
}
