import { CanvasScroll } from "@simpludify/web";
import { solution, collisionExample } from "../stage";
import type { Plan } from "../model";
import { colors, heading, label, button, choose } from "./widgets";
import type { createEffects } from "../audio/effects";

export function createHelp(
	load: (plan: Plan) => void,
	sound: ReturnType<typeof createEffects>,
) {
	const volume = choose(
		"効果音の音量",
		[
			["0", "消音"],
			["0.3", "小"],
			["0.65", "標準"],
			["1", "大"],
		],
		String(sound.level),
	);
	volume.onChange(() => (sound.level = Number(volume.value)));
	const example = button("攻略例をセット", () => load(solution));
	const conflict = button("衝突例をセット", () => load(collisionExample));
	const help = CanvasScroll(
		[
			heading("はじめての脱出計画"),
			label(
				"● A と ▲ B を緑の出口に導こう。2人は同じステップに動きます。操作の速さは関係ありません。",
			),
			label("効果音"),
			volume,
			heading("01   命令を組む", 2, { fontSize: 16, color: colors.mint }),
			label(
				"人物を選び、矢印で1歩ずつ追加。タイムラインの行動を押すと変更・削除や待機の挿入ができます。「自」は自動移動、「条」は条件待機。長さが未確定の区間より先は下の命令リストで確認できます。",
			),
			label(
				"詳細な命令で移動距離や待機条件を指定できます。盤面のマスを選ぶと目的地や設備の入力を補助します。左上は (0,0)。矢印キーでカーソルを移動し、Enter または Space で人物を選べます。",
			),
			heading("02   設備を試す", 2, { fontSize: 16, color: colors.mint }),
			label(
				"設備は同じマスまたは上下左右の隣から操作します。効果は早くても次のステップ。ゲートが閉じていると、自動移動の経路も通りません。条件待機は解除にも1ステップ使います。",
			),
			heading("03   時間を戻す", 2, { fontSize: 16, color: colors.mint }),
			label(
				"同時進入・追従・位置交換は Conflict。2人とも最後に確定した位置で止まります。「1つ戻す」で失敗を取り消すか、「ここから編集」で続きだけを直せます。一時停止中は戻り先の番号も指定できます。",
			),
			label(
				"通常の命令欄は初めからの再実行用です。下書きはこのブラウザに1件保存できます。",
			),
			heading("練習用の計画", 2, { fontSize: 16, color: colors.mint }),
			label("次のボタンは下書きを置き換えます。攻略例には解答が含まれます。"),
			conflict,
			example,
		],
		{ grow: 1, minHeight: 0, padding: 16, gap: 12, background: colors.surface },
	);
	return { help, volume, examples: [example, conflict] };
}
