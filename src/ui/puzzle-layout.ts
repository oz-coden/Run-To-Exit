import {
	CanvasColumn,
	CanvasPanel,
	CanvasRow,
	fullscreenControl,
	observeLayout,
	type CanvasNode,
	type Game,
	type SceneContext,
} from "@simpludify/web";
import { layoutFor } from "../display";
import type { createMapPanel } from "./map-panel";
import type { createQuickPlan } from "./quick-plan";
import { button, colors, heading } from "./widgets";

const tabNames = [
	["map", "マップ"],
	["editor", "命令"],
	["logs", "ログ"],
	["help", "遊び方"],
] as const;
type Tab = (typeof tabNames)[number][0];

interface Panels {
	map: ReturnType<typeof createMapPanel>;
	quick: Pick<ReturnType<typeof createQuickPlan>, "header" | "panel">;
	editor: CanvasNode;
	logs: CanvasNode;
	help: CanvasNode;
	hasSwitches: boolean;
	initialTab: Tab;
	leaveRoom(): void;
}

export function createPuzzleLayout(
	game: Game,
	context: SceneContext,
	surface: HTMLElement,
	panels: Panels,
) {
	const { map, quick, editor, logs, help, hasSwitches, leaveRoom } = panels;
	let tab = panels.initialTab;
	let layout: ReturnType<typeof layoutFor> = "wide";
	const { titleRow, hint, stageTitle } = map;
	const { mapPanel, region, status, runNote } = map.nodes;
	const content = CanvasRow([mapPanel, editor, logs, help], {
		grow: 1,
		minHeight: 0,
		gap: 10,
	});
	const tabs = tabNames.map(([key, text]) =>
		button(text, () => setTab(key), {
			grow: 1,
			padding: 6,
			fontSize: 14,
			minWidth: 0,
		}),
	);
	function setTab(value: Tab): void {
		tab = value;
		responsive();
	}
	function responsive(): void {
		const wide = layout === "wide";
		const landscape = layout === "landscape" || layout === "landscapeEditor";
		const short = layout === "short";
		const stacked = !wide && !landscape;
		const alongside =
			wide || (layout === "landscapeEditor" && tab === "editor");
		const tight = landscape || short;
		const mini = layout === "portraitShort";
		const oneLine = tight || mini;
		root.setStyle({
			padding: wide ? 24 : oneLine ? 6 : 12,
			gap: wide ? 22 : oneLine ? 6 : 12,
		});
		content.setStyle({ gap: wide ? 24 : 8 });
		bar.setStyle({
			direction: stacked && !oneLine ? "column" : "row",
			gap: wide ? 20 : 6,
		});
		brand.setStyle({
			width: wide ? 0 : oneLine ? 62 : "100%",
			grow: wide ? 1 : 0,
			align: "center",
			gap: 8,
		});
		brandMark.visible = title.visible = !oneLine;
		status.visible = !oneLine;
		status.setStyle({ fontSize: 13 });
		fullscreen.setStyle({
			width: oneLine ? 46 : 64,
			padding: oneLine ? 2 : 6,
			fontSize: oneLine ? 12 : 14,
		});
		nav.setStyle({
			grow: wide || oneLine ? 1 : 0,
			width: wide || oneLine ? 0 : "100%",
			maxWidth: wide ? 510 : "100%",
		});
		tabs.forEach((node, i) => {
			const active = tabNames[i][0] === tab;
			node.setStyle({
				background: active ? colors.accent : 0x0c1920,
				color: active ? colors.text : colors.muted,
				fontSize: oneLine ? 12 : 14,
				padding: oneLine ? 1 : 5,
				radius: 8,
				width: 0,
			});
		});
		titleRow.visible = !tight;
		hint.visible = !tight;
		stageTitle.setStyle({ fontSize: wide ? 26 : 19 });
		hint.setStyle({ fontSize: wide ? 16 : 14 });
		map.stagePanel.setStyle({ gap: wide ? 12 : 7 });
		region.setStyle({ minHeight: short ? 90 : 0 });
		mapPanel.visible = tab === "map" || alongside;
		mapPanel.setStyle({
			direction: stacked ? "column" : "row",
			gap: tight ? 6 : wide ? 26 : 10,
			grow: 1,
			width: alongside && tab !== "map" ? 0 : "100%",
		});
		map.consolePanel.visible = tab === "map";
		map.controls.setStyle({ gap: wide ? 14 : 7 });
		map.consolePanel.setStyle({
			width: wide ? "36%" : landscape ? "46%" : "100%",
			minWidth: wide ? 320 : 0,
			maxWidth: wide ? 440 : "100%",
			height: wide
				? hasSwitches
					? 478
					: 416
				: short
					? "50%"
					: stacked
						? hasSwitches
							? 333
							: 282
						: "100%",
			gap: tight ? 5 : wide ? 16 : 8,
			padding: tight ? 4 : wide ? 20 : 8,
			radius: tight ? 8 : 14,
			shrink: 0,
		});
		quick.header.visible = wide;
		quick.panel.setStyle({ gap: wide ? 16 : 5 });
		map.seekRow.setStyle({ width: "100%" });
		map.nodes.speed.setStyle({ width: wide ? 78 : 62 });
		for (const key of [map.nodes.play, map.nodes.step])
			key.setStyle({ padding: tight ? 2 : 5, fontSize: tight ? 12 : 14 });
		editor.visible = tab === "editor";
		logs.visible = tab === "logs";
		help.visible = tab === "help";
		for (const panel of [editor, logs, help])
			panel.setStyle({
				width: alongside ? "43%" : "100%",
				grow: alongside ? 0 : 1,
				maxWidth: wide ? 500 : "100%",
				radius: 12,
			});
	}
	const fullscreen = button("全画面", () => void display.toggle(), {
		fontSize: 14,
		padding: 6,
		minWidth: 0,
	});
	const display = fullscreenControl(
		surface,
		(state, pending, failed) => {
			fullscreen.visible = state !== "unavailable";
			fullscreen.enabled = !pending;
			fullscreen.setText(state === "fullscreen" ? "解除" : "全画面");
			if (failed) {
				runNote.visible = true;
				runNote.setText("全画面の切り替えが許可されませんでした。");
			}
		},
		{ orientation: "landscape" },
	);
	context.onDispose(() => display.dispose());
	const brandMark = CanvasRow(
		[colors.mint, 0x3caa8e, 0x236e62].map((background, i) =>
			CanvasPanel([], { width: 5, height: 22 - i * 5, radius: 2, background }),
		),
		{ align: "center", gap: 3, shrink: 0 },
	);
	const title = heading("RUN TO EXIT", 1, {
		color: colors.mint,
		fontSize: 18,
		grow: 1,
	});
	const leave = button(
		{ text: "‹ 施設図", accessibleName: "施設図" },
		leaveRoom,
		{
			fontSize: 13,
			padding: 5,
			minWidth: 62,
			background: 0x172e39,
			color: colors.mint,
		},
	);
	const brand = CanvasRow([brandMark, title, status, leave], { shrink: 0 });
	const nav = CanvasRow([...tabs, fullscreen], { gap: 3, shrink: 0 });
	const bar = CanvasRow([brand, nav], { shrink: 0, align: "center" });
	const root = CanvasColumn([bar, content], {
		height: "100%",
		padding: 10,
		gap: 10,
	});

	const ui = context.canvasUI(root);
	game.bindViewport(ui, region);
	responsive();
	context.onDispose(
		observeLayout(game.element, layoutFor, (next) => {
			layout = next;
			responsive();
		}),
	);

	return { root, ui, tabs, fullscreen, setTab };
}
