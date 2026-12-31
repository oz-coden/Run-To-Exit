import { readFileSync } from "node:fs";
import { test, expect, type Page } from "@playwright/test";
import { PNG } from "pngjs";
import { rooms, second } from "../../src/chapter";
import { sync } from "../../src/sync";
import { roles } from "../../src/roles";
import { newBook } from "../../src/progress";
type Puzzle = typeof import("../../src/main");
declare global {
	interface Window {
		puzzle: Puzzle;
		updateDeltas: number[];
	}
}
test.afterEach(async ({}, info) => {
	for (const error of info.errors) console.error(error.message ?? error);
});
test.beforeEach(async ({ page }, info) => {
	page.on("pageerror", (e) => {
		throw e;
	});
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
	await seedBook(page, book);
	await startChapter(page);
	await enter(page, 2);
}

async function seedBook(page: Page, book: ReturnType<typeof newBook>) {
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
	await page.clock.runFor(64);
	await expect(page.locator("#app:not([inert]) #levels button")).toHaveCount(5);
}
async function press(page: Page, selector: string) {
	const button = page.locator(selector);
	if (test.info().project.use.hasTouch) await button.tap();
	else await button.click();
	await page.clock.runFor(32);
}
async function enter(page: Page, i: number) {
	await press(page, `#levels button:nth-child(${i + 1})`);
	await expect(page.locator("#app:not([inert]) #title")).toHaveText(
		rooms[i].stage.title.split(" / ")[1],
	);
	await expect(page.locator("#sector")).toHaveText(
		rooms[i].stage.title.slice(0, 2),
	);
	await page.clock.runFor(64);
}
async function home(page: Page) {
	await press(page, "#home");
	await expect(page.locator("#app:not([inert]) #levels")).toBeVisible();
	await page.clock.runFor(48);
}
async function example(page: Page, fail = false) {
	await press(page, "#help");
	await press(page, fail ? "#failCase" : "#solveCase");
}
async function step(page: Page, count = 1) {
	for (let i = 0; i < count; i++) await press(page, "#step");
}
async function command(
	page: Page,
	kind: string,
	args: Record<string, string> = {},
) {
	await press(page, "#detail");
	await page.locator("#kind").selectOption(kind);
	for (const [id, v] of Object.entries(args)) {
		const control = page.locator("#" + id);
		if ((await control.evaluate((el) => el.tagName)) === "SELECT")
			await control.selectOption(v);
		else await control.fill(v);
	}
	await press(page, "#form button");
}
async function point(page: Page, x: number, y: number) {
	await page.locator("#world").scrollIntoViewIfNeeded();
	const pos = await page.evaluate(
		({ x, y }) => {
			const { game } = window.puzzle;
			const r = game.element.getBoundingClientRect();
			const t = game.worldToScreen({ space: "world", x, y });
			return { x: r.x + t.x, y: r.y + t.y };
		},
		{ x, y },
	);
	if (test.info().project.use.hasTouch)
		await page.touchscreen.tap(pos.x, pos.y);
	else await page.mouse.click(pos.x, pos.y);
	await page.clock.runFor(64);
}
const right = '[data-dir="right"]';
const left = '[data-dir="left"]';

test("awards stars across clears, pauses for goals and keeps the fastest plan", async ({
	page,
}) => {
	await startChapter(page);
	const goals = page.locator("#goals");
	await expect(goals).toHaveAccessibleName("第1章の目標、星15個中0個獲得");
	await press(page, "#goals");
	await expect(page.locator(".roomGoals")).toHaveCount(1);
	await expect(page.locator(".lockedGoal")).toHaveCount(4);
	await press(page, "#close");
	await enter(page, 0);
	await example(page);
	await press(page, "#start");
	await press(page, "#goals");
	await expect(page.locator("#phase")).toHaveText("一時停止");
	await expect(page.locator("#modalBody")).toContainText(rooms[0].challenge);
	await press(page, "#close");
	await step(page, 3);
	await expect(page.locator("#rewards .fresh")).toHaveCount(2);
	await press(page, "#rewind");
	await expect(page.locator("#rewards")).toBeHidden();
	await step(page);
	await expect(page.locator("#rewards .fresh")).toHaveCount(0);
	await home(page);
	await expect(page.locator("#levels button:nth-child(2)")).toBeEnabled();
	await enter(page, 0);
	for (const key of ["#wait", "#wait", right, right, "#b .person", left, left])
		await press(page, key);
	await step(page, 4);
	await expect(page.locator("#rewards .fresh")).toHaveText([/ベニが先に脱出/]);
	await expect(page.locator("#outcome")).toHaveText("ベスト 3手");
	await expect(goals).toHaveAccessibleName("区画の目標、星3個中3個獲得");
	await home(page);
	await page.reload();
	await bindFacility(page);
	await expect(goals).toHaveAccessibleName("第1章の目標、星15個中3個獲得");
	await expect(page.locator("#levels .star.earned")).toHaveCount(3);
});

test("shows the gold exit for the last star only in the completed save", async ({
	page,
}) => {
	const book = newBook();
	const slot = book.slots[0];
	for (const { stage, solution, target } of rooms) {
		slot.best[stage.id] = { plan: solution, seed: 0, step: target };
		slot.challenges[stage.id] = true;
	}
	slot.best[rooms[4].stage.id].plan = {
		A: [
			{ kind: "interact", target: "s1" },
			{ kind: "wait", steps: 1 },
			{ kind: "move", direction: "left", count: 6 },
		],
		B: [
			{ kind: "wait", steps: 3 },
			{ kind: "move", direction: "left", count: 4 },
		],
	};
	slot.challenges[rooms[0].stage.id] = false;
	await seedBook(page, book);
	await startChapter(page);
	await expect(page.locator(".goldExit")).toHaveCount(0);
	await press(page, "#settings");
	await page.locator("#font").selectOption("125%");
	await press(page, "#close");
	await enter(page, 0);
	for (const key of ["#wait", right, right, "#b .person", left, left])
		await press(page, key);
	await step(page, 3);
	await expect(page.locator("#rewards .goldExit")).toBeVisible();
	await home(page);
	await expect(page.locator("#goals .goldExit")).toBeVisible();
	await press(page, "#goals");
	await expect(page.locator(".roomGoals .earned")).toHaveCount(15);
	await expect(page.locator(".allStars")).toBeVisible();
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= innerWidth,
		),
	).toBe(true);
	await press(page, "#close");
	await press(page, "#home");
	await expect(page.locator("#stats")).toContainText("星 15 個");
	await press(page, "#create");
	await expect(page.locator("#stats")).toContainText("星 0 個");
	await press(page, "#close");
	await expect(page.locator(".goldExit")).toHaveCount(0);
});

