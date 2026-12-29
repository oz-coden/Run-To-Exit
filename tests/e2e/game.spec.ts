import { readFileSync } from "node:fs";
import { test, expect, type Page } from "@playwright/test";
import type { CanvasNode } from "@simpludify/web";
import { PNG } from "pngjs";
import { rooms } from "../../src/chapter";
import { newBook } from "../../src/progress";
type Puzzle = typeof import("../../src/main");
declare global {
	interface Window {
		puzzle: Puzzle;
	}
}
test.afterEach(async ({}, info) => {
	for (const error of info.errors) console.error(error.message ?? error);
});
test.beforeEach(async ({ page }, info) => {
	if (info.project.metadata.renderer !== "canvas2d") return;
	await page.addInitScript(() => {
		Object.defineProperty(navigator, "gpu", { get: () => undefined });
		for (const proto of [
			HTMLCanvasElement.prototype,
			typeof OffscreenCanvas === "undefined"
				? undefined
				: OffscreenCanvas.prototype,
		]) {
			if (!proto) continue;
			const get = proto.getContext;
			proto.getContext = function (
				this: HTMLCanvasElement | OffscreenCanvas,
				kind: string,
				...args: unknown[]
			) {
				return kind.includes("webgl")
					? null
					: Reflect.apply(get, this, [kind, ...args]);
			} as typeof proto.getContext;
		}
	});
});
// The original interaction suite exercises room 03. Seed only its two
// prerequisites, leaving the room's world and all drafts untouched.
async function open(page: Page) {
	const book = newBook();
	for (const [i, { stage, solution }] of rooms.slice(0, 2).entries()) {
		book.slots[0].best[stage.id] = { plan: solution, step: [3, 7][i], seed: 0 };
	}
	await page.goto("./THIRD-PARTY-NOTICES.txt");
	await page.evaluate(
		(data) =>
			new Promise<void>((resolve, reject) => {
				const pending = indexedDB.open("run-to-exit", 1);
				pending.onupgradeneeded = () =>
					pending.result.createObjectStore("progress");
				pending.onerror = () => reject(pending.error);
				pending.onsuccess = () => {
					const tx = pending.result.transaction("progress", "readwrite");
					tx.objectStore("progress").put(data, "chapter");
					tx.oncomplete = () => {
						pending.result.close();
						resolve();
					};
					tx.onabort = () => reject(tx.error);
				};
			}),
		book,
	);
	await startChapter(page);
	await enter(page, 2);
}
async function startChapter(page: Page) {
	await page.clock.install({ time: new Date(0) });
	await page.clock.pauseAt(new Date(1000));
	await page.goto("./");
	await bindFacility(page);
}
async function bindFacility(page: Page) {
	await page.evaluate(async () => {
		const manifest = await (
			await fetch(new URL(".vite/manifest.json", document.baseURI))
		).json();
		window.puzzle = await import(
			new URL(manifest["src/main.ts"].file, document.baseURI).href
		);
	});
	await page.clock.runFor(32);
	await expect
		.poll(() => page.evaluate(() => window.puzzle.facility.root.bounds.width))
		.toBeGreaterThan(0);
}
async function enter(page: Page, index: number) {
	await activate(page, rooms[index].stage.title);
	await expect
		.poll(() =>
			page.evaluate(
				() => !!window.puzzle.screen && !window.puzzle.screen.root.disposed,
			),
		)
		.toBe(true);
	await page.clock.runFor(48);
	const title =
		(await text(page, "status")) === "続きの編集"
			? "続きの編集"
			: rooms[index].stage.title;
	await expect(
		page.getByRole("heading", { name: title, exact: true }),
	).toHaveCount(1);
}
async function bindScreen(page: Page) {
	await bindFacility(page);
	await enter(page, 2);
}
async function text(page: Page, name: keyof Puzzle["screen"]) {
	return page.evaluate(
		(name) => (window.puzzle.screen[name] as CanvasNode).text,
		name,
	);
}
async function activate(page: Page, name: string) {
	const point = await page.evaluate(async (name) => {
		const { game, facility, screen: puzzle } = window.puzzle;
		const screen = facility.root.disposed ? puzzle : facility;
		const find = (node: CanvasNode): CanvasNode | undefined =>
			node.accessibleName === name && node.interactive
				? node
				: node.children.map(find).find(Boolean);
		const node = find(screen.root);
		if (!node) throw Error(`Missing control: ${name}`);
		void game.viewport;
		if (screen.ui.focusedNode === node) screen.ui.focus();
		screen.ui.focus(node);
		void game.viewport;
		const b = node.bounds,
			r = game.element.getBoundingClientRect();
		if (!screen.ui.containsNode(node, b.x + b.width / 2, b.y + b.height / 2))
			throw Error(`Canvas control center is clipped: ${name}`);
		return {
			x: r.x + (b.x + b.width / 2) * screen.ui.scale,
			y: r.y + (b.y + b.height / 2) * screen.ui.scale,
		};
	}, name);
	// Native semantic mirrors have no pointer ownership; activate the actual Canvas hit box.
	if (test.info().project.use.hasTouch)
		await page.touchscreen.tap(point.x, point.y);
	else await page.mouse.click(point.x, point.y);
	await page.clock.runFor(32);
}
async function tab(page: Page, name: string) {
	await page.getByRole("button", { name, exact: true }).press("Enter");
	await page.clock.runFor(32);
}
async function assertTabPaint(page: Page, name: string) {
	// A semantic mirror can remain usable while a recycled GPU cache paints blank.
	const point = await page.evaluate((name) => {
		const { game, screen } = window.puzzle;
		const node = screen.tabs.find((node) => node.text === name);
		if (!node) throw Error("Missing tab paint target");
		const bounds = game.element.getBoundingClientRect();
		return {
			x: Math.round(bounds.x + (node.bounds.x + 8) * screen.ui.scale),
			y: Math.round(bounds.y + (node.bounds.y + 8) * screen.ui.scale),
			width: 1,
			height: 1,
		};
	}, name);
	// Browser capture reads the composited result; Canvas drawImage/getImageData
	// forces a very expensive GPU readback on some software-WebGL runtimes.
	const pixel = PNG.sync.read(await page.screenshot({ clip: point, scale: "css" })).data;
	expect(pixel[3]).toBe(255);
	for (const [channel, expected] of [0x41, 0x6c, 0x76].entries())
		expect(Math.abs(pixel[channel] - expected)).toBeLessThanOrEqual(22);
}
async function focusText(page: Page, name: string) {
	await page.evaluate(async (name) => {
		const { screen,facility, game } = window.puzzle;
    const s=facility.root.disposed?screen:facility;
		const walk = (n: CanvasNode): CanvasNode | undefined =>
			n.accessibleName === name && n.interactive ? n : n.children.map(walk).find(Boolean);
		const n = walk(s.root);
		if (!n) throw Error(name);
		void game.viewport;
		if (s.ui.focusedNode === n) s.ui.focus();
		s.ui.focus(n);
		void game.viewport;
	}, name);
}
async function select(page: Page, name: string, label: string) {
	await focusText(page, name);
	await page
		.getByRole("combobox", { name, exact: true })
		.selectOption({ label });
	await page.clock.runFor(32);
}
async function add(
	page: Page,
	kind: string,
	fields: Record<string, string> = {},
) {
	await tab(page, "命令");
	await select(page, "追加する命令", kind);
	for (const [name, value] of Object.entries(fields)) {
		const combo = page.getByRole("combobox", { name, exact: true });
		if (await combo.count()) {
			await focusText(page, name);
			await combo.selectOption({ label: value });
		} else {
			await focusText(page, name);
			await page.getByRole("textbox", { name, exact: true }).fill(value);
		}
	}
	await activate(page, "＋ 命令を追加");
}
async function hint(page: Page, conflict = false) {
	await tab(page, "遊び方");
	await activate(page, conflict ? "衝突例をセット" : "攻略例をセット");
}
async function transport(page: Page, name: string) {
	await tab(page, "マップ");
	await activate(page, name);
}
async function solve(page: Page) {
	await add(page, "設備を操作", { スイッチ: "S1 · (2, 2)" });
	await add(page, "座標まで自動移動", { "X 座標": "8", "Y 座標": "3" });
	await activate(page, "B ベニ");
	await add(page, "設備を操作", { スイッチ: "S2 · (2, 6)" });
	await add(page, "方向へ移動", { 方向: "→ 右", マス数: "2" });
	await add(page, "方向へ移動", { 方向: "↑ 上", マス数: "2" });
	await add(page, "座標まで自動移動", { "X 座標": "8", "Y 座標": "3" });
}
test("builds a plan through Canvas/native input and clears the original stage", async ({
	page,
}) => {
	const errors: string[] = [];
	page.on("pageerror", (e) => errors.push(e.message));
	await open(page);
	await solve(page);
	await tab(page, "マップ");
	await select(page, "再生速度", "4×");
	await activate(page, "▶ 再生開始");
	await page.clock.runFor(2500);
	await expect
		.poll(() => text(page, "outcome"), { timeout: 20000 })
		.toContain("全員、無事に脱出");
	expect(await text(page, "runNote")).toContain("Step 9");
	expect(await text(page, "positions")).toContain("A 脱出済み · B 脱出済み");
	await tab(page, "ログ");
	await expect
		.poll(() =>
			page.evaluate(() =>
				window.puzzle.screen.logItems.children.map((n) => n.text).join("\n"),
			),
		)
		.toContain("Step 2 から開放");
	expect(errors).toEqual([]);
});

