import {
	CanvasColumn,
	CanvasPanel,
	CanvasRow,
	CanvasScroll,
} from "@simpludify/web";
import { commandText, type Run, type Plan } from "../model";
import type { Playback } from "../playback";
import { button, label, colors, choose, heading, field } from "./widgets";

function nextAction(
	draft: Plan,
	run: Run | null,
	editing: Plan | undefined,
	id: string,
	slot: number,
) {
	if (run?.state.people[slot].escaped) return "脱出済み";
	if (!run || editing) {
		const next = (editing ?? draft)[id][0];
		return next ? commandText(next) : "命令なし";
	}
	const p = run.state.people[slot];
	const command = run.plan[id]?.[p.pc];
	if (!command) return "命令なし";
	if (command.kind === "move")
		return commandText({ ...command, count: command.count - p.progress });
	if (command.kind === "wait")
		return commandText({ ...command, steps: command.steps - p.progress });
	return commandText(command);
}

export function createMapPanel(
	playback: Playback,
	openEditor: () => void,
	introduction: string,
	finish: () => void,
	destination: string,
) {
	const stage = playback.stage;
	const status = label(
		{ text: "計画中", role: "status" },
		{ fontSize: 13, color: colors.text },
	);
	const runNote = label("");
	const seekError = label({ text: "", role: "alert" }, { color: 0xffb2a6 });
	seekError.visible = false;
	const outcome = label("", { fontSize: 15 });
	const gate = label("", { color: colors.text });
	const positions = label("");
	const now = heading("Step 0", 2, { color: colors.mint, fontSize: 19 });
	const marker = label("", { color: colors.mint });
	const nextRows = stage.people.map((p) =>
		label("", { color: p.color, fontSize: 15 }),
	);
	const play = button("▶ 再生開始", () => playback.toggle(), {
		background: colors.mint,
		color: colors.ink,
		grow: 1,
	});
	const step = button("1 ステップ →", () => playback.step(), { grow: 1 });
	const restart = button("↻ 再実行", () => playback.restart(), { grow: 1 });
	const rewind = button("1つ戻す", () => playback.rewind(), { grow: 1 });
	const edit = button(
		"ここから編集",
		() => {
			playback.beginEdit();
			openEditor();
		},
		{ background: colors.accent, grow: 1 },
	);
	const jump = field("戻り先のステップ", "0");
	jump.setStyle({ width: 0, minWidth: 52, grow: 1 });
	const seek = button("まで戻す", () => {
		const raw = (jump.editing ? jump.draft.text : jump.value).trim();
		const value = Number(raw);
		if (
			jump.draft.composing ||
			!/^\d+$/.test(raw) ||
			!Number.isSafeInteger(value) ||
			value >= playback.world.step
		) {
			seekError.visible = true;
			seekError.setText(
				`0〜${playback.world.step - 1} のステップを指定してください。`,
			);
			return;
		}
		jump.commit();
		playback.seek(value);
	});
	const seekRow = CanvasRow([label("Step"), jump, seek], {
		align: "center",
		gap: 6,
		shrink: 0,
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
	speed.onChange(() => (playback.speed = Number(speed.value)));
	const region = CanvasPanel([], {
		grow: 1,
		minHeight: 100,
		pointerEvents: "none",
	});
	const stageTitle = heading(stage.title, 2, { fontSize: 18, grow: 1 });
	const hint = label(introduction);
	const titleRow = CanvasRow([stageTitle, now], {
		align: "center",
		shrink: 0,
		gap: 6,
	});
	for (const node of [play, step, restart, rewind])
		node.setStyle({ fontSize: 14, padding: 5 });
	const transport = CanvasRow(
		[
			CanvasRow([play, step], { grow: 1, gap: 5 }),
			CanvasRow([rewind, restart], { grow: 1, gap: 5 }),
		],
		{ gap: 5, wrap: true, shrink: 0 },
	);
	const rates = CanvasRow([label("速度"), speed], {
		gap: 8,
		align: "center",
		shrink: 0,
	});
	const next = button(destination, finish, {
		background: colors.mint,
		color: colors.ink,
		grow: 1,
	});
	const settings = CanvasRow([rates, edit, next, seekRow], {
		gap: 6,
		shrink: 0,
		wrap: true,
	});
	const controls = CanvasScroll(
		[
			transport,
			settings,
			seekError,
			outcome,
			CanvasRow([marker, gate, positions], { wrap: true, gap: 10, shrink: 0 }),
			CanvasRow(nextRows, { wrap: true, gap: 10, shrink: 0 }),
			runNote,
		],
		{
			width: "100%",
			gap: 8,
			minHeight: 0,
			padding: 6,
			background: colors.surface,
		},
	);
	const mapPanel = CanvasColumn([titleRow, hint, region, controls], {
		gap: 7,
		padding: 10,
		grow: 1,
		minWidth: 0,
	});
	function render(changed: boolean, draft: Plan) {
		const { run, world: state, paused, editing } = playback;
		const locked = !!editing;
		seekError.visible = false;
		const c = run?.conflict;
		status.setText(
			locked
				? "続きの編集"
				: c
					? "Conflict で停止"
					: state.cleared
						? "全員脱出！"
						: !paused
							? "実行中"
							: run
								? "一時停止"
								: "計画中",
		);
		status.setStyle({ color: c && !locked ? 0xffaa99 : colors.text });
		now.setText(`Step ${state.step}`);
		rewind.enabled = !locked && (!!c || state.step > 0);
		play.enabled = step.enabled = !locked && !c && !state.cleared;
		restart.enabled = !locked;
		edit.visible = !state.cleared;
		next.visible = state.cleared;
		edit.setText(!run ? "命令を組む" : locked ? "編集画面へ" : "ここから編集");
		seekRow.visible = paused && !locked && state.step > 0;
		play.setText(!paused ? "Ⅱ 一時停止" : run ? "▶ 再開" : "▶ 再生開始");
		positions.setText(
			state.people
				.map((p) => `${p.id} ${p.escaped ? "脱出済み" : `(${p.x}, ${p.y})`}`)
				.join(" · "),
		);
		const door = state.doors[0];
		gate.visible = !!door;
		if (door) gate.setText(door.open ? "ゲート開放" : "ゲート閉鎖");
		marker.setText(
			state.cleared ? `Step ${state.step}` : `次の Step ${state.step + 1}`,
		);
		for (const [i, node] of nextRows.entries()) {
			node.visible = !state.cleared;
			const id = stage.people[i].id;
			if (node.visible)
				node.setText(
					`${i ? "▲" : "●"} ${id}   ${nextAction(draft, run, editing, id, i)}`,
				);
		}
		const guidance = locked
			? "編集中は時間が止まります。"
			: changed
				? "次回用の下書きは再実行で反映。"
				: state.cleared
					? "「1つ戻す」で脱出前に戻ると、続きを編集できます。"
					: run
						? "「ここから編集」で次の行動を変更できます。"
						: "人物を選び、命令を追加しよう。";
		runNote.setText(`世界 Step ${state.step}。${guidance}`);
		outcome.setText(
			c
				? `Step ${c.step}：${c.kind}  ·  ${c.actors.join("・")}\n${c.message}\n最後に確定した Step ${state.step}\n${c.commands.map((c) => `${c.actor} 命令${c.index + 1}：${c.command ? commandText(c.command) : "命令なし"}`).join(" / ")}`
				: state.cleared
					? `計画成功。全員、無事に脱出！ ${state.step} ステップでクリア。`
					: "",
		);
		outcome.visible = !!c || state.cleared;
		outcome.setStyle({ color: c ? 0xffb2a6 : colors.mint });
	}
	return {
		nodes: {
			play,
			step,
			restart,
			rewind,
			edit,
			jump,
			seek,
			now,
			region,
			mapPanel,
			speed,
			status,
			runNote,
			outcome,
			positions,
			gate,
		},
		render,
		titleRow,
		hint,
		controls,
		settings,
		rates,
		seekRow,
	};
}
