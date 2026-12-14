import { useEffect, useRef, useState } from "react";
import type { Character, CampaignRole } from "shared";
import { characterIsActive } from "shared";
import * as charactersApi from "../api/characters";
import { CharacterCard } from "./CharacterCard";

export function CharactersSection({
  campaignId,
  currentUserId,
  role,
  onOpenCharacter,
  onCreateCharacter,
}: {
  campaignId: number;
  currentUserId: number;
  role: CampaignRole;
  onOpenCharacter: (id: number) => void;
  onCreateCharacter: () => void;
}) {
  const [characters, setCharacters] = useState<Character[]>([]);
  const [myUnattached, setMyUnattached] = useState<Character[]>([]);
  const [attachSelection, setAttachSelection] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const feedbackRef = useRef<HTMLDivElement>(null);

  function refresh() {
    charactersApi
      .listCampaignCharacters(campaignId)
      .then((all) => setCharacters(all.filter(characterIsActive)))
      .catch((err) => setError(err.message));
    charactersApi
      .listMyCharacters()
      .then((mine) => setMyUnattached(mine.filter((c) => c.campaignId === null && characterIsActive(c))))
      .catch(() => setMyUnattached([]));
  }

  useEffect(refresh, [campaignId]);

  useEffect(() => {
    if (error || notice) feedbackRef.current?.scrollIntoView({ block: "center" });
  }, [error, notice]);

  function canEdit(character: Character) {
    return role === "dm" || character.ownerUserId === currentUserId;
  }

  async function guard(action: () => Promise<unknown>) {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await action();
      setAttachSelection("");
      refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <h2>Characters</h2>
      {(error || notice) && (
        <div ref={feedbackRef} role={error ? "alert" : "status"}>
          {error && <p className="form-error" style={{ whiteSpace: "pre-wrap" }}>{error}</p>}
          {notice && <p style={{ color: "var(--text-muted)" }}>{notice}</p>}
        </div>
      )}

      {characters.map((c) => (
        <CharacterCard
          key={c.id}
          character={c}
          actions={
            canEdit(c) && (
              <>
                <button type="button" onClick={() => onOpenCharacter(c.id)}>Open sheet</button>
                <button
                  type="button"
                  disabled={busy}
                  title="Download this character as a JSON file"
                  onClick={() => guard(() => charactersApi.downloadCharacterExport(c.id))}
                >
                  Export
                </button>
                <button
                  type="button"
                  disabled={busy}
                  title="Save a personal copy you can edit without changing this character"
                  onClick={() =>
                    guard(async () => {
                      const copy = await charactersApi.duplicateCharacter(c.id);
                      setNotice(
                        `Saved ${copy.name} to your characters. It is not in this campaign, so the original stays as it is.`,
                      );
                    })
                  }
                >
                  Duplicate
                </button>
                <button type="button" disabled={busy} onClick={() => guard(() => charactersApi.detachCharacter(c.id))}>
                  Remove from campaign
                </button>
              </>
            )
          }
        />
      ))}

      {myUnattached.length > 0 && (
        <p>
          <select value={attachSelection} onChange={(e) => setAttachSelection(e.target.value)}>
            <option value="">Bring in one of my characters…</option>
            {myUnattached.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>{" "}
          <button
            disabled={!attachSelection}
            onClick={() => guard(() => charactersApi.attachCharacter(Number(attachSelection), campaignId))}
          >
            Add to campaign
          </button>
        </p>
      )}

      <button onClick={onCreateCharacter}>New character in this campaign</button>
    </div>
  );
}
