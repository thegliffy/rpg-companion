import type { DiceRoll } from "shared";
import { d20KeepMode, equationChips, formatChipValue, rollBanner } from "shared";

function rollTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function modeLabel(formula: string): string | null {
  const mode = d20KeepMode(formula);
  if (mode === "advantage") return "Advantage";
  if (mode === "disadvantage") return "Disadvantage";
  return null;
}

/** Readable log of past rolls. Faces come from the stored detail; the total is the one the server computed. */
export function RollHistory({ rolls }: { rolls: DiceRoll[] }) {
  if (rolls.length === 0) {
    return <p className="roll-history__empty">No rolls yet.</p>;
  }

  return (
    <ol className="roll-history">
      {rolls.map((roll) => {
        const banner = rollBanner(roll.detail);
        const chips = roll.detail ? equationChips(roll.detail) : null;
        const mode = modeLabel(roll.formula);
        const faces = roll.detail?.terms.filter((t) => t.kind === "dice").flatMap((t) => t.dice.map((d) => ({ ...d, sides: t.sides }))) ?? [];
        return (
          <li key={roll.id} className={banner ? `roll-history__item roll-history__item--${banner}` : "roll-history__item"}>
            <div className="roll-history__meta">
              <strong>{roll.username}</strong>
              <span>{rollTime(roll.createdAt)}</span>
              {banner && (
                <span className={`roll-history__flag roll-history__flag--${banner}`}>
                  {banner === "critical" ? "Critical" : "Fumble"}
                </span>
              )}
            </div>
            <div className="roll-history__total">{roll.total}</div>
            <div className="roll-history__label">{roll.label || roll.formula}</div>
            <div className="roll-history__detail">
              {faces.length > 0 && (
                <span className="roll-history__faces" aria-hidden="true">
                  {faces.map((d, i) => (
                    <span
                      key={i}
                      className={[
                        "roll-history__face",
                        d.kept ? "" : "roll-history__face--dropped",
                        d.kept && d.sides === 20 && d.value === 20 ? "roll-history__face--crit" : "",
                        d.kept && d.sides === 20 && d.value === 1 ? "roll-history__face--fumble" : "",
                      ].filter(Boolean).join(" ")}
                      title={d.kept ? `d${d.sides} ${d.value}` : `d${d.sides} ${d.value}, dropped`}
                    >
                      {d.value}
                    </span>
                  ))}
                </span>
              )}
              <span>
                {chips
                  ? chips.map((chip, i) => formatChipValue(chip.value, i === 0)).join(" ")
                  : roll.breakdown}
                {mode ? ` · ${mode}` : ""}
                {roll.label ? ` · ${roll.formula}` : ""}
              </span>
            </div>
            {roll.flavor && <em className="roll-history__flavor">{roll.flavor}</em>}
          </li>
        );
      })}
    </ol>
  );
}
