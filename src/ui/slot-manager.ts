import { manageSlot, maxSlots, starCount, type SlotAction } from "../progress";
import type { ProgressStore } from "../storage";
import { $, btn, click, dialog, modal, showStorage } from "./widgets";

export function manageSaves(store: ProgressStore, render: () => void) {
	const { book } = store;
	modal(
		"セーブ管理",
		`<label>セーブスロット<select id="slotSelect"></select></label>
 <p id="stats"></p>
 <label>セーブ名<input id="slotName" maxlength="20" autocomplete="off" /></label>
 <div class="pair"><button id="rename">名前を変更</button><button id="copy">複製</button><button id="create" class="primary">新規作成</button></div>
 <p id="slotMessage" role="status"></p>
 <button class="warn" id="deleteSlot">このセーブを削除</button>
 <section hidden id="confirm"><p class="warn" id="question"></p>
 <div class="pair"><button id="keep">取り消す</button><button class="danger" id="destroy">削除を確定</button></div></section>
 <h3>このブラウザに最大8件</h3>
 <p>区画ごとの下書き、文字サイズ、音量は全スロット共通です。サイトデータを消すと記録は消えます。</p>`,
	);
	const name = $<HTMLInputElement>("slotName");
	const current = $<HTMLSelectElement>("slotSelect");
	const message = $("slotMessage");
	const actions = {
		create: "作成しました",
		copy: "複製しました",
		rename: "名前を変更しました",
		delete: "削除しました",
		select: "切り替えました",
	};
	function confirm(show: boolean) {
		$("confirm").hidden = !show;
		btn("deleteSlot").hidden = show || book.slots.length === 1;
		if (show) {
			$("question").textContent =
				`「${store.slot.name}」の進行・中断データを削除します。元に戻せません。`;
			btn("keep").focus();
		}
	}
	function refresh() {
		const slot = store.slot;
		current.replaceChildren(
			...book.slots.map((s, i) => new Option(`${i + 1}. ${s.name}`, String(i))),
		);
		current.value = String(book.active);
		name.value = slot.name;
		$("stats").textContent =
			`復旧 ${Object.keys(slot.best).length} 区画　/　星 ${starCount(slot)} 個　/　中断 ${Object.keys(slot.paused).length} 区画`;
		message.textContent = store.warning;
		btn("create").disabled = btn("copy").disabled =
			book.slots.length >= maxSlots;
		confirm(false);
	}
	let serial = 0;
	async function apply(action: SlotAction) {
		const request = ++serial;
		try {
			const input = name.value.trim();
			const next =
				input === store.slot.name && action === "copy"
					? input.slice(0, 15) + " の複製"
					: input === store.slot.name && action === "create"
						? `セーブ ${book.slots.length + 1}`
						: input;
			manageSlot(book, action, next, Number(current.value));
			refresh();
			render();
			await store.save();
			showStorage(store.warning);
			if (message.isConnected && request === serial)
				message.textContent = store.warning || actions[action];
		} catch (e) {
			message.textContent = (e as Error).message;
		}
	}
	current.onchange = () => void apply("select");
	for (const action of ["create", "copy", "rename"] as const)
		click(action, () => void apply(action));
	click("deleteSlot", () => confirm(true));
	click("keep", () => {
		confirm(false);
		btn("deleteSlot").focus();
	});
	click("destroy", () => {
		if (!$("confirm").hidden) {
			void apply("delete");
			current.focus();
		}
	});
	refresh();
}

export function offerDraftRecovery(title: string, recover: () => void) {
	modal(
		"中断した手順を再現できません",
		'<p id="failedRoom"></p><p>保存済みの下書きで最初から遊べます。途中の位置や続きの編集は復元できません。</p><p>クリア時または施設図に戻るときに、この区画の中断記録だけを置き換えます。</p><div class="pair"><button id="keep">キャンセル</button><button class="primary" id="recover">下書きから開く</button></div>',
	);
	$("failedRoom").textContent = title;
	click("keep", () => dialog.close());
	click("recover", () => {
		dialog.close();
		recover();
	});
}
