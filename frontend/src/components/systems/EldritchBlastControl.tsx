import { useEffect, useState } from "react";
import type { ConditionSource, EldritchBlastProfile, RollMode } from "shared";
import { naturalD20, critFormula, d20Formula, resolveD20Modifier, withRollReason } from "shared";
import { RollModeSelect } from "./RollModeSelect";
import { RollTags } from "./RollTags";
import { UseInspirationCheckbox } from "./InspirationControls";
import { useDiceRoll } from "../../dice/DiceRollContext";

interface ExtraDamage {
  id: string;
  label: string;
  dice: string;
  type: string;
}

/**
 * Dedicated cast control for Eldritch Blast: rolls one attack + one damage per beam (beam count
 * scales with level), with Agonizing Blast's Charisma bonus already baked into `profile.damageDice`
 * and Eldritch Spear's range / Repelling Blast's push shown as annotations. This is what makes those
 * invocations "actually affect the spell" -- the generic SpellCastControl only rolls a single
 * attack+damage and knows nothing about beams or invocations.
 */
export function EldritchBlastControl({
  profile,
  spellAttackBonus,
  campaignId,
  // No extraCritDice prop, same reasoning as SpellCastControl: Brutal Critical/Savage Attacks are
  // both melee-weapon-only, so a spell attack (even a cantrip like this one) never gets them.
  critThreshold = 20,
  // Active effects broadly scoped to "any attack" (Bless/Bane, or a homebrew Hex-alike) rather
  // than weapon-only (#169) -- same shapes SpellCastControl/AttackRollControl take. This control
  // has no hit/miss gate at all (it always rolls damage right after each beam's attack), so
  // extraDamage entries append as extra per-beam rolls unconditionally, same as the base damage.
  extraAttackDice = [],
  extraDamage = [],
  conditionSource,
  inspirationAvailable = false,
  onSpendInspiration,
}: {
  profile: EldritchBlastProfile;
  spellAttackBonus: number | null;
  campaignId: number | null;
  critThreshold?: number;
  extraAttackDice?: string[];
  extraDamage?: ExtraDamage[];
  /** Active conditions and exhaustion. Each beam is an attack roll. */
  conditionSource?: ConditionSource;
  /** The character currently holds DM-granted Inspiration. */
  inspirationAvailable?: boolean;
  /** Called after the first beam's attack roll spends Inspiration. Later beams are unchanged. */
  onSpendInspiration?: () => void;
}) {
  const { session } = useDiceRoll();
  const [rolling, setRolling] = useState(false);
  const [rollMode, setRollMode] = useState<RollMode>("normal");
  const [spendInspiration, setSpendInspiration] = useState(false);
  useEffect(() => {
    if (!inspirationAvailable) setSpendInspiration(false);
  }, [inspirationAvailable]);
  // One token covers one attack roll. Eldritch Blast makes a roll per beam, so only the first
  // beam gains the advantage.
  const spending = inspirationAvailable && spendInspiration;
  const plainMod = conditionSource ? resolveD20Modifier(conditionSource, { kind: "attack" }, rollMode) : null;
  const inspiredMod = spending
    ? resolveD20Modifier(
        conditionSource ?? { conditions: [], exhaustionLevel: 0 },
        { kind: "attack" },
        rollMode,
        { inspiration: true },
      )
    : null;
  const attackMod = spending ? inspiredMod : plainMod;
  const [error, setError] = useState<string | null>(null);

  async function cast() {
    setRolling(true);
    setError(null);
    try {
      // Every beam's attack + damage joins one session/modal (#138) rather than popping a dialog
      // per beam -- each beam still crits independently (#145). Inspiration, if spent, applies
      // only to the first beam: the token is one attack roll.
      await session(campaignId, `Eldritch Blast (${profile.beams} beam${profile.beams > 1 ? "s" : ""})`, async (roll) => {
        for (let i = 0; i < profile.beams; i++) {
          const mod = i === 0 && spending ? inspiredMod : plainMod;
          const attackFormula = d20Formula(mod?.mode ?? rollMode, spellAttackBonus ?? 0, extraAttackDice);
          const attack = await roll(attackFormula, withRollReason(`Beam ${i + 1} attack`, mod?.tags ?? []));
          if (i === 0 && spending) {
            setSpendInspiration(false);
            onSpendInspiration?.();
          }
          const natural = naturalD20(attack.detail);
          const isCrit = natural !== null && natural >= critThreshold;
          const damageFormula = isCrit ? critFormula(profile.damageDice) : profile.damageDice;
          await roll(damageFormula, `Beam ${i + 1}${isCrit ? " critical" : ""} damage`);

          for (const e of extraDamage) {
            const dice = isCrit ? critFormula(e.dice) : e.dice;
            await roll(dice, `Beam ${i + 1} bonus damage (${e.label}${e.type ? `, ${e.type}` : ""})`);
          }
        }
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Roll failed");
    } finally {
      setRolling(false);
    }
  }

  return (
    <div style={{ marginTop: "0.25rem" }}>
      <button type="button" onClick={cast} disabled={rolling}>
        Cast Eldritch Blast ({profile.beams} beam{profile.beams > 1 ? "s" : ""})
      </button>{" "}
      <RollModeSelect value={rollMode} onChange={setRollMode} />{" "}
      {inspirationAvailable && (
        <UseInspirationCheckbox
          checked={spendInspiration}
          onChange={setSpendInspiration}
          hint="Spend Inspiration on the first beam only. That attack is made with advantage, then the token clears. Later beams roll normally."
        />
      )}{" "}
      {attackMod && <RollTags tags={attackMod.tags} />}{" "}
      <small style={{ color: "var(--text-muted)" }}>
        {profile.rangeFeet} ft · {profile.damageDice} force per beam
        {profile.agonizing ? " (Agonizing Blast)" : ""}
        {profile.eldritchSpear ? " · Eldritch Spear" : ""}
        {profile.push ? " · Repelling Blast: push 10 ft on hit" : ""}
      </small>
      {error && <span style={{ color: "var(--danger)", marginLeft: "0.5rem" }}>{error}</span>}
    </div>
  );
}
