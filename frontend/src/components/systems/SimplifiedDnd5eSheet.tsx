import { CopyLink } from "../CopyLink";
import { useState, type ReactNode } from "react";
import type {
  CustomItemData,
  CustomSubclassData,
  CustomSubraceData,
  D20Context,
  Dnd5eAbility,
  Dnd5eSheetData,
  MartialResourcePool,
  SrdSpell,
} from "shared";
import {
  DND5E_ABILITIES,
  DND5E_ABILITY_NAMES,
  DND5E_ALIGNMENTS,
  DND5E_CLASSES,
  DND5E_CONDITIONS,
  DND5E_CONDITION_LABELS,
  DND5E_SKILLS,
  QUICK_CONDITIONS,
  SRD_ARMOR,
  SRD_GEAR,
  SRD_MAGIC_ITEMS,
  SRD_RACES,
  SRD_SPELLS,
  SRD_SPELL_EFFECTS,
  SRD_SUBCLASSES,
  SRD_SUBRACES,
  SRD_WEAPONS,
  abilityModifier,
  acBreakdownText,
  activeEffectAttackDice,
  activeEffectDamageDice,
  activeEffectSaveDice,
  activeEffectSpellAttackDice,
  activeEffectSpellDamageDice,
  adjustHpMax,
  adjustedMovementSpeed,
  armorOverlapWarning,
  attackBonus,
  attackDamageBonus,
  characterClasses,
  computeHpMax,
  conditionSourceFromSheet,
  customSpellToSrdShape,
  effectiveAbilityScore,
  effectiveAC,
  effectiveDamageResistances,
  effectiveDarkvision,
  effectiveSpeed,
  effectSaveProficiencies,
  effectSkillProficiencies,
  eldritchBlastProfile,
  equippedAbilityBonus,
  expectedInvocationsKnown,
  featOptionalAttackModifiers,
  findSrdWeapon,
  formatClassBreakdown,
  formatDiceTerm,
  formatEffectDuration,
  formatModifier,
  hasBuffEffect,
  initiativeBonus,
  itemBonusesActive,
  martialResourceAvailable,
  maxPreparableSpellLevel,
  maxPreparedSpells,
  movementAdjustment,
  multiclassPrerequisites,
  multiclassProficiencyLines,
  normalizeClassId,
  passiveScore,
  proficiencyBonus,
  rebuildSpellSlots,
  resolveD20Modifier,
  resolveSpellBuff,
  resolveSpellHealing,
  resolveSpellScaling,
  saveBonus,
  scaledCantripDamage,
  situationalConditionNotes,
  skillBonus,
  spellAttackBonus,
  spellAttackBonusForAbility,
  spellDurationFromText,
  spellSaveDC,
  spellSaveDCForAbility,
  totalCharacterLevel,
  totalInventoryWeight,
  unlockedArcanumTiers,
  weaponDefaultAbility,
} from "shared";
import { spellComponentMark, withSpellRules } from "shared/spell-rules";
import { CharacterPortrait } from "../CharacterPortrait";
import { AttackRollControl } from "./AttackRollControl";
import { CompanionPanel } from "./CompanionPanel";
import { DurationEditor } from "./DurationEditor";
import { EldritchBlastControl } from "./EldritchBlastControl";
import { FamiliarPanel } from "./FamiliarPanel";
import { InspirationToggle, UseInspirationCheckbox } from "./InspirationControls";
import { LevelUpCelebration } from "./LevelUpCelebration";
import { RollModeSelect } from "./RollModeSelect";
import { RollTags } from "./RollTags";
import { SpellCastControl } from "./SpellCastControl";
import { SpellPickerModal } from "./SpellPickerModal";
import { SpellRulesText } from "./SpellRulesText";
import { WildShapePanel } from "./WildShapePanel";
import { blankInventoryItem, itemPatchForName } from "./itemName";
import type { Dnd5eSimplifiedPlay } from "./simplifiedPlay";
import { spendSpellSlot } from "./spellSlots";
import "./traditional-sheet.css";
import "./simplified-sheet.css";
import "./spell-rules.css";

const PACT_WEAPON_ATTACK_ID = "pact-weapon";
const TOME_CANTRIP_PREFIX = "tome-cantrip-";

