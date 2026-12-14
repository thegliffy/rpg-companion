import type { Dnd5eAbility, Dnd5eCondition, RollMode } from "./dnd5e.js";

/**
 * How conditions, exhaustion, and noisy armor change a d20 roll or a derived stat.
 *
 * Applied automatically (the app knows them from the sheet alone):
 * - Poisoned: disadvantage on attack rolls and ability checks.
 * - Blinded: disadvantage on attack rolls.
 * - Invisible: advantage on attack rolls.
 * - Prone: disadvantage on attack rolls.
 * - Unconscious: disadvantage on attack rolls (the creature falls prone).
 * - Restrained: disadvantage on attack rolls and Dexterity saving throws.
 * - Paralyzed, petrified, stunned, unconscious: Strength and Dexterity saves auto-fail.
 * - Exhaustion 1+: disadvantage on ability checks (including initiative and skills).
 * - Exhaustion 3+: disadvantage also on attack rolls and saving throws (including death saves).
 * - Armor with stealth disadvantage: disadvantage on Dexterity (Stealth) checks.
 * - Exhaustion 2–4: speed halved. Exhaustion 5+: speed 0.
 * - Grappled, restrained, paralyzed, petrified, stunned, unconscious: speed 0.
 * - Exhaustion 4+: hit point maximum halved. The stored maximum is left alone; callers
 *   display and cap against the adjusted value.
 *
 * Left as display-only notes (situationalConditionNotes): anything that depends on
 * visibility, distance, who the target is, or whether a check uses sight or hearing.
 * Frightened's disadvantage is one of those — it applies only while the source of fear
 * is in line of sight.
 *
 * Advantage and disadvantage never stack. One source of each cancels every source of
 * the other, including the player's manual selector (PHB: "you are considered to have
 * neither"). Automatic failure ignores advantage and disadvantage.
 *
 * DM-granted Inspiration is not a condition. The player spends the sheet's one token
 * on a single attack roll, ability check, or saving throw (including initiative and
 * death saves). Pass `options.inspiration` for that roll; it is one more source of
 * advantage and follows the same cancellation rule. The caller clears the token after
 * the d20 is actually rolled — an automatic failure returns before Inspiration applies.
 */

export interface ConditionSource {
  conditions: readonly Dnd5eCondition[];
  exhaustionLevel: number;
  /** Equipped body armor imposes disadvantage on Stealth. Shields do not. */
  armorStealthDisadvantage?: boolean;
}

export type D20Context =
  | { kind: "ability"; ability: Dnd5eAbility }
  | { kind: "skill"; skillId: string }
  | { kind: "save"; ability: Dnd5eAbility }
  | { kind: "death" }
  | { kind: "attack" }
  /** Initiative is a Dexterity check, so check-wide disadvantages apply. */
  | { kind: "initiative" };

export interface D20Modifier {
  /** The mode to actually roll, after 5e cancellation. */
  mode: RollMode;
  /** True when at least one advantage and one disadvantage wiped each other out. */
  cancelled: boolean;
  /** Conditions that make the roll an automatic failure. Empty when a roll is made. */
  autoFail: string[];
  /**
   * Short reasons for the UI, e.g. "Disadv: Poisoned", "Disadv: Armor",
   * "Cancels to normal". The manual selector is not repeated here — the control
   * already shows it. Empty when nothing automatic applies.
   */
  tags: string[];
}

export interface MovementAdjustment {
  /** 1 unchanged, 0.5 halved, 0 set to zero. Applied after bonuses and multipliers. */
  multiplier: number;
  tags: string[];
}

export interface HpMaxAdjustment {
  max: number;
  /** "Max HP halved: Exhaustion N", or null when exhaustion is below 4. */
  tag: string | null;
}

const SPEED_ZERO: readonly Dnd5eCondition[] = [
  "grappled",
  "restrained",
  "paralyzed",
  "petrified",
  "stunned",
  "unconscious",
];

const AUTO_FAIL_SAVES: readonly Dnd5eCondition[] = ["paralyzed", "petrified", "stunned", "unconscious"];

const SITUATIONAL: Partial<Record<Dnd5eCondition, string>> = {
  blinded: "Blinded: sight-based checks auto-fail. Attacks against you have advantage.",
  charmed: "Charmed: you can't attack the charmer, who has advantage on social checks against you.",
  deafened: "Deafened: hearing-based checks auto-fail.",
  frightened:
    "Frightened: disadvantage on attacks and checks while the source of fear is in line of sight. You can't willingly move closer.",
  incapacitated: "Incapacitated: you can't take actions or reactions.",
  invisible: "Invisible: attacks against you have disadvantage.",
  paralyzed: "Paralyzed: attacks against you have advantage. A hit from within 5 feet is a critical hit.",
  petrified: "Petrified: attacks against you have advantage, and you have resistance to all damage.",
  prone: "Prone: attacks against you have advantage within 5 feet, and disadvantage from farther away.",
  restrained: "Restrained: attacks against you have advantage.",
  stunned: "Stunned: attacks against you have advantage.",
  unconscious: "Unconscious: attacks against you have advantage. A hit from within 5 feet is a critical hit.",
};

function clampExhaustion(level: number): number {
  if (!Number.isFinite(level)) return 0;
  return Math.max(0, Math.min(6, Math.floor(level)));
}

function has(conditions: readonly Dnd5eCondition[], condition: Dnd5eCondition): boolean {
  return conditions.includes(condition);
}

function push(list: string[], reason: string) {
  if (!list.includes(reason)) list.push(reason);
}

function isAbilityCheck(context: D20Context): boolean {
  return context.kind === "ability" || context.kind === "skill" || context.kind === "initiative";
}

