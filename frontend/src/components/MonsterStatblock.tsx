import { abilityModifier, formatModifier, formatMonsterCR } from "shared";
import type { BookSource, SrdMonster } from "shared";
import { AttackRollControl } from "./systems/AttackRollControl";
import { cardRaised } from "../styles";
import { LookUpInBooks, ViewInBookLink } from "./BookCitations";

function speedText(speed: SrdMonster["speed"]): string {
  return Object.entries(speed)
    .filter(([, v]) => v)
    .map(([k, v]) => `${k} ${v} ft`)
    .join(", ");
}

function sensesText(senses: SrdMonster["senses"]): string {
  const parts = (["blindsight", "darkvision", "tremorsense", "truesight"] as const)
    .filter((k) => senses[k])
    .map((k) => `${k} ${senses[k]} ft`);
  parts.push(`passive Perception ${senses.passivePerception}`);
  return parts.join(", ");
}

/** The bestiary stat block. Shared with the random-encounter panel so a generated
 * monster opens the same layout the bestiary uses. */
export function MonsterStatblock({ monster, bookSource }: { monster: SrdMonster; bookSource?: BookSource | null }) {
  return (
    <div style={cardRaised}>
      <div style={{ display: "flex", gap: "0.6rem", alignItems: "baseline", flexWrap: "wrap" }}>
        <h2 style={{ marginBottom: 0, fontFamily: "var(--font-display)" }}>{monster.name}</h2>
        <LookUpInBooks query={monster.name} />
      </div>
      <ViewInBookLink source={bookSource} />
      <p style={{ marginTop: "0.2rem", fontStyle: "italic", color: "var(--text-muted)" }}>
        {monster.size} {monster.type}, {monster.alignment}
      </p>

      <div style={{ display: "grid", gridTemplateColumns: "auto auto", gap: "0.2rem 1rem", fontSize: "0.9rem" }}>
        <span>Challenge Rating</span>
        <strong>
          {formatMonsterCR(monster.cr)} ({monster.xp} XP)
        </strong>
        <span>Armor Class</span>
        <strong>{monster.ac}</strong>
        <span>Hit Points</span>
        <strong>
          {monster.hp} ({monster.hitDice})
        </strong>
        <span>Speed</span>
        <strong>{speedText(monster.speed)}</strong>
      </div>

      <div className="monster-abilities">
        {(["str", "dex", "con", "int", "wis", "cha"] as const).map((a) => (
          <div key={a}>
            <div style={{ fontWeight: "bold" }}>{a.toUpperCase()}</div>
            <div>
              {monster[a]} ({formatModifier(abilityModifier(monster[a]))})
            </div>
          </div>
        ))}
      </div>

      <p style={{ fontSize: "0.85rem" }}>
        <strong>Senses</strong> {sensesText(monster.senses)}
        <br />
        {monster.skills && monster.skills.length > 0 && (
          <>
            <strong>Skills</strong> {monster.skills.map((s) => `${s.name} +${s.bonus}`).join(", ")}
            <br />
          </>
        )}
        <strong>Languages</strong> {monster.languages || "—"}
        {monster.damageVulnerabilities.length > 0 && (
          <>
            <br />
            <strong>Vulnerabilities</strong> {monster.damageVulnerabilities.join(", ")}
          </>
        )}
        {monster.damageResistances.length > 0 && (
          <>
            <br />
            <strong>Resistances</strong> {monster.damageResistances.join(", ")}
          </>
        )}
        {monster.damageImmunities.length > 0 && (
          <>
            <br />
            <strong>Damage Immunities</strong> {monster.damageImmunities.join(", ")}
          </>
        )}
        {monster.conditionImmunities.length > 0 && (
          <>
            <br />
            <strong>Condition Immunities</strong> {monster.conditionImmunities.join(", ")}
          </>
        )}
      </p>

      {monster.specialAbilities.length > 0 && (
        <div>
          <h3>Special abilities</h3>
          {monster.specialAbilities.map((sa) => (
            <p key={sa.name} style={{ fontSize: "0.9rem" }}>
              <strong>{sa.name}.</strong> {sa.desc}
            </p>
          ))}
        </div>
      )}

      {monster.actions.length > 0 && (
        <div>
          <h3>Actions</h3>
          {monster.actions.map((a) => (
            <div key={a.name} style={{ marginBottom: "0.5rem" }}>
              <p style={{ fontSize: "0.9rem", marginBottom: "0.2rem" }}>
                <strong>{a.name}.</strong> {a.desc}
              </p>
              {a.attackBonus !== undefined && a.damageDice !== undefined && a.damageType !== undefined && (
                <AttackRollControl
                  name={`${monster.name} ${a.name}`}
                  attackBonus={a.attackBonus}
                  magicBonus={0}
                  damageDice={a.damageDice}
                  damageType={a.damageType}
                  campaignId={null}
                />
              )}
            </div>
          ))}
        </div>
      )}

      {monster.legendaryActions && monster.legendaryActions.length > 0 && (
        <div>
          <h3>Legendary Actions</h3>
          <p style={{ fontSize: "0.85rem", color: "var(--text-muted)", marginTop: "-0.3rem" }}>
            {monster.name} can take {monster.legendaryActionsPerRound ?? 3} legendary action
            {(monster.legendaryActionsPerRound ?? 3) === 1 ? "" : "s"}, choosing from the options below. Only one
            option can be used at a time and only at the end of another creature's turn. {monster.name} regains
            spent legendary actions at the start of its turn.
          </p>
          {monster.legendaryActions.map((a) => (
            <div key={a.name} style={{ marginBottom: "0.5rem" }}>
              <p style={{ fontSize: "0.9rem", marginBottom: "0.2rem" }}>
                <strong>{a.name}.</strong> {a.desc}
              </p>
              {a.attackBonus !== undefined && a.damageDice !== undefined && a.damageType !== undefined && (
                <AttackRollControl
                  name={`${monster.name} ${a.name}`}
                  attackBonus={a.attackBonus}
                  magicBonus={0}
                  damageDice={a.damageDice}
                  damageType={a.damageType}
                  campaignId={null}
                />
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
