import {
	CanvasColumn,
	CanvasRow,
	CanvasScroll,
	type CanvasNode,
} from "@simpludify/web";
import { commandLimit, draftCodec } from "../plans";
import { stage } from "../stage";
import {
	commandText,
	emptyPlan,
	type Command,
	type Plan,
	type Run,
} from "../model";
import { button, colors, label, heading } from "./widgets";
import { createCommandForm } from "./command-form";

type Mark = { actor: string; index: number };
export function createEditor(options: {
	focus(node: CanvasNode): void;
	select(id: string): void;
	onEdit(): void;
}) {
	let draft = emptyPlan(stage);
	let selected = stage.people[0].id;
	let run: Run | null = null;
	const saves = draftCodec(stage);
	let seed = 0;
	let planChanged = false;
	let highlighted: Mark | null = null;
	const draftBadge = label("編集中");

	const form = createCommandForm(
		() => selected,
		(command) => {
			if (draft[selected].length >= commandLimit)
				throw new Error("1人につき50命令まで追加できます。");
			draft[selected].push(command);
			draftEdited(true);
		},
		options.focus,
	);
	const { target, kind, error, add } = form.nodes;
	const commands = CanvasColumn([], { gap: 6, shrink: 0 });
	const snapshot = CanvasColumn([], { gap: 6, shrink: 0 });
	let snapshotOpen = false;
	const snapshotToggle = button("現在実行中の計画を表示", () => {
		snapshotOpen = !snapshotOpen;
		snapshot.visible = snapshotOpen;
		snapshotToggle.setText(
			snapshotOpen ? "現在実行中の計画を隠す" : "現在実行中の計画を表示",
		);
		renderSnapshot();
	});
	snapshot.visible = false;
	const peopleButtons = stage.people.map((p) =>
		button(`${p.id} ${p.name}`, () => options.select(p.id), { grow: 1 }),
	);
	const saveStatus = label({ text: "", role: "status" });
	const save = button("計画を保存", () => {
		try {
			saves.save(localStorage, draft, seed);
			saveStatus.setText("このブラウザに下書きを保存しました。");
		} catch {
			saveStatus.setText(
				"保存できませんでした。ブラウザの保存設定を確認してください。",
			);
		}
	});
	const restore = button("計画を読込", () => {
		try {
			const saved = saves.load(localStorage);
			if (!saved) return saveStatus.setText("保存された計画はありません。");
			load(saved.plan, saved.seed);
			saveStatus.setText("下書きを復元しました。再実行で反映されます。");
		} catch {
			saveStatus.setText("読み込めませんでした。下書きはそのままです。");
		}
	});
	const editor = CanvasScroll(
		[
			heading("行動を計画する"),
			draftBadge,
			CanvasRow(peopleButtons, { gap: 8, shrink: 0 }),
			target,
			commands,
			label("追加する命令"),
			kind,
			...form.fields.values(),
			error,
			add,
			snapshotToggle,
			snapshot,
			CanvasRow([save, restore], { gap: 6, wrap: true, shrink: 0 }),
			saveStatus,
		],
		{ grow: 1, minWidth: 0, padding: 12, gap: 10, background: colors.surface },
	);

	function draftEdited(append = false) {
		planChanged =
			!!run &&
			(seed !== run.seed ||
				stage.people.some(({ id }) => {
					const fixed = run?.plan[id];
					return (
						!fixed ||
						fixed.length !== draft[id].length ||
						fixed.some((command, i) => !sameCommand(command, draft[id][i]))
					);
				}));
		highlighted = null;
		rebuildRows(append);
		options.onEdit();
	}
	const load = (plan: Plan, nextSeed = 0) => {
		seed = nextSeed;
		draft = structuredClone(plan);
		draftEdited();
	};
	// Keep row identity across simulation updates; rebuild only after an actual draft edit.
	let commandRows: {
		row: CanvasNode;
		actions: CanvasNode[];
		command: Command;
	}[] = [];

	let painted: CanvasNode[] = [];
	function rebuildRows(append = false) {
		if (append && commandRows.length)
			commandRows[commandRows.length - 1].actions[1].enabled = true;
		else {
			// clear() disposes every child, including the highlighted rows.
			painted = [];
			commands.clear();
			commandRows = [];
		}
		const start = commandRows.length;
		commandRows.push(
			...draft[selected].slice(start).map((command, offset) => {
				const index = start + offset;
				const text = label(`${index + 1}. ${commandText(command)}`, {
					color: colors.text,
				});
				const actions = (
					[
						[-1, "上へ移動", "↑"],
						[1, "下へ移動", "↓"],
						[0, "削除", "×"],
					] as const
				).map(([delta, title, glyph]) => {
					const action = button(
						`命令 ${index + 1} を${title} ${glyph}`,
						() => {
							const items = draft[selected];
							if (!delta) items.splice(index, 1);
							else
								[items[index], items[index + delta]] = [
									items[index + delta],
									items[index],
								];
							draftEdited();
							const at = Math.max(
								0,
								Math.min(commandRows.length - 1, index + delta),
							);
							const focus =
								commandRows[at]?.actions.find((n) => n.enabled) ?? add;
							options.focus(focus);
						},
						{ grow: 1, shrink: 1, padding: 6, fontSize: 12, minWidth: 0 },
					);
					action.enabled =
						!(delta === -1 && index === 0) &&
						!(delta === 1 && index === draft[selected].length - 1);
					return action;
				});
				const row = CanvasColumn(
					[text, CanvasRow(actions, { gap: 4, shrink: 0 })],
					{ gap: 6, padding: 8, background: colors.raised, shrink: 0 },
				);
				commands.add(row);
				return { row, actions, command };
			}),
		);
		if (!commandRows.length)
			commands.add(
				label("ここから脱出計画がはじまる。下のメニューから命令を追加しよう。"),
			);
		peopleButtons.forEach((node, i) =>
			node.setStyle({
				background:
					stage.people[i].id === selected ? colors.accent : colors.raised,
			}),
		);
	}

	function renderCommands() {
		for (const node of painted) node.setStyle({ background: colors.raised });
		painted = [];
		function paint(index: number | undefined, background: number) {
			if (index === undefined) return;
			const row = commandRows[index];
			const command = run?.plan[selected]?.[index];
			if (
				row &&
				command &&
				(!planChanged || sameCommand(command, row.command))
			) {
				row.row.setStyle({ background });
				painted.push(row.row);
			}
		}
		paint(run?.state.people.find((p) => p.id === selected)?.pc, 0x345f63);
		if (highlighted?.actor === selected) paint(highlighted.index, 0x685237);
	}
	let snapshotPlan: Plan | undefined;
	let snapshotRendered = false;

	const snapshotRows = new Map<string, CanvasNode[]>();
	let marked: CanvasNode[] = [];
	function renderSnapshot(): void {
		if (!snapshotOpen) return;
		if (!snapshotRendered || snapshotPlan !== run?.plan) {
			snapshotRendered = true;
			snapshot.clear();
			snapshotRows.clear();
			marked = [];
			snapshotPlan = run?.plan;
			if (!run) snapshot.add(label("再生開始時に計画を固定します。"));
			else
				for (const person of stage.people) {
					const rows: CanvasNode[] = [];
					snapshotRows.set(person.id, rows);
					snapshot.add(label(`${person.id} ${person.name}`));
					for (const [index, c] of run.plan[person.id].entries()) {
						const node = label(`${index + 1}. ${commandText(c)}`);
						snapshot.add(node);
						rows.push(node);
					}
				}
		}

		for (const node of marked) node.setStyle({ color: colors.muted });
		marked = [];
		function mark(actor: string, index: number, color: number) {
			const node = snapshotRows.get(actor)?.[index];
			if (node) {
				node.setStyle({ color });
				marked.push(node);
			}
		}
		if (run) for (const p of run.state.people) mark(p.id, p.pc, 0x95e2c2);
		if (highlighted) mark(highlighted.actor, highlighted.index, 0xffd28c);
	}
	function render(current: Run | null) {
		if (run !== current) {
			run = current;
			planChanged = false;
			highlighted = null;
		}
		const changed = planChanged;
		draftBadge.setText(
			`${selected} の次回実行する計画 / ${draft[selected].length}命令 / ${changed ? "次回用の変更あり" : "編集中"}`,
		);

		renderCommands();
		renderSnapshot();
	}
	rebuildRows();
	return {
		nodes: {
			editor,
			commands,
			snapshot,
			draftBadge,
			peopleButtons,
			save,
			restore,
			saveStatus,
			...form.nodes,
		},
		get changed() {
			return planChanged;
		},
		get selected() {
			return selected;
		},
		draft: () => ({ plan: draft, seed }),
		load,
		render,
		pick: form.pick,
		select(id: string) {
			highlighted = null;
			if (selected !== id) {
				selected = id;
				rebuildRows();
			}
		},
		clearHighlight() {
			highlighted = null;
		},
		highlight(mark: Mark | null) {
			highlighted = mark;
			snapshotOpen = true;
			snapshot.visible = true;
			snapshotToggle.setText("現在実行中の計画を隠す");
		},
	};
}

// Compare the typed fields independently of JSON property order.
function sameCommand(a: Command, b: Command): boolean {
	switch (a.kind) {
		case "go":
			return b.kind === "go" && a.x === b.x && a.y === b.y;
		case "move":
			return (
				b.kind === "move" && a.direction === b.direction && a.count === b.count
			);
		case "wait":
			return b.kind === "wait" && a.steps === b.steps;
		case "interact":
			return b.kind === "interact" && a.target === b.target;
		case "until": {
			if (b.kind !== "until") return false;
			const x = a.condition,
				y = b.condition;
			switch (x.kind) {
				case "at":
					return (
						y.kind === "at" && x.actor === y.actor && x.x === y.x && x.y === y.y
					);
				case "escaped":
					return y.kind === "escaped" && x.actor === y.actor;
				case "door":
					return y.kind === "door" && x.door === y.door && x.open === y.open;
			}
		}
	}
}
