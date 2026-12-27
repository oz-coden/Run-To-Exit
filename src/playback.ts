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

export type PlaybackChange = "reset" | "rewind" | "controls" | "step" | "limit";

/** Own the live clock and the selected attempt independently of Canvas. */
export class Playback {
	private readonly clock = new StepClock({ interval: 0.65, paused: true });
	private readonly initial: World;
	private current: Run | null = null;
	constructor(
		private readonly stage: Stage,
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
		this.start();
		this.clock.paused = false;
		this.notify("reset");
	}
	toggle() {
		if (!this.current) return this.restart();
		if (this.current.conflict || this.world.cleared) return;
		this.clock.paused = !this.clock.paused;
		this.clock.reset();
		this.notify("controls");
	}
	step() {
		this.clock.step(() => this.tick(false));
	}
	rewind() {
		if (!this.current || !rewindRun(this.current)) return;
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
