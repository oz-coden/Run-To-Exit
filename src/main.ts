import {
	CanvasButton,
	fullscreenControl,
	observeLayout,
	CanvasColumn,
	CanvasLabel,
	CanvasPanel,
	CanvasRow,
	CanvasScroll,
	CanvasSelect,
	CanvasTextInput,
	Game,
	type CanvasNode,
	type CanvasLabelOptions,
	type CanvasStyle,
	type CanvasUI,
	type SceneContext,
} from "@simpludify/web";
import { StepClock } from "@simpludify/simulation";
import { integerIn } from "@simpludify/validation";
import { commandLimit, draftCodec } from "./plans";
import { layoutFor } from "./display";
import { Board } from "./board";
import {
	commandText,
	emptyPlan,
	initialWorld,
	same,
	startRun,
	stepRun,
	rewindRun,
	type Command,
	type Direction,
	type LogEntry,
	type Plan,
	type Point,
	type Run,
} from "./model";
import { collisionExample, solution, stage } from "./stage";
import "./style.css";

function errorText(error: unknown): string {
	return error instanceof AggregateError
		? error.errors.map(errorText).join("; ")
		: String(error);
}
const surface = document.querySelector<HTMLElement>("#app")!;
export const game = new Game({
	parent: surface,
	resolution: { width: 640, height: 448 },
	maxDelta: 0.25,
	tokens: { background: "#101f2a" },
});
game.logger.subscribe((entry) => {
	if (entry.level === "error") {
		screen?.runNote.setText(
			`ゲームの起動または描画に失敗しました：${errorText(entry.cause ?? entry.message)}`,
		);
	}
});
export let screen: ReturnType<typeof createScreen>;
game.scene("puzzle", (context) => {
	screen = createScreen(context);
});
function createScreen(context: SceneContext) {
	const colors = {
		surface: 0x192e3c,
		raised: 0x254151,
		accent: 0x416c76,
		text: 0xe4eeee,
		muted: 0xa9c3cd,
	};
	const small: CanvasStyle = { fontSize: 14, color: colors.muted, shrink: 0 };
	const control: CanvasStyle = {
		fontSize: 15,
		minHeight: 44,
		padding: 10,
		background: colors.raised,
		shrink: 0,
	};
	const label = (text: string | CanvasLabelOptions, style: CanvasStyle = {}) =>
		CanvasLabel(text, { ...small, ...style });
	const heading = (text: string, level: 1 | 2 = 2, style: CanvasStyle = {}) =>
		label({ text, role: "heading", level }, { fontSize: 20, color: colors.text, ...style });
	const button = (text: string, action: () => void, style: CanvasStyle = {}) =>
		CanvasButton(text, action, { ...control, ...style });
  const field = (name: string, value: string) => {
    const options = { label: name, value, inputMode: "numeric" as const };
    return CanvasTextInput(options, {...control, width: "100%", height: 44});
  };
	const choose = <T extends string>(
		name: string,
		options: readonly (readonly [T, string])[],
		value: T,
	) =>
		CanvasSelect(
			options.map(([value, label]) => ({ value, label })),
			{ label: name, value },
			{ ...control, width: "100%", height: 44 },
		);
	let draft: Plan = emptyPlan(stage),
		selected = stage.people[0].id,
		run: Run | null = null;
	const clock = new StepClock({ interval: 0.65, paused: true });
	const saves = draftCodec(stage);
	let seed = 0;
	let planChanged = false;
	let board: Board | undefined,
		ui: CanvasUI;
	let highlighted: { actor: string; index: number } | null = null;
	let selectedLog: LogEntry | undefined;
	let tab = "map",
		layout: ReturnType<typeof layoutFor> = "wide",
		logPage = 0;
	const PAGE_SIZE = 80;
	const initial = initialWorld(stage);
	const world = () => run?.state ?? initial;
	const status = label({ text: "計画中", role: "status" }, { fontSize: 16, color: colors.text });
	const runNote = label("人物を選び、命令を追加しよう。"),
		outcome = label("");
	const gate = label(""),
		positions = label(""),
		target = label({ text: "対象 (8, 3)", role: "status" });
	const draftBadge = label("編集中"),
		error = label({ text: "", role: "alert" }, { color: 0xffb2a6 });
	const play = button("▶ 再生開始", () => {
		if (!run) newRun();
		clock.paused = !clock.paused;
		clock.reset();
		renderStatus();
	});
	const step = button("1 ステップ →", () => {
		clock.step(takeStep);
	});
	const restart = button("↻ 再実行", () => {
		newRun();
		clock.paused = false;
		renderStatus();
	});
	const rewind = button("1つ戻す", () => {
		if (!run || !rewindRun(run)) return;
		clock.paused = true;
		clock.reset();
		highlighted = null;
		selectedLog = undefined;
		board?.sync(run.state, false);
		board?.focus();
		renderStatus();
		renderLog(true);
	});
	const speed = choose(
		"再生速度",
		[
			["0.5", "0.5×"],
			["1", "1×"],
			["2", "2×"],
			["4", "4×"],
		],
		"1",
	);
	speed.setStyle({ width: 0, grow: 1, minWidth: 0 });
	speed.onChange(() => {
		clock.speed = Number(speed.value);
		clock.reset();
	});
	const region = CanvasPanel([], {
		grow: 1,
		minHeight: 100,
		pointerEvents: "none",
	});
	const stageTitle = heading(stage.title);
	const hint = label("S1とS2を同時に操作 → ゲート開放6ステップ");
	const controls = CanvasScroll(
		[
			CanvasRow([play, step, restart, rewind], { gap: 6, wrap: true, shrink: 0 }),
			CanvasRow([label("速度", { alignSelf: "center" }), speed], {
				gap: 8, shrink: 0,
			}),
			positions, gate, outcome, runNote,
		],
		{ width: "100%", gap: 8, minHeight: 0 },
	);
	const mapPanel = CanvasColumn(
		[stageTitle, hint, region, controls],
		{ gap: 8, padding: 12, grow: 1, minWidth: 0 },
	);

	const kind = choose(
		"追加する命令",
		[
			["move", "方向へ移動"],
			["go", "座標まで自動移動"],
			["interact", "設備を操作"],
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
	const maxX = stage.rows[0].length - 1, maxY = stage.rows.length - 1;
	const moveCount = field("マス数", "1"),
		x = field("X 座標", "8"),
		y = field("Y 座標", "3");
	const waitCount = field("待機するステップ数", "1"),
		cx = field("待機対象 X", "4"),
		cy = field("待機対象 Y", "3");
	const device = choose(
		"スイッチ",
		stage.switches.map(s => [s.id, `${s.id.toUpperCase()} · (${s.x}, ${s.y})`] as const),
		stage.switches[0].id,
	);
	const condition = choose(
		"待つ条件",
		[
			["open", "ゲートが開く"],
			["closed", "ゲートが閉じる"],
			["escaped", "もう1人が脱出する"],
			["at", "もう1人が指定座標に来る"],
		],
		"open",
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
			"interact",
			CanvasColumn([label("操作するスイッチ"), device], { gap: 6, shrink: 0 }),
		],
		[
			"wait",
			CanvasColumn([label("待機するステップ数（1〜100）"), waitCount], {
				gap: 6,
				shrink: 0,
			}),
		],
	]);
	const conditionPosition = CanvasColumn(
		[label("待機対象 X（0〜10）"), cx, label("待機対象 Y（0〜7）"), cy],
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
			throw new Error(`${input.text}：${min}〜${max} の整数を入力してください。`);
		}
		input.commit();
		return value;
	}
	const add = button(
		"＋ 命令を追加",
		() => {
			try {
				if (draft[selected].length >= commandLimit)
					throw new Error("1人につき50命令まで追加できます。");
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
						command = { kind: "go", x: integer(x, 0, maxX), y: integer(y, 0, maxY) };
						break;
					case "interact":
						command = { kind: "interact", target: device.value! };
						break;
					case "wait":
						command = { kind: "wait", steps: integer(waitCount, 1, 100) };
						break;
					default: {
						const actor = stage.people.find(p => p.id !== selected)!.id;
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
				draft[selected].push(command);
				draftEdited();
				highlighted = null;
				error.setText("");
				renderCommands();
				renderStatus();
				ui.focus(add);
			} catch (e) {
				error.setText((e as Error).message);
				ui.focus(add);
			}
		},
		{ background: colors.accent },
	);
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
		button(`${p.id} ${p.name}`, () => select(p.id), { grow: 1 }),
	);
	const saveStatus = label({ text: "", role: "status" });
	const save = button("計画を保存", () => {
		try {
			saves.save(localStorage, draft, seed);
			saveStatus.setText("このブラウザに下書きを保存しました。");
		} catch {
			saveStatus.setText("保存できませんでした。ブラウザの保存設定を確認してください。");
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
			...fields.values(),
			error,
			add,
			snapshotToggle,
			snapshot,
			CanvasRow([save, restore], { gap: 6, wrap: true, shrink: 0 }),
			saveStatus,
		],
		{ grow: 1, minWidth: 0, padding: 12, gap: 10, background: colors.surface },
	);
	const filter = choose(
		"ログ表示",
		[
			["important", "重要イベント"],
			["all", "すべて"],
		],
		"important",
	);
	const logItems = CanvasColumn([], { gap: 6, shrink: 0 });
	const logRange = label("");
	const previous = button("前の80件", () => {
		logPage--;
		renderLog(true);
	});
	const next = button("次の80件", () => {
		logPage++;
		renderLog(true);
	});
	const logScroll = CanvasScroll([logItems], { grow: 1, minHeight: 100 });
	const logs = CanvasScroll(
		[
			heading("実行ログ"),
			filter,
			label("イベントを選ぶと、関係するマスと実行時の命令を強調します。"),
			logRange,
			CanvasRow([previous, next], { gap: 8, shrink: 0 }),
			logScroll,
		],
		{ grow: 1, minWidth: 0, padding: 12, gap: 10, background: colors.surface },
	);
	filter.onChange(() => {
		logPage = 0;
		renderLog(true);
	});
	function draftEdited() {
		planChanged = !!run && JSON.stringify(draft) !== JSON.stringify(run.plan);
	}
	const load = (plan: Plan, nextSeed = 0) => {
		seed = nextSeed;
		draft = structuredClone(plan);
		draftEdited();
		highlighted = null;
		renderCommands();
		renderStatus();
	};
	const help = CanvasScroll(
		[
			heading("はじめての脱出計画"),
			label("1. A・Bそれぞれに命令を追加。近くのスイッチを操作してみよう。"),
			label(
				"2. 再生か1ステップで、全員が同時に行動。スイッチの効果は翌ステップから。",
			),
			label(
				"3. ゲートが開いている間に、2人を出口へ。同じマスへの進入・追従・位置交換はConflict。待機でタイミングを調整しよう。",
			),
			label(
				"操作範囲は同じマスか上下左右の隣。条件待機の解除にも1ステップ使います。座標は左上が(0,0)。",
			),
			label(
				"マップ：Aは(2,3)、Bは(2,5)。S1は(2,2)、S2は(2,6)、扉は(5,3)、出口は(8,3)。中央の壁は扉だけ通れます。",
			),
			label(
				"キーボード：Tabで操作を選び、Enter・Spaceで実行。入力欄と選択欄の矢印キーは入力専用。マップにフォーカスしたときだけ矢印でマスを選択。",
			),
			label(
				"スマホ：上のタブでマップ・命令・ログを切り替え。長い命令やログは指でスクロール。命令の↑↓で並べ替え、×で削除。",
			),
			label(
				"命令タブの下部で下書きを1件保存・復元できます。編集中の変更は次回の再実行から反映。「1つ戻す」で衝突の取り消しや最大200ステップの巻き戻しができます。",
			),
			label(
				"ヒント：Aは先に中央通路を進み、Bは右へ2マス、上へ2マス進んで追いかけると混雑を避けられます。",
			),
			button("攻略例をセット", () => load(solution)),
			button("衝突例をセット", () => load(collisionExample)),
			label("攻略例・衝突例は編集中の命令を置き換えます。"),
		],
		{ grow: 1, minWidth: 0, padding: 12, gap: 16, background: colors.surface },
	);
	const content = CanvasRow([mapPanel, editor, logs, help], {
		grow: 1,
		minHeight: 0,
		gap: 10,
	});
	const tabs = ["マップ", "命令", "ログ", "遊び方"].map((text, i) =>
		button(text, () => setTab(["map", "editor", "logs", "help"][i]), {
			grow: 1,
			padding: 6,
			fontSize: 14,
			minWidth: 0,
		}),
	);
	function setTab(value: string): void {
		tab = value;
		responsive();
	}
	function responsive(): void {
		const compact = layout !== "wide";
		const landscape = layout === "landscape";
		const short = layout === "short";
		stageTitle.visible = hint.visible = !landscape && !short;
		region.setStyle({ minHeight: short ? "45%" : 100 });
		mapPanel.setStyle({
			direction: landscape ? "row" : "column",
			padding: landscape || short ? 0 : 12,
		});
		controls.setStyle({
			width: landscape ? "46%" : "100%",
			minHeight: short ? "50%" : 0,
		});
		mapPanel.visible = !compact || tab === "map";
		editor.visible = tab === "editor" || (!compact && tab === "map");
		logs.visible = tab === "logs";
		help.visible = tab === "help";
		mapPanel.setStyle({ grow: 1.25 });
		tabs.forEach((node, i) =>
			node.setStyle({
				background:
					["map", "editor", "logs", "help"][i] === tab
						? colors.accent
						: colors.raised,
			}),
		);
	}
	const fullscreen = button("全画面", () => void display.toggle(), {
		fontSize: 14, padding: 6, minWidth: 0,
	});
	const display = fullscreenControl(surface, (state, pending, failed) => {
		fullscreen.visible = state !== "unavailable";
		fullscreen.enabled = !pending;
		fullscreen.setText(state === "fullscreen" ? "解除" : "全画面");
		if (failed) runNote.setText("全画面の切り替えが許可されませんでした。");
	}, { orientation: "landscape" });
	context.onDispose(() => display.dispose());
	const root = CanvasColumn(
		[
			CanvasRow(
				[
					heading("RUN TO EXIT", 1, { grow: 1 }),
					status,
				],
				{ gap: 8, wrap: true, shrink: 0 },
			),
			CanvasRow([...tabs, fullscreen], { gap: 5, shrink: 0 }),
			content,
		],
		{ height: "100%", padding: 10, gap: 10 },
	);
	function select(id: string): void {
		selected = id;
		board?.select(id);
		highlighted = null;
		renderCommands();
		renderStatus();
		board?.focus(run?.conflict?.cells);
	}
	function pick(point: Point): void {
		x.value = cx.value = String(point.x);
		y.value = cy.value = String(point.y);
		target.setText(`対象 (${point.x}, ${point.y})`);
		const found = stage.switches.find((s) => same(s, point));
		if (found) {
			kind.value = "interact";
			device.value = found.id;
		} else if (!world().people.some((p) => !p.escaped && same(p, point)))
			kind.value = "go";
		board?.focus([point]);
	}
	// Keep row identity across simulation updates; rebuild only after an actual draft edit.
	let commandRows: {
		row: CanvasNode;
		text: CanvasNode;
		actions: CanvasNode[];
		command: Command;
	}[] = [];
	let renderedPerson = "";
	function renderCommands(): void {
		if (
			renderedPerson !== selected ||
			commandRows.length !== draft[selected].length ||
			commandRows.some((row, i) => row.command !== draft[selected][i])
		) {
			const append =
				renderedPerson === selected &&
				commandRows.length > 0 &&
				commandRows.length < draft[selected].length &&
				commandRows.every((row, i) => row.command === draft[selected][i]);
			if (!append) {
				commands.clear();
				commandRows = [];
			}
			const start = commandRows.length;
			renderedPerson = selected;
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
								highlighted = null;
								renderCommands();
								renderStatus();
								const at = Math.max(
									0,
									Math.min(commandRows.length - 1, index + delta),
								);
								const focus =
									commandRows[at]?.actions.find((n) => n.enabled) ?? add;
								ui.focus(focus);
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
					return { row, text, actions, command };
				}),
			);
			if (!commandRows.length)
				commands.add(
					label(
						"ここから脱出計画がはじまる。下のメニューから命令を追加しよう。",
					),
				);
		}
		const activeIndex = world().people.find(p => p.id === selected)?.pc;
		for (const [index, row] of commandRows.entries()) {
			row.actions[1].enabled = index < commandRows.length - 1;
			const focused = highlighted?.actor === selected && highlighted.index === index;
			const matches = run && (focused || index === activeIndex) &&
				JSON.stringify(run.plan[selected]?.[index]) === JSON.stringify(row.command);
			row.row.setStyle({
				background: matches && focused ? 0x685237
					: matches && index === activeIndex ? 0x345f63 : colors.raised,
			});
		}
		peopleButtons.forEach((node, i) =>
			node.setStyle({
				background:
					stage.people[i].id === selected ? colors.accent : colors.raised,
			}),
		);
	}
	let snapshotPlan: Plan | undefined;
	let snapshotRendered = false;
	let snapshotRows: { actor: string; index: number; node: CanvasNode }[] = [];
	function renderSnapshot(): void {
		if (!snapshotOpen) return;
		if (!snapshotRendered || snapshotPlan !== run?.plan) {
			snapshotRendered = true;
			snapshot.clear();
			snapshotRows = [];
			snapshotPlan = run?.plan;
			if (!run) snapshot.add(label("再生開始時に計画を固定します。"));
			else
				for (const person of stage.people) {
					snapshot.add(label(`${person.id} ${person.name}`));
					for (const [index, c] of run.plan[person.id].entries()) {
						const node = label(`${index + 1}. ${commandText(c)}`);
						snapshot.add(node);
						snapshotRows.push({ actor: person.id, index, node });
					}
				}
		}
		for (const row of snapshotRows) {
			const chosen =
				highlighted?.actor === row.actor && highlighted.index === row.index;
			const active =
				world().people.find((p) => p.id === row.actor)?.pc === row.index;
			row.node.setStyle({
				color: chosen ? 0xffd28c : active ? 0x95e2c2 : colors.muted,
			});
		}
	}
	function renderStatus(): void {
		const state = world(),
			changed = planChanged;
		status.setText(
			run?.conflict
				? "Conflict で停止"
				: state.cleared
					? "全員脱出！"
					: !clock.paused
						? "実行中"
						: run
							? "一時停止"
							: "計画中",
		);
		rewind.enabled = !!run && (!!run.conflict || run.history.canUndo);
		play.enabled = step.enabled = !run?.conflict && !state.cleared;
		play.setText(!clock.paused ? "Ⅱ 一時停止" : run ? "▶ 再開" : "▶ 再生開始");
		draftBadge.setText(
			`${selected} の次回実行する計画 / ${draft[selected].length}命令 / ${changed ? "次回用の変更あり" : "編集中"}`,
		);
		positions.setText(
			state.people
				.map((p) => `${p.id} ${p.escaped ? "脱出済み" : `(${p.x}, ${p.y})`}`)
				.join(" · "),
		);
		const door = state.doors[0];
		gate.setText(
			door.open
				? `次の Step ${state.step + 1}：開放 / ${door.until} まで`
				: `次の Step ${state.step + 1}：ゲート閉鎖`,
		);
		runNote.setText(
			`世界 Step ${state.step}。${changed ? "編集中の変更は再実行から適用。現在の計画は固定済み。" : run ? "実行計画は固定済み。編集は次回に適用。" : "人物を選び、命令を追加しよう。"}`,
		);
		const c = run?.conflict;
		outcome.setText(
			c
				? `Step ${c.step}：${c.kind}\n${c.message}\n関係者 ${c.actors.join("・")} / 最後に確定した Step ${state.step}\n${c.commands.map((c) => `${c.actor} 命令${c.index + 1}：${c.command ? commandText(c.command) : "命令なし"}`).join(" / ")}`
				: state.cleared
					? `計画成功。全員、無事に脱出！ ${state.step} ステップでクリア。`
					: "",
		);
		outcome.visible = !!c || state.cleared;
		outcome.setStyle({ color: c ? 0xffb2a6 : 0x95e2c2 });
		renderCommands();
		renderSnapshot();
	}
	let shownEntries: LogEntry[] = [];
	const logButtons = new Map<LogEntry, CanvasNode>();
	function renderLog(reset = false): void {
		const entries = (filter.value === "all" ? run?.logs : run?.important) ?? [];
		logPage = Math.max(
			0,
			Math.min(logPage, Math.ceil(entries.length / PAGE_SIZE) - 1),
		);
		const start = logPage * PAGE_SIZE,
			page = entries.slice(start, start + PAGE_SIZE);
		const append =
			!reset &&
			shownEntries.length <= page.length &&
			shownEntries.every((e, i) => e === page[i]);
		if (!append || !shownEntries.length) {
			logItems.clear();
			logButtons.clear();
		}
		for (const entry of page.slice(append ? shownEntries.length : 0)) {
			const node = button(
				`Step ${entry.step} ${entry.actors.join("・") || "SYS"}：${entry.text}`,
				() => focusLog(entry),
				{ fontSize: 14 },
			);
			logItems.add(node);
			logButtons.set(entry, node);
		}
		if (!page.length)
			logItems.add(
				label(
					run
						? "重要イベントはまだありません。「すべて」で移動や待機を確認できます。"
						: "まだ実行していません。",
				),
			);
		shownEntries = page;
		for (const [entry, node] of logButtons)
			node.setStyle({
				background: entry === selectedLog ? 0x685237 : colors.raised,
			});
		logRange.setText(
			`${entries.length}件 / ${page.length ? start + 1 : 0}〜${start + page.length}件（80件ずつ表示）`,
		);
		previous.enabled = logPage > 0;
		next.enabled = start + PAGE_SIZE < entries.length;
		if (reset) logScroll.scrollTo(0, 0);
	}
	function focusLog(entry: LogEntry): void {
		selectedLog = entry;
		if (entry.actors[0]) select(entry.actors[0]);
		const actor = entry.actors[0];
		const index =
			entry.command ??
			(entry.kind === "conflict"
				? run?.conflict?.commands.find((c) => c.actor === actor)?.index
				: undefined);
		highlighted = actor && index !== undefined ? { actor, index } : null;
		snapshotOpen = true;
		snapshot.visible = true;
		snapshotToggle.setText("現在実行中の計画を隠す");
		renderCommands();
		renderSnapshot();
		board?.focus(entry.cells);
		renderLog();
		// The fixed snapshot remains the authoritative instruction when the draft has changed.
		if (entry.command !== undefined)
			runNote.setText(
				`Step ${entry.step}：${entry.text} / 実行時の命令 ${entry.command + 1}。編集中の計画とは別の記録です。`,
			);
	}
	function newRun(): void {
		run = startRun(stage, draft, seed);
		planChanged = false;
		clock.reset();
		highlighted = null;
		selectedLog = undefined;
		logPage = 0;
		board?.sync(run.state, false);
		board?.focus();
		renderStatus();
		renderLog(true);
	}
	function takeStep(): void {
		if (!run) newRun();
		run = stepRun(run!);
		if (run.conflict || run.state.cleared) clock.paused = true;
		board?.sync(run.state, true, 0.25 / clock.speed);
		board?.focus(run.conflict?.cells);
		renderStatus();
		renderLog();
	}

	ui = context.canvasUI(root);
	game.bindViewport(ui, region);
	board = new Board(
		context,
		stage,
		initial,
		select,
		pick,
		() => mapPanel.visible && !ui.focusedNode,
	);
	board.select(selected);
	board.focus();
	renderStatus();
	renderLog();
	responsive();
	context.onDeactivate(() => {
		clock.paused = true;
	});
	context.onDispose(observeLayout(game.element, layoutFor, next => {
		layout = next;
		responsive();
	}));
	function autoStep() {
		takeStep();
		if (world().step >= 200) {
			clock.paused = true;
			renderStatus();
			runNote.setText("200ステップに到達して一時停止。1ステップ操作は続けられます。");
		}
	}
	context.onUpdate(seconds => { clock.advance(seconds, autoStep); });
	/** Inspectable public Canvas nodes for embedding and behavioral regression checks. */
	return {
		root,
		region,
		mapPanel,
		editor,
		logs,
		help,
		status,
		runNote,
		outcome,
		gate,
		positions,
		draftBadge,
		error,
		target,
		commands,
		snapshot,
		logItems,
		logScroll,
		logRange,
		play,
		step,
		restart,
		rewind, save, restore, saveStatus,
		speed,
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
		add,
		filter,
		previous,
		next,
		tabs,
		fullscreen,
		peopleButtons,
		get ui() {
			return ui;
		},
	};
}
await game.run("puzzle");
if (import.meta.hot) import.meta.hot.dispose(() => game.dispose());