test("builds a plan through native inputs and clears the original stage", async ({
	page,
}) => {
	await open(page);
	await press(page, "#devices button:first-child");
	await command(page, "go", { cx: "8", cy: "3" });
	await press(page, "#b .person");
	await command(page, "interact", { device: "s2" });
	await command(page, "move", { direction: "right", length: "2" });
	await command(page, "move", { direction: "up", length: "2" });
	await command(page, "go", { cx: "8", cy: "3" });
	await step(page);
	await expect(page.locator("#gate")).toContainText("ゲート開放");
	await step(page, 8);
	await expect(page.locator("#phase")).toHaveText("全員脱出！");
	await expect(page.locator("#stepnum")).toHaveText("09");
});

test("chooses a remaining person when revising after a clear", async ({
	page,
}) => {
	await startChapter(page);
	await enter(page, 0);
	await example(page);
	await step(page, 3);
	await press(page, "#rewind");
	await expect(page.locator("#a .person")).toContainText("脱出");
	await press(page, "#edit");
	await expect(page.locator("#a .person")).toBeDisabled();
	await expect(page.locator("#instruction")).toContainText("ベニ");
	await press(page, "#cancel");
	await step(page);
	await expect(page.locator("#phase")).toHaveText("全員脱出！");
});
test("board remains painted after cycling dialogs and returning to the map", async ({
	page,
}, info) => {
	await open(page);
	for (const id of ["detail", "log", "help", "detail"]) {
		await press(page, "#" + id);
		await expect(page.locator("dialog")).toBeVisible();
		await press(page, "#close");
	}
	await page.clock.runFor(480);
	const png = PNG.sync.read(
		await page
			.locator("#world")
			.screenshot({ path: `test-results/board-${info.project.name}.png` }),
	);
	let blue = 0,
		orange = 0;
	for (let i = 0; i < png.data.length; i += 4) {
		const [r, g, b] = png.data.subarray(i, i + 3);
		if (b > 200 && g > 160 && r < 160) blue++;
		if (r > 200 && g > 130 && b < 155) orange++;
	}
	expect(blue).toBeGreaterThan(20);
	expect(orange).toBeGreaterThan(20);
});
test("sleeps between board actions and lets a paused move finish drawing", async ({
	page,
}) => {
	await startChapter(page);
	await enter(page, 0);
	await example(page);
	await page.evaluate(() => {
		window.updateDeltas = [];
		window.puzzle.game.engine.scene.onUpdate((dt) =>
			window.updateDeltas.push(dt),
		);
	});
	const sample = () =>
		page.evaluate(() => ({
			updates: window.updateDeltas.splice(0),
			moving: window.puzzle.game.engine.scene.presentationTweens.running,
		}));

	await page.clock.runFor(1000);
	expect(await sample()).toEqual({ updates: [], moving: false });
	await step(page);
	// Moving the mouse to the button can wake the input loop with dt = 0.
	// Check that input separately from the subsequent presentation frames.
	const manual = await sample();
	expect(manual.updates.every((dt) => dt === 0)).toBe(true);
	await page.clock.runFor(100);
	expect(await sample()).toEqual({ updates: [], moving: true });
	await page.clock.runFor(350);
	expect(await sample()).toEqual({ updates: [], moving: false });
	await expect(page.locator("#stepnum")).toHaveText("01");

	await press(page, "#start");
	await page.clock.runFor(200);
	expect((await sample()).updates.some((dt) => dt > 0)).toBe(true);
	await press(page, "#start");
	await sample();
	await page.clock.runFor(2000);
	expect(await sample()).toEqual({ updates: [], moving: false });
	await press(page, "#start");
	await page.clock.runFor(500);
	expect((await sample()).updates[0]).toBe(0);
	await expect(page.locator("#stepnum")).toHaveText("01");
	await page.clock.runFor(220);
	await expect(page.locator("#stepnum")).toHaveText("02");
	await page.clock.runFor(1300);
	await expect(page.locator("#phase")).toHaveText("全員脱出！");
	await sample();
	await page.clock.runFor(1000);
	expect(await sample()).toEqual({ updates: [], moving: false });
});
test("pauses, steps and isolates the live plan from the restart draft", async ({
	page,
}) => {
	await open(page);
	await example(page);
	await press(page, "#start");
	await page.clock.runFor(700);
	await press(page, "#start");
	await expect(page.locator("#phase")).toHaveText("一時停止");
	await expect(page.locator("#stepnum")).toHaveText("01");
	await press(page, "#detail");
	await press(page, "#switchPlan");
	await page.locator("#kind").selectOption("wait");
	await press(page, "#form button");
	await expect(page.locator("#message")).toContainText("次回用");
	await step(page);
	await press(page, "#detail");
	await expect(page.locator("#positions")).toContainText("A (3, 3)");
	await expect(page.locator("#rows .line")).toHaveCount(2);
	await press(page, "#switchPlan");
	await expect(page.locator("#rows .line")).toHaveCount(3);
});
test("rolls back a conflict and highlights the original command from the log", async ({
	page,
}) => {
	await open(page);
	await example(page, true);
	await step(page);
	await expect(page.locator("#phase")).toHaveText("衝突で停止");
	await expect(page.locator("#stepnum")).toHaveText("00");
	await press(page, "#log");
	await press(page, "#events button:last-child");
	await expect(page.locator("#message")).toContainText("実行時の命令");
	await press(page, "#detail");
	await expect(page.locator("#positions")).toHaveText(/A \(2, 3\).*B \(2, 5\)/);
	await expect(page.locator(".line.highlight")).toHaveCount(1);
	await expect(page.locator("#upcoming")).toContainText("B 命令1");
	await press(page, "#switchPlan");
	await expect(page.locator(".line.highlight")).toHaveCount(0);
	await press(page, "#close");
	await press(page, "#rewind");
	await expect(page.locator("#phase")).toHaveText("一時停止");
});
test("reorders/deletes, validates integer input and supports every condition", async ({
	page,
}) => {
	await open(page);
	await command(page, "move", { length: "1e1" });
	await expect(page.locator("#modalError")).toContainText("整数");
	await page.locator("#length").fill("51");
	await press(page, "#form button");
	await expect(page.locator("#modalError")).toContainText("整数");
	await page.locator("#length").fill("3");
	await press(page, "#form button");
	for (const condition of ["escaped", "open", "closed", "at"])
		await command(page, "until", { condition });
	await press(page, "#detail");
	await expect(page.locator(".line")).toHaveCount(5);
	await press(page, ".line:first-child button:nth-of-type(2)");
	await expect(page.locator(".line:nth-child(2)")).toContainText("3 マス");
	await press(page, ".line:first-child button:last-child");
	await expect(page.locator(".line:first-child")).toContainText("3 マス");
	await expect(page.locator(".line:first-child button:focus")).toHaveCount(1);
});
test("projects switch picks and isolates panel taps from the world", async ({
	page,
}) => {
	await open(page);
	await point(page, 176, 344);
	await expect(page.locator("#gate")).toContainText("(2, 6)");
	await press(page, "#b .person");
	await press(page, "#detail");
	await expect(page.locator("#device")).toHaveValue("s2");
	await press(page, "#form button");
	await expect(page.locator("#b .cell.filled")).toHaveText("S2");
	await expect(page.locator("#gate")).toContainText("(2, 6)");
	await point(page, 56 + 7.5 * 48, 32 + 3.5 * 48);
	await press(page, "#detail");
	await expect(page.locator("#kind")).toHaveValue("go");
	await expect(page.locator("#cx")).toHaveValue("7");
});
test("keyboard map targeting is isolated from native fields and timeline focus survives selection", async ({
	page,
}) => {
	await open(page);
	await page.locator("#world .simpludify").focus();
	await page.keyboard.down("ArrowLeft");
	await page.clock.runFor(48);
	await page.keyboard.up("ArrowLeft");
	await page.clock.runFor(48);
	await expect(page.locator("#gate")).toContainText("(7, 3)");
	await press(page, "#detail");
	await page.locator("#cx").press("ArrowLeft");
	await page.clock.runFor(48);
	await expect(page.locator("#gate")).toContainText("(7, 3)");
	await press(page, "#close");
	await press(page, right);
	const first = page.locator("#a .filled");
	await first.press("Enter");
	await expect(first).toBeFocused();
});

