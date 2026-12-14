import { useRef, useState, type ReactNode } from "react";
import {
  analyzeCharacterConflict,
  characterToDraft,
  draftsEqual,
  type CharacterDraft,
  type ConflictChoice,
} from "shared";
import type { Character } from "shared";
import { ApiError, getCharacter, updateCharacter, type CharacterInput } from "../api/characters";
import { clearCharacterDraft, saveCharacterDraft, type PendingCharacterConflict } from "../characterDraft";
import { CharacterConflictDialog } from "../components/CharacterConflictDialog";

interface ConflictSession {
  baseUpdatedAt: string;
  base: CharacterDraft;
  local: CharacterDraft;
  server: Character;
  serverDraft: CharacterDraft;
  analysis: ReturnType<typeof analyzeCharacterConflict>;
}

function fullPatch(draft: CharacterDraft, expectedUpdatedAt: string): Partial<CharacterInput> {
  return {
    name: draft.name,
    hpCurrent: draft.hpCurrent,
    hpMax: draft.hpMax,
    notes: draft.notes,
    backstory: draft.backstory,
    sheetData: draft.sheetData,
    expectedUpdatedAt,
  };
}

/**
 * Optimistic-concurrency saves for a character sheet. A 409 opens a dialog instead of asking
 * the player to reload; unsaved edits are also written to localStorage so a reload can restore them.
 */
