import type { SceneContext } from "@simpludify/web";
import { playbackCue, type createEffects } from "../audio/effects";
import { Board } from "../board";
import { rooms, type Room } from "../chapter";
import type { resume } from "../interruption";
import {
	commandText,
	emptyPlan,
	same,
	type LogEntry,
	type Point,
} from "../model";
import { Playback, type PlaybackChange } from "../playback";
import { recordClear, recordInterruption } from "../progress";
import type { ProgressStore } from "../storage";
import { duration } from "../timeline";
import { editCommands, type Mark } from "./command-editor";
import { showHelp } from "./help";
import { showLogs } from "./log-panel";
import { createTimeline } from "./timeline";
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
	room: Room,
	store: ProgressStore,
	navigate: (room?: Room) => void,
	effects: ReturnType<typeof createEffects>,
	initial?: ReturnType<typeof resume>,
) {
	const { stage } = room;
	const { signal } = context;
	const { slot } = store;
	const children = rooms.filter((r) => r.requires.includes(stage.id));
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
	let target: Point | undefined, mark: Mark | undefined;
	const timeline = createTimeline(
		p,
		initial?.selected ?? stage.people[0].id,
		(id) => {
			mark = undefined;
			board.select(id);
			board.focus(p.run?.conflict?.cells);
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
			board.focus([point]);
			renderTarget();
		},
		() => !dialog.open && surface.contains(document.activeElement),
	);

	function leave(to?: Room) {
		pause();
		if (recordInterruption(slot, p, timeline.selected)) void store.save();
		navigate(to);
	}
	function pause() {
		if (!p.paused) {
			p.pause();
			status();
		}
	}
	function renderTarget() {
		const labels: string[] = p.world.doors.map((d) =>
			d.open ? "ゲート開放" : "ゲート閉鎖",
		);
		if (target) labels.push(`(${target.x}, ${target.y})`);
		$("gate").textContent = labels.join(" · ");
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
		board.focus(entry.cells);
		status();
	}
	function status() {
		const { world, run, editing } = p;
		const conflict = run?.conflict,
			live = !!run && !editing;
		const n = world.step;
		$("stepnum").textContent = pad(n);
		$("phase").textContent = editing
			? "続きの編集"
			: world.cleared
				? "全員脱出！"
				: conflict
					? "衝突で停止"
					: !run
						? "計画中"
						: p.paused
							? "一時停止"
							: "再生中";
		$("phase").dataset.alert = conflict && !editing ? "yes" : "no";
		renderTarget();
		let info = "";
		if (editing) info = `${n}手目まで確定。続く行動を編集します。`;
		else if (world.cleared) info = `${n}手で2人とも出口に到着しました。`;
		else if (conflict)
			info = `${conflict.step}手目 · ${conflict.actors.join("・")}　${conflict.message}`;
		else if (live)
			info = p.paused
				? "止まった位置から編集できます。"
				: "2人の行動を同時に実行しています。";
		else if (
			Object.values(p.draft.plan).some((items) =>
				items.some((c) => duration(c) === null),
			)
		)
			info = "自は自動移動、条は条件待機。続きは「詳細な命令」で確認できます。";
		if (mark && run) {
			const c = run.plan[mark.actor]?.[mark.index];
			if (c)
				info += `\n${mark.step}手目 · ${mark.actor}の実行時の命令${mark.index + 1}　${commandText(c)}`;
		}
		if (p.draftChanged)
			info += editing
				? "\n次回用の下書きは保持します。"
				: "\n次回用の下書きは「最初に戻す」で反映します。";
		const message = $("message");
		message.hidden = !info;
		message.textContent = info;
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
		btn("step").hidden = $("speed").hidden = world.cleared || !!conflict;
		btn("step").disabled = !p.paused;
		$("detailLabel").textContent = live ? "実行中の命令" : "詳細な命令";
	}
	function update(change: PlaybackChange) {
		if (change === "step" && p.run?.state.cleared) {
			recordClear(slot, p.run);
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
			board.focus(p.run?.conflict?.cells);
		}
		timeline.sync();
		status();
		if (change === "limit")
			warn(p.world.step + "手で一時停止しました。「再開」で続けられます。");
	}

	click("home", () => leave(), signal);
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
				cursor && p.world.people.some((a) => !a.escaped && same(a, cursor));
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