test("all 50 commands remain reachable and event pages stay bounded", async ({
	page,
}) => {
	test.setTimeout(180000);
	await open(page);
	await command(page, "wait", { length: "100" });
	// Use the same native form for every entry without waiting for 50 dialog transitions.
	await page.evaluate(() => {
		for (let i = 1; i <= 50; i++) {
			document.getElementById("detail")!.click();
			const kind = document.querySelector<HTMLSelectElement>("#kind")!;
			kind.value = "wait";
			kind.dispatchEvent(new Event("change"));
			document.querySelector<HTMLInputElement>("#length")!.value = "100";
			document.querySelector<HTMLFormElement>("#form")!.requestSubmit();
		}
	});
	await expect(page.locator("#modalError")).toContainText("50命令");
	await expect(page.locator(".line")).toHaveCount(50);
	await press(page, ".line:last-child button:last-child");
	await expect(page.locator(".line")).toHaveCount(49);
	await press(page, "#close");
	await page.evaluate(() => {
		for (let i = 0; i < 91; i++) document.getElementById("step")!.click();
	});
	await page.clock.runFor(64);
	await press(page, "#log");
	await page.locator("#filter").selectOption("all");
	await expect(page.locator("#events button")).toHaveCount(80);
	await press(page, "#next");
	await expect(page.locator("#range")).toContainText("81〜");
	await press(page, "#previous");
	await expect(page.locator("#range")).toContainText("1〜80");
});
test("scene recreation detaches inputs and binds each action once", async ({
	page,
}) => {
	await open(page);
	await press(page, "#detail");
	const field = await page.locator("#length").elementHandle();
	await press(page, "#close");
	await home(page);
	await enter(page, 2);
	expect(await field.evaluate((el) => el.isConnected)).toBe(false);
	await expect(page.locator("#world canvas")).toHaveCount(1);
	await expect(page.locator("#controls #sheet")).toHaveCount(1);
	await press(page, "#wait");
	await expect(page.locator("#a .filled")).toHaveCount(1);
	await press(page, "#help");
	await expect(page.locator("dialog[open]")).toHaveCount(1);
	await press(page, "#close");
	await home(page);
	await expect(page.locator("#levels button:nth-child(3)")).toContainText(
		"計画あり",
	);
});
async function resize(page: Page, width: number, height: number) {
	await page.setViewportSize({ width, height });
	await page.evaluate(
		() =>
			new Promise<void>((resolve) => {
				const observer = new ResizeObserver(() => {
					observer.disconnect();
					resolve();
				});
				observer.observe(document.getElementById("world")!);
			}),
	);
	await page.clock.runFor(80);
	const layout = await page.evaluate(() => {
		const world = document.getElementById("world")!.getBoundingClientRect();
		const host = window.puzzle.game.element.getBoundingClientRect();
		const panel = document.getElementById("panel")!.getBoundingClientRect();
		return {
			width: world.width,
			height: world.height,
			hostWidth: host.width,
			hostHeight: host.height,
			overflow: document.documentElement.scrollWidth > innerWidth,
			side: world.right <= panel.left + 1,
		};
	});
	expect(layout.overflow, `overflow at ${width}x${height}`).toBe(false);
	expect(layout.width).toBeGreaterThan(145);
	expect(layout.height).toBeGreaterThan(100);
	expect(layout.hostWidth).toBeCloseTo(layout.width, 0);
	expect(layout.hostHeight).toBeCloseTo(layout.height, 0);
	return layout;
}
test("production subpath, registry inventory and 320/390 layouts stay healthy", async ({
	page,
	request,
}) => {
	const errors: string[] = [];
	page.on("pageerror", (e) => errors.push(e.message));
	await open(page);
	await page.reload();
	await bindFacility(page);
	await enter(page, 2);
	const inventory = await (await request.get("dependencies.json")).json();
	const { packages } = JSON.parse(
		readFileSync("package-lock.json", "utf8"),
	) as {
		packages: Record<string, { version: string; integrity: string }>;
	};
	const sdk = Object.keys(packages).filter((path) =>
		path.includes("node_modules/@simpludify/"),
	);
	expect(sdk).toEqual(
		expect.arrayContaining([
			"node_modules/@simpludify/core",
			"node_modules/@simpludify/grid",
			"node_modules/@simpludify/runtime",
			"node_modules/@simpludify/web",
		]),
	);
	for (const path of sdk) {
		expect(path).toMatch(/^node_modules\/@simpludify\/[^/]+$/);
		const name = path.slice("node_modules/".length);
		const { version, integrity } = packages[path];
		expect(
			inventory.find((p: { name: string }) => p.name === name),
		).toMatchObject({
			version,
			integrity,
			license: "MIT",
		});
	}
	expect(await (await request.get("THIRD-PARTY-NOTICES.txt")).text()).toContain(
		"Vlad Shilov",
	);

	for (const width of [900, 390, 320]) {
		await resize(page, width, 844);
		await expect(page.locator("#sheet")).toBeVisible();
		await expect(page.locator("dialog")).toBeHidden();
		await example(page);
	}
	expect(errors).toEqual([]);
});
test("native heading, input, alert and help semantics are available", async ({
	page,
}) => {
	await open(page);
	await expect(
		page.getByRole("heading", { name: "ふたつの合図" }),
	).toBeVisible();
	await expect(
		page.getByRole("status").filter({ hasText: "計画中" }),
	).toBeVisible();
	await press(page, "#help");
	await expect(page.getByRole("dialog", { name: "遊び方" })).toBeVisible();
	await page.keyboard.press("Escape");
	await command(page, "move", { length: "日本語" });
	await expect(page.getByRole("textbox", { name: "マス数" })).toHaveAttribute(
		"inputmode",
		"numeric",
	);
	await expect(page.getByRole("alert")).toContainText("整数");
});
test("keeps state, reachable controls and projected tiles on rotation", async ({
	page,
}) => {
	await open(page);
	await example(page);
	await step(page);
	const original = page.viewportSize()!;
	for (const [w, h] of [
		[519, 295],
		[469, 320],
		[480, 320],
		[844, 295],
		[844, 390],
		[640, 320],
		[915, 412],
		[844, 540],
		[390, 844],
		[original.width, original.height],
	]) {
		const layout = await resize(page, w, h);
		if (w >= 620 && h <= 540) expect(layout.side).toBe(true);
		await expect(page.locator("#stepnum")).toHaveText("01");
		for (const id of ["step", "start", "again", "speed"])
			await expect(page.locator("#" + id)).toBeVisible();
		if (w === 844 && h === 390) {
			await point(page, 176, 344);
			await expect(page.locator("#gate")).toContainText("(2, 6)");
		}
	}
	await step(page);
	await press(page, "#detail");
	await expect(page.locator("#positions")).toContainText("A (3, 3)");
});
test("fullscreen tracks browser exit and a failed request does not lock controls", async ({
	page,
}) => {
	test.setTimeout(180000);
	await open(page);
	test.skip(
		!(await page.evaluate(() => document.fullscreenEnabled)),
		"Fullscreen unavailable",
	);
	await press(page, "#full");
	await expect(page.locator("#full")).toHaveAccessibleName("全画面を解除");
	expect(
		await page.evaluate(
			() => document.fullscreenElement === document.documentElement,
		),
	).toBe(true);
	await page.evaluate(() => document.exitFullscreen());
	await expect(page.locator("#full")).toHaveAccessibleName("全画面");
	await page.evaluate(() => {
		document.documentElement.requestFullscreen = () =>
			Promise.reject(new TypeError("permission denied"));
	});
	await press(page, "#full");
	await expect(page.locator("#error")).toContainText("全画面表示");
	await step(page);
	await expect(page.locator("#stepnum")).toHaveText("01");
});

