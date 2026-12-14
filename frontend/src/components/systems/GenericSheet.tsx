import { useRef, useState } from "react";
import type { Character, CharacterDraft } from "shared";
import type { CharacterInput } from "../../api/characters";
import { bootCharacterDraft, normalizeGenericDraft, type CharacterBoot } from "../../characterDraft";
import { useCharacterConflict } from "../../hooks/useCharacterConflict";
import { CharacterSheetForm } from "../CharacterSheetForm";

function characterWithDraft(character: Character, draft: CharacterDraft): Character {
  return {
    ...character,
    name: draft.name,
    hpCurrent: draft.hpCurrent,
    hpMax: draft.hpMax,
    notes: draft.notes,
    backstory: draft.backstory,
    sheetData: draft.sheetData,
  };
}

export function GenericSheet({
  character,
  onSaved,
}: {
  character: Character;
  onSaved: (c: Character) => void;
}) {
  const bootRef = useRef<CharacterBoot | null>(null);
  if (bootRef.current === null) {
    bootRef.current = bootCharacterDraft(character, normalizeGenericDraft);
  }
  const latestDraft = useRef<CharacterDraft>(bootRef.current.draft);
  const [seed, setSeed] = useState(() => characterWithDraft(character, bootRef.current!.draft));
  const [formKey, setFormKey] = useState(0);
  const [error, setError] = useState<string | null>(null);

  function applyDraft(draft: CharacterDraft) {
    latestDraft.current = draft;
    setSeed(characterWithDraft(character, draft));
    setFormKey((key) => key + 1);
  }

  const conflict = useCharacterConflict({
    character,
    normalize: normalizeGenericDraft,
    getLocalDraft: () => latestDraft.current,
    applyDraft,
    onSaved,
    initialConflict: bootRef.current.pending,
  });

  async function submit(input: CharacterInput) {
    setError(null);
    try {
      const updated = await conflict.saveFields({
        ...input,
        backstory: latestDraft.current.backstory,
        expectedUpdatedAt: character.updatedAt,
      });
      if (!updated) {
        setError("This character was edited elsewhere — choose which version to keep.");
        return;
      }
      onSaved(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    }
  }

  return (
    <div style={{ maxWidth: 900, margin: "0 auto" }}>
      {conflict.dialog}
      <h1>
        {character.name} <small>({character.ownerUsername})</small>
      </h1>
      <p>
        <em>Generic sheet{character.campaignName ? ` · ${character.campaignName}` : ""}</em>
      </p>
      {error && !conflict.blocking && <p style={{ color: "var(--danger)" }}>{error}</p>}
      <CharacterSheetForm
        key={formKey}
        initial={seed}
        onDraftChange={(draft) => {
          latestDraft.current = normalizeGenericDraft(draft);
          conflict.remember();
        }}
        onSubmit={submit}
      />
    </div>
  );
}
