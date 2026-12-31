import {
	Action,
	defineActions,
	Actor,
	Box,
	PointerClick,
	Renderable,
	type ShapeActor,
	SpriteSheet,
	Tilemap,
	Transform,
	Tween,
	Easing,
	type TweenPlayback,
	type SceneContext,
} from "@simpludify/web";
import { same, type Point, type Stage, type World } from "./model";
import { pressed } from "./model/sensors";
import { spriteIndex } from "./ui/traits";
import { blueprint } from "./ui/blueprint";
export const TILE = 48;
const tiles = SpriteSheet.grid(
	new URL("./assets/tiles.svg", import.meta.url).href,
	{
		frameWidth: 48,
		frameHeight: 48,
		names: {
			floor: 0,
			wall: 1,
			s1: 2,
			s2: 3,
			closed: 4,
			open: 5,
			exit: 6,
			plate: 7,
			held: 8,
			crate: 9,
			narrow: 10,
			heavy: 11,
		},
	},
);
const peopleSheet = SpriteSheet.grid(
	new URL("./assets/people.svg", import.meta.url).href,
	{ frameWidth: 48, frameHeight: 48 },
);
type Tile =
	| "floor"
	| "wall"
	| "s1"
	| "s2"
	| "closed"
	| "open"
	| "exit"
	| "plate"
	| "held"
	| "narrow";
