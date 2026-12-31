import {
	same,
	type Command,
	type Direction,
	type Point,
	type Stage,
} from "../model";
import { moveLimit, waitLimit } from "../plans";
import { $, guard, val } from "./widgets";

function select(id: string, label: string, values: [string, string][]) {
	const options = values
		.map(([v, t]) => `<option value="${v}">${t}</option>`)
		.join("");
	return `<label>${label}<select id="${id}">${options}</select></label>`;
}
function number(id: string, label: string, max: number, value = 1, min = 1) {
	return `<label>${label}<input type="text" inputmode="numeric" required id="${id}" value="${value}" data-min="${min}" data-max="${max}"></label>`;
}
function integer(id: string) {
	const input = $<HTMLInputElement>(id);
	const raw = input.value.trim(),
		n = Number(raw);
	const low = Number(input.dataset.min),
		high = Number(input.dataset.max);
	if (!/^\d+$/.test(raw) || !Number.isSafeInteger(n) || n < low || n > high) {
		input.focus();
		throw Error(
			`${input.labels?.[0].textContent} は${low}〜${high}の整数で入力してください。`,
		);
	}
	return n;
}

function showField(fields: HTMLElement, id: string, visible: boolean) {
	const field = fields.querySelector<HTMLInputElement | HTMLSelectElement>(
		"#" + id,
	);
	if (!field) return;
	field.disabled = !visible;
	field.closest("label")!.hidden = !visible;
}

export function commandForm(
	stage: Stage,
	person: string,
	picked: Point | undefined,
	selection: { step: number; command?: Command; gap: number } | undefined,
	submit: (item: Command) => void,
) {
	const previous = selection?.command;
	const target =
		previous?.kind === "go"
			? previous
			: previous?.kind === "until" && previous.condition.kind === "at"
				? previous.condition
				: (picked ?? stage.exits[0]);
	const previousActor =
		previous?.kind === "until" && previous.condition.kind !== "door"
			? previous.condition.actor
			: undefined;
	const others = stage.people.filter(
		(x) => x.id !== person || x.id === previousActor,
	);
	const subject = others.length === 1 ? others[0].name : "仲間";
	const coords = () =>
		number("cx", "X 座標", stage.rows[0].length - 1, target.x, 0) +
		number("cy", "Y 座標", stage.rows.length - 1, target.y, 0);
	const actions: [string, string][] = [
		["move", "方向へ移動"],
		["go", "座標まで自動移動"],
		["wait", "ステップ数で待機"],
		["until", "条件を満たすまで待機"],
	];
	if (stage.switches.length) actions.push(["interact", "スイッチを操作"]);
	const form = $<HTMLFormElement>("form");
	form.innerHTML =
		select("kind", previous ? "変更する行動" : "追加する命令", actions) +
		`<div id="fields"></div>
 ${selection?.gap ? `<p>先に${selection.gap}手の待機が入ります。</p>` : ""}
 <button class="primary" type="submit">${selection ? selection.step + (previous ? "手目を変更" : "手目から追加") : "命令を追加"}</button>`;
	const device = stage.switches.find((s) => same(s, target));
	const kind = $<HTMLSelectElement>("kind");
	if (previous) kind.value = previous.kind;
	else if (device) kind.value = "interact";
	else if (picked) kind.value = "go";
	function showFields() {
		const fields = $("fields");
		switch (kind.value) {
			case "move":
				fields.innerHTML =
					select("direction", "方向", [
						["up", "↑ 上"],
						["right", "→ 右"],
						["down", "↓ 下"],
						["left", "← 左"],
					]) + number("length", "マス数", moveLimit);
				break;
			case "go":
				fields.innerHTML = coords();
				break;
			case "wait":
				fields.innerHTML = number("length", "待機するステップ数", waitLimit);
				break;
			case "interact":
				fields.innerHTML = select(
					"device",
					"スイッチ",
					stage.switches.map((s) => [
						s.id,
						`${s.id.toUpperCase()} · (${s.x}, ${s.y})${s.operatorOnly ? " · 設備操作" : ""}`,
					]),
				);
				if (device) $<HTMLSelectElement>("device").value = device.id;
				break;
			case "until": {
				const values: [string, string][] = [
					["escaped", subject + "が脱出"],
					["at", subject + "が指定座標に到着"],
				];
				if (stage.doors.length)
					values.unshift(
						["open", "ゲートが開く"],
						["closed", "ゲートが閉じる"],
					);
				// Keep each input mounted while the condition changes so switching
				// between gate and actor conditions preserves both selections.
				fields.innerHTML =
					select("condition", "待つ条件", values) +
					(stage.doors.length > 1
						? select(
								"gateTarget",
								"ゲート",
								stage.doors.map((d) => [d.id, d.name]),
							)
						: "") +
					(others.length > 1
						? select(
								"actorTarget",
								"待つ相手",
								others.map((p) => [p.id, p.id + " " + p.name]),
							)
						: "") +
					coords() +
					"<p>条件の判定と解除に1手使います。</p>";
				const condition = $<HTMLSelectElement>("condition");
				const saved =
					previous?.kind === "until" ? previous.condition : undefined;
				if (saved) {
					condition.value =
						saved.kind === "door"
							? saved.open
								? "open"
								: "closed"
							: saved.kind;
					if (saved.kind === "door" && stage.doors.length > 1)
						$<HTMLSelectElement>("gateTarget").value = saved.door;
					if (saved.kind !== "door" && others.length > 1)
						$<HTMLSelectElement>("actorTarget").value = saved.actor;
				}
				function showTargets() {
					const kind = condition.value;
					const gate = kind === "open" || kind === "closed";
					showField(fields, "gateTarget", gate);
					showField(fields, "actorTarget", !gate);
					showField(fields, "cx", kind === "at");
					showField(fields, "cy", kind === "at");
				}
				condition.onchange = showTargets;
				showTargets();
			}
		}
	}
	function command(): Command {
		const actor =
			form.querySelector<HTMLSelectElement>("#actorTarget")?.value ??
			others[0]?.id;
		switch (kind.value) {
			case "move":
				return {
					kind: "move",
					direction: val("direction") as Direction,
					count: integer("length"),
				};
			case "go":
				return { kind: "go", x: integer("cx"), y: integer("cy") };
			case "wait":
				return { kind: "wait", steps: integer("length") };
			case "interact":
				return { kind: "interact", target: val("device") };
			case "until": {
				const k = val("condition");
				return {
					kind: "until",
					condition:
						k === "escaped"
							? { kind: k, actor }
							: k === "at"
								? { kind: k, actor, x: integer("cx"), y: integer("cy") }
								: {
										kind: "door",
										door:
											stage.doors.length > 1
												? val("gateTarget")
												: stage.doors[0].id,
										open: k === "open",
									},
				};
			}
			default:
				throw Error("命令を選択してください。");
		}
	}
	showFields();
	// A cell denotes one action even in the middle of a multi-step command.
	if (previous?.kind === "move")
		$<HTMLSelectElement>("direction").value = previous.direction;
	if (previous?.kind === "interact")
		$<HTMLSelectElement>("device").value = previous.target;
	kind.onchange = showFields;
	form.onsubmit = (e) => {
		e.preventDefault();
		guard(() => submit(command()));
	};
}
