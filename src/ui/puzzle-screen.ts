import {
	CanvasColumn,
	CanvasRow,
	fullscreenControl,
	observeLayout,
	type Game,
	type SceneContext,
} from "@simpludify/web";
import { Playback, type PlaybackChange } from "../playback";
import { layoutFor } from "../display";
import { Board } from "../board";
import { stage } from "../stage";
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
) {
	let tab = "map",
		layout: ReturnType<typeof layoutFor> = "wide";
	const editing = createEditor({
		focus(node) {
			ui.focus(node);
		},
		select,
		onEdit: render,
	});
	const playback = new Playback(stage, editing.draft, update);
	const map = createMapPanel(playback);
	const log = createLogs(focusLog);
	const help = createHelp(editing.load);
	const { editor } = editing.nodes;
	const { logs } = log.nodes;
	const { stageTitle, hint, controls } = map;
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
	const root = CanvasColumn(
		[
			CanvasRow([heading("RUN TO EXIT", 1, { grow: 1 }), status], {
				gap: 8,
				wrap: true,
				shrink: 0,
			}),
			CanvasRow([...tabs, fullscreen], { gap: 5, shrink: 0 }),
			content,
		],
		{ height: "100%", padding: 10, gap: 10 },
	);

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
		editing.render(playback.run);
		map.render(editing.changed);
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
		if (change !== "controls") {
			const animated = change === "step" || change === "limit";
			if (!animated) editing.clearHighlight();
			board.sync(playback.world, animated, 0.25 / playback.speed);
			board.focus(playback.run?.conflict?.cells);
			log.render(playback.run, !animated);
		}
		render();
		if (change === "limit")
			runNote.setText(
				`${playback.world.step}ステップで一時停止。「再開」または「1ステップ」で続けられます。`,
			);
	}
	board.select(editing.selected);
	board.focus();
	render();
	log.render(null, true);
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
		...map.nodes,
		...editing.nodes,
		...log.nodes,
	};
}