test("loads a saved draft and rejects corruption without replacing either plan", async ({
	page,
}) => {
	await open(page);
	await example(page);
	await press(page, "#detail");
	await press(page, "#save");
	await press(page, "#close");
	await example(page, true);
	await step(page);
	await press(page, "#detail");
	await press(page, "#switchPlan");
	await press(page, "#restore");
	await expect(page.locator(".line")).toHaveCount(2);
	await page.evaluate(() => localStorage.setItem("run-to-exit.draft", "{}"));
	await press(page, "#restore");
	await expect(page.locator("#modalError")).toContainText("読み込めません");
	await expect(page.locator(".line")).toHaveCount(2);
	await press(page, "#close");
	await press(page, "#rewind");
	await step(page);
	await expect(page.locator("#phase")).toHaveText("衝突で停止");
	await press(page, "#again");
	await step(page);
	await expect(page.locator("#gate")).toContainText("ゲート開放");
});
test("choosing the same direction again preserves the original failed step and boundaries", async ({
	page,
}) => {
	await open(page);
	await example(page, true);
	await command(page, "move", { direction: "down" });
	await step(page);
	const conflict = await page.locator("#message").innerText();
	await expect(page.locator("#phase")).toHaveText("衝突で停止");
	await press(page, "#start");
	await press(page, "#a .cell:nth-child(2)");
	await press(page, "[data-dir=down]");
	await press(page, "#apply");
	await expect(page.locator("#message")).toHaveText(conflict);
	await press(page, "#detail");
	await expect(page.locator(".line")).toHaveCount(2);
});

