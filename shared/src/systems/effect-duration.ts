import { z } from "zod";

/**
 * How long an active effect or a concentration spell lasts.
 *
 * Missing entirely means "until removed by hand" — sheets saved before durations
 * existed omit the field and keep working.
 *
 * Time is stored as remaining combat rounds so a tracker round is one subtraction:
 * - rounds: 1 round each
 * - minutes: 10 rounds each (PHB: a round is about 6 seconds)
 * - hours: 600 rounds each (60 minutes)
 *
 * Rest units do not tick in combat. A short rest clears "short-rest". A long rest
 * clears both rest units (and the sheet's long rest still drops every effect).
 */
export const ROUNDS_PER_MINUTE = 10;
export const ROUNDS_PER_HOUR = 60 * ROUNDS_PER_MINUTE;
/** Caps a stored duration so a typed amount cannot fail schema validation. */
export const MAX_DURATION_ROUNDS = 1_000_000;

export const EFFECT_DURATION_UNITS = ["rounds", "minutes", "hours", "short-rest", "long-rest"] as const;
export type EffectDurationUnit = (typeof EFFECT_DURATION_UNITS)[number];

export const effectDurationSchema = z
  .object({
    unit: z.enum(EFFECT_DURATION_UNITS),
    /** Remaining combat rounds for time units. 0 for rest units. */
    remainingRounds: z.number().int().min(0).max(MAX_DURATION_ROUNDS).default(0),
  })
  .strict();
export type EffectDuration = z.infer<typeof effectDurationSchema>;

const TIME_UNITS = new Set<EffectDurationUnit>(["rounds", "minutes", "hours"]);

export function makeEffectDuration(unit: EffectDurationUnit, amount = 1): EffectDuration {
  if (unit === "short-rest" || unit === "long-rest") return { unit, remainingRounds: 0 };
  const n = Math.max(1, Math.min(9999, Math.floor(Number.isFinite(amount) ? amount : 1)));
  const rounds = unit === "rounds" ? n : unit === "minutes" ? n * ROUNDS_PER_MINUTE : n * ROUNDS_PER_HOUR;
  return { unit, remainingRounds: Math.min(MAX_DURATION_ROUNDS, rounds) };
}

/**
 * The number a duration editor should show: whole rounds, minutes, or hours.
 * Ceils partial units so "8 hours" stays 8 until a full hour has been spent.
 */
