import type { SceneContext } from "@simpludify/web";
import { chapter, second, unlocked, completed, type Room } from "../chapter";
import { cleared, roomStars } from "../progress";
import type { ProgressStore } from "../storage";
import { $, click, shell, showStorage } from "./widgets";
import { createDiagram } from "./plan-view";
import { manageSaves } from "./slot-manager";
import { renderGoalButton, showGoals, starBand } from "./stars";

const dispatches = [
	"管制室より。2人の信号を受信。最初の区画から避難を開始してください。",
	"通路の照明が復旧。次の区画でゲートの制御盤を確認してください。",
	"制御盤に接続。中央区画から、もうひとつの信号を受信しました。",
	"中央区画が復旧。残る2区画のどちらかを救助すると、第1章クリアです。",
	"第1章クリア。管制は復旧しました。残る区画からも応答があります。",
	"全区画の避難を確認。管制室との通信が完全に復旧しました。",
];

const messages = [
	"対岸と通信がつながりました。向かいの通路の扉を開けてください。",
	"通路が開通。次の区画では足元の感圧板に注目。",
	"感圧板を発見。荷物を使えば、ふたりとも移動できます。",
	"連携を確認。残る2区画のどちらかを救助すると、第2章クリアです。",
	"第2章クリア。残る区画からも救助信号が届いています。",
	"全区画からの脱出を確認。ふたりの協力で救助が完了しました。",
];
const selection = new WeakMap<object, typeof chapter>();
export function createFacility(
	context: SceneContext,
	store: ProgressStore,
	navigate: (room: Room) => void,
	requestRender: () => void,
) {
	let area = chapter;
	const plot = createDiagram(context, enter);
	function enter(room: Room) {
		if (!unlocked(room, cleared(store.slot))) {
			const previous = area.rooms.find((r) =>
				room.requires.includes(r.stage.id),
			);
			$("hint").textContent =
				`先に「${previous?.stage.title}」を復旧してください。`;
			return;
		}
		navigate(room);
	}
	function render() {
		const slot = store.slot,
			done = cleared(slot),
			available = completed(done);
		area = available
			? (selection.get(slot) ??
				(second.rooms.some(
					(r) => done.has(r.stage.id) || slot.paused[r.stage.id],
				)
					? second
					: chapter))
			: chapter;
		const { rooms } = area,
			count = rooms.filter((r) => done.has(r.stage.id)).length;
		shell("facility", "B" + area.number, area.name, "");
		document.querySelector(".chapter")!.textContent =
			`第${area.number}章　${area.name}`;
		$("changeChapter").hidden = !available;
		$("changeChapter").textContent =
			area === chapter ? "第2章　お互いを助ける →" : "← 第1章　管制復旧";
		const caption =
			count === rooms.length
				? "全区画復旧"
				: completed(done, area)
					? "章クリア"
					: "復旧";
		$("phase").textContent = `${caption}  ${count} / ${rooms.length}`;
		$("hint").textContent = (area === chapter ? dispatches : messages)[count];
		$("slot").textContent = slot.name;
		renderGoalButton(slot, undefined, area);
		showStorage(store.warning);
		plot(area, done, new Set(Object.keys(slot.paused)));
		const list = $("levels"),
			strip = $("progress");
		list.replaceChildren();
		strip.replaceChildren();
		for (const room of rooms) {
			const { id, title } = room.stage,
				open = unlocked(room, done);
			const record = slot.best[id],
				paused = slot.paused[id];
			const badge = paused
				? paused.run
					? `再開 ${paused.run.step}手`
					: "計画あり"
				: record
					? `復旧 ${record.step}手`
					: open
						? "開始"
						: "未接続";
			const segment = document.createElement("span");
			segment.className = record ? "done" : open ? "available" : "";
			strip.append(segment);
			const button = document.createElement("button");
			button.disabled = !open;
			button.className = segment.className;
			button.setAttribute("aria-label", title);
			const status = document.createElement("small");
			status.id = "state-" + id;
			status.textContent = badge;
			if (record)
				status.insertAdjacentHTML("beforeend", starBand(roomStars(slot, room)));
			button.setAttribute("aria-describedby", status.id);
			const number = document.createElement("strong");
			number.textContent = title.slice(0, 2);
			button.append(number, title.split(" / ")[1], status);
			button.onclick = () => enter(room);
			list.append(button);
		}
		const note = document.createElement("p");
		note.textContent = "「施設図」で中断保存。クリア時は進行を自動保存します。";
		list.append(note);
	}
	click(
		"changeChapter",
		() => {
			selection.set(store.slot, area === chapter ? second : chapter);
			render();
			requestRender();
		},
		context.signal,
	);
	click("goals", () => showGoals(store.slot, undefined, area), context.signal);
	click(
		"home",
		() =>
			manageSaves(store, () => {
				render();
				requestRender();
			}),
		context.signal,
	);
	render();
}
