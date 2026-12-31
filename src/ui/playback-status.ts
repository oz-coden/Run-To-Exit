import { commandText, type Conflict } from "../model";
import type { Playback } from "../playback";
import { duration } from "../timeline";
import type { Mark } from "./command-editor";

export function phase(p: Playback) {
	if (p.editing) return "続きの編集";
	if (p.world.cleared) return "全員脱出！";
	if (p.run?.conflict) return "衝突で停止";
	if (!p.run) return "計画中";
	return p.paused ? "一時停止" : "再生中";
}

// Keep the reason visible beside the edit action on a short screen.
export function failureLabel({ kind, cells, step }: Conflict) {
	const reasons = {
		blocked: "通行不可",
		"trait-required": "特性が必要",
		occupied: cells.length === 2 ? "入れ替え" : "移動先に人",
		"same-cell": "同時進入",
		unreachable: "経路なし",
		"out-of-range": "範囲外",
		"door-closing": "扉の閉鎖",
		"invalid-command": "命令エラー",
	};
	return step + "手目 · " + reasons[kind];
}

function hint(p: Playback) {
	const { world, run, editing } = p;
	if (editing) return `${world.step + 1}手目からの行動を変更できます。`;
	if (world.cleared) return "";
	if (!run) {
		const variable = Object.values(p.draft.plan).some((items) =>
			items.some((c) => duration(c) === null),
		);
		return variable
			? "自は自動移動、条は条件待機。… は手数が確定すると表示されます。"
			: "";
	}
	if (run.conflict) {
		const { actors, message, cells } = run.conflict;
		const where = cells.map((c) => "(" + c.x + ", " + c.y + ")").join(" ↔ ");
		return [actors.join("・"), where, message].filter(Boolean).join("　");
	}
	if (world.people.every((a) => a.escaped || !run.plan[a.id][a.pc])) {
		return p.paused
			? "命令が終わりました。「続きを編集」で行動を追加できます。"
			: "残りの命令はありません。一時停止して続きを編集できます。";
	}
	// Only report observed events. Gate delays and opening durations are puzzles.
	const released = [];
	for (let i = run.important.length - 1; i >= 0; i--) {
		const entry = run.important[i];
		if (entry.step !== world.step) break;
		if (entry.kind === "release") released.unshift(...entry.actors);
	}
	return released.length
		? released.join("・") + " の条件が成立し、待機を解除しました。"
		: "";
}

export function playbackMessage(p: Playback, mark?: Mark) {
	const notes = [hint(p)];
	if (mark && p.run) {
		const c = p.run.plan[mark.actor]?.[mark.index];
		if (c)
			notes.push(
				`${mark.step}手目 · ${mark.actor}の実行時の命令${mark.index + 1}　${commandText(c)}`,
			);
	}
	if (p.draftChanged)
		notes.push(
			p.editing
				? "次回用の下書きは保持します。"
				: "次回用の下書きは「最初に戻す」で反映します。",
		);
	return notes.filter(Boolean).join("\n");
}
