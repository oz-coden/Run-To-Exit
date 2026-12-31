export const $ = <T extends HTMLElement = HTMLElement>(id: string) =>
	document.getElementById(id) as T;
export const btn = (id: string) => $<HTMLButtonElement>(id);
export const val = (id: string) =>
	$<HTMLInputElement | HTMLSelectElement>(id).value;
export const dialog = $<HTMLDialogElement>("dialog");
const paths: Record<string, string> = {
	map: "M3 5l6-2 6 2 6-2v16l-6 2-6-2-6 2zM9 3v16m6-14v16",
	sliders:
		"M3 7h8m4 0h6M3 17h3m4 0h11M15 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M10 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
	help: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M9 9a3 3 0 1 1 4 2.8q-1 .4-1 2M12 17h.05",
	expand: "M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6",
	shrink: "M9 3v6H3m18 0h-6V3m0 18v-6h6M3 15h6v6",
	left: "M20 12H4m7-7-7 7 7 7",
	right: "M4 12h16m-7-7 7 7-7 7",
	up: "M12 20V4M5 11l7-7 7 7",
	down: "M12 4v16m-7-7 7 7 7-7",
	x: "M6 6l12 12M6 18 18 6",
	play: "M6 4l13 8-13 8z",
	pause: "M6 4h3v16H6zm9 0h3v16h-3z",
	step: "M5 5l10 7-10 7zM19 5v14",
	back: "M4 10h10c8 0 8 10 0 10H9M10 4l-6 6 6 6",
	reset: "M3 4v6h6M3.5 10a9 9 0 1 1 .4 6",
	log: "M3 12a9 9 0 1 0 9-9M3 5v6h6m3-3v5l3 2",
	rewind: "M19 5 9 12l10 7ZM5 5v14",
	list: "M9 5h12M9 12h12M9 19h12M3 5h1M3 12h1M3 19h1",
	star: "m12 2 3.1 6.35 7 .99-5.05 4.95 1.18 6.97L12 18l-6.23 3.26 1.18-6.97L1.9 9.34l7-.99Z",
	exit: "M14 8V3H3v18h11v-5M9 12h13m-4-4 4 4-4 4",
};
export function icon(name: string) {
	const fill = ["play", "pause", "step", "rewind"].includes(name)
		? 'fill="currentColor"'
		: "";
	return `<svg aria-hidden="true" viewBox="0 0 24 24"><path ${fill} d="${paths[name]}"/></svg>`;
}
export const pad = (n: number) => String(n).padStart(2, "0");

function notify(id: string, message: string) {
	const target = $(id);
	target.textContent = message;
	target.hidden = !message;
}
export function warn(message = "") {
	const inside = dialog.open;
	notify(inside ? "modalError" : "error", message);
	if (message) {
		if (inside) dialog.scrollTop = 0;
		else $("error").scrollIntoView({ block: "nearest" });
	}
}
export function showStorage(message: string) {
	notify("storage", message);
}
export function guard(action: () => void) {
	try {
		warn();
		action();
	} catch (e) {
		warn(e instanceof Error ? e.message : String(e));
	}
}
export function click(id: string, action: () => void, signal?: AbortSignal) {
	const node = btn(id);
	node.addEventListener("click", () => guard(action), { signal });
}

function icons(container: ParentNode) {
	for (const el of container.querySelectorAll<HTMLButtonElement>(
		"[data-icon]",
	)) {
		el.insertAdjacentHTML("afterbegin", icon(el.dataset.icon!));
	}
}
export function setupUI() {
	icons(document);
	click("close", () => dialog.close());
	dialog.addEventListener("click", (e) => {
		if (e.target !== dialog) return;
		const b = dialog.getBoundingClientRect();
		if (
			e.clientX < b.left ||
			e.clientX > b.right ||
			e.clientY < b.top ||
			e.clientY > b.bottom
		)
			dialog.close();
	});
	dialog.addEventListener("close", () => {
		if (!dialog.open) $("modalBody").replaceChildren();
	});
}
export function modal(title: string, markup: string) {
	notify("modalError", "");
	$("modalTitle").textContent = title;
	$("modalBody").innerHTML = markup;
	if (!dialog.open) dialog.showModal();
	dialog.scrollTop = 0;
}

export function shell(
	view: "facility" | "puzzle",
	code: string,
	title: string,
	hint: string,
) {
	const home = view === "facility";
	if (!home) {
		$("changeChapter").hidden = true;
		$("changeChapter").onclick = null;
	}
	$("app").dataset.view = view;
	for (const id of ["log", "detail", "time"]) $(id).hidden = home;
	for (const id of ["slot", "progress", "levels"]) $(id).hidden = !home;
	$("sector").textContent = code;
	$("title").textContent = title;
	$("hint").textContent = hint;
	$("planTitle").textContent = home ? "区画を選択" : "行動計画";
	btn("home").innerHTML = home ? "セーブ管理" : icon("map") + "施設図";
	$("gate").textContent = "";
	$("phase").dataset.alert = "no";
	$("levels").replaceChildren();
	const controls = $("controls");
	controls.replaceChildren();
	if (!home) {
		controls.append($<HTMLTemplateElement>("puzzle").content.cloneNode(true));
		icons(controls);
	}
	warn();
}