async function separateDraft(page: Page) {
	await enter(page, 0);
	await example(page, true);
	await step(page, 2);
	await press(page, "#detail");
	await press(page, "#switchPlan");
	await page.locator("#kind").selectOption("wait");
	await press(page, "#form button");
	await press(page, "#start");
	await press(page, "#b .filled");
	await press(page, "#insert");
}
async function finishRepair(page: Page) {
	await expect(page.locator("#phase")).toHaveText("続きの編集");
	await expect(page.locator("#instruction")).toContainText("ベニ");
	await expect(page.locator("#b .filled")).toHaveCount(2);
	await press(page, "#apply");
	await expect(page.locator("#stepnum")).toHaveText("01");
	await expect(page.locator("#message")).toContainText("次回用");
	await step(page, 2);
	await expect(page.locator("#phase")).toHaveText("全員脱出！");
	await press(page, "#again");
	await expect(page.locator("#a .filled")).toHaveCount(3);
	await expect(page.locator("#b .filled")).toHaveCount(2);
}
test("repairs a collision while keeping a separate restart draft", async ({
	page,
}) => {
	await startChapter(page);
	await separateDraft(page);
	await finishRepair(page);
});
test("seeks to a chosen step and revises only the remaining motion after rotation", async ({
	page,
}) => {
	await open(page);
	await command(page, "move", { direction: "right", length: "2" });
	await step(page, 2);
	await press(page, "#log");
	await page.locator("#backTo").fill("3");
	await press(page, "#seek");
	await expect(page.locator("#modalError")).toContainText("整数");
	await expect(page.locator("#stepnum")).toHaveText("02");
	await page.locator("#backTo").fill("1");
	await press(page, "#seek");
	await press(page, "#edit");
	expect((await resize(page, 844, 390)).side).toBe(true);
	await press(page, "#a .filled");
	await press(page, "[data-dir=up]");
	await press(page, "#apply");
	await expect(page.locator("#stepnum")).toHaveText("01");
	await step(page);
	await press(page, "#detail");
	await expect(page.locator("#positions")).toContainText("A (3, 2)");
	await press(page, "#close");
	await press(page, "#rewind");
	await press(page, "#rewind");
	await step(page);
	await press(page, "#detail");
	await expect(page.locator("#positions")).toContainText("A (3, 3)");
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

	await press(page, "#wait");
	await expect
		.poll(() =>
			page.evaluate(() => Number(document.documentElement.dataset.cue)),
		)
		.toBeGreaterThan(0);
	expect(await page.evaluate(() => document.documentElement.dataset.rate)).toBe(
		"32000",
	);
	await press(page, "#settings");
	await page.locator("#sound").selectOption("0");
	expect(
		await page.evaluate(() => window.puzzle.game.audio.group("effects").volume),
	).toBe(0);
	await page.reload();
	await bindFacility(page);
	await enter(page, 2);
	await press(page, "#settings");
	await expect(
		page.getByRole("combobox", { name: "効果音の音量" }),
	).toHaveValue("0");
	await press(page, "#close");

	await press(page, "#wait");
	await expect(page.locator("#a .filled")).toHaveCount(1);
	expect(
		await page.evaluate(() => document.documentElement.dataset.cue),
	).toBeUndefined();
});

test("names each repeated step by person, action and absolute time", async ({
	page,
}) => {
	await startChapter(page);
	await enter(page, 0);
	await press(page, right);
	await press(page, right);
	await press(page, "#b .person");
	await press(page, right);
	for (const key of ["A1", "A2", "B1"])
		await expect(page.locator(`[data-key="${key}"]`)).toHaveAccessibleName(
			`${key[0]}、ステップ${key[1]}、右へ1歩`,
		);
	await step(page);
	await press(page, "#edit");
	await expect(page.locator("#a .filled")).toHaveAccessibleName(
		"A、ステップ2、右へ1歩",
	);
});
test("restores all five sectors including both branches, unlocks and keeps best solutions", async ({
	page,
}) => {
	test.setTimeout(180000);
	await startChapter(page);
	await expect(page.locator("#levels button:first-child")).toBeEnabled();
	await expect(page.locator("#levels button:nth-child(2)")).toBeDisabled();
	for (const i of [0, 1, 2, 4, 3]) {
		if (i === 0 || i > 2) await enter(page, i);
		if (i === 0 || i === 3) {
			await press(page, "#detail");
			await expect(page.locator("#kind option[value=interact]")).toHaveCount(0);
			await press(page, "#close");
		}
		await example(page);
		const count = [3, 7, 9, 5, 10][i];
		await page.evaluate((n) => {
			for (let j = 0; j < n; j++) document.getElementById("step")!.click();
		}, count);
		await page.clock.runFor(64);
		await expect(page.locator("#phase")).toHaveText("全員脱出！");
		await expect(page.locator("#stepnum")).toHaveText(
			String(count).padStart(2, "0"),
		);
		await press(page, "#start");
		if (i < 2)
			await expect(page.locator("#app:not([inert]) #title")).toHaveText(
				rooms[i + 1].stage.title.split(" / ")[1],
			);
		else {
			await expect(
				page.locator("#app:not([inert]) #levels button:nth-child(4)"),
			).toBeEnabled();
			await expect(page.locator("#levels button:nth-child(5)")).toBeEnabled();
			if (i === 4)
				await expect(page.locator("#phase")).toContainText("章クリア");
		}
	}
	await page.reload();
	await bindFacility(page);
	await expect(page.locator("#phase")).toContainText("全区画復旧");
	await enter(page, 2);
	await press(page, "#help");
	await press(page, "#best");
	await press(page, "#detail");
	await expect(page.locator(".line")).toHaveCount(2);
});
test("restores an interrupted edit, its failed step and an independent restart draft", async ({
	page,
}) => {
	await startChapter(page);
	await separateDraft(page);
	await home(page);
	await page.reload();
	await bindFacility(page);
	await enter(page, 0);
	await expect(page.locator("#phase")).toHaveText("続きの編集");
	await press(page, "#cancel");
	await expect(page.locator("#phase")).toHaveText("衝突で停止");
	await press(page, "#start");
	await press(page, "#b .filled");
	await press(page, "#insert");
	await home(page);
	await enter(page, 0);
	await finishRepair(page);
});
test("switches, renames, duplicates and safely removes save slots", async ({
	page,
}) => {
	await startChapter(page);
	await enter(page, 0);
	await press(page, right);
	await home(page);
	await press(page, "#home");
	await expect(page.locator("#deleteSlot")).toBeHidden();
	await page.locator("#slotName").fill("班 <A>");
	await press(page, "#rename");
	await press(page, "#copy");
	await expect(page.locator("#stats")).toContainText("中断 1");
	await press(page, "#create");
	await expect(page.locator("#stats")).toContainText("中断 0");
	await press(page, "#deleteSlot");
	await press(page, "#keep");
	await expect(page.locator("#slotSelect option")).toHaveCount(3);
	await press(page, "#deleteSlot");
	await page.locator("#slotSelect").selectOption("0");
	await expect(page.locator("#destroy")).toBeHidden();
	await expect(page.locator("#slotName")).toHaveValue("班 <A>");
	await page.locator("#slotSelect").selectOption("2");
	await press(page, "#deleteSlot");
	await press(page, "#destroy");
	await expect(page.locator("#slotSelect option")).toHaveCount(2);
	await expect(page.locator("#slotMessage")).toHaveText("削除しました");
	await press(page, "#close");
	await page.reload();
	await bindFacility(page);
	await expect(page.locator("#slot")).toContainText("班 <A> の複製");
	await enter(page, 0);
	await expect(page.locator("#a .filled")).toHaveCount(1);
});
test("warns on unavailable storage and continues in memory", async ({
	page,
}) => {
	await page.addInitScript(() => {
		for (const key of ["indexedDB", "localStorage"])
			Object.defineProperty(window, key, {
				get() {
					throw Error("blocked");
				},
			});
	});
	await startChapter(page);
	await expect(page.locator("#storage")).toContainText("端末に保存できません");
	await enter(page, 0);
	await press(page, "#wait");
	await home(page);
	await enter(page, 0);
	await expect(page.locator("#a .filled")).toHaveCount(1);
	await press(page, "#detail");
	await press(page, "#save");
	await expect(page.locator("#modalError")).toContainText(
		"保存できませんでした",
	);
});
test("uses the floor plan's hit zones and protects another tab's save", async ({
	page,
	context,
}) => {
	await startChapter(page);
	const other = await context.newPage();
	await startChapter(other);
	await point(page, 117, 118);
	await expect(page.locator("#app:not([inert]) #sector")).toHaveText("01");
	await press(page, right);
	await home(page);
	await enter(other, 0);
	await press(other, "#wait");
	await home(other);
	await expect(other.locator("#storage")).toContainText("別のタブ");
	await other.close();
	await page.reload();
	await bindFacility(page);
	await enter(page, 0);
	await expect(page.locator("#a .filled")).toHaveAccessibleName(
		"A、ステップ1、右へ1歩",
	);
});
test("both people share the detailed plan with quick actions and per-step undo", async ({
	page,
}) => {
	await startChapter(page);
	await enter(page, 0);
	await press(page, right);
	await press(page, right);
	await press(page, right);
	await press(page, "#undo");
	await press(page, "#detail");
	await expect(page.locator("#rows .line")).toHaveCount(1);
	await expect(page.locator("#rows")).toContainText("2 マス");
	await press(page, "#close");
	await press(page, "#b .person");
	await press(page, left);
	await press(page, left);
	await step(page, 2);
	await expect(page.locator("#phase")).toHaveText("衝突で停止");
	await press(page, "#start");
	await press(page, "#b .filled");
	await press(page, "#insert");
	await press(page, "#apply");
	await step(page, 2);
	await expect(page.locator("#phase")).toHaveText("全員脱出！");
});
test("text scale persists independently of board resolution and does not reset the plan", async ({
	page,
}) => {
	await startChapter(page);
	await enter(page, 0);
	await press(page, right);
	const size = () =>
		page
			.locator("#hint")
			.evaluate((n) => parseFloat(getComputedStyle(n).fontSize));
	const original = await size();
	await press(page, "#settings");
	await page.locator("#font").selectOption("125%");
	await press(page, "#close");
	expect(await size()).toBeCloseTo(original * 1.25, 2);
	await expect(page.locator("#a .filled")).toHaveCount(1);
	for (const [w, h] of [
		[320, 844],
		[390, 844],
		[620, 375],
		[844, 390],
		[1440, 900],
	]) {
		await resize(page, w, h);
		const fits = await page
			.locator(".lane .person")
			.evaluateAll((buttons) =>
				buttons.every(
					(b) =>
						b.scrollHeight <= b.clientHeight + 1 &&
						b.scrollWidth <= b.clientWidth + 1,
				),
			);
		expect(fits, "person labels at " + w + "px").toBe(true);
	}
	await page.reload();
	await bindFacility(page);
	await expect(page.locator("html")).toHaveAttribute("style", /125%/);
	await expect(page.getByRole("heading", { name: "管制復旧" })).toHaveCount(1);
});

