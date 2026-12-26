import {
	CanvasColumn,
	CanvasPanel,
	CanvasRow,
	CanvasScroll,
} from "@simpludify/web";
import { stage } from "../stage";
import { commandText } from "../model";
import type { Playback } from "../playback";
import { button, label, colors, choose, heading } from "./widgets";
export function createMapPanel(playback: Playback) {
	const status = label(
		{ text: "計画中", role: "status" },
		{ fontSize: 16, color: colors.text },
	);
	const runNote = label("人物を選び、命令を追加しよう。"),
		outcome = label("");
	const gate = label(""),
		positions = label("");

	const play = button("▶ 再生開始", () => playback.toggle());
	const step = button("1 ステップ →", () => playback.step());
	const restart = button("↻ 再実行", () => playback.restart());
	const rewind = button("1つ戻す", () => playback.rewind());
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
	const stageTitle = heading(stage.title);
	const hint = label("S1とS2を同時に操作 → ゲート開放6ステップ");
	const controls = CanvasScroll(
		[
			CanvasRow([play, step, restart, rewind], {
				gap: 6,
				wrap: true,
				shrink: 0,
			}),
			CanvasRow([label("速度", { alignSelf: "center" }), speed], {
				gap: 8,
				shrink: 0,
			}),
			positions,
			gate,
			outcome,
			runNote,
		],
		{ width: "100%", gap: 8, minHeight: 0 },
	);
	const mapPanel = CanvasColumn([stageTitle, hint, region, controls], {
		gap: 8,
		padding: 12,
		grow: 1,
		minWidth: 0,
	});

	function render(changed: boolean) {
		const { run, world: state, paused } = playback;
		status.setText(
			run?.conflict
				? "Conflict で停止"
				: state.cleared
					? "全員脱出！"
					: !paused
						? "実行中"
						: run
							? "一時停止"
							: "計画中",
		);
		rewind.enabled = !!run && (!!run.conflict || run.history.canUndo);
		play.enabled = step.enabled = !run?.conflict && !state.cleared;
		play.setText(!paused ? "Ⅱ 一時停止" : run ? "▶ 再開" : "▶ 再生開始");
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
	}
	return {
		nodes: {
			play,
			step,
			restart,
			rewind,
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
		stageTitle,
		hint,
		controls,
	};
}
