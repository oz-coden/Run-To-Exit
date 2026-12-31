import type { SceneContext } from "@simpludify/web";
import {
	chapter,
	availableChapters,
	unlocked,
	completed,
	type Room,
} from "../chapter";
import { cleared, roomStars } from "../progress";
import type { ProgressStore } from "../storage";
import { $, click, shell, showStorage } from "./widgets";
import { createDiagram } from "./plan-view";
import { manageSaves } from "./slot-manager";
import { renderGoalButton, showGoals, starBand } from "./stars";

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
			available = availableChapters(done);
		const selected = selection.get(slot);
		area =
			selected && available.includes(selected)
				? selected
				: ([...available]
						.reverse()
						.find((c) =>
							c.rooms.some(
								(r) => done.has(r.stage.id) || slot.paused[r.stage.id],
							),
						) ?? chapter);
		const next = available[(available.indexOf(area) + 1) % available.length];
		const change = $("changeChapter");
		change.hidden = available.length < 2;
		change.textContent =
			next.number > area.number
				? `第${next.number}章　${next.name} →`
				: `← 第${next.number}章　${next.name}`;
		change.onclick = () => {
			selection.set(slot, next);
			render();
			requestRender();
		};
		const { rooms } = area,
			count = rooms.filter((r) => done.has(r.stage.id)).length;
		shell("facility", "B" + area.number, area.name, "");
		document.querySelector(".chapter")!.textContent =
			`第${area.number}章　${area.name}`;
		const caption =
			count === rooms.length
				? "全区画復旧"
				: completed(done, area)
					? "章クリア"
					: "復旧";
		$("phase").textContent = `${caption}  ${count} / ${rooms.length}`;
		$("hint").textContent = area.messages[count];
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
