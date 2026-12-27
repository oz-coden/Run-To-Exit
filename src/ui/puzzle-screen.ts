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
import { emptyPlan, same, type Point, type LogEntry } from "../model";
import { button, colors, heading } from "./widgets";
import { createHelp } from "./help";
import { createMapPanel } from "./map-panel";
import { createEditor } from "./command-editor";
import { createQuickPlan } from "./quick-plan";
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
	const playback = new Playback(
		stage,
		initial?.draft ?? { plan: emptyPlan(stage), seed: 0 },
		update,
	);
	const editing = createEditor({
		selected: initial?.selected,
		playback,
		onChange: () => effects.play("add"),
		onReturn: () => setTab("map"),
		focus(node) {
			ui.focus(node);
		},
		select,
		onEdit: render,
	});

	const quick = createQuickPlan(stage, {
		select,
		set: editing.setCommands,
		details: () => setTab("editor"),
	});
	const map = createMapPanel(
		playback,
		() => setTab("editor"),
		room.hint,
		() => leaveRoom(following),
		following ? "次の区画へ" : "施設図に戻る",
		quick,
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
	const { titleRow, hint, stageTitle } = map;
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
		const wide = layout === "wide";
		const landscape = layout === "landscape" || layout === "landscapeEditor";
		const short = layout === "short";
		const stacked = !wide && !landscape;
		const alongside =
			wide || (layout === "landscapeEditor" && tab === "editor");
		const tight = landscape || short;
		const mini = layout === "portraitShort";
		const oneLine = tight || mini;
		root.setStyle({
			padding: wide ? 24 : oneLine ? 6 : 12,
			gap: wide ? 22 : oneLine ? 6 : 12,
		});
		content.setStyle({ gap: wide ? 24 : 8 });
		bar.setStyle({
			direction: stacked && !oneLine ? "column" : "row",
			gap: wide ? 20 : 6,
		});
		brand.setStyle({
			width: wide ? 0 : oneLine ? 62 : "100%",
			grow: wide ? 1 : 0,
			align: "center",
			gap: 8,
		});
		brandMark.visible = title.visible = !oneLine;
		status.visible = !oneLine;
		status.setStyle({ fontSize: 13 });
		fullscreen.setStyle({
			width: oneLine ? 46 : 64,
			padding: oneLine ? 2 : 6,
			fontSize: oneLine ? 12 : 14,
		});
		nav.setStyle({
			grow: wide || oneLine ? 1 : 0,
			width: wide || oneLine ? 0 : "100%",
			maxWidth: wide ? 510 : "100%",
		});
		tabs.forEach((node, i) => {
			const active = ["map", "editor", "logs", "help"][i] === tab;
			node.setStyle({
				background: active ? colors.accent : 0x0c1920,
				color: active ? colors.text : colors.muted,
				fontSize: oneLine ? 12 : 14,
				padding: oneLine ? 1 : 5,
				radius: 8,
				width: 0,
			});
		});
		titleRow.visible = !tight;
		hint.visible = !tight;
		stageTitle.setStyle({ fontSize: wide ? 26 : 19 });
		hint.setStyle({ fontSize: wide ? 16 : 14 });
		map.stagePanel.setStyle({ gap: wide ? 12 : 7 });
		region.setStyle({ minHeight: short ? 90 : 0 });
		mapPanel.visible = tab === "map" || alongside;
		mapPanel.setStyle({
			direction: stacked ? "column" : "row",
			gap: tight ? 6 : wide ? 26 : 10,
			grow: 1,
			width: alongside && tab !== "map" ? 0 : "100%",
		});
		map.consolePanel.visible = tab === "map";
		map.controls.setStyle({ gap: wide ? 14 : 7 });
		map.consolePanel.setStyle({
			width: wide ? "36%" : landscape ? "46%" : "100%",
			minWidth: wide ? 320 : 0,
			maxWidth: wide ? 440 : "100%",
			height: wide
				? stage.switches.length
					? 478
					: 416
				: short
					? "50%"
					: stacked
						? stage.switches.length
							? 333
							: 282
						: "100%",
			gap: tight ? 5 : wide ? 16 : 8,
			padding: tight ? 4 : wide ? 20 : 8,
			radius: tight ? 8 : 14,
			shrink: 0,
		});
		quick.header.visible = wide;
		quick.panel.setStyle({ gap: wide ? 16 : 5 });
		map.seekRow.setStyle({ width: "100%" });
		map.nodes.speed.setStyle({ width: wide ? 78 : 62 });
		for (const key of [map.nodes.play, map.nodes.step])
			key.setStyle({ padding: tight ? 2 : 5, fontSize: tight ? 12 : 14 });
		editor.visible = tab === "editor";
		logs.visible = tab === "logs";
		help.visible = tab === "help";
		for (const panel of [editor, logs, help])
			panel.setStyle({
				width: alongside ? "43%" : "100%",
				grow: alongside ? 0 : 1,
				maxWidth: wide ? 500 : "100%",
				radius: 12,
			});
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
			if (failed) {
				runNote.visible = true;
				runNote.setText("全画面の切り替えが許可されませんでした。");
			}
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
			runNote.visible = true;
			setTab("map");
			runNote.setText(
				"中断保存できるのは20000ステップまでです。戻り先を指定して巻き戻してください。",
			);
			map.controls.scrollTo(0, 10000);
			return;
		}
		playback.pause();
		const keepDraft = !playback.world.cleared || playback.draftChanged;
		if (
			run ||
			(keepDraft && Object.values(playback.draft.plan).some((p) => p.length))
		) {
			const snapshot: Interruption = {
				draft: playback.draft,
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
	const leave = button(
		{ text: "‹ 施設図", accessibleName: "施設図" },
		() => leaveRoom(),
		{
			fontSize: 13,
			padding: 5,
			minWidth: 62,
			background: 0x172e39,
			color: colors.mint,
		},
	);
	const brand = CanvasRow([brandMark, title, status, leave], { shrink: 0 });
	const nav = CanvasRow([...tabs, fullscreen], { gap: 3, shrink: 0 });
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
		const changed = playback.draftChanged;
		editing.render(changed);
		for (const n of examples) n.enabled = !playback.editing;
		best.visible = !!slot.best[id];
		map.render(changed, playback.draft.plan, editing.selected);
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
				if (!context.signal.aborted && store.warning) {
					runNote.visible = true;
					runNote.setText(store.warning);
				}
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
				`${playback.world.step}ステップで一時停止。「再開」または「1手進む」で続けられます。`,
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
		quickPanel: quick.panel,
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