test("keeps repeated taps on their own controls through paging, conflict and clear", async ({
	page,
}) => {
	await startChapter(page);
	await enter(page, 0);
	await resize(page, 320, 700);
	const position = async (selector: string) =>
		page.locator(selector).evaluate((el) => {
			const box = el.getBoundingClientRect();
			return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
		});
	const tap = async ({ x, y }: { x: number; y: number }) => {
		if (test.info().project.use.hasTouch) await page.touchscreen.tap(x, y);
		else await page.mouse.click(x, y);
		await page.clock.runFor(32);
	};
	const key = await position(right);
	for (let i = 0; i < 7; i++) await tap(key);
	await expect(page.locator('[data-key="A7"]')).toHaveAccessibleName(/右へ1歩/);
	expect(await position(right)).toEqual(key);
	await press(page, "#b .person");
	await expect(page.locator('[data-key="B1"]')).toBeVisible();
	await example(page, true);
	const stepAt = await position("#step");
	await tap(stepAt);
	expect(await position("#step")).toEqual(stepAt);
	await tap(stepAt);
	await tap(stepAt);
	await expect(page.locator("#phase")).toHaveText("衝突で停止");
	await expect(page.locator("#outcome")).toHaveText("2手目 · 同時進入");
	await expect(page.locator("#message")).toContainText("(4, 2)");
	await press(page, "#start");
	await press(page, "#b .filled");
	await expect(page.locator("#planTitle")).toHaveText("ベニ 2手目");
	await expect(page.locator("#insert")).toBeInViewport();
	await press(page, "#insert");
	await press(page, "#apply");
	await tap(stepAt);
	await tap(stepAt);
	await tap(stepAt);
	await expect(page.locator("#phase")).toHaveText("全員脱出！");
});

test("automatically routed steps and their future are recomputed on rewind", async ({
	page,
}) => {
	await open(page);
	await example(page);
	const a3 = page.locator('[data-key="A3"]');
	await expect(a3).toHaveAccessibleName(/未確定/);
	await expect(a3).toBeDisabled();
	await step(page, 3);
	await expect(a3).toHaveAccessibleName(/右へ1歩/);
	await expect(page.locator("#message")).toBeHidden();
	await step(page, 3);
	await expect(page.locator('[data-key="A6"]')).toHaveAccessibleName(/右へ1歩/);
	await press(page, "#earlier");
	await expect(a3).toHaveAccessibleName(/右へ1歩/);
	await press(page, "#log");
	await page.locator("#backTo").fill("1");
	await press(page, "#seek");
	await expect(a3).toHaveAccessibleName(/未確定/);
	await expect(page.locator("#gate")).toHaveText("ゲート開放");
});

