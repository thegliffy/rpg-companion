import { useEffect, useRef, useState } from "react";
import type { Character, CustomContent, Dnd5eSheetData, Dnd5eAbility, SrdSpell } from "shared";
import {
  dnd5eSheetSchema,
  DND5E_ABILITIES,
  DND5E_ABILITY_NAMES,
  DND5E_SKILLS,
  SRD_SPELLS,
  abilityModifier,
  effectiveAbilityScore,
  effectiveAC,
  acBreakdownText,
  formatModifier,
  skillBonus,
  saveBonus,
  isSkillProficient,
  passiveScore,
  characterClasses,
  formatClassBreakdown,
  formatHitDicePools,
  proficiencyBonus,
  initiativeBonus,
  spellSaveDC,
  spellAttackBonus,
  attackBonus,
  featBonusTotal,
  totalInventoryWeight,
  conditionTags,
  customSpellToSrdShape,
  bookSourceForId,
  effectiveSpeed,
  conditionSourceFromSheet,
  movementAdjustment,
  adjustHpMax,
  resolveD20Modifier,
  situationalConditionNotes,
  advanceEffectDurations,
  formatDurationEnded,
  formatEffectDuration,
} from "shared";
import { spellComponentMark, withSpellRules } from "shared/spell-rules";
import { LookUpInBooks, ViewInBookLink } from "../BookCitations";
import * as charactersApi from "../../api/characters";
import { useAuth } from "../../context/AuthContext";
import { InspirationToggle } from "./InspirationControls";
import { useCustomContent } from "../../hooks/useCustomContent";
import { useEncounterRoundAdvance } from "../../hooks/useEncounterRoundAdvance";
import { SpellRulesText } from "./SpellRulesText";
import "./traditional-sheet.css";
import "./spell-rules.css";

function rulesForListedSpell(spell: { srdId?: string }, customSpells: CustomContent[]): SrdSpell | undefined {
  if (!spell.srdId) return undefined;
  const srd = SRD_SPELLS.find((s) => s.id === spell.srdId);
  if (srd) return withSpellRules(srd);
  const custom = customSpells.find((c) => `custom-${c.id}` === spell.srdId);
  return custom ? customSpellToSrdShape(custom) : undefined;
}

