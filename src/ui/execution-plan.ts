import { CanvasColumn, type CanvasNode } from "@simpludify/web";
import { stage } from "../stage";
import { commandText, type Run, type Plan } from "../model";
import { label, button, colors } from "./widgets";

export type Mark = { actor: string; index: number };
// Log entries always refer to this immutable plan, even when a draft is being edited.
export function createExecutionPlan(
	read: () => { run: Run | null; highlighted: Mark | null },
) {
	const snapshot = CanvasColumn([], { gap: 6, shrink: 0 });

	const snapshotToggle = button("現在実行中の計画を表示", () => {
		snapshot.visible = !snapshot.visible;
		snapshotToggle.setText(
			snapshot.visible ? "現在実行中の計画を隠す" : "現在実行中の計画を表示",
		);
		renderSnapshot();
	});
	snapshot.visible = false;
	let snapshotPlan: Plan | undefined;
	let snapshotRendered = false;

	const snapshotRows = new Map<string, CanvasNode[]>();
	let marked: CanvasNode[] = [];
	function renderSnapshot(): void {
		if (!snapshot.visible) return;
		const { run, highlighted } = read();
		if (!snapshotRendered || snapshotPlan !== run?.plan) {
			snapshotRendered = true;
			snapshot.clear();
			snapshotRows.clear();
			marked = [];
			snapshotPlan = run?.plan;
			if (!run) snapshot.add(label("再生開始時に計画を固定します。"));
			else
				for (const person of stage.people) {
					const rows: CanvasNode[] = [];
					snapshotRows.set(person.id, rows);
					snapshot.add(label(`${person.id} ${person.name}`));
					for (const [index, c] of run.plan[person.id].entries()) {
						const node = label(`${index + 1}. ${commandText(c)}`);
						snapshot.add(node);
						rows.push(node);
					}
				}
		}

		for (const node of marked) node.setStyle({ color: colors.muted });
		marked = [];
		function mark(actor: string, index: number, color: number) {
			const node = snapshotRows.get(actor)?.[index];
			if (node) {
				node.setStyle({ color });
				marked.push(node);
			}
		}
		if (run) for (const p of run.state.people) mark(p.id, p.pc, 0x95e2c2);
		if (highlighted) mark(highlighted.actor, highlighted.index, 0xffd28c);
	}
	return {
		snapshot,
		snapshotToggle,
		render: renderSnapshot,
		reveal() {
			snapshot.visible = true;
			snapshotToggle.setText("現在実行中の計画を隠す");
		},
	};
}
