import { CanvasColumn, CanvasRow, type CanvasStyle } from "@simpludify/web";
import { type Stage, commandText, type Command, type Plan } from "../model";
import { actionAt, editAction, appendAction } from "../timeline";
import { button, colors, label } from "./widgets";

const arrows = { left: "←", up: "↑", down: "↓", right: "→" } as const;
const directionNames = {
	left: "左",
	up: "上",
	down: "下",
	right: "右",
} as const;
function stepName(command: Command) {
	// Repeated commands occupy multiple slots. Each slot edits a single action.
	if (command.kind === "move")
		return `${directionNames[command.direction]}へ1歩`;
	if (command.kind === "wait") return "1ステップ待機";
	return commandText(command);
}
const pause: Command = { kind: "wait", steps: 1 };
export function glyph(c: Command) {
	switch (c.kind) {
		case "move":
			return arrows[c.direction];
		case "go":
			return "自";
		case "wait":
			return "待";
		case "interact":
			return c.target.toUpperCase();
		case "until":
			return "条";
	}
}
const width = 5;
const compact: CanvasStyle = {
	padding: 4,
	minWidth: 0,
	minHeight: 40,
	fontSize: 14,
};
const flex: CanvasStyle = { ...compact, width: 0, grow: 1 };

export function movementButtons(
	add: (command: Command) => void,
	brief = false,
) {
	const keys = (["left", "up", "down", "right"] as const).map((direction) =>
		button(
			{
				text: arrows[direction],
				accessibleName:
					(brief ? "追加、" : "") + `${directionNames[direction]}へ1歩`,
			},
			() => add({ kind: "move", direction, count: 1 }),
			{ ...flex, fontSize: brief ? 23 : 19, minHeight: brief ? 48 : 40 },
		),
	);
	const wait = button(
		brief ? { text: "待機", accessibleName: "追加、待機" } : "待機",
		() => add(pause),
		{ ...flex, minHeight: brief ? 48 : 40 },
	);
	return [...keys, wait];
}

// Fixed viewport. The number of Canvas controls does not depend on program length.
export function createTimeline(
	stage: Stage,
	opts: {
		program: () => Plan;
		actor: () => string;
		select: (id: string) => void;
		writable: (id: string) => boolean;
		update: (items: Command[]) => void;
		choice: (step: number | null) => void;
	},
) {
	let offset = 0;
	let selected: number | null = null;
	let base = 0;
	const range = label("", { grow: 1, color: colors.text, fontSize: 14 });
	const hint = label({ text: "", role: "status" }, { fontSize: 13 });
	const back = button("前の5", () => shift(-width), compact);
	const more = button("次の5", () => shift(width), compact);
	function shift(by: number) {
		selected = null;
		offset = Math.max(0, offset + by);
		draw();
	}
	const columns = Array.from({ length: width }, () =>
		label("", { width: 0, grow: 1, color: colors.muted, fontSize: 13 }),
	);
	const scale = CanvasRow(
		[label("時刻", { width: 34, fontSize: 12 }), ...columns],
		{ gap: 4, shrink: 0 },
	);
	const rows = stage.people.map((person, i) => {
		const badge = label(i ? "▲ B" : "● A", {
			width: 34,
			color: person.color,
			alignSelf: "center",
		});
		const slots = Array.from({ length: width }, (_, j) =>
			button(
				"",
				() => {
					opts.select(person.id);
					selected = selected === offset + j ? null : offset + j;
					draw();
				},
				flex,
			),
		);
		return {
			person,
			slots,
			line: CanvasRow([badge, ...slots], { gap: 4, shrink: 0 }),
		};
	});
	function edit(c: Command | null, insert = false) {
		const items = opts.program()[opts.actor()];
		try {
			if (selected === null) {
				if (!c) return;
				const next = items.slice();
				appendAction(next, c);
				opts.update(next);
			} else {
				opts.update(editAction(items, selected, c, insert));
			}
			selected = null;
			draw();
		} catch (e) {
			hint.setText((e as Error).message);
		}
	}
	const insert = button("前に待機", () => edit(pause, true), flex);
	const remove = button("削除", () => edit(null), { ...flex, color: 0xffb39b });
	const cancel = button(
		"選択解除",
		() => {
			selected = null;
			draw();
		},
		flex,
	);
	const actions = CanvasRow(movementButtons(edit), { gap: 4, shrink: 0 });
	const choices = CanvasRow([insert, remove, cancel], { gap: 4, shrink: 0 });
	const panel = CanvasColumn(
		[
			CanvasRow([range, back, more], { align: "center", gap: 6, shrink: 0 }),
			scale,
			...rows.map((r) => r.line),
			hint,
			actions,
			choices,
		],
		{ gap: 6, shrink: 0 },
	);
	function draw() {
		const plan = opts.program();
		while (
			offset &&
			!rows.some(({ person }) => actionAt(plan[person.id], offset))
		)
			offset -= width;
		range.setText(`Step ${base + offset + 1} – ${base + offset + width}`);
		columns.forEach((col, i) =>
			col.setText(String(base + offset + i + 1).padStart(2, "0")),
		);
		back.enabled = offset > 0;
		more.enabled = rows.some(
			({ person }) => !!actionAt(plan[person.id], offset + width),
		);
		for (const { person, slots } of rows) {
			const active = opts.actor() === person.id;
			for (const [j, slot] of slots.entries()) {
				const at = offset + j;
				const item = actionAt(plan[person.id], at);
				const picked = active && selected === at;
				slot.enabled = !!item && opts.writable(person.id);
				slot.setText(item ? glyph(item.command) : "·");
				slot.setAccessibleName(
					`${person.id}、ステップ${base + at + 1}、${item ? stepName(item.command) : "空き"}${picked ? "、選択中" : ""}`,
				);
				slot.setStyle({
					background: picked
						? person.color
						: active
							? colors.accent
							: colors.raised,
					color: picked ? colors.ink : colors.text,
				});
			}
		}
		const canEdit = opts.writable(opts.actor());
		const slot =
			selected === null ? undefined : actionAt(plan[opts.actor()], selected);
		if (!slot) selected = null;
		hint.setText(
			!canEdit
				? "脱出済みです。別の人物を選択してください。"
				: selected === null
					? "矢印で1歩追加。上の行動を選ぶと変更できます。"
					: `${opts.actor()}   Step ${base + selected + 1}   ${glyph(slot!.command)} を置き換え`,
		);
		opts.choice(selected === null ? null : base + selected + 1);
		choices.visible = selected !== null;
		actions.visible = canEdit;
	}
	return {
		panel,
		actions,
		replace(c: Command) {
			if (selected === null) return false;
			opts.update(editAction(opts.program()[opts.actor()], selected, c));
			return true;
		},
		reset(step: number, first = false) {
			selected = null;
			if (first) offset = 0;
			base = step;
			draw();
		},
	};
}
