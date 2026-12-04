import { useEffect, useState, type ReactNode } from "react";
import type { RollDetail, RollDetailTerm } from "shared";
import { d20KeepMode, equationChips, formatChipValue, rollBanner } from "shared";
import type { RollGroupResult } from "./DiceRollContext";
import "./dice.css";

const COMPACT_THRESHOLD = 4;
const TUMBLE_MS = 780;
const STAGGER_MS = 90;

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

function regularPolygonPoints(n: number, cx: number, cy: number, r: number, rotationDeg = -90): string {
  const pts: string[] = [];
  for (let i = 0; i < n; i++) {
    const angle = ((rotationDeg + (360 / n) * i) * Math.PI) / 180;
    pts.push(`${(cx + r * Math.cos(angle)).toFixed(1)},${(cy + r * Math.sin(angle)).toFixed(1)}`);
  }
  return pts.join(" ");
}

function diePolygonPoints(sides: number): string {
  switch (sides) {
    case 4:
      return regularPolygonPoints(3, 50, 56, 48);
    case 6:
      return regularPolygonPoints(4, 50, 50, 46, -45);
    case 8:
      return regularPolygonPoints(8, 50, 50, 46);
    case 10:
      return regularPolygonPoints(10, 50, 50, 46);
    case 12:
      return regularPolygonPoints(12, 50, 50, 46);
    case 20:
      return "50,4 92,28 92,72 50,96 8,72 8,28";
    default:
      return regularPolygonPoints(10, 50, 50, 46);
  }
}

function DieFace({
  sides,
  value,
  kept = true,
  size = 92,
  spinning,
  reveal,
  delayMs,
}: {
  sides: number;
  value: number;
  kept?: boolean;
  size?: number;
  spinning: boolean;
  reveal: boolean;
  delayMs: number;
}) {
  const [shown, setShown] = useState(value);

  useEffect(() => {
    if (!spinning) {
      setShown(value);
      return;
    }
    let interval = 0;
    const start = window.setTimeout(() => {
      interval = window.setInterval(() => {
        setShown(1 + Math.floor(Math.random() * sides));
      }, 70);
    }, delayMs);
    const stop = window.setTimeout(() => {
      window.clearInterval(interval);
      setShown(value);
    }, delayMs + TUMBLE_MS);
    return () => {
      window.clearTimeout(start);
      window.clearTimeout(stop);
      window.clearInterval(interval);
    };
  }, [spinning, value, sides, delayMs]);

  const showKept = reveal ? kept : true;
  const isNat20 = reveal && showKept && sides === 20 && value === 20;
  const isNat1 = reveal && showKept && sides === 20 && value === 1;
  const fill = !showKept ? "var(--surface-sunken)" : "var(--dice-face, var(--surface-raised))";
  const stroke = !showKept
    ? "var(--border)"
    : isNat20
      ? "var(--accent)"
      : isNat1
        ? "var(--danger)"
        : "var(--dice-edge, var(--border-strong))";
  const textColor = !showKept
    ? "var(--text-dim)"
    : isNat20
      ? "var(--accent)"
      : isNat1
        ? "var(--danger)"
        : "var(--dice-pip, var(--text-heading))";
  const wrapClass = [
    "die-wrap",
    reveal && isNat20 ? "die-wrap--crit" : "",
    reveal && isNat1 ? "die-wrap--fumble" : "",
  ].filter(Boolean).join(" ");

  return (
    <span className={wrapClass} style={spinning ? { animationDelay: `${delayMs}ms` } : undefined}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 100 100"
        role="img"
        aria-label={
          reveal
            ? `d${sides} showing ${value}${kept ? "" : ", dropped"}`
            : `d${sides} rolling`
        }
        className={["dice-die", spinning ? "dice-die--spin" : ""].filter(Boolean).join(" ")}
        style={spinning ? { animationDelay: `${delayMs}ms` } : undefined}
      >
        <polygon points={diePolygonPoints(sides)} fill={fill} stroke={stroke} strokeWidth={3} strokeLinejoin="round" />
        <text
          x="50"
          y="54"
          textAnchor="middle"
          dominantBaseline="central"
          fontSize={sides >= 100 ? 22 : 32}
          fontWeight="700"
          fill={textColor}
          fontFamily="var(--font-display), serif"
        >
          {shown}
        </text>
        {reveal && !kept && <line x1="18" y1="50" x2="82" y2="50" stroke={stroke} strokeWidth={3} />}
      </svg>
    </span>
  );
}

