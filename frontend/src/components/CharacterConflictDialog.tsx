import { useEffect, useId, useRef, useState } from "react";
import { conflictChoicesReady, type CharacterConflictAnalysis, type ConflictChoice } from "shared";
import { modalDialog, modalOverlay } from "../styles";

export function CharacterConflictDialog({
  analysis,
  busy,
  error,
  onKeepMine,
  onTakeServer,
  onMerge,
}: {
  analysis: CharacterConflictAnalysis;
  busy: boolean;
  error: string | null;
  onKeepMine: () => void;
  onTakeServer: () => void;
  onMerge: (choices: Record<string, ConflictChoice>) => void;
}) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const [choices, setChoices] = useState<Record<string, ConflictChoice | undefined>>({});
  const ready = conflictChoicesReady(analysis.conflicts, choices);
  const adopted = analysis.adopted.slice(0, 8);
  const hiddenAdopted = analysis.adopted.length - adopted.length;

  useEffect(() => {
    dialogRef.current?.focus();
  }, []);

  return (
    <div style={{ ...modalOverlay, zIndex: 1200 }} role="presentation">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        style={{ ...modalDialog, width: "min(40rem, 94vw)" }}
      >
        <h2 id={titleId} style={{ marginTop: 0 }}>
          This character was edited elsewhere
        </h2>
        <p>
          Your edits are still on this device, including after a reload. Nothing is discarded until you choose.
        </p>
        {analysis.conflicts.length === 0 && (
          <p>You and the saved character changed different fields, so they can be combined without losing either edit.</p>
        )}
        {adopted.length > 0 && (
          <section>
            <h3 style={{ fontSize: "1rem" }}>Already combined</h3>
            <ul>
              {adopted.map((change) => (
                <li key={`${change.from}:${change.label}`}>
                  {change.label} — {change.from === "local" ? "yours" : "saved"}
                </li>
              ))}
              {hiddenAdopted > 0 && <li>and {hiddenAdopted} more</li>}
            </ul>
          </section>
        )}
        {analysis.conflicts.length > 0 && (
          <section>
            <h3 style={{ fontSize: "1rem" }}>Changed in both versions</h3>
            {analysis.conflicts.map((conflict) => (
              <fieldset key={conflict.id} style={{ marginBottom: "0.75rem" }}>
                <legend>{conflict.label}</legend>
                <label style={{ display: "block", marginBottom: "0.25rem" }}>
                  <input
                    type="radio"
                    name={conflict.id}
                    checked={choices[conflict.id] === "local"}
                    onChange={() => setChoices((prev) => ({ ...prev, [conflict.id]: "local" }))}
                  />{" "}
                  Keep mine: {conflict.localText}
                </label>
                <label style={{ display: "block" }}>
                  <input
                    type="radio"
                    name={conflict.id}
                    checked={choices[conflict.id] === "server"}
                    onChange={() => setChoices((prev) => ({ ...prev, [conflict.id]: "server" }))}
                  />{" "}
                  Use saved: {conflict.serverText}
                </label>
              </fieldset>
            ))}
          </section>
        )}
        {error && <p style={{ color: "var(--danger)" }}>{error}</p>}
        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", marginTop: "0.5rem" }}>
          <button type="button" onClick={onKeepMine} disabled={busy}>
            Keep my version
          </button>
          <button type="button" onClick={onTakeServer} disabled={busy}>
            Use the saved version
          </button>
          <button
            type="button"
            onClick={() => {
              if (!ready) return;
              const picked: Record<string, ConflictChoice> = {};
              for (const conflict of analysis.conflicts) {
                const choice = choices[conflict.id];
                if (choice === "local" || choice === "server") picked[conflict.id] = choice;
              }
              onMerge(picked);
            }}
            disabled={busy || !ready}
          >
            Merge
          </button>
        </div>
        <p style={{ color: "var(--text-muted)", marginBottom: 0 }}>
          <small>
            Keep my version overwrites the saved character. Use the saved version replaces your unsaved edits. Merge
            keeps each side&apos;s unique edits
            {analysis.conflicts.length > 0 ? " and your pick for every field you both changed." : "."}
          </small>
        </p>
      </div>
    </div>
  );
}
