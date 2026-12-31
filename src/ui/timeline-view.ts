import { actionAt, duration, visibleLength } from "../actions";
import { committedActions, futurePlan } from "../timeline";
import { commandText, type Command, type Person } from "../model";
import { describeTraits } from "./traits";
import type { Playback } from "../playback";
import { $, btn, icon, guard, pad, dialog } from "./widgets";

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

export const windowSize = 5;
export const pageFor = (n: number) =>
	Math.floor(Math.max(0, n - 1) / windowSize) * windowSize;

interface Selection {
	person: string;
	pick: number | null;
	offset: number;
}

type TimelineSource = Pick<
	Playback,
	"stage" | "world" | "run" | "editing" | "editablePlan" | "canEdit"
>;
type Choose = (id: string, at?: number | null) => void;

// Render only the visible window. A shortened plan may move the last page.
export function renderTimeline(
	p: TimelineSource,
	{ person, pick, offset }: Selection,
	choose: Choose,
) {
	const { stage, world, run, editing } = p;
	const conflict = run?.conflict;
	const live = !!run && !editing,
		base = editing ? world.step : 0;
	const plan = live ? futurePlan(run) : p.editablePlan;
	const n = world.step;
	const max = Math.max(
		0,
		...Object.values(plan).map(
			(items) => visibleLength(items) + (live ? n : 0),
		),
		live ? (conflict?.step ?? n) : 0,
	);
	if (offset >= max) offset = pageFor(max);
	const active = live ? (conflict?.step ?? n) : 0;
	const canPlan = !live && p.canEdit(person);
	const numbers = Array.from(
		{ length: windowSize },
		(_, i) => base + offset + i + 1,
	);
	const history = live
		? committedActions(run, numbers[0], offset + windowSize)
		: undefined;
	$("scale").classList.toggle("compact", numbers[windowSize - 1] >= 1000);
	$("ticks").innerHTML = numbers
		.map((t) => `<span class="${active === t ? "lit" : ""}">${pad(t)}</span>`)
		.join("");
	const origin = document.activeElement;
	const focused = (origin as HTMLElement)?.dataset.key;
	const modifying = $("modify").contains(origin);
	for (const actor of stage.people) {
		const row = $(actor.id.toLowerCase()),
			chosen = person === actor.id;
		const escaped =
			live && !!world.people.find((x) => x.id === actor.id)?.escaped;
		const enabled = p.canEdit(actor.id);
		row.replaceChildren(personButton(actor, chosen, escaped, enabled, choose));
		const items = plan[actor.id];
		const uncertain = items.some((item) => duration(item) === null)
			? visibleLength(items)
			: Infinity;
		for (const t of numbers) {
			const at = t - (live ? n : base) - 1;
			const c =
				at < 0 ? history?.get(t)?.get(actor.id) : actionAt(items, at)?.command;
			const selected = chosen && pick === at;
			const cell = document.createElement("button");
			cell.className = "cell";
			cell.dataset.key = actor.id + t;
			cell.classList.toggle("filled", !!c);
			cell.classList.toggle("current", active === t && !conflict);
			cell.classList.toggle(
				"fail",
				active === t && !!conflict && conflict.actors.includes(actor.id),
			);
			cell.classList.toggle("picked", selected);
			const preview =
				!live && chosen && pick !== null && at < pick && !c && at < uncertain;
			cell.classList.toggle("previewWait", preview);
			const desc = c
				? actionLabel(c)
				: at >= uncertain
					? "未確定"
					: preview
						? "待機予定"
						: live
							? "空き"
							: "空き、ここから追加";
			const variable = at >= uncertain;
			cell.setAttribute("aria-label", `${actor.id}、ステップ${t}、${desc}`);
			cell.title = desc;
			cell.innerHTML = c
				? glyph(c)
				: variable
					? "…"
					: preview
						? "待"
						: "<i></i>";
			cell.disabled = live || variable || !enabled;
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
	$("paging").style.visibility = max <= windowSize ? "hidden" : "visible";
	btn("earlier").disabled = !offset;
	btn("later").disabled = offset + windowSize >= max;
	const selecting = renderControls(p, person, pick, base, canPlan);
	if (
		!dialog.open &&
		((focused && document.activeElement === document.body) ||
			(modifying && !selecting) ||
			(origin instanceof HTMLButtonElement &&
				origin.disabled &&
				(origin === btn("undo") || $("paging").contains(origin))))
	) {
		$(person.toLowerCase())
			.querySelector<HTMLButtonElement>(".person")
			?.focus({ preventScroll: true });
	}
	return offset;
}

function personButton(
	actor: Person,
	chosen: boolean,
	escaped: boolean,
	enabled: boolean,
	choose: Choose,
) {
	const label = escaped ? "脱出" : actor.name;
	const who = document.createElement("button");
	who.className = "person";
	who.dataset.key = actor.id;
	who.setAttribute(
		"aria-label",
		actor.name + "を選ぶ" + (escaped ? "（脱出済み）" : ""),
	);
	const ability = describeTraits(actor);
	if (ability) {
		who.title = ability;
		who.setAttribute("aria-description", ability);
	}
	who.setAttribute("aria-pressed", String(chosen));
	who.disabled = !enabled;
	who.innerHTML = `<span class="mark">${actor.id}</span>${label}`;
	who.onclick = () => guard(() => choose(actor.id));
	return who;
}

function renderControls(
	p: TimelineSource,
	person: string,
	pick: number | null,
	base: number,
	canPlan: boolean,
) {
	const { stage } = p;
	const slots = p.editablePlan[person];
	const current = stage.people.find((x) => x.id === person)!;
	const name = current.name;
	const ability =
		describeTraits(current) ||
		(stage.people.some((a) => a.traits?.length) ? "特性なし" : "");
	const prompt = $("instruction");
	prompt.dataset.person = person;
	const selecting = pick !== null && canPlan;
	const heading =
		pick !== null ? name + " " + (base + pick + 1) + "手目" : "行動計画";
	if ($("planTitle").textContent !== heading)
		$("planTitle").textContent = heading;
	const tip = ability
		? name + " · " + ability
		: slots.some((c) => duration(c) === null)
			? name + " · " + slots.length + "命令"
			: name + "の行動を追加";
	if (prompt.textContent !== tip) prompt.textContent = tip;
	btn("undo").hidden = prompt.hidden = selecting;
	btn("undo").disabled = !slots.length || pick !== null;
	$("keys").hidden = $("devices").hidden = $("actionHead").hidden = !canPlan;
	$("modify").hidden = !selecting;
	const gap = pick === null ? -1 : pick - visibleLength(slots);
	btn("insert").hidden = btn("remove").hidden = gap >= 0;
	const info = $("gapInfo");
	info.hidden = gap < 0;
	info.textContent = gap < 0 ? "" : gap ? gap + "手待って追加" : "ここから追加";
	return selecting;
}
