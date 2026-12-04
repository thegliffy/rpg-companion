import type { RollDetail, RollDetailDiceTerm } from "../types.js";
import { naturalD20 } from "./crit.js";

export type D20KeepMode = "advantage" | "disadvantage";

/**
 * Advantage / disadvantage is already encoded in the formula the app rolled
 * (`2d20kh1` / `2d20kl1` from `d20Formula`). This only labels that formula for
 * the dice tray. It does not choose which face was kept — the roll detail's
 * `kept` flags are the source of truth for that.
 */
export function d20KeepMode(formula: string): D20KeepMode | null {
  const compact = formula.replace(/\s+/g, "").toLowerCase();
  if (/(^|[+-])2d20kh\d/.test(compact)) return "advantage";
  if (/(^|[+-])2d20kl\d/.test(compact)) return "disadvantage";
  return null;
}

export type RollBanner = "critical" | "fumble";

/**
 * A natural 20 or natural 1 on the *kept* d20. Dropped dice never light the
 * banner: `naturalD20` already skips them, which is what makes disadvantage
 * safe to celebrate.
 */
export function rollBanner(detail: RollDetail | null): RollBanner | null {
  const natural = naturalD20(detail);
  if (natural === 20) return "critical";
  if (natural === 1) return "fumble";
  return null;
}

export interface EquationChip {
  kind: "dice" | "mod";
  /** Signed contribution. Dice use the term subtotal, which already excludes dropped faces. */
  value: number;
  label: string;
}

/** Walks the structured terms in order. Does not re-sum faces or re-roll anything. */
export function equationChips(detail: RollDetail): EquationChip[] {
  const chips: EquationChip[] = [];
  let sign = 1;
  for (const term of detail.terms) {
    if (term.kind === "operator") {
      sign = term.op === "-" ? -1 : 1;
      continue;
    }
    const raw = term.kind === "dice" ? term.subtotal : term.value;
    chips.push({
      kind: term.kind === "dice" ? "dice" : "mod",
      value: sign * raw,
      label: term.kind === "dice" ? diceLabel(term) : "Modifier",
    });
    sign = 1;
  }
  return chips;
}

function diceLabel(term: RollDetailDiceTerm): string {
  return `${term.dice.length}d${term.sides}`;
}

/** First chip is unsigned unless negative; later chips always carry a sign. Uses a minus glyph. */
export function formatChipValue(value: number, first: boolean): string {
  const body = String(Math.abs(value));
  if (value < 0) return `−${body}`;
  if (first) return body;
  return `+${body}`;
}

export function equationTotal(chips: EquationChip[]): number {
  return chips.reduce((sum, chip) => sum + chip.value, 0);
}
