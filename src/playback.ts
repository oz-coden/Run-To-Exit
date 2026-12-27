import { futurePlan, replayTo, reviseRun } from "./timeline";
import { StepClock } from "@simpludify/simulation";
import {
	initialWorld,
	startRun,
	stepRun,
	rewindRun,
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
	get editing() {
		return this.revision;
	}
	restore(run: Run | null, speed: number, editing: Plan | null) {
		this.pause();
		this.speed = speed;
		this.current = run;
		this.notify("reset");
		if (editing) {
			this.revision = editing;
			this.notify("editing");
		}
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
		if (apply) this.current = reviseRun(this.current, this.revision);
		this.revision = undefined;
		this.notify(apply ? "revised" : "editing");
	}
	constructor(
		readonly stage: Stage,
		private readonly draft: () => { plan: Plan; seed: number },
		private readonly notify: (change: PlaybackChange) => void,
	) {
		this.initial = initialWorld(stage);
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
		const { plan, seed } = this.draft();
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