function CompactDiceGrid({
  term,
  spinning,
}: {
  term: Extract<RollDetailTerm, { kind: "dice" }>;
  spinning: boolean;
}) {
  return (
    <div className={spinning ? "dice-compact dice-compact--spin" : "dice-compact"} aria-label={`${term.dice.length}d${term.sides}`}>
      {term.dice.map((d, i) => (
        <span key={i} className={d.kept ? "dice-compact__pip" : "dice-compact__pip dice-compact__pip--dropped"}>
          {d.value}
        </span>
      ))}
    </div>
  );
}

function diceTerms(detail: RollDetail): Extract<RollDetailTerm, { kind: "dice" }>[] {
  return detail.terms.filter((t): t is Extract<RollDetailTerm, { kind: "dice" }> => t.kind === "dice");
}

function RollGroupCard({ group, onReroll }: { group: RollGroupResult; onReroll: () => void }) {
  const reduce = useReducedMotion();
  const { roll } = group;
  const detail = roll.detail;
  const [settled, setSettled] = useState(reduce);

  const faceBudget = detail
    ? diceTerms(detail).reduce((n, term) => n + (term.dice.length > COMPACT_THRESHOLD ? 0 : term.dice.length), 0)
    : 0;
  const settleMs = reduce ? 0 : TUMBLE_MS + Math.min(Math.max(faceBudget - 1, 0), 4) * STAGGER_MS;

  useEffect(() => {
    if (reduce) {
      setSettled(true);
      return;
    }
    setSettled(false);
    const t = window.setTimeout(() => setSettled(true), settleMs);
    return () => window.clearTimeout(t);
  }, [roll.id, reduce, settleMs]);

  const spinning = !reduce && !settled;
  const banner = settled ? rollBanner(detail) : null;
  const mode = d20KeepMode(roll.formula);
  const chips = detail ? equationChips(detail) : [];

  let stagger = 0;
  function nextDelay(): number {
    const delay = Math.min(stagger, 4) * STAGGER_MS;
    stagger += 1;
    return delay;
  }

  const d20 = detail ? diceTerms(detail).find((t) => t.sides === 20 && t.dice.length === 2) : undefined;
  const contest = mode && d20 ? mode : null;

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

            {contest && d20 && (
              <>
                <p className="contest-caption">
                  {contest === "advantage" ? "Advantage — higher die counts" : "Disadvantage — lower die counts"}
                </p>
                <div className="contest-pair">
                  {d20.dice.map((d, i) => (
                    <div
                      key={i}
                      className={
                        settled
                          ? d.kept
                            ? "contest-die contest-die--counts"
                            : "contest-die contest-die--dropped"
                          : "contest-die"
                      }
                    >
                      <DieFace
                        sides={20}
                        value={d.value}
                        kept={d.kept}
                        size={104}
                        spinning={spinning}
                        reveal={settled}
                        delayMs={nextDelay()}
                      />
                      <span className="contest-die__tag">{settled ? (d.kept ? "Counts" : "Dropped") : "…"}</span>
                    </div>
                  ))}
                </div>
              </>
            )}

            <div className="dice-row">
              {diceTerms(detail).map((term, i) => {
                if (contest && term === d20) return null;
                if (term.dice.length > COMPACT_THRESHOLD) {
                  return <CompactDiceGrid key={i} term={term} spinning={spinning} />;
                }
                return term.dice.map((d, j) => (
                  <DieFace
                    key={`${i}-${j}`}
                    sides={term.sides}
                    value={d.value}
                    kept={d.kept}
                    size={term.dice.length > 1 ? 72 : 96}
                    spinning={spinning}
                    reveal={settled}
                    delayMs={nextDelay()}
                  />
                ));
              })}
            </div>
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
        className="dice-dialog"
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

        {groups.map((g) => (
          <RollGroupCard key={g.id} group={g} onReroll={() => onReroll(g)} />
        ))}

        {actions && <div className="dice-actions">{actions}</div>}
      </div>
    </div>
  );
}
