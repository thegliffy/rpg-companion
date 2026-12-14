import { lazy, Suspense, useEffect, useState } from "react";
import type { Character, Dnd5eSheetData } from "shared";
import * as charactersApi from "../api/characters";
import { useAuth } from "../context/AuthContext";
import { AiStudioPanel } from "../components/AiStudioPanel";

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

type Dnd5eViewMode = "edit" | "sheet";

const VIEW_MODE_KEY = "rpg-companion:dnd5e-view-mode";

function loadViewMode(): Dnd5eViewMode {
  try {
    const stored = sessionStorage.getItem(VIEW_MODE_KEY);
    return stored === "sheet" ? "sheet" : "edit";
  } catch {
    return "edit";
  }
}

export function CharacterSheetPage({
  characterId,
  onBack,
}: {
  characterId: number;
  onBack: () => void;
}) {
  const { user } = useAuth();
  const [character, setCharacter] = useState<Character | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<Dnd5eViewMode>(loadViewMode);

  function refresh() {
    charactersApi
      .getCharacter(characterId)
      .then(setCharacter)
      .catch((err) => setError(err.message));
  }

  useEffect(refresh, [characterId]);

  function chooseMode(mode: Dnd5eViewMode) {
    setViewMode(mode);
    try {
      sessionStorage.setItem(VIEW_MODE_KEY, mode);
    } catch {
      // ignore quota / private mode
    }
  }

  if (error) return <p style={{ color: "var(--danger)", padding: "1rem 2rem" }}>{error}</p>;
  if (!character) return <p style={{ padding: "1rem 2rem" }}>Loading…</p>;

  const readOnly =
    character.system === "dnd5e" &&
    (character.sheetData as Partial<Dnd5eSheetData>).status !== undefined &&
    (character.sheetData as Partial<Dnd5eSheetData>).status !== "active";

  const isDnd5e = character.system === "dnd5e";
  const showPrivateNotes = user?.id === character.ownerUserId || user?.role === "admin";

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
              className={viewMode === "sheet" ? "is-selected" : ""}
              aria-pressed={viewMode === "sheet"}
              onClick={() => chooseMode("sheet")}
            >
              Sheet
            </button>
          </span>
        )}
      </div>
      {showPrivateNotes && <AiStudioPanel character={character} onBackstorySaved={setCharacter} />}
      {readOnly && viewMode === "edit" && (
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
              readOnly={readOnly}
              onSaved={setCharacter}
            />
          ) : (
            <Dnd5eSheet key={character.id} character={character} onSaved={setCharacter} readOnly={readOnly} />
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