export class Board {
	private readonly size: number;
	private readonly map: Tilemap<Tile>;
	private readonly people = new Map<
		string,
		{ actor: Actor; position: Transform; visual: Renderable }
	>();
	private readonly crates: Transform[] = [];
	private readonly outlines: ShapeActor[] = [];
	private readonly paths = new Map<
		string,
		{ from: Point; to: Point; escaped: boolean }
	>();
	private state: World;
	private selected: string;
	private progress = 1;
	private animation?: TweenPlayback;
	private cursor: Point;
	constructor(
		private readonly context: SceneContext,
		private readonly stage: Stage,
		initial: World,
		select: (id: string) => void,
		pick: (point: Point) => void,
		canTarget: () => boolean,
		floor: number,
	) {
		this.state = initial;
		this.selected = stage.people[0].id;
		this.cursor = { ...stage.exits[0] };
		const size = (this.size = stage.rows[0].length <= 9 ? 66 : TILE);
		const x = (640 - stage.rows[0].length * size) / 2;
		const y = (448 - stage.rows.length * size) / 2;
		blueprint(context, stage, size, x, y, floor);
		this.map = new Tilemap<Tile>({
			id: "building",
			sheet: tiles,
			tiles: {
				width: stage.rows[0].length,
				height: stage.rows.length,
				get: (x, y) => (stage.rows[y][x] === "#" ? "wall" : "floor"),
			},
			tileWidth: size,
			tileHeight: size,
			x,
			y,
		}).place(context.scene);
		stage.narrow?.forEach((p) => this.map.set(p.x, p.y, "narrow"));
		stage.switches.forEach((s, i) =>
			this.map.set(s.x, s.y, i === 0 ? "s1" : "s2"),
		);
		stage.exits.forEach((e) => this.map.set(e.x, e.y, "exit"));
		stage.doors.forEach((door, i) =>
			this.map.set(door.x, door.y, initial.doors[i].open ? "open" : "closed"),
		);
		for (const b of stage.boxes) {
			const actor = new Actor({ id: "crate-" + b.id });
			this.crates.push(actor.add(new Transform()));
			actor.add(
				new Renderable({
					width: size * 0.8,
					height: size * 0.8,
					source: tiles.get(b.heavy ? 11 : 9),
					zIndex: 3,
				}),
			);
			context.add(actor);
		}
		for (const p of stage.people) {
			const actor = new Actor({ id: `person-${p.id}` });
			const position = actor.add(new Transform());
			const visual = actor.add(
				new Renderable({
					width: size - 2,
					height: size - 2,
					source: peopleSheet.get(spriteIndex(p.id)),
					zIndex: 4,
				}),
			);
			context.add(actor);
			this.people.set(p.id, { actor, position, visual });
		}
		for (let i = 0; i < 16; i++) {
			const edge = Box({
				width: size - 2,
				height: 3,
				color: 0xf0ce8a,
				visible: false,
				zIndex: 5,
			});
			this.outlines.push(context.add(edge));
		}
		context.pointer.events.on(PointerClick, (event) => {
			const cell = this.map.worldToTile(event.world.x, event.world.y);
			if (!cell) return;
			const person = this.state.people.find((p) => !p.escaped && same(p, cell));
			if (person) select(person.id);
			this.cursor = { x: cell.x, y: cell.y };
			pick(this.cursor);
		});
		const keys = defineActions({
			Left: Action.button(),
			Right: Action.button(),
			Up: Action.button(),
			Down: Action.button(),
			Confirm: Action.button(),
		});
		const controls = context.actions(keys, {
			Left: { keys: ["ArrowLeft"] },
			Right: { keys: ["ArrowRight"] },
			Up: { keys: ["ArrowUp"] },
			Down: { keys: ["ArrowDown"] },
			Confirm: { keys: ["Enter", "Space"] },
		});
		for (const [action, dx, dy] of [
			[keys.Left, -1, 0],
			[keys.Right, 1, 0],
			[keys.Up, 0, -1],
			[keys.Down, 0, 1],
		] as const)
			controls.onPressed(action, () => {
				if (!canTarget()) return;
				this.cursor = {
					x: Math.max(0, Math.min(this.map.width - 1, this.cursor.x + dx)),
					y: Math.max(0, Math.min(this.map.height - 1, this.cursor.y + dy)),
				};
				pick(this.cursor);
			});
		controls.onPressed(keys.Confirm, () => {
			if (!canTarget()) return;
			const person = this.state.people.find(
				(p) => !p.escaped && same(p, this.cursor),
			);
			if (person) select(person.id);
			pick(this.cursor);
		});
		this.sync(initial, false);
	}
	sync(state: World, animate: boolean, duration = 0.24): void {
		// Finish an interrupted display transition before replacing its immutable endpoints.
		this.animation?.finish();
		const previous = this.state;
		// World transactions preserve the stage roster and door order.
		for (const [index, p] of state.people.entries()) {
			const old = previous.people[index];
			this.paths.set(p.id, {
				from: this.map.tileToWorld(old.x, old.y, { center: true }),
				to: this.map.tileToWorld(p.x, p.y, { center: true }),
				escaped: old.escaped,
			});
		}
		for (const pad of this.stage.plates ?? [])
			this.map.set(
				pad.x,
				pad.y,
				pressed(pad, state.people, state.boxes) ? "held" : "plate",
			);
		for (const [i, box] of state.boxes.entries()) {
			const old = previous.boxes[i];
			this.paths.set("crate-" + box.id, {
				from: this.map.tileToWorld(old.x, old.y, { center: true }),
				to: this.map.tileToWorld(box.x, box.y, { center: true }),
				escaped: false,
			});
		}
		this.state = state;
		this.progress = animate ? 0 : 1;
		if (animate) {
			this.animation = this.context.scene.presentationTweens.play(
				Tween.to(
					Tween.bind({
						target: this,
						key: "progress",
						owner: this.context.scene,
						read: () => this.progress,
						write: (value) => {
							this.progress = value;
							this.draw();
						},
					}),
					1,
					{ from: 0, duration, easing: Easing.InOutCubic },
				),
			);
		}
		for (const [index, door] of this.stage.doors.entries()) {
			const { open } = state.doors[index];
			if (previous.doors[index].open !== open)
				this.map.set(door.x, door.y, open ? "open" : "closed");
		}
		this.draw();
	}
	select(id: string): void {
		this.selected = id;
		this.draw();
	}
	focus(cells: Point[] = []): void {
		this.outlines.forEach((o) => (o.visual.visible = false));
		const selected = this.state.people.find(
			(p) => p.id === this.selected && !p.escaped,
		);
		const d = this.size - 3;
		const targets = [...(selected ? [selected] : []), ...cells].slice(0, 4);
		targets.forEach((p, i) => {
			if (p.x < 0 || p.y < 0 || p.x >= this.map.width || p.y >= this.map.height)
				return;
			const { x: cx, y: cy } = this.map.tileToWorld(p.x, p.y, { center: true });
			[
				[cx, cy - d / 2, d, 3],
				[cx, cy + d / 2, d, 3],
				[cx - d / 2, cy, 3, d],
				[cx + d / 2, cy, 3, d],
			].forEach(([x, y, w, h], j) => {
				const { transform, visual } = this.outlines[i * 4 + j];
				transform.x = x;
				transform.y = y;
				visual.width = w;
				visual.height = h;
				visual.visible = true;
				visual.color = i === 0 && selected ? 0x96f8cf : 0xffab8d;
			});
		});
	}
	private draw(): void {
		const alpha = this.progress;
		for (const [i, b] of this.state.boxes.entries()) {
			const { from, to } = this.paths.get("crate-" + b.id)!;
			this.crates[i].x = from.x + (to.x - from.x) * alpha;
			this.crates[i].y = from.y + (to.y - from.y) * alpha;
		}
		for (const p of this.state.people) {
			const old = this.paths.get(p.id)!,
				view = this.people.get(p.id)!;
			view.position.x = old.from.x + (old.to.x - old.from.x) * alpha;
			view.position.y = old.from.y + (old.to.y - old.from.y) * alpha;
			view.visual.visible = !p.escaped || (!old.escaped && alpha < 1);
			view.visual.opacity = p.escaped ? 1 - alpha : 1;
		}
	}
}
