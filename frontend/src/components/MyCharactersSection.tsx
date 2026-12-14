import { useEffect, useRef, useState } from "react";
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
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [attachSelections, setAttachSelections] = useState<Record<number, string>>({});
  const fileInputRef = useRef<HTMLInputElement>(null);
  const feedbackRef = useRef<HTMLDivElement>(null);

  function refresh() {
    charactersApi
      .listMyCharacters()
      .then((all) => setCharacters(all.filter(characterIsActive)))
      .catch((err) => setError(err.message));
  }

  useEffect(refresh, []);

  useEffect(() => {
    if (error || notice) feedbackRef.current?.scrollIntoView({ block: "center" });
  }, [error, notice]);

  async function guard(action: () => Promise<unknown>) {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await action();
      refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed");
    } finally {
      setBusy(false);
    }
  }

  async function onImport(file: File) {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const created = await charactersApi.importCharacterFile(file);
      onOpenCharacter(created.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Import failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={cardRaised}>
      <h2 style={{ marginTop: 0 }}>My characters</h2>
      <input
        ref={fileInputRef}
        type="file"
        accept="application/json,.json"
        style={{ display: "none" }}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void onImport(file);
        }}
      />
      {(error || notice) && (
        <div ref={feedbackRef} role={error ? "alert" : "status"}>
          {error && <p className="form-error" style={{ whiteSpace: "pre-wrap" }}>{error}</p>}
          {notice && <p style={{ color: "var(--text-muted)" }}>{notice}</p>}
        </div>
      )}

      {characters.length === 0 && (
        <div className="empty-state">
          <p>No characters yet. A sheet is the fastest way in.</p>
          <button type="button" className="btn btn--primary" onClick={onCreateCharacter}>
            Create your first character
          </button>
          <button type="button" className="btn" disabled={busy} onClick={() => fileInputRef.current?.click()}>
            Import character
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
                title="Save a copy you can edit without changing this character"
                onClick={() =>
                  guard(async () => {
                    const copy = await charactersApi.duplicateCharacter(c.id);
                    setNotice(`Saved ${copy.name} as a separate character. The original is unchanged.`);
                  })
                }
              >
                Duplicate
              </button>
              <button type="button" disabled={busy} onClick={() => guard(() => charactersApi.deleteCharacter(c.id))}>
                Delete
              </button>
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
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <button type="button" className="btn" onClick={onCreateCharacter}>
            New character
          </button>
          <button type="button" className="btn" disabled={busy} onClick={() => fileInputRef.current?.click()}>
            Import character
          </button>
        </div>
      )}
    </div>
  );
}