export function TraditionalDnd5eSheet({
  character,
  showPrivateNotes,
  onExport,
  onDuplicate,
  transferBusy = false,
  readOnly = false,
  onSaved,
}: {
  character: Character;
  /** When false, omit private notes (DM viewing someone else's sheet). */
  showPrivateNotes: boolean;
  onExport?: () => void;
  onDuplicate?: () => void;
  transferBusy?: boolean;
  readOnly?: boolean;
  onSaved?: (character: Character) => void;
}) {
  const { user } = useAuth();
  const isOwner = user?.id === character.ownerUserId;
  // Parsed (not just cast) so a row stored before a schema field existed still gets that field's
  // default -- the sheet's own edit view (Dnd5eSheet.tsx) already does this; a raw cast left every
  // array/object field `undefined` on an old row, throwing on the very first .map()/spread below.
  const [sheet, setSheet] = useState(() => dnd5eSheetSchema.parse(character.sheetData ?? {}));
  const [durationNotice, setDurationNotice] = useState<string | null>(null);
  const sheetRef = useRef(sheet);
  sheetRef.current = sheet;
  const updatedAtRef = useRef(character.updatedAt);
  const saveInFlight = useRef(false);
  const queuedSheet = useRef<Dnd5eSheetData | null>(null);
  const inspirationRef = useRef(false);

  // Adopt the saved character when its revision changes so an Inspiration toggle
  // (or any other save) shows up. A duration tick keeps its own state until that save lands.
  useEffect(() => {
    const parsed = dnd5eSheetSchema.parse(character.sheetData ?? {});
    sheetRef.current = parsed;
    updatedAtRef.current = character.updatedAt;
    setSheet(parsed);
  }, [character.id, character.updatedAt]);

  useEffect(() => {
    setDurationNotice(null);
  }, [character.id]);

  async function persistDurations(next: Dnd5eSheetData) {
    if (readOnly || !isOwner || next.status !== "active") return;
    if (saveInFlight.current) {
      queuedSheet.current = next;
      return;
    }
    saveInFlight.current = true;
    try {
      const updated = await charactersApi.updateCharacter(character.id, {
        sheetData: next,
        expectedUpdatedAt: updatedAtRef.current,
      });
      updatedAtRef.current = updated.updatedAt;
      onSaved?.(updated);
    } catch (err) {
      queuedSheet.current = null;
      if (err instanceof charactersApi.ApiError && err.status === 409) {
        setDurationNotice("Sheet changed elsewhere — reload to keep tracking durations.");
      }
    } finally {
      saveInFlight.current = false;
      const pending = queuedSheet.current;
      queuedSheet.current = null;
      if (pending) void persistDurations(pending);
    }
  }

  useEncounterRoundAdvance(
    character.campaignId,
    (rounds) => {
      const current = sheetRef.current;
      const result = advanceEffectDurations(current.activeEffects, current.concentratingOn, rounds);
      if (!result.changed) return;
      const next = {
        ...current,
        activeEffects: result.effects,
        concentratingOn: result.concentration,
        inspiration: inspirationRef.current,
      };
      sheetRef.current = next;
      setSheet(next);
      if (result.expired.length > 0) setDurationNotice(formatDurationEnded(result.expired));
      void persistDurations(next);
    },
    isOwner && !readOnly && sheet.status === "active",
  );
  const { spells: customSpells } = useCustomContent();
  const [portraitOk, setPortraitOk] = useState(true);
  const [inspirationBusy, setInspirationBusy] = useState(false);
  const [inspirationError, setInspirationError] = useState<string | null>(null);
  // Optimistic while the save for this exact revision is in flight. A newer character
  // (updatedAt changed) drops the draft and shows the stored token.
  const [inspirationDraft, setInspirationDraft] = useState<{ updatedAt: string; value: boolean } | null>(null);
  const inspirationOn =
    inspirationDraft && inspirationDraft.updatedAt === character.updatedAt ? inspirationDraft.value : sheet.inspiration;
  inspirationRef.current = inspirationOn;

  async function toggleInspiration(next: boolean) {
    if (readOnly || inspirationBusy || !onSaved) return;
    setInspirationError(null);
    setInspirationDraft({ updatedAt: character.updatedAt, value: next });
    setInspirationBusy(true);
    try {
      // Start from the sheet on screen so a duration tick that hasn't round-tripped yet
      // isn't replaced by the last saved payload.
      const updated = await charactersApi.updateCharacter(character.id, {
        sheetData: { ...sheetRef.current, inspiration: next },
        expectedUpdatedAt: updatedAtRef.current,
      });
      updatedAtRef.current = updated.updatedAt;
      sheetRef.current = dnd5eSheetSchema.parse(updated.sheetData ?? {});
      onSaved(updated);
    } catch (err) {
      setInspirationDraft(null);
      if (err instanceof charactersApi.ApiError && err.status === 409) {
        setInspirationError("Sheet changed elsewhere — reload the page to continue editing");
      } else {
        setInspirationError(err instanceof Error ? err.message : "Could not update inspiration");
      }
    } finally {
      setInspirationBusy(false);
    }
  }
  const prof = proficiencyBonus(sheet.level);
  const ac = effectiveAC(sheet);
  const acBreakdown = acBreakdownText(sheet);
  const saveDC = spellSaveDC(sheet);
  const spellAtk = spellAttackBonus(sheet);
  const conditions = conditionTags(sheet);
  const source = conditionSourceFromSheet(sheet);
  const speedTags = movementAdjustment(source).tags;
  const hpAdjusted = character.hpMax != null ? adjustHpMax(character.hpMax, sheet.exhaustionLevel) : null;
  const shownHpCurrent =
    character.hpCurrent != null && hpAdjusted?.tag ? Math.min(character.hpCurrent, hpAdjusted.max) : character.hpCurrent;
  const notes = situationalConditionNotes(sheet.conditions, sheet.exhaustionLevel);
  const listedSpells = sheet.spells
    .slice()
    .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));

  return (
    <div className="traditional-sheet">
      <div className="ts-toolbar no-print">
        <button type="button" onClick={() => window.print()}>
          Print
        </button>
        {onExport && (
          <button type="button" disabled={transferBusy} onClick={onExport}>
            Export
          </button>
        )}
        {onDuplicate && (
          <button type="button" disabled={transferBusy} title="Save a copy you can edit without changing this character" onClick={onDuplicate}>
            Duplicate
          </button>
        )}
      </div>

      <header className="ts-panel ts-header">
        {portraitOk ? (
          <img
            className="ts-portrait"
            src={charactersApi.portraitUrl(character.id, 0)}
            alt=""
            onError={() => setPortraitOk(false)}
          />
        ) : (
          <div className="ts-portrait-placeholder">No portrait</div>
        )}

        <div>
          <h1>{character.name}</h1>
          <div className="ts-meta">
            {[
              [sheet.race, sheet.subrace ? `(${sheet.subrace})` : ""].filter(Boolean).join(" "),
              characterClasses(sheet).length > 1
                ? `${formatClassBreakdown(characterClasses(sheet))} (level ${sheet.level})`
                : [sheet.class, sheet.subclass ? `(${sheet.subclass})` : "", `Level ${sheet.level}`]
                    .filter(Boolean)
                    .join(" "),
              sheet.background,
              sheet.alignment,
            ]
              .filter(Boolean)
              .join(" · ")}
          </div>
          <div className="ts-meta-grid">
            <div>
              <label>Class &amp; level</label>
              <span>
                {characterClasses(sheet).length > 1
                  ? formatClassBreakdown(characterClasses(sheet))
                  : `${sheet.class}${sheet.subclass ? ` (${sheet.subclass})` : ""} ${sheet.level}`}
              </span>
            </div>
            <div>
              <label>Race</label>
              <span>
                {sheet.race}
                {sheet.subrace ? ` (${sheet.subrace})` : ""}
              </span>
            </div>
            <div>
              <label>Background</label>
              <span>{sheet.background || "—"}</span>
            </div>
            <div>
              <label>Alignment</label>
              <span>{sheet.alignment || "—"}</span>
            </div>
            <div>
              <label>Player</label>
              <span>{character.ownerUsername}</span>
            </div>
            <div>
              <label>Campaign</label>
              <span>{character.campaignName || "Personal"}</span>
            </div>
          </div>
        </div>

        <div>
          <div className="ts-header-badges">
            <div className="ts-prof-badge">
              <div className="ts-value">{formatModifier(prof)}</div>
              <div className="ts-label">Proficiency bonus</div>
            </div>
            <InspirationToggle
              variant="paper"
              value={inspirationOn}
              disabled={readOnly || inspirationBusy || !onSaved}
              onChange={toggleInspiration}
            />
          </div>
          {inspirationError && <p className="ts-inspiration-error no-print">{inspirationError}</p>}
        </div>
      </header>

      <div className="ts-main">
        <div className="ts-col">
          <section className="ts-panel">
            <h2>Ability scores</h2>
            <div className="ts-ability">
              {DND5E_ABILITIES.map((a) => {
                const score = effectiveAbilityScore(sheet, a);
                return (
                  <div key={a} className="ts-ability-row">
                    <span className="ts-ab-name">{DND5E_ABILITY_NAMES[a]}</span>
                    <span className="ts-ab-score">{score}</span>
                    <span className="ts-ab-mod">{formatModifier(abilityModifier(score))}</span>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="ts-panel">
            <h2>Saving throws</h2>
            {DND5E_ABILITIES.map((a) => (
              <SaveRow key={a} sheet={sheet} ability={a} />
            ))}
          </section>
        </div>

        <div className="ts-col">
          <section className="ts-panel">
            <h2>Combat</h2>
            <div className="ts-combat-grid">
              <div className="ts-stat-cell">
                <div className="ts-value">{ac}</div>
                <div className="ts-label">Armor class</div>
              </div>
              <div className="ts-stat-cell">
                <div className="ts-value">
                  {formatModifier(initiativeBonus(sheet))}
                </div>
                <div className="ts-label">Initiative</div>
                {resolveD20Modifier(source, { kind: "initiative" }).tags.length > 0 && (
                  <div className="ts-muted" style={{ fontSize: "0.68rem" }}>
                    {resolveD20Modifier(source, { kind: "initiative" }).tags.join(", ")}
                  </div>
                )}
              </div>
              <div className="ts-stat-cell">
                <div className="ts-value">{effectiveSpeed(sheet)}</div>
                <div className="ts-label">Speed (ft)</div>
                {speedTags.length > 0 && (
                  <div className="ts-muted" style={{ fontSize: "0.68rem" }}>{speedTags.join(", ")}</div>
                )}
              </div>
            </div>
            {acBreakdown && (
              <p className="ts-muted" style={{ margin: "0.35rem 0 0", fontSize: "0.7rem" }}>
                {acBreakdown}
              </p>
            )}
            <div className="ts-hp-block">
              <div className="ts-stat-cell">
                <div className="ts-value">
                  {shownHpCurrent ?? "—"} / {hpAdjusted?.max ?? character.hpMax ?? "—"}
                </div>
                <div className="ts-label">Hit points</div>
                {hpAdjusted?.tag && (
                  <div className="ts-muted" style={{ fontSize: "0.68rem" }}>
                    {hpAdjusted.tag}
                    {character.hpMax != null ? ` (base ${character.hpMax})` : ""}
                  </div>
                )}
              </div>
              <div className="ts-stat-cell">
                <div className="ts-value">
                  {sheet.hitDiceAvailable}/{sheet.hitDiceTotal}
                  {sheet.hitDicePools.length > 1
                    ? ` (${formatHitDicePools(sheet.hitDicePools)})`
                    : sheet.hitDice
                      ? ` (${sheet.hitDice})`
                      : ""}
                </div>
                <div className="ts-label">Hit dice</div>
              </div>
            </div>
            {conditions.length > 0 && (
              <p style={{ margin: "0.4rem 0 0", fontSize: "0.78rem" }}>
                <strong>Conditions:</strong>{" "}
                {conditions.map((condition) => (
                  <span key={condition} style={{ marginRight: "0.45rem" }}>
                    {condition} <LookUpInBooks query={condition} />
                  </span>
                ))}
              </p>
            )}
            {notes.map((note) => (
              <p key={note} className="ts-muted" style={{ margin: "0.25rem 0 0", fontSize: "0.72rem" }}>
                {note}
              </p>
            ))}
            {(sheet.concentratingOn || sheet.activeEffects.length > 0 || durationNotice) && (
              <div style={{ marginTop: "0.45rem", fontSize: "0.78rem" }}>
                <strong>Active effects</strong>
                {sheet.concentratingOn && (
                  <p style={{ margin: "0.2rem 0 0" }}>
                    Concentration: {sheet.concentratingOn.spellName}
                    {formatEffectDuration(sheet.concentratingOn.duration)
                      ? ` (${formatEffectDuration(sheet.concentratingOn.duration)})`
                      : ""}
                  </p>
                )}
                {sheet.activeEffects.map((effect) => (
                  <p key={effect.id} style={{ margin: "0.15rem 0 0" }}>
                    {effect.name}
                    {formatEffectDuration(effect.duration) ? ` — ${formatEffectDuration(effect.duration)}` : ""}
                  </p>
                ))}
                {durationNotice && <p className="ts-muted" style={{ margin: "0.2rem 0 0" }}>{durationNotice}</p>}
              </div>
            )}
          </section>

          <section className="ts-panel">
            <h2>Attacks</h2>
            {sheet.attacks.length === 0 ? (
              <p className="ts-muted">No attacks listed.</p>
            ) : (
              <table className="ts-attacks">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Bonus</th>
                    <th>Damage</th>
                  </tr>
                </thead>
                <tbody>
                  {sheet.attacks.map((atk) => {
                    const dmgBonus =
                      abilityModifier(effectiveAbilityScore(sheet, atk.ability)) +
                      atk.magicBonus +
                      featBonusTotal(sheet, "damageBonus");
                    return (
                      <tr key={atk.id}>
                        <td>{atk.name || "—"}</td>
                        <td>{formatModifier(attackBonus(sheet, atk))}</td>
                        <td>
                          {atk.damageDice
                            ? `${atk.damageDice} ${formatModifier(dmgBonus)}${atk.damageType ? ` ${atk.damageType}` : ""}`
                            : "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </section>
        </div>

        <div className="ts-col">
          <section className="ts-panel">
            <h2>Skills</h2>
            {DND5E_SKILLS.map((s) => {
              const skillTags = resolveD20Modifier(source, { kind: "skill", skillId: s.id }).tags;
              return (
                <div key={s.id} className="ts-skill-row">
                  <span className="ts-mark">{isSkillProficient(sheet, s.id) ? "●" : "○"}</span>
                  <strong>{formatModifier(skillBonus(sheet, s.id))}</strong>
                  <span>
                    {s.name} <span className="ts-muted">({s.ability.toUpperCase()})</span>
                    {skillTags.length > 0 && <span className="ts-muted"> · {skillTags.join(", ")}</span>}
                  </span>
                </div>
              );
            })}
            <h3>Passive scores</h3>
            <p style={{ margin: 0, fontSize: "0.78rem" }}>
              Perception {passiveScore(sheet, "perception")} · Investigation{" "}
              {passiveScore(sheet, "investigation")} · Insight {passiveScore(sheet, "insight")}
            </p>
          </section>

          {sheet.proficienciesText && (
            <section className="ts-panel">
              <h2>Proficiencies &amp; languages</h2>
              <p className="ts-pre">{sheet.proficienciesText}</p>
            </section>
          )}
        </div>
      </div>

      <div className="ts-below">
        {(sheet.spellcastingAbility || sheet.spells.length > 0) && (
          <section className="ts-panel">
            <h2>Spellcasting</h2>
            <p style={{ margin: "0 0 0.4rem", fontSize: "0.8rem" }}>
              Ability{" "}
              <strong>
                {sheet.spellcastingAbility
                  ? DND5E_ABILITY_NAMES[sheet.spellcastingAbility]
                  : "—"}
              </strong>{" "}
              · Save DC <strong>{saveDC ?? "—"}</strong> · Spell attack{" "}
              <strong>{spellAtk !== null ? formatModifier(spellAtk) : "—"}</strong>
            </p>
            <SpellSlots sheet={sheet} />
            {listedSpells.length > 0 ? (
              <div className="ts-spell-list">
                {listedSpells.map((sp) => {
                  const rules = rulesForListedSpell(sp, customSpells);
                  const components = rules ? spellComponentMark(rules) : undefined;
                  return (
                    <div key={sp.id} className="ts-spell">
                      <div>
                        <strong>{sp.name || "—"}</strong> <LookUpInBooks query={sp.name} />{" "}
                        <ViewInBookLink source={bookSourceForId(customSpells, sp.srdId)} />{" "}
                        <span className="ts-muted">
                          ({sp.level === 0 ? "cantrip" : `L${sp.level}`}
                          {sp.atWill ? ", at will" : ""}
                          {sp.level > 0 && !sp.atWill ? (sp.prepared ? ", prepared" : ", not prepared") : ""})
                        </span>
                      </div>
                      {rules && (
                        <div className="ts-muted ts-spell-meta">
                          {rules.school} · {rules.castingTime} · {rules.range} · {rules.duration}
                          {components ? ` · ${components}` : ""}
                          {rules.ritual ? " · ritual" : ""}
                          {rules.concentration ? " · concentration" : ""}
                        </div>
                      )}
                      {rules && <SpellRulesText spell={rules} mode="sheet" />}
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="ts-muted">No spells listed.</p>
            )}
          </section>
        )}

        <div className="ts-two-col">
          <section className="ts-panel">
            <h2>Features &amp; feats</h2>
            {sheet.feats.length === 0 && sheet.features.length === 0 ? (
              <p className="ts-muted">None listed.</p>
            ) : (
              <div className="ts-feature-list">
                {[...sheet.feats, ...sheet.features].map((f) => (
                  <div key={f.id}>
                    <strong>{f.name || "—"}</strong>
                    {f.description && <div className="ts-muted">{f.description}</div>}
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="ts-panel">
            <h2>Inventory</h2>
            <div className="ts-currency">
              <span>
                <strong>{sheet.currency.pp}</strong> pp
              </span>
              <span>
                <strong>{sheet.currency.gp}</strong> gp
              </span>
              <span>
                <strong>{sheet.currency.ep}</strong> ep
              </span>
              <span>
                <strong>{sheet.currency.sp}</strong> sp
              </span>
              <span>
                <strong>{sheet.currency.cp}</strong> cp
              </span>
              <span className="ts-muted">{totalInventoryWeight(sheet)} lb</span>
            </div>
            {sheet.items.length === 0 ? (
              <p className="ts-muted">No items.</p>
            ) : (
              <div className="ts-item-list">
                {sheet.items.map((item) => (
                  <div key={item.id}>
                    {item.equipped ? "▣" : "▢"} {item.name || "—"}
                    {item.quantity !== 1 ? ` ×${item.quantity}` : ""}
                    {item.requiresAttunement ? (item.attuned ? " (attuned)" : " (attune)") : ""}
                  </div>
                ))}
              </div>
            )}
            {sheet.equipmentText && (
              <>
                <h3>Other equipment</h3>
                <p className="ts-pre">{sheet.equipmentText}</p>
              </>
            )}
          </section>
        </div>

        {(sheet.personalityText || character.notes || (showPrivateNotes && sheet.privateNotes)) && (
          <div className="ts-two-col">
            {sheet.personalityText && (
              <section className="ts-panel">
                <h2>Personality</h2>
                <p className="ts-pre">{sheet.personalityText}</p>
              </section>
            )}
            {(character.notes || (showPrivateNotes && sheet.privateNotes)) && (
              <section className="ts-panel">
                <h2>Notes</h2>
                {character.notes && <p className="ts-pre">{character.notes}</p>}
                {showPrivateNotes && sheet.privateNotes && (
                  <>
                    <h3>Private notes</h3>
                    <p className="ts-pre">{sheet.privateNotes}</p>
                  </>
                )}
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function SaveRow({ sheet, ability }: { sheet: Dnd5eSheetData; ability: Dnd5eAbility }) {
  const proficient = sheet.saveProficiencies.includes(ability);
  const saveTags = resolveD20Modifier(conditionSourceFromSheet(sheet), { kind: "save", ability }).tags;
  return (
    <div className="ts-save-row">
      <span className="ts-mark">{proficient ? "●" : "○"}</span>
      <strong>{formatModifier(saveBonus(sheet, ability))}</strong>
      <span>
        {DND5E_ABILITY_NAMES[ability]}
        {saveTags.length > 0 && <span className="ts-muted"> · {saveTags.join(", ")}</span>}
      </span>
    </div>
  );
}

function SpellSlots({ sheet }: { sheet: Dnd5eSheetData }) {
  const rows = sheet.spellSlots
    .filter((slot) => slot.total > 0)
    .slice()
    .sort((a, b) => a.level - b.level)
    .map((slot) => (
      <span key={slot.level}>
        L{slot.level} {slot.available}/{slot.total}
      </span>
    ));

  if (rows.length === 0) return null;

  return (
    <p style={{ margin: "0 0 0.4rem", fontSize: "0.78rem", display: "flex", flexWrap: "wrap", gap: "0.5rem 0.85rem" }}>
      {rows}
    </p>
  );
}
