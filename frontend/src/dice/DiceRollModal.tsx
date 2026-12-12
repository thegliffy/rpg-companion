import { useEffect, useState, type ReactNode } from "react";
import type { RollDetail, RollDetailTerm } from "shared";
import { d20KeepMode, equationChips, formatChipValue, rollBanner, rollFaces } from "shared";
import type { RollGroupResult } from "./DiceRollContext";
import { DiceBox } from "./DiceBox";
import "./dice.css";

/** Above this many dice, polyhedra give way to a compact grid (a Meteor Swarm's 20d6). */
const PHYSICAL_MAX = 12;

function useReducedMotion(): boolean {
  const [reduce, setReduce] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setReduce(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return reduce;
}

function diceTerms(detail: RollDetail): Extract<RollDetailTerm, { kind: "dice" }>[] {
  return detail.terms.filter((t): t is Extract<RollDetailTerm, { kind: "dice" }> => t.kind === "dice");
}

function CompactDiceGrid({ term }: { term: Extract<RollDetailTerm, { kind: "dice" }> }) {
  return (
    <div className="dice-compact" aria-label={`${term.dice.length}d${term.sides}`}>
      {term.dice.map((d, i) => (
        <span key={i} className={d.kept ? "dice-compact__pip" : "dice-compact__pip dice-compact__pip--dropped"}>
          {d.value}
        </span>
      ))}
    </div>
  );
}

function RollGroupCard({ group, onReroll }: { group: RollGroupResult; onReroll: () => void }) {
  const reduce = useReducedMotion();
  const { roll } = group;
  const detail = roll.detail;
  const terms = detail ? diceTerms(detail) : [];
  const thrown = rollFaces(detail);
  const physical = thrown.length > 0 && thrown.length <= PHYSICAL_MAX && thrown.every((d) => [4, 6, 8, 10, 12, 20].includes(d.sides));
  const [settled, setSettled] = useState(reduce || !physical);

  const banner = settled ? rollBanner(detail) : null;
  const mode = d20KeepMode(roll.formula);
  const chips = detail ? equationChips(detail) : [];
  const contest = mode && terms.some((t) => t.sides === 20 && t.dice.length === 2) ? mode : null;

  return (
    <section className="dice-group" aria-label={group.label}>
      <div className="dice-group__head">
        <p className="dice-group__label">{group.label}</p>
        <button type="button" className="dice-group__reroll" onClick={onReroll}>
          Reroll
        </button>
      </div>

      {!detail ? (
        <p className="roll-plain">{roll.breakdown}</p>
      ) : (
        <>
          <div className="dice-tray">
            {banner === "critical" && (
              <p className="roll-banner roll-banner--critical" role="status">
                <span className="roll-banner__mark">20</span>
                <span>
                  <strong>Critical hit</strong>
                  <small>Natural 20 — this is the die that counts.</small>
                </span>
              </p>
            )}
            {banner === "fumble" && (
              <p className="roll-banner roll-banner--fumble" role="status">
                <span className="roll-banner__mark">1</span>
                <span>
                  <strong>Critical miss</strong>
                  <small>Natural 1 — this is the die that counts.</small>
                </span>
              </p>
            )}

            {contest && (
              <p className="contest-caption">
                {contest === "advantage" ? "Advantage — higher die counts" : "Disadvantage — lower die counts"}
              </p>
            )}

            {physical ? (
              <DiceBox
                key={roll.id}
                dice={thrown}
                reduced={reduce}
                onSettled={() => setSettled(true)}
              />
            ) : (
              <div className="dice-row">
                {terms.map((term, i) => (
                  <CompactDiceGrid key={i} term={term} />
                ))}
              </div>
            )}
          </div>

          <div className={settled ? "roll-equation" : "roll-equation roll-equation--pending"}>
            <span className="sr-only" aria-live="polite">
              {group.label}, total {roll.total}
              {banner === "critical" ? ", critical hit" : ""}
              {banner === "fumble" ? ", critical miss" : ""}
            </span>
            {chips.map((chip, i) => (
              <span key={i} className="roll-equation__chip">
                <b>{settled ? formatChipValue(chip.value, i === 0) : "…"}</b>
                <span>{chip.label}</span>
              </span>
            ))}
            <span className="roll-equation__eq" aria-hidden="true">=</span>
            <span className="roll-equation__total">{settled ? roll.total : "…"}</span>
          </div>
        </>
      )}
    </section>
  );
}

export function DiceRollModal({
  title,
  groups,
  actions,
  onClose,
  onReroll,
}: {
  title: string;
  groups: RollGroupResult[];
  actions: ReactNode | null;
  onClose: () => void;
  onReroll: (group: RollGroupResult) => void;
}) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="dice-overlay" onClick={onClose}>
      <div
        className={groups.length > 1 ? "dice-dialog dice-dialog--multi" : "dice-dialog"}
        role="dialog"
        aria-modal="true"
        aria-labelledby="dice-dialog-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="dice-dialog__bar">
          <h2 id="dice-dialog-title">{title}</h2>
          <button type="button" className="dice-dialog__close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>

        {groups.length === 0 && <p className="dice-waiting">Rolling…</p>}

        <div className="dice-groups">
          {groups.map((g) => (
            <RollGroupCard key={g.id} group={g} onReroll={() => onReroll(g)} />
          ))}
        </div>

        {actions && <div className="dice-actions">{actions}</div>}
      </div>
    </div>
  );
}