export function useCharacterConflict(options: {
  character: Character;
  readOnly?: boolean;
  normalize: (draft: CharacterDraft) => CharacterDraft;
  getLocalDraft: () => CharacterDraft;
  applyDraft: (draft: CharacterDraft) => void;
  onSaved: (character: Character) => void;
  initialConflict: PendingCharacterConflict | null;
}): {
  blocking: boolean;
  isBlocking: () => boolean;
  remember: () => void;
  saveFields: (input: Partial<CharacterInput>) => Promise<Character | null>;
  dialog: ReactNode;
} {
  const characterRef = useRef(options.character);
  characterRef.current = options.character;
  const normalizeRef = useRef(options.normalize);
  normalizeRef.current = options.normalize;
  const getLocalDraftRef = useRef(options.getLocalDraft);
  getLocalDraftRef.current = options.getLocalDraft;
  const applyDraftRef = useRef(options.applyDraft);
  applyDraftRef.current = options.applyDraft;
  const onSavedRef = useRef(options.onSaved);
  onSavedRef.current = options.onSaved;
  const readOnlyRef = useRef(!!options.readOnly);
  readOnlyRef.current = !!options.readOnly;

  const [session, setSession] = useState<ConflictSession | null>(() => openInitial(options.character, options.initialConflict));
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const blockingRef = useRef(session !== null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [resolveError, setResolveError] = useState<string | null>(null);

  function remember() {
    if (readOnlyRef.current) return;
    const character = characterRef.current;
    const local = normalizeRef.current(getLocalDraftRef.current());
    const current = sessionRef.current;
    if (current) {
      saveCharacterDraft(character.id, { baseUpdatedAt: current.baseUpdatedAt, base: current.base, draft: local });
      return;
    }
    const base = normalizeRef.current(characterToDraft(character));
    if (draftsEqual(local, base)) clearCharacterDraft(character.id);
    else saveCharacterDraft(character.id, { baseUpdatedAt: character.updatedAt, base, draft: local });
  }

  function absorb(serverCharacter: Character, localDraft: CharacterDraft, keepBase: boolean) {
    const serverDraft = normalizeRef.current(characterToDraft(serverCharacter));
    const local = normalizeRef.current(localDraft);
    if (draftsEqual(local, serverDraft)) {
      blockingRef.current = false;
      sessionRef.current = null;
      setSession(null);
      clearCharacterDraft(serverCharacter.id);
      return serverCharacter;
    }
    const previous = sessionRef.current;
    const base = keepBase && previous ? previous.base : normalizeRef.current(characterToDraft(characterRef.current));
    const baseUpdatedAt = keepBase && previous ? previous.baseUpdatedAt : characterRef.current.updatedAt;
    const next: ConflictSession = {
      baseUpdatedAt,
      base,
      local,
      server: serverCharacter,
      serverDraft,
      analysis: analyzeCharacterConflict(base, local, serverDraft),
    };
    blockingRef.current = true;
    sessionRef.current = next;
    setSession(next);
    saveCharacterDraft(serverCharacter.id, { baseUpdatedAt, base, draft: local });
    return null;
  }

  async function serverFromError(err: ApiError): Promise<Character | null> {
    if (err.character) return err.character;
    try {
      return await getCharacter(characterRef.current.id);
    } catch {
      return null;
    }
  }

  async function saveFields(input: Partial<CharacterInput>): Promise<Character | null> {
    if (blockingRef.current) return null;
    try {
      const updated = await updateCharacter(characterRef.current.id, input);
      const local = normalizeRef.current(getLocalDraftRef.current());
      const base = normalizeRef.current(characterToDraft(updated));
      if (draftsEqual(local, base)) clearCharacterDraft(updated.id);
      else saveCharacterDraft(updated.id, { baseUpdatedAt: updated.updatedAt, base, draft: local });
      return updated;
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        const serverCharacter = await serverFromError(err);
        if (!serverCharacter) {
          throw new ApiError("This character was edited elsewhere. Your edits are still on this device — try again.", 409);
        }
        return absorb(serverCharacter, getLocalDraftRef.current(), false);
      }
      throw err;
    }
  }

  async function saveResolved(draft: CharacterDraft) {
    const current = sessionRef.current;
    if (!current || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setResolveError(null);
    const normalized = normalizeRef.current(draft);
    try {
      const updated = await updateCharacter(current.server.id, fullPatch(normalized, current.server.updatedAt));
      blockingRef.current = false;
      sessionRef.current = null;
      setSession(null);
      clearCharacterDraft(updated.id);
      applyDraftRef.current(normalizeRef.current(characterToDraft(updated)));
      onSavedRef.current(updated);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        const serverCharacter = await serverFromError(err);
        if (!serverCharacter) {
          setResolveError("Couldn't load the newer save. Your edits are still on this device.");
          return;
        }
        const raced = absorb(serverCharacter, normalized, true);
        if (raced) {
          applyDraftRef.current(normalizeRef.current(characterToDraft(raced)));
          onSavedRef.current(raced);
          return;
        }
        applyDraftRef.current(normalized);
        setResolveError("It was edited again. Review the latest saved version.");
        return;
      }
      setResolveError(err instanceof Error ? err.message : "Save failed");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  function takeServer() {
    const current = sessionRef.current;
    if (!current || busyRef.current) return;
    blockingRef.current = false;
    sessionRef.current = null;
    setSession(null);
    clearCharacterDraft(current.server.id);
    const draft = normalizeRef.current(characterToDraft(current.server));
    applyDraftRef.current(draft);
    onSavedRef.current(current.server);
  }

  const dialog: ReactNode = session ? (
    <CharacterConflictDialog
      key={session.server.updatedAt}
      analysis={session.analysis}
      busy={busy}
      error={resolveError}
      onKeepMine={() => void saveResolved(normalizeRef.current(getLocalDraftRef.current()))}
      onTakeServer={takeServer}
      onMerge={(choices: Record<string, ConflictChoice>) => {
        const current = sessionRef.current;
        if (!current) return;
        try {
          void saveResolved(current.analysis.resolve(choices));
        } catch (err) {
          setResolveError(err instanceof Error ? err.message : "Merge failed");
        }
      }}
    />
  ) : null;

  return {
    blocking: session !== null,
    isBlocking: () => blockingRef.current,
    remember,
    saveFields,
    dialog,
  };
}

function openInitial(character: Character, pending: PendingCharacterConflict | null): ConflictSession | null {
  if (!pending) return null;
  return {
    baseUpdatedAt: pending.baseUpdatedAt,
    base: pending.base,
    local: pending.local,
    server: character,
    serverDraft: pending.serverDraft,
    analysis: analyzeCharacterConflict(pending.base, pending.local, pending.serverDraft),
  };
}
