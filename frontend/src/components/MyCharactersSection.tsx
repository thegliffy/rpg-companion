import { useEffect, useState } from "react";
import type { Character, CampaignSummary } from "shared";
import { characterIsActive } from "shared";
import * as charactersApi from "../api/characters";
import { CharacterCard } from "./CharacterCard";
import { cardRaised } from "../styles";

export function MyCharactersSection({
  campaigns,
  onOpenCharacter,
  onCreateCharacter,
}: {
  campaigns: CampaignSummary[];
  onOpenCharacter: (id: number) => void;
  onCreateCharacter: () => void;
}) {
  const [characters, setCharacters] = useState<Character[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [attachSelections, setAttachSelections] = useState<Record<number, string>>({});

  function refresh() {
    charactersApi
      .listMyCharacters()
      .then((all) => setCharacters(all.filter(characterIsActive)))
      .catch((err) => setError(err.message));
  }

  useEffect(refresh, []);

  async function guard(action: () => Promise<unknown>) {
    setError(null);
    try {
      await action();
      refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed");
    }
  }

  return (
    <div style={cardRaised}>
      <h2 style={{ marginTop: 0 }}>My characters</h2>
      {error && <p style={{ color: "var(--danger)" }}>{error}</p>}

      {characters.length === 0 && (
        <div className="empty-state">
          <p>No characters yet. A sheet is the fastest way in.</p>
          <button type="button" className="btn btn--primary" onClick={onCreateCharacter}>
            Create your first character
          </button>
        </div>
      )}

      {characters.map((c) => (
        <CharacterCard
          key={c.id}
          character={c}
          showCampaign
          onClick={() => onOpenCharacter(c.id)}
          actions={
            <>
              <button onClick={() => onOpenCharacter(c.id)}>Open sheet</button>
              <button onClick={() => guard(() => charactersApi.deleteCharacter(c.id))}>Delete</button>
              {c.campaignId !== null ? (
                <button onClick={() => guard(() => charactersApi.detachCharacter(c.id))}>
                  Remove from campaign
                </button>
              ) : (
                campaigns.length > 0 && (
                  <>
                    <select
                      value={attachSelections[c.id] ?? ""}
                      onChange={(e) => setAttachSelections((prev) => ({ ...prev, [c.id]: e.target.value }))}
                    >
                      <option value="">Choose campaign…</option>
                      {campaigns.map((camp) => (
                        <option key={camp.id} value={camp.id}>
                          {camp.name}
                        </option>
                      ))}
                    </select>
                    <button
                      disabled={!attachSelections[c.id]}
                      onClick={() =>
                        guard(() => charactersApi.attachCharacter(c.id, Number(attachSelections[c.id])))
                      }
                    >
                      Add to campaign
                    </button>
                  </>
                )
              )}
            </>
          }
        />
      ))}

      {characters.length > 0 && (
        <button type="button" className="btn" onClick={onCreateCharacter}>
          New character
        </button>
      )}
    </div>
  );
}
