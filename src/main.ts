import { Game, fullscreenControl, type SceneContext } from "@simpludify/web";
import { createScreen } from "./ui/puzzle-screen";
import { createFacility } from "./ui/facility";
import { offerDraftRecovery } from "./ui/slot-manager";
import { $, btn, click, icon, setupUI, showStorage, warn } from "./ui/widgets";
import { setupPreferences, showHelp } from "./ui/help";
import { rooms, unlocked, type Room } from "./chapter";
import { cleared } from "./progress";
import { resume } from "./interruption";
import { ProgressStore } from "./storage";
import { createEffects } from "./audio/effects";
import "./style.css";
import "./ui/board.css";
import "./ui/controls.css";
import "./ui/dialogs.css";
import "./ui/stars.css";
import "./ui/responsive.css";

function errorText(error: unknown): string {
	return error instanceof AggregateError
		? error.errors.map(errorText).join("; ")
		: String(error);
}
setupUI();
const preferences = setupPreferences();
const surface = $("world");
export const game = new Game({
	parent: surface,
	resolution: { width: 640, height: 448 },
	maxDelta: 0.25,
	renderMode: "event-driven",
	tokens: { background: "#0b181f" },
});
const fullscreen = fullscreenControl(
	document.documentElement,
	(state, pending, failed) => {
		const b = btn("full");
		b.hidden = state === "unavailable";
		b.disabled = pending;
		b.innerHTML = icon(state === "fullscreen" ? "shrink" : "expand");
		b.title = state === "fullscreen" ? "全画面を解除" : "全画面";
		b.setAttribute("aria-label", b.title);
		if (failed) warn("全画面表示を利用できません。");
	},
);
click("full", () => void fullscreen.toggle());
game.logger.subscribe((entry) => {
	if (entry.level === "error")
		warn(
			`ゲームの起動または描画に失敗しました。${errorText(entry.cause ?? entry.message)}`,
		);
});

const store = await ProgressStore.open();
let selected = rooms[0];
let checkpoint: ReturnType<typeof resume> | undefined;
const app = $("app");
async function navigate(room?: Room, draftOnly = false) {
	if (app.inert) return;
	if (room) {
		if (!unlocked(room, cleared(store.slot))) return;
		const paused = store.slot.paused[room.stage.id];
		try {
			checkpoint = paused
				? resume(
						room.stage,
						draftOnly ? { ...paused, run: null, editing: null } : paused,
					)
				: undefined;
		} catch (error) {
			if (draftOnly) warn(errorText(error));
			else
				offerDraftRecovery(room.stage.title, () => void navigate(room, true));
			return;
		}
		selected = room;
	}
	app.inert = true;
	try {
		await store.flush();
		await game.changeScene(room ? "puzzle" : "facility");
		window.scrollTo(0, 0);
	} catch (error) {
		warn(`画面を切り替えられませんでした。${errorText(error)}`);
	} finally {
		app.inert = false;
		$("title").focus({ preventScroll: true });
	}
}
function bind(context: SceneContext) {
	showStorage(store.warning);
	const effects = createEffects(game, context);
	preferences.bind(effects, context.signal);
	return effects;
}
const requestRender = () => game.requestRender();
game.scene("facility", (context) => {
	game.element.setAttribute(
		"aria-label",
		"施設全体図。区画は一覧からも選べます。",
	);
	bind(context);
	click("help", () => showHelp(), context.signal);
	createFacility(context, store, navigate, requestRender);
});
game.scene("puzzle", (context) => {
	game.element.setAttribute(
		"aria-label",
		"盤面。矢印キーでマスを選択し、Enterで決定",
	);
	createScreen(
		context,
		game.element,
		requestRender,
		selected,
		store,
		navigate,
		bind(context),
		checkpoint,
	);
	checkpoint = undefined;
});
try {
	await game.run("facility");
} catch (error) {
	warn(`ゲームを開始できませんでした。${errorText(error)}`);
} finally {
	app.inert = false;
}
if (import.meta.hot)
	import.meta.hot.dispose(() => {
		fullscreen.dispose();
		game.dispose();
	});