export function durationAmount(duration: EffectDuration): number {
  if (duration.unit === "minutes") return Math.max(1, Math.ceil(duration.remainingRounds / ROUNDS_PER_MINUTE));
  if (duration.unit === "hours") return Math.max(1, Math.ceil(duration.remainingRounds / ROUNDS_PER_HOUR));
  if (duration.unit === "rounds") return Math.max(0, duration.remainingRounds);
  return 1;
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/** Remaining time as a player would read it, or null when the effect has no duration. */
export function formatEffectDuration(duration: EffectDuration | undefined | null): string | null {
  if (!duration) return null;
  if (duration.unit === "short-rest") return "until short rest";
  if (duration.unit === "long-rest") return "until long rest";
  const rounds = duration.remainingRounds;
  if (rounds <= 0) return "ending";
  if (duration.unit === "hours" && rounds >= ROUNDS_PER_HOUR) return plural(Math.ceil(rounds / ROUNDS_PER_HOUR), "hour");
  if ((duration.unit === "hours" || duration.unit === "minutes") && rounds >= ROUNDS_PER_MINUTE) {
    return plural(Math.ceil(rounds / ROUNDS_PER_MINUTE), "minute");
  }
  return plural(rounds, "round");
}

/**
 * SRD duration prose ("Up to 1 minute", "8 hours", "1 round", "7 days") into a duration.
 * Instantaneous, Special, and Until dispelled stay unset — those last until removed by hand.
 * Days become hours (24 each), the longest time unit the sheet edits.
 */
export function spellDurationFromText(text: string | undefined | null): EffectDuration | undefined {
  if (!text) return undefined;
  const normalized = text.trim().toLowerCase().replace(/^up to\s+/, "");
  const match = normalized.match(/^(\d+)\s+(round|minute|hour|day)s?$/);
  if (!match) return undefined;
  const n = Number(match[1]);
  const unit = match[2];
  if (!Number.isFinite(n) || n < 1) return undefined;
  if (unit === "round") return makeEffectDuration("rounds", n);
  if (unit === "minute") return makeEffectDuration("minutes", n);
  if (unit === "hour") return makeEffectDuration("hours", n);
  return makeEffectDuration("hours", n * 24);
}

export function formatDurationEnded(names: readonly string[]): string {
  const unique: string[] = [];
  for (const name of names) {
    const trimmed = name.trim();
    if (trimmed && !unique.includes(trimmed)) unique.push(trimmed);
  }
  if (unique.length === 0) return "";
  if (unique.length === 1) return `${unique[0]} ended.`;
  if (unique.length === 2) return `${unique[0]} and ${unique[1]} ended.`;
  return `${unique.slice(0, -1).join(", ")}, and ${unique[unique.length - 1]} ended.`;
}

interface TimedEffect {
  name: string;
  duration?: EffectDuration;
  endsWithConcentration?: boolean;
}

interface TimedConcentration {
  spellName: string;
  duration?: EffectDuration;
}

export interface DurationTick<E, C> {
  effects: E[];
  concentration: C | null;
  /** Effect and spell names that were removed, suitable for a one-line notice. */
  expired: string[];
  changed: boolean;
}

function tickOne(duration: EffectDuration | undefined, rounds: number): EffectDuration | "expired" | undefined {
  if (!duration || !TIME_UNITS.has(duration.unit)) return duration;
  const remainingRounds = duration.remainingRounds - rounds;
  if (remainingRounds <= 0) return "expired";
  if (remainingRounds === duration.remainingRounds) return duration;
  return { ...duration, remainingRounds };
}

function unchanged<E, C>(effects: E[], concentration: C | null): DurationTick<E, C> {
  return { effects, concentration, expired: [], changed: false };
}

/**
 * Subtract `rounds` from every time-based duration. Rest durations are left alone.
 * An effect at 0 is removed (its roll bonuses leave with it, since those are derived
 * from the active-effect list). Concentration at 0 ends the spell and any effect
 * flagged endsWithConcentration, the same pairing breakConcentration uses.
 */
export function advanceEffectDurations<E extends TimedEffect, C extends TimedConcentration>(
  effects: E[],
  concentration: C | null,
  rounds: number,
): DurationTick<E, C> {
  if (!Number.isFinite(rounds) || rounds <= 0) return unchanged(effects, concentration);

  const expired: string[] = [];
  let changed = false;
  const nextEffects: E[] = [];
  for (const effect of effects) {
    const ticked = tickOne(effect.duration, rounds);
    if (ticked === "expired") {
      expired.push(effect.name || "Effect");
      changed = true;
      continue;
    }
    if (ticked && ticked !== effect.duration) {
      nextEffects.push({ ...effect, duration: ticked });
      changed = true;
    } else {
      nextEffects.push(effect);
    }
  }

  let nextConcentration = concentration;
  let concentrationEnded = false;
  if (concentration) {
    const ticked = tickOne(concentration.duration, rounds);
    if (ticked === "expired") {
      concentrationEnded = true;
      changed = true;
      expired.push(concentration.spellName);
    } else if (ticked && ticked !== concentration.duration) {
      nextConcentration = { ...concentration, duration: ticked };
      changed = true;
    }
  }

  if (concentrationEnded) {
    const kept: E[] = [];
    for (const effect of nextEffects) {
      if (effect.endsWithConcentration) {
        if (effect.name) expired.push(effect.name);
        changed = true;
        continue;
      }
      kept.push(effect);
    }
    nextConcentration = null;
    if (!changed) return unchanged(effects, concentration);
    return { effects: kept, concentration: nextConcentration, expired, changed: true };
  }

  if (!changed) return unchanged(effects, concentration);
  return { effects: nextEffects, concentration: nextConcentration, expired, changed: true };
}

function clearedByRest(duration: EffectDuration | undefined, rest: "short" | "long"): boolean {
  if (!duration) return false;
  if (duration.unit === "short-rest") return true;
  return rest === "long" && duration.unit === "long-rest";
}

/**
 * Drop effects (and concentration) whose duration is the rest being taken.
 * A short rest clears "until short rest". A long rest clears both rest units.
 * Effects with no duration, or with rounds/minutes/hours still left, stay.
 * Concentration ending on a rest also drops effects flagged endsWithConcentration.
 */
export function clearRestDurations<E extends TimedEffect, C extends TimedConcentration>(
  effects: E[],
  concentration: C | null,
  rest: "short" | "long",
): DurationTick<E, C> {
  const expired: string[] = [];
  let changed = false;
  const kept: E[] = [];
  for (const effect of effects) {
    if (clearedByRest(effect.duration, rest)) {
      expired.push(effect.name || "Effect");
      changed = true;
      continue;
    }
    kept.push(effect);
  }

  let nextConcentration = concentration;
  if (concentration && clearedByRest(concentration.duration, rest)) {
    expired.push(concentration.spellName);
    changed = true;
    nextConcentration = null;
    const still: E[] = [];
    for (const effect of kept) {
      if (effect.endsWithConcentration) {
        if (effect.name) expired.push(effect.name);
        continue;
      }
      still.push(effect);
    }
    if (!changed) return unchanged(effects, concentration);
    return { effects: still, concentration: null, expired, changed: true };
  }

  if (!changed) return unchanged(effects, concentration);
  return { effects: kept, concentration: nextConcentration, expired, changed: true };
}

export interface RoundAnchor {
  encounterId: number;
  round: number;
}

/**
 * How many combat rounds elapsed between two initiative snapshots.
 * A new encounter id, an inactive encounter, or a stale lower round does not tick.
 * The same encounter reporting a higher round ticks by the difference, so a missed
 * intermediate event still catches up.
 */
export function combatRoundsAdvanced(
  previous: RoundAnchor | null,
  snapshot: { id: number; isActive: boolean; round: number } | null,
): { anchor: RoundAnchor | null; advanced: number } {
  if (snapshot == null || !snapshot.isActive) return { anchor: null, advanced: 0 };
  if (previous == null || previous.encounterId !== snapshot.id) {
    return { anchor: { encounterId: snapshot.id, round: snapshot.round }, advanced: 0 };
  }
  if (snapshot.round <= previous.round) return { anchor: previous, advanced: 0 };
  return {
    anchor: { encounterId: snapshot.id, round: snapshot.round },
    advanced: snapshot.round - previous.round,
  };
}
