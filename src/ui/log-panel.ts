import type { LogEntry } from "../model";
import type { Playback } from "../playback";
import { $, btn, click, dialog, modal, pad, val } from "./widgets";

const pageSize = 80;
export function showLogs(p: Playback, focus: (entry: LogEntry) => void) {
	const { run, world } = p;
	const seekable = run && !p.editing && world.step > 0;
	modal(
		"実行ログ",
		`${seekable ? `<div class="pair"><input aria-label="戻り先のステップ" inputmode="numeric" id="backTo" value="${world.step - 1}"><button id="seek">手目まで戻す</button></div>` : ""}
 <label>ログ表示<select id="filter"><option value="important">重要イベント</option><option value="all">すべて</option></select></label>
 <p id="range" role="status"></p><div class="pair" id="pages"><button id="previous">前の80件</button><button id="next">次の80件</button></div>
 <div id="events"></div>`,
	);
	if (seekable)
		click("seek", () => {
			const raw = val("backTo").trim(),
				n = Number(raw);
			if (!/^\d+$/.test(raw) || n >= world.step)
				throw Error(`戻り先は0〜${world.step - 1}の整数で入力してください。`);
			p.seek(n);
			dialog.close();
		});
	function render(page: number) {
		const entries =
			(val("filter") === "all" ? run?.logs : run?.important) ?? [];
		const first = page * pageSize,
			last = Math.min(first + pageSize, entries.length);
		$("range").textContent =
			`${entries.length}件 / ${entries.length ? first + 1 : 0}〜${last}件`;
		$("pages").hidden = entries.length <= pageSize;
		btn("previous").disabled = !page;
		btn("next").disabled = last === entries.length;
		btn("previous").onclick = () => render(page - 1);
		btn("next").onclick = () => render(page + 1);
		const events = $("events");
		events.replaceChildren();
		if (!entries.length)
			events.textContent = run
				? "重要イベントはまだありません。「すべて」で移動や待機を確認できます。"
				: "まだ実行していません。";
		for (const e of entries.slice(first, last)) {
			const b = document.createElement("button");
			b.className = "entry";
			const badge = document.createElement("b");
			badge.textContent = pad(e.step);
			b.append(badge, (e.actors.join("・") || "SYS") + "　" + e.text);
			b.onclick = () => {
				dialog.close();
				focus(e);
			};
			events.append(b);
		}
		dialog.scrollTop = 0;
	}
	$("filter").onchange = () => render(0);
	render(0);
}
