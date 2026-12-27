import {
	CanvasRow,
	CanvasColumn,
	CanvasScroll,
	CanvasTextInput,
} from "@simpludify/web";
import { manageSlot, maxSlots, type SlotAction } from "../progress";
import type { ProgressStore } from "../storage";
import { choose, button, label, heading, colors } from "./widgets";

export function createSlotManager(store: ProgressStore, changed: () => void) {
	const { book } = store;
	const options = () =>
		book.slots.map(({ name }, i) => ({
			value: String(i),
			label: `${i + 1}. ${name}`,
		}));
	const current = choose(
		"セーブスロット",
		options().map((o) => [o.value, o.label] as const),
		String(book.active),
	);
	const name = CanvasTextInput(
		{
			label: "セーブ名",
			placeholder: "名前を入力",
			maxLength: 20,
			value: store.slot.name,
		},
		{
			width: "100%",
			background: colors.raised,
			minHeight: 44,
			padding: 10,
			fontSize: 16,
			color: colors.text,
			radius: 6,
			shrink: 0,
		},
	);
	const message = label({ text: "", role: "status" }, { color: colors.mint });
	const stats = label("");
	const rename = button("名前を変更", () => apply("rename"));
	const add = button("新規作成", () => apply("create"), {
		grow: 1,
		background: colors.mint,
		color: colors.ink,
	});
	const copy = button("複製", () => apply("copy"), { grow: 1 });
	const remove = button(
		"このセーブを削除",
		() => {
			warning.setText(
				`「${store.slot.name}」の進行・中断データを削除します。元に戻せません。`,
			);
			confirm.visible = true;
			remove.visible = false;
		},
		{ color: 0xffb4a6 },
	);
	const warning = label("", { color: 0xffb4a6 });
	const confirm = CanvasColumn(
		[
			warning,
			CanvasRow(
				[
					button(
						"取り消す",
						() => {
							confirm.visible = false;
							remove.visible = true;
						},
						{ grow: 1 },
					),
					button("削除を確定", () => apply("delete"), {
						grow: 1,
						background: 0x803e39,
					}),
				],
				{ gap: 8, shrink: 0 },
			),
		],
		{ gap: 8, shrink: 0 },
	);
	const actions = {
		create: "作成しました",
		copy: "複製しました",
		rename: "名前を変更しました",
		delete: "削除しました",
		select: "切り替えました",
	};
	function refresh() {
		const slot = store.slot;
		current.setOptions(options());
		current.value = String(book.active);
		name.value = slot.name;
		stats.setText(
			`復旧 ${Object.keys(slot.best).length} 区画   /   中断 ${Object.keys(slot.paused).length} 区画`,
		);
		message.setText("");
		add.enabled = copy.enabled = book.slots.length < maxSlots;
		remove.visible = book.slots.length > 1;
		confirm.visible = false;
	}
	async function apply(action: SlotAction) {
		try {
			const input = (name.editing ? name.draft.text : name.value).trim();
			const proposed =
				(action === "create" || action === "copy") && input === store.slot.name
					? action === "copy"
						? input.slice(0, 15) + " の複製"
						: `セーブ ${book.slots.length + 1}`
					: input;
			manageSlot(book, action, proposed, Number(current.value));
			refresh();
			changed();
			await store.save();
			if (!message.disposed) message.setText(store.warning || actions[action]);
		} catch (e) {
			message.setText((e as Error).message);
		}
	}
	current.onChange((event) => {
		if (event.source !== "program") void apply("select");
	});
	const panel = CanvasScroll(
		[
			heading("セーブ管理"),
			label(
				"このブラウザに最大8件。スロットを選ぶと、その進行に切り替わります。",
			),
			label("プレイ中のスロット"),
			current,
			stats,
			label("セーブ名"),
			name,
			rename,
			CanvasRow([add, copy], { gap: 8, shrink: 0 }),
			message,
			remove,
			confirm,
			label(
				"区画ごとの「計画を保存」と音量は全スロット共通です。ブラウザのサイトデータを消すと、セーブも消えます。",
			),
		],
		{
			width: "100%",
			maxWidth: 540,
			minHeight: 0,
			grow: 1,
			padding: 16,
			gap: 12,
			background: colors.surface,
			radius: 10,
			alignSelf: "center",
		},
	);
	panel.visible = false;
	return { panel, refresh };
}
