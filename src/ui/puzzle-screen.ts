import type { Game, SceneContext } from "@simpludify/web";
import { createEffects, playbackCue } from "../audio/effects";
import { Playback, type PlaybackChange } from "../playback";
import { Board } from "../board";
import { rooms, type Room } from "../chapter";
import { recordClear, recordInterruption } from "../progress";
import type { resume } from "../interruption";
import type { ProgressStore } from "../storage";
import { emptyPlan, same, type Point, type LogEntry } from "../model";
import { createPuzzleLayout } from "./puzzle-layout";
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
	const { mapPanel, runNote } = map.nodes;
	const { root, ui, tabs, fullscreen, setTab } = createPuzzleLayout(
		game,
		context,
		surface,
		{
			map,
			quick,
			editor: editing.nodes.editor,
			logs: log.nodes.logs,
			help,
			hasSwitches: stage.switches.length > 0,
			initialTab: initial?.editing ? "editor" : "map",
			leaveRoom: () => leaveRoom(),
		},
	);
	function leaveRoom(destination?: Room) {
		try {
			if (recordInterruption(slot, playback, editing.selected)) void store.save();
		} catch (error) {
			setTab("map");
			runNote.visible = true;
			runNote.setText((error as Error).message);
			map.controls.scrollTo(0, 10000);
			return;
		}
		playback.pause();
		navigate(destination);
	}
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
	context.onDeactivate(() => playback.pause());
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
