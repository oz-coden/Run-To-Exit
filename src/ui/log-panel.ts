import {
	CanvasColumn,
	CanvasRow,
	CanvasScroll,
	type CanvasNode,
} from "@simpludify/web";
import type { LogEntry, Run } from "../model";
import { button, choose, heading, label, colors } from "./widgets";
const PAGE_SIZE = 80;
export function createLogs(onSelect: (entry: LogEntry) => void) {
	let logPage = 0;
	let run: Run | null = null;
	let selectedLog: LogEntry | undefined;
	const filter = choose(
		"ログ表示",
		[
			["important", "重要イベント"],
			["all", "すべて"],
		],
		"important",
	);
	const logItems = CanvasColumn([], { gap: 6, shrink: 0 });
	const logRange = label("");
	const previous = button("前の80件", () => {
		logPage--;
		renderLog(true);
	});
	const next = button("次の80件", () => {
		logPage++;
		renderLog(true);
	});
	const logScroll = CanvasScroll([logItems], { grow: 1, minHeight: 100 });
	const logs = CanvasScroll(
		[
			heading("実行ログ"),
			filter,
			label("イベントを選ぶと、関係するマスと実行時の命令を強調します。"),
			logRange,
			CanvasRow([previous, next], { gap: 8, shrink: 0 }),
			logScroll,
		],
		{ grow: 1, minWidth: 0, padding: 12, gap: 10, background: colors.surface },
	);
	filter.onChange(() => {
		logPage = 0;
		renderLog(true);
	});

	let shown = 0;
	const logButtons = new Map<LogEntry, CanvasNode>();
	function renderLog(reset = false): void {
		const entries = (filter.value === "all" ? run?.logs : run?.important) ?? [];
		logPage = Math.max(
			0,
			Math.min(logPage, Math.ceil(entries.length / PAGE_SIZE) - 1),
		);

		const start = logPage * PAGE_SIZE;
		const count = Math.min(PAGE_SIZE, entries.length - start);
		// Logs append until rewind, filter change or page navigation.
		if (reset || (shown === 0 && count > 0)) {
			logItems.clear();
			logButtons.clear();
			shown = 0;
		}
		for (let i = shown; i < count; i++) {
			const entry = entries[start + i];
			const node = button(
				`Step ${entry.step} ${entry.actors.join("・") || "SYS"}：${entry.text}`,
				() => focusLog(entry),
				{ fontSize: 14 },
			);
			logItems.add(node);
			logButtons.set(entry, node);

			if (entry === selectedLog) node.setStyle({ background: 0x685237 });
		}
		if (!count && reset)
			logItems.add(
				label(
					run
						? "重要イベントはまだありません。「すべて」で移動や待機を確認できます。"
						: "まだ実行していません。",
				),
			);

		shown = count;
		logRange.setText(
			`${entries.length}件 / ${count ? start + 1 : 0}〜${start + count}件（80件ずつ表示）`,
		);
		previous.enabled = logPage > 0;
		next.enabled = start + PAGE_SIZE < entries.length;
		if (reset) logScroll.scrollTo(0, 0);
	}

	function focusLog(entry: LogEntry) {
		if (selectedLog)
			logButtons.get(selectedLog)?.setStyle({ background: colors.raised });
		selectedLog = entry;
		logButtons.get(entry)?.setStyle({ background: 0x685237 });
		onSelect(entry);
	}
	return {
		nodes: { logs, logItems, logScroll, logRange, filter, previous, next },
		render(current: Run | null, reset = false) {
			if (current !== run) {
				logPage = 0;
				reset = true;
			}
			if (reset) selectedLog = undefined;
			run = current;
			renderLog(reset);
		},
	};
}