/** Appends automatic reason tags to a dice-log label. The formula itself carries the mode. */
export function withRollReason(label: string, tags: readonly string[]): string {
  return tags.length > 0 ? `${label} (${tags.join(", ")})` : label;
}

/**
 * Resolves the d20 mode for one roll. `manual` is the player's advantage selector.
 * Any advantage plus any disadvantage — from conditions, exhaustion, armor, Inspiration,
 * or that selector — becomes a normal roll.
 *
 * `options.inspiration` spends DM-granted Inspiration on this roll (advantage). Every
 * current d20 context qualifies: attacks, ability checks, initiative, saves, and death
 * saves. Damage rolls are not a d20 context, so they cannot spend it.
 */
export function resolveD20Modifier(
  source: ConditionSource,
  context: D20Context,
  manual: RollMode = "normal",
  options?: { inspiration?: boolean },
): D20Modifier {
  const level = clampExhaustion(source.exhaustionLevel);
  const conditions = source.conditions;
  const advantage: string[] = [];
  const disadvantage: string[] = [];

  if (context.kind === "save" && (context.ability === "str" || context.ability === "dex")) {
    const autoFail = AUTO_FAIL_SAVES.filter((c) => has(conditions, c)).map(labelFor);
    if (autoFail.length > 0) {
      return {
        mode: "normal",
        cancelled: false,
        autoFail,
        tags: autoFail.map((reason) => `Auto-fail: ${reason}`),
      };
    }
  }

  if (context.kind === "attack") {
    if (has(conditions, "poisoned")) push(disadvantage, "Poisoned");
    if (has(conditions, "blinded")) push(disadvantage, "Blinded");
    if (has(conditions, "prone")) push(disadvantage, "Prone");
    if (has(conditions, "restrained")) push(disadvantage, "Restrained");
    if (has(conditions, "unconscious")) push(disadvantage, "Unconscious");
    if (has(conditions, "invisible")) push(advantage, "Invisible");
    if (level >= 3) push(disadvantage, `Exhaustion ${level}`);
  }

  if (isAbilityCheck(context)) {
    if (has(conditions, "poisoned")) push(disadvantage, "Poisoned");
    if (level >= 1) push(disadvantage, `Exhaustion ${level}`);
    if (context.kind === "skill" && context.skillId === "stealth" && source.armorStealthDisadvantage) {
      push(disadvantage, "Armor");
    }
  }

  if (context.kind === "save" || context.kind === "death") {
    if (level >= 3) push(disadvantage, `Exhaustion ${level}`);
  }
  if (context.kind === "save" && context.ability === "dex" && has(conditions, "restrained")) {
    push(disadvantage, "Restrained");
  }

  // After the auto-fail return above, so a roll that never happens does not gain the tag.
  // The caller clears the sheet token only once this roll is actually made.
  if (options?.inspiration) push(advantage, "Inspiration");

  const hasAdvantage = advantage.length > 0 || manual === "advantage";
  const hasDisadvantage = disadvantage.length > 0 || manual === "disadvantage";
  const cancelled = hasAdvantage && hasDisadvantage;
  const mode: RollMode = cancelled ? "normal" : hasAdvantage ? "advantage" : hasDisadvantage ? "disadvantage" : "normal";

  const tags = [
    ...advantage.map((reason) => `Adv: ${reason}`),
    ...disadvantage.map((reason) => `Disadv: ${reason}`),
  ];
  if (cancelled && tags.length > 0) tags.push("Cancels to normal");

  return { mode, cancelled, autoFail: [], tags };
}

function labelFor(condition: Dnd5eCondition): string {
  return condition.charAt(0).toUpperCase() + condition.slice(1);
}

/** Speed multiplier and the reason tags that explain it. Does not read the base speed. */
export function movementAdjustment(source: ConditionSource): MovementAdjustment {
  const level = clampExhaustion(source.exhaustionLevel);
  const tags: string[] = [];
  for (const condition of SPEED_ZERO) {
    if (has(source.conditions, condition)) push(tags, `Speed 0: ${labelFor(condition)}`);
  }
  if (level >= 5) push(tags, `Speed 0: Exhaustion ${level}`);
  if (tags.length > 0) return { multiplier: 0, tags };
  if (level >= 2) {
    return { multiplier: 0.5, tags: [`Speed halved: Exhaustion ${level}`] };
  }
  return { multiplier: 1, tags: [] };
}

/** Walking or special speed after exhaustion and conditions. The caller's base value is unchanged. */
export function adjustedMovementSpeed(speed: number, source: ConditionSource): number {
  const base = Number.isFinite(speed) ? speed : 0;
  const { multiplier } = movementAdjustment(source);
  return Math.max(0, Math.floor(base * multiplier));
}

/**
 * Hit point maximum after exhaustion 4+. `baseMax` is the character's real maximum
 * (the stored value, or the level-up formula). This never writes that number back.
 */
export function adjustHpMax(baseMax: number, exhaustionLevel: number): HpMaxAdjustment {
  const level = clampExhaustion(exhaustionLevel);
  const base = Number.isFinite(baseMax) ? Math.max(0, Math.floor(baseMax)) : 0;
  if (level >= 4) return { max: Math.floor(base / 2), tag: `Max HP halved: Exhaustion ${level}` };
  return { max: base, tag: null };
}

/** Effects the sheet can name but cannot apply, because they depend on the situation. */
export function situationalConditionNotes(
  conditions: readonly Dnd5eCondition[],
  exhaustionLevel = 0,
): string[] {
  const notes: string[] = [];
  for (const condition of conditions) {
    const note = SITUATIONAL[condition];
    if (note && !notes.includes(note)) notes.push(note);
  }
  if (clampExhaustion(exhaustionLevel) >= 6) notes.push("Exhaustion 6: you die.");
  return notes;
}
