import {
	Actor,
	PointerClick,
	Renderable,
	Transform,
	type SceneContext,
} from "@simpludify/web";
import { chapter, unlocked, type Room } from "../chapter";

const positions = [
	[117, 118],
	[117, 325],
	[315, 221],
	[520, 118],
	[520, 325],
];
const tracts = [
	"M117 176V267",
	"M189 325H224V221H243",
	"M387 221H418V118H448",
	"M387 221H418V325H448",
];
const shell = [
	"M-71-51H-15V-61H44L71-34V45H42V57H-71Z",
	"M-71-52H71V53H8V63H-44L-71 36Z",
	"M-71-36L-46-61H46L71-36V36L46 61H-46L-71 36Z",
	"M-71-54H21V-63H55V-38H71V54H-44L-71 27Z",
	"M-71-52H46L71-27V54H-71Z",
];

function layout(count: number) {
	if (count === 2)
		return {
			points: [
				[197, 221],
				[443, 221],
			],
			paths: ["M268 221H372"],
		};
	return {
		points: positions.slice(0, count),
		paths: tracts.slice(0, count - 1),
	};
}
function moduleArt(
	point: number[],
	number: string,
	i: number,
	done: boolean,
	open: boolean,
	paused: boolean,
) {
	const [x, y] = point;
	const line = done ? "#82f3c5" : open ? "#ffcf84" : "#47616d";
	const interior = done ? "#195249" : open ? "#433928" : "#152c37";
	const badge = done
		? '<path d="M-8 0l5 5 11-11" stroke="#092a28" stroke-width="4" fill="none"/>'
		: paused
			? '<path stroke="#132631" stroke-width="4" d="M-4-6V6M4-6V6"/>'
			: open
				? '<path d="M-5-8L8 0-5 8Z" fill="#172b31"/>'
				: '<rect x="-7" y="-2" width="14" height="11" rx="2" fill="#99acb4"/><path d="M-4-2v-4a4 4 0 0 1 8 0v4" stroke="#99acb4" stroke-width="3" fill="none"/>';
	return `<g transform="translate(${x} ${y})">
  <path d="${shell[i]}" transform="translate(0 6)" fill="#060f17" stroke="#060f17" stroke-width="6"/>
  <path d="${shell[i]}" fill="${interior}" stroke="${line}" stroke-width="2.5"/>
  <path d="${shell[i]}" transform="scale(.91 .89)" fill="url(#mesh)" stroke="${line}" opacity=".46"/>
  <path d="M-57-24V-37H-40M55 21V38H38M-52 32h6m3 0h6m3 0h6M31-30h16" stroke="${line}" fill="none" stroke-width="3"/>
  <text x="-1" y="10" text-anchor="middle" font-size="43" font-weight="bold" fill="${open ? line : "#96aeb8"}">${number}</text>
  <circle cy="37" r="15" fill="${open ? line : "#213e4d"}" stroke="${line}"/>
  <g transform="translate(0 37)">${badge}</g>
 </g>`;
}

// The floor plan and its hit zones share the same logical world coordinates.
function diagram(area: typeof chapter, done: Set<string>, paused: Set<string>) {
	const { rooms } = area;
	const map = layout(rooms.length);
	const paths = map.paths
		.map((d, i) => {
			const connected = rooms[i + 1].requires.every((id) => done.has(id));
			return `<path d="${d}" stroke="#2b414c" stroke-width="24"/><path d="${d}" stroke="#0b1922" stroke-width="20"/><path d="${d}" stroke="${connected ? "#79e9c0" : "#3b5763"}" stroke-width="4" stroke-dasharray="${connected ? "none" : "6 6"}"/>`;
		})
		.join("");
	const blocks = rooms
		.map((room, i) =>
			moduleArt(
				map.points[i],
				room.stage.title.slice(0, 2),
				i,
				done.has(room.stage.id),
				unlocked(room, done),
				paused.has(room.stage.id),
			),
		)
		.join("");
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1120" viewBox="0 0 640 448" font-family="monospace">
 <defs>
 <pattern id="grid" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M20 0H0V20" fill="none" stroke="#1d3541"/><circle r="1.5" fill="#385966"/></pattern>
 <pattern id="mesh" width="7" height="7" patternUnits="userSpaceOnUse"><path d="M-1 1L1-1M0 7L7 0M6 8L8 6" stroke="#57737c" opacity=".4"/></pattern>
 <pattern id="vent" width="8" height="8" patternUnits="userSpaceOnUse"><path d="M2 0V8" stroke="#375463" stroke-width="4"/></pattern>
 </defs>
 <rect x="1" y="1" width="638" height="446" rx="14" fill="#10232e" stroke="#2a4653" stroke-width="2"/>
 <rect x="10" y="10" width="620" height="428" rx="6" fill="url(#grid)"/>
 <g stroke="#38505b" stroke-width="2" fill="none">
  <path d="M62 204H26v153h15M186 108h32V42h149v42h-80v51h65v26M187 130h78v-16M315 282v61h-57v54h132v-54h-51v-61M588 100h24v251h-24M450 340h-23v43h-37"/>
  <path d="M235 53h111v19H235ZM270 354h106v30H270ZM458 202h119v40H458Z" fill="url(#vent)"/>
  <circle cx="60" cy="218" r="15"/><circle cx="60" cy="218" r="6"/>
  <path d="M22 48V22h26M618 48V22h-26M22 400v26h26M618 400v26h-26" stroke="#7293a1" stroke-width="3" fill="none"/>
 </g>
 <g fill="none" stroke-linejoin="round">${paths}</g>
 ${blocks}
 <path d="M304 121l11-23 11 23-11-6Z" fill="#698999"/>
 <g fill="#8eafbb" font-size="13" letter-spacing="2"><text x="61" y="35">B${area.number} / ${area.code}</text><text x="519" y="423">RTE—0${area.number}</text></g>
 <path d="M56 415h120" stroke="#7293a1" stroke-width="6" stroke-dasharray="18 4"/>
 </svg>`;
	return {
		kind: "image" as const,
		url: "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg),
	};
}
export function createDiagram(
	context: SceneContext,
	enter: (room: Room) => void,
) {
	let active = chapter;
	const actor = context.add(new Actor({ id: "facility" }));
	actor.add(new Transform({ x: 320, y: 224 }));
	const art = actor.add(
		new Renderable({ width: 640, height: 448, color: 0xffffff }),
	);
	context.pointer.events.on(PointerClick, ({ world }) => {
		const i = layout(active.rooms.length).points.findIndex(
			([x, y]) => Math.abs(world.x - x) <= 72 && Math.abs(world.y - y) <= 61,
		);
		if (i !== -1) enter(active.rooms[i]);
	});
	return (area: typeof chapter, done: Set<string>, paused: Set<string>) => {
		active = area;
		art.source = diagram(area, done, paused);
	};
}
