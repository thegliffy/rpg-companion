import type { Character, CharacterDraft } from "shared";
import {
  characterToDraft,
  dnd5eSheetSchema,
  draftsEqual,
  emptyDnd5eSheet,
  emptyPf2eSheet,
  isCharacterDraft,
  pf2eSheetSchema,
  sheetFieldSchema,
} from "shared";

export interface DraftStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface StashedCharacterEdits {
  baseUpdatedAt: string;
  base: CharacterDraft;
  draft: CharacterDraft;
}

export interface PendingCharacterConflict {
  baseUpdatedAt: string;
  base: CharacterDraft;
  local: CharacterDraft;
  serverDraft: CharacterDraft;
}

export interface CharacterBoot {
  draft: CharacterDraft;
  /** Set when a reload found local edits that diverged from a newer server row. */
  pending: PendingCharacterConflict | null;
}

const STORAGE_VERSION = 1;

function storageKey(characterId: number): string {
  return `rpg-companion:character-draft:${characterId}`;
}

function browserStore(): DraftStore | null {
  try {
    if (typeof localStorage === "undefined") return null;
    return localStorage;
  } catch {
    return null;
  }
}

export function loadCharacterDraft(characterId: number, storage?: DraftStore): StashedCharacterEdits | null {
  const store = storage ?? browserStore();
  if (!store) return null;
  let raw: string | null;
  try {
    raw = store.getItem(storageKey(characterId));
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { v?: number; baseUpdatedAt?: unknown; base?: unknown; draft?: unknown };
    if (parsed.v !== STORAGE_VERSION || typeof parsed.baseUpdatedAt !== "string") {
      store.removeItem(storageKey(characterId));
      return null;
    }
    if (!isCharacterDraft(parsed.base) || !isCharacterDraft(parsed.draft)) {
      store.removeItem(storageKey(characterId));
      return null;
    }
    return { baseUpdatedAt: parsed.baseUpdatedAt, base: parsed.base, draft: parsed.draft };
  } catch {
    try {
      store.removeItem(storageKey(characterId));
    } catch {
      // ignore quota / private mode
    }
    return null;
  }
}

export function saveCharacterDraft(characterId: number, edits: StashedCharacterEdits, storage?: DraftStore): void {
  const store = storage ?? browserStore();
  if (!store) return;
  try {
    store.setItem(storageKey(characterId), JSON.stringify({ v: STORAGE_VERSION, ...edits }));
  } catch {
    // A full disk or private mode must not block editing. The in-memory draft still saves.
  }
}

export function clearCharacterDraft(characterId: number, storage?: DraftStore): void {
  const store = storage ?? browserStore();
  if (!store) return;
  try {
    store.removeItem(storageKey(characterId));
  } catch {
    // ignore
  }
}

export function normalizeDndDraft(draft: CharacterDraft): CharacterDraft {
  const parsed = dnd5eSheetSchema.safeParse(draft.sheetData ?? {});
  return {
    ...characterToDraft(draft),
    sheetData: parsed.success ? parsed.data : emptyDnd5eSheet(),
  };
}

export function normalizePf2eDraft(draft: CharacterDraft): CharacterDraft {
  const parsed = pf2eSheetSchema.safeParse(draft.sheetData ?? {});
  return {
    ...characterToDraft(draft),
    sheetData: parsed.success ? parsed.data : emptyPf2eSheet(),
  };
}

const genericFields = sheetFieldSchema.array();

export function normalizeGenericDraft(draft: CharacterDraft): CharacterDraft {
  const parsed = genericFields.safeParse(draft.sheetData ?? []);
  return {
    ...characterToDraft(draft),
    sheetData: parsed.success ? parsed.data : (draft.sheetData ?? []),
  };
}

/**
 * Restore a stashed draft onto a freshly loaded character. When the server moved on, `pending`
 * is the three-way merge the dialog should open with; the returned `draft` is still the local
 * one so the editor shows the player's text either way.
 */
export function bootCharacterDraft(
  character: Character,
  normalize: (draft: CharacterDraft) => CharacterDraft,
  options?: { readOnly?: boolean; storage?: DraftStore },
): CharacterBoot {
  const server = normalize(characterToDraft(character));
  if (options?.readOnly) return { draft: server, pending: null };
  const stashed = loadCharacterDraft(character.id, options?.storage);
  if (!stashed) return { draft: server, pending: null };
  const base = normalize(stashed.base);
  const local = normalize(stashed.draft);
  if (draftsEqual(local, server)) {
    clearCharacterDraft(character.id, options?.storage);
    return { draft: server, pending: null };
  }
  if (stashed.baseUpdatedAt === character.updatedAt) {
    return { draft: local, pending: null };
  }
  return {
    draft: local,
    pending: { baseUpdatedAt: stashed.baseUpdatedAt, base, local, serverDraft: server },
  };
}
