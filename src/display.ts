// The game chooses layout from its usable area, including in split-screen windows.
export function layoutFor(width: number, height: number) {
  // Allow space for at least two controls per row next to the board.
  // Keep a stacked, scrollable fallback for narrower viewports.
  if (width >= 470 && width > height && height < 660) return "landscape";
  if (height < 460) return "short";
  return width < 850 ? "compact" : "wide";
}
