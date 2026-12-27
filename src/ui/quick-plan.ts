import { CanvasColumn, CanvasRow, CanvasPanel } from "@simpludify/web";
import { commandText, type Command, type Plan, type Stage } from "../model";
import { appendAction, duration } from "../timeline";
import { commandLimit } from "../plans";
import { button, colors, heading, label } from "./widgets";
import { glyph, movementButtons } from "./timeline";

// Show the tail of each plan. A variable length command occupies one token,
// not an estimate of how long walking or waiting for a condition will take.
function tail(items: Command[]) {
	const result: string[] = [];
	for (let i = items.length - 1; i >= 0 && result.length < 6; i--) {
		const size = Math.min(6 - result.length, duration(items[i]) ?? 1);
		for (let j = 0; j < size; j++) result.unshift(glyph(items[i]));
	}
	const visible = result.slice(-5);
	if (result.length > 5) visible[0] = "…";
	return visible;
}

export function createQuickPlan(
	stage: Stage,
	actions: {
		select(id: string): void;
		set(items: Command[]): void;
		details(): void;
	},
) {
	let current: Command[] = [];
	const title = heading("行動計画", 2, { grow: 1, fontSize: 19 });
	const details = button("詳細な命令", actions.details, {
		fontSize: 14,
		color: colors.mint,
		background: colors.surface,
		padding: 4,
	});
	const rows = stage.people.map((p, i) => {
		const name = button(
			{
				text: (i ? "▲ " : "● ") + p.id + "  " + p.name,
				accessibleName: p.name + "を選ぶ",
			},
			() => actions.select(p.id),
			{
				padding: 4,
				width: 88,
				minHeight: 46,
				fontSize: 15,
			},
		);
		const sequence = button(
			"",
			() => {
				actions.select(p.id);
				if (current.length) actions.details();
			},
			{
				grow: 1,
				padding: 2,
				minWidth: 0,
				width: 0,
				minHeight: 46,
				fontSize: 20,
				textWrap: false,
			},
		);
		const line = CanvasRow([name, sequence], { gap: 5, shrink: 0 });
		return { name, line, p, sequence };
	});
	const error = label({ text: "", role: "alert" }, { color: 0xffb2a6 });
	error.visible = false;
	function push(command: Command) {
		const next = current.slice();
		appendAction(next, command);
		if (next.length > commandLimit) {
			error.visible = true;
			error.setText(
				"1人50命令までです。末尾を消すか「命令」で整理してください。",
			);
			return;
		}
		actions.set(next);
	}
	const undo = button(
		"1手消す",
		() => {
			const items = current.slice();
			const last = items.pop();
			if (!last) return;
			if (last.kind === "move" && last.count > 1)
				items.push({ ...last, count: last.count - 1 });
			if (last.kind === "wait" && last.steps > 1)
				items.push({ ...last, steps: last.steps - 1 });
			actions.set(items);
		},
		{
			fontSize: 13,
			background: colors.surface,
			color: colors.muted,
			padding: 4,
		},
	);
	const instruction = label("", { grow: 1, fontSize: 14 });
	const keys = movementButtons(push, true);
	const keyRow = CanvasRow(keys, { gap: 6, shrink: 0 });
	const equipment = CanvasRow(
		stage.switches.map((s) =>
			button(
				s.id.toUpperCase() + " を操作",
				() => push({ kind: "interact", target: s.id }),
				{ grow: 1, color: 0xffcf84, fontSize: 14 },
			),
		),
		{ gap: 6, shrink: 0 },
	);
	equipment.visible = stage.switches.length > 0;
	const divider = CanvasPanel([], {
		height: 1,
		background: 0x2a454e,
		shrink: 0,
	});
	const header = CanvasRow([title, details], { align: "center", shrink: 0 });
	const panel = CanvasColumn(
		[
			header,
			...rows.map((row) => row.line),
			CanvasRow([instruction, undo], { align: "center", shrink: 0 }),
			keyRow,
			equipment,
			error,
			divider,
		],
		{ shrink: 0, gap: 9 },
	);
	function render(plan: Plan, selected: string) {
		error.visible = false;
		current = plan[selected];
		undo.enabled = current.length > 0;
		for (const { p, sequence, name } of rows) {
			const active = selected === p.id;
			name.setStyle({
				color: active ? colors.ink : p.color,
				background: active ? p.color : 0x1e343f,
			});
			name.setAccessibleName(p.name + "を選ぶ" + (active ? "、選択中" : ""));
			if (active) {
				instruction.setText(p.name + "の行動を追加");
				instruction.setStyle({ color: p.color });
			}
			const items = tail(plan[p.id]);
			sequence.setText(items.length ? items.join("  ") : "·   ·   ·   ·   ·");
			sequence.setStyle({
				background: active ? 0x213f4d : 0x1b3039,
				color: items.length ? p.color : 0x7899a7,
				fontSize: items.some((t) => t.length > 1) ? 16 : 20,
			});
			const last = plan[p.id].at(-1);
			sequence.setAccessibleName(
				last
					? p.name + "の命令を編集、最後の命令は" + commandText(last)
					: p.name + "の行動欄、未入力",
			);
		}
	}
	return { panel, header, render };
}
