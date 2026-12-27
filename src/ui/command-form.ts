import { CanvasColumn, type CanvasNode } from "@simpludify/web";
import { integerIn } from "@simpludify/validation";
import {
	type Stage,
	type Direction,
	type Command,
	type Point,
	same,
} from "../model";
import { field, choose, label, colors, button } from "./widgets";

export function createCommandForm(
	stage: Stage,
	selected: () => string,
	append: (item: Command) => void,
	focus: (node: CanvasNode) => void,
) {
	const exit = stage.exits[0];
	const target = label({ text: `対象 (${exit.x}, ${exit.y})`, role: "status" });
	const error = label({ text: "", role: "alert" }, { color: 0xffb2a6 });
	const kind = choose(
		"追加する命令",
		[
			["move", "方向へ移動"],
			["go", "座標まで自動移動"],
			...(stage.switches.length ? [["interact", "設備を操作"] as const] : []),
			["wait", "ステップ数で待機"],
			["until", "条件が成立するまで待機"],
		],
		"move",
	);
	const direction = choose<Direction>(
		"方向",
		[
			["up", "↑ 上"],
			["right", "→ 右"],
			["down", "↓ 下"],
			["left", "← 左"],
		],
		"up",
	);
	const maxX = stage.rows[0].length - 1,
		maxY = stage.rows.length - 1;
	const moveCount = field("マス数", "1"),
		x = field("X 座標", String(exit.x)),
		y = field("Y 座標", String(exit.y));
	const waitCount = field("待機するステップ数", "1"),
		cx = field("待機対象 X", String(Math.floor(maxX / 2))),
		cy = field("待機対象 Y", String(exit.y));
	const device = stage.switches.length
		? choose(
				"スイッチ",
				stage.switches.map(
					(s) => [s.id, `${s.id.toUpperCase()} · (${s.x}, ${s.y})`] as const,
				),
				stage.switches[0].id,
			)
		: undefined;
	const condition = choose(
		"待つ条件",
		[
			...(stage.doors.length
				? [
						["open", "ゲートが開く"] as const,
						["closed", "ゲートが閉じる"] as const,
					]
				: []),
			["escaped", "もう1人が脱出する"],
			["at", "もう1人が指定座標に来る"],
		],
		stage.doors.length ? "open" : "escaped",
	);
	const fields = new Map([
		[
			"move",
			CanvasColumn(
				[label("方向"), direction, label("マス数（1〜50）"), moveCount],
				{ gap: 6, shrink: 0 },
			),
		],
		[
			"go",
			CanvasColumn(
				[
					label(`X 座標（0〜${maxX}）`),
					x,
					label(`Y 座標（0〜${maxY}）`),
					y,
					label("マップをタップしても指定できます。"),
				],
				{ gap: 6, shrink: 0 },
			),
		],
		[
			"wait",
			CanvasColumn([label("待機するステップ数（1〜100）"), waitCount], {
				gap: 6,
				shrink: 0,
			}),
		],
	]);
	if (device)
		fields.set(
			"interact",
			CanvasColumn([label("操作するスイッチ"), device], { gap: 6, shrink: 0 }),
		);
	const conditionPosition = CanvasColumn(
		[
			label(`待機対象 X（0〜${maxX}）`),
			cx,
			label(`待機対象 Y（0〜${maxY}）`),
			cy,
		],
		{ gap: 6, shrink: 0 },
	);
	fields.set(
		"until",
		CanvasColumn(
			[
				label("待つ条件"),
				condition,
				conditionPosition,
				label("条件の判定と解除に1ステップ。その翌ステップに次の命令へ。"),
			],
			{ gap: 6, shrink: 0 },
		),
	);
	function showFields(): void {
		fields.forEach((node, name) => {
			node.visible = name === kind.value;
		});
		conditionPosition.visible = condition.value === "at";
		error.setText("");
	}
	kind.onChange(showFields);
	condition.onChange(showFields);
	showFields();
	function integer(
		input: ReturnType<typeof field>,
		min: number,
		max: number,
	): number {
		const raw = input.editing ? input.draft.text : input.value;
		let value: number;
		try {
			if (input.draft.composing || !/^\d+$/.test(raw.trim())) throw new Error();
			value = integerIn(min, max)(Number(raw));
		} catch {
			throw new Error(
				`${input.text}：${min}〜${max} の整数を入力してください。`,
			);
		}
		input.commit();
		return value;
	}
	const add = button(
		"＋ 命令を追加",
		() => {
			try {
				let command: Command;
				switch (kind.value) {
					case "move":
						command = {
							kind: "move",
							direction: direction.value!,
							count: integer(moveCount, 1, 50),
						};
						break;
					case "go":
						command = {
							kind: "go",
							x: integer(x, 0, maxX),
							y: integer(y, 0, maxY),
						};
						break;
					case "interact":
						command = { kind: "interact", target: device!.value! };
						break;
					case "wait":
						command = { kind: "wait", steps: integer(waitCount, 1, 100) };
						break;
					default: {
						const actor = stage.people.find((p) => p.id !== selected())!.id;
						command = {
							kind: "until",
							condition:
								condition.value === "escaped"
									? { kind: "escaped", actor }
									: condition.value === "at"
										? {
												kind: "at",
												actor,
												x: integer(cx, 0, maxX),
												y: integer(cy, 0, maxY),
											}
										: {
												kind: "door",
												door: stage.doors[0].id,
												open: condition.value === "open",
											},
						};
					}
				}

				append(command);
				error.setText("");
			} catch (e) {
				error.setText((e as Error).message);
			}
			focus(add);
		},
		{ background: colors.accent },
	);

	function pick(point: Point, occupied: boolean) {
		x.value = cx.value = String(point.x);
		y.value = cy.value = String(point.y);
		target.setText(`対象 (${point.x}, ${point.y})`);
		const found = stage.switches.find((s) => same(s, point));
		if (found && device) {
			kind.value = "interact";
			device.value = found.id;
		} else if (!occupied) kind.value = "go";
	}
	return {
		pick,
		fields,
		nodes: {
			target,
			kind,
			direction,
			moveCount,
			x,
			y,
			waitCount,
			cx,
			cy,
			device,
			condition,
			conditionPosition,
			error,
			add,
		},
	};
}
