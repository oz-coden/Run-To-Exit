import {
	CanvasButton,
	CanvasLabel,
	CanvasSelect,
	CanvasTextInput,
	type CanvasButtonOptions,
	type CanvasLabelOptions,
	type CanvasStyle,
} from "@simpludify/web";
export const colors = {
	surface: 0x14262c,
	ink: 0x0b1a20,
	mint: 0x88f0c2,
	raised: 0x253c45,
	accent: 0x416c76,
	text: 0xecf5f4,
	muted: 0xb2c9ce,
};
const small: CanvasStyle = { fontSize: 14, color: colors.muted, shrink: 0 };
const control: CanvasStyle = {
	fontSize: 15,
	color: colors.text,
	radius: 6,
	minHeight: 44,
	padding: 8,
	background: colors.raised,
	shrink: 0,
};
export const label = (
	text: string | CanvasLabelOptions,
	style: CanvasStyle = {},
) => CanvasLabel(text, { ...small, ...style });
export const heading = (
	text: string,
	level: 1 | 2 = 2,
	style: CanvasStyle = {},
) =>
	label(
		{ text, role: "heading", level },
		{ fontSize: 20, color: colors.text, ...style },
	);
export const button = (
	text: string | CanvasButtonOptions,
	action: () => void,
	style: CanvasStyle = {},
) => CanvasButton(text, action, { ...control, ...style });
export const field = (name: string, value: string) => {
	const options = { label: name, value, inputMode: "numeric" as const };
	return CanvasTextInput(options, { ...control, width: "100%", height: 44 });
};
export const choose = <T extends string>(
	name: string,
	options: readonly (readonly [T, string])[],
	value: T,
) =>
	CanvasSelect(
		options.map(([value, label]) => ({ value, label })),
		{ label: name, value },
		{ ...control, width: "100%", height: 44 },
	);
