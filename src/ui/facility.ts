import {
	CanvasColumn,
	CanvasPanel,
	CanvasRow,
	CanvasScroll,
	observeLayout,
	type Game,
	type SceneContext,
} from "@simpludify/web";
import { chapter, rooms, unlocked, completed, type Room } from "../chapter";
import { cleared } from "../progress";
import type { ProgressStore } from "../storage";
import { button, label, heading, colors } from "./widgets";
import { createDiagram } from "./plan-view";
import { createSlotManager } from "./slot-manager";

const amber = 0xffce84;
const dispatches = [
	"管制室より。2人の信号を受信。最初の区画から避難を開始してください。",
	"通路の照明が復旧。次の区画でゲートの制御盤を確認してください。",
	"制御盤に接続。中央区画から、もうひとつの信号を受信しました。",
	"中央区画が復旧。残る2区画のどちらかを救助すると、第1章クリアです。",
	"第1章クリア。管制は復旧しました。残る区画からも応答があります。",
	"全区画の避難を確認。管制室との通信が完全に復旧しました。",
];
export function createFacility(
	game: Game,
	context: SceneContext,
	store: ProgressStore,
	navigate: (room: Room) => void,
) {
	const status = label(
		{ text: "", role: "status" },
		{ fontSize: 14, color: colors.mint },
	);
	const warning = label({ text: "", role: "alert" }, { color: 0xffbc99 });
	const slot = label("", { fontSize: 14 });
	const story = label("", { fontSize: 15, color: colors.text });
	const toggleButton = button("セーブ管理", toggle, {
		fontSize: 14,
		padding: 10,
	});
	const headingRow = CanvasRow(
		[
			CanvasRow(
				[colors.mint, 0x3caa8e, 0x236e62].map((background, i) =>
					CanvasPanel([], {
						background,
						height: 24 - i * 5,
						width: 5,
						radius: 2,
					}),
				),
				{ gap: 3, align: "center", shrink: 0 },
			),
			heading("RUN TO EXIT", 1, { fontSize: 20, color: colors.mint, grow: 1 }),
			toggleButton,
		],
		{ align: "center", shrink: 0, gap: 10 },
	);

	const chapterTitle = heading(`第1章   ${chapter.name}`, 2, {
		fontSize: 26,
		grow: 1,
	});
	const chapterLine = CanvasRow([chapterTitle, status], {
		align: "center",
		shrink: 0,
		gap: 6,
	});
	const segments = rooms.map(() =>
		CanvasPanel([], { height: 4, radius: 2, grow: 1 }),
	);
	const strip = CanvasRow(segments, { gap: 5, shrink: 0 });
	const region = CanvasPanel([], {
		grow: 1,
		minHeight: 0,
		pointerEvents: "none",
	});
	const plot = CanvasColumn([region], { grow: 1, minWidth: 0, minHeight: 0 });
	const diagram = createDiagram(context, enter);
	function enter(room: Room) {
		if (manager.panel.visible) return;
		if (!unlocked(room, cleared(store.slot))) {
			const previous = rooms.find((r) => room.requires.includes(r.stage.id));
			story.setText(`先に「${previous?.stage.title}」を復旧してください。`);
			return;
		}
		navigate(room);
	}
	const items = rooms.map((room) => {
		const node = button(
			{ text: room.stage.title, accessibleName: room.stage.title },
			() => enter(room),
			{ grow: 1, minWidth: 0, padding: 6, fontSize: 15 },
		);
		const badge = label("", { width: 82, fontSize: 13 });
		const row = CanvasRow([node, badge], {
			gap: 10,
			align: "center",
			shrink: 0,
		});
		return { node, badge, row, room };
	});
	const list = CanvasScroll(
		[
			heading("区画を選択", 2, { fontSize: 16, color: colors.mint }),
			...items.map((i) => i.row),
			label("「施設図」で中断保存。クリア時は進行を自動保存します。", {
				fontSize: 13,
			}),
		],
		{
			minWidth: 0,
			minHeight: 0,
			gap: 10,
			justify: "center",
			padding: 12,
			background: colors.surface,
			radius: 10,
		},
	);
	const body = CanvasRow([plot, list], { gap: 18, minHeight: 0, grow: 1 });
	const message = CanvasColumn([slot, story], { shrink: 0, gap: 5 });
	const home = CanvasColumn([chapterLine, strip, message, body], {
		gap: 14,
		grow: 1,
		minHeight: 0,
	});
	const manager = createSlotManager(store, render);
	const root = CanvasColumn([headingRow, warning, home, manager.panel], {
		width: "100%",
		height: "100%",
		maxWidth: 1240,
		alignSelf: "center",
		padding: 22,
		gap: 14,
	});
	const wrap = CanvasColumn([root], { height: "100%", align: "center" });
	const ui = context.canvasUI(wrap);
	game.bindViewport(ui, region);
	function toggle() {
		manager.panel.visible = !manager.panel.visible;
		home.visible = !manager.panel.visible;
		toggleButton.setText(home.visible ? "セーブ管理" : "施設図へ戻る");
		if (home.visible) render();
		else {
			manager.refresh();
			manager.panel.scrollTo(0, 0);
		}
	}
	function render() {
		const current = store.slot;
		const done = cleared(current);
		const count = done.size;
		const all = count === rooms.length;
		status.setText(
			`${all ? "全区画復旧" : completed(done) ? "章クリア" : "復旧"}  ${count} / ${rooms.length}`,
		);
		slot.setText(`施設全体図    /    ${current.name}`);
		story.setText(dispatches[count]);
		warning.visible = !!store.warning;
		warning.setText(store.warning);
		diagram(done, new Set(Object.keys(current.paused)));
		for (const [i, { node, badge, room }] of items.entries()) {
			const id = room.stage.id;
			const record = current.best[id],
				paused = current.paused[id];
			const open = unlocked(room, done);
			segments[i].setStyle({
				background: record ? colors.mint : open ? amber : colors.raised,
			});
			node.enabled = open;
			node.setStyle({
				background: record ? 0x25594f : open ? amber : colors.raised,
				color: record ? colors.mint : open ? colors.ink : colors.text,
			});
			badge.setText(
				paused
					? paused.run
						? `再開  ${paused.run.step}手`
						: "計画あり"
					: record
						? `復旧  ${record.step}手`
						: open
							? "▶ 開始"
							: "未接続",
			);
			badge.setStyle({
				color:
					paused || (open && !record)
						? amber
						: record
							? colors.mint
							: colors.muted,
			});
		}
	}
	function layout(width: number, height: number) {
		const portrait = width < 690 && height > width;
		const small = width < 900 || height < 600;
		const short = height < 490;
		root.setStyle({ padding: small ? 10 : 28, gap: small ? 6 : 18 });
		home.setStyle({ gap: small ? 7 : 16 });
		chapterTitle.setStyle({ fontSize: small ? 19 : 28 });
		message.visible = !short;
		story.setStyle({ fontSize: small ? 13 : 16 });
		body.setStyle({
			direction: portrait ? "column" : "row",
			gap: small ? 6 : 24,
		});
		list.setStyle({
			width: portrait ? "100%" : small ? "51%" : "36%",
			height: portrait ? "58%" : "100%",
			padding: small ? 7 : 18,
			gap: small ? 6 : 12,
			justify: height < 760 || portrait ? "start" : "center",
		});
		for (const { node, badge, row } of items) {
			node.setStyle({
				fontSize: width < 530 ? 13 : 15,
				minHeight: small ? 44 : 58,
			});
			badge.setStyle({
				width: width < 530 ? 62 : 78,
				fontSize: width < 530 ? 12 : 14,
			});
			row.setStyle({ gap: small ? 6 : 12 });
		}
	}
	layout(game.element.clientWidth, game.element.clientHeight);
	context.onDispose(
		observeLayout(
			game.element,
			(w, h) => ({ w, h }),
			({ w, h }) => layout(w, h),
		),
	);
	render();
	return { root, ui, region, warning };
}