test("guides a cleared run back to editing and identifies the person already out", async ({
	page,
}) => {
	await open(page);
	await hint(page);
	await tab(page, "マップ");
	for (let step = 0; step < 9; step++) await activate(page, "1手進む");
	expect(await text(page, "status")).toBe("全員脱出！");
	expect.soft(await text(page, "runNote")).toContain("1つ戻す");
	expect.soft(await text(page, "runNote")).not.toContain("ここから編集");

	await activate(page, "1つ戻す");
	expect(await text(page, "runNote")).toContain("ここから編集");
	await activate(page, "ここから編集");
	expect(await text(page, "draftBadge")).toMatch(/^B\s+\//);
	await tab(page, "マップ");
	await expect(
		page.locator(".s-canvas-label").filter({ hasText: /^● A\s+脱出済み$/ }),
	).toHaveCount(1);
});

test("paints after editor-map-log cache target reuse", async ({ page }, info) => {
	// Software GPU readback has a separate budget from the interaction suite.
	test.setTimeout(180000);
	await open(page);
	await add(page, "方向へ移動", { 方向: "→ 右", マス数: "2" });
	await tab(page, "マップ");
	await tab(page, "ログ");
	await assertTabPaint(page, "ログ");
	await page.screenshot({ path: `test-results/canvas-${info.project.name}.png` });
});
test("pauses, single-steps and keeps edits separate from the running snapshot", async ({
	page,
}) => {
	await open(page);
	await hint(page);
	await tab(page, "マップ");
	await select(page, "再生速度", "0.5×");
	await activate(page, "▶ 再生開始");
	await page.clock.runFor(1400);
	await expect.poll(() => text(page, "runNote")).toMatch(/Step [1-9]/);
	await activate(page, "Ⅱ 一時停止");
	const note = await text(page, "runNote");
	await page.waitForTimeout(250);
	expect(await text(page, "runNote")).toBe(note);
	await activate(page, "1手進む");
	expect(await text(page, "status")).toBe("一時停止");
	await add(page, "ステップ数で待機", { 待機するステップ数: "2" });
	expect(await text(page, "draftBadge")).toContain("次回用の変更あり");
	await activate(page, "現在実行中の計画を表示");
	expect(
		await page.evaluate(() =>
			window.puzzle.screen.snapshot.children.map((n) => n.text).join("\n"),
		),
	).not.toContain("2 ステップ待機");
	await transport(page, "↻ 再実行");
	await activate(page, "Ⅱ 一時停止");
	expect(
		await page.evaluate(() =>
			window.puzzle.screen.snapshot.children.map((n) => n.text).join("\n"),
		),
	).toContain("2 ステップ待機");
});
test("Conflict rolls back both people and log selection highlights the command", async ({
	page,
}) => {
	await open(page);
	await hint(page, true);
	await transport(page, "1手進む");
	expect(await text(page, "status")).toContain("Conflict");
	expect(await text(page, "outcome")).toContain("Step 1：same-cell");
	expect(await text(page, "outcome")).toContain("最後に確定した Step 0");
	expect(await text(page, "positions")).toBe("A (2, 3) · B (2, 5)");
	await expect(
		page.getByRole("button", { name: "▶ 再開", exact: true }),
	).toBeDisabled();
	await tab(page, "ログ");
	const event = await page.evaluate(
		() =>
			window.puzzle.screen.logItems.children.filter((n) => n.interactive).at(-1)
				?.text,
	);
	expect(event).toBeTruthy();
	await activate(page, event!);
	expect(
		await page.evaluate(
			() => window.puzzle.screen.commands.children[0].style.background,
		),
	).toBe(0x685237);
});
test("reorders/deletes, validates integers and supports every condition", async ({
	page,
}) => {
	await open(page);
	await add(page, "ステップ数で待機", { 待機するステップ数: "2" });
	await add(page, "方向へ移動", { 方向: "→ 右", マス数: "1" });
	await activate(page, "命令 2 を上へ移動");
	await expect
		.poll(() =>
			page.evaluate(
				() => window.puzzle.screen.commands.children[0].children[0].text,
			),
		)
		.toContain("右へ");
	await activate(page, "命令 1 を削除");
	for (const condition of [
		"ゲートが開く",
		"ゲートが閉じる",
		"もう1人が脱出する",
		"もう1人が指定座標に来る",
	])
		await add(page, "条件が成立するまで待機", {
			待つ条件: condition,
			...(condition.includes("指定座標")
				? { "待機対象 X": "4", "待機対象 Y": "3" }
				: {}),
		});
	const count = await page.evaluate(
		() => window.puzzle.screen.commands.children.length,
	);
	for (const value of ["0", "", "1.5", "日本語"]) {
		await add(page, "方向へ移動", { マス数: value });
		expect(await text(page, "error")).toContain("整数");
		expect(
			await page.evaluate(() => window.puzzle.screen.commands.children.length),
		).toBe(count);
	}
});
test("pointer projection picks switches and HUD taps never select a world cell", async ({
	page,
}) => {
	await open(page);
	const point = await page.evaluate(() => {
		const { game } = window.puzzle;
		const p = game.worldToScreen({
			space: "world",
			x: 56 + 2.5 * 48,
			y: 32 + 6.5 * 48,
		});
		const r = game.element.getBoundingClientRect();
		return { x: r.x + p.x, y: r.y + p.y };
	});
	if (test.info().project.use.hasTouch)
		await page.touchscreen.tap(point.x, point.y);
	else await page.mouse.click(point.x, point.y);
	await page.clock.runFor(32);
	expect(await text(page, "target")).toBe("対象 (2, 6)");
	await tab(page, "命令");
	await activate(page, "B ベニ");
	await activate(page, "＋ 命令を追加");
	expect(
		await page.evaluate(
			() => window.puzzle.screen.commands.children[0].children[0].text,
		),
	).toContain("S2");
	expect(await text(page, "target")).toBe("対象 (2, 6)");
});
test("keyboard map targeting stays isolated from editing and command focus survives updates", async ({
	page,
}) => {
	await open(page);
	const host = page.locator(".simpludify");
	await host.focus();
	await host.press("ArrowLeft");
	await page.clock.runFor(32);
	expect(await text(page, "target")).toBe("対象 (7, 3)");
	await tab(page, "命令");
	await focusText(page, "X 座標");
	await page
		.getByRole("textbox", { name: "X 座標", exact: true })
		.press("ArrowDown");
	expect(await text(page, "target")).toBe("対象 (7, 3)");
	await add(page, "ステップ数で待機", { 待機するステップ数: "10" });
	await add(page, "方向へ移動", { 方向: "→ 右" });
	await focusText(page, "命令 2 を上へ移動");
	await page.keyboard.press("Enter");
	await page.clock.runFor(64);
	await expect
		.poll(() => page.evaluate(() => window.puzzle.screen.ui.focusedNode?.accessibleName))
		.toContain("命令 1");
	await page.keyboard.press("Tab");
	await page.keyboard.press("Space");
	expect(await text(page, "status")).toBe("計画中");
});
test("all 50 commands remain reachable and event pages bound the displayed history", async ({
	page,
}) => {
	test.setTimeout(180000);
	await open(page);
	await add(page, "ステップ数で待機", { 待機するステップ数: "100" });
	for (let i = 1; i < 50; i++) await activate(page, "＋ 命令を追加");
	await activate(page, "＋ 命令を追加");
	expect(await text(page, "error")).toContain("50命令");
	await activate(page, "命令 50 を削除");
	await expect
		.poll(() =>
			page.evaluate(() => window.puzzle.screen.commands.children.length),
		)
		.toBe(49);
    await transport(page, "1手進む");
    // Generate a long history through the public UI command; do not inject a plan/world snapshot.
    await page.evaluate(() => { for (let i = 0; i < 90; i++) window.puzzle.screen.step.activate(); });
    await page.clock.runFor(64);
	await tab(page, "ログ");
	await select(page, "ログ表示", "すべて");
	expect(
		await page.evaluate(() => window.puzzle.screen.logItems.children.length),
	).toBeLessThanOrEqual(80);
	await expect(
		page.getByRole("button", { name: "次の80件", exact: true }),
	).toBeEnabled();
	await activate(page, "次の80件");
	expect(await text(page, "logRange")).toContain("81〜");
});
test("scene recreation disposes old UI and releases native input and projection", async ({
	page,
}) => {
	test.setTimeout(180000);
	await open(page);
	await tab(page, "命令");
	await add(page, "方向へ移動");
	const result = await page.evaluate(async () => {
		const { game, screen: old } = window.puzzle;
		await game.changeScene("puzzle");
		return {
			oldDisposed: old.ui.disposed,
			rootDisposed: old.root.disposed,
			nodes: old.ui.diagnostics.nodes,
			newRoot: window.puzzle.screen.root !== old.root,
			step: window.puzzle.screen.runNote.text,
		};
	});
	expect(result).toMatchObject({
		oldDisposed: true,
		rootDisposed: true,
		nodes: 0,
		newRoot: true,
	});
	expect(result.step).toContain("Step 0");
	await expect(page.locator(".s-canvas-accessibility")).toHaveCount(1);
	await page.evaluate(() => {
		window.puzzle.game.dispose();
		window.puzzle.game.dispose();
	});
	await expect(page.locator(".simpludify")).toHaveCount(0);
});
test("production subpath, registry inventory and 320/390 layouts stay healthy", async ({
	page,
	request,
}) => {
	const errors: string[] = [];
	page.on("pageerror", (e) => errors.push(e.message));
	await open(page);
	await page.reload();
	await bindScreen(page);
	const inventory = await (await request.get("dependencies.json")).json();
	const { packages } = JSON.parse(readFileSync("package-lock.json", "utf8")) as {
		packages: Record<string, { version: string; integrity: string }>;
	};
	const sdk = Object.keys(packages).filter((path) =>
		path.includes("node_modules/@simpludify/"),
	);
	expect(sdk).toEqual(expect.arrayContaining([
		"node_modules/@simpludify/core",
		"node_modules/@simpludify/grid",
		"node_modules/@simpludify/runtime",
		"node_modules/@simpludify/web",
	]));
	for (const path of sdk) {
		expect(path).toMatch(/^node_modules\/@simpludify\/[^/]+$/);
		const name = path.slice("node_modules/".length);
		const { version, integrity } = packages[path];
		expect(inventory.find((p: { name: string }) => p.name === name)).toMatchObject({
			version,
			integrity,
			license: "MIT",
		});
	}
	expect(await (await request.get("THIRD-PARTY-NOTICES.txt")).text()).toContain(
		"Vlad Shilov",
	);
	for (const width of [900, 390, 320]) {
		await page.setViewportSize({ width, height: 844 });
		await waitForSurface(page, width, 844);
		await tab(page, "マップ");
		const layout = await page.evaluate(() => {
			const { game, screen } = window.puzzle;
			return {
				mapWidth: game.viewport.width,
				editorVisible: screen.editor.visible,
				quickVisible: screen.quickPanel.visible,
				noOverflow: document.documentElement.scrollWidth <= innerWidth,
			};
		});
		expect(layout.mapWidth, `map width at ${width}px`).toBeGreaterThan(150);
		expect(layout.editorVisible, `detailed editor at ${width}px`).toBe(false);
		expect(layout.quickVisible, `quick plan at ${width}px`).toBe(true);
		expect(layout.noOverflow, `horizontal overflow at ${width}px`).toBe(true);
		await tab(page, "遊び方");
		await activate(page, "攻略例をセット");
	}
	expect(errors).toEqual([]);
});

test("label semantics expose stage help, errors and status", async ({
	page,
}) => {
	await open(page);
	const labels = page.locator(".s-canvas-label");
	await expect(labels.filter({ hasText: "RUN TO EXIT" })).toHaveCount(1);
	await expect(page.getByRole("heading", { name: "RUN TO EXIT", level: 1 })).toHaveCount(1);
	await expect(page.getByRole("status").filter({ hasText: "計画中" })).toHaveAttribute("aria-live", "polite");
	await tab(page, "遊び方");
	await expect(labels.filter({ hasText: "はじめての脱出計画" })).toHaveCount(1);
	await expect(page.getByRole("heading", { name: "はじめての脱出計画", level: 2 })).toHaveCount(1);
	await add(page, "方向へ移動", { マス数: "日本語" });
	await expect(page.getByRole("textbox", { name: "マス数", exact: true })).toHaveAttribute("inputmode", "numeric");
	await expect(
		labels.filter({ hasText: "整数を入力してください" }),
	).toHaveCount(1);
	await expect(page.getByRole("alert")).toContainText("整数を入力してください");
});

// The Playwright clock is paused, but ResizeObserver runs on the browser's
// rendering clock. Wait for the real surface before advancing simulation time.
async function waitForSurface(page: Page, width: number, height: number) {
	await page.evaluate(({ width, height }) => new Promise<void>((resolve) => {
		const surface = window.puzzle.game.element;
		const observer = new ResizeObserver(() => {
			if (surface.clientWidth !== width || surface.clientHeight !== height) return;
			observer.disconnect();
			resolve();
		});
		observer.observe(surface);
	}), { width, height });
	await page.clock.runFor(64);
	expect(await page.evaluate(() => {
		const { width, height } = window.puzzle.screen.root.bounds;
		return [width, height];
	})).toEqual([width, height]);
}

test("landscape preserves the plan, step, controls and tile projection across rotation", async ({ page }) => {
	await open(page);
	await hint(page);
	await transport(page, "1手進む");
	const note = await text(page, "runNote");
	expect(note).toContain("Step 1");
	const initial = page.viewportSize()!;
	for (const [width, height] of [
		[519, 295], [469, 320], [480, 320], [844, 295], [844, 390],
		[640, 320], [915, 412], [844, 540], [390, 844],
		[initial.width, initial.height],
	]) {
		await page.setViewportSize({ width, height });
		await waitForSurface(page, width, height);
		const layout = await page.evaluate(() => {
			const { game, screen } = window.puzzle;
			const view = game.viewport;
			const controls = [screen.play, screen.step, screen.restart, screen.speed];
			return {
				map: view.height,
				reachable: controls.every((node) => {
					const { x, y, width, height } = node.bounds;
					return x >= 0 && y >= 0 && x + width <= innerWidth + 1 &&
						y + height <= innerHeight + 1 &&
						screen.ui.containsNode(node, x + width / 2, y + height / 2);
				}),
				tile: game.worldToScreen({ space: "world", x: 56 + 2.5 * 48, y: 32 + 6.5 * 48 }),
			};
		});
		expect(layout.reachable, `controls at ${width}x${height}`).toBe(true);
		if (height <= 540) {
			expect(layout.map).toBeGreaterThanOrEqual(width < 470 ? 90 : height - 110);
		}
		expect(await text(page, "runNote")).toEqual(note);
		if (width === 844 && height === 390) {
			if (test.info().project.use.hasTouch)
				await page.touchscreen.tap(layout.tile.x, layout.tile.y);
			else await page.mouse.click(layout.tile.x, layout.tile.y);
			await page.clock.runFor(32);
			expect(await text(page, "target")).toBe("対象 (2, 6)");
		}
	}
	await activate(page, "1手進む");
	expect(await text(page, "runNote")).toContain("Step 2");
	expect(await text(page, "positions")).toContain("A (3, 3)");
});

test("fullscreen follows browser exit and stays usable after a rejected request", async ({ page }) => {
	test.setTimeout(180000);
	await open(page);
	test.skip(!await page.evaluate(() => document.fullscreenEnabled), "Fullscreen unavailable");
	// Resizing a software WebGL surface can stall even a single browser
	// round trip. A changed label alone does not mean the next tap is safe.
	const settled = () => expect.poll(
		() => page.evaluate(() => {
			const button = window.puzzle.screen.fullscreen;
			return {
				target: document.fullscreenElement?.id ?? null,
				label: button.text,
				enabled: button.enabled,
			};
		}),
		{ timeout: 20000 },
	);
	await activate(page, "全画面");
	await settled().toEqual({ target: "app", label: "解除", enabled: true });
	await page.evaluate(() => document.exitFullscreen());
	await settled().toEqual({ target: null, label: "全画面", enabled: true });
	await page.evaluate(() => {
		document.querySelector<HTMLElement>("#app")!.requestFullscreen = () =>
			Promise.reject(new TypeError("permission denied"));
	});
	await activate(page, "全画面");
	await expect.poll(() => text(page, "runNote")).toContain("許可されませんでした");
	await activate(page, "1手進む");
	expect(await text(page, "runNote")).toContain("Step 1");
});

test("saved drafts, invalid loads and rewind leave execution isolated", async ({ page }) => {
	await open(page);
	await hint(page);
	await tab(page, "命令");
	await activate(page, "計画を保存");
	expect(await text(page, "saveStatus")).toContain("保存しました");
	await hint(page, true);
	await transport(page, "1手進む");
	expect(await text(page, "status")).toContain("Conflict");
	await tab(page, "命令");
	await activate(page, "計画を読込");
	expect(await text(page, "saveStatus")).toContain("復元しました");
	expect(await text(page, "draftBadge")).toContain("2命令");
	expect(await text(page, "status")).toContain("Conflict");
	await page.evaluate(() => localStorage.setItem("run-to-exit.draft", "{}"));
	await activate(page, "計画を読込");
	expect(await text(page, "saveStatus")).toContain("そのまま");
	expect(await text(page, "draftBadge")).toContain("2命令");
	await transport(page, "1つ戻す");
	expect(await text(page, "status")).toBe("一時停止");
	await transport(page, "↻ 再実行");
	await page.clock.runFor(740);
	await activate(page, "1つ戻す");
	expect(await text(page, "runNote")).toContain("Step 0");
	expect(await text(page, "status")).toBe("一時停止");
	await activate(page, "1手進む");
	expect(await text(page, "gate")).toContain("開放");
});

test("keeps the failed step when the same direction is chosen again", async ({ page }) => {
	await open(page);
	await hint(page, true);
	// The detailed editor deliberately creates two separate one-step commands.
	await add(page, "方向へ移動", { 方向: "↓ 下" });
	expect(await text(page, "draftBadge")).toContain("2命令");
	await transport(page, "1手進む");
	const conflict = await text(page, "outcome");
	expect(conflict).toContain("same-cell");
	await activate(page, "ここから編集");
	await activate(page, "A、ステップ1、下へ1歩");
	await activate(page, "下へ1歩");
	await activate(page, "変更を反映");
	expect(await text(page, "draftBadge")).toContain("2命令");
	expect(await text(page, "status")).toContain("Conflict");
	expect(await text(page, "outcome")).toBe(conflict);
});

test("repairs a simultaneous collision without losing a separate restart draft", async ({
	page,
}) => {
	await open(page);
	await hint(page, true);
	await transport(page, "1手進む");
	await add(page, "ステップ数で待機", { 待機するステップ数: "3" });
	await transport(page, "ここから編集");
	expect(await text(page, "draftBadge")).toContain("1命令");
	await activate(page, "A、ステップ1、下へ1歩");
	await activate(page, "右へ1歩");
	await activate(page, "取り消す");
	expect(await text(page, "status")).toContain("Conflict");
	await activate(page, "ここから編集");
	await activate(page, "A、ステップ1、下へ1歩");
	await activate(page, "右へ1歩");
	await activate(page, "変更を反映");
	expect(await text(page, "status")).toBe("一時停止");
	expect(await text(page, "draftBadge")).toContain("2命令");
	expect(await text(page, "positions")).toBe("A (2, 3) · B (2, 5)");
	await activate(page, "1手進む");
	expect(await text(page, "positions")).toBe("A (3, 3) · B (2, 4)");
});

test("seeks to a chosen step and revises only the remaining motion across rotation", async ({
	page,
}) => {
	await open(page);
	await add(page, "方向へ移動", { 方向: "→ 右", マス数: "2" });
	await transport(page, "1手進む");
	await activate(page, "1手進む");
	await focusText(page, "戻り先のステップ");
	const target = page.getByRole("textbox", {
		name: "戻り先のステップ",
		exact: true,
	});
	await target.fill("3");
	await activate(page, "まで戻す");
	expect(await text(page, "now")).toBe("Step 2");
	await focusText(page, "戻り先のステップ");
	await target.fill("1");
	await activate(page, "まで戻す");
	expect(await text(page, "now")).toBe("Step 1");
	expect(await text(page, "positions")).toContain("A (3, 3)");
	await activate(page, "ここから編集");
	await page.setViewportSize({ width: 844, height: 390 });
	await waitForSurface(page, 844, 390);
	expect(
		await page.evaluate(() => {
			const { game, screen: s } = window.puzzle;
			return (
				s.mapPanel.visible &&
				s.editor.visible &&
				game.viewport.width > 200 &&
				s.region.bounds.x + s.region.bounds.width <= s.editor.bounds.x
			);
		}),
	).toBe(true);
	await activate(page, "A、ステップ2、右へ1歩");
	await activate(page, "上へ1歩");
	await activate(page, "変更を反映");
	expect(await text(page, "now")).toBe("Step 1");
	await activate(page, "1手進む");
	expect(await text(page, "positions")).toContain("A (3, 2)");
	await activate(page, "1つ戻す");
	await activate(page, "1つ戻す");
	await activate(page, "1手進む");
	expect(await text(page, "positions")).toContain("A (3, 3)");
});

test("synthesizes a cue through Web Audio and remembers mute across reloads", async ({
	page,
}) => {
	await page.addInitScript(() => {
		const start = AudioBufferSourceNode.prototype.start;
		AudioBufferSourceNode.prototype.start = function (...args) {
			if (this.buffer?.duration) {
				document.documentElement.dataset.cue = String(this.buffer.duration);
				document.documentElement.dataset.rate = String(this.buffer.sampleRate);
			}
			return start.apply(this, args);
		};
	});
	await open(page);
	await tab(page, "命令");
	await activate(page, "待機");
	await expect
		.poll(() =>
			page.evaluate(() => Number(document.documentElement.dataset.cue)),
		)
		.toBeGreaterThan(0);
	expect(await page.evaluate(() => document.documentElement.dataset.rate)).toBe("32000");
	await tab(page, "遊び方");
	await select(page, "効果音の音量", "消音");
	expect(
		await page.evaluate(() => window.puzzle.game.audio.group("effects").volume),
	).toBe(0);
	await page.reload();
	await bindScreen(page);
	await tab(page, "遊び方");
	await expect(
		page.getByRole("combobox", { name: "効果音の音量" }),
	).toHaveValue("0");
	await tab(page, "命令");
	await activate(page, "待機");
	expect(await text(page, "draftBadge")).toContain("1命令");
	expect(
		await page.evaluate(() => document.documentElement.dataset.cue),
	).toBeUndefined();
});

test("names each action by actor and absolute step, including repeated moves", async ({ page }) => {
	await open(page);
	await tab(page, "命令");
	await activate(page, "右へ1歩");
	await activate(page, "右へ1歩");
	const slot = "A、ステップ2、右へ1歩";
	await focusText(page, slot);
	const action = (name: string) => page.getByRole("button", { name, exact: true });
	await expect(action(slot)).toHaveText("→");
	await activate(page, slot);
	await expect(action(`${slot}、選択中`)).toBeFocused();
	await activate(page, "下へ1歩");
	await focusText(page, "A、ステップ2、下へ1歩");
	await expect(action("A、ステップ1、右へ1歩")).toHaveText("→");
	await expect(action("A、ステップ2、下へ1歩")).toHaveText("↓");
	await tab(page, "遊び方");
	await expect(action("A、ステップ2、下へ1歩")).toHaveCount(0);
});

async function returnHome(page: Page, fromClear = false) {
	await activate(page, fromClear ? "施設図に戻る" : "施設図");
	await expect
		.poll(() => page.evaluate(() => !window.puzzle.facility.root.disposed))
		.toBe(true);
	await page.clock.runFor(48);
	await expect(page.getByRole("button", { name: "セーブ管理" })).toHaveCount(1);
}

test("restores all five sectors from a fresh profile, including the optional branch", async ({
	page,
}) => {
	test.setTimeout(180000);
	const errors: string[] = [];
	page.on("pageerror", (e) => errors.push(e.message));
	await startChapter(page);
	const roomButton = (i: number) =>
		page.getByRole("button", { name: rooms[i].stage.title, exact: true });
	await expect(roomButton(0)).toBeEnabled();
	await expect(roomButton(1)).toBeDisabled();
	const visit = [0, 1, 2, 4, 3];
	for (const i of visit) {
		if (i === 0 || i > 2) await enter(page, i);
		if (i === 0 || i === 3) {
			await tab(page, "命令");
			await expect(
				page
					.getByRole("combobox", { name: "追加する命令" })
					.locator("option", { hasText: "設備を操作" }),
			).toHaveCount(0);
		}
		await hint(page);
		await tab(page, "マップ");
		const steps = [3, 7, 9, 5, 10][i];
		await page.evaluate((n) => {
			for (let j = 0; j < n; j++) window.puzzle.screen.step.activate();
		}, steps);
		await page.clock.runFor(48);
		expect(await text(page, "status")).toBe("全員脱出！");
		expect(await text(page, "now")).toBe("Step " + steps);
		if (i < 2) {
			await activate(page, "次の区画へ");
			await expect
				.poll(() => page.evaluate(() => window.puzzle.screen.now.text))
				.toBe("Step 0");
			await page.clock.runFor(48);
			await expect(
				page.getByRole("heading", {
					name: rooms[i + 1].stage.title,
					exact: true,
				}),
			).toHaveCount(1);
		} else {
			await returnHome(page, true);
			await expect(roomButton(3)).toBeEnabled();
			await expect(roomButton(4)).toBeEnabled();
			if (i === 4)
				await expect(page.getByRole("status")).toContainText("章クリア");
		}
	}
	await page.reload();
	await bindFacility(page);
	await expect(page.getByRole("status")).toContainText("全区画復旧");
	await enter(page, 2);
	await tab(page, "遊び方");
	await activate(page, "自己ベストをセット");
	expect(await text(page, "draftBadge")).toContain("2命令");
	expect(errors).toEqual([]);
});
test("resumes an unfinished edit, its conflict, and an independent restart draft after reload", async ({
	page,
}) => {
	test.setTimeout(180000);
	await startChapter(page);
	await enter(page, 0);
	await hint(page, true);
	await transport(page, "1手進む");
	await activate(page, "1手進む");
	expect(await text(page, "status")).toContain("Conflict");
	await tab(page, "命令");
	await activate(page, "待機");
	await transport(page, "ここから編集");
	await activate(page, "B、ステップ2、左へ1歩");
	await activate(page, "前に待機");
	await returnHome(page);
	await page.reload();
	await bindFacility(page);
	await enter(page, 0);
	expect(await text(page, "status")).toContain("続きの編集");
	expect(await text(page, "draftBadge")).toMatch(/^B\s+\/\s+2命令/);
	await activate(page, "変更を反映");
	expect(await text(page, "now")).toBe("Step 1");
	expect(await text(page, "draftBadge")).toContain("次回用の変更あり");
	await activate(page, "1手進む");
	await activate(page, "1手進む");
	expect(await text(page, "status")).toBe("全員脱出！");
	await activate(page, "1つ戻す");
	expect(await text(page, "now")).toBe("Step 2");
	await returnHome(page);
	await enter(page, 0);
	expect(await text(page, "now")).toBe("Step 2");
	await activate(page, "1つ戻す");
	expect(await text(page, "now")).toBe("Step 1");
});
test("switches, renames, duplicates and safely removes save slots", async ({
	page,
}) => {
	await startChapter(page);
	await enter(page, 0);
	await tab(page, "命令");
	await activate(page, "右へ1歩");
	await returnHome(page);
	await activate(page, "セーブ管理");
	await focusText(page, "セーブ名");
	await page.getByRole("textbox", { name: "セーブ名" }).fill("検証用");
	await activate(page, "名前を変更");
	await activate(page, "複製");
	const selector = page.getByRole("combobox", { name: "セーブスロット" });
	await expect(selector).toHaveValue("1");
	await expect(selector.locator("option").first()).toContainText("検証用");
	await activate(page, "新規作成");
	await expect(selector).toHaveValue("2");
	await activate(page, "このセーブを削除");
	await activate(page, "取り消す");
	await expect(selector).toHaveValue("2");
	await activate(page, "このセーブを削除");
	await activate(page, "削除を確定");
	await expect(selector).toHaveValue("1");
	await select(page, "セーブスロット", "1. 検証用");
	await expect(selector).toHaveValue("0");
	await select(page, "セーブスロット", "2. 検証用 の複製");
	await expect(selector).toHaveValue("1");
	await activate(page, "施設図へ戻る");
	await enter(page, 0);
	expect(await text(page, "draftBadge")).toContain("1命令");
});
test("continues in memory and warns when browser storage is unavailable", async ({
	page,
}) => {
	await page.addInitScript(() =>
		Object.defineProperty(window, "indexedDB", {
			get() {
				throw Error("denied");
			},
		}),
	);
	await startChapter(page);
	await expect(page.getByRole("alert")).toContainText("このタブ");
	await enter(page, 0);
	await hint(page);
	await transport(page, "1手進む");
	await returnHome(page);
	await enter(page, 0);
	expect(await text(page, "now")).toBe("Step 1");
});

test("uses the floor plan hit zones and protects another tab's save", async ({
	page,
	context,
}) => {
	await startChapter(page);
	const other = await context.newPage();
	await startChapter(other);
	const point = await page.evaluate(() => {
		const { game } = window.puzzle;
		const p = game.worldToScreen({ space: "world", x: 117, y: 118 });
		const r = game.element.getBoundingClientRect();
		return { x: r.left + p.x, y: r.top + p.y };
	});
	if (test.info().project.use.hasTouch)
		await page.touchscreen.tap(point.x, point.y);
	else await page.mouse.click(point.x, point.y);
	await page.clock.runFor(64);
	await expect(
		page.getByRole("button", { name: "施設図", exact: true }),
	).toHaveCount(1);
	await tab(page, "命令");
	await activate(page, "右へ1歩");
	await returnHome(page);
	await enter(other, 0);
	await tab(other, "命令");
	await activate(other, "待機");
	await returnHome(other);
	await expect(other.getByRole("alert")).toContainText("別のタブ");
	await other.close();
	await page.reload();
	await bindFacility(page);
	await enter(page, 0);
	await tab(page, "命令");
	await expect(
		page.getByRole("button", { name: "A、ステップ1、右へ1歩", exact: true }),
	).toHaveCount(1);
});

test("plans both people on the board, undoes one repeated step and shares the detailed draft", async ({
	page,
}) => {
	await startChapter(page);
	await enter(page, 0);
	await expect(
		page.getByRole("combobox", { name: "追加する命令" }),
	).toHaveCount(0);
	for (let i = 0; i < 3; i++) await activate(page, "追加、右へ1歩");
	await activate(page, "1手消す");
	await activate(page, "ベニを選ぶ");
	await activate(page, "追加、待機");
	await activate(page, "追加、左へ1歩");
	await activate(page, "追加、左へ1歩");
	await tab(page, "命令");
	await expect(
		page.getByRole("button", { name: "A、ステップ2、右へ1歩", exact: true }),
	).toHaveCount(1);
	await expect(
		page.getByRole("button", { name: "A、ステップ3、空き", exact: true }),
	).toHaveCount(1);
	await tab(page, "マップ");
	const stepBounds = () =>
		page.evaluate(() => {
			const { x, y, width, height } = window.puzzle.screen.step.bounds;
			return { x, y, width, height };
		});
	const planned = await stepBounds();
	await activate(page, "1手進む");
	expect(await stepBounds()).toEqual(planned);
	await activate(page, "1手進む");
	await activate(page, "1手進む");
	expect(await text(page, "status")).toBe("全員脱出！");
	await activate(page, "次の区画へ");
	await expect(
		page.getByRole("heading", { name: rooms[1].stage.title }),
	).toHaveCount(1);
	await activate(page, "S1 を操作");
	await activate(page, "1手進む");
	expect(await text(page, "gate")).toContain("開放");
});
