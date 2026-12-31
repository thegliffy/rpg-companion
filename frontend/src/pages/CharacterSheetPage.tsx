import { lazy, Suspense, useEffect, useState } from "react";
import type { Character, Dnd5eSheetData } from "shared";
import * as charactersApi from "../api/characters";
import { useAuth } from "../context/AuthContext";
import { AiStudioPanel } from "../components/AiStudioPanel";
import { loadDnd5eViewMode, saveDnd5eViewMode, type Dnd5eViewMode } from "../dnd5eViewMode";

const Dnd5eSheet = lazy(() =>
  import("../components/systems/Dnd5eSheet").then((m) => ({ default: m.Dnd5eSheet })),
);
const TraditionalDnd5eSheet = lazy(() =>
  import("../components/systems/TraditionalDnd5eSheet").then((m) => ({ default: m.TraditionalDnd5eSheet })),
);
const Pf2eSheet = lazy(() =>
  import("../components/systems/Pf2eSheet").then((m) => ({ default: m.Pf2eSheet })),
);
const GenericSheet = lazy(() =>
  import("../components/systems/GenericSheet").then((m) => ({ default: m.GenericSheet })),
);

export function CharacterSheetPage({
  characterId,
  onBack,
  onDuplicated,
}: {
  characterId: number;
  onBack: () => void;
  onDuplicated: (characterId: number) => void;
}) {
  const { user } = useAuth();
  const [character, setCharacter] = useState<Character | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [transferError, setTransferError] = useState<string | null>(null);
  const [transferBusy, setTransferBusy] = useState(false);
  const [viewMode, setViewMode] = useState<Dnd5eViewMode>(() => {
    try {
      return loadDnd5eViewMode(sessionStorage);
    } catch {
      return "edit";
    }
  });

  function refresh() {
    charactersApi
      .getCharacter(characterId)
      .then(setCharacter)
      .catch((err) => setError(err.message));
  }

  useEffect(refresh, [characterId]);

  function chooseMode(mode: Dnd5eViewMode) {
    setViewMode(mode);
    saveDnd5eViewMode(sessionStorage, mode);
  }

  if (error) return <p style={{ color: "var(--danger)", padding: "1rem 2rem" }}>{error}</p>;
  if (!character) return <p style={{ padding: "1rem 2rem" }}>Loading…</p>;

  const readOnly =
    character.system === "dnd5e" &&
    (character.sheetData as Partial<Dnd5eSheetData>).status !== undefined &&
    (character.sheetData as Partial<Dnd5eSheetData>).status !== "active";

  const isDnd5e = character.system === "dnd5e";
  const traditional = isDnd5e && viewMode === "sheet";
  const showPrivateNotes = user?.id === character.ownerUserId || user?.role === "admin";

  async function runTransfer(action: () => Promise<void>) {
    setTransferError(null);
    setTransferBusy(true);
    try {
      await action();
    } catch (err) {
      setTransferError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setTransferBusy(false);
    }
  }

  function exportThisCharacter() {
    return runTransfer(() => charactersApi.downloadCharacterExport(characterId));
  }

  function duplicateThisCharacter() {
    return runTransfer(async () => {
      const copy = await charactersApi.duplicateCharacter(characterId);
      onDuplicated(copy.id);
    });
  }

  return (
    <div className="page sheet-page">
      <div className="no-print sheet-toolbar">
        <button type="button" className="btn" onClick={onBack}>
          &larr; Back
        </button>
        {isDnd5e && (
          <span className="sub-nav" role="group" aria-label="Sheet presentation">
            <button
              type="button"
              className={viewMode === "edit" ? "is-selected" : ""}
              aria-pressed={viewMode === "edit"}
              onClick={() => chooseMode("edit")}
            >
              Edit
            </button>
            <button
              type="button"
              className={viewMode === "simplified" ? "is-selected" : ""}
              aria-pressed={viewMode === "simplified"}
              onClick={() => chooseMode("simplified")}
            >
              Simplified
            </button>
            <button
              type="button"
              className={viewMode === "sheet" ? "is-selected" : ""}
              aria-pressed={viewMode === "sheet"}
              onClick={() => chooseMode("sheet")}
            >
              Sheet
            </button>
          </span>
        )}
        {!traditional && (
          <details className="sheet-tools no-print">
            <summary>Tools</summary>
            <div className="sheet-tools__body">
            <button
              type="button"
              className="btn"
              disabled={transferBusy}
              title="Download this character as a JSON file"
              onClick={exportThisCharacter}
            >
              Export
            </button>
            <button
              type="button"
              className="btn"
              disabled={transferBusy}
              title="Save a copy you can edit without changing this character"
              onClick={duplicateThisCharacter}
            >
              Duplicate
            </button>
            {showPrivateNotes && <AiStudioPanel character={character} onBackstorySaved={setCharacter} />}
            </div>
          </details>
        )}
      </div>
      {transferError && (
        <p className="no-print form-error" style={{ whiteSpace: "pre-wrap" }}>
          {transferError}
        </p>
      )}
      {traditional && showPrivateNotes && <AiStudioPanel character={character} onBackstorySaved={setCharacter} />}
      {readOnly && viewMode !== "sheet" && (
        <p className="no-print banner-note">
          This character is retired or deceased — read-only memorial view. Reactivate below to resume editing.
        </p>
      )}
      <Suspense fallback={<p>Loading sheet…</p>}>
        {isDnd5e ? (
          viewMode === "sheet" ? (
            <TraditionalDnd5eSheet
              character={character}
              showPrivateNotes={!!showPrivateNotes}
              transferBusy={transferBusy}
              onExport={exportThisCharacter}
              onDuplicate={duplicateThisCharacter}
              readOnly={readOnly}
              onSaved={setCharacter}
            />
          ) : (
            <Dnd5eSheet
              key={character.id}
              character={character}
              onSaved={setCharacter}
              readOnly={readOnly}
              presentation={viewMode === "simplified" ? "simplified" : "edit"}
            />
          )
        ) : character.system === "pf2e" ? (
          <Pf2eSheet key={character.id} character={character} onSaved={setCharacter} />
        ) : (
          <GenericSheet key={character.id} character={character} onSaved={setCharacter} />
        )}
      </Suspense>
    </div>
  );
}
