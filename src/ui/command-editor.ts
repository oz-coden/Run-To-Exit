import { createTimeline } from "./timeline";
import { sameProgram } from "../timeline";
import type { Playback, PlaybackChange } from "../playback";
import { sameCommand } from "../model/commands";
import {
	CanvasColumn,
	CanvasRow,
	CanvasScroll,
	type CanvasNode,
} from "@simpludify/web";
import { commandLimit, draftCodec } from "../plans";
import {
	commandText,
	emptyPlan,
	type Command,
	type Plan,
	type Run,
} from "../model";
import { button, colors, label, heading } from "./widgets";
import { createCommandForm } from "./command-form";

import { createExecutionPlan, type Mark } from "./execution-plan";
export function createEditor(options: {
	focus(node: CanvasNode): void;
	select(id: string): void;
	onEdit(): void;
	playback: Playback;
	initial?: { draft: { plan: Plan; seed: number }; selected: string };
	onChange(): void;
	onReturn(): void;
}) {
	const { stage } = options.playback;
	let draft = options.initial?.draft.plan ?? emptyPlan(stage);
	let backup: Plan | undefined;
	const { playback } = options;
	let selected = options.initial?.selected ?? stage.people[0].id;
	let run: Run | null = null;
	const saves = draftCodec(stage);
	let seed = options.initial?.draft.seed ?? 0;
	let planChanged = false;
	let highlighted: Mark | null = null;
	const draftBadge = label("編集中");
	const title = heading("行動計画");
	const writable = (id: string) =>
		!backup || !run?.state.people.find((p) => p.id === id)?.escaped;
	const editNotice = label(
		{ text: "", role: "status" },
		{ color: colors.mint },
	);
	const editError = label({ text: "", role: "alert" }, { color: 0xffb2a6 });
	const commitFuture = button("変更を反映", () => finish(true), {
		background: colors.mint,
		color: colors.ink,
		grow: 1,
	});
	const cancelFuture = button("取り消す", () => finish(false), { grow: 1 });
	const editBar = CanvasColumn(
		[
			editNotice,
			CanvasRow([commitFuture, cancelFuture], { gap: 6, shrink: 0 }),
			editError,
		],
		{ gap: 6, shrink: 0 },
	);
	editBar.visible = false;
	function setCommands(items: Command[]) {
		if (items.length > commandLimit)
			throw new Error("1人につき50命令まで追加できます。");
		draft[selected] = items;
		draftEdited();
	}
	const timeline = createTimeline(stage, {
		program: () => draft,
		actor: () => selected,
		select: options.select,
		writable,
		choice(step) {
			add.setText(
				step === null ? "＋ 命令を追加" : `Step ${step} をこの命令に変更`,
			);
		},
		update: setCommands,
	});
	function finish(apply: boolean) {
		try {
			playback.finishEdit(apply);
			options.onReturn();
		} catch (e) {
			editError.visible = true;
			editError.setText((e as Error).message);
			editor.scrollTo(0, 0);
		}
	}

	const form = createCommandForm(
		stage,
		() => selected,
		(command) => {
			if (!writable(selected)) throw new Error("脱出済みの人物です。");
			if (timeline.replace(command)) return;
			if (draft[selected].length >= commandLimit)
				throw new Error("1人につき50命令まで追加できます。");
			draft[selected].push(command);
			draftEdited(true);
		},
		options.focus,
	);
	const { target, kind, error, add } = form.nodes;
	const commands = CanvasColumn([], { gap: 6, shrink: 0 });
	const execution = createExecutionPlan(() => ({ run, highlighted }));
	const { snapshot, snapshotToggle } = execution;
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
	const storage = CanvasRow([save, restore], { gap: 6, wrap: true, shrink: 0 });
	const input = CanvasColumn(
		[label("詳細な命令"), kind, ...form.fields.values(), error, add],
		{ gap: 6, shrink: 0 },
	);
	const copy = button("実行計画を下書きにコピー", () => {
		if (run) load(run.plan, run.seed);
	});
	copy.visible = false;
	const editor = CanvasScroll(
		[
			title,
			editBar,
			draftBadge,
			CanvasRow(peopleButtons, { gap: 8, shrink: 0 }),
			timeline.panel,
			target,
			input,
			heading("命令リスト", 2, { fontSize: 16 }),
			commands,
			copy,
			snapshotToggle,
			snapshot,
			storage,
			saveStatus,
		],
		{ grow: 1, minWidth: 0, padding: 12, gap: 10, background: colors.surface },
	);

	function compareDraft() {
		planChanged =
			!!run &&
			(run.seed !== seed ||
				stage.people.some(({ id }) => !sameProgram(run!.plan[id], draft[id])));
	}
	function draftEdited(append = false) {
		if (!backup) compareDraft();
		editError.visible = false;
		highlighted = null;
		rebuildRows(append);
		options.onChange();
		options.onEdit();
	}
	const load = (plan: Plan, nextSeed = 0) => {
		if (backup) return;
		seed = nextSeed;
		draft = structuredClone(plan);
		draftEdited();
		timeline.reset(0, true);
	};
	// Only the remaining program is exposed while an edit is pending.
	// Never overwrite a separately edited restart draft.
	function sync(change: PlaybackChange) {
		const { editing, run: current } = playback;
		const fresh = run !== current;
		run = current;
		if (editing && !backup) {
			backup = draft;
			draft = editing;
			if (!writable(selected))
				options.select(run!.state.people.find((p) => !p.escaped)!.id);
			editNotice.setText(
				`Step ${playback.world.step} まで確定。次の行動から編集します。${planChanged ? "別の下書きは保持します。" : ""}`,
			);
		} else if (!editing && backup) {
			draft =
				change === "revised" && !planChanged
					? structuredClone(current!.plan)
					: backup;
			backup = undefined;
		} else {
			if (fresh) compareDraft();
			return;
		}
		editError.visible = false;
		editError.setText("");
		editBar.visible = !!backup;
		storage.visible = saveStatus.visible = !backup;
		title.setText(backup ? "続きの編集" : "行動計画");
		if (!backup) compareDraft();
		highlighted = null;
		rebuildRows();
		timeline.reset(backup ? playback.world.step : 0, true);
		editor.scrollTo(0, 0);
	}
	// Keep row identity across simulation updates.
	let commandRows: {
		row: CanvasNode;
		actions: CanvasNode[];
		command: Command;
	}[] = [];

	let painted: CanvasNode[] = [];
	function rebuildRows(append = false) {
		input.visible = writable(selected);
		timeline.reset(backup ? playback.world.step : 0);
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
						[-1, "上へ移動", "↑ 上へ"],
						[1, "下へ移動", "↓ 下へ"],
						[0, "削除", "× 削除"],
					] as const
				).map(([delta, title, caption]) => {
					const action = button(
						{
							text: caption,
							accessibleName: `命令 ${index + 1} を${title}`,
						},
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
				label("まだ命令がありません。矢印か詳細な命令から追加できます。"),
			);
		peopleButtons.forEach((node, i) =>
			node.setStyle({
				background:
					stage.people[i].id === selected
						? stage.people[i].color
						: colors.raised,
				color: stage.people[i].id === selected ? colors.ink : colors.text,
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
		if (backup) return;
		paint(run?.state.people.find((p) => p.id === selected)?.pc, 0x345f63);
		if (highlighted?.actor === selected) paint(highlighted.index, 0x685237);
	}
	function render() {
		const scope = backup
			? "未実行の行動"
			: planChanged
				? "次回用の変更あり"
				: run
					? "再実行用の下書き"
					: "編集中";
		draftBadge.setText(
			`${selected}  /  ${draft[selected].length}命令  ·  ${scope}`,
		);
		copy.visible = planChanged && !backup;
		renderCommands();
		execution.render();
	}
	rebuildRows();
	return {
		nodes: {
			editor,
			commands,
			snapshot,
			draftBadge,
			timeline: timeline.panel,
			quick: timeline.actions,
			commitFuture,
			cancelFuture,
			editError,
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
		setCommands,
		draft: () => ({ plan: backup ?? draft, seed }),
		sync,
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
			execution.reveal();
		},
	};
}
