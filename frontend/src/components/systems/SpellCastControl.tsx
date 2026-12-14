import { useEffect, useRef, useState } from "react";
import type { BuffEffect, ConditionSource, SpellScaling, SrdSpell, DiceRoll, RollMode, SpellHealing } from "shared";
import { scaledSpellDamage, naturalD20, critFormula, formatModifier, formatDiceTerm, d20Formula, resolveD20Modifier, withRollReason } from "shared";
import { RollModeSelect } from "./RollModeSelect";
import { RollTags } from "./RollTags";
import { UseInspirationCheckbox } from "./InspirationControls";
import { useDiceRoll } from "../../dice/DiceRollContext";

type Phase = "idle" | "rolling" | "done";

/** V/S/M for the cast row. A short material note stays inline; a long SRD sentence stays in the
 * rules panel, with only a consumed flag here so the button row doesn't grow a paragraph. */
function castComponentNote(spell: SrdSpell): string | null {
  const c = spell.components;
  if (!c || (!c.verbal && !c.somatic && !c.material)) return null;
  const parts: string[] = [];
  if (c.verbal) parts.push("V");
  if (c.somatic) parts.push("S");
  if (c.material) parts.push("M");
  const letters = parts.join(", ");
  const cost = c.materialCost.trim();
  if (c.material && cost && cost.length <= 90) {
    return `${letters} — ${cost}${c.materialConsumed ? ", consumed" : ""}`;
  }
  if (c.materialConsumed) return `${letters} — consumed`;
  return letters;
}

interface ExtraDamage {
  id: string;
  label: string;
  dice: string;
  type: string;
}

