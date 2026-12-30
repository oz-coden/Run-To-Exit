import { chapter, chapterOf, unlocked, type Room } from "../chapter";
import {
	cleared,
	roomStars,
	countStars,
	type Slot,
	type Stars,
} from "../progress";
import { $, btn, icon, modal } from "./widgets";

function star(earned: boolean) {
	return `<span class="star${earned ? " earned" : ""}" aria-hidden="true">${icon("star")}</span>`;
}

export function starBand(stars: Stars) {
	return `<span class="starBand" role="img" aria-label="星3つのうち${stars.filter(Boolean).length}つ獲得">${stars.map(star).join("")}</span>`;
}

function exitSign() {
	return `<span class="goldExit">${icon("exit")} EXIT</span>`;
}

export function renderGoalButton(
	slot: Slot,
	room?: Room,
	area = room ? chapterOf(room) : chapter,
) {
	const { rooms } = area;
	const maximum = rooms.length * 3;
	const button = btn("goals");
	const stars = room && roomStars(slot, room);
	const total = stars ? stars.filter(Boolean).length : countStars(slot, rooms);
	const max = stars ? stars.length : maximum;
	button.setAttribute(
		"aria-label",
		`${room ? "区画" : `第${area.number}章`}の目標、星${max}個中${total}個獲得`,
	);
	button.innerHTML = stars
		? `${starBand(stars)}<span class="goalLabel">目標</span>`
		: `${total === maximum ? exitSign() : star(true)}<span>${total}/${max}</span> 目標`;
}

function checklist(room: Room, stars: Stars, before?: Stars) {
	const goals = ["全員脱出", `${room.target}手以内`, room.challenge];
	const items = goals.map((goal, i) => {
		const fresh = before && !before[i] && stars[i];
		const status = fresh ? "新規獲得" : stars[i] ? "獲得済み" : "未獲得";
		return `<li${fresh ? ' class="fresh"' : ""}>${star(stars[i])}<span>${goal}</span><small>${status}</small></li>`;
	});
	return `<ul class="checklist">${items.join("")}</ul>`;
}

export function showGoals(
	slot: Slot,
	room?: Room,
	area = room ? chapterOf(room) : chapter,
) {
	const { rooms } = area;
	const maximum = rooms.length * 3;
	const done = cleared(slot);
	const list = (room ? [room] : rooms).map((item) => {
		const { id, title } = item.stage;
		if (!unlocked(item, done))
			return `<p class="lockedGoal">区画 ${title.slice(0, 2)}　未接続</p>`;
		const best = slot.best[id];
		return `<section class="roomGoals"><h3>${title}${best ? `<small>ベスト ${best.step}手</small>` : ""}</h3>
			${checklist(item, roomStars(slot, item))}</section>`;
	});
	const total = countStars(slot, rooms);
	modal(
		room ? "区画の目標" : `第${area.number}章の星 ${total}/${maximum}`,
		`${total === maximum ? `<div class="allStars">${exitSign()} 全${maximum}個を獲得！</div>` : ""}
		<p>全員脱出で星を1つ獲得。残りの目標は別々の挑戦で達成できます。星の数は区画の解放に影響しません。</p>${list.join("")}`,
	);
}

export function renderRewards(slot: Slot, room: Room, before: Stars) {
	const { rooms } = chapterOf(room);
	const maximum = rooms.length * 3;
	const rewards = $("rewards");
	const stars = roomStars(slot, room);
	const all = countStars(slot, rooms) === maximum;
	const heading = all
		? `${exitSign()} 全${maximum}個を獲得！`
		: stars.every(Boolean)
			? "星を3つ獲得！"
			: "区画の目標";
	rewards.hidden = false;
	rewards.innerHTML = `<h3>${heading}</h3>${checklist(room, stars, before)}`;
	renderGoalButton(slot, room);
}
