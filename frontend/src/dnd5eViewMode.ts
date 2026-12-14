/** How a 5e character is presented. Persisted per browser tab, same key the sheet page has always used. */
export const DND5E_VIEW_MODES = ["edit", "simplified", "sheet"] as const;
export type Dnd5eViewMode = (typeof DND5E_VIEW_MODES)[number];

export const DND5E_VIEW_MODE_KEY = "rpg-companion:dnd5e-view-mode";

/** Unknown or missing values stay on Edit, which is the shipped default. */
export function parseDnd5eViewMode(stored: string | null | undefined): Dnd5eViewMode {
  if (stored === "sheet" || stored === "simplified") return stored;
  return "edit";
}

export function loadDnd5eViewMode(storage: Pick<Storage, "getItem"> | null | undefined): Dnd5eViewMode {
  try {
    return parseDnd5eViewMode(storage?.getItem(DND5E_VIEW_MODE_KEY) ?? null);
  } catch {
    return "edit";
  }
}

export function saveDnd5eViewMode(storage: Pick<Storage, "setItem"> | null | undefined, mode: Dnd5eViewMode): void {
  try {
    storage?.setItem(DND5E_VIEW_MODE_KEY, mode);
  } catch {
    // ignore quota / private mode
  }
}
