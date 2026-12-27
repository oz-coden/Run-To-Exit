import {
	CanvasColumn,
	CanvasPanel,
	CanvasRow,
	fullscreenControl,
	observeLayout,
	type Game,
	type SceneContext,
} from "@simpludify/web";
import { createEffects, playbackCue } from "../audio/effects";
import { Playback, type PlaybackChange } from "../playback";
import { layoutFor } from "../display";
import { Board } from "../board";
import { rooms, type Room } from "../chapter";
import {
	recordClear,
	replayLimit,
	type Interruption,
	type resume,
} from "../progress";
import type { ProgressStore } from "../storage";
import { same, type Point, type LogEntry } from "../model";
import { button, colors, heading } from "./widgets";
import { createHelp } from "./help";
import { createMapPanel } from "./map-panel";
import { createEditor } from "./command-editor";
import { createLogs } from "./log-panel";

export function createScreen(
	game: Game,
	context: SceneContext,
	surface: HTMLElement,
	room: Room,
	store: ProgressStore,
	navigate: (room?: Room) => void,
	initial?: ReturnType<typeof resume>,
) {
	const { stage } = room;
	const id = stage.id;
	const slot = store.slot;
	const children = rooms.filter((r) => r.requires.includes(id));
	const following = children.length === 1 ? children[0] : undefined;
	let tab = initial?.editing ? "editor" : "map",
		layout: ReturnType<typeof layoutFor> = "wide";
	const effects = createEffects(game, context);
	const playback: Playback = new Playback(stage, () => editing.draft(), update);
	const editing = createEditor({
		initial,
		playback,
		onChange: () => effects.play("add"),
		onReturn: () => setTab("map"),
		focus(node) {
			ui.focus(node);
		},
		select,
		onEdit: render,
	});

	const map = createMapPanel(
		playback,
		() => setTab("editor"),
		room.hint,
		() => leaveRoom(following),
		following ? "次の区画へ" : "施設図に戻る",
	);
	const log = createLogs(focusLog);
	const { help, volume, examples, best } = createHelp(
		room,
		editing.load,
		() => slot.best[id],
		effects,
	);
	const { editor } = editing.nodes;
	const { logs } = log.nodes;
	const { titleRow, hint } = map;
	const { mapPanel, region, status, runNote } = map.nodes;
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
		const beside = layout === "landscapeEditor" && tab === "editor";
		const landscape = layout === "landscape" || layout === "landscapeEditor";
		const short = layout === "short";
		const singleLine = !compact || landscape;
		bar.setStyle({
			direction: singleLine ? "row" : "column",
			gap: singleLine ? 12 : 6,
		});
		brand.setStyle({
			width: singleLine ? (landscape ? 132 : 326) : "100%",
			direction: "row",
			align: "center",
			gap: landscape ? 2 : 8,
		});
		brandMark.visible = !landscape;
		title.visible = !landscape;
		status.setStyle({ fontSize: landscape ? 11 : 13 });
		nav.setStyle({ grow: singleLine ? 1 : 0, width: singleLine ? 0 : "100%" });
		titleRow.visible = hint.visible = !landscape && !short;
		region.setStyle({ minHeight: short ? "45%" : 100 });
		mapPanel.setStyle({
			direction: landscape ? "row" : "column",
			padding: landscape || short ? 0 : 12,
		});
		map.controls.setStyle({
			width: landscape ? "46%" : "100%",
			height: landscape ? "100%" : short ? "50%" : compact ? "48%" : 214,
			minHeight: short ? "50%" : 0,
			gap: short || landscape ? 5 : 8,
			padding: short || landscape ? 2 : 8,
		});
		map.settings.setStyle({
			direction: compact && !landscape ? "column" : "row",
			wrap: true,
		});
		map.rates.setStyle({
			width: compact && !landscape ? "100%" : 120,
			grow: 1,
		});
		map.seekRow.setStyle({
			width: compact && !landscape ? "100%" : 180,
			grow: 1,
		});
		map.controls.visible = !beside;
		mapPanel.visible = !compact || tab === "map" || beside;
		editor.visible = tab === "editor" || (!compact && tab === "map");
		logs.visible = tab === "logs";
		help.visible = tab === "help";
		mapPanel.setStyle({ grow: beside ? 1 : 1.35 });
		editor.setStyle({ maxWidth: compact ? "100%" : 510 });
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
		fontSize: 14,
		padding: 6,
		minWidth: 0,
	});
	const display = fullscreenControl(
		surface,
		(state, pending, failed) => {
			fullscreen.visible = state !== "unavailable";
			fullscreen.enabled = !pending;
			fullscreen.setText(state === "fullscreen" ? "解除" : "全画面");
			if (failed) runNote.setText("全画面の切り替えが許可されませんでした。");
		},
		{ orientation: "landscape" },
	);
	context.onDispose(() => display.dispose());
	const brandMark = CanvasRow(
		[colors.mint, 0x3caa8e, 0x236e62].map((background, i) =>
			CanvasPanel([], { width: 5, height: 22 - i * 5, radius: 2, background }),
		),
		{ align: "center", gap: 3, shrink: 0 },
	);
	function leaveRoom(destination?: Room) {
		const run = playback.world.cleared ? null : playback.run;
		if (run && run.state.step > replayLimit) {
			runNote.setText(
				"中断保存できるのは20000ステップまでです。戻り先を指定して巻き戻してください。",
			);
			map.controls.scrollTo(0, 10000);
			return;
		}
		playback.pause();
		const keepDraft = !playback.world.cleared || editing.changed;
		if (
			run ||
			(keepDraft && Object.values(editing.draft().plan).some((p) => p.length))
		) {
			const snapshot: Interruption = {
				draft: editing.draft(),
				run: run && {
					plan: run.plan,
					seed: run.seed,
					step: run.state.step,
					conflict: !!run.conflict,
				},
				editing: playback.editing ?? null,
				selected: editing.selected,
				speed: playback.speed,
			};
			slot.paused[id] = structuredClone(snapshot);
			void store.save();
		} else if (slot.paused[id]) {
			delete slot.paused[id];
			void store.save();
		}
		navigate(destination);
	}
	const title = heading("RUN TO EXIT", 1, {
		color: colors.mint,
		fontSize: 18,
		grow: 1,
	});
	const leave = button("施設図", () => leaveRoom(), {
		fontSize: 13,
		padding: 5,
		minWidth: 50,
	});
	const brand = CanvasRow([brandMark, title, leave, status], { shrink: 0 });
	const nav = CanvasRow([...tabs, fullscreen], { gap: 5, shrink: 0 });
	const bar = CanvasRow([brand, nav], { shrink: 0, align: "center" });
	const root = CanvasColumn([bar, content], {
		height: "100%",
		padding: 10,
		gap: 10,
	});

	const ui = context.canvasUI(root);
	game.bindViewport(ui, region);
	const board = new Board(
		context,
		stage,
		playback.world,
		select,
		pick,
		() => mapPanel.visible && !ui.focusedNode,
	);
	function render() {
		editing.render();
		for (const n of examples) n.enabled = !playback.editing;
		best.visible = !!slot.best[id];
		map.render(editing.changed, editing.draft().plan);
	}
	function select(id: string) {
		editing.select(id);
		board.select(id);
		board.focus(playback.run?.conflict?.cells);
		render();
	}
	function pick(point: Point) {
		editing.pick(
			point,
			playback.world.people.some((p) => !p.escaped && same(p, point)),
		);
		board.focus([point]);
	}
	function focusLog(entry: LogEntry) {
		const run = playback.run;
		const actor = entry.actors[0];
		const index =
			entry.command ??
			(entry.kind === "conflict"
				? run?.conflict?.commands.find((c) => c.actor === actor)?.index
				: undefined);

		if (actor) {
			editing.select(actor);
			board.select(actor);
		}
		editing.highlight(actor && index !== undefined ? { actor, index } : null);
		board.focus(entry.cells);
		render();
		// The fixed snapshot remains the authoritative instruction when the draft has changed.
		if (entry.command !== undefined)
			runNote.setText(
				`Step ${entry.step}：${entry.text} / 実行時の命令 ${entry.command + 1}。編集中の計画とは別の記録です。`,
			);
	}

	function update(change: PlaybackChange) {
		editing.sync(change);
		if (change === "step" && playback.run?.state.cleared) {
			recordClear(slot, playback.run);
			void store.save().then(() => {
				if (!context.signal.aborted && store.warning)
					runNote.setText(store.warning);
			});
		}
		if (playback.run)
			effects.play(playbackCue(change, playback.run, playback.paused));
		if (change !== "controls" && change !== "editing") {
			const animated = change === "step" || change === "limit";
			if (!animated) editing.clearHighlight();
			board.sync(playback.world, animated, 0.25 / playback.speed);
			board.focus(playback.run?.conflict?.cells);
			log.render(playback.run, !animated);
		}
		render();
		if (
			change === "rewind" ||
			change === "revised" ||
			playback.run?.conflict ||
			playback.world.cleared
		)
			map.controls.scrollTo(0, 0);
		if (change === "limit")
			runNote.setText(
				`${playback.world.step}ステップで一時停止。「再開」または「1ステップ」で続けられます。`,
			);
	}
	board.select(editing.selected);
	board.focus();
	render();
	log.render(null, true);
	if (initial) {
		map.nodes.speed.value = map.nodes.speed.options.find(
			(item) => Number(item.value) === initial.speed,
		)?.value;
		playback.restore(initial.run, initial.speed, initial.editing);
	}
	responsive();
	context.onDeactivate(() => playback.pause());
	context.onDispose(
		observeLayout(game.element, layoutFor, (next) => {
			layout = next;
			responsive();
		}),
	);

	context.onUpdate((seconds) => playback.advance(seconds));
	return {
		root,
		ui,
		tabs,
		fullscreen,
		help,
		volume,
		...map.nodes,
		...editing.nodes,
		...log.nodes,
	};
}
