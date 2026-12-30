import type { SceneContext } from "@simpludify/web";
import { playbackCue, type createEffects } from "../audio/effects";
import { Board } from "../board";
import { chapterOf, type Room } from "../chapter";
import type { resume } from "../interruption";
import { emptyPlan, same, type LogEntry, type Point } from "../model";
import { Playback, type PlaybackChange } from "../playback";
import { recordClear, recordInterruption } from "../progress";
import type { ProgressStore } from "../storage";
import { failureLabel, phase, playbackMessage } from "./playback-status";
import { editCommands, type Mark } from "./command-editor";
import { showHelp } from "./help";
import { showLogs } from "./log-panel";
import { createTimeline } from "./timeline";
import { renderGoalButton, renderRewards, showGoals } from "./stars";
import {
	$,
	btn,
	click,
	dialog,
	icon,
	pad,
	shell,
	showStorage,
	val,
	warn,
} from "./widgets";

export function createScreen(
	context: SceneContext,
	surface: HTMLElement,
	requestRender: () => void,
	room: Room,
	store: ProgressStore,
	navigate: (room?: Room) => void,
	effects: ReturnType<typeof createEffects>,
	initial?: ReturnType<typeof resume>,
) {
	const { stage } = room;
	const { signal } = context;
	const { slot } = store;
	const area = chapterOf(room);
	document.querySelector(".chapter")!.textContent =
		`第${area.number}章　${area.name}`;
	const children = area.rooms.filter((r) => r.requires.includes(stage.id));
	const next = children.length === 1 ? children[0] : undefined;
	shell(
		"puzzle",
		stage.title.slice(0, 2),
		stage.title.split(" / ")[1],
		room.hint,
	);
	const p = new Playback(
		stage,
		initial?.draft ?? { plan: emptyPlan(stage), seed: 0 },
		update,
	);
	renderGoalButton(slot, room);
	let target: Point | undefined, mark: Mark | undefined;
	const timeline = createTimeline(
		p,
		initial?.selected ?? stage.people[0].id,
		(id) => {
			mark = undefined;
			board.select(id);
			focusBoard(p.run?.conflict?.cells);
			status();
		},
		() => {
			effects.play("add");
			status();
		},
	);
	const board = new Board(
		context,
		stage,
		p.world,
		timeline.choose,
		(point) => {
			target = point;
			focusBoard([point]);
			renderTarget();
		},
		() => !dialog.open && surface.contains(document.activeElement),
		area.number,
	);

	function focusBoard(cells?: Point[]) {
		board.focus(cells);
		requestRender();
	}

	// Playback owns simulation time. The SDK finishes presentation tweens independently.
	let releaseFrames: (() => void) | undefined;
	function syncClock() {
		if (p.paused) {
			releaseFrames?.();
			releaseFrames = undefined;
		} else {
			releaseFrames ??= context.requestContinuousFrames();
		}
	}
	function leave(to?: Room) {
		pause();
		if (recordInterruption(slot, p, timeline.selected)) void store.save();
		navigate(to);
	}
	function pause() {
		if (!p.paused) {
			p.pause();
			syncClock();
			status();
		}
	}
	function renderTarget() {
		const labels: string[] = p.world.doors.map((d) =>
			stage.doors.length > 1
				? d.id + (d.open ? " 開" : " 閉")
				: d.open
					? "ゲート開放"
					: "ゲート閉鎖",
		);
		if (target) labels.push(`(${target.x}, ${target.y})`);
		const label = labels.join(" · ");
		if ($("gate").textContent !== label) $("gate").textContent = label;
	}
	function focusLog(entry: LogEntry) {
		const actor = entry.actors[0];
		if (actor && p.canEdit(actor)) timeline.choose(actor);
		const index =
			entry.command ??
			(entry.kind === "conflict"
				? p.run?.conflict?.commands.find((c) => c.actor === actor)?.index
				: undefined);
		mark =
			actor && index !== undefined
				? { actor, index, step: entry.step }
				: undefined;
		focusBoard(entry.cells);
		status();
	}
	function status() {
		const { world, run, editing } = p;
		const conflict = run?.conflict,
			live = !!run && !editing;
		const n = world.step;
		$("stepnum").textContent = pad(n);
		const state = phase(p);
		if ($("phase").textContent !== state) $("phase").textContent = state;
		$("phase").dataset.alert = conflict && !editing ? "yes" : "no";
		renderTarget();
		const info = playbackMessage(p, mark),
			message = $("message");
		message.hidden = !info;
		if (message.textContent !== info) message.textContent = info;
		message.classList.toggle("warn", !!conflict && !editing);
		$("editActions").hidden = !editing;
		$("after").hidden = !live || !p.paused;
		btn("rewind").disabled = !n && !conflict;
		btn("edit").hidden = !!conflict || world.cleared;
		$("transport").hidden = !!editing;
		btn("start").innerHTML = world.cleared
			? (next ? "次の区画へ" : "施設図に戻る") + icon("right")
			: conflict
				? "ここから編集"
				: !p.paused
					? icon("pause") + "一時停止"
					: icon("play") + (run ? "再開" : "再生開始");
		const finished = world.cleared || !!conflict;
		btn("step").hidden = $("speed").hidden = finished;
		const outcome = $("outcome");
		outcome.hidden = !finished;
		outcome.classList.toggle("warn", !!conflict);
		const result = conflict
			? failureLabel(conflict)
			: world.cleared
				? "ベスト " + slot.best[stage.id].step + "手"
				: "";
		if (outcome.textContent !== result) outcome.textContent = result;
		btn("step").disabled = !p.paused;
		$("detailLabel").textContent = live ? "実行中の" : "詳細な";
	}
	function update(change: PlaybackChange) {
		syncClock();
		const focused = document.activeElement;
		if (!p.world.cleared) $("rewards").hidden = true;
		if (change === "step" && p.run?.state.cleared) {
			const before = recordClear(slot, p.run);
			renderRewards(slot, room, before);
			recordInterruption(slot, p, timeline.selected);
			void store.save().then(() => {
				if (!signal.aborted) showStorage(store.warning);
			});
		}
		if (p.run) effects.play(playbackCue(change, p.run, p.paused));
		if (change !== "editing" && change !== "controls") {
			mark = undefined;
			board.sync(
				p.world,
				change === "step" || change === "limit",
				0.25 / p.speed,
			);
			focusBoard(p.run?.conflict?.cells);
		}
		timeline.sync();
		status();
		if (
			focused instanceof HTMLButtonElement &&
			!dialog.open &&
			$("controls").contains(focused) &&
			(focused.disabled || !focused.getClientRects().length)
		) {
			(p.editing
				? $(timeline.selected.toLowerCase()).querySelector<HTMLButtonElement>(
						".person",
					)!
				: btn("start")
			).focus({ preventScroll: true });
		}
		if (change === "limit")
			warn(p.world.step + "手で一時停止しました。「再開」で続けられます。");
	}

	click("home", () => leave(), signal);
	click(
		"goals",
		() => {
			pause();
			showGoals(slot, room);
		},
		signal,
	);
	click(
		"log",
		() => {
			pause();
			showLogs(p, focusLog);
		},
		signal,
	);
	click(
		"detail",
		() => {
			pause();
			const cursor = target;
			const occupied =
				cursor &&
				(p.world.people.some((a) => !a.escaped && same(a, cursor)) ||
					p.world.boxes.some((b) => same(b, cursor)));
			editCommands(p, timeline, occupied ? undefined : cursor, mark);
		},
		signal,
	);
	click(
		"help",
		() => {
			pause();
			showHelp({
				room,
				best: slot.best[stage.id],
				editing: !!p.editing,
				live: !!p.run,
				load: timeline.load,
			});
		},
		signal,
	);
	click("settings", pause, signal);
	click("start", () => {
		if (p.world.cleared) leave(next);
		else if (p.run?.conflict) p.beginEdit();
		else p.toggle();
	});
	click("step", () => p.step());
	click("edit", () => p.beginEdit());
	click("rewind", () => p.rewind());
	click("apply", () => p.finishEdit(true));
	click("cancel", () => p.finishEdit(false));
	click("again", () => p.restore(null, p.speed, null));
	$("speed").onchange = () => {
		p.speed = Number(val("speed"));
	};
	$<HTMLSelectElement>("speed").value = String(initial?.speed ?? p.speed);
	board.select(timeline.selected);
	board.focus();
	if (initial) p.restore(initial.run, initial.speed, initial.editing);
	else {
		timeline.sync();
		status();
	}
	context.onDeactivate(pause);
	context.onUpdate((dt) => p.advance(dt));
}
