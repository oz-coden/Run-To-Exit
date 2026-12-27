import { futurePlan, replayTo, reviseRun, sameProgram } from "./timeline";
import { commandLimit, type Program } from "./plans";
import { StepClock } from "@simpludify/simulation";
import {
	initialWorld,
	startRun,
	stepRun,
	rewindRun,
	type Command,
	type Plan,
	type Stage,
	type Run,
	type World,
} from "./model";

export type PlaybackChange =
	"reset" | "rewind" | "controls" | "editing" | "revised" | "step" | "limit";

/** Own the live clock and the selected attempt independently of Canvas. */
export class Playback {
	private readonly clock = new StepClock({ interval: 0.65, paused: true });
	private readonly initial: World;
	private current: Run | null = null;
	private revision: Plan | undefined;
	private restartDraft: Program;
	constructor(
		readonly stage: Stage,
		draft: Program,
		private readonly notify: (change: PlaybackChange) => void,
	) {
		this.initial = initialWorld(stage);
		this.restartDraft = structuredClone(draft);
	}
	get draft() {
		return this.restartDraft;
	}
	get draftChanged() {
		const run = this.current;
		if (!run) return false;
		const { plan, seed } = this.draft;
		return (
			seed !== run.seed ||
			this.stage.people.some(({ id }) => !sameProgram(run.plan[id], plan[id]))
		);
	}
	get editing() {
		return this.revision;
	}
	get editablePlan() {
		return this.revision ?? this.draft.plan;
	}
	canEdit(id: string) {
		const person = this.world.people.find((p) => p.id === id);
		return !!person && (!this.revision || !person.escaped);
	}
	setCommands(id: string, items: Command[]) {
		if (!this.canEdit(id)) throw new Error("この人物は編集できません。");
		// A route expanded into individual turns can temporarily exceed the
		// limit. Keep deletion and reordering available until it fits again.
		if (
			items.length > commandLimit &&
			(!this.revision || items.length > this.revision[id].length)
		)
			throw new Error(`1人につき${commandLimit}命令まで追加できます。`);
		this.editablePlan[id] = items;
	}
	loadDraft(plan: Plan, seed = 0) {
		if (this.revision) return false;
		this.restartDraft = { plan: structuredClone(plan), seed };
		return true;
	}
	restore(run: Run | null, speed: number, editing: Plan | null) {
		this.pause();
		this.speed = speed;
		this.current = run;
		this.revision = editing ?? undefined;
		this.notify("reset");
	}
	beginEdit() {
		if (!this.current || this.world.cleared || this.editing) return;
		this.pause();
		this.clock.reset();
		this.revision = futurePlan(this.current);
		this.notify("editing");
	}
	finishEdit(apply: boolean) {
		if (!this.current || !this.revision) return;
		if (apply) {
			// Validate and replay before changing either plan. A separately
			// edited draft still belongs to the next restart.
			const next = reviseRun(this.current, this.revision);
			if (next !== this.current && !this.draftChanged)
				this.restartDraft = { plan: structuredClone(next.plan), seed: next.seed };
			this.current = next;
		}
		this.revision = undefined;
		this.notify(apply ? "revised" : "editing");
	}
	get run() {
		return this.current;
	}
	get world() {
		return this.current?.state ?? this.initial;
	}
	get speed() {
		return this.clock.speed;
	}
	set speed(value: number) {
		this.clock.speed = value;
		this.clock.reset();
	}
	get paused() {
		return this.clock.paused;
	}
	pause() {
		this.clock.paused = true;
	}
	private start() {
		const { plan, seed } = this.draft;
		this.current = startRun(this.stage, plan, seed);
		this.clock.reset();
		return this.current;
	}
	restart() {
		if (this.editing) return;
		this.start();
		this.clock.paused = false;
		this.notify("reset");
	}
	toggle() {
		if (this.editing) return;
		if (!this.current) return this.restart();
		if (this.current.conflict || this.world.cleared) return;
		this.clock.paused = !this.clock.paused;
		this.clock.reset();
		this.notify("controls");
	}
	step() {
		if (this.editing) return;
		this.clock.step(() => this.tick(false));
	}
	rewind() {
		if (!this.current || this.editing) return;
		this.seek(this.world.step - Number(!this.current.conflict));
	}
	seek(target: number) {
		const run = this.current;
		if (
			!run ||
			this.editing ||
			!Number.isSafeInteger(target) ||
			target < 0 ||
			target > run.state.step ||
			(target === run.state.step && !run.conflict)
		)
			return;
		if (run.conflict) rewindRun(run);
		while (run.state.step > target && run.history.canUndo) rewindRun(run);
		if (run.state.step > target) this.current = replayTo(run, target);
		this.pause();
		this.clock.reset();
		this.notify("rewind");
	}
	advance(seconds: number) {
		this.clock.advance(seconds, () => this.tick(true));
	}
	private tick(automatic: boolean) {
		const run = this.current ?? this.start();
		if (run.conflict || run.state.cleared) return;
		stepRun(run);
		const finished = !!run.conflict || run.state.cleared;
		const limit = automatic && !finished && run.state.step % 200 === 0;
		if (finished || limit) this.pause();
		this.notify(limit ? "limit" : "step");
	}
}
