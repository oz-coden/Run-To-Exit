// Never mix preview records or preferences with the campaign on the same origin.
const previews: Record<string, string> = {
  crew: "run-to-exit-crew-preview",
  roles: "run-to-exit-chapter3-preview",
  sync: "run-to-exit-chapter4-preview",
};
export const saveScope = previews[import.meta.env?.MODE] ?? "run-to-exit";
