import { Game } from "@simpludify/web";
import { createScreen } from "./ui/puzzle-screen";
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
	tokens: { background: "#101f2a" },
});
game.logger.subscribe((entry) => {
	if (entry.level === "error") {
		screen?.runNote.setText(
			`ゲームの起動または描画に失敗しました：${errorText(entry.cause ?? entry.message)}`,
		);
	}
});
export let screen: ReturnType<typeof createScreen>;
game.scene("puzzle", (context) => {
	screen = createScreen(game, context, surface);
});
await game.run("puzzle");
if (import.meta.hot) import.meta.hot.dispose(() => game.dispose());
