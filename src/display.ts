// The game chooses layout from its usable area, including in split-screen windows.
export function layoutFor(width: number, height: number) {
  // Allow space for at least two controls per row next to the board.
  // Keep a stacked, scrollable fallback for narrower viewports.
  if (width >= 470 && width > height && height < 660) return "landscape";
  if (height < 460) return "short";
  return width < 850 ? "compact" : "wide";
}

export type FullscreenState = "unavailable" | "windowed" | "fullscreen";

export function fullscreenControl(
  surface: HTMLElement,
  render: (state: FullscreenState, pending: boolean, failed: boolean) => void,
) {
  const doc = surface.ownerDocument;
  let pending = false, disposed = false;
  function state(): FullscreenState {
    if (doc.fullscreenElement === surface) return "fullscreen";
    if (doc.fullscreenElement || !doc.fullscreenEnabled ||
        typeof surface.requestFullscreen !== "function" ||
        typeof doc.exitFullscreen !== "function") return "unavailable";
    return "windowed";
  }
  function refresh(failed = false) {
    if (!disposed) render(state(), pending, failed);
  }
  const changed = () => refresh();
  doc.addEventListener("fullscreenchange", changed);
  refresh();
  return {
    async toggle() {
      const current = state();
      if (pending || disposed || current === "unavailable") return;
      pending = true;
      let failed = false;
      try {
        const result = current === "fullscreen"
          ? doc.exitFullscreen()
          : surface.requestFullscreen({ navigationUI: "hide" });
        refresh();
        await result;
      } catch {
        failed = true;
      } finally {
        pending = false;
        refresh(failed);
      }
    },
    dispose() {
      disposed = true;
      doc.removeEventListener("fullscreenchange", changed);
    },
  };
}