function Fold({ title, initial = false, children }: { title: string; initial?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(initial);
  return (
    <details
      className="ts-fold"
      open={open}
      onToggle={(event) => {
        if (event.currentTarget !== event.target) return;
        setOpen((event.currentTarget as HTMLDetailsElement).open);
      }}
    >
      <summary>{title}</summary>
      <div>{children}</div>
    </details>
  );
}

function blankFeature(): Dnd5eSheetData["features"][number] {
  return {
    id: `feature-${crypto.randomUUID()}`,
    name: "",
    description: "",
    abilityBonuses: {},
    acBonus: 0,
    attackBonus: 0,
    damageBonus: 0,
    spellDCBonus: 0,
    spellAttackBonus: 0,
    saveBonus: 0,
    initiativeBonus: 0,
    skillProficiencies: [],
    hpBonusPerLevel: 0,
    speedBonus: 0,
    savingThrowProficiencies: [],
    grantsCompanion: false,
    naturalArmorAllowsLightArmor: false,
    companionKind: "monster",
  };
}

function tagsFor(play: Dnd5eSimplifiedPlay, context: D20Context): readonly string[] {
  return resolveD20Modifier(conditionSourceFromSheet(play.sheet), context, play.rollMode, {
    inspiration: play.sheet.inspiration && play.spendInspiration,
  }).tags;
}

export function SimplifiedDnd5eSheet({ play }: { play: Dnd5eSimplifiedPlay }) {
  const { sheet, character, readOnly } = play;
  const numbers = play.hpNumbers();
  const hpAdjust = adjustHpMax(play.storedHpMax, sheet.exhaustionLevel);
  const ratio = numbers.max <= 0 ? 0 : Math.max(0, Math.min(1, numbers.current / numbers.max));
  const source = conditionSourceFromSheet(sheet);
  const speedAdjust = movementAdjustment(source);
  const ac = effectiveAC(sheet);
  const acText = acBreakdownText(sheet);
  const conditions = sheet.conditions.map((id) => DND5E_CONDITION_LABELS[id]);
  const notes = situationalConditionNotes(sheet.conditions, sheet.exhaustionLevel);

  return (
    <div className="traditional-sheet simplified-sheet" data-testid="simplified-sheet" data-layout="simplified">
      <SimplifiedStatus play={play} />
      <LevelUpBlock play={play} />
      <fieldset disabled={readOnly} className="ts-fieldset">
        <Header play={play} ac={ac} />
        {!readOnly && (
          <div className="ts-rollmode no-print">
            <RollModeSelect value={play.rollMode} onChange={play.setRollMode} label="Next check or save" />
            {sheet.inspiration && (
              <UseInspirationCheckbox checked={play.spendInspiration} onChange={play.setSpendInspiration} />
            )}
            <span className="ts-muted">Applies once, then clears. A condition's advantage or disadvantage still cancels the opposite choice.</span>
          </div>
        )}

        <div className="ts-main">
          <div className="ts-col">
            <section className="ts-panel">
              <h2>Ability scores</h2>
              <div className="ts-ability">
                {DND5E_ABILITIES.map((ability) => {
                  const score = effectiveAbilityScore(sheet, ability);
                  const mod = abilityModifier(score);
                  const eq = equippedAbilityBonus(sheet, ability);
                  const checkTags = tagsFor(play, { kind: "ability", ability });
                  return (
                    <div key={ability} className="ts-ability-row">
                      <span className="ts-ab-name">
                        {DND5E_ABILITY_NAMES[ability]}
                        {eq !== 0 ? <span className="ts-muted"> {formatModifier(eq)}</span> : ""}
                      </span>
                      <input
                        type="number"
                        min={1}
                        max={30}
                        className="ts-ab-score"
                        aria-label={`${DND5E_ABILITY_NAMES[ability]} score`}
                        value={sheet.abilities[ability]}
                        onChange={(event) => play.setAbility(ability, event.target.value)}
                      />
                      <button
                        type="button"
                        className="ts-roll ts-ab-mod"
                        title={["Ability check", ...checkTags].join(". ")}
                        onClick={() =>
                          play.rollCheck(`ability-${ability}`, mod, `${DND5E_ABILITY_NAMES[ability]} check`, {
                            kind: "ability",
                            ability,
                          })
                        }
                      >
                        {formatModifier(mod)}
                      </button>
                      {play.rollResults[`ability-${ability}`] && (
                        <span className="ts-muted" style={{ gridColumn: "1 / -1" }}>
                          {play.rollResults[`ability-${ability}`]}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="ts-panel">
              <h2>Saving throws</h2>
              {DND5E_ABILITIES.map((ability) => {
                const granted = effectSaveProficiencies(sheet);
                const manual = sheet.saveProficiencies.includes(ability);
                const fromEffect = granted.includes(ability);
                const saveTags = tagsFor(play, { kind: "save", ability });
                return (
                  <div key={ability} className="ts-save-row">
                    <input
                      type="checkbox"
                      className="ts-mark"
                      checked={manual || fromEffect}
                      disabled={fromEffect && !manual}
                      aria-label={`${DND5E_ABILITY_NAMES[ability]} save proficiency`}
                      onChange={() => play.toggleSaveProf(ability)}
                    />
                    <button
                      type="button"
                      className="ts-roll"
                      title={["Saving throw", ...saveTags].join(". ")}
                      onClick={() =>
                        play.rollCheck(
                          `save-${ability}`,
                          saveBonus(sheet, ability),
                          `${DND5E_ABILITY_NAMES[ability]} save`,
                          { kind: "save", ability },
                          activeEffectSaveDice(sheet),
                        )
                      }
                    >
                      {formatModifier(saveBonus(sheet, ability))}
                    </button>
                    <span>
                      {DND5E_ABILITY_NAMES[ability]}
                      {fromEffect && !manual ? " *" : ""}
                      {saveTags.length > 0 && <span className="ts-muted"> · {saveTags.join(", ")}</span>}
                      {play.rollResults[`save-${ability}`] && (
                        <span className="ts-muted"> · {play.rollResults[`save-${ability}`]}</span>
                      )}
                    </span>
                  </div>
                );
              })}
            </section>
          </div>

          <div className="ts-col ts-combat-column">
            <section className="ts-panel ts-combat" aria-label="Hit points and combat stats">
              <h2>Combat</h2>
              <div className="ts-combat-grid">
                <div className="ts-stat-cell" title={acText ?? undefined}>
                  <div className="ts-value">{ac}</div>
                  <div className="ts-label">Armor class</div>
                </div>
                <button
                  type="button"
                  className="ts-stat-cell"
                  title={["Initiative", ...tagsFor(play, { kind: "initiative" })].join(". ")}
                  onClick={() => play.rollCheck("initiative", initiativeBonus(sheet), "Initiative", { kind: "initiative" })}
                >
                  <div className="ts-value">{formatModifier(initiativeBonus(sheet))}</div>
                  <div className="ts-label">Initiative</div>
                </button>
                <div className="ts-stat-cell" title={speedAdjust.tags.join(", ") || undefined}>
                  <div className="ts-value">{effectiveSpeed(sheet)}</div>
                  <div className="ts-label">Speed</div>
                </div>
              </div>
              {acText && <p className="ts-note">{acText}</p>}
              {armorOverlapWarning(sheet) && <p className="ts-note">{armorOverlapWarning(sheet)}</p>}
              {play.rollResults["initiative"] && <p className="ts-note">{play.rollResults["initiative"]}</p>}
              {tagsFor(play, { kind: "initiative" }).length > 0 && (
                <p className="ts-note">{tagsFor(play, { kind: "initiative" }).join(", ")}</p>
              )}

              <div className="ts-hp-block">
                <div className="ts-stat-cell">
                  <div className="ts-value ts-hp-nums">
                    <input
                      type="number"
                      className="ts-inline-num"
                      aria-label="Current HP"
                      value={play.hpCurrent}
                      onChange={(event) => play.setHpCurrent(event.target.value)}
                    />
                    <span className="ts-muted">/</span>
                    <input
                      type="number"
                      className="ts-inline-num"
                      aria-label="Max HP"
                      value={play.hpMax}
                      onChange={(event) => play.setHpMax(event.target.value)}
                    />
                  </div>
                  <div className="ts-label">Hit points</div>
                  {hpAdjust.tag && (
                    <div className="ts-muted" style={{ fontSize: "0.68rem" }}>
                      → {hpAdjust.max} · {hpAdjust.tag}
                    </div>
                  )}
                  {sheet.tempHp > 0 && <div className="ts-muted">+{sheet.tempHp} temp</div>}
                </div>
                <div className="ts-stat-cell">
                  <div className="ts-value">
                    {sheet.hitDiceAvailable}/{sheet.hitDiceTotal}
                  </div>
                  <div className="ts-label" title={play.hitDiceLabel || undefined}>
                    Hit dice
                  </div>
                </div>
              </div>
              <div className={`ts-hp-meter${ratio <= 0.25 ? " is-critical" : ratio <= 0.5 ? " is-low" : ""}`} aria-hidden="true">
                <span style={{ width: `${Math.round(ratio * 100)}%` }} />
              </div>
              {!readOnly && (
                <div className="ts-actions">
                  <input
                    type="number"
                    min={0}
                    className="ts-inline-num"
                    aria-label="Damage or healing"
                    placeholder="Amount"
                    value={play.hpAmount}
                    onChange={(event) => play.setHpAmount(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") play.takeDamage();
                    }}
                  />
                  <button type="button" onClick={play.takeDamage} disabled={play.hpAmount === "" || Number(play.hpAmount) <= 0}>
                    Damage
                  </button>
                  <button type="button" onClick={play.heal} disabled={play.hpAmount === "" || Number(play.hpAmount) <= 0}>
                    Heal
                  </button>
                  <label className="ts-check" title="A critical hit at 0 HP costs two death save failures">
                    <input type="checkbox" checked={play.hpWasCrit} onChange={(event) => play.setHpWasCrit(event.target.checked)} />
                    Crit
                  </label>
                  <label className="ts-check">
                    Temp
                    <input
                      type="number"
                      min={0}
                      className="ts-inline-num"
                      aria-label="Temporary hit points"
                      value={sheet.tempHp}
                      onChange={(event) => play.set("tempHp", Math.max(0, Number(event.target.value) || 0))}
                    />
                  </label>
                </div>
              )}
              {play.hpMessage && <p className="ts-note">{play.hpMessage}</p>}
              {(play.hpCurrent === "0" || sheet.deathSaveSuccesses > 0 || sheet.deathSaveFailures > 0 || play.deathSaveMessage) && (
                <div className="ts-actions">
                  <span>
                    Death saves
                    <input
                      type="number"
                      min={0}
                      max={3}
                      className="ts-inline-num"
                      aria-label="Death save successes"
                      value={sheet.deathSaveSuccesses}
                      onChange={(event) => play.set("deathSaveSuccesses", Number(event.target.value) || 0)}
                    />
                    /
                    <input
                      type="number"
                      min={0}
                      max={3}
                      className="ts-inline-num"
                      aria-label="Death save failures"
                      value={sheet.deathSaveFailures}
                      onChange={(event) => play.set("deathSaveFailures", Number(event.target.value) || 0)}
                    />
                  </span>
                  {play.hpCurrent === "0" && sheet.deathSaveSuccesses < 3 && sheet.deathSaveFailures < 3 && (
                    <button type="button" onClick={play.rollDeathSave} disabled={play.deathSaveBusy}>
                      Roll death save
                    </button>
                  )}
                  <RollTags tags={tagsFor(play, { kind: "death" })} />
                  {sheet.deathSaveSuccesses >= 3 && <strong>Stabilized</strong>}
                  {sheet.deathSaveFailures >= 3 && (
                    <span>
                      <strong>Dead.</strong>{" "}
                      <button type="button" onClick={() => play.setStatus("dead")}>
                        Mark as dead
                      </button>
                    </span>
                  )}
                  {play.deathSaveMessage && <span>{play.deathSaveMessage}</span>}
                </div>
              )}

              <div className="ts-actions">
                <label className="ts-check">
                  Hit dice
                  <input
                    type="number"
                    min={1}
                    className="ts-inline-num"
                    aria-label="Hit dice to spend"
                    value={play.restDiceCount}
                    onChange={(event) => play.setRestDiceCount(Math.max(1, Number(event.target.value) || 1))}
                  />
                </label>
                {play.hitDiceGroups.length > 1 && (
                  <select
                    aria-label="Hit die to spend"
                    value={play.restDieSides ?? play.hitDiceGroups.find((pool) => pool.available > 0)?.sides ?? play.hitDiceGroups[0]?.sides}
                    onChange={(event) => play.setRestDieSides(Number(event.target.value))}
                  >
                    {play.hitDiceGroups.map((pool) => (
                      <option key={pool.sides} value={pool.sides}>
                        d{pool.sides} ({pool.available}/{pool.total})
                      </option>
                    ))}
                  </select>
                )}
                <button type="button" onClick={play.shortRest} disabled={play.restBusy || sheet.hitDiceAvailable < 1}>
                  Short rest
                </button>
                <button type="button" onClick={play.longRest}>
                  Long rest
                </button>
              </div>
              {play.restMessage && <p className="ts-note">{play.restMessage}</p>}
              {notes.map((note) => (
                <p key={note} className="ts-note">
                  {note}
                </p>
              ))}
              <Fold
                title={
                  conditions.length > 0 || sheet.exhaustionLevel > 0
                    ? `Conditions${conditions.length > 0 ? `: ${conditions.join(", ")}` : ""}${sheet.exhaustionLevel > 0 ? ` · exhaustion ${sheet.exhaustionLevel}` : ""}`
                    : "Conditions and exhaustion"
                }
                initial={sheet.conditions.length > 0 || sheet.exhaustionLevel > 0}
              >
                <div className="ts-conditions">
                  {DND5E_CONDITIONS.map((condition) => (
                    <label key={condition} className="ts-check">
                      <input
                        type="checkbox"
                        checked={sheet.conditions.includes(condition)}
                        onChange={() => play.toggleCondition(condition)}
                      />
                      {DND5E_CONDITION_LABELS[condition]}
                    </label>
                  ))}
                </div>
                <label className="ts-check" style={{ marginTop: "0.35rem" }}>
                  Exhaustion
                  <input
                    type="number"
                    min={0}
                    max={6}
                    className="ts-inline-num"
                    aria-label="Exhaustion level"
                    value={sheet.exhaustionLevel}
                    onChange={(event) => play.set("exhaustionLevel", Math.max(0, Math.min(6, Number(event.target.value) || 0)))}
                  />
                </label>
              </Fold>
              {(speedAdjust.tags.length > 0 || effectiveSpeed(sheet) !== sheet.speed) && (
                <p className="ts-note">
                  Speed {sheet.speed} → {effectiveSpeed(sheet)}
                  {speedAdjust.tags.length > 0 ? ` · ${speedAdjust.tags.join(", ")}` : ""}
                </p>
              )}
            </section>

            <Effects play={play} />
            <AttackList play={play} />
            {play.martialPools.length > 0 && <MartialPools play={play} />}
          </div>

          <div className="ts-col ts-col-skills">
            <section className="ts-panel">
              <h2>Skills</h2>
              {DND5E_SKILLS.map((skill) => {
                const granted = effectSkillProficiencies(sheet);
                const manual = sheet.skillProficiencies.includes(skill.id);
                const fromEffect = granted.includes(skill.id);
                const bonus = skillBonus(sheet, skill.id);
                const skillTags = tagsFor(play, { kind: "skill", skillId: skill.id });
                return (
                  <div key={skill.id}>
                    <div className="ts-skill-row">
                      <input
                        type="checkbox"
                        checked={manual || fromEffect}
                        disabled={fromEffect && !manual}
                        aria-label={`${skill.name} proficiency`}
                        onChange={() => play.toggleSkillProf(skill.id)}
                      />
                      <button
                        type="button"
                        className="ts-roll"
                        title={["Skill check", ...skillTags].join(". ")}
                        onClick={() => play.rollCheck(`skill-${skill.id}`, bonus, `${skill.name} check`, { kind: "skill", skillId: skill.id })}
                      >
                        {formatModifier(bonus)}
                      </button>
                      <button
                        type="button"
                        className="ts-roll"
                        title={["Skill check", ...skillTags].join(". ")}
                        onClick={() => play.rollCheck(`skill-${skill.id}`, bonus, `${skill.name} check`, { kind: "skill", skillId: skill.id })}
                      >
                        {skill.name}
                        {fromEffect && !manual ? " *" : ""} <span className="ts-muted">({skill.ability.toUpperCase()})</span>
                      </button>
                    </div>
                    {(skillTags.length > 0 || play.rollResults[`skill-${skill.id}`]) && (
                      <p className="ts-note">
                        {[...skillTags, play.rollResults[`skill-${skill.id}`]].filter(Boolean).join(" · ")}
                      </p>
                    )}
                  </div>
                );
              })}
              <h3>Passive scores</h3>
              <p style={{ margin: 0, fontSize: "0.78rem" }}>
                Perception {passiveScore(sheet, "perception")} · Investigation {passiveScore(sheet, "investigation")} · Insight{" "}
                {passiveScore(sheet, "insight")}
              </p>
            </section>
          </div>
        </div>

        <div className="ts-below">
          <Spellcasting play={play} />
          {play.isWarlock && <WarlockBlock play={play} />}
          {(play.isDruid || play.showFamiliar || play.showCompanion) && (
            <Fold title="Wild shape, familiar and companions" initial={play.isDruid || play.showFamiliar || play.showCompanion}>
              {play.isDruid && <WildShapePanel sheet={sheet} setSheet={play.setSheet} campaignId={character.campaignId} />}
              {play.showFamiliar && (
                <FamiliarPanel
                  sheet={sheet}
                  setSheet={play.setSheet}
                  campaignId={character.campaignId}
                  chainPact={play.isChainPact}
                  chainMasterVoice={play.hasChainMasterVoice}
                />
              )}
              {play.showCompanion && <CompanionPanel sheet={sheet} setSheet={play.setSheet} campaignId={character.campaignId} />}
            </Fold>
          )}

          <div className="ts-two-col">
            <section className="ts-panel">
              <h2>Features &amp; feats</h2>
              {sheet.feats.length === 0 && sheet.features.length === 0 ? (
                <p className="ts-muted">None listed.</p>
              ) : (
                <div className="ts-feature-list">
                  {[...sheet.feats, ...sheet.features].map((entry) => (
                    <div key={entry.id}>
                      <strong>{entry.name || "—"}</strong>
                    </div>
                  ))}
                </div>
              )}
              {play.martialLines.length > 0 &&
                play.martialLines.map((line) => (
                  <p key={line} className="ts-note">
                    {line}
                  </p>
                ))}
              <div className="ts-actions">
                <button type="button" onClick={play.openFeatPicker}>
                  Add feat
                </button>
                <button type="button" onClick={() => play.set("features", [...sheet.features, blankFeature()])}>
                  Add feature
                </button>
              </div>
              <Fold title="Full feature text" initial={false}>
                {sheet.features.map((feature, index) => (
                  <FeatureEditor key={feature.id} play={play} index={index} kind="features" />
                ))}
                {sheet.feats.map((feat) => (
                  <div key={feat.id} className="ts-spell">
                    <strong>{feat.name || "Feat"}</strong>
                    <p className="ts-note">{feat.description}</p>
                    <button type="button" onClick={() => play.removeFeat(feat)}>
                      Remove feat
                    </button>
                  </div>
                ))}
                <p className="ts-kicker">Other notes</p>
                <textarea
                  aria-label="Feature notes"
                  value={sheet.featuresText}
                  onChange={(event) => play.set("featuresText", event.target.value)}
                />
              </Fold>
            </section>
            <Inventory play={play} />
          </div>

          <Fold title="Backstory" initial={false}>
            {character.backstory ? <p className="ts-pre">{character.backstory}</p> : <p className="ts-muted">No backstory yet.</p>}
          </Fold>
          <Fold title="Personality, proficiencies and notes" initial={false}>
            <p className="ts-kicker">Personality, ideals, bonds and flaws</p>
            <textarea
              aria-label="Personality"
              value={sheet.personalityText}
              onChange={(event) => play.set("personalityText", event.target.value)}
            />
            <p className="ts-kicker">Proficiencies and languages</p>
            <textarea
              aria-label="Proficiencies and languages"
              value={sheet.proficienciesText}
              onChange={(event) => play.set("proficienciesText", event.target.value)}
            />
            {play.isOwner && (
              <>
                <p className="ts-kicker">Private notes</p>
                <textarea
                  aria-label="Private notes"
                  value={sheet.privateNotes}
                  onChange={(event) => play.set("privateNotes", event.target.value)}
                />
              </>
            )}
            {character.notes && (
              <>
                <p className="ts-kicker">Campaign notes</p>
                <p className="ts-pre">{character.notes}</p>
              </>
            )}
            <DefenseExtras play={play} />
            <ShareAndStatus play={play} />
          </Fold>
        </div>
      </fieldset>
    </div>
  );
}

function Header({ play, ac }: { play: Dnd5eSimplifiedPlay; ac: number }) {
  const [showIdentity, setShowIdentity] = useState(false);
  const { sheet, character, readOnly, isOwner } = play;
  const classKnown =
    DND5E_CLASSES.some((entry) => entry.name.toLowerCase() === sheet.class.trim().toLowerCase()) ||
    play.customClasses.some((entry) => entry.name.toLowerCase() === sheet.class.trim().toLowerCase());
  const raceKnown =
    SRD_RACES.some((entry) => entry.name.toLowerCase() === sheet.race.trim().toLowerCase()) ||
    play.customRaces.some((entry) => entry.name.toLowerCase() === sheet.race.trim().toLowerCase());
  const subraceOptions = [
    ...SRD_SUBRACES.filter((entry) => entry.parentRace.toLowerCase() === sheet.race.trim().toLowerCase()).map((entry) => entry.name),
    ...play.customSubraces
      .filter((entry) => (entry.data as CustomSubraceData).parentRace.trim().toLowerCase() === sheet.race.trim().toLowerCase())
      .map((entry) => entry.name),
  ];
  const multiclass = play.classList.length > 1;

  return (
    <header className="ts-panel ts-header">
      <div className="ts-header-top">
      <div className="ts-portrait-col">
      <CharacterPortrait characterName={play.name} characterId={character.id} canEdit={!readOnly} size={96} onSaved={play.onSaved} />
      <a className="btn ts-studio-link" href="#/studio">AI Studio</a>
      </div>
      <div className="ts-header-id">
        <div className="ts-header-title">
          <div>
            <input
              className="ts-name"
              aria-label="Character name"
              value={play.name}
              disabled={isOwner}
              title={isOwner ? "Only a DM or admin can rename a character after creation" : undefined}
              onChange={(event) => play.setName(event.target.value)}
            />
            <div className="ts-meta">
              {sheet.race} · {multiclass ? formatClassBreakdown(play.classList) : [sheet.class, sheet.level].join(" ")} · AC {ac}
              {character.campaignName ? ` · ${character.campaignName}` : ""}
            </div>
          </div>
          <div className="ts-header-badges">
            <div className="ts-prof-badge">
              <div className="ts-value">{formatModifier(proficiencyBonus(totalCharacterLevel(sheet)))}</div>
              <div className="ts-label">Proficiency</div>
            </div>
            <InspirationToggle variant="paper" value={sheet.inspiration} disabled={readOnly} onChange={play.setInspirationGranted} />
          </div>
        </div>
      </div>
      </div>
      {!readOnly && <button type="button" className="ts-identity no-print" aria-expanded={showIdentity} onClick={() => setShowIdentity(!showIdentity)}>
        {showIdentity ? "▾" : "▸"} Character details &amp; level
      </button>}
      <div className={`ts-meta-grid${showIdentity || readOnly ? "" : " is-collapsed"}`}>
          <div>
            <span className="ts-kicker">Class &amp; level</span>
            {multiclass ? (
              <span>{formatClassBreakdown(play.classList)}</span>
            ) : (
              <select
                aria-label="Class"
                value={classKnown ? sheet.class : "__other__"}
                disabled={isOwner}
                onChange={(event) => play.set("class", event.target.value === "__other__" ? "" : event.target.value)}
              >
                {DND5E_CLASSES.map((entry) => (
                  <option key={entry.name} value={entry.name}>
                    {entry.name}
                  </option>
                ))}
                {play.customClasses.length > 0 && (
                  <optgroup label="Custom">
                    {play.customClasses.map((entry) => (
                      <option key={entry.id} value={entry.name}>
                        {entry.name}
                      </option>
                    ))}
                  </optgroup>
                )}
                <option value="__other__">Other</option>
              </select>
            )}
            {!multiclass && !classKnown && (
              <input aria-label="Homebrew class" value={sheet.class} disabled={isOwner} onChange={(event) => play.set("class", event.target.value)} />
            )}
            <span className="ts-actions">
              <input
                type="number"
                min={1}
                max={20}
                className="ts-inline-num"
                aria-label="Level"
                value={sheet.level}
                disabled={play.levelUpBefore !== null}
                onChange={(event) => play.set("level", Number(event.target.value) || 1)}
              />
              {sheet.level < 20 && !play.levelUpBefore && (
                <button type="button" onClick={play.levelUp}>
                  Level up
                </button>
              )}
            </span>
            <SubclassFields play={play} />
          </div>
          <div>
            <span className="ts-kicker">Race</span>
            <select
              aria-label="Race"
              value={raceKnown ? sheet.race : "__other__"}
              onChange={(event) => play.set("race", event.target.value === "__other__" ? "" : event.target.value)}
            >
              {SRD_RACES.map((entry) => (
                <option key={entry.id} value={entry.name}>
                  {entry.name}
                </option>
              ))}
              {play.customRaces.length > 0 && (
                <optgroup label="Custom">
                  {play.customRaces.map((entry) => (
                    <option key={entry.id} value={entry.name}>
                      {entry.name}
                    </option>
                  ))}
                </optgroup>
              )}
              <option value="__other__">Other</option>
            </select>
            {!raceKnown && (
              <input aria-label="Homebrew race" value={sheet.race} onChange={(event) => play.set("race", event.target.value)} />
            )}
            {subraceOptions.length > 0 && (
              <select
                aria-label="Subrace"
                value={sheet.subrace}
                disabled={isOwner}
                onChange={(event) => play.set("subrace", event.target.value)}
              >
                <option value="">(none)</option>
                {subraceOptions.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            )}
          </div>
          <div>
            <span className="ts-kicker">Background</span>
            <input
              aria-label="Background"
              value={sheet.background}
              disabled={isOwner}
              onChange={(event) => play.set("background", event.target.value)}
            />
          </div>
          <div>
            <span className="ts-kicker">Alignment</span>
            <select aria-label="Alignment" value={sheet.alignment} onChange={(event) => play.set("alignment", event.target.value)}>
              {!DND5E_ALIGNMENTS.includes(sheet.alignment as (typeof DND5E_ALIGNMENTS)[number]) && sheet.alignment && (
                <option value={sheet.alignment}>{sheet.alignment}</option>
              )}
              {DND5E_ALIGNMENTS.map((alignment) => (
                <option key={alignment} value={alignment}>
                  {alignment}
                </option>
              ))}
            </select>
          </div>
          <div>
            <span className="ts-kicker">Player</span>
            <span>{character.ownerUsername}</span>
          </div>
          <div>
            <span className="ts-kicker">Campaign</span>
            <span>{character.campaignName || "Personal"}</span>
          </div>
        </div>
    </header>
  );
}

function SubclassFields({ play }: { play: Dnd5eSimplifiedPlay }) {
  const classes = play.classList.length > 0 ? play.classList : characterClasses(play.sheet);
  return (
    <>
      {classes.map((entry) => {
        const options = [
          ...SRD_SUBCLASSES.filter((item) => item.parentClass.toLowerCase() === entry.name.trim().toLowerCase()).map((item) => item.name),
          ...play.customSubclasses
            .filter((item) => (item.data as CustomSubclassData).parentClass.trim().toLowerCase() === entry.name.trim().toLowerCase())
            .map((item) => item.name),
        ];
        if (options.length === 0) return null;
        return (
          <select
            key={entry.name}
            aria-label={`${entry.name} subclass`}
            value={entry.subclass}
            onChange={(event) => play.chooseSubclass(entry.name, event.target.value)}
          >
            <option value="">(no subclass)</option>
            {options.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        );
      })}
    </>
  );
}

function SimplifiedStatus({ play }: { play: Dnd5eSimplifiedPlay }) {
  const { sheet } = play;
  return (
    <div className="ts-status no-print">
      {sheet.status !== "active" && (
        <>
          <strong>{sheet.status === "dead" ? "Died" : "Retired"}</strong>
          <button type="button" onClick={play.reactivate} disabled={play.statusBusy}>
            Reactivate
          </button>
        </>
      )}
      {play.autosaveStatus === "saving" && <span>Saving…</span>}
      {play.autosaveStatus === "pending" && <span>Unsaved changes…</span>}
      {play.autosaveStatus === "saved" && <span>All changes saved</span>}
      {play.autosaveStatus === "error" && !play.saveBlocked && (
        <span>
          Save failed{play.autosaveError ? `: ${play.autosaveError}` : ""}{" "}
          <button type="button" onClick={play.retrySave}>
            Retry
          </button>
        </span>
      )}
      {play.saveBlocked && <span>This character was edited elsewhere — choose which version to keep.</span>}
      {play.error && <span>{play.error}</span>}
    </div>
  );
}

function LevelUpBlock({ play }: { play: Dnd5eSimplifiedPlay }) {
  if (!play.levelUpBefore) return null;
  const conMod = abilityModifier(effectiveAbilityScore(play.sheet, "con"));
  return (
    <>
      {!play.levelUpOpen && (
        <div className="ts-panel no-print" style={{ marginBottom: "0.5rem" }}>
          <strong>{play.levelUpChoosing ? `Level ${play.sheet.level} is waiting on you` : `Level ${play.sheet.level} is ready`}</strong>
          <div className="ts-actions">
            <button type="button" onClick={() => play.setLevelUpOpen(true)}>
              {play.levelUpChoosing ? "Continue" : "See what changed"}
            </button>
            {!play.levelUpChoosing && (
              <button type="button" onClick={play.finishLevelUp}>
                Dismiss
              </button>
            )}
          </div>
        </div>
      )}
      {play.levelUpOpen && play.levelUpSummary && (
        <LevelUpCelebration
          summary={play.levelUpSummary}
          characterName={play.name}
          accent={play.accent}
          fanfare={play.levelUpFanfare}
          steps={play.levelUpSteps}
          error={play.levelUpError}
          onDismiss={play.dismissLevelUp}
          onFinish={play.finishLevelUp}
        >
          {play.levelUpClassPending && (
            <div className="level-up-choice" data-testid="level-up-class-choice">
              <h4>Which class gains this level?</h4>
              <p>
                Total level {play.sheet.level} → {play.sheet.level + 1}. The class you pick decides the hit die, the features, and how spell slots change.
              </p>
              <div className="ts-actions">
                {play.classList.map((entry) => (
                  <button key={entry.name} type="button" onClick={() => play.commitClassLevel(entry.name)}>
                    {entry.name} {entry.level} → {entry.level + 1}
                  </button>
                ))}
              </div>
              <label>
                New class{" "}
                <select value={play.newClassName} onChange={(event) => play.setNewClassName(event.target.value)} data-testid="new-class-select">
                  <option value="">Choose…</option>
                  {DND5E_CLASSES.filter((entry) => !play.classList.some((have) => normalizeClassId(have.name) === entry.name.toLowerCase())).map(
                    (entry) => (
                      <option key={entry.name} value={entry.name}>
                        {entry.name}
                      </option>
                    ),
                  )}
                  {play.customClasses.filter((entry) => !play.classList.some((have) => have.name.toLowerCase() === entry.name.toLowerCase())).length > 0 && (
                    <optgroup label="Custom">
                      {play.customClasses
                        .filter((entry) => !play.classList.some((have) => have.name.toLowerCase() === entry.name.toLowerCase()))
                        .map((entry) => (
                          <option key={entry.id} value={entry.name}>
                            {entry.name}
                          </option>
                        ))}
                    </optgroup>
                  )}
                </select>
              </label>
              {play.newClassName && (
                <>
                  <ul>
                    {multiclassPrerequisites(play.sheet, play.newClassName).map((note) => (
                      <li key={note.className}>
                        {note.className}: {note.requirement} — {note.met ? "met" : "not met"}
                      </li>
                    ))}
                  </ul>
                  <p>{multiclassProficiencyLines(play.newClassName).join(" ")}</p>
                  <button type="button" onClick={() => play.commitClassLevel(play.newClassName)} data-testid="confirm-new-class">
                    Take 1st level in {play.newClassName}
                  </button>
                </>
              )}
            </div>
          )}
          {play.levelUpPending && (
            <div className="level-up-choice">
              <h4>Hit points for level {play.sheet.level}</h4>
              <p>
                Hit die d{play.levelUpHitDie}. Roll it, or take the average of {Math.floor(play.levelUpHitDie / 2) + 1}. Constitution (
                {formatModifier(conMod)}) is added either way.
                {play.levelUpAverageGain !== null && <> Taking the average changes max HP by {formatModifier(play.levelUpAverageGain)}.</>}
              </p>
              <div className="ts-actions">
                <button type="button" onClick={() => play.resolveLevelUpHp("roll")} disabled={play.levelUpBusy}>
                  Roll 1d{play.levelUpHitDie}
                </button>
                <button type="button" onClick={() => play.resolveLevelUpHp("average")} disabled={play.levelUpBusy}>
                  Take average
                </button>
              </div>
            </div>
          )}
          {!play.levelUpPending && play.asiPending && (
            <div className="level-up-choice">
              <h4>Ability Score Improvement</h4>
              <label className="ts-check">
                <input type="radio" name="asi-mode" checked={play.asiMode === "single"} onChange={() => play.setAsiMode("single")} /> +2 to one ability
              </label>
              {play.asiMode === "single" && (
                <select value={play.asiChoiceA} onChange={(event) => play.setAsiChoiceA(event.target.value as Dnd5eAbility)}>
                  {DND5E_ABILITIES.map((ability) => (
                    <option key={ability} value={ability}>
                      {DND5E_ABILITY_NAMES[ability]} ({play.sheet.abilities[ability]})
                    </option>
                  ))}
                </select>
              )}
              <label className="ts-check">
                <input type="radio" name="asi-mode" checked={play.asiMode === "double"} onChange={() => play.setAsiMode("double")} /> +1 to two abilities
              </label>
              {play.asiMode === "double" && (
                <>
                  <select value={play.asiChoiceA} onChange={(event) => play.setAsiChoiceA(event.target.value as Dnd5eAbility)}>
                    {DND5E_ABILITIES.map((ability) => (
                      <option key={ability} value={ability}>
                        {DND5E_ABILITY_NAMES[ability]}
                      </option>
                    ))}
                  </select>
                  <select value={play.asiChoiceB} onChange={(event) => play.setAsiChoiceB(event.target.value as Dnd5eAbility)}>
                    {DND5E_ABILITIES.map((ability) => (
                      <option key={ability} value={ability}>
                        {DND5E_ABILITY_NAMES[ability]}
                      </option>
                    ))}
                  </select>
                </>
              )}
              <label className="ts-check">
                <input type="radio" name="asi-mode" checked={play.asiMode === "feat"} onChange={() => play.setAsiMode("feat")} /> Take a feat instead
              </label>
              <button type="button" onClick={play.applyAsi}>
                Confirm
              </button>
            </div>
          )}
          {!play.levelUpPending && play.wizardSpellbookPending && (
            <div className="level-up-choice">
              <h4>Wizard spellbook</h4>
              <p>
                {play.wizardLevel <= 1
                  ? "Add six 1st-level spells to the spellbook."
                  : `Add two spells you can cast (up to level ${maxPreparableSpellLevel("Wizard", play.wizardLevel)}).`}
              </p>
              <button type="button" onClick={play.openWizardSpellbook}>
                {play.wizardLevel <= 1 ? "Choose 6 spells" : "Choose 2 spells"}
              </button>
            </div>
          )}
          {!play.levelUpPending && play.featPickerContext === "asi" && (
            <div className="level-up-choice">
              <h4>Choose a feat</h4>
              <p>The feat list is open over this window.</p>
            </div>
          )}
          {!play.levelUpPending && play.invocationLevelUpPending && (
            <div className="level-up-choice">
              <h4>Eldritch Invocation</h4>
              <p>
                You can know {expectedInvocationsKnown(play.warlockLevel)} invocations at warlock level {play.warlockLevel}.
              </p>
              <button type="button" onClick={play.openLevelUpInvocation}>
                Choose invocation
              </button>
            </div>
          )}
          {!play.levelUpPending && play.pactBoonLevelUpPending && (
            <div className="level-up-choice">
              <h4>Pact Boon</h4>
              <select value={play.sheet.pactBoon} onChange={(event) => play.changePactBoon(event.target.value as Dnd5eSheetData["pactBoon"])}>
                <option value="">Not chosen</option>
                <option value="chain">Pact of the Chain</option>
                <option value="blade">Pact of the Blade</option>
                <option value="tome">Pact of the Tome</option>
              </select>
            </div>
          )}
        </LevelUpCelebration>
      )}
    </>
  );
}

function Effects({ play }: { play: Dnd5eSimplifiedPlay }) {
  const { sheet } = play;
  const show = sheet.concentratingOn || sheet.activeEffects.length > 0 || play.concentrationMessage || play.durationNotice;
  return (
    <section className="ts-panel">
      <h2>Effects</h2>
      <div className="ts-actions">
        {QUICK_CONDITIONS.map((condition) => {
          const buff = SRD_SPELL_EFFECTS[condition.srdId];
          if (!buff) return null;
          const active = sheet.activeEffects.some((effect) => effect.sourceSpellId === condition.srdId);
          const spellDuration = spellDurationFromText(SRD_SPELLS.find((spell) => spell.id === condition.srdId)?.duration);
          return (
            <label key={condition.srdId} className="ts-check">
              <input
                type="checkbox"
                checked={active}
                onChange={() =>
                  play.set(
                    "activeEffects",
                    active
                      ? sheet.activeEffects.filter((effect) => effect.sourceSpellId !== condition.srdId)
                      : [
                          ...sheet.activeEffects,
                          {
                            id: `quick-condition-${condition.srdId}`,
                            name: condition.name,
                            sourceSpellId: condition.srdId,
                            ...buff,
                            endsWithConcentration: false,
                            ...(spellDuration ? { duration: { ...spellDuration } } : {}),
                          },
                        ],
                  )
                }
              />
              {condition.name}
            </label>
          );
        })}
      </div>
      {show && sheet.concentratingOn && (
        <div>
          <p>
            Concentration: <strong>{sheet.concentratingOn.spellName}</strong>
            {formatEffectDuration(sheet.concentratingOn.duration) ? ` (${formatEffectDuration(sheet.concentratingOn.duration)})` : ""}
          </p>
          <DurationEditor
            label="Concentration duration"
            duration={sheet.concentratingOn.duration}
            onChange={(duration) =>
              play.setSheet((prev) =>
                prev.concentratingOn ? { ...prev, concentratingOn: { ...prev.concentratingOn, duration } } : prev,
              )
            }
          />
          <div className="ts-actions">
            <input
              type="number"
              min={0}
              className="ts-inline-num"
              aria-label="Damage taken while concentrating"
              value={play.concentrationDamage}
              onChange={(event) => play.setConcentrationDamage(event.target.value)}
            />
            <button type="button" onClick={play.rollConcentrationSave} disabled={play.concentrationBusy}>
              Concentration save
            </button>
            <button type="button" onClick={() => play.breakConcentration("Ended")}>
              End
            </button>
          </div>
        </div>
      )}
      {sheet.activeEffects.map((effect) => (
        <div key={effect.id} className="ts-spell">
          <strong>{effect.name}</strong>
          <span className="ts-muted">
            {" "}
            {[
              effect.attackDice ? `${formatDiceTerm(effect.attackDice)} to hit` : "",
              effect.damageDice ? `${formatDiceTerm(effect.damageDice)} ${effect.damageType}`.trim() : "",
              formatEffectDuration(effect.duration),
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
          <DurationEditor
            label={`Duration for ${effect.name}`}
            duration={effect.duration}
            onChange={(duration) =>
              play.setSheet((prev) => ({
                ...prev,
                activeEffects: prev.activeEffects.map((row) => (row.id === effect.id ? { ...row, duration } : row)),
              }))
            }
          />
          <button type="button" onClick={() => play.setSheet((prev) => ({ ...prev, activeEffects: prev.activeEffects.filter((row) => row.id !== effect.id) }))}>
            Remove
          </button>
        </div>
      ))}
      {play.concentrationMessage && <p className="ts-note">{play.concentrationMessage}</p>}
      {play.durationNotice && (
        <p className="ts-note">
          {play.durationNotice}{" "}
          <button type="button" onClick={() => play.setDurationNotice(null)}>
            Dismiss
          </button>
        </p>
      )}
    </section>
  );
}

function AttackList({ play }: { play: Dnd5eSimplifiedPlay }) {
  const { sheet, character, readOnly } = play;
  return (
    <section className="ts-panel">
      <h2>Attacks</h2>
      {sheet.attacks.length === 0 && <p className="ts-muted">No attacks listed.</p>}
      {sheet.attacks.map((attack, index) => {
        const bonus = attackBonus(sheet, attack);
        const damageBonus = attackDamageBonus(sheet, attack);
        function update(patch: Partial<Dnd5eSheetData["attacks"][number]>) {
          play.set(
            "attacks",
            sheet.attacks.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row)),
          );
        }
        return (
          <div key={attack.id} className="ts-attack">
            <div className="ts-attack-id">
              <strong>{attack.name || "New attack"}</strong>
              <span>{formatModifier(bonus)}</span>
              {attack.damageDice && (
                <span className="ts-muted">
                  {attack.damageDice}
                  {damageBonus !== 0 ? ` ${formatModifier(damageBonus)}` : ""} {attack.damageType.toLowerCase()}
                </span>
              )}
            </div>
            <AttackRollControl
              name={attack.name}
              attackBonus={bonus}
              magicBonus={damageBonus}
              damageDice={attack.damageDice}
              damageType={attack.damageType}
              campaignId={character.campaignId}
              extraAttackDice={activeEffectAttackDice(sheet)}
              extraDamage={activeEffectDamageDice(sheet).map((effect) => ({
                id: effect.id,
                label: effect.name,
                dice: effect.damageDice,
                type: effect.damageType,
              }))}
              critThreshold={sheet.critThreshold}
              extraCritDice={play.totalExtraCritDice}
              optionalModifiers={featOptionalAttackModifiers(sheet)}
              conditionSource={conditionSourceFromSheet(sheet)}
              inspirationAvailable={sheet.inspiration && !readOnly}
              onSpendInspiration={play.spendInspirationToken}
              onHit={() =>
                play.setSheet((prev) => ({
                  ...prev,
                  activeEffects: prev.activeEffects.filter((effect) => effect.consumption !== "once"),
                }))
              }
            />
            {attack.id === PACT_WEAPON_ATTACK_ID && (play.hasThirstingBlade || play.hasLifedrinker) && (
              <p className="ts-note">
                {play.hasThirstingBlade && "Thirsting Blade: attacks twice with the Attack action. "}
                {play.hasLifedrinker &&
                  `Lifedrinker: +${Math.max(1, abilityModifier(effectiveAbilityScore(sheet, "cha")))} necrotic on hit.`}
              </p>
            )}
            <details>
              <summary>{attack.name ? "Edit attack" : "Name this attack"}</summary>
              <div className="ts-actions">
                <input aria-label="Attack name" placeholder="Name" value={attack.name} onChange={(event) => update({ name: event.target.value })} />
                <select aria-label="Attack ability" value={attack.ability} onChange={(event) => update({ ability: event.target.value as Dnd5eAbility })}>
                  {DND5E_ABILITIES.map((ability) => (
                    <option key={ability} value={ability}>
                      {ability.toUpperCase()}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  className="ts-inline-num"
                  aria-label="Magic bonus"
                  value={attack.magicBonus}
                  onChange={(event) => update({ magicBonus: Number(event.target.value) || 0 })}
                />
                <input aria-label="Damage dice" placeholder="1d8" value={attack.damageDice} onChange={(event) => update({ damageDice: event.target.value })} />
                <input aria-label="Damage type" placeholder="slashing" value={attack.damageType} onChange={(event) => update({ damageType: event.target.value })} />
                <button type="button" onClick={() => play.set("attacks", sheet.attacks.filter((_, rowIndex) => rowIndex !== index))}>
                  Remove
                </button>
              </div>
            </details>
          </div>
        );
      })}
      <button
        type="button"
        onClick={() =>
          play.set("attacks", [
            ...sheet.attacks,
            { id: `atk-${crypto.randomUUID()}`, name: "", ability: "str", magicBonus: 0, damageDice: "", damageType: "" },
          ])
        }
      >
        Add attack
      </button>
    </section>
  );
}

function MartialPools({ play }: { play: Dnd5eSimplifiedPlay }) {
  return (
    <section className="ts-panel">
      <h2>Class resources</h2>
      {play.martialPools.map((pool, index) => (
        <PoolRow key={`${pool.key}-${index}`} play={play} pool={pool} />
      ))}
    </section>
  );
}

function PoolRow({ play, pool }: { play: Dnd5eSimplifiedPlay; pool: MartialResourcePool }) {
  const available = martialResourceAvailable(play.sheet, pool);
  const unlimited = available === -1;
  return (
    <div className="ts-actions">
      <span>
        {pool.label}: <strong>{unlimited ? "Unlimited" : `${available} / ${pool.max}`}</strong>
        {pool.note ? ` (${pool.note})` : ""}
      </span>
      {!unlimited && (
        <>
          <button type="button" onClick={() => play.useMartialResource(pool)} disabled={available <= 0}>
            Use
          </button>
          <button type="button" onClick={() => play.resetMartialResource(pool.key)} disabled={available >= pool.max}>
            Reset
          </button>
        </>
      )}
    </div>
  );
}

function Spellcasting({ play }: { play: Dnd5eSimplifiedPlay }) {
  const { sheet } = play;
  const saveDC = spellSaveDC(sheet);
  const atk = spellAttackBonus(sheet);
  const relevant = play.casterType !== "none" || sheet.spells.length > 0 || Boolean(sheet.spellcastingAbility);
  if (!relevant) {
    return (
      <section className="ts-panel">
        <h2>Spellcasting</h2>
        <p className="ts-muted">No spellcasting.</p>
        <button type="button" onClick={play.openSpellPicker}>
          Add spell
        </button>
      </section>
    );
  }
  const cantrips = sheet.spells.filter((spell) => spell.level === 0).length;
  const known = sheet.spells.filter((spell) => spell.level >= 1).length;
  const prepared = sheet.spells.filter((spell) => spell.level >= 1 && spell.prepared).length;
  return (
    <section className="ts-panel">
      <h2>Spellcasting</h2>
      <p style={{ margin: "0 0 0.4rem", fontSize: "0.8rem" }}>
        Ability{" "}
        <select
          aria-label="Spellcasting ability"
          value={sheet.spellcastingAbility}
          onChange={(event) => play.set("spellcastingAbility", event.target.value as Dnd5eSheetData["spellcastingAbility"])}
        >
          <option value="">None</option>
          {DND5E_ABILITIES.map((ability) => (
            <option key={ability} value={ability}>
              {DND5E_ABILITY_NAMES[ability]}
            </option>
          ))}
        </select>{" "}
        · Save DC <strong>{saveDC ?? "—"}</strong> · Spell attack <strong>{atk !== null ? formatModifier(atk) : "—"}</strong>
      </p>
      <div className="ts-slots">
        {sheet.spellSlots.map((slot, index) => {
          const expected = slot.pool === "pact" ? (play.pactExpected && play.pactExpected.slotLevel === slot.level ? play.pactExpected.total : undefined) : play.slotsExpected[slot.level];
          return (
            <span key={`${slot.pool ?? "spell"}-${slot.level}`}>
              {slot.pool === "pact" ? `Pact ${slot.level}` : `L${slot.level}`}{" "}
              <input
                type="number"
                min={0}
                aria-label={`${slot.pool === "pact" ? "Pact" : "Level"} ${slot.level} slots available`}
                value={slot.available}
                onChange={(event) =>
                  play.set(
                    "spellSlots",
                    sheet.spellSlots.map((row, rowIndex) => (rowIndex === index ? { ...row, available: Number(event.target.value) || 0 } : row)),
                  )
                }
              />
              /
              <input
                type="number"
                min={0}
                aria-label={`${slot.pool === "pact" ? "Pact" : "Level"} ${slot.level} slots total`}
                value={slot.total}
                onChange={(event) =>
                  play.set(
                    "spellSlots",
                    sheet.spellSlots.map((row, rowIndex) => (rowIndex === index ? { ...row, total: Number(event.target.value) || 0 } : row)),
                  )
                }
              />
              {expected !== undefined && expected !== slot.total && <span className="ts-muted"> (expected {expected})</span>}
            </span>
          );
        })}
        <button type="button" onClick={() => play.set("spellSlots", rebuildSpellSlots(sheet.spellSlots, play.classList))}>
          Refill from class
        </button>
      </div>
      <p className="ts-note">
        {play.cantripsExpected != null && cantrips !== play.cantripsExpected ? `${cantrips}/${play.cantripsExpected} cantrips. ` : ""}
        {play.knownExpected != null && known !== play.knownExpected ? `${known}/${play.knownExpected} spells known. ` : ""}
        {play.casterType === "prepared" && prepared !== maxPreparedSpells(sheet) ? `${prepared}/${maxPreparedSpells(sheet)} prepared.` : ""}
      </p>
      <div className="ts-spells">
        {sheet.spells.map((spell, index) => (
          <SpellRow key={spell.id} play={play} index={index} />
        ))}
      </div>
      <div className="ts-actions">
        <button type="button" onClick={play.openSpellPicker}>
          Add spell
        </button>
        <button
          type="button"
          onClick={() =>
            play.set("spells", [...sheet.spells, { id: `spell-${crypto.randomUUID()}`, name: "", level: 0, prepared: false, atWill: false }])
          }
        >
          Add custom spell
        </button>
      </div>
    </section>
  );
}

function SpellRow({ play, index }: { play: Dnd5eSimplifiedPlay; index: number }) {
  const spell = play.sheet.spells[index];
  if (!spell) return null;
  const { sheet, character, readOnly } = play;
  const base = spell.srdId
    ? (SRD_SPELLS.find((row) => row.id === spell.srdId) ??
      (() => {
        const custom = play.customSpells.find((row) => `custom-${row.id}` === spell.srdId);
        return custom ? customSpellToSrdShape(custom) : undefined;
      })())
    : undefined;
  const rules: SrdSpell | undefined = base ? { ...withSpellRules(base), damageDice: scaledCantripDamage(base, sheet.level) } : undefined;
  const ability = spell.abilityOverride ?? sheet.spellcastingAbility;
  const atk = spellAttackBonusForAbility(sheet, ability);
  const dc = spellSaveDCForAbility(sheet, ability);
  const abilityMod = ability ? abilityModifier(effectiveAbilityScore(sheet, ability)) : 0;
  const preparedOrCantrip = spell.prepared || spell.level === 0 || spell.atWill;
  const consumesSlot = spell.level >= 1 && spell.prepared && !spell.atWill;
  const candidates = consumesSlot ? sheet.spellSlots.filter((slot) => slot.level >= spell.level && slot.available > 0) : [];
  const ready = preparedOrCantrip || Boolean(rules?.ritual && play.isWizardCaster);

  function update(patch: Partial<Dnd5eSheetData["spells"][number]>) {
    play.set(
      "spells",
      sheet.spells.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row)),
    );
  }

  return (
    <div className="ts-spell">
      <div className="ts-attack-id">
        {spell.srdId ? (
          <strong>{spell.name || "—"}</strong>
        ) : (
          <input aria-label="Spell name" value={spell.name} onChange={(event) => update({ name: event.target.value })} />
        )}
        <span className="ts-muted">
          {spell.level === 0 ? "cantrip" : `L${spell.level}`}
          {spell.atWill ? ", at will" : ""}
          {spell.level > 0 && !spell.atWill ? (spell.prepared ? ", prepared" : ", not prepared") : ""}
        </span>
        {spell.level !== 0 && !spell.atWill && (
          <label className="ts-check">
            <input type="checkbox" checked={spell.prepared} onChange={(event) => update({ prepared: event.target.checked })} />
            Prepared
          </label>
        )}
        <button type="button" onClick={() => play.set("spells", sheet.spells.filter((_, rowIndex) => rowIndex !== index))}>
          Remove
        </button>
      </div>
      {rules && (
        <div className="ts-muted ts-spell-meta">
          {rules.school} · {rules.castingTime} · {rules.range} · {rules.duration}
          {spellComponentMark(rules) ? ` · ${spellComponentMark(rules)}` : ""}
          {rules.ritual ? " · ritual" : ""}
          {rules.concentration ? " · concentration" : ""}
          {rules.saveAbility ? ` · ${rules.saveAbility.toUpperCase()} DC ${dc ?? "—"}` : ""}
          {rules.requiresAttackRoll ? ` · attack ${atk !== null ? formatModifier(atk) : "—"}` : ""}
        </div>
      )}
      {rules?.id === "eldritch-blast" ? (
        <EldritchBlastControl
          key={`eb-${ability ?? ""}`}
          profile={eldritchBlastProfile(sheet)}
          spellAttackBonus={atk}
          campaignId={character.campaignId}
          critThreshold={sheet.critThreshold}
          extraAttackDice={activeEffectSpellAttackDice(sheet)}
          extraDamage={activeEffectSpellDamageDice(sheet).map((effect) => ({
            id: effect.id,
            label: effect.name,
            dice: effect.damageDice,
            type: effect.damageType,
          }))}
          conditionSource={conditionSourceFromSheet(sheet)}
          inspirationAvailable={sheet.inspiration && !readOnly}
          onSpendInspiration={play.spendInspirationToken}
        />
      ) : (
        rules &&
        ready && (
          <SpellCastControl
            key={rules.id + (ability ?? "")}
            spell={rules}
            spellAttackBonus={atk}
            campaignId={character.campaignId}
            conditionSource={conditionSourceFromSheet(sheet)}
            inspirationAvailable={sheet.inspiration && !readOnly}
            onSpendInspiration={play.spendInspirationToken}
            ritualOnly={!preparedOrCantrip}
            consumesSlot={consumesSlot}
            hasSlot={candidates.length > 0}
            availableSlotLevels={[...new Set(candidates.map((slot) => slot.level))]}
            onConsumeSlot={(slotLevel) => {
              const next = spendSpellSlot(sheet.spellSlots, spell.level, slotLevel);
              if (next !== sheet.spellSlots) play.set("spellSlots", next);
            }}
            scaling={resolveSpellScaling(rules.id, play.customSpells)}
            replacesConcentration={sheet.concentratingOn && sheet.concentratingOn.spellId !== rules.id ? sheet.concentratingOn.spellName : null}
            onConcentrate={() => {
              const duration = spellDurationFromText(rules.duration);
              play.setConcentrationDamage("");
              play.setSheet((prev) => ({
                ...prev,
                concentratingOn: {
                  spellId: rules.id,
                  spellName: rules.name,
                  ...(duration ? { duration: { ...duration } } : {}),
                },
                activeEffects: prev.activeEffects.filter((effect) => !effect.endsWithConcentration),
              }));
            }}
            buff={resolveSpellBuff(rules.id, play.customSpells)}
            onBuff={(buff) => {
              const duration = spellDurationFromText(rules.duration);
              play.setSheet((prev) => ({
                ...prev,
                activeEffects: [
                  ...prev.activeEffects,
                  {
                    id: `effect-${crypto.randomUUID()}`,
                    name: rules.name,
                    sourceSpellId: rules.id,
                    ...buff,
                    endsWithConcentration: rules.concentration ?? false,
                    ...(duration ? { duration: { ...duration } } : {}),
                  },
                ],
              }));
            }}
            critThreshold={sheet.critThreshold}
            extraAttackDice={activeEffectSpellAttackDice(sheet)}
            extraDamage={activeEffectSpellDamageDice(sheet).map((effect) => ({
              id: effect.id,
              label: effect.name,
              dice: effect.damageDice,
              type: effect.damageType,
            }))}
            onHit={() =>
              play.setSheet((prev) => ({
                ...prev,
                activeEffects: prev.activeEffects.filter((effect) => effect.consumption !== "once"),
              }))
            }
            healing={resolveSpellHealing(rules.id, play.customSpells)}
            healingAbilityMod={abilityMod}
            onHeal={(amount) => play.setHpMessage(play.applyHealAmount(amount))}
          />
        )
      )}
      {rules && (
        <Fold title={`${rules.name} rules`} initial={false}>
          <SpellRulesText spell={rules} mode="sheet" />
        </Fold>
      )}
    </div>
  );
}

function WarlockBlock({ play }: { play: Dnd5eSimplifiedPlay }) {
  const { sheet } = play;
  const [tomeOpen, setTomeOpen] = useState(false);
  const tome = sheet.spells.filter((spell) => spell.id.startsWith(TOME_CANTRIP_PREFIX));
  const tiers = unlockedArcanumTiers(sheet.level);
  return (
    <section className="ts-panel">
      <h2>Pact magic</h2>
      <p className="ts-note">
        Invocations {play.knownInvocationNames.size} (expected {expectedInvocationsKnown(play.warlockLevel)} at warlock level {play.warlockLevel})
      </p>
      <div className="ts-actions">
        <button type="button" onClick={play.openInvocationPicker}>
          Add invocation
        </button>
        <select aria-label="Pact boon" value={sheet.pactBoon} onChange={(event) => play.changePactBoon(event.target.value as Dnd5eSheetData["pactBoon"])}>
          <option value="">Pact boon…</option>
          <option value="chain">Chain</option>
          <option value="blade">Blade</option>
          <option value="tome">Tome</option>
        </select>
        {sheet.pactBoon === "blade" && !sheet.attacks.some((attack) => attack.id === PACT_WEAPON_ATTACK_ID) && (
          <button type="button" onClick={play.createPactWeapon}>
            Create pact weapon
          </button>
        )}
      </div>
      {sheet.pactBoon === "tome" && (
        <div>
          <p className="ts-note">Book of Shadows {tome.length} / 3</p>
          {tome.map((cantrip) => (
            <div key={cantrip.id}>
              {cantrip.name}{" "}
              <button type="button" onClick={() => play.set("spells", sheet.spells.filter((row) => row.id !== cantrip.id))}>
                Remove
              </button>
            </div>
          ))}
          <button type="button" onClick={() => setTomeOpen(true)} disabled={tome.length >= 3}>
            Add cantrip
          </button>
          {play.hasBookOfAncientSecrets && <p className="ts-note">Book of Ancient Secrets: ritual spells in the book can be cast as rituals.</p>}
          {tomeOpen && (
            <SpellPickerModal
              characterClass={sheet.class}
              characterLevel={sheet.level}
              currentSpells={tome}
              customSpells={play.customSpells}
              cantripsOnly
              maxPicks={3}
              onToggle={(picked, adding) => {
                if (adding) {
                  play.set("spells", [
                    ...sheet.spells,
                    {
                      id: `${TOME_CANTRIP_PREFIX}${crypto.randomUUID()}`,
                      srdId: picked.id,
                      name: picked.name,
                      level: picked.level,
                      prepared: false,
                      atWill: false,
                    },
                  ]);
                } else {
                  play.set(
                    "spells",
                    sheet.spells.filter((row) => !(row.id.startsWith(TOME_CANTRIP_PREFIX) && row.srdId === picked.id)),
                  );
                }
              }}
              onClose={() => setTomeOpen(false)}
            />
          )}
        </div>
      )}
      {tiers.map((tier) => {
        const index = sheet.mysticArcanum.findIndex((row) => row.spellLevel === tier);
        if (index === -1) {
          return (
            <p key={tier}>
              <button type="button" onClick={() => play.addArcanumTier(tier as 6 | 7 | 8 | 9)}>
                Add {tier}th-level arcanum
              </button>
            </p>
          );
        }
        const entry = sheet.mysticArcanum[index];
        if (!entry) return null;
        return (
          <p key={tier} className="ts-actions">
            <strong>{tier}th</strong>
            <input aria-label={`${tier}th level arcanum`} value={entry.spellName} onChange={(event) => play.updateArcanum(index, { spellName: event.target.value })} />
            <label className="ts-check">
              <input type="checkbox" checked={entry.used} onChange={(event) => play.updateArcanum(index, { used: event.target.checked })} />
              Used
            </label>
          </p>
        );
      })}
    </section>
  );
}

function FeatureEditor({
  play,
  index,
  kind,
}: {
  play: Dnd5eSimplifiedPlay;
  index: number;
  kind: "features";
}) {
  const feature = play.sheet[kind][index];
  if (!feature) return null;
  function update(patch: Partial<Dnd5eSheetData["features"][number]>) {
    play.set(
      kind,
      play.sheet[kind].map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row)),
    );
  }
  return (
    <div className="ts-spell">
      <input aria-label="Feature name" value={feature.name} onChange={(event) => update({ name: event.target.value })} />
      <textarea aria-label="Feature description" value={feature.description} onChange={(event) => update({ description: event.target.value })} />
      <button type="button" onClick={() => play.set(kind, play.sheet[kind].filter((_, rowIndex) => rowIndex !== index))}>
        Remove
      </button>
    </div>
  );
}

function Inventory({ play }: { play: Dnd5eSimplifiedPlay }) {
  const { sheet } = play;
  const equipped = sheet.items.filter((item) => item.equipped).map((item) => item.name || "item");
  return (
    <section className="ts-panel">
      <h2>Inventory</h2>
      <div className="ts-currency">
        {(["cp", "sp", "ep", "gp", "pp"] as const).map((coin) => (
          <label key={coin} className="ts-check">
            {coin}
            <input
              type="number"
              min={0}
              className="ts-inline-num"
              aria-label={coin}
              value={sheet.currency[coin]}
              onChange={(event) => play.set("currency", { ...sheet.currency, [coin]: Number(event.target.value) || 0 })}
            />
          </label>
        ))}
        <span className="ts-muted">{totalInventoryWeight(sheet)} lb</span>
      </div>
      <p className="ts-note">{equipped.length > 0 ? `Equipped: ${equipped.join(", ")}` : "Nothing equipped."}</p>
      <Fold title="Full inventory" initial={false}>
        <datalist id={`srd-items-${play.character.id}`}>
          {SRD_MAGIC_ITEMS.map((item) => (
            <option key={item.id} value={item.name} />
          ))}
          {SRD_WEAPONS.map((item) => (
            <option key={item.id} value={item.name} />
          ))}
          {SRD_ARMOR.map((item) => (
            <option key={item.id} value={item.name} />
          ))}
          {SRD_GEAR.map((item) => (
            <option key={item.id} value={item.name} />
          ))}
          {play.customItems.map((item) => (
            <option key={item.id} value={item.name} />
          ))}
        </datalist>
        {sheet.items.map((item, index) => (
          <ItemRow key={item.id} play={play} index={index} />
        ))}
        <button type="button" onClick={() => play.set("items", [...sheet.items, blankInventoryItem()])}>
          Add item
        </button>
        <p className="ts-kicker">Other equipment</p>
        <textarea aria-label="Equipment notes" value={sheet.equipmentText} onChange={(event) => play.set("equipmentText", event.target.value)} />
      </Fold>
    </section>
  );
}

function ItemRow({ play, index }: { play: Dnd5eSimplifiedPlay; index: number }) {
  const item = play.sheet.items[index];
  if (!item) return null;
  const { sheet } = play;
  function update(patch: Partial<Dnd5eSheetData["items"][number]>) {
    play.set(
      "items",
      sheet.items.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row)),
    );
  }
  const pool: MartialResourcePool = {
    key: `item-charges-${item.id}`,
    label: item.name || "Charges",
    max: item.maxCharges,
    resetOn: item.chargeRecharge,
  };
  const charges = item.maxCharges > 0 ? martialResourceAvailable(sheet, pool) : 0;
  const toggleId = `item-toggle-${item.id}`;
  const active = sheet.activeEffects.some((effect) => effect.id === toggleId);
  return (
    <div className="ts-item">
      <label className="ts-check">
        <input type="checkbox" checked={item.equipped} onChange={(event) => update({ equipped: event.target.checked })} />
        Eq
      </label>
      <input
        placeholder="Item"
        aria-label="Item name"
        list={`srd-items-${play.character.id}`}
        value={item.name}
        onChange={(event) => update(itemPatchForName(event.target.value, play.customItems))}
      />
      <input
        type="number"
        min={0}
        className="ts-inline-num"
        aria-label="Quantity"
        value={item.quantity}
        onChange={(event) => update({ quantity: Number(event.target.value) || 0 })}
      />
      <label className="ts-check">
        <input type="checkbox" checked={item.attuned} onChange={(event) => update({ attuned: event.target.checked })} />
        Attuned
      </label>
      <button
        type="button"
        onClick={() => {
          const weapon = findSrdWeapon(item.name);
          const custom = play.customItems.find((row) => row.name.toLowerCase() === item.name.trim().toLowerCase());
          const data = custom?.data as CustomItemData | undefined;
          const ability = weapon
            ? weaponDefaultAbility(weapon.properties, weapon.range, effectiveAbilityScore(sheet, "str"), effectiveAbilityScore(sheet, "dex"))
            : data?.kind === "weapon"
              ? weaponDefaultAbility(data.properties ?? [], "", effectiveAbilityScore(sheet, "str"), effectiveAbilityScore(sheet, "dex"))
              : "str";
          play.set("attacks", [
            ...sheet.attacks,
            {
              id: `atk-${crypto.randomUUID()}`,
              name: item.name,
              ability,
              magicBonus: data?.magicBonus ?? 0,
              damageDice: weapon?.damageDice ?? data?.damageDice ?? "",
              damageType: weapon?.damageType ?? data?.damageType ?? "",
            },
          ]);
        }}
      >
        To attacks
      </button>
      {hasBuffEffect(item.toggledEffect) && (active || itemBonusesActive(item)) && (
        <button
          type="button"
          onClick={() =>
            play.set(
              "activeEffects",
              active
                ? sheet.activeEffects.filter((effect) => effect.id !== toggleId)
                : [...sheet.activeEffects, { id: toggleId, name: item.name, ...item.toggledEffect, endsWithConcentration: false }],
            )
          }
        >
          {active ? "Deactivate" : "Activate"}
        </button>
      )}
      {item.maxCharges > 0 && (
        <>
          <span>
            {charges}/{item.maxCharges}
          </span>
          <input
            type="number"
            min={1}
            className="ts-inline-num"
            aria-label="Charges to spend"
            value={play.chargeSpendAmounts[item.id] ?? String(item.chargeCost)}
            onChange={(event) => play.setChargeSpend(item.id, event.target.value)}
          />
          <button
            type="button"
            onClick={() => play.useMartialResource(pool, Number(play.chargeSpendAmounts[item.id] ?? item.chargeCost) || item.chargeCost)}
            disabled={charges <= 0}
          >
            Use
          </button>
        </>
      )}
      <button type="button" onClick={() => play.set("items", sheet.items.filter((_, rowIndex) => rowIndex !== index))}>
        Remove
      </button>
    </div>
  );
}

function DefenseExtras({ play }: { play: Dnd5eSimplifiedPlay }) {
  const { sheet } = play;
  const stored = play.hpMax !== "" ? Number(play.hpMax) : null;
  const formula = computeHpMax(sheet);
  const fromItems = effectiveDamageResistances(sheet).filter((kind) => !sheet.damageResistances.includes(kind));
  return (
    <div>
      <p className="ts-kicker">Defense numbers</p>
      <div className="ts-actions">
        <label className="ts-check">
          Speed
          <input type="number" className="ts-inline-num" aria-label="Base speed" value={sheet.speed} onChange={(event) => play.set("speed", Number(event.target.value) || 0)} />
        </label>
        <label className="ts-check">
          AC base
          <input type="number" className="ts-inline-num" aria-label="Base armor class" value={sheet.ac} onChange={(event) => play.set("ac", Number(event.target.value) || 0)} />
        </label>
        <label className="ts-check">
          Darkvision
          <input
            type="number"
            className="ts-inline-num"
            aria-label="Darkvision"
            value={sheet.darkvisionFeet}
            onChange={(event) => play.set("darkvisionFeet", Number(event.target.value) || 0)}
          />
        </label>
        <label className="ts-check">
          Crit on
          <input
            type="number"
            min={2}
            max={20}
            className="ts-inline-num"
            aria-label="Critical hit threshold"
            value={sheet.critThreshold}
            onChange={(event) => play.set("critThreshold", Number(event.target.value) || 20)}
          />
        </label>
        {sheet.critThreshold !== play.suggestedCritThreshold && (
          <button type="button" onClick={() => play.set("critThreshold", play.suggestedCritThreshold)}>
            Suggest {play.suggestedCritThreshold}
          </button>
        )}
      </div>
      {effectiveDarkvision(sheet) !== sheet.darkvisionFeet && <p className="ts-note">Darkvision → {effectiveDarkvision(sheet)} ft</p>}
      {(
        [
          ["Climb", sheet.climbSpeed],
          ["Swim", sheet.swimSpeed],
          ["Fly", Math.max(sheet.flySpeed ?? 0, ...sheet.activeEffects.map((effect) => effect.flySpeed)) || undefined],
          ["Burrow", sheet.burrowSpeed],
        ] as [string, number | undefined][]
      )
        .filter((entry): entry is [string, number] => typeof entry[1] === "number" && entry[1] > 0)
        .map(([label, base]) => (
          <span key={label} className="ts-muted">
            {" "}
            {label} {adjustedMovementSpeed(base, conditionSourceFromSheet(sheet))}
          </span>
        ))}
      <p className="ts-kicker">Resistances</p>
      <input
        className="ts-wide"
        aria-label="Damage resistances"
        value={play.resistancesText}
        onChange={(event) => {
          play.setResistancesText(event.target.value);
          play.set(
            "damageResistances",
            event.target.value
              .split(",")
              .map((part) => part.trim())
              .filter(Boolean),
          );
        }}
      />
      {fromItems.length > 0 && <p className="ts-note">Also from equipped items: {fromItems.join(", ")}</p>}
      {stored !== null && stored !== formula && (
        <p className="ts-note">
          Stored max HP doesn't match the hit-die formula.{" "}
          <button
            type="button"
            onClick={() => {
              const delta = formula - stored;
              play.setHpMax(String(formula));
              if (play.hpCurrent !== "") play.setHpCurrent(String(Number(play.hpCurrent) + delta));
            }}
          >
            Recalculate max ({formatModifier(formula - stored)})
          </button>
        </p>
      )}
    </div>
  );
}

function ShareAndStatus({ play }: { play: Dnd5eSimplifiedPlay }) {
  const { sheet } = play;
  return (
    <div>
      <p className="ts-kicker">Status</p>
      {sheet.status === "active" ? (
        <div className="ts-actions">
          <button type="button" onClick={() => play.setStatus("dead")}>
            Mark as dead
          </button>
          <button type="button" onClick={() => play.setStatus("retired")}>
            Retire
          </button>
        </div>
      ) : (
        <p className="ts-note">Use Reactivate above the sheet to edit again.</p>
      )}
      {!play.readOnly && (
        <>
          <p className="ts-kicker">Share link</p>
          {play.shareToken ? (
            <div className="ts-actions">
              <input className="ts-wide" readOnly value={play.shareUrl(play.shareToken)} aria-label="Share link" onFocus={(event) => event.target.select()} />
              <CopyLink key={play.shareUrl(play.shareToken)} url={play.shareUrl(play.shareToken)} />
              <button type="button" onClick={play.revokeShareLink} disabled={play.shareBusy}>
                Revoke
              </button>
            </div>
          ) : (
            <button type="button" onClick={play.createShareLink} disabled={play.shareBusy}>
              {play.shareBusy ? "Creating…" : "Create a read-only share link"}
            </button>
          )}
        </>
      )}
    </div>
  );
}
