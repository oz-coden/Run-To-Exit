import {
	Actor,
	Renderable,
	Transform,
	type SceneContext,
} from "@simpludify/web";
import type { Stage } from "../model";

// Draw the fixed shell below the interactive tiles. The same cell size and
// origin position both layers, including in rooms with large areas of wall.
export function blueprint(
	context: SceneContext,
	stage: Stage,
	tile: number,
	x: number,
	y: number,
	floorNumber: number,
) {
	const walls: string[] = [];
	const floor = (i: number, j: number) => stage.rows[j]?.[i] === ".";
	for (let j = 0; j < stage.rows.length; j++) {
		for (let i = 0; i < stage.rows[j].length; i++) {
			if (!floor(i, j)) continue;
			const left = i * tile,
				top = j * tile;
			if (!floor(i, j - 1)) walls.push(`M${left} ${top}h${tile}`);
			if (!floor(i, j + 1)) walls.push(`M${left} ${top + tile}h${tile}`);
			if (!floor(i - 1, j)) walls.push(`M${left} ${top}v${tile}`);
			if (!floor(i + 1, j)) walls.push(`M${left + tile} ${top}v${tile}`);
		}
	}
	const vents = (x: number, y: number, w: number) =>
		`<g transform="translate(${x} ${y})"><rect width="${w}" height="26" fill="#0b1f2a" stroke="#3a5563" rx="3"/><rect x="6" y="6" width="${w - 12}" height="14" fill="url(#grille)"/></g>`;
	const horizontal = stage.rows.length <= 6;
	const ventY = stage.rows.length === 5 ? 109 : 62;
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1120" viewBox="0 0 640 448" font-family="monospace">
	<defs>
		<pattern id="grid" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M20 0H0V20" fill="none" stroke="#1a3443"/><circle r="1.25" fill="#335160"/></pattern>
		<pattern id="grille" width="7" height="8" patternUnits="userSpaceOnUse"><path d="M2 0v8" stroke="#345361" stroke-width="3"/></pattern>
		<pattern id="hatch" width="10" height="10" patternUnits="userSpaceOnUse"><path d="M0 10L10 0" stroke="#4d6d79" stroke-width="3"/></pattern>
	</defs>
	<rect x="1" y="1" width="638" height="446" rx="16" fill="#10232e" stroke="#2c4b5b" stroke-width="2"/>
	<rect x="10" y="10" width="620" height="428" fill="url(#grid)" rx="8"/>
	<g fill="none" stroke="#2c4958" stroke-width="2">
		<path d="M46 70H88V50H213V114H180V163H37V340H90V396H229V380H325V397H545V314H600V103H506V60H365V138H307V50H269"/>
		<path d="M52 82H104V62H201V101H168V151H70M50 340V243H128V367H245V347H416V316H480V374H525V298H585V155H493V71H381V155H321"/>
		<circle cx="72" cy="108" r="14"/><circle cx="72" cy="108" r="5"/><circle cx="560" cy="352" r="15"/><circle cx="560" cy="352" r="6"/>
	</g>
	${horizontal ? vents(113, ventY, 120) + vents(417, ventY, 93) + vents(112, 332, 92) + vents(397, 332, 126) : ""}
	<g stroke="#6c8e9c" stroke-width="2.5" fill="none"><path d="M22 48V22H46M594 22H618V48M22 400V426H46M594 426H618V400"/></g>
	<g fill="#96b9c6" font-size="13" letter-spacing="2"><text x="58" y="34">B${floorNumber} / SECTOR ${stage.title.split(" ")[0]}</text><text x="506" y="422">RTE — 0${floorNumber}</text></g>
	<path d="M58 417h100" stroke="#608593" stroke-dasharray="16 4" stroke-width="5"/>
	<path d="M571 21l10 21-10-6-10 6Z" fill="#85a8b4"/>
	<g transform="translate(${x} ${y})" fill="none" stroke-linecap="square">
		<path d="${walls.join("")}" transform="translate(0 6)" stroke="#071720" stroke-width="30"/>
		<path d="${walls.join("")}" stroke="#57788a" stroke-width="26"/>
		<path d="${walls.join("")}" stroke="#213f50" stroke-width="23"/>
		<path d="${walls.join("")}" stroke="url(#hatch)" stroke-width="22"/>
		<path d="${walls.join("")}" stroke="#7598a6" stroke-width="9"/>
		<path d="${walls.join("")}" stroke="#172c38" stroke-width="6"/>
	</g>
	</svg>`;
	const actor = context.add(new Actor({ id: "room-shell" }));
	actor.add(new Transform({ x: 320, y: 224 }));
	actor.add(
		new Renderable({
			width: 640,
			height: 448,
			color: 0xffffff,
			zIndex: -1,
			source: {
				kind: "image",
				url: "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg),
			},
		}),
	);
}
