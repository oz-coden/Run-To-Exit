import { Game } from "@simpludify/web";
import { createScreen } from "./ui/puzzle-screen";
import { createFacility } from "./ui/facility";
import { rooms, unlocked, type Room } from "./chapter";
import { cleared } from "./progress";
import { resume } from "./interruption";
import { ProgressStore } from "./storage";
import "./style.css";

function errorText(error: unknown): string {
	return error instanceof AggregateError
		? error.errors.map(errorText).join("; ")
		: String(error);
}
const surface = document.querySelector<HTMLElement>("#app")!;
export const game = new Game({
	parent: surface,
	resolution: { width: 640, height: 448 },
	maxDelta: 0.25,
	tokens: { background: "#0c1920" },
});
const store = await ProgressStore.open();
export let screen: ReturnType<typeof createScreen>;
export let facility: ReturnType<typeof createFacility>;
let selected = rooms[0];
let checkpoint: ReturnType<typeof resume> | undefined;
let navigating = false;
function report(problem: string) {
	if (facility && !facility.root.disposed) {
		facility.warning.visible = true;
		facility.warning.setText(problem);
	} else if (screen && !screen.root.disposed) {
		screen.runNote.visible = true;
		screen.runNote.setText(problem);
	}
}
game.logger.subscribe((entry) => {
	if (entry.level === "error")
		report(
			`ゲームの起動または描画に失敗しました：${errorText(entry.cause ?? entry.message)}`,
		);
});
async function navigate(room?: Room) {
	if (navigating) return;
	navigating = true;
	try {
		if (room) {
			if (!unlocked(room, cleared(store.slot))) return;
			const paused = store.slot.paused[room.stage.id];
			checkpoint = paused ? resume(room.stage, paused) : undefined;
			selected = room;
		}
		await store.flush();
		await game.changeScene(room ? "puzzle" : "facility");
	} catch (error) {
		report(`画面を切り替えられませんでした。${errorText(error)}`);
	} finally {
		navigating = false;
	}
}
game.scene("facility", (context) => {
	facility = createFacility(game, context, store, navigate);
});
game.scene("puzzle", (context) => {
	screen = createScreen(
		game,
		context,
		surface,
		selected,
		store,
		navigate,
		checkpoint,
	);
	checkpoint = undefined;
});
await game.run("facility");
if (import.meta.hot) import.meta.hot.dispose(() => game.dispose());