test("restores the independent draft when reloading straight after a clear", async ({
	page,
}) => {
	await startChapter(page);
	await separateDraft(page);
	await press(page, "#apply");
	await step(page, 2);
	await expect(page.locator("#phase")).toHaveText("全員脱出！");
	await expect
		.poll(() =>
			page.evaluate(async () => {
				const db = await new Promise<IDBDatabase>((resolve, reject) => {
					const r = indexedDB.open("run-to-exit");
					r.onsuccess = () => resolve(r.result);
					r.onerror = () => reject(r.error);
				});
				const read = db
					.transaction("progress")
					.objectStore("progress")
					.get("chapter");
				db.close();
				return new Promise<number>((resolve, reject) => {
					read.onsuccess = () => resolve(read.result?.sequence);
					read.onerror = () => reject(read.error);
				});
			}),
		)
		.toBeGreaterThan(0);
	await page.reload();
	await bindFacility(page);
	await enter(page, 0);
	await expect(page.locator("#phase")).toHaveText("計画中");
	await expect(page.locator("#a .filled")).toHaveCount(3);
	await expect(page.locator("#b .filled")).toHaveCount(2);
	await press(page, "#help");
	await press(page, "#best");
	await expect(page.locator("#a .filled")).toHaveCount(2);
	await expect(page.locator("#b .filled")).toHaveCount(3);
});

test("prefills one selected action and preserves the new input during a reorder", async ({
	page,
}) => {
	await open(page);
	await press(page, right);
	await press(page, right);
	await press(page, '[data-key="A2"]');
	await press(page, "#detail");
	await expect(page.locator("#direction")).toHaveValue("right");
	await expect(page.locator("#length")).toHaveValue("1");
	await press(page, "#form button");
	await command(page, "until", { condition: "at", cx: "4", cy: "3" });
	await press(page, '[data-key="A3"]');
	await press(page, "#detail");
	await expect(page.locator("#condition")).toHaveValue("at");
	await expect(page.locator("#cx")).toHaveValue("4");
	await press(page, "#form button");
	await press(page, "#detail");
	await page.locator("#kind").selectOption("wait");
	await page.locator("#length").fill("23");
	await press(page, ".line:first-child button:nth-of-type(2)");
	await expect(page.locator("#length")).toHaveValue("23");
	await press(page, "#form button");
	await press(page, "#detail");
	await expect(page.locator(".line:last-child")).toContainText(
		"23 ステップ待機",
	);
});

test("recovery requires a choice and can open a draft without replaying an impossible attempt", async ({
	page,
}) => {
	const book = newBook();
	const { stage, solution, failure } = rooms[0];
	book.slots[0].best[stage.id] = { plan: solution, step: 3, seed: 0 };
	book.slots[0].paused[stage.id] = {
		draft: { plan: failure, seed: 7 },
		run: { plan: failure, step: 2, seed: 5, conflict: false },
		editing: null,
		selected: "B",
		speed: 2,
	};
	await seedBook(page, book);
	await startChapter(page);
	await press(page, "#levels button:first-child");
	await expect(page.locator("#failedRoom")).toContainText("出口はひとつ");
	await press(page, "#keep");
	await expect(page.locator("#levels button:first-child")).toContainText(
		"再開 2手",
	);
	await page.reload();
	await bindFacility(page);
	await press(page, "#levels button:first-child");
	await press(page, "#recover");
	await expect(page.locator("#app:not([inert]) #phase")).toHaveText("計画中");
	await expect(page.locator("#instruction")).toContainText("ベニ");
	await expect(page.locator("#speed")).toHaveValue("2");
	await expect(page.locator("#b .filled")).toHaveCount(2);
	await home(page);
	await page.reload();
	await bindFacility(page);
	await enter(page, 0);
	await press(page, "#help");
	await press(page, "#best");
	await expect(page.locator("#b .filled")).toHaveCount(3);
});

test("only announces observed changes from the delayed gate", async ({
	page,
}) => {
	const book = newBook();
	for (const [i, { stage, solution }] of rooms.slice(0, 3).entries())
		book.slots[0].best[stage.id] = {
			plan: solution,
			step: [3, 7, 9][i],
			seed: 0,
		};
	await seedBook(page, book);
	await startChapter(page);
	await enter(page, 4);
	await example(page);
	await step(page);
	await expect(page.locator("#gate")).toHaveText("ゲート閉鎖");
	await expect(page.locator("#message")).toBeHidden();
	await step(page, 2);
	await expect(page.locator("#gate")).toHaveText("ゲート開放");
	await expect(page.locator("#message")).toBeHidden();
	await expect(page.locator('[data-key="A5"]')).toHaveAccessibleName(/未確定/);
	await step(page);
	await expect(page.locator("#message")).toContainText("A・B の条件が成立");
	await expect(page.locator('[data-key="A5"]')).toHaveAccessibleName(
		/自動移動/,
	);
	await press(page, "#rewind");
	await expect(page.locator("#message")).toBeHidden();
	await expect(page.locator('[data-key="A5"]')).toHaveAccessibleName(/未確定/);
});

test("opens the relay chapter from an older save and restores both floors", async ({
	page,
}) => {
	const book = newBook();
	for (const [i, room] of rooms.slice(0, 4).entries())
		book.slots[0].best[room.stage.id] = {
			plan: room.solution,
			seed: 0,
			step: [3, 7, 9, 5][i],
		};
	await seedBook(page, book);
	await startChapter(page);
	await press(page, "#changeChapter");
	await expect(page.locator("#goals")).toHaveAccessibleName(
		"第2章の目標、星15個中0個獲得",
	);
	for (const [i, room] of second.rooms.entries()) {
		await press(page, `#levels button:nth-child(${i + 1})`);
		await expect(page.locator("#app:not([inert]) #title")).toHaveText(
			room.stage.title.split(" / ")[1],
		);
		await example(page);
		await page.evaluate((n) => {
			for (let i = 0; i < n; i++)
				document.querySelector<HTMLButtonElement>("#step")!.click();
		}, room.target);
		await page.clock.runFor(64);
		await expect(page.locator("#phase")).toHaveText("全員脱出！");
		await home(page);
	}
	await page.reload();
	await bindFacility(page);
	await expect(page.locator("#goals")).toHaveAccessibleName(
		"第2章の目標、星15個中10個獲得",
	);
	await press(page, "#changeChapter");
	await expect(page.locator("#sector")).toHaveText("B3");
	await press(page, "#changeChapter");
	await expect(page.locator("#levels button.done")).toHaveCount(4);
});

