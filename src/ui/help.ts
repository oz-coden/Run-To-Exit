import { saveScope } from "../save-scope";
import type { createEffects } from "../audio/effects";
import { describeTraits } from "./traits";
import type { Room } from "../chapter";
import type { Plan } from "../model";
import type { Program } from "../plans";
import { $, btn, click, dialog, modal } from "./widgets";

const fontKey = saveScope + ".font";
const sizes = ["100%", "112.5%", "125%"];

export function setupPreferences() {
	const root = document.documentElement;
	try {
		const size = localStorage.getItem(fontKey);
		if (size && sizes.includes(size)) root.style.fontSize = size;
	} catch {
		/* Preferences remain available in this tab. */
	}
	let volume: number | undefined;
	function bind(sound: ReturnType<typeof createEffects>, signal: AbortSignal) {
		if (volume !== undefined && sound.level !== volume) sound.level = volume;
		click(
			"settings",
			() => {
				modal(
					"表示と効果音",
					`<label>文字サイズ<select id="font">
    <option value="100%">標準</option><option value="112.5%">大きめ</option><option value="125%">大きい</option>
    </select></label><label>効果音の音量<select id="sound"><option value="0">消音</option><option value="0.3">小</option><option value="0.65">標準</option><option value="1">大</option></select></label>
    <p>文字サイズと音量は全スロット共通です。</p>`,
				);
				const f = $<HTMLSelectElement>("font"),
					v = $<HTMLSelectElement>("sound");
				f.value = root.style.fontSize || sizes[0];
				f.onchange = () => {
					root.style.fontSize = f.value;
					try {
						localStorage.setItem(fontKey, f.value);
					} catch {
						/* Storage is optional. */
					}
				};
				v.value = String(sound.level);
				v.onchange = () => {
					volume = Number(v.value);
					sound.level = volume;
				};
			},
			signal,
		);
	}
	return { bind };
}
export function showHelp(options?: {
	room: Room;
	best?: Program;
	editing: boolean;
	live: boolean;
	load: (plan: Plan, seed?: number) => void;
}) {
	modal(
		"遊び方",
		`<h3>全員を出口へ</h3>
 <p>人物を選び、矢印と待機で行動を入力。行動表の空きマスを選んで命令を入れると、その手までの空白が待機になります。再生すると全員が同時に動きます。手ごとに確かめるには「1手進む」を使います。一時停止したら「続きを編集」で次の行動を直せます。</p>
 ${
		options
			? `<h3>区画${options.room.stage.title.slice(0, 2)}　${options.room.lesson}</h3>
 <p>${options.room.hint}</p>
 ${options.room.stage.people.some((a) => a.traits?.length) ? `<h3>人物の特性</h3><p>${options.room.stage.people.map((a) => a.id + " " + a.name + "　" + (describeTraits(a) || "特性なし")).join("<br>")}</p>` : ""}
 ${options.room.clue ? `<details><summary>ヒントを見る</summary><p>${options.room.clue}</p></details>` : ""}
 <div class="pair"><button id="failCase">衝突例をセット</button><button id="solveCase">攻略例をセット</button>
 ${options.best ? '<button id="best">自己ベストをセット</button>' : ""}</div>
 <p>${options.editing ? "続きの編集を終えてから例を選べます。" : options.live ? "次回用の下書きを置き換えます。「最初に戻す」で反映します。" : "例を選ぶと現在の下書きを置き換えます。"}</p>`
			: ""
 }
 <h3>ぶつかったときは</h3><p>相手が空けるマスには、その手で入れます。入れ替えと同時進入はできません。衝突したら「ここから編集」を選び、行動を押して「前に待機」を試してみよう。「ログ」からは戻り先の手数も指定できます。</p>
 <h3>細かい命令を入力する</h3><p>盤面のマスを選んで「詳細な命令」を開くと、自動移動の座標に使えます。左上は (0, 0)。スイッチは同じマスか上下左右の隣から操作します。設備の効果は早くても次の手から。条件待機は解除にも1手使います。</p>
 <h3>セーブと再開</h3><p>クリア時に進行と自己ベストを自動保存します。別の次回用下書きがあれば一緒に保存します。途中でやめるときは「施設図」で中断保存してから閉じてください。区画ごとの「計画を保存」は全スロット共通の下書きです。</p>
 <h3>キーボードで操作する</h3><p>Tabで盤面に移り、矢印キーで対象を動かします。EnterまたはSpaceで人物を選択。操作欄ではTabとEnterで入力できます。</p>`,
	);
	if (!options) return;
	const { room, best, editing, load } = options;
	function offer(id: string, plan: Plan, seed = 0) {
		btn(id).disabled = editing;
		click(id, () => {
			load(plan, seed);
			dialog.close();
		});
	}
	offer("solveCase", room.solution);
	offer("failCase", room.failure);
	if (best) offer("best", best.plan, best.seed);
}
