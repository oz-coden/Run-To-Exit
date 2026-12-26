import { CanvasScroll } from "@simpludify/web";
import { solution, collisionExample } from "../stage";
import type { Plan } from "../model";
import { colors, heading, label, button } from "./widgets";
export function createHelp(load: (plan: Plan) => void) {
	return CanvasScroll(
		[
			heading("はじめての脱出計画"),
			label("1. A・Bそれぞれに命令を追加。近くのスイッチを操作してみよう。"),
			label(
				"2. 再生か1ステップで、全員が同時に行動。スイッチの効果は翌ステップから。",
			),
			label(
				"3. ゲートが開いている間に、2人を出口へ。同じマスへの進入・追従・位置交換はConflict。待機でタイミングを調整しよう。",
			),
			label(
				"操作範囲は同じマスか上下左右の隣。条件待機の解除にも1ステップ使います。座標は左上が(0,0)。",
			),
			label(
				"マップ：Aは(2,3)、Bは(2,5)。S1は(2,2)、S2は(2,6)、扉は(5,3)、出口は(8,3)。中央の壁は扉だけ通れます。",
			),
			label(
				"キーボード：Tabで操作を選び、Enter・Spaceで実行。入力欄と選択欄の矢印キーは入力専用。マップにフォーカスしたときだけ矢印でマスを選択。",
			),
			label(
				"スマホ：上のタブでマップ・命令・ログを切り替え。長い命令やログは指でスクロール。命令の↑↓で並べ替え、×で削除。",
			),
			label(
				"命令タブの下部で下書きを1件保存・復元できます。編集中の変更は次回の再実行から反映。「1つ戻す」で衝突の取り消しや最大200ステップの巻き戻しができます。",
			),
			label(
				"ヒント：Aは先に中央通路を進み、Bは右へ2マス、上へ2マス進んで追いかけると混雑を避けられます。",
			),
			button("攻略例をセット", () => load(solution)),
			button("衝突例をセット", () => load(collisionExample)),
			label("攻略例・衝突例は編集中の命令を置き換えます。"),
		],
		{ grow: 1, minWidth: 0, padding: 12, gap: 16, background: colors.surface },
	);
}