function bookWithClears(...areas: (typeof rooms)[]) {
	const book = newBook();
	for (const area of areas)
		for (const room of area.slice(0, 4))
			book.slots[0].best[room.stage.id] = {
				plan: room.solution,
				seed: 0,
				step: room.target,
			};
	return book;
}

test("opens the fourth chapter and schedules waits in a blank cell without altering the past", async ({
	page,
}) => {
	const book = bookWithClears(rooms, second.rooms, roles.rooms);
	await seedBook(page, book);
	await startChapter(page);
	await expect(page.locator("#sector")).toHaveText("B3");
	await press(page, "#changeChapter");
	await expect(page.locator("#sector")).toHaveText("B4");
	await press(page, "#levels button:first-child");
	await expect(page.locator("#app:not([inert]) .lane")).toHaveCount(4);
	await press(page, '[data-key="D4"]');
	await expect(page.locator("#d .previewWait")).toHaveCount(3);
	await expect(page.locator("#gapInfo")).toHaveText("3手待って追加");
	await press(page, "#unselect");
	await expect(page.locator("#d .filled")).toHaveCount(0);
	await press(page, '[data-key="D3"]');
	await press(page, '[data-dir="left"]');
	await expect(page.locator("#d .filled")).toHaveCount(3);
	await expect(page.locator('[data-key="D3"]')).toHaveAccessibleName(/左へ1歩/);
	await step(page);
	await expect(page.locator('[data-key="D5"]')).toBeDisabled();
	await press(page, "#edit");
	await press(page, '[data-key="D5"]');
	await expect(page.locator("#gapInfo")).toHaveText("1手待って追加");
	await press(page, '[data-dir="left"]');
	await expect(page.locator('[data-key="D4"]')).toHaveAccessibleName(/待機/);
	await expect(page.locator('[data-key="D5"]')).toHaveAccessibleName(/左へ1歩/);
	await expect(page.locator("#stepnum")).toHaveText("01");
	await home(page);
	await page.reload();
	await bindFacility(page);
	await expect(page.locator("#sector")).toHaveText("B4");
	await press(page, "#levels button:first-child");
	await expect(
		page.locator('#app:not([inert]) [data-key="D5"]'),
	).toHaveAccessibleName(/左へ1歩/);
});

test("keeps the chosen gate when changing a wait condition", async ({
	page,
}) => {
	const book = bookWithClears(rooms, second.rooms);
	await seedBook(page, book);
	await startChapter(page);
	await expect(page.locator("#sector")).toHaveText("B2");
	await press(page, "#levels button:nth-child(5)");
	await press(page, "#detail");
	await page.locator("#kind").selectOption("until");
	const gate = page.locator("#gateTarget");
	const condition = page.locator("#condition");
	await gate.selectOption("左");
	await condition.selectOption("closed");
	await expect(gate).toHaveValue("左");
	await press(page, "#form button");
	const first = '[data-key="A1"]';
	await expect(page.locator(first)).toHaveAccessibleName(/左扉が閉じる/);
	await press(page, first);
	await press(page, "#detail");
	await expect(gate).toHaveValue("左");
	await condition.selectOption("escaped");
	await condition.selectOption("open");
	await expect(gate).toHaveValue("左");
	await press(page, "#form button");
	await expect(page.locator(first)).toHaveAccessibleName(/左扉が開く/);
});

test("trims an expanded route from the sheet and only applies a valid plan", async ({
	page,
}) => {
	const book = newBook();
	for (const room of rooms.slice(0, 2))
		book.slots[0].best[room.stage.id] = {
			plan: room.solution,
			seed: 0,
			step: room.target,
		};
	book.slots[0].paused[rooms[2].stage.id] = {
		draft: {
			plan: {
				A: [
					{ kind: "go", x: 1, y: 6 },
					...Array(49).fill({ kind: "wait", steps: 1 }),
				],
				B: [],
			},
			seed: 0,
		},
		run: null,
		editing: null,
		selected: "A",
		speed: 1,
	};
	await seedBook(page, book);
	await startChapter(page);
	await enter(page, 2);
	await step(page);
	await press(page, "#edit");
	const next = '[data-key="A2"]';
	const remove = async (expected: RegExp) => {
		await press(page, next);
		await press(page, "#remove");
		await expect(page.locator("#error")).toBeHidden();
		await expect(page.locator(next)).toHaveAccessibleName(expected);
	};
	await remove(/下へ1歩/);
	await remove(/左へ1歩/);
	await press(page, "#apply");
	await expect(page.locator("#error")).toContainText("50命令");
	await remove(/1ステップ待機/);
	await press(page, "#apply");
	await expect(page.locator("#editActions")).toBeHidden();
	await expect(page.locator("#stepnum")).toHaveText("01");
	await step(page);
	await expect(page.locator("#stepnum")).toHaveText("02");
	await expect(page.locator(next)).toHaveAccessibleName(/1ステップ待機/);
});

test("keeps actor and coordinate inputs separate from gate waits in a four-person room", async ({
	page,
}) => {
	await seedBook(
		page,
		bookWithClears(rooms, second.rooms, roles.rooms, sync.rooms),
	);
	await startChapter(page);
	await expect(page.locator("#sector")).toHaveText("B4");
	await press(page, "#levels button:nth-child(5)");
	await press(page, "#detail");
	await page.locator("#kind").selectOption("until");
	const gate = page.locator("#gateTarget");
	const condition = page.locator("#condition");
	const actor = page.locator("#actorTarget");
	await gate.selectOption("中");
	await condition.selectOption("at");
	await expect(gate).toBeHidden();
	await actor.selectOption("D");
	await page.locator("#cx").fill("8");
	await page.locator("#cy").fill("3");
	await condition.selectOption("closed");
	await expect(gate).toHaveValue("中");
	await expect(actor).toBeHidden();
	await expect(page.locator("#cx")).toBeDisabled();
	await condition.selectOption("escaped");
	await expect(actor).toHaveValue("D");
	await condition.selectOption("at");
	await press(page, "#form button");
	await expect(page.locator('[data-key="A1"]')).toHaveAccessibleName(
		/D が \(8, 3\)/,
	);
});