export function SpellCastControl({
  spell,
  spellAttackBonus,
  campaignId,
  ritualOnly = false,
  consumesSlot = false,
  hasSlot = true,
  onConsumeSlot,
  onConcentrate,
  replacesConcentration = null,
  buff = null,
  onBuff,
  availableSlotLevels = [],
  scaling = null,
  // Natural d20 needed to crit (#143/#145) -- 20 unless the caller passes the character's own
  // sheet.critThreshold. No extraCritDice prop: Brutal Critical and Savage Attacks are both
  // written as "melee weapon attack" only (PHB/Volo's), so neither ever applies to spell damage --
  // only the base doubling (critFormula) does, same as any other attack roll.
  critThreshold = 20,
  // Active effects broadly scoped to "any attack" (Bless/Bane, or a homebrew Hex-alike) rather
  // than weapon-only (#169) -- same shapes AttackRollControl already takes, sourced from
  // activeEffectSpellAttackDice/activeEffectSpellDamageDice rather than the unfiltered weapon-
  // attack aggregators.
  extraAttackDice = [],
  extraDamage = [],
  onHit,
  healing = null,
  healingAbilityMod = 0,
  onHeal,
  conditionSource,
  inspirationAvailable = false,
  onSpendInspiration,
}: {
  spell: SrdSpell;
  spellAttackBonus: number | null;
  campaignId: number | null;
  /** True when this spell isn't prepared and is only castable because it's a ritual (Wizard spellbook). */
  ritualOnly?: boolean;
  /** True when casting this spell should spend a spell slot (leveled, prepared, non-ritual). */
  consumesSlot?: boolean;
  /** True when a slot at or above the spell's level is available to spend. */
  hasSlot?: boolean;
  /** Spends a slot of the given level (the one picked in the upcast selector, or the spell's own
   * level when there's no choice to make). */
  onConsumeSlot?: (slotLevel: number) => void;
  /** Distinct slot levels the character has available at or above this spell's level, ascending.
   * A selector only renders when there's more than one -- a Warlock's Pact Magic gives a single
   * level, and most casters have no higher slot free. */
  availableSlotLevels?: number[];
  /** The spell's resolved "At Higher Levels" scaling (curated SRD_SPELL_SCALING or a custom
   * spell's authored fields). Passed in for the same reason as `buff`: keeps the customSpells
   * lookup out of this component. */
  scaling?: SpellScaling | null;
  /** Called when a concentration spell is cast, so the sheet can mark what's being sustained.
   * 5e allows only one at a time, so the sheet replaces rather than stacks. */
  onConcentrate?: () => void;
  /** Name of the spell already being concentrated on, if casting this one would replace it. */
  replacesConcentration?: string | null;
  /** The spell's resolved buff (curated SRD_SPELL_EFFECTS or the custom spell's own `buff`
   * field), if any -- passed in rather than resolved here so this component stays free of the
   * customSpells lookup. Independent of concentration: most curated buffs happen to be
   * concentration spells, but a homebrew one need not be. */
  buff?: BuffEffect | null;
  /** Called when a spell with a resolved buff is cast, so the sheet can add an activeEffect. */
  onBuff?: (buff: BuffEffect) => void;
  critThreshold?: number;
  /** Extra dice terms active effects add to this spell's attack ROLL (Bless's +1d4) -- only the
   * ones scoped to spell attacks, not every active effect. */
  extraAttackDice?: string[];
  /** Active effects that add extra damage dice on a hit with this spell (a Hex-alike). Each is
   * rolled and reported as its own line since it can carry its own damage type. */
  extraDamage?: ExtraDamage[];
  /** Called once, after a confirmed Hit finishes rolling (base damage + every extraDamage entry)
   * -- lets the sheet consume any consumption: "once" effects. Never called on a Miss or on a
   * non-attack-roll spell (a save spell was never "an attack" to trigger them). */
  onHit?: () => void;
  /** The spell's resolved healing (curated SRD_SPELL_HEALING or a custom spell's own
   * healingDice/healingBonus), if any -- #182, passed in the same "resolved by the caller" way
   * `buff` and `scaling` already are. */
  healing?: SpellHealing | null;
  /** The caster's raw spellcasting-ability modifier (no proficiency) -- Cure Wounds-style
   * healing adds this, not the full spell attack bonus. */
  healingAbilityMod?: number;
  /** Called with the rolled total when the caster applies a healing spell to themself. Healing
   * another character is out of scope -- the DM applies numbers to other targets off-sheet the
   * same way attack/damage rolls already work. */
  onHeal?: (amount: number) => void;
  /** Active conditions and exhaustion. Spell attacks use the same modifier as weapon attacks. */
  conditionSource?: ConditionSource;
  /** The character currently holds DM-granted Inspiration. Attack rolls can spend it. */
  inspirationAvailable?: boolean;
  /** Called after the spell attack d20 is rolled with Inspiration. The sheet clears the token. */
  onSpendInspiration?: () => void;
}) {
  const { session, setSessionActions } = useDiceRoll();
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  // Slot level this cast will spend. Defaults to the spell's own level; only adjustable when the
  // character actually has a higher slot free (see availableSlotLevels).
  const [castLevel, setCastLevel] = useState(spell.level);
  const [rollMode, setRollMode] = useState<RollMode>("normal");
  const [spendInspiration, setSpendInspiration] = useState(false);
  useEffect(() => {
    if (!inspirationAvailable) setSpendInspiration(false);
  }, [inspirationAvailable]);
  // Inspiration is spent on the caster's attack roll, not on damage or on the target's save.
  const spending = inspirationAvailable && spendInspiration && spell.requiresAttackRoll;
  const attackMod =
    conditionSource || spending
      ? resolveD20Modifier(
          conditionSource ?? { conditions: [], exhaustionLevel: 0 },
          { kind: "attack" },
          rollMode,
          { inspiration: spending },
        )
      : null;
  // Alignment-split damage (Spirit-Guardians-style radiant/necrotic) -- when the resolved buff
  // offers a choice, the caster picks one here before casting rather than the type being fixed.
  const [chosenDamageType, setChosenDamageType] = useState<string>(buff?.damageTypeOptions?.[0] ?? "");
  const scopedRollRef = useRef<((formula: string, label?: string) => Promise<DiceRoll>) | null>(null);

  const upcastLevels = consumesSlot ? availableSlotLevels.filter((l) => l >= spell.level) : [];
  // A *selector* is only worth showing when there's an actual choice between slot levels.
  const canUpcast = upcastLevels.length > 1;
  // ...but "no choice" is not the same as "cast at base level". A Warlock's Pact Magic gives one
  // slot level, always their highest, so a 1st-level spell cast by a 9th-level Warlock really is
  // cast at 5th and upcasts accordingly -- they simply can't choose otherwise. Use the single
  // available level when there is one; only fall back to the spell's own level when nothing is
  // available to spend (in which case the cast is blocked anyway).
  const forcedLevel = upcastLevels.length === 1 ? upcastLevels[0] : spell.level;
  const effectiveCastLevel = canUpcast ? castLevel : forcedLevel;
  const scaledDamage = spell.damageDice
    ? scaledSpellDamage(spell.damageDice, spell.level, effectiveCastLevel, scaling ?? undefined)
    : undefined;
  const levelsAbove = Math.max(0, effectiveCastLevel - spell.level);
  // Healing formula (#182): scales by upcast the same way damage does (scaledSpellDamage is
  // generic over any base dice string), then adds the caster's ability modifier ONLY when there
  // is a dice component -- "1d8 + spellcasting ability modifier" (Cure Wounds) adds it, but
  // Revivify/Heal/Mass Heal's fixed values ("returns with 1 hit point", "regains 70 hit points")
  // are flat by RAW and never scale with the caster's stats at all. Never adds proficiency, the
  // way an attack roll's bonus does.
  const scaledHealingDice = healing?.dice
    ? scaledSpellDamage(healing.dice, spell.level, effectiveCastLevel, scaling ?? undefined)
    : "";
  const healingFlat = healing ? healing.bonus + (scaledHealingDice ? healingAbilityMod : 0) : 0;
  const healingFormula = healing
    ? [scaledHealingDice, healingFlat !== 0 ? String(healingFlat) : ""].filter(Boolean).join("+") || "0"
    : null;

  async function rollDamagePhase(isCrit: boolean) {
    const scopedRoll = scopedRollRef.current!;
    setPhase("rolling");
    try {
      const formula = isCrit ? critFormula(scaledDamage!) : scaledDamage!;
      await scopedRoll(formula, `${spell.name}${isCrit ? " critical" : ""} damage${levelsAbove > 0 ? ` (lvl ${effectiveCastLevel})` : ""}`);

      for (const e of extraDamage) {
        const dice = isCrit ? critFormula(e.dice) : e.dice;
        await scopedRoll(dice, `${spell.name} bonus damage (${e.label}${e.type ? `, ${e.type}` : ""})`);
      }
      setPhase("done");
      onHit?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Roll failed");
      setPhase("idle");
    }
  }

  async function cast() {
    setError(null);

    if (consumesSlot) onConsumeSlot?.(effectiveCastLevel);
    if (spell.concentration) onConcentrate?.();
    if (buff) {
      const effectiveBuff =
        buff.damageTypeOptions.length > 0
          ? { ...buff, damageType: chosenDamageType || buff.damageTypeOptions[0] }
          : buff;
      onBuff?.(effectiveBuff);
    }

    if (spell.requiresAttackRoll) {
      setPhase("rolling");
      try {
        await session(campaignId, spell.name, async (scopedRoll) => {
          scopedRollRef.current = scopedRoll;
          const formula = d20Formula(attackMod?.mode ?? rollMode, spellAttackBonus ?? 0, extraAttackDice);
          const attackRoll = await scopedRoll(formula, withRollReason(`${spell.name} attack roll`, attackMod?.tags ?? []));
          if (spending) {
            setSpendInspiration(false);
            onSpendInspiration?.();
          }

          if (!spell.damageDice) {
            setPhase("done");
            return;
          }

          const natural = naturalD20(attackRoll.detail);
          if (natural !== null && natural >= critThreshold) {
            setSessionActions(<p style={{ margin: 0, color: "var(--success)", fontWeight: 600 }}>Critical hit!</p>);
            await rollDamagePhase(true);
            return;
          }
          if (natural === 1) {
            setSessionActions(<p style={{ margin: 0, color: "var(--danger)" }}>Critical miss.</p>);
            setPhase("done");
            return;
          }

          setSessionActions(
            <div style={{ display: "flex", gap: "0.5rem" }}>
              <button
                type="button"
                onClick={() => {
                  setSessionActions(null);
                  rollDamagePhase(false);
                }}
              >
                Hit
              </button>
              <button
                type="button"
                onClick={() => {
                  setSessionActions(<p style={{ margin: 0, color: "var(--text-muted)" }}>Miss — no damage.</p>);
                  setPhase("done");
                }}
              >
                Miss
              </button>
            </div>,
          );
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : "Roll failed");
        setPhase("idle");
      }
    } else if (spell.damageDice) {
      setPhase("rolling");
      try {
        await session(campaignId, spell.name, async (scopedRoll) => {
          await scopedRoll(scaledDamage!, `${spell.name} damage${levelsAbove > 0 ? ` (lvl ${effectiveCastLevel})` : ""}`);
        });
        setPhase("done");
      } catch (err) {
        setError(err instanceof Error ? err.message : "Roll failed");
        setPhase("idle");
      }
    } else if (healingFormula) {
      // Healing (#182) rolls into the dice log the same way damage does, then offers an
      // "Apply to self" button with the actual rolled total -- healing another character is out
      // of scope (a single-character-sheet app; the DM applies numbers to other targets off-
      // sheet the same way attack/damage rolls already do).
      setPhase("rolling");
      try {
        await session(campaignId, spell.name, async (scopedRoll) => {
          const roll = await scopedRoll(healingFormula, `${spell.name} healing${levelsAbove > 0 ? ` (lvl ${effectiveCastLevel})` : ""}`);
          const total = roll.total;
          setSessionActions(
            onHeal ? (
              <button
                type="button"
                onClick={() => {
                  onHeal(total);
                  setSessionActions(null);
                }}
              >
                Apply {total} to self
              </button>
            ) : null,
          );
        });
        setPhase("done");
      } catch (err) {
        setError(err instanceof Error ? err.message : "Roll failed");
        setPhase("idle");
      }
    } else {
      setPhase("done");
    }
  }

  const componentNote = castComponentNote(spell);

  return (
    <div style={{ marginTop: "0.25rem" }}>
      <button
        type="button"
        onClick={cast}
        disabled={phase === "rolling"}
        style={consumesSlot && !hasSlot ? { color: "var(--danger)", borderColor: "var(--danger)" } : undefined}
      >
        {ritualOnly ? "Cast as ritual" : "Cast"}
      </button>
      {" "}
      <RollModeSelect value={rollMode} onChange={setRollMode} />
      {spell.requiresAttackRoll && inspirationAvailable && (
        <UseInspirationCheckbox checked={spendInspiration} onChange={setSpendInspiration} />
      )}
      {attackMod && <RollTags tags={attackMod.tags} />}
      {canUpcast && (
        <label style={{ marginLeft: "0.4rem", fontSize: "0.85rem" }}>
          at level{" "}
          <select value={castLevel} onChange={(e) => setCastLevel(Number(e.target.value))}>
            {upcastLevels.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
        </label>
      )}
      {buff && buff.damageTypeOptions.length > 0 && (
        <label style={{ marginLeft: "0.4rem", fontSize: "0.85rem" }}>
          damage type{" "}
          <select value={chosenDamageType} onChange={(e) => setChosenDamageType(e.target.value)}>
            {buff.damageTypeOptions.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </label>
      )}
      {ritualOnly && <small style={{ marginLeft: "0.4rem", color: "var(--text-muted)" }}>(no slot used, +10 min)</small>}
      {consumesSlot && !hasSlot && (
        <small style={{ marginLeft: "0.4rem", color: "var(--danger)" }}>(no slot available)</small>
      )}
      {spell.concentration && (
        <small style={{ marginLeft: "0.4rem", color: replacesConcentration ? "var(--danger)" : "var(--text-muted)" }}>
          {replacesConcentration ? `(concentration — drops ${replacesConcentration})` : "(concentration)"}
        </small>
      )}
      {componentNote && (
        <small style={{ marginLeft: "0.4rem", color: "var(--text-muted)" }}>({componentNote})</small>
      )}
      {healing && (
        <small style={{ marginLeft: "0.4rem", color: "var(--text-muted)" }}>
          (heals {healingFormula})
        </small>
      )}
      {(spell.saveEffect === "half" || spell.saveEffect === "negates" || spell.conditionImposed || spell.areaOfEffect) && (
        <small style={{ marginLeft: "0.4rem", color: "var(--text-muted)" }}>
          (
          {[
            spell.areaOfEffect,
            spell.saveEffect === "half" ? "half on save" : spell.saveEffect === "negates" ? "negates on save" : "",
            spell.conditionImposed,
          ]
            .filter(Boolean)
            .join(", ")}
          )
        </small>
      )}
      {buff && (
        <small style={{ marginLeft: "0.4rem", color: "var(--text-muted)" }}>
          (buffs your attacks:{" "}
          {[
            buff.attackDice ? `${formatDiceTerm(buff.attackDice)} to hit` : "",
            buff.attackBonus ? `${formatModifier(buff.attackBonus)} to hit` : "",
            buff.damageDice
              ? `${formatDiceTerm(buff.damageDice)}${
                  buff.damageTypeOptions.length > 0
                    ? ` ${chosenDamageType || buff.damageTypeOptions[0]}`
                    : buff.damageType
                      ? ` ${buff.damageType}`
                      : ""
                } dmg`
              : "",
            buff.damageBonus ? `${formatModifier(buff.damageBonus)} dmg` : "",
            buff.saveDice ? `${formatDiceTerm(buff.saveDice)} to saves` : "",
          ]
            .filter(Boolean)
            .join(", ")}
          {buff.consumption === "once" ? ", next hit" : ""})
        </small>
      )}
      {levelsAbove > 0 && scaledDamage && scaledDamage !== spell.damageDice && (
        <small style={{ marginLeft: "0.4rem", color: "var(--text-muted)" }}>
          (at {effectiveCastLevel}: {scaledDamage}
          {spell.damageType ? ` ${spell.damageType.toLowerCase()}` : ""})
        </small>
      )}
      {/* The non-damage half of an upcast -- extra targets, longer duration, dispel thresholds.
          Shown whenever the spell has one, since it's the only place these surface at all. */}
      {scaling?.note && (
        <div>
          <small style={{ color: "var(--text-muted)" }}>
            At higher levels: {scaling.note}
            {levelsAbove > 0 ? ` (casting at ${effectiveCastLevel} — ${levelsAbove} above base)` : ""}
          </small>
        </div>
      )}
      {error && <span style={{ color: "var(--danger)", marginLeft: "0.5rem" }}>{error}</span>}
    </div>
  );
}
