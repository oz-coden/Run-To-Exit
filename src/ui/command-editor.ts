import { commandText, type Point, type Run } from "../model";
import { draftCodec } from "../plans";
import type { Playback } from "../playback";
import type { Timeline } from "./timeline";
import { commandForm } from "./command-form";
import { $, click, dialog, guard, icon, modal, pad } from "./widgets";

export interface Mark {
	actor: string;
	index: number;
	step: number;
}

// Read only the fixed plan. A newer restart draft may have unrelated commands.
function describeStep(run: Run) {
	if (run.state.cleared) return "全員脱出！";
	const conflict = run.conflict;
	if (conflict) {
		const actions = conflict.commands.map(({ actor, index, command }) =>
			command
				? `${actor} 命令${index + 1} · ${commandText(command)}`
				: `${actor} 命令なし`,
		);
		return [
			`${conflict.step}手目で停止 · ${conflict.message}`,
			...actions,
		].join("\n");
	}
	const actions = run.state.people.map((person) => {
		const { id, pc, progress } = person;
		if (person.escaped) return id + " 脱出済み";
		const c = run.plan[id][pc];
		if (!c) return id + " 命令なし";
		const remaining =
			c.kind === "move"
				? { ...c, count: c.count - progress }
				: c.kind === "wait"
					? { ...c, steps: c.steps - progress }
					: c;
		return id + " " + commandText(remaining);
	});
	return [`次の${run.state.step + 1}手目`, ...actions].join("\n");
}

export function editCommands(
	p: Playback,
	timeline: Timeline,
	target: Point | undefined,
	mark?: Mark,
) {
	const { stage, run, editing } = p;
	const codec = draftCodec(stage);
	function show(snapshot: boolean) {
		const person = timeline.selected;
		const commands = () => (snapshot ? run!.plan : p.editablePlan)[person];
		modal(
			snapshot
				? "実行中の命令"
				: editing
					? "続きの命令"
					: run
						? "次回用の下書き"
						: "詳細な命令",
			`
   <div class="pair" id="people"></div>
   ${run && !editing ? `<button class="entry" id="switchPlan">${snapshot ? "次回用の下書きを編集" : "実行中の命令を確認"}</button>` : ""}
   ${snapshot ? '<p id="positions"></p><p id="upcoming"></p>' : '<form id="form" novalidate></form>'}
   <h3 id="listTitle"></h3><div id="rows"></div>
   ${
			editing
				? ""
				: `<div class="pair">
    ${snapshot ? '<button id="copyPlan">実行計画を下書きにコピー</button>' : '<button id="save">計画を保存</button><button id="restore">計画を読込</button>'}
   </div><p role="status" id="saveStatus"></p>`
		}`,
		);
		for (const actor of stage.people) {
			const b = document.createElement("button");
			b.setAttribute("aria-pressed", String(actor.id === person));
			b.textContent = actor.id + " " + actor.name;
			b.disabled = !p.canEdit(actor.id);
			b.onclick = () => {
				timeline.choose(actor.id);
				show(snapshot);
				$("people")
					.querySelector<HTMLButtonElement>("[aria-pressed=true]")
					?.focus();
			};
			$("people").append(b);
		}
		if (run && !editing)
			click("switchPlan", () => {
				show(!snapshot);
				$("switchPlan").focus();
			});
		if (snapshot && run) {
			$("upcoming").textContent = describeStep(run);
			$("positions").textContent = p.world.people
				.map((a) => a.id + " " + (a.escaped ? "脱出済み" : `(${a.x}, ${a.y})`))
				.join("　");
			click("copyPlan", () => {
				timeline.load(run.plan, run.seed);
				show(false);
				$("saveStatus").textContent = "実行計画を下書きにコピーしました。";
			});
		} else {
			commandForm(stage, person, target, timeline.picked, (item) => {
				timeline.add(item, false);
				dialog.close();
			});
			if (!editing) {
				click("save", () => {
					try {
						codec.save(localStorage, p.draft.plan, p.draft.seed);
					} catch {
						throw Error(
							"保存できませんでした。ブラウザの保存設定を確認してください。",
						);
					}
					$("saveStatus").textContent = "このブラウザに下書きを保存しました。";
				});
				click("restore", () => {
					try {
						const saved = codec.load(localStorage);
						if (!saved) {
							$("saveStatus").textContent = "保存された計画はありません。";
							return;
						}
						timeline.load(saved.plan, saved.seed);
					} catch {
						throw Error("読み込めませんでした。下書きはそのままです。");
					}
					show(false);
					$("saveStatus").textContent = "下書きを復元しました。";
				});
			}
		}
		function renderRows() {
			const list = commands();
			$("listTitle").textContent = "命令一覧 · " + list.length + "件";
			const rows = $("rows");
			rows.replaceChildren();
			if (!list.length) rows.textContent = "まだ命令はありません。";
			list.forEach((item, index) => {
				const row = document.createElement("div");
				row.className = "line";
				const label = document.createElement("span");
				label.textContent = pad(index + 1) + "　" + commandText(item);
				row.append(label);
				if (snapshot) {
					const current = p.world.people.find((a) => a.id === person);
					if (current?.pc === index && !current.escaped)
						row.setAttribute("aria-current", "step");
					if (mark?.actor === person && mark.index === index)
						row.classList.add("highlight");
				} else
					for (const [delta, title, symbol] of [
						[-1, "上へ移動", "up"],
						[1, "下へ移動", "down"],
						[0, "削除", "x"],
					] as const) {
						const b = document.createElement("button");
						b.innerHTML = icon(symbol);
						b.setAttribute("aria-label", `命令 ${index + 1} を${title}`);
						b.disabled = !list[index + delta];
						b.onclick = () =>
							guard(() => {
								const next = list.slice(),
									[removed] = next.splice(index, 1);
								if (delta) next.splice(index + delta, 0, removed);
								const top = dialog.scrollTop;
								const replacing = !!timeline.picked;
								timeline.setCommands(next);
								if (replacing) show(false);
								else renderRows();
								dialog.scrollTop = top;
								const at = Math.min(next.length - 1, index + delta);
								const focus =
									$("rows").children[at]?.querySelector<HTMLButtonElement>(
										"button:enabled",
									);
								(focus ?? $("form").querySelector("button")!).focus();
							});
						row.append(b);
					}
				rows.append(row);
			});
			if (snapshot)
				rows.querySelector(".highlight")?.scrollIntoView({ block: "center" });
		}
		renderRows();
	}
	show(!!run && !editing);
}
