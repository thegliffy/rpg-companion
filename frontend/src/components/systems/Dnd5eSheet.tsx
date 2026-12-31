import { motion, useReducedMotion } from "motion/react";
import { CopyLink } from "../CopyLink";
import { useEffect, useMemo, useRef, useState } from "react";
import type {
  RollMode,
  D20Context,
  Character,
  Dnd5eSheetData,
  Dnd5eAbility,
  Dnd5eCondition,
  CustomRaceData,
  CustomClassData,
  CustomSubraceData,
  RaceTrait,
  CustomSubclassData,
  SubclassFeature,
  SubclassSpell,
  CustomSpellData,
  CustomItemData,
  SrdInvocation,
  GrantedSpell,
  MartialResourcePool,
  MartialResourceKey,
} from "shared";
import {
  dnd5eSheetSchema,
  DND5E_ABILITIES,
  DND5E_ABILITY_NAMES,
  DND5E_SKILLS,
  DND5E_CONDITIONS,
  DND5E_CONDITION_LABELS,
  bookSourceForId,
  DND5E_ALIGNMENTS,
  DND5E_CLASSES,
  SRD_RACES,
  SRD_SUBRACES,
  SRD_SUBCLASSES,
  SRD_SPELLS,
  SRD_MAGIC_ITEMS,
  SRD_WEAPONS,
  SRD_ARMOR,
  SRD_GEAR,
  findSrdWeapon,
  acBreakdownText,
  armorOverlapWarning,
  conditionSourceFromSheet,
  resolveD20Modifier,
  withRollReason,
  adjustHpMax,
  adjustedMovementSpeed,
  movementAdjustment,
  casterTypeForClass,
  expectedSpellsKnown,
  expectedCantripsKnown,
  characterClasses,
  classLevelEntry,
  classHitDie,
  formatClassBreakdown,
  totalCharacterLevel,
  customClassLevelEntry,
  martialFeatureLines,
  martialResourcePools,
  concentrationSaveDC,
  resolveSpellBuff,
  resolveSpellHealing,
  resolveSpellScaling,
  scaledCantripDamage,
  activeEffectAttackDice,
  activeEffectDamageDice,
  subclassFeaturesAt,
  subclassResourcePools,
  classResourcePools,
  subclassSpellsUpTo,
  blankSubclassFeature,
  martialResourceAvailable,
  martialResetKeys,
  resolveSpendsFromPools,
  naturalD20,
  suggestedCritThreshold,
  abilityModifier,
  effectiveAbilityScore,
  equippedAbilityBonus,
  effectiveAC,
  effectiveDamageResistances,
  hasBuffEffect,
  activeEffectSaveDice,
  itemBonusesActive,
  featOptionalAttackModifiers,
  weaponDefaultAbility,
  proficiencyBonus,
  saveBonus,
  skillBonus,
  passiveScore,
  spellSaveDC,
  spellAttackBonus,
  spellSaveDCForAbility,
  spellAttackBonusForAbility,
  totalInventoryWeight,
  formatModifier,
  attackBonus,
  attackDamageBonus,
  effectSkillProficiencies,
  effectSaveProficiencies,
  hasCompanionGrant,
  effectiveDarkvision,
  normalizeClassId,
  maxPreparableSpellLevel,
  maxPreparedSpells,
  computeHpMax,
  advanceCharacterClass,
  aggregateMartial,
  buildLevelUpSummary,
  classFeatureDescription,
  effectiveHitDicePools,
  formatHitDicePools,
  multiclassPrerequisites,
  multiclassProficiencyLines,
  rebuildSpellSlots,
  recoverHitDicePools,
  spellcastingForClasses,
  spendHitDice,
  expectedInvocationsKnown,
  unlockedArcanumTiers,
  SRD_INVOCATIONS,
  eldritchBlastProfile,
  customSpellToSrdShape,
  SRD_SPELL_EFFECTS,
  QUICK_CONDITIONS,
  formatDiceTerm,
  activeEffectSpellAttackDice,
  activeEffectSpellDamageDice,
  applyDamage,
  applyHealing,
  effectiveSpeed,
  initiativeBonus,
  d20Formula,
  advanceEffectDurations,
  clearRestDurations,
  formatDurationEnded,
  formatEffectDuration,
  spellDurationFromText,
  SHEET_LAYOUTS,
  SHEET_LAYOUT_IDS,
  sheetUiForClass,
} from "shared";
import { characterToDraft, draftsEqual, type CharacterDraft } from "shared";
import { spellComponentMark, withSpellRules } from "shared/spell-rules";
import { LookUpInBooks, ViewInBookLink } from "../BookCitations";
import * as charactersApi from "../../api/characters";
import { bootCharacterDraft, normalizeDndDraft, type CharacterBoot } from "../../characterDraft";
import { useCharacterConflict } from "../../hooks/useCharacterConflict";
import { useDiceRoll } from "../../dice/DiceRollContext";
import { useAuth } from "../../context/AuthContext";
import { useCustomContent } from "../../hooks/useCustomContent";
import { CharacterPortrait } from "../CharacterPortrait";
import { DiceRoller } from "../DiceRoller";
import { SpellCastControl } from "./SpellCastControl";
import { SpellRulesText } from "./SpellRulesText";
import { EldritchBlastControl } from "./EldritchBlastControl";
import { AttackRollControl } from "./AttackRollControl";
import { itemPatchForName } from "./itemName";
import { SimplifiedDnd5eSheet } from "./SimplifiedDnd5eSheet";
import type { Dnd5eSimplifiedPlay } from "./simplifiedPlay";
import { spendSpellSlot } from "./spellSlots";
import { SpellPickerModal } from "./SpellPickerModal";
import { WizardSpellbookPicker } from "./WizardSpellbookPicker";
import { PrepareSpellsModal } from "./PrepareSpellsModal";
import { FeatPickerModal } from "./FeatPickerModal";
import { RollModeSelect } from "./RollModeSelect";
import { InspirationToggle, UseInspirationCheckbox } from "./InspirationControls";
import { ConditionEffectNotes, RollTags } from "./RollTags";
import { WildShapePanel } from "./WildShapePanel";
import { FamiliarPanel } from "./FamiliarPanel";
import { CompanionPanel } from "./CompanionPanel";
import { InvocationPickerModal, INVOCATION_PREFIX } from "./InvocationPickerModal";
import { CollapsibleSection } from "./CollapsibleSection";
import { DurationEditor } from "./DurationEditor";
import { useEncounterRoundAdvance } from "../../hooks/useEncounterRoundAdvance";
import { panel as box, card, cardRaised, badge } from "../../styles";
import { LevelUpCelebration } from "./LevelUpCelebration";
import "./sheet-play.css";
import "./spell-rules.css";

const numInput: React.CSSProperties = { width: "3.5rem", textAlign: "center" };

// #ui: labels for the navs, keyed by tab id -- the ORDER of both navs comes from the sheet's
// effective layout archetype (shared SHEET_LAYOUTS), the labels live here.
const VIEW_TAB_LABELS: Record<"combat" | "equipment" | "feats" | "overview", string> = {
  combat: "Combat",
  equipment: "Equipment",
  feats: "Feats & Traits",
  overview: "Overview",
};
const COMBAT_SUB_LABELS: Record<"martial" | "magic", string> = {
  martial: "Martial",
  magic: "Magic",
};

// Pact of the Blade: a single fixed-id attacks[] row so "Create pact weapon" is idempotent and
// switching away from Pact of the Blade can find-and-remove it. Pact of the Tome: cantrips added
// from the Book of Shadows picker are tagged with this id prefix for the same reason.
const PACT_WEAPON_ATTACK_ID = "pact-weapon";

function isSkillProficient(sheet: Dnd5eSheetData, skillId: string): boolean {
  return sheet.skillProficiencies.includes(skillId);
}

function isSaveProficient(sheet: Dnd5eSheetData, ability: string): boolean {
  return sheet.saveProficiencies.includes(ability as never);
}

/** Unnamed attacks start expanded so the name field is right there; named ones stay collapsed
 * so the roll button is the thing you see at the table. The open state is not controlled, so
 * closing the panel sticks. */
function AttackDetails({ unnamed, children }: { unnamed: boolean; children: React.ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (unnamed && ref.current && !ref.current.dataset.touched) ref.current.open = true;
  }, [unnamed]);
  return (
    <details
      ref={ref}
      className="attack-edit"
      onToggle={(e) => {
        e.currentTarget.dataset.touched = "1";
      }}
    >
      {children}
    </details>
  );
}
const TOME_CANTRIP_PREFIX = "tome-cantrip-";

function concentrationTrackerValue(sheet: Dnd5eSheetData): string {
  const spell = sheet.concentratingOn;
  if (!spell) return "—";
  const left = formatEffectDuration(spell.duration);
  return left ? `${spell.spellName} (${left})` : spell.spellName;
}

export function Dnd5eSheet({
  character,
  onSaved,
  readOnly = false,
  presentation = "edit",
}: {
  character: Character;
  onSaved: (c: Character) => void;
  readOnly?: boolean;
  /** "edit" is the tabbed play sheet. "simplified" is the one-page paper layout that uses this same state. */
  presentation?: "edit" | "simplified";
}) {
  const { user } = useAuth();
  const { roll: diceRoll } = useDiceRoll();
  const isOwner = user?.id === character.ownerUserId;
  const bootRef = useRef<CharacterBoot | null>(null);
  const [sheet, setSheet] = useState<Dnd5eSheetData>(() => {
    const boot = bootCharacterDraft(character, normalizeDndDraft);
    bootRef.current = boot;
    return boot.draft.sheetData as Dnd5eSheetData;
  });
  // #ui: effective layout = the character's pinned override if set, else its class archetype.
  const sheetUi = sheetUiForClass(sheet.class);
  const sheetLayout = SHEET_LAYOUTS[sheet.uiVariant !== "auto" ? sheet.uiVariant : sheetUi.layout];
  const [view, setView] = useState<"combat" | "equipment" | "feats" | "overview">(() =>
    SHEET_LAYOUTS[sheetUiForClass(sheet.class).layout].tabOrder[0],
  );
  const [combatSub, setCombatSub] = useState<"martial" | "magic">(
    () => SHEET_LAYOUTS[sheetUiForClass(sheet.class).layout].combatSubOrder[0],
  );
  const [name, setName] = useState(() => bootRef.current?.draft.name ?? character.name);
  const [hpCurrent, setHpCurrent] = useState(() =>
    bootRef.current?.draft.hpCurrent != null ? String(bootRef.current.draft.hpCurrent) : "",
  );
  const [hpMax, setHpMax] = useState(() => (bootRef.current?.draft.hpMax != null ? String(bootRef.current.draft.hpMax) : ""));
  const notesRef = useRef(bootRef.current?.draft.notes ?? null);
  const backstoryRef = useRef(bootRef.current?.draft.backstory ?? null);
  // Damage resistances (#124) -- a local text buffer for the same reason hpCurrent/hpMax are:
  // an <input> whose value is a comma-joined array needs its own state, or a mid-typing comma
  // gets swallowed by the join/split round-trip on every keystroke.
  const [resistancesText, setResistancesText] = useState(() => sheet.damageResistances.join(", "));
  const [error, setError] = useState<string | null>(null);
  // Debounced whole-sheet auto-save: "pending" while waiting out the debounce window,
  // "saving" once the request is in flight, "saved"/"error" after it settles.
  const [autosaveStatus, setAutosaveStatus] = useState<"idle" | "pending" | "saving" | "saved" | "error">("idle");
  const [autosaveError, setAutosaveError] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [rollResults, setRollResults] = useState<Record<string, string>>({});
  // Per-item charge-spend quantity (#182) -- defaults to the item's own chargeCost per use, but
  // the player can spend more in one activation (Wand of Magic Missiles-style). Keyed by item id
  // since more than one charge-tracked item can be equipped at once.
  const [chargeSpendAmounts, setChargeSpendAmounts] = useState<Record<string, string>>({});
  const [levelUpPending, setLevelUpPending] = useState(false);
  const [levelUpClassPending, setLevelUpClassPending] = useState(false);
  const [levelUpDie, setLevelUpDie] = useState<number | null>(null);
  const [newClassName, setNewClassName] = useState("");
  const [levelUpOpen, setLevelUpOpen] = useState(false);
  const [levelUpBefore, setLevelUpBefore] = useState<Dnd5eSheetData | null>(null);
  const [levelUpHpBefore, setLevelUpHpBefore] = useState<{ current: string; max: string } | null>(null);
  const [levelUpHpDetail, setLevelUpHpDetail] = useState<{ method: "roll" | "average"; dice: number; breakdown: string } | null>(null);
  const [levelUpChecklist, setLevelUpChecklist] = useState<{ id: string; label: string }[]>([]);
  const [levelUpFanfare, setLevelUpFanfare] = useState(false);
  const [levelUpError, setLevelUpError] = useState<string | null>(null);
  const [levelUpBusy, setLevelUpBusy] = useState(false);
  const [asiPending, setAsiPending] = useState(false);
  const [asiMode, setAsiMode] = useState<"single" | "double" | "feat">("single");
  const [featPickerContext, setFeatPickerContext] = useState<"standalone" | "asi" | null>(null);
  const [invocationPickerOpen, setInvocationPickerOpen] = useState(false);
  const [tomePickerOpen, setTomePickerOpen] = useState(false);
  const [asiChoiceA, setAsiChoiceA] = useState<Dnd5eAbility>("str");
  const [shareToken, setShareToken] = useState<string | null>(null);
  const [shareBusy, setShareBusy] = useState(false);
  const reducedMotion = useReducedMotion();
  const [asiChoiceB, setAsiChoiceB] = useState<Dnd5eAbility>("con");
  const [restDiceCount, setRestDiceCount] = useState(1);
  const [restDieSides, setRestDieSides] = useState<number | null>(null);
  const [restBusy, setRestBusy] = useState(false);
  const [restMessage, setRestMessage] = useState<string | null>(null);
  const [statusBusy, setStatusBusy] = useState(false);
  const [deathSaveBusy, setDeathSaveBusy] = useState(false);
  const [deathSaveMessage, setDeathSaveMessage] = useState<string | null>(null);
  const [wizardSpellbookPending, setWizardSpellbookPending] = useState(false);
  const [wizardSpellbookPickerOpen, setWizardSpellbookPickerOpen] = useState(false);
  const [invocationLevelUpPending, setInvocationLevelUpPending] = useState(false);
  const [pactBoonLevelUpPending, setPactBoonLevelUpPending] = useState(false);
  const [prepareSpellsOpen, setPrepareSpellsOpen] = useState(false);
  const [concentrationDamage, setConcentrationDamage] = useState("");
  const [concentrationMessage, setConcentrationMessage] = useState<string | null>(null);
  const [durationNotice, setDurationNotice] = useState<string | null>(null);
  const [concentrationBusy, setConcentrationBusy] = useState(false);
  // Damage/heal panel (#173) -- opened by clicking the HP label, so the raw HP inputs stay
  // directly editable for corrections that aren't damage or healing.
  const [hpPanelOpen, setHpPanelOpen] = useState(false);
  const [hpAmount, setHpAmount] = useState("");
  const [hpWasCrit, setHpWasCrit] = useState(false);
  const [hpMessage, setHpMessage] = useState<string | null>(null);
  // Advantage mode for sheet-initiated d20 rolls -- checks, saves, death saves, concentration
  // (#176). One selector rather than one per skill row, and it resets to normal after each roll
  // so a roll never silently inherits the previous one's mode.
  const [rollMode, setRollMode] = useState<RollMode>("normal");
  // Sheet-level checks and saves. Weapon and spell attacks keep their own checkbox.
  const [spendInspiration, setSpendInspiration] = useState(false);

  const {
    classes: customClasses,
    races: customRaces,
    subraces: customSubraces,
    subclasses: customSubclasses,
    feats: customFeats,
    spells: customSpells,
    customItems,
  } = useCustomContent();
  const matchedCustomClass = customClasses.find((c) => c.name.toLowerCase() === sheet.class.trim().toLowerCase());
  const matchedCustomRace = customRaces.find((r) => r.name.toLowerCase() === sheet.race.trim().toLowerCase());
  // Expanded-spell-list ids unlocked so far (#104) -- widens what the spell pickers offer without
  // granting anything. Memoized because the pickers take it as a Set in a useMemo dependency.
  // A row whose name isn't in the SRD (several Hexblade-list spells are PHB-only) resolves
  // against the author's custom spells by name instead, so the list isn't silently truncated.
  const classList = characterClasses(sheet);
  const subclassExtraSpellIds = useMemo(() => {
    const ids = new Set<string>();
    for (const entry of characterClasses(sheet)) {
      const custom = customSubclasses.find((s) => s.name.toLowerCase() === entry.subclass.trim().toLowerCase());
      const spells = custom ? (custom.data as CustomSubclassData).spells : [];
      for (const s of subclassSpellsUpTo(spells, entry.level, "list")) {
        if (s.srdId) {
          ids.add(s.srdId);
          continue;
        }
        const match = customSpells.find((c) => c.name.trim().toLowerCase() === s.name.trim().toLowerCase());
        if (match) ids.add(`custom-${match.id}`);
      }
    }
    return ids;
  }, [sheet.class, sheet.subclass, sheet.level, sheet.classes, customSubclasses, customSpells]);

  function effectiveLevelEntry(className: string, level: number) {
    if (matchedCustomClass && className.trim().toLowerCase() === matchedCustomClass.name.toLowerCase()) {
      return customClassLevelEntry((matchedCustomClass.data as CustomClassData).levels, level);
    }
    return classLevelEntry(className, level);
  }

  // Extra weapon dice on a crit (#144/#145): sheet.extraCritDice is the race-derived part (Half-Orc's
  // Savage Attacks, cached at creation), summed with Brutal Critical -- a class feature that scales
  // with level, so it's read live from the progression table the same way martialFeatureLines()
  // already does, rather than cached alongside the race part.
  const totalExtraCritDice =
    sheet.extraCritDice + (progressionFor(sheet).martial?.brutalCriticalDice ?? 0);

  // Suggested crit threshold (#143) -- Champion's Improved/Superior Critical (SRD subclasses are
  // name-only, so this is a name match) or a custom subclass feature's own critThreshold, the
  // lowest across every feature gained at or below that class's level.
  const subclassFeaturesForCrit = classList.flatMap((entry) => subclassFeaturesAtLevel(entry.subclass, entry.level));
  const suggestedCritThresholdForSheet = suggestedCritThreshold(
    subclassFeaturesForCrit.map((f) => f.name),
    subclassFeaturesForCrit.map((f) => f.critThreshold).filter((t): t is number => t !== undefined),
  );

  // Subrace options for the current race (SRD + custom), and its trait/bonus info for display.
  const subraceOptions = [
    ...SRD_SUBRACES.filter((s) => s.parentRace.toLowerCase() === sheet.race.trim().toLowerCase()).map((s) => ({
      name: s.name,
      pending: false,
    })),
    ...customSubraces
      .filter((s) => (s.data as CustomSubraceData).parentRace.trim().toLowerCase() === sheet.race.trim().toLowerCase())
      .map((s) => ({ name: s.name, pending: s.status === "pending" })),
  ];

  // Subclass options for the current class (SRD + custom).
  const subclassOptions = [
    ...SRD_SUBCLASSES.filter((s) => s.parentClass.toLowerCase() === sheet.class.trim().toLowerCase()).map((s) => ({
      name: s.name,
      pending: false,
    })),
    ...customSubclasses
      .filter((s) => (s.data as CustomSubclassData).parentClass.trim().toLowerCase() === sheet.class.trim().toLowerCase())
      .map((s) => ({ name: s.name, pending: s.status === "pending" })),
  ];

  // Subclass features granted at a given level (SRD + custom), for the Level Up flow. Returns
  // rich entries (#103): a custom subclass can carry rules text, bonuses and proficiency grants,
  // while SRD subclasses and pre-#103 custom ones come back as name-only entries via the same
  // merge, so callers need no special-casing.
  function subclassFeaturesAtLevel(subclassName: string, level: number): SubclassFeature[] {
    if (!subclassName.trim()) return [];
    const custom = customSubclasses.find((s) => s.name.toLowerCase() === subclassName.trim().toLowerCase());
    if (custom) {
      const d = custom.data as CustomSubclassData;
      return subclassFeaturesAt(d.levels, d.features, level);
    }
    const srdLevels = SRD_SUBCLASSES.find((s) => s.name.toLowerCase() === subclassName.trim().toLowerCase())?.levels ?? [];
    return subclassFeaturesAt(srdLevels, [], level);
  }

  function srdClassLevel(id: string): number {
    return classList
      .filter(
        (entry) =>
          normalizeClassId(entry.name) === id &&
          !customClasses.some((custom) => custom.name.toLowerCase() === entry.name.trim().toLowerCase()),
      )
      .reduce((sum, entry) => sum + entry.level, 0);
  }

  /** Martial features and resource pools for every class, each at its own level. */
  function progressionFor(s: Dnd5eSheetData) {
    const classes = characterClasses(s);
    const primaryCustom = customClasses.find((c) => c.name.toLowerCase() === (classes[0]?.name ?? s.class).trim().toLowerCase());
    const martial =
      classes.length > 1
        ? aggregateMartial(classes)
        : primaryCustom
          ? customClassLevelEntry((primaryCustom.data as CustomClassData).levels, classes[0]?.level ?? s.level)?.martial
          : classLevelEntry(s.class, s.level)?.martial;
    const pools = resolveSpendsFromPools([
      ...martialResourcePools(martial),
      ...classes.flatMap((entry) => {
        const custom = customClasses.find((c) => c.name.toLowerCase() === entry.name.trim().toLowerCase());
        if (!custom) return [];
        return classResourcePools((custom.data as CustomClassData).resources, { ...s, class: entry.name, level: entry.level });
      }),
      ...classes.flatMap((entry) => {
        const custom = customSubclasses.find((c) => c.name.toLowerCase() === entry.subclass.trim().toLowerCase());
        const data = custom ? (custom.data as CustomSubclassData) : null;
        return subclassResourcePools(data?.resources ?? [], { ...s, level: entry.level });
      }),
    ]);
    return { martial, pools, lines: martialFeatureLines(martial ?? null) };
  }

  const casterType = (() => {
    if (classList.length > 1) {
      if (classList.some((entry) => ["wizard", "cleric", "druid", "paladin"].includes(normalizeClassId(entry.name)))) return "prepared" as const;
      if (classList.some((entry) => ["bard", "sorcerer", "ranger"].includes(normalizeClassId(entry.name)))) return "known" as const;
      if (classList.some((entry) => normalizeClassId(entry.name) === "warlock")) return "pact" as const;
      return "none" as const;
    }
    return matchedCustomClass ? (matchedCustomClass.data as CustomClassData).casterType : casterTypeForClass(sheet.class);
  })();
  const spellcastingRelevant =
    casterType !== "none" || sheet.spells.length > 0 || Boolean(sheet.spellcastingAbility);
  const featsRelevant = sheet.feats.length > 0;
  const featuresRelevant = sheet.features.length > 0 || Boolean(sheet.featuresText.trim());
  const notesRelevant =
    Boolean(sheet.personalityText.trim()) || Boolean(sheet.privateNotes.trim()) || Boolean((character.notes ?? "").trim());

  const wizardLevel = srdClassLevel("wizard");
  const warlockLevel = srdClassLevel("warlock");
  const isWizardCaster = wizardLevel > 0;
  const isDruid = srdClassLevel("druid") >= 2;
  const isWarlock = warlockLevel > 0;
  // Known invocation names, by the same INVOCATION_PREFIX tagging addInvocation uses on
  // sheet.features -- read here (not just inside the Pact Magic panel) so the Attacks table
  // can annotate the pact weapon row with Thirsting Blade / Lifedrinker without recomputing.
  const knownInvocationNames = new Set(
    sheet.features.filter((f) => f.name.startsWith(INVOCATION_PREFIX)).map((f) => f.name.slice(INVOCATION_PREFIX.length)),
  );
  const hasThirstingBlade = knownInvocationNames.has("Thirsting Blade");
  const hasLifedrinker = knownInvocationNames.has("Lifedrinker");
  const hasBookOfAncientSecrets = knownInvocationNames.has("Book of Ancient Secrets");
  const hasChainMasterVoice = knownInvocationNames.has("Voice of the Chain Master");
  // The Familiar panel is class-agnostic: it appears for anyone who knows find familiar (wizard by
  // default, or any class via Ritual Caster / Magic Initiate), and for a Pact of the Chain warlock
  // whose pact grants it. Chain pact also widens the selectable forms inside the panel.
  const isChainPact = sheet.pactBoon === "chain";
  const knowsFindFamiliar = sheet.spells.some((s) => s.srdId === "find-familiar");
  const showFamiliar = knowsFindFamiliar || isChainPact;
  // The Companion panel appears once any granted feat/feature/trait carries grantsCompanion
  // (#182) -- a Beast Master's companion, an Echo Knight's Echo, etc. -- same "flag anywhere in
  // the granted set" gating showFamiliar uses above.
  const showCompanion = hasCompanionGrant(sheet);
  const spellcastingPools = spellcastingForClasses(classList);
  const knownExpected = (() => {
    if (classList.length <= 1) {
      return matchedCustomClass
        ? effectiveLevelEntry(sheet.class, sheet.level)?.spellsKnown ?? null
        : expectedSpellsKnown(sheet.class, sheet.level);
    }
    let total = 0;
    let any = false;
    for (const entry of classList) {
      const value = expectedSpellsKnown(entry.name, entry.level);
      if (value != null) {
        any = true;
        total += value;
      }
    }
    return any ? total : null;
  })();
  const cantripsExpected = (() => {
    if (classList.length <= 1) {
      return matchedCustomClass
        ? effectiveLevelEntry(sheet.class, sheet.level)?.cantripsKnown ?? null
        : expectedCantripsKnown(sheet.class, sheet.level);
    }
    let total = 0;
    let any = false;
    for (const entry of classList) {
      const value = expectedCantripsKnown(entry.name, entry.level);
      if (value != null) {
        any = true;
        total += value;
      }
    }
    return any ? total : null;
  })();
  const slotsExpected =
    matchedCustomClass && classList.length <= 1
      ? effectiveLevelEntry(sheet.class, sheet.level)?.slots ?? {}
      : spellcastingPools.spell;
  const pactExpected = spellcastingPools.pact;

  const progression = progressionFor(sheet);
  const martialLines = progression.lines;
  // Base-class pools (Rage/Action Surge/Indomitable/Ki) plus any the class or subclass
  // contributes, one class at a time so a dip uses that class's level and not the total.
  const martialPools = progression.pools;

  const pb = proficiencyBonus(totalCharacterLevel(sheet));
  const saveDC = spellSaveDC(sheet);
  const atkBonus = spellAttackBonus(sheet);
  const hitDie = matchedCustomClass ? (matchedCustomClass.data as CustomClassData).hitDie : classHitDie(sheet.class) ?? 8;
  const levelUpHitDie = levelUpDie ?? hitDie;
  const hitDiceGroups = effectiveHitDicePools(sheet);
  const hitDiceLabel = sheet.hitDicePools.length > 0 ? formatHitDicePools(sheet.hitDicePools, sheet.hitDicePools.length > 1 ? "sum" : "times") : sheet.hitDice;
  // Effective (equip/feature-inclusive) CON mod -- used consistently for HP and healing,
  // so a CON-boosting item or ASI is reflected everywhere CON matters, not just base score.
  const conMod = abilityModifier(effectiveAbilityScore(sheet, "con"));

  const classIsKnown =
    DND5E_CLASSES.some((c) => c.name.toLowerCase() === sheet.class.trim().toLowerCase()) || !!matchedCustomClass;
  const selectedSrdRace = SRD_RACES.find((r) => r.name.toLowerCase() === sheet.race.trim().toLowerCase());
  const raceIsKnown = selectedSrdRace !== undefined || !!matchedCustomRace;
  const raceInfo = selectedSrdRace
    ? selectedSrdRace
    : matchedCustomRace
      ? { ...(matchedCustomRace.data as CustomRaceData) }
      : undefined;
  const selectedSrdSubrace = SRD_SUBRACES.find((s) => s.name.toLowerCase() === sheet.subrace.trim().toLowerCase());
  const matchedCustomSubrace = customSubraces.find((s) => s.name.toLowerCase() === sheet.subrace.trim().toLowerCase());
  const subraceInfo = selectedSrdSubrace
    ? selectedSrdSubrace
    : matchedCustomSubrace
      ? { ...(matchedCustomSubrace.data as CustomSubraceData) }
      : undefined;
  // A race/subrace's traits are either legacy display-only strings (every SrdRace/SrdSubrace, and
  // any not-yet-migrated custom row) or the rich RaceTrait objects #124 introduced -- normalize
  // both to plain names for the inline summary line.
  function traitDisplayNames(traits: (string | { name: string })[]): string[] {
    return traits.map((t) => (typeof t === "string" ? t : t.name));
  }

  function set<K extends keyof Dnd5eSheetData>(key: K, value: Dnd5eSheetData[K]) {
    setSheet((prev) => {
      if ((key === "class" || key === "subclass" || key === "level") && characterClasses(prev).length <= 1) {
        const next = { ...prev, [key]: value };
        if (!next.class.trim()) return { ...next, classes: [] };
        return { ...next, classes: [{ name: next.class, subclass: next.subclass, level: next.level }] };
      }
      return { ...prev, [key]: value };
    });
  }

  // #ui: layout toggle. Pins the archetype on THIS character ("auto" hands it back to the class
  // default). Also jumps the combat sub-nav to the picked layout's landing panel -- switching
  // layout should visibly switch you over, not leave you on the old panel.
  function setUiVariant(v: Dnd5eSheetData["uiVariant"]) {
    set("uiVariant", v);
    setCombatSub(SHEET_LAYOUTS[v === "auto" ? sheetUiForClass(sheet.class).layout : v].combatSubOrder[0]);
  }

  // Spends one use of a limited martial resource (Rage, Action Surge, Indomitable, Ki Points) --
  // no-op past the derived max (unlimited pools never reach here, see the render guard).
  // amount (#182) -- defaults to 1 (every existing call site's exact prior behavior) so a
  // charge-tracked item (#182) can spend more than one at a time. Clamped to what's actually
  // left rather than overdrawing the pool.
  function useMartialResource(pool: MartialResourcePool, amount = 1) {
    const used = sheet.martialUsed[pool.key] ?? 0;
    if (pool.max !== -1 && used >= pool.max) return;
    const spend = pool.max === -1 ? amount : Math.min(amount, pool.max - used);
    setSheet((prev) => ({ ...prev, martialUsed: { ...prev.martialUsed, [pool.key]: (prev.martialUsed[pool.key] ?? 0) + spend } }));
  }

  // Manually restores a single martial resource to full, independent of resting.
  function resetMartialResource(key: MartialResourceKey) {
    setSheet((prev) => {
      const martialUsed = { ...prev.martialUsed };
      delete martialUsed[key];
      return { ...prev, martialUsed };
    });
  }

  function setAbility(ability: Dnd5eAbility, raw: string) {
    const score = Number(raw);
    if (!Number.isInteger(score)) return;
    setSheet((prev) => ({ ...prev, abilities: { ...prev.abilities, [ability]: score } }));
  }

  function toggleSaveProf(ability: Dnd5eAbility) {
    setSheet((prev) => ({
      ...prev,
      saveProficiencies: prev.saveProficiencies.includes(ability)
        ? prev.saveProficiencies.filter((a) => a !== ability)
        : [...prev.saveProficiencies, ability],
    }));
  }

  function toggleSkillProf(skillId: string) {
    setSheet((prev) => ({
      ...prev,
      skillProficiencies: prev.skillProficiencies.includes(skillId)
        ? prev.skillProficiencies.filter((s) => s !== skillId)
        : [...prev.skillProficiencies, skillId],
    }));
  }

  function setInspirationGranted(next: boolean) {
    if (!next) setSpendInspiration(false);
    set("inspiration", next);
  }

  function spendInspirationToken() {
    setSpendInspiration(false);
    setSheet((prev) => (prev.inspiration ? { ...prev, inspiration: false } : prev));
  }

  function toggleCondition(condition: Dnd5eCondition) {
    setSheet((prev) => ({
      ...prev,
      conditions: prev.conditions.includes(condition)
        ? prev.conditions.filter((c) => c !== condition)
        : [...prev.conditions, condition],
    }));
  }

  // extraDice: dice terms an active buff adds to the roll (Bless's +1d4 on a saving throw) --
  // combined into the same 1d20 formula as the flat bonus, matching how AttackRollControl builds
  // its own attack-roll formula. Only the saving-throw call site passes any; skill/ability checks
  // never do, since Bless (and buffs like it) affect only attack rolls and saving throws.
  async function rollCheck(key: string, bonus: number, label: string, context: D20Context, extraDice: string[] = []) {
    if (readOnly) return;
    const usingInspiration = sheet.inspiration && spendInspiration;
    const resolved = resolveD20Modifier(conditionSourceFromSheet(sheet), context, rollMode, {
      inspiration: usingInspiration,
    });
    if (resolved.autoFail.length > 0) {
      setRollResults((prev) => ({ ...prev, [key]: resolved.tags.join(" · ") }));
      setRollMode("normal");
      return;
    }
    try {
      const roll = await diceRoll(
        character.campaignId,
        d20Formula(resolved.mode, bonus, extraDice),
        withRollReason(label, resolved.tags),
      );
      const note = resolved.tags.length > 0 ? ` (${resolved.tags.join(", ")})` : "";
      setRollResults((prev) => ({ ...prev, [key]: `${roll.breakdown}${note}` }));
      setRollMode("normal");
      if (usingInspiration) spendInspirationToken();
    } catch (err) {
      setRollResults((prev) => ({ ...prev, [key]: err instanceof Error ? err.message : "Roll failed" }));
    }
  }

  async function rollDeathSave() {
    setDeathSaveBusy(true);
    setError(null);
    try {
      const usingInspiration = sheet.inspiration && spendInspiration;
      const resolved = resolveD20Modifier(conditionSourceFromSheet(sheet), { kind: "death" }, rollMode, {
        inspiration: usingInspiration,
      });
      if (resolved.autoFail.length > 0) {
        setRollMode("normal");
        setDeathSaveMessage(resolved.tags.join(" · "));
        return;
      }
      const roll = await diceRoll(
        character.campaignId,
        d20Formula(resolved.mode, 0),
        withRollReason("Death save", resolved.tags),
      );
      setRollMode("normal");
      if (usingInspiration) spendInspirationToken();
      const why = resolved.tags.length > 0 ? ` (${resolved.tags.join(", ")})` : "";
      // naturalD20() rather than roll.total directly (#141) -- coincidentally the same value for
      // this bare "1d20" formula, but one definition of "natural" now covers every roll, not just
      // ones with no other terms.
      const natural = naturalD20(roll.detail) ?? roll.total;
      if (natural === 20) {
        setSheet((prev) => ({ ...prev, deathSaveSuccesses: 0, deathSaveFailures: 0 }));
        setHpCurrent("1");
        setDeathSaveMessage(`Natural 20 (${roll.breakdown})${why} — regains 1 HP and stops rolling death saves!`);
      } else if (natural === 1) {
        setSheet((prev) => ({ ...prev, deathSaveFailures: Math.min(3, prev.deathSaveFailures + 2) }));
        setDeathSaveMessage(`Natural 1 (${roll.breakdown})${why} — counts as two failures.`);
      } else if (natural >= 10) {
        setSheet((prev) => ({ ...prev, deathSaveSuccesses: Math.min(3, prev.deathSaveSuccesses + 1) }));
        setDeathSaveMessage(`${roll.breakdown}${why} — success.`);
      } else {
        setSheet((prev) => ({ ...prev, deathSaveFailures: Math.min(3, prev.deathSaveFailures + 1) }));
        setDeathSaveMessage(`${roll.breakdown}${why} — failure.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Death save roll failed");
    } finally {
      setDeathSaveBusy(false);
    }
  }

  /** Merges granted subclass features, spells and proficiency lines into a sheet, skipping
   * anything already present. Shared by levelUp() and chooseSubclass() so picking a subclass at
   * a level you have already reached grants exactly what levelling into it would have -- without
   * this, a subclass chosen after character creation silently drops its level-1 features. */
  function mergeGrants(
    prev: Dnd5eSheetData,
    grantedFeatures: SubclassFeature[],
    grantedSubclassSpells: SubclassSpell[],
    atLevel: number,
  ): Pick<Dnd5eSheetData, "features" | "spells" | "proficienciesText"> {
    const existingNames = new Set(prev.features.map((f) => f.name));
    const newFeatureEntries: Dnd5eSheetData["features"] = grantedFeatures
      .filter((f) => !existingNames.has(f.name))
      .map((f) => ({
        id: `feature-${atLevel}-${f.name}-${crypto.randomUUID()}`,
        name: f.name,
        description: f.description.trim() || classFeatureDescription(f.name),
        abilityBonuses: f.abilityBonuses,
        acBonus: f.acBonus,
        attackBonus: f.attackBonus,
        damageBonus: f.damageBonus,
        spellDCBonus: f.spellDCBonus,
        spellAttackBonus: f.spellAttackBonus,
        saveBonus: f.saveBonus,
        initiativeBonus: f.initiativeBonus,
        skillProficiencies: f.skillProficiencies,
        optionalAttackModifier: f.optionalAttackModifier,
        damageAbilityBonus: f.damageAbilityBonus,
        hpBonusPerLevel: f.hpBonusPerLevel,
        speedBonus: f.speedBonus,
        savingThrowProficiencies: f.savingThrowProficiencies,
        grantsCompanion: f.grantsCompanion,
        // Previously missing from this literal entirely (not just this field) -- chooseSubclass()
        // is how a subclass is actually picked in the normal flow (post-creation, via level-up),
        // so a Bladesong-alike's naturalArmorBase or a Twilight-Domain-alike's darkvisionFeet
        // would silently never reach the sheet through this path. Fixed alongside #182's
        // naturalArmorAllowsLightArmor addition rather than left for the next report to rediscover.
        naturalArmorBase: f.naturalArmorBase,
        naturalArmorAbility: f.naturalArmorAbility,
        naturalArmorAllowsLightArmor: f.naturalArmorAllowsLightArmor,
        companionKind: f.companionKind,
        companionMaxCR: f.companionMaxCR,
        darkvisionFeet: f.darkvisionFeet,
      }));

    const existingSpellIds = new Set(prev.spells.map((s) => s.id));
    const newGrantedSpells = grantedSubclassSpells
      .filter((s) => !existingSpellIds.has(`subclass-spell-${s.id}`))
      .map((s) => {
        // SRD first, then the author's custom spells by name -- several PHB spells on a
        // published expanded list simply aren't in the SRD 5.1 dataset.
        const custom = s.srdId
          ? undefined
          : customSpells.find((c) => c.name.trim().toLowerCase() === s.name.trim().toLowerCase());
        return {
          id: `subclass-spell-${s.id}`,
          srdId: s.srdId || (custom ? `custom-${custom.id}` : undefined),
          name: s.name,
          level: custom ? (custom.data as CustomSpellData).level : s.spellLevel,
          prepared: false,
          atWill: s.atWill,
        };
      });

    // Armor/weapon/tool proficiency is free text on the sheet, so a granting feature appends to
    // proficienciesText rather than to a structured field.
    const lines = newFeatureEntries.flatMap((entry) => {
      const f = grantedFeatures.find((g) => g.name === entry.name);
      if (!f) return [];
      const parts: string[] = [];
      if (f.armorProficiencies.length > 0) parts.push(`Armor: ${f.armorProficiencies.join(", ")}`);
      if (f.weaponProficiencies.length > 0) parts.push(`Weapons: ${f.weaponProficiencies.join(", ")}`);
      if (f.toolProficiencies.length > 0) parts.push(`Tools: ${f.toolProficiencies.join(", ")}`);
      return parts.length > 0 ? [`${f.name} — ${parts.join("; ")}`] : [];
    });
    const proficienciesText =
      lines.length > 0
        ? [prev.proficienciesText.trim(), ...lines.filter((line) => !prev.proficienciesText.includes(line))]
            .filter(Boolean)
            .join("\n")
        : prev.proficienciesText;

    return {
      features: [...prev.features, ...newFeatureEntries],
      spells: [...prev.spells, ...newGrantedSpells],
      proficienciesText,
    };
  }

  /** Selecting a subclass grants everything it would have handed over at or below the current
   * level -- subclasses are usually chosen after character creation, so the levels already
   * passed would otherwise never be applied. */
  function chooseSubclass(className: string, name: string) {
    const target = characterClasses(sheet).find((entry) => normalizeClassId(entry.name) === normalizeClassId(className));
    const atLevel = target?.level ?? sheet.level;
    if (!name.trim()) {
      setSheet((prev) => {
        const classes = characterClasses(prev).map((entry) =>
          normalizeClassId(entry.name) === normalizeClassId(className) ? { ...entry, subclass: "" } : entry,
        );
        const primary = normalizeClassId(classes[0]?.name ?? "") === normalizeClassId(className);
        return { ...prev, classes, subclass: primary ? "" : prev.subclass };
      });
      return;
    }
    // SRD and custom subclasses both back-fill: subclassFeaturesAtLevel() already merges either
    // source. This matters more than it looks -- the base class table used to hand every
    // character its default subclass's features, so an SRD Fiend warlock got them "for free";
    // with that removed, skipping the back-fill here would leave SRD subclasses granting nothing.
    // Back-fill stops at this class's level, not the character's total level.
    const earned: SubclassFeature[] = [];
    for (let lvl = 1; lvl <= atLevel; lvl++) earned.push(...subclassFeaturesAtLevel(name, lvl));
    const custom = customSubclasses.find((s) => s.name.toLowerCase() === name.trim().toLowerCase());
    const grantedSpells = custom ? subclassSpellsUpTo((custom.data as CustomSubclassData).spells, atLevel, "granted") : [];
    setSheet((prev) => {
      const classes = characterClasses(prev).map((entry) =>
        normalizeClassId(entry.name) === normalizeClassId(className) ? { ...entry, subclass: name } : entry,
      );
      const primary = normalizeClassId(classes[0]?.name ?? "") === normalizeClassId(className);
      return { ...prev, classes, subclass: primary ? name : prev.subclass, ...mergeGrants(prev, earned, grantedSpells, atLevel) };
    });
  }

  function levelUp() {
    if (totalCharacterLevel(sheet) >= 20 || levelUpBefore) return;
    setLevelUpBefore(structuredClone(sheet));
    setLevelUpHpBefore({ current: hpCurrent, max: hpMax });
    setLevelUpHpDetail(null);
    setLevelUpError(null);
    setLevelUpFanfare(true);
    setLevelUpOpen(true);
    setLevelUpClassPending(true);
    setLevelUpPending(false);
    setLevelUpDie(null);
    setNewClassName("");
    setLevelUpChecklist([
      { id: "class", label: "Class" },
      { id: "hp", label: "Hit points" },
      { id: "done", label: "What changed" },
    ]);
  }

  /** Apply the chosen class level: an existing class, or the first level of a new one. */
  function commitClassLevel(className: string) {
    const existing = characterClasses(sheet).find((entry) => normalizeClassId(entry.name) === normalizeClassId(className));
    const nextClassLevel = (existing?.level ?? 0) + 1;
    const custom = customClasses.find((c) => c.name.toLowerCase() === className.trim().toLowerCase());
    const die = custom ? (custom.data as CustomClassData).hitDie : classHitDie(className) ?? 8;
    const advanced = advanceCharacterClass(sheet, className, die);
    const newEntry = custom
      ? customClassLevelEntry((custom.data as CustomClassData).levels, nextClassLevel)
      : classLevelEntry(className, nextClassLevel);
    const subclassName = existing?.subclass ?? "";
    // Class features plus this level's subclass features (if a subclass is chosen). Subclass
    // entries are rich and may carry rules text, bonuses and proficiency grants; base-class
    // progression gives names only. De-duplicated by name, subclass entry winning.
    const subclassFeatures = subclassFeaturesAtLevel(subclassName, nextClassLevel);
    const subclassNames = new Set(subclassFeatures.map((f) => f.name.trim().toLowerCase()));
    const grantedFeatures = [
      ...subclassFeatures,
      ...(newEntry?.features ?? [])
        .filter((name) => !subclassNames.has(name.trim().toLowerCase()))
        .map((name) => blankSubclassFeature(name, nextClassLevel)),
    ];
    const featureNames = grantedFeatures.map((f) => f.name);
    const levelingWarlock = !custom && normalizeClassId(className) === "warlock";
    const levelingWizard = !custom && normalizeClassId(className) === "wizard";
    // Invocations and Pact Boon follow warlock class level, not the character's total level.
    const oldInvocationsExpected = levelingWarlock ? expectedInvocationsKnown(existing?.level ?? 0) : 0;
    const newInvocationsExpected = levelingWarlock ? expectedInvocationsKnown(nextClassLevel) : 0;
    const invocationUnlocked = newInvocationsExpected > oldInvocationsExpected;
    const pactBoonUnlocked = levelingWarlock && nextClassLevel === 3 && sheet.pactBoon === "";

    // Race/subrace trait spells gated behind a higher character level (#168, e.g. Infernal
    // Legacy's Hellish Rebuke at 3rd) -- raceGrants() (the wizard) only seeds what's available at
    // the creation level, so anything unlocked later has to be picked up here instead. Same
    // race-trait-spell-${trait.id}-${i} id shape as raceGrants() uses, so a spell already granted
    // (seeded at creation, or by an earlier level-up) is recognized and skipped rather than
    // duplicated. Legacy string[] traits (no structured grantedSpells) are filtered out.
    const traitsWithSpells = [...(raceInfo?.traits ?? []), ...(subraceInfo?.traits ?? [])].filter(
      (t): t is RaceTrait => typeof t !== "string" && "grantedSpells" in t,
    );
    const newlyUnlockedSpells: Dnd5eSheetData["spells"] = [];
    for (const trait of traitsWithSpells) {
      trait.grantedSpells.forEach((gs, i) => {
        if (!gs.minLevel || gs.minLevel > advanced.level) return;
        const id = `race-trait-spell-${trait.id}-${i}`;
        if (sheet.spells.some((s) => s.id === id)) return;
        newlyUnlockedSpells.push({ id, srdId: gs.srdId, name: gs.name, level: gs.castAtLevel ?? gs.level, prepared: false, atWill: gs.atWill });
      });
    }

    const subclassRecord = customSubclasses.find((s) => s.name.toLowerCase() === subclassName.trim().toLowerCase());
    const subclassSpells = subclassRecord ? (subclassRecord.data as CustomSubclassData).spells : [];
    setSheet((prev) => {
      // Features, granted spells and proficiency lines all go through the same merge
      // chooseSubclass() uses, so the two paths can't drift apart. Multiclass proficiency
      // lines are already on advanced.proficienciesText. "list" spells are not granted here.
      const merged = mergeGrants(
        { ...prev, proficienciesText: advanced.proficienciesText },
        grantedFeatures,
        subclassSpellsUpTo(subclassSpells, nextClassLevel, "granted"),
        nextClassLevel,
      );
      return {
        ...prev,
        class: advanced.className,
        subclass: advanced.subclass,
        level: advanced.level,
        classes: advanced.classes,
        hitDice: advanced.hitDice,
        hitDicePools: advanced.hitDicePools,
        hitDiceTotal: advanced.hitDiceTotal,
        hitDiceAvailable: advanced.hitDiceAvailable,
        spellSlots: advanced.spellSlots,
        ...merged,
        spells: [...merged.spells, ...newlyUnlockedSpells],
      };
    });

    const offersAsi = featureNames.some((f) => f.toLowerCase().includes("ability score improvement"));
    const steps = [
      { id: "class", label: className },
      { id: "hp", label: "Hit points" },
    ];
    if (offersAsi) steps.push({ id: "asi", label: "Ability scores" });
    if (levelingWizard) steps.push({ id: "spells", label: "Spellbook" });
    if (invocationUnlocked) steps.push({ id: "invocation", label: "Invocation" });
    if (pactBoonUnlocked) steps.push({ id: "pact", label: "Pact boon" });
    steps.push({ id: "done", label: "What changed" });
    setLevelUpDie(die);
    setLevelUpChecklist(steps);
    setLevelUpClassPending(false);
    setLevelUpPending(true);
    setAsiPending(offersAsi);
    setAsiMode("single");
    setInvocationLevelUpPending(invocationUnlocked);
    setPactBoonLevelUpPending(pactBoonUnlocked);
    setWizardSpellbookPending(levelingWizard);
  }

  /** Writes a sheet and, when the HP formula moved (Constitution, Tough, and the like), keeps the
   * stored max and current HP in step with it. Level-up uses this so an ASI isn't a separate
   * "recalculate" the player has to notice. */
  function commitSheet(next: Dnd5eSheetData) {
    const oldStored = hpMax !== "" ? Number(hpMax) : computeHpMax(sheet);
    const newMax = computeHpMax(next);
    setSheet(next);
    if (Number.isFinite(oldStored) && newMax !== oldStored) {
      setHpMax(String(newMax));
      if (hpCurrent !== "") {
        const current = Number(hpCurrent);
        if (Number.isFinite(current)) setHpCurrent(String(current + (newMax - oldStored)));
      }
    }
  }

  function applyAsi() {
    if (asiMode === "feat") {
      // "Take a feat" -- open the feat picker; the chosen feat's bonuses apply automatically.
      setFeatPickerContext("asi");
      setAsiPending(false);
      return;
    }
    const abilities = { ...sheet.abilities };
    if (asiMode === "single") {
      abilities[asiChoiceA] = Math.min(20, abilities[asiChoiceA] + 2);
    } else {
      abilities[asiChoiceA] = Math.min(20, abilities[asiChoiceA] + 1);
      abilities[asiChoiceB] = Math.min(20, abilities[asiChoiceB] + 1);
    }
    commitSheet({ ...sheet, abilities });
    setAsiPending(false);
  }

  function addFeat(feat: Dnd5eSheetData["feats"][number], grantedSpells: GrantedSpell[] = []) {
    const spells: Dnd5eSheetData["spells"] = grantedSpells.map((gs, i) => ({
      id: `feat-spell-${feat.id}-${i}`,
      srdId: gs.srdId,
      name: gs.name,
      level: gs.level,
      prepared: false,
      atWill: gs.atWill ?? false,
    }));
    commitSheet({ ...sheet, feats: [...sheet.feats, feat], spells: [...sheet.spells, ...spells] });
    setFeatPickerContext(null);
  }

  // Removing a feat also drops any spells it granted (tagged with the feat's id), mirroring
  // removeFeature's cleanup for invocation-granted spells.
  function removeFeat(feat: Dnd5eSheetData["feats"][number]) {
    setSheet((prev) => ({
      ...prev,
      feats: prev.feats.filter((f) => f.id !== feat.id),
      spells: prev.spells.filter((s) => !s.id.startsWith(`feat-spell-${feat.id}-`)),
    }));
  }

  function addInvocation(inv: SrdInvocation) {
    const featureId = `invocation-${crypto.randomUUID()}`;
    const grants = inv.grants;
    const feature: Dnd5eSheetData["features"][number] = {
      id: featureId,
      name: `${INVOCATION_PREFIX}${inv.name}`,
      description: inv.description,
      abilityBonuses: grants?.abilityBonuses ?? {},
      acBonus: grants?.acBonus ?? 0,
      attackBonus: grants?.attackBonus ?? 0,
      damageBonus: grants?.damageBonus ?? 0,
      spellDCBonus: grants?.spellDCBonus ?? 0,
      spellAttackBonus: grants?.spellAttackBonus ?? 0,
      saveBonus: grants?.saveBonus ?? 0,
      initiativeBonus: 0,
      skillProficiencies: grants?.skillProficiencies ?? [],
      hpBonusPerLevel: 0,
      speedBonus: 0,
      savingThrowProficiencies: [],
      grantsCompanion: false,
      naturalArmorAllowsLightArmor: false,
      companionKind: "monster",
    };
    const grantedSpells: Dnd5eSheetData["spells"] = (grants?.grantedSpells ?? []).map((gs, i) => ({
      id: `invocation-spell-${featureId}-${i}`,
      srdId: gs.srdId,
      name: gs.name,
      level: gs.level,
      prepared: false,
      atWill: gs.atWill ?? false,
    }));
    setSheet((prev) => ({ ...prev, features: [...prev.features, feature], spells: [...prev.spells, ...grantedSpells] }));
    setInvocationPickerOpen(false);
    setInvocationLevelUpPending(false);
  }

  // Removing an invocation's feature entry also drops any spells it granted (tagged with the
  // feature's id) -- skill-proficiency grants need no such cleanup since they're aggregated live
  // from the still-present features[] array (effectSkillProficiencies), not copied anywhere.
  function removeFeature(feature: Dnd5eSheetData["features"][number]) {
    setSheet((prev) => ({
      ...prev,
      features: prev.features.filter((f) => f.id !== feature.id),
      spells: prev.spells.filter((s) => !s.id.startsWith(`invocation-spell-${feature.id}-`)),
    }));
  }

  function addArcanumTier(spellLevel: 6 | 7 | 8 | 9) {
    setSheet((prev) => ({
      ...prev,
      mysticArcanum: [...prev.mysticArcanum, { spellLevel, spellName: "", used: false }],
    }));
  }

  function updateArcanum(index: number, patch: Partial<Dnd5eSheetData["mysticArcanum"][number]>) {
    setSheet((prev) => ({
      ...prev,
      mysticArcanum: prev.mysticArcanum.map((a, i) => (i === index ? { ...a, ...patch } : a)),
    }));
  }

  // Switching Pact Boon away from Blade/Tome cleans up whatever that boon granted -- the pact
  // weapon attack row and/or the Book of Shadows cantrips -- so choosing a different boon doesn't
  // leave orphaned content behind (mirrors removeFeat/removeFeature's granted-spell cleanup).
  function changePactBoon(boon: Dnd5eSheetData["pactBoon"]) {
    const losesPactWeapon = boon !== "blade" && sheet.attacks.some((a) => a.id === PACT_WEAPON_ATTACK_ID);
    const losesTomeCantrips = boon !== "tome" && sheet.spells.some((s) => s.id.startsWith(TOME_CANTRIP_PREFIX));
    if (losesPactWeapon || losesTomeCantrips) {
      const what = [losesPactWeapon && "your pact weapon", losesTomeCantrips && "your Book of Shadows cantrips"]
        .filter(Boolean)
        .join(" and ");
      if (!confirm(`Changing your Pact Boon will permanently remove ${what}. Continue?`)) return;
    }
    setSheet((prev) => ({
      ...prev,
      pactBoon: boon,
      attacks: boon === "blade" ? prev.attacks : prev.attacks.filter((a) => a.id !== PACT_WEAPON_ATTACK_ID),
      spells: boon === "tome" ? prev.spells : prev.spells.filter((s) => !s.id.startsWith(TOME_CANTRIP_PREFIX)),
    }));
    if (boon !== "") setPactBoonLevelUpPending(false);
  }

  // Pact of the Blade: seeds a single fixed-id Attacks row (ability/magic bonus/damage left for
  // the player to fill in, since the pact weapon can be any weapon they're proficient with).
  function createPactWeapon() {
    setSheet((prev) => ({
      ...prev,
      attacks: [
        ...prev.attacks,
        { id: PACT_WEAPON_ATTACK_ID, name: "Pact Weapon", ability: "str", magicBonus: 0, damageDice: "", damageType: "" },
      ],
    }));
  }

  function removeTomeCantrip(id: string) {
    setSheet((prev) => ({ ...prev, spells: prev.spells.filter((s) => s.id !== id) }));
  }

  async function resolveLevelUpHp(method: "roll" | "average") {
    setLevelUpBusy(true);
    try {
      let diceGain: number;
      let breakdown: string;
      if (method === "average") {
        diceGain = Math.floor(levelUpHitDie / 2) + 1;
        breakdown = `average (${diceGain})`;
      } else {
        const roll = await diceRoll(character.campaignId, `1d${levelUpHitDie}`, `Level ${sheet.level} hit die`);
        diceGain = Math.max(1, roll.total);
        breakdown = roll.breakdown;
      }
      // Max HP = sum of die-only rolls (CON excluded) + level x current CON mod, recomputed
      // fresh here so a CON change retroactively corrects every level already gained.
      const newHistory = [...sheet.hpDiceHistory, diceGain];
      const oldMax = hpMax !== "" ? Number(hpMax) : computeHpMax(sheet);
      const newMax = computeHpMax({ ...sheet, hpDiceHistory: newHistory });
      const delta = newMax - oldMax;
      setSheet((prev) => ({ ...prev, hpDiceHistory: newHistory }));
      setHpMax(String(newMax));
      if (hpCurrent !== "") setHpCurrent(String(Number(hpCurrent) + delta));
      setLevelUpHpDetail({ method, dice: diceGain, breakdown });
      setLevelUpPending(false);
      setLevelUpError(null);
    } catch (err) {
      setLevelUpError(err instanceof Error ? err.message : "HP roll failed");
    } finally {
      setLevelUpBusy(false);
    }
  }

  /** Clears what's being concentrated on, and any effect that was riding on it. */
  function breakConcentration(reason: string) {
    const name = sheet.concentratingOn?.spellName;
    setSheet((prev) => ({
      ...prev,
      concentratingOn: null,
      activeEffects: prev.activeEffects.filter((e) => !e.endsWithConcentration),
    }));
    setConcentrationDamage("");
    setConcentrationMessage(name ? `${reason}: ${name} ends.` : reason);
  }

  /** Rolls the Constitution save to maintain concentration after taking damage: DC 10 or half the
   * damage, whichever is higher. Failing breaks concentration. `damageOverride` is passed by the
   * damage panel (#173) so the save uses the damage just applied without round-tripping through
   * the manual input; the manual button passes nothing and reads that input as before. */
  async function rollConcentrationSave(damageOverride?: number) {
    const damage = damageOverride ?? (Number(concentrationDamage) || 0);
    const dc = concentrationSaveDC(damage);
    const bonus = abilityModifier(effectiveAbilityScore(sheet, "con")) + (sheet.saveProficiencies.includes("con") ? pb : 0);
    const usingInspiration = sheet.inspiration && spendInspiration;
    const resolved = resolveD20Modifier(conditionSourceFromSheet(sheet), { kind: "save", ability: "con" }, rollMode, {
      inspiration: usingInspiration,
    });
    setConcentrationBusy(true);
    if (resolved.autoFail.length > 0) {
      setRollMode("normal");
      breakConcentration(resolved.tags.join(", "));
      setConcentrationBusy(false);
      return;
    }
    try {
      const roll = await diceRoll(
        character.campaignId,
        d20Formula(resolved.mode, bonus),
        withRollReason(`Concentration save (DC ${dc})`, resolved.tags),
      );
      setRollMode("normal");
      if (usingInspiration) spendInspirationToken();
      const why = resolved.tags.length > 0 ? ` (${resolved.tags.join(", ")})` : "";
      if (roll.total >= dc) {
        setConcentrationDamage("");
        setConcentrationMessage(`${roll.breakdown}${why} vs DC ${dc} — held.`);
      } else {
        breakConcentration(`${roll.breakdown}${why} vs DC ${dc} — failed`);
      }
    } catch (err) {
      setConcentrationMessage(err instanceof Error ? err.message : "Roll failed");
    } finally {
      setConcentrationBusy(false);
    }
  }

  /** Current/max HP as numbers for the damage panel. Max falls back to the computed value and
   * current to full, matching what the rest of the sheet does with a blank field. */
  function hpNumbers(): { current: number; max: number } {
    const storedMax = hpMax !== "" ? Number(hpMax) : computeHpMax(sheet);
    const adjusted = adjustHpMax(storedMax, sheet.exhaustionLevel);
    const storedCurrent = hpCurrent !== "" ? Number(hpCurrent) : storedMax;
    // Cap the working current at the halved maximum without writing the stored maximum down.
    // A later damage or heal persists the capped current; toggling exhaustion off does not.
    const current = adjusted.tag ? Math.min(storedCurrent, adjusted.max) : storedCurrent;
    return { current, max: adjusted.max };
  }

  /** Applies damage through applyDamage() (temp HP first, then 5e's death rules), then resolves
   * the concentration consequence: dropping to 0 or dying ends it outright (unconscious counts as
   * incapacitated), while surviving damage triggers the usual DC 10-or-half CON save. */
  async function takeDamage() {
    const amount = Number(hpAmount) || 0;
    if (amount <= 0) return;
    const { current, max } = hpNumbers();
    const r = applyDamage({ hpCurrent: current, hpMax: max, tempHp: sheet.tempHp, damage: amount, isCrit: hpWasCrit });

    setHpCurrent(String(r.hpCurrent));
    setSheet((prev) => ({
      ...prev,
      tempHp: r.tempHp,
      // Instant death is recorded as a full set of failures so the existing "Character has died"
      // block below the death saves picks it up, rather than inventing a second death state.
      deathSaveFailures: r.died ? 3 : Math.min(3, prev.deathSaveFailures + r.deathSaveFailures),
    }));

    const parts: string[] = [];
    if (r.tempAbsorbed > 0) parts.push(`${r.tempAbsorbed} absorbed by temp HP`);
    parts.push(`${-r.hpDelta} HP lost`);
    if (r.died) parts.push("massive damage — instant death");
    else if (r.droppedToZero) parts.push("dropped to 0 — unconscious");
    else if (r.deathSaveFailures > 0) parts.push(`${r.deathSaveFailures} death save failure${r.deathSaveFailures > 1 ? "s" : ""}`);
    setHpMessage(`Took ${amount}: ${parts.join(", ")}.`);
    setHpAmount("");
    setHpWasCrit(false);

    if (!sheet.concentratingOn) return;
    if (r.died || r.droppedToZero) {
      breakConcentration(r.died ? "Died" : "Knocked unconscious");
    } else if (r.hpDelta < 0) {
      await rollConcentrationSave(-r.hpDelta);
    }
  }

  /** Applies healing through applyHealing() (capped at max, never restores temp HP), clearing
   * death saves when it brings someone back from 0. Shared by the manual HP-panel heal button
   * and a spell's "Apply to self" button (#182) -- both just need a number in, a status message
   * out; only where the amount comes from differs. */
  function applyHealAmount(amount: number): string {
    const { current, max } = hpNumbers();
    const r = applyHealing({ hpCurrent: current, hpMax: max, tempHp: sheet.tempHp, healing: amount });

    setHpCurrent(String(r.hpCurrent));
    if (r.revived) {
      setSheet((prev) => ({ ...prev, deathSaveSuccesses: 0, deathSaveFailures: 0 }));
      setDeathSaveMessage(null);
    }
    return `Healed ${r.hpDelta}${r.hpDelta < amount ? ` (${amount} rolled, capped at max)` : ""}.${r.revived ? " Back up from 0 — death saves reset." : ""}`;
  }

  function heal() {
    const amount = Number(hpAmount) || 0;
    if (amount <= 0) return;
    setHpMessage(applyHealAmount(amount));
    setHpAmount("");
  }

  function longRest() {
    const nextExhaustion = Math.max(0, sheet.exhaustionLevel - 1);
    const ended = formatDurationEnded([
      ...sheet.activeEffects.map((effect) => effect.name),
      ...(sheet.concentratingOn ? [sheet.concentratingOn.spellName] : []),
    ]);
    setSheet((prev) => {
      const bonusDice = Math.max(1, Math.floor(prev.hitDiceTotal / 2));
      const pools = prev.hitDicePools.length > 0 ? recoverHitDicePools(prev.hitDicePools, bonusDice) : prev.hitDicePools;
      const available = pools.length > 0 ? pools.reduce((sum, pool) => sum + pool.available, 0) : Math.min(prev.hitDiceTotal, prev.hitDiceAvailable + bonusDice);
      return {
        ...prev,
        spellSlots: prev.spellSlots.map((s) => ({ ...s, available: s.total })),
        exhaustionLevel: Math.max(0, prev.exhaustionLevel - 1),
        hitDicePools: pools,
        hitDiceAvailable: available,
        wildShape: { ...prev.wildShape, usesAvailable: 2 },
        mysticArcanum: prev.mysticArcanum.map((a) => ({ ...a, used: false })),
        // Every martial resource (Rage, Action Surge, Indomitable, Ki) recovers on a long rest --
        // except an item's charges when its chargeRecharge is "none" (#182, Necklace of
        // Fireballs-style beads consumed permanently). Those keys are the only ones preserved;
        // everything else in martialUsed is wiped the same as before this existed.
        martialUsed: Object.fromEntries(
          Object.entries(prev.martialUsed).filter(([key]) =>
            prev.items.some((it) => it.maxCharges > 0 && it.chargeRecharge === "none" && key === `item-charges-${it.id}`),
          ),
        ),
        // Nothing survives a long rest -- you can't sustain a spell (or its buff) while resting.
        concentratingOn: null,
        activeEffects: [],
        // "Temporary hit points last until they're depleted or you finish a long rest" (PHB 198).
        tempHp: 0,
      };
    });
    if (hpMax !== "") setHpCurrent(String(adjustHpMax(Number(hpMax), nextExhaustion).max));
    setRestMessage(
      `Long rest: HP and spell slots restored, exhaustion -1, hit dice recovered.${
        martialPools.length > 0 ? " Martial resources restored." : ""
      }${ended ? ` ${ended}` : ""}`,
    );
    if (ended) setDurationNotice(ended);
    if (casterType === "prepared") setPrepareSpellsOpen(true);
  }

  async function shortRest() {
    const groups = effectiveHitDicePools(sheet);
    const sides = groups.length > 1 ? restDieSides ?? groups.find((pool) => pool.available > 0)?.sides ?? groups[0]?.sides ?? hitDie : groups[0]?.sides ?? hitDie;
    const poolAvailable = groups.find((pool) => pool.sides === sides)?.available ?? sheet.hitDiceAvailable;
    const n = Math.min(restDiceCount, poolAvailable);
    if (n < 1) return;
    setRestBusy(true);
    setError(null);
    try {
      const bonusTotal = conMod * n;
      const formula = bonusTotal === 0 ? `${n}d${sides}` : `${n}d${sides}${bonusTotal > 0 ? "+" : ""}${bonusTotal}`;
      const roll = await diceRoll(character.campaignId, formula, "Short rest healing");
      const healed = Math.max(0, roll.total);

      const hasPactSlots = sheet.spellSlots.some((slot) => slot.pool === "pact");
      const restoreAllSlots = !hasPactSlots && casterTypeForClass(sheet.class) === "pact" && characterClasses(sheet).length <= 1;
      const shortRestKeys = new Set(martialResetKeys(martialPools, "short"));
      const rested = clearRestDurations(sheet.activeEffects, sheet.concentratingOn, "short");
      const ended = formatDurationEnded(rested.expired);
      setSheet((prev) => {
        const usePools = prev.hitDicePools.length > 0 || characterClasses(prev).length > 1;
        const pools = usePools ? spendHitDice(prev.hitDicePools.length > 0 ? prev.hitDicePools : effectiveHitDicePools(prev), sides, n) : prev.hitDicePools;
        const cleared = clearRestDurations(prev.activeEffects, prev.concentratingOn, "short");
        return {
        ...prev,
        hitDicePools: pools,
        hitDiceAvailable: usePools ? pools.reduce((sum, pool) => sum + pool.available, 0) : Math.max(0, prev.hitDiceAvailable - n),
        spellSlots: hasPactSlots
          ? prev.spellSlots.map((slot) => (slot.pool === "pact" ? { ...slot, available: slot.total } : slot))
          : restoreAllSlots
            ? prev.spellSlots.map((slot) => ({ ...slot, available: slot.total }))
            : prev.spellSlots,
        wildShape: { ...prev.wildShape, usesAvailable: 2 },
        martialUsed: Object.fromEntries(
          Object.entries(prev.martialUsed).filter(([key]) => !shortRestKeys.has(key as MartialResourceKey)),
        ),
        activeEffects: cleared.effects,
        concentratingOn: cleared.concentration,
      };
      });
      setHpCurrent((prevHp) => {
        const cur = prevHp === "" ? 0 : Number(prevHp);
        const max = hpMax === "" ? null : adjustHpMax(Number(hpMax), sheet.exhaustionLevel).max;
        const newHp = max !== null ? Math.min(max, cur + healed) : cur + healed;
        return String(newHp);
      });
      setRestMessage(
        `Short rest: spent ${n}d${sides}, healed ${healed} HP (${roll.breakdown}).${
          hasPactSlots || restoreAllSlots ? " Pact Magic slots restored." : ""
        }${shortRestKeys.size > 0 ? " Martial resources restored." : ""}${ended ? ` ${ended}` : ""}`,
      );
      if (ended) setDurationNotice(ended);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Rest failed");
    } finally {
      setRestBusy(false);
    }
  }

  // Refs mirror the latest values every render so a save triggered by the debounce timer (or a
  // follow-up save queued while one is in flight) always sends the current state, never a stale
  // snapshot captured when the timer was scheduled.
  const sheetRef = useRef(sheet);
  sheetRef.current = sheet;

  useEncounterRoundAdvance(
    character.campaignId,
    (rounds) => {
      const current = sheetRef.current;
      const result = advanceEffectDurations(current.activeEffects, current.concentratingOn, rounds);
      if (!result.changed) return;
      const next = { ...current, activeEffects: result.effects, concentratingOn: result.concentration };
      sheetRef.current = next;
      setSheet(next);
      if (result.expired.length > 0) setDurationNotice(formatDurationEnded(result.expired));
    },
    isOwner && !readOnly,
  );
  const nameRef = useRef(name);
  nameRef.current = name;
  const hpCurrentRef = useRef(hpCurrent);
  hpCurrentRef.current = hpCurrent;
  const hpMaxRef = useRef(hpMax);
  hpMaxRef.current = hpMax;

  const saveInFlightRef = useRef(false);
  const pendingSaveRef = useRef(false);
  const pendingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(false);

  const updatedAtRef = useRef(character.updatedAt);
  updatedAtRef.current = character.updatedAt;

  function currentDraft(): CharacterDraft {
    return normalizeDndDraft({
      name: nameRef.current,
      hpCurrent: hpCurrentRef.current === "" ? null : Number(hpCurrentRef.current),
      hpMax: hpMaxRef.current === "" ? null : Number(hpMaxRef.current),
      notes: notesRef.current,
      backstory: backstoryRef.current,
      sheetData: sheetRef.current,
    });
  }

  function applyDndDraft(draft: CharacterDraft) {
    const parsed = dnd5eSheetSchema.parse(draft.sheetData ?? {});
    notesRef.current = draft.notes;
    backstoryRef.current = draft.backstory;
    sheetRef.current = parsed;
    nameRef.current = draft.name;
    hpCurrentRef.current = draft.hpCurrent == null ? "" : String(draft.hpCurrent);
    hpMaxRef.current = draft.hpMax == null ? "" : String(draft.hpMax);
    setName(draft.name);
    setHpCurrent(hpCurrentRef.current);
    setHpMax(hpMaxRef.current);
    setSheet(parsed);
    setResistancesText(parsed.damageResistances.join(", "));
  }

  const conflict = useCharacterConflict({
    character,
    readOnly,
    normalize: normalizeDndDraft,
    getLocalDraft: currentDraft,
    applyDraft: applyDndDraft,
    onSaved,
    initialConflict: bootRef.current?.pending ?? null,
  });

  function sheetIsDirty() {
    return !draftsEqual(currentDraft(), normalizeDndDraft(characterToDraft(character)));
  }

  async function persist() {
    if (conflict.isBlocking()) return;
    if (saveInFlightRef.current) {
      pendingSaveRef.current = true;
      return;
    }
    saveInFlightRef.current = true;
    setAutosaveStatus("saving");
    setAutosaveError(null);
    try {
      const updated = await conflict.saveFields({
        name: nameRef.current,
        hpCurrent: hpCurrentRef.current === "" ? null : Number(hpCurrentRef.current),
        hpMax: hpMaxRef.current === "" ? null : Number(hpMaxRef.current),
        sheetData: sheetRef.current,
        expectedUpdatedAt: updatedAtRef.current,
      });
      if (!updated) {
        pendingSaveRef.current = false;
        setAutosaveError("This character was edited elsewhere");
        setAutosaveStatus("error");
        return;
      }
      updatedAtRef.current = updated.updatedAt;
      onSaved(updated);
      setAutosaveStatus("saved");
    } catch (err) {
      setAutosaveError(err instanceof Error ? err.message : "Save failed");
      setAutosaveStatus("error");
    } finally {
      saveInFlightRef.current = false;
      if (pendingSaveRef.current && !conflict.isBlocking()) {
        pendingSaveRef.current = false;
        void persist();
      }
    }
  }

  // A backstory or portrait save moves `character` without an edit. Re-pin notes and the stash
  // base to that revision so the next reload doesn't treat the player's own save as a conflict.
  useEffect(() => {
    if (readOnly || conflict.isBlocking()) return;
    notesRef.current = character.notes?.trim() ? character.notes : null;
    backstoryRef.current = character.backstory?.trim() ? character.backstory : null;
    conflict.remember();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [character, readOnly]);

  // Debounced auto-save. A conflict pauses the PATCH until the player chooses; the draft is
  // stashed locally first so a reload still has it. The first mount persists only when a stash
  // restored edits the server doesn't have yet.
  useEffect(() => {
    if (readOnly) return;
    conflict.remember();
    const dirty = sheetIsDirty();
    if (!mountedRef.current) {
      mountedRef.current = true;
      if (dirty && !conflict.isBlocking()) void persist();
      return;
    }
    if (conflict.isBlocking() || !dirty) {
      if (!dirty && !conflict.isBlocking()) {
        setAutosaveStatus((status) => (status === "pending" || status === "error" ? "saved" : status));
      }
      return;
    }
    setAutosaveStatus("pending");
    const t = setTimeout(() => {
      pendingTimeoutRef.current = null;
      void persist();
    }, 1000);
    pendingTimeoutRef.current = t;
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheet, name, hpCurrent, hpMax, readOnly]);

  // Flush a still-pending debounced save on unmount (e.g. navigating away right after a cast
  // spent a slot) so it isn't silently lost. Empty deps -- this cleanup only runs on true unmount.
  useEffect(() => {
    return () => {
      if (pendingTimeoutRef.current) {
        clearTimeout(pendingTimeoutRef.current);
        pendingTimeoutRef.current = null;
        persist();
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function setStatus(status: Dnd5eSheetData["status"]) {
    setSheet((prev) => ({ ...prev, status, statusChangedAt: new Date().toISOString() }));
  }

  async function reactivate() {
    setStatusBusy(true);
    setError(null);
    const next = { ...sheetRef.current, status: "active" as const, statusChangedAt: null };
    sheetRef.current = next;
    setSheet(next);
    try {
      const updated = await conflict.saveFields({
        sheetData: next,
        expectedUpdatedAt: updatedAtRef.current,
      });
      if (!updated) {
        setError("This character was edited elsewhere — choose which version to keep.");
        return;
      }
      updatedAtRef.current = updated.updatedAt;
      onSaved(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Reactivate failed");
    } finally {
      setStatusBusy(false);
    }
  }

  useEffect(() => {
    if (readOnly) return;
    charactersApi.getShareToken(character.id).then(setShareToken).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [character.id, readOnly]);

  async function createShareLink() {
    setShareBusy(true);
    setError(null);
    try {
      setShareToken(await charactersApi.mintShareToken(character.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create share link");
    } finally {
      setShareBusy(false);
    }
  }

  async function revokeShareLink() {
    if (!confirm("Revoke this share link? Anyone using it will lose access immediately.")) return;
    setShareBusy(true);
    setError(null);
    try {
      await charactersApi.revokeShareToken(character.id);
      setShareToken(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to revoke share link");
    } finally {
      setShareBusy(false);
    }
  }

  function shareUrl(token: string) {
    return `${window.location.origin}/c/${token}`;
  }

  const playSheet = sheet.uiVariant !== "roll20";
  const conditionRoll = conditionSourceFromSheet(sheet);
  const speedAdjust = movementAdjustment(conditionRoll);
  const storedHpMax = hpMax !== "" ? Number(hpMax) : computeHpMax(sheet);
  const hpAdjust = adjustHpMax(Number.isFinite(storedHpMax) ? storedHpMax : 0, sheet.exhaustionLevel);
  const usingSheetInspiration = sheet.inspiration && spendInspiration;
  const tagsFor = (context: D20Context) =>
    resolveD20Modifier(conditionRoll, context, rollMode, { inspiration: usingSheetInspiration }).tags;
  function sheetRollMode(label: string) {
    return (
      <span style={{ display: "inline-flex", gap: "0.45rem", alignItems: "center", flexWrap: "wrap" }}>
        <RollModeSelect value={rollMode} onChange={setRollMode} label={label} />
        {sheet.inspiration && (
          <UseInspirationCheckbox checked={spendInspiration} onChange={setSpendInspiration} />
        )}
      </span>
    );
  }
  // Roll20 keeps the classic martial block on screen even off the Combat tab. The default
  // layout only mounts it while Combat is open, then pulls attacks or spells up under the
  // abilities so the things you roll stay above the editors.
  const showClassicCombat = playSheet ? view === "combat" : combatSub === "martial";
  const showAttacks = view === "combat" && combatSub === "martial";
  const showSpells = view === "combat" && combatSub === "magic";
  const hpRatio = (() => {
    const { current, max } = hpNumbers();
    if (max <= 0) return 0;
    return Math.max(0, Math.min(1, current / max));
  })();

  function progressionSnaps(s: Dnd5eSheetData) {
    const current = progressionFor(s);
    return {
      pools: current.pools.map((p) => ({ label: p.label, max: p.max, note: p.note })),
      lines: current.lines,
    };
  }

  const levelUpChoosing =
    levelUpClassPending || levelUpPending || asiPending || wizardSpellbookPending || invocationLevelUpPending || pactBoonLevelUpPending || featPickerContext === "asi";

  const levelUpSummary = (() => {
    if (!levelUpBefore) return null;
    const beforeSnaps = progressionSnaps(levelUpBefore);
    const afterSnaps = progressionSnaps(sheet);
    const beforeMax = levelUpHpBefore && levelUpHpBefore.max !== "" ? Number(levelUpHpBefore.max) : computeHpMax(levelUpBefore);
    const afterMax = hpMax !== "" ? Number(hpMax) : computeHpMax(sheet);
    return buildLevelUpSummary({
      before: levelUpBefore,
      after: sheet,
      hitDie: levelUpHitDie,
      hp: {
        beforeMax,
        afterMax,
        diceGain: levelUpHpDetail?.dice,
        method: levelUpHpDetail?.method,
        breakdown: levelUpHpDetail?.breakdown,
      },
      resources: { before: beforeSnaps.pools, after: afterSnaps.pools },
      martialLines: { before: beforeSnaps.lines, after: afterSnaps.lines },
      pending: {
        classChoice: levelUpClassPending,
        hp: levelUpPending,
        asi: asiPending,
        wizardSpells: wizardSpellbookPending,
        invocation: invocationLevelUpPending,
        pactBoon: pactBoonLevelUpPending,
        feat: featPickerContext === "asi",
      },
    });
  })();

  const levelUpSteps = levelUpChecklist.map((step) => {
    const pendingById: Record<string, boolean> = {
      class: levelUpClassPending,
      hp: levelUpPending,
      asi: asiPending || featPickerContext === "asi",
      spells: wizardSpellbookPending,
      invocation: invocationLevelUpPending,
      pact: pactBoonLevelUpPending,
    };
    const status = step.id === "done" ? (levelUpChoosing ? "upcoming" : "current") : pendingById[step.id] ? "current" : "done";
    return { ...step, status } as const;
  });

  const levelUpAverageGain = (() => {
    if (!levelUpPending) return null;
    const averageDie = Math.floor(levelUpHitDie / 2) + 1;
    const base = hpMax !== "" ? Number(hpMax) : computeHpMax(sheet);
    const next = computeHpMax({ ...sheet, hpDiceHistory: [...sheet.hpDiceHistory, averageDie] });
    return Number.isFinite(base) ? next - base : null;
  })();

  function dismissLevelUp() {
    if (levelUpClassPending) {
      finishLevelUp();
      return;
    }
    setLevelUpOpen(false);
    setLevelUpFanfare(false);
  }

  function finishLevelUp() {
    setLevelUpOpen(false);
    setLevelUpFanfare(false);
    setLevelUpBefore(null);
    setLevelUpHpBefore(null);
    setLevelUpHpDetail(null);
    setLevelUpChecklist([]);
    setLevelUpError(null);
    setLevelUpClassPending(false);
    setLevelUpDie(null);
    setNewClassName("");
  }

  if (presentation === "simplified") {
    const play: Dnd5eSimplifiedPlay = {
      character,
      onSaved,
      sheet,
      setSheet,
      set,
      readOnly,
      isOwner,
      name,
      setName,
      hpCurrent,
      setHpCurrent,
      hpMax,
      setHpMax,
      hpAmount,
      setHpAmount,
      hpWasCrit,
      setHpWasCrit,
      hpMessage,
      setHpMessage,
      hpNumbers,
      storedHpMax,
      takeDamage,
      heal,
      applyHealAmount,
      rollMode,
      setRollMode,
      spendInspiration,
      setSpendInspiration,
      rollResults,
      rollCheck,
      setInspirationGranted,
      spendInspirationToken,
      setAbility,
      toggleSaveProf,
      toggleSkillProf,
      toggleCondition,
      deathSaveBusy,
      deathSaveMessage,
      rollDeathSave,
      setStatus,
      reactivate,
      statusBusy,
      concentrationDamage,
      setConcentrationDamage,
      concentrationMessage,
      concentrationBusy,
      durationNotice,
      setDurationNotice,
      breakConcentration,
      rollConcentrationSave: () => void rollConcentrationSave(),
      restDiceCount,
      setRestDiceCount,
      restDieSides,
      setRestDieSides,
      restBusy,
      restMessage,
      shortRest: () => void shortRest(),
      longRest,
      hitDiceGroups,
      hitDiceLabel,
      martialPools,
      martialLines,
      useMartialResource,
      resetMartialResource,
      chargeSpendAmounts,
      setChargeSpend: (itemId, value) => setChargeSpendAmounts((prev) => ({ ...prev, [itemId]: value })),
      totalExtraCritDice,
      suggestedCritThreshold: suggestedCritThresholdForSheet,
      resistancesText,
      setResistancesText,
      classList,
      casterType,
      slotsExpected,
      pactExpected,
      knownExpected,
      cantripsExpected,
      customSpells,
      customItems,
      customFeats,
      customClasses,
      customRaces,
      customSubraces,
      customSubclasses,
      subclassExtraSpellIds,
      isWizardCaster,
      isDruid,
      isWarlock,
      warlockLevel,
      showFamiliar,
      showCompanion,
      isChainPact,
      hasChainMasterVoice,
      hasThirstingBlade,
      hasLifedrinker,
      hasBookOfAncientSecrets,
      knownInvocationNames,
      chooseSubclass,
      changePactBoon,
      createPactWeapon,
      addArcanumTier,
      updateArcanum,
      addInvocation,
      removeFeat,
      openSpellPicker: () => setPickerOpen(true),
      openFeatPicker: () => setFeatPickerContext("standalone"),
      openInvocationPicker: () => setInvocationPickerOpen(true),
      levelUp,
      levelUpBefore,
      levelUpOpen,
      setLevelUpOpen,
      levelUpChoosing,
      levelUpSummary,
      levelUpSteps,
      levelUpFanfare,
      levelUpError,
      levelUpBusy,
      levelUpHitDie,
      levelUpAverageGain,
      levelUpClassPending,
      levelUpPending,
      dismissLevelUp,
      finishLevelUp,
      commitClassLevel,
      resolveLevelUpHp,
      newClassName,
      setNewClassName,
      asiPending,
      asiMode,
      setAsiMode,
      asiChoiceA,
      setAsiChoiceA,
      asiChoiceB,
      setAsiChoiceB,
      applyAsi,
      wizardSpellbookPending,
      wizardLevel,
      openWizardSpellbook: () => setWizardSpellbookPickerOpen(true),
      invocationLevelUpPending,
      openLevelUpInvocation: () => setInvocationPickerOpen(true),
      pactBoonLevelUpPending,
      featPickerContext,
      accent: sheetUi.accent,
      autosaveStatus,
      autosaveError,
      saveBlocked: conflict.blocking,
      retrySave: () => void persist(),
      error,
      shareToken,
      shareBusy,
      createShareLink: () => void createShareLink(),
      revokeShareLink: () => void revokeShareLink(),
      shareUrl,
    };
    const invocationIds = new Set(SRD_INVOCATIONS.filter((inv) => knownInvocationNames.has(inv.name)).map((inv) => inv.id));
    return (
      <>
        <SimplifiedDnd5eSheet play={play} />
        {wizardSpellbookPickerOpen && (
          <WizardSpellbookPicker
            title={wizardLevel <= 1 ? "Choose 6 spells for your spellbook" : "Choose 2 new spells for your spellbook"}
            requiredCount={wizardLevel <= 1 ? 6 : 2}
            maxLevel={maxPreparableSpellLevel("Wizard", Math.max(1, wizardLevel))}
            excludeIds={sheet.spells.map((s) => s.srdId).filter((id): id is string => id !== undefined)}
            onConfirm={(spells) => {
              setSheet((prev) => ({
                ...prev,
                spells: [
                  ...prev.spells,
                  ...spells.map((s, i) => ({
                    id: `spell-${crypto.randomUUID()}-${i}`,
                    srdId: s.id,
                    name: s.name,
                    level: s.level,
                    prepared: false,
                    atWill: false,
                  })),
                ],
              }));
              setWizardSpellbookPending(false);
              setWizardSpellbookPickerOpen(false);
            }}
            onClose={() => setWizardSpellbookPickerOpen(false)}
          />
        )}
        {prepareSpellsOpen && (
          <PrepareSpellsModal
            sheet={sheet}
            customSpells={customSpells}
            extraSpellIds={subclassExtraSpellIds}
            onConfirm={(spells) => {
              set("spells", spells);
              setPrepareSpellsOpen(false);
            }}
            onClose={() => setPrepareSpellsOpen(false)}
          />
        )}
        {featPickerContext !== null && (
          <FeatPickerModal sheet={sheet} customFeats={customFeats} onPick={addFeat} onClose={() => setFeatPickerContext(null)} />
        )}
        {pickerOpen && (
          <SpellPickerModal
            characterClass={sheet.class}
            characterLevel={sheet.level}
            classLevels={classList.map((entry) => ({ name: entry.name, level: entry.level }))}
            currentSpells={sheet.spells.filter((s) => !s.id.startsWith(TOME_CANTRIP_PREFIX))}
            customSpells={customSpells}
            extraSpellIds={subclassExtraSpellIds}
            onToggle={(spell, adding) => {
              if (adding) {
                set("spells", [
                  ...sheet.spells,
                  { id: `spell-${crypto.randomUUID()}`, srdId: spell.id, name: spell.name, level: spell.level, prepared: false, atWill: false },
                ]);
              } else {
                set("spells", sheet.spells.filter((s) => s.id.startsWith(TOME_CANTRIP_PREFIX) || s.srdId !== spell.id));
              }
            }}
            onClose={() => setPickerOpen(false)}
          />
        )}
        {invocationPickerOpen && (
          <InvocationPickerModal
            level={sheet.level}
            alreadyKnownIds={invocationIds}
            onPick={addInvocation}
            onClose={() => setInvocationPickerOpen(false)}
          />
        )}
        {conflict.dialog}
      </>
    );
  }

  return (
    <div
      className={`dnd-sheet${playSheet ? " dnd-sheet--play" : ""}${playSheet && view === "combat" ? " is-combat" : ""}`}
      style={
        {
          margin: "0 auto",
          display: "flex",
          flexDirection: "column",
          gap: "0.75rem",
          // #ui: per-class accent (shared CLASS_UI) -- overrides the theme's --accent for
          // everything inside the sheet only. Null for unknown/homebrew classes: those keep the
          // theme accent, which is the point of having themes.
          ...(sheetUi.accent ? { "--accent": sheetUi.accent } : {}),
        } as React.CSSProperties
      }
    >
      <fieldset disabled={readOnly} style={{ border: "none", margin: 0, padding: 0, display: "contents" }}>
      <div className="sheet-hero">
        <div className="plate">
          <CharacterPortrait characterName={name} size={80} characterId={character.id} canEdit={!readOnly} onSaved={onSaved} />
          <div className="plate__identity">
            <p className="plate__eyebrow">
              {[sheet.race || "—", `Level ${sheet.level}`].filter(Boolean).join(" · ")}
            </p>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={isOwner}
              title={isOwner ? "Only a DM or admin can rename a character after creation" : undefined}
              aria-label="Character name" className="plate__name"
              style={{ border: "none", background: "transparent", padding: "0.1rem 0", width: "100%" }}
            />
            <p className="plate__subtitle" data-testid="class-breakdown">
              {classList.length > 1
                ? formatClassBreakdown(classList)
                : [sheet.class || "—", sheet.subclass].filter(Boolean).join(" · ")}
            </p>
          </div>
          <div className="plate__stats">
            <InspirationToggle
              variant="stat"
              value={sheet.inspiration}
              disabled={readOnly}
              onChange={setInspirationGranted}
            />
            <div className="stat-cell">
              <span className="stat-cell__badge">{effectiveAC(sheet)}</span>
              <span className="stat-cell__label">AC</span>
            </div>
            <div className="stat-cell">
              <button type="button" aria-label="Roll initiative"
                className="stat-cell__value initiative-roll"
                title={tagsFor({ kind: "initiative" }).join(", ") || "Click to roll"}
                onClick={() => rollCheck("initiative", initiativeBonus(sheet), "Initiative", { kind: "initiative" })}
              >{formatModifier(initiativeBonus(sheet))}</button>
              <span className="stat-cell__label">Initiative</span>
              <RollTags tags={tagsFor({ kind: "initiative" })} />
              {rollResults["initiative"] && (
                <div style={{ marginTop: "0.2rem" }}>
                  <small style={{ color: "var(--text-muted)" }}>{rollResults["initiative"]}</small>
                </div>
              )}
            </div>
            <div className="stat-cell">
              <span className="stat-cell__value" title={speedAdjust.tags.join(", ") || undefined}>{effectiveSpeed(sheet)} ft.</span>
              <span className="stat-cell__label">Speed</span>
              <RollTags tags={speedAdjust.tags} />
            </div>
            <div className="stat-cell">
              <span className="stat-cell__value">{formatModifier(pb)}</span>
              <span className="stat-cell__label">Proficiency</span>
            </div>
            <div className="stat-cell">
              <span
                className="stat-cell__value"
                title={hpAdjust.tag ? `Stored maximum ${storedHpMax} is unchanged. ${hpAdjust.tag}` : undefined}
              >
                {hpNumbers().current}/{hpNumbers().max}
              </span>
              <span className="stat-cell__label">HP</span>
              {hpAdjust.tag && <RollTags tags={[hpAdjust.tag]} />}
            </div>
          </div>
        </div>
        <details className="sheet-details">
          <summary>
            <span className="sheet-details__label">Character details &amp; layout</span>
            <span className="sheet-details__glance">
              {[sheet.subrace, sheet.background, sheet.alignment]
                .filter(Boolean)
                .join(" · ") || "Class, race, background"}
            </span>
          </summary>
        <div className="sheet-meta">
        {!readOnly && (
          <label className="sheet-layout-pick">
            Layout
            <select value={sheet.uiVariant} onChange={(e) => setUiVariant(e.target.value as Dnd5eSheetData["uiVariant"])} style={{ width: "10rem" }}>
              <option value="auto">Auto — {SHEET_LAYOUTS[sheetUi.layout].label}</option>
              {SHEET_LAYOUT_IDS.map((l) => (
                <option key={l} value={l}>
                  {SHEET_LAYOUTS[l].label}
                </option>
              ))}
            </select>
          </label>
        )}

        {classList.length > 1 ? (
          <div className="class-breakdown" data-testid="class-breakdown-editor">
            {classList.map((entry) => {
              const options = [
                ...SRD_SUBCLASSES.filter((s) => s.parentClass.toLowerCase() === entry.name.trim().toLowerCase()).map((s) => ({
                  name: s.name,
                  pending: false,
                })),
                ...customSubclasses
                  .filter((s) => (s.data as CustomSubclassData).parentClass.trim().toLowerCase() === entry.name.trim().toLowerCase())
                  .map((s) => ({ name: s.name, pending: s.status === "pending" })),
              ];
              return (
                <label key={entry.name}>
                  {entry.name} {entry.level}
                  {options.length > 0 && (
                    <>
                      <br />
                      <select value={entry.subclass} onChange={(e) => chooseSubclass(entry.name, e.target.value)} aria-label={`${entry.name} subclass`}>
                        <option value="">(no subclass)</option>
                        {options.map((s) => (
                          <option key={s.name} value={s.name}>
                            {s.name}
                            {s.pending ? " (pending)" : ""}
                          </option>
                        ))}
                      </select>
                    </>
                  )}
                </label>
              );
            })}
            <label>
              Total level
              <br />
              <input type="number" readOnly value={sheet.level} style={numInput} aria-label="Total level" />
              {sheet.level < 20 && !levelUpBefore && (
                <button type="button" className="btn btn--primary" onClick={levelUp} style={{ marginLeft: "0.3rem" }}>
                  Level Up
                </button>
              )}
            </label>
          </div>
        ) : (<>
        <label>
          Class
          <br />
          <select
            value={classIsKnown ? sheet.class : "__other__"}
            onChange={(e) => set("class", e.target.value === "__other__" ? "" : e.target.value)}
            disabled={isOwner}
            title={isOwner ? "Only a DM or admin can change class after creation" : undefined}
          >
            {DND5E_CLASSES.map((c) => (
              <option key={c.name} value={c.name}>
                {c.name}
              </option>
            ))}
            {customClasses.length > 0 && (
              <optgroup label="Custom">
                {customClasses.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                    {c.status === "pending" ? " (pending)" : ""}
                  </option>
                ))}
              </optgroup>
            )}
            <option value="__other__">Other (homebrew)</option>
          </select>
          {!classIsKnown && (
            <input
              placeholder="Homebrew class name"
              value={sheet.class}
              onChange={(e) => set("class", e.target.value)}
              disabled={isOwner}
              style={{ marginLeft: "0.4rem" }}
            />
          )}
        </label>
        {subclassOptions.length > 0 && (
          <label>
            Subclass
            <br />
            <select value={sheet.subclass} onChange={(e) => chooseSubclass(sheet.class, e.target.value)}>
              <option value="">(none)</option>
              {subclassOptions.map((s) => (
                <option key={s.name} value={s.name}>
                  {s.name}
                  {s.pending ? " (pending)" : ""}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Level
          <br />
          <input
            type="number"
            min={1}
            max={20}
            value={sheet.level}
            onChange={(e) => set("level", Number(e.target.value) || 1)}
            style={numInput}
            disabled={levelUpBefore !== null}
          />
          {sheet.level < 20 && !levelUpBefore && (
            <button type="button" className="btn btn--primary" onClick={levelUp} style={{ marginLeft: "0.3rem" }}>
              Level Up
            </button>
          )}
        </label>
        </>)}
        <label>
          Race
          <br />
          <select
            value={raceIsKnown ? sheet.race : "__other__"}
            onChange={(e) => set("race", e.target.value === "__other__" ? "" : e.target.value)}
          >
            {SRD_RACES.map((r) => (
              <option key={r.id} value={r.name}>
                {r.name}
              </option>
            ))}
            {customRaces.length > 0 && (
              <optgroup label="Custom">
                {customRaces.map((r) => (
                  <option key={r.id} value={r.name}>
                    {r.name}
                    {r.status === "pending" ? " (pending)" : ""}
                  </option>
                ))}
              </optgroup>
            )}
            <option value="__other__">Other (homebrew)</option>
          </select>
          {!raceIsKnown && (
            <input
              placeholder="Homebrew race name"
              value={sheet.race}
              onChange={(e) => set("race", e.target.value)}
              style={{ marginLeft: "0.4rem" }}
            />
          )}
          {raceInfo && (
            <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: "0.2rem" }}>
              Speed {raceInfo.speed} · {raceInfo.size}
              {Object.keys(raceInfo.abilityBonuses).length > 0 && (
                <>
                  {" "}
                  ·{" "}
                  {Object.entries(raceInfo.abilityBonuses)
                    .map(([ability, bonus]) => `${ability.toUpperCase()} +${bonus}`)
                    .join(", ")}
                </>
              )}
              {raceInfo.traits.length > 0 && <> · {traitDisplayNames(raceInfo.traits).join(", ")}</>}
            </div>
          )}
        </label>
        {subraceOptions.length > 0 && (
          <label>
            Subrace
            <br />
            <select
              value={sheet.subrace}
              onChange={(e) => set("subrace", e.target.value)}
              disabled={isOwner}
              title={isOwner ? "Only a DM or admin can change subrace after creation" : undefined}
            >
              <option value="">(none)</option>
              {subraceOptions.map((s) => (
                <option key={s.name} value={s.name}>
                  {s.name}
                  {s.pending ? " (pending)" : ""}
                </option>
              ))}
            </select>
            {subraceInfo && subraceInfo.traits.length > 0 && (
              <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: "0.2rem" }}>
                {traitDisplayNames(subraceInfo.traits).join(", ")}
              </div>
            )}
          </label>
        )}
        <label>
          Background
          <br />
          <input
            value={sheet.background}
            onChange={(e) => set("background", e.target.value)}
            disabled={isOwner}
            title={isOwner ? "Only a DM or admin can change background after creation" : undefined}
          />
        </label>
        <label>
          Alignment
          <br />
          <select value={sheet.alignment} onChange={(e) => set("alignment", e.target.value)}>
            {!DND5E_ALIGNMENTS.includes(sheet.alignment as (typeof DND5E_ALIGNMENTS)[number]) && sheet.alignment && (
              <option value={sheet.alignment}>{sheet.alignment}</option>
            )}
            {DND5E_ALIGNMENTS.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </label>
        </div>
        </details>
      </div>
      </fieldset>
      <nav className="view-nav" aria-label="Character sections">
        {sheetLayout.tabOrder.map((id) => (
          <button key={id} type="button" aria-current={view === id ? "page" : undefined} className={view === id ? "is-selected" : ""} onClick={() => setView(id)}>
            {VIEW_TAB_LABELS[id]}
            {view === id && (
              <motion.span
                aria-hidden="true"
                className="view-marker"
                layoutId={reducedMotion ? undefined : "sheet-view"}
                transition={{ type: "spring", stiffness: 520, damping: 42 }}
              />
            )}
          </button>
        ))}
      </nav>

      {/* Status: always interactive even in read-only mode, so Reactivate can escape it */}
      {(view === "overview" || readOnly) && (<div className="sheet-management">
      <div style={box}>
        <h3>Status</h3>
        {sheet.status === "active" ? (
          <div style={{ display: "flex", gap: "0.5rem" }}>
            <button type="button" onClick={() => setStatus("dead")} disabled={readOnly}>
              Mark as Dead
            </button>
            <button type="button" onClick={() => setStatus("retired")} disabled={readOnly}>
              Retire
            </button>
          </div>
        ) : (
          <div style={{ display: "flex", gap: "0.75rem", alignItems: "center" }}>
            <span>
              {sheet.status === "dead" ? "💀 Died" : "🏳️ Retired"}
              {sheet.statusChangedAt ? ` — ${new Date(sheet.statusChangedAt).toLocaleDateString()}` : ""}
            </span>
            <button type="button" onClick={reactivate} disabled={statusBusy}>
              Reactivate
            </button>
          </div>
        )}
      </div>

      {!readOnly && (
        <div style={box}>
          <h3>Share</h3>
          {shareToken ? (
            <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
              <input readOnly value={shareUrl(shareToken)} style={{ flex: "1 1 300px" }} onFocus={(e) => e.target.select()} />
              <CopyLink key={shareUrl(shareToken)} url={shareUrl(shareToken)} />
              <button type="button" onClick={revokeShareLink} disabled={shareBusy}>
                Revoke
              </button>
            </div>
          ) : (
            <button type="button" onClick={createShareLink} disabled={shareBusy}>
              {shareBusy ? "Creating…" : "Create a read-only share link"}
            </button>
          )}
          <p style={{ fontSize: "0.8rem", color: "var(--text-muted)", margin: "0.4rem 0 0" }}>
            Anyone with this link can view (but never edit) this character without signing in.
          </p>
        </div>
      )}
      </div>)}

      <fieldset disabled={readOnly} style={{ border: "none", margin: 0, padding: 0, display: "contents" }}>
      {levelUpBefore && !levelUpOpen && (
        <div className="level-up-resume">
          <div>
            <strong>{levelUpChoosing ? `Level ${sheet.level} is waiting on you` : `Level ${sheet.level} is ready`}</strong>
            <p>
              {levelUpChoosing
                ? "The celebration is still open — hit points or a choice still needs you."
                : "Open it again to read everything this level changed."}
            </p>
          </div>
          <div className="level-up-resume__actions">
            <button type="button" className="btn btn--primary" onClick={() => setLevelUpOpen(true)}>
              {levelUpChoosing ? "Continue" : "See what changed"}
            </button>
            {!levelUpChoosing && (
              <button type="button" className="btn" onClick={finishLevelUp}>
                Dismiss
              </button>
            )}
          </div>
        </div>
      )}
      {levelUpOpen && levelUpSummary && (
        <LevelUpCelebration
          summary={levelUpSummary}
          characterName={name}
          accent={sheetUi.accent}
          fanfare={levelUpFanfare}
          steps={levelUpSteps}
          error={levelUpError}
          onDismiss={dismissLevelUp}
          onFinish={finishLevelUp}
        >
          {levelUpClassPending && (
            <div className="level-up-choice" data-testid="level-up-class-choice">
              <h4>Which class gains this level?</h4>
              <p>
                Total level {sheet.level} → {sheet.level + 1}. Proficiency bonus uses that total. The class you pick decides the hit die, the features, and how spell slots change.
              </p>
              {classList.length > 0 && (
                <div className="level-up-actions">
                  {classList.map((entry) => (
                    <button key={entry.name} type="button" className="btn btn--primary" onClick={() => commitClassLevel(entry.name)}>
                      {entry.name} {entry.level} → {entry.level + 1}
                      {entry.subclass ? ` (${entry.subclass})` : ""}
                    </button>
                  ))}
                </div>
              )}
              <h4>Add a class</h4>
              <label>
                New class{" "}
                <select value={newClassName} onChange={(e) => setNewClassName(e.target.value)} data-testid="new-class-select">
                  <option value="">Choose…</option>
                  {DND5E_CLASSES.filter((c) => !classList.some((entry) => normalizeClassId(entry.name) === c.name.toLowerCase())).map((c) => (
                    <option key={c.name} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                  {customClasses.filter((c) => !classList.some((entry) => entry.name.toLowerCase() === c.name.toLowerCase())).length > 0 && (
                    <optgroup label="Custom">
                      {customClasses
                        .filter((c) => !classList.some((entry) => entry.name.toLowerCase() === c.name.toLowerCase()))
                        .map((c) => (
                          <option key={c.id} value={c.name}>
                            {c.name}
                            {c.status === "pending" ? " (pending)" : ""}
                          </option>
                        ))}
                    </optgroup>
                  )}
                </select>
              </label>
              {newClassName && (
                <>
                  <ul className="level-up-prereqs">
                    {multiclassPrerequisites(sheet, newClassName).map((note) => (
                      <li key={note.className} className={note.met ? "is-met" : "is-unmet"}>
                        {note.className}: {note.requirement} — {note.met ? "met" : "not met"}
                      </li>
                    ))}
                  </ul>
                  <p>{multiclassProficiencyLines(newClassName).join(" ")}</p>
                  <button type="button" className="btn btn--primary" onClick={() => commitClassLevel(newClassName)} data-testid="confirm-new-class">
                    Take 1st level in {newClassName}
                  </button>
                </>
              )}
            </div>
          )}
          {levelUpPending && (
            <div className="level-up-choice">
              <h4>Hit points for level {sheet.level}</h4>
              <p>
                Your hit die is a d{levelUpHitDie}. Roll it, or take the average of {Math.floor(levelUpHitDie / 2) + 1}. Constitution ({formatModifier(conMod)}) is added either way, and only the die itself is stored — a later Constitution change rewrites max HP for every level you already have.
                {levelUpAverageGain !== null && <> Taking the average changes max HP by {formatModifier(levelUpAverageGain)}.</>}
              </p>
              <div className="level-up-actions">
                <button type="button" className="btn btn--primary" onClick={() => resolveLevelUpHp("roll")} disabled={levelUpBusy}>
                  Roll 1d{levelUpHitDie}
                </button>
                <button type="button" className="btn" onClick={() => resolveLevelUpHp("average")} disabled={levelUpBusy}>
                  Take average{levelUpAverageGain !== null ? ` (${formatModifier(levelUpAverageGain)} HP)` : ""}
                </button>
              </div>
            </div>
          )}
          {!levelUpPending && asiPending && (
            <div className="level-up-choice">
              <h4>Ability Score Improvement</h4>
              <p>
                Add 2 to one ability, or 1 to two abilities. A score can't go above 20 this way. A feat can replace the increase, and its bonuses apply as soon as you pick it. If Constitution changes, max HP updates for every level you have, not only this one.
              </p>
              <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
                <label>
                  <input type="radio" name="asi-mode" checked={asiMode === "single"} onChange={() => setAsiMode("single")} /> +2 to one ability
                </label>
                {asiMode === "single" && (
                  <select value={asiChoiceA} onChange={(e) => setAsiChoiceA(e.target.value as Dnd5eAbility)}>
                    {DND5E_ABILITIES.map((a) => (
                      <option key={a} value={a}>
                        {DND5E_ABILITY_NAMES[a]} ({sheet.abilities[a]})
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap", marginTop: "0.3rem" }}>
                <label>
                  <input type="radio" name="asi-mode" checked={asiMode === "double"} onChange={() => setAsiMode("double")} /> +1 to two abilities
                </label>
                {asiMode === "double" && (
                  <>
                    <select value={asiChoiceA} onChange={(e) => setAsiChoiceA(e.target.value as Dnd5eAbility)}>
                      {DND5E_ABILITIES.map((a) => (
                        <option key={a} value={a}>
                          {DND5E_ABILITY_NAMES[a]} ({sheet.abilities[a]})
                        </option>
                      ))}
                    </select>
                    <select value={asiChoiceB} onChange={(e) => setAsiChoiceB(e.target.value as Dnd5eAbility)}>
                      {DND5E_ABILITIES.map((a) => (
                        <option key={a} value={a}>
                          {DND5E_ABILITY_NAMES[a]} ({sheet.abilities[a]})
                        </option>
                      ))}
                    </select>
                  </>
                )}
              </div>
              <div style={{ marginTop: "0.3rem" }}>
                <label>
                  <input type="radio" name="asi-mode" checked={asiMode === "feat"} onChange={() => setAsiMode("feat")} /> Take a feat instead
                </label>
              </div>
              <button type="button" className="btn btn--primary" onClick={applyAsi} style={{ marginTop: "0.6rem" }}>
                Confirm
              </button>
            </div>
          )}
          {!levelUpPending && wizardSpellbookPending && (
            <div className="level-up-choice">
              <h4>Wizard spellbook</h4>
              <p>
                {wizardLevel <= 1
                  ? "A first wizard level starts a spellbook. Add spells of 1st level (six at 1st level; two more each wizard level after that)."
                  : `Each wizard level adds two spells to your spellbook, of a level you can cast (up to ${maxPreparableSpellLevel("Wizard", wizardLevel)}). They don't have to be prepared.`}
              </p>
              <button type="button" className="btn btn--primary" onClick={() => setWizardSpellbookPickerOpen(true)}>
                {wizardLevel <= 1 ? "Choose 6 spells" : "Choose 2 spells"}
              </button>
            </div>
          )}
          {!levelUpPending && featPickerContext === "asi" && (
            <div className="level-up-choice">
              <h4>Choose a feat</h4>
              <p>The feat list is open over this window. Its description and any bonuses are added as soon as you confirm.</p>
            </div>
          )}
          {!levelUpPending && invocationLevelUpPending && (
            <div className="level-up-choice">
              <h4>Eldritch Invocation</h4>
              <p>
                You can know {expectedInvocationsKnown(warlockLevel)} invocations at warlock level {warlockLevel}. The one you pick is added with its full rules text.
              </p>
              <button type="button" className="btn btn--primary" onClick={() => setInvocationPickerOpen(true)}>
                Choose invocation
              </button>
            </div>
          )}
          {!levelUpPending && pactBoonLevelUpPending && (
            <div className="level-up-choice">
              <h4>Pact Boon</h4>
              <p>
                Chain widens your familiar. Blade gives you a pact weapon you can summon. Tome gives you a Book of Shadows with three cantrips from any class.
              </p>
              <select value={sheet.pactBoon} onChange={(e) => changePactBoon(e.target.value as Dnd5eSheetData["pactBoon"])}>
                <option value="">Not chosen</option>
                <option value="chain">Pact of the Chain</option>
                <option value="blade">Pact of the Blade</option>
                <option value="tome">Pact of the Tome</option>
              </select>
            </div>
          )}
        </LevelUpCelebration>
      )}
      {wizardSpellbookPickerOpen && (
        <WizardSpellbookPicker
          title={wizardLevel <= 1 ? "Choose 6 spells for your spellbook" : "Choose 2 new spells for your spellbook"}
          requiredCount={wizardLevel <= 1 ? 6 : 2}
          maxLevel={maxPreparableSpellLevel("Wizard", Math.max(1, wizardLevel))}
          excludeIds={sheet.spells.map((s) => s.srdId).filter((id): id is string => id !== undefined)}
          onConfirm={(spells) => {
            setSheet((prev) => ({
              ...prev,
              spells: [
                ...prev.spells,
                ...spells.map((s, i) => ({
                  id: `spell-${crypto.randomUUID()}-${i}`,
                  srdId: s.id,
                  name: s.name,
                  level: s.level,
                  prepared: false,
                  atWill: false,
                })),
              ],
            }));
            setWizardSpellbookPending(false);
            setWizardSpellbookPickerOpen(false);
          }}
          onClose={() => setWizardSpellbookPickerOpen(false)}
        />
      )}

      {sheet.uiVariant === "roll20" && (<>
      {/* #gui-rework: Roll20-style layout — flat bordered panels, boxed ability/save grids, a
          left skill rail with clickable bonuses, centered HP bar with round +/- buttons under the
          name header, and Defenses/Senses/Conditions/Proficiencies in a right rail. All numbers
          come from the same shared helpers the classic layout uses; nothing here re-derives them. */}
      <div className="r20-sheet">
        {/* Resource bar sits directly under the name plate (rendered above), Roll20-style. */}
        <div className="panel" style={{ ...cardRaised, padding: "0.6rem 0.75rem" }}>
          <div className="r20-resource-bar">
            <div className="r20-res">
              <button type="button" className="r20-circle-btn" onClick={heal} disabled={hpAmount === "" || Number(hpAmount) <= 0}>+</button>
              <span className="r20-hp-value">
                <input
                  type="number"
                  value={hpCurrent}
                  onChange={(e) => setHpCurrent(e.target.value)}
                  placeholder={String(computeHpMax(sheet))}
                  aria-label="Current HP"
                />
                <span style={{ color: "var(--text-muted)" }}>/</span>
                <input
                  type="number"
                  value={hpMax}
                  onChange={(e) => setHpMax(e.target.value)}
                  placeholder={String(computeHpMax(sheet))}
                  aria-label="Max HP"
                  style={{ width: "3.2rem" }}
                />
              </span>
              <button type="button" className="r20-circle-btn" onClick={takeDamage} disabled={hpAmount === "" || Number(hpAmount) <= 0}>−</button>
              <input
                type="number"
                min={1}
                value={hpAmount}
                onChange={(e) => setHpAmount(e.target.value)}
                placeholder="amount"
                aria-label="HP amount"
                onKeyDown={(e) => e.key === "Enter" && takeDamage()}
                style={{ width: "4.5rem", marginLeft: "0.25rem" }}
              />
            </div>
            <span className="tracker-pill">AC {effectiveAC(sheet)}</span>
            <span className="tracker-pill">PB {formatModifier(pb)}</span>
            <span
              className="tracker-pill"
              style={{ cursor: "pointer", textDecoration: "underline dotted" }}
              title={tagsFor({ kind: "initiative" }).join(", ") || "Click to roll"}
              onClick={() => rollCheck("initiative", initiativeBonus(sheet), "Initiative", { kind: "initiative" })}
            >Init {formatModifier(initiativeBonus(sheet))}</span>
            <span className="tracker-pill" title={speedAdjust.tags.join(", ") || undefined}>
              Speed {effectiveSpeed(sheet)} ft.
              {speedAdjust.tags.length > 0 && <> · {speedAdjust.tags.join(", ")}</>}
            </span>
            {hpAdjust.tag && (
              <span className="tracker-pill" title={`Stored maximum ${storedHpMax} is unchanged`}>
                {hpAdjust.tag}
              </span>
            )}
            {sheet.tempHp > 0 && <span className="tracker-pill tracker-pill--active">Temp {sheet.tempHp}</span>}
          </div>
          {(hpMessage || rollResults["initiative"]) && (
            <p style={{ margin: "0.4rem 0 0", textAlign: "center" }}>
              <small style={{ color: "var(--text-muted)" }}>{[hpMessage, rollResults["initiative"]].filter(Boolean).join(" · ")}</small>
            </p>
          )}
        </div>

      <div className="r20-columns">
          {/* Left rail: skills as a dense clickable bonus list (Roll20's skill column). */}
          <aside className="r20-rail">
            <div className="r20-panel">
              <h3 className="r20-panel__title">Skills</h3>
              {(() => {
                const grantedSkillIds = effectSkillProficiencies(sheet);
                return DND5E_SKILLS.map((s) => {
                  const bonus = skillBonus(sheet, s.id);
                  const prof = isSkillProficient(sheet, s.id);
                  const effectGranted = grantedSkillIds.includes(s.id) && !sheet.skillProficiencies.includes(s.id);
                  return (
                    <div key={s.id}>
                      <div className="r20-skill-row">
                        <span
                          className={`r20-skill-bonus${prof ? " r20-skill-bonus--prof" : ""}`}
                          title="Click to roll"
                          onClick={() => rollCheck(`skill-${s.id}`, bonus, `${s.name} check`, { kind: "skill", skillId: s.id })}
                        >{formatModifier(bonus)}</span>
                        <span className={`r20-skill-name${prof ? " r20-skill-name--prof" : ""}`}>
                          {s.name}
                          {effectGranted && (
                            <small style={{ color: "var(--text-muted)" }} title="Granted by a feat/feature/invocation"> *</small>
                          )}
                          <RollTags tags={tagsFor({ kind: "skill", skillId: s.id })} />
                        </span>
                      </div>
                      {rollResults[`skill-${s.id}`] && (
                        <div style={{ marginLeft: "2.6rem" }}>
                          <small style={{ color: "var(--text-muted)" }}>{rollResults[`skill-${s.id}`]}</small>
                        </div>
                      )}
                    </div>
                  );
                });
              })()}
            </div>
          </aside>

          {/* Center column: abilities/saves grid, then Attacks. */}
          <div className="r20-rail">
            <div>
              <div className="r20-ability-grid">
                {DND5E_ABILITIES.map((a) => (
                  <div key={a} className="r20-ability">
                    <div className="r20-ability__abbr">{DND5E_ABILITY_NAMES[a]}</div>
                    <div
                      className="r20-ability__mod"
                      title={["Click to roll a check", ...tagsFor({ kind: "ability", ability: a })].join(". ")}
                      onClick={() => rollCheck(`ability-${a}`, abilityModifier(effectiveAbilityScore(sheet, a)), `${DND5E_ABILITY_NAMES[a]} check`, { kind: "ability", ability: a })}
                    >{formatModifier(abilityModifier(effectiveAbilityScore(sheet, a)))}</div>
                    <RollTags tags={tagsFor({ kind: "ability", ability: a })} />
                    <input
                      className="r20-ability__score"
                      type="number"
                      min={1}
                      max={30}
                      value={sheet.abilities[a]}
                      onChange={(e) => setAbility(a, e.target.value)}
                      aria-label={`${DND5E_ABILITY_NAMES[a]} score`}
                    />
                  </div>
                ))}
              </div>
              <div className="r20-save-grid">
                {DND5E_ABILITIES.map((a) => (
                  <div
                    key={a}
                    className="r20-save"
                    title={`Saving throw — click to roll; ${isSaveProficient(sheet, a) ? "proficient" : "not proficient"}. ${tagsFor({ kind: "save", ability: a }).join(", ")}`}
                    onClick={() => rollCheck(`save-${a}`, saveBonus(sheet, a), `${DND5E_ABILITY_NAMES[a]} saving throw`, { kind: "save", ability: a })}
                  >
                    {isSaveProficient(sheet, a) && <span className="r20-save__star">★</span>}
                    {formatModifier(saveBonus(sheet, a))}
                    <RollTags tags={tagsFor({ kind: "save", ability: a })} />
                  </div>
                ))}
              </div>
            </div>

            <div className="r20-panel">
              <h3 className="r20-panel__title">Attacks</h3>
              {sheet.attacks.length === 0 && (
                <p style={{ margin: 0 }}><small style={{ color: "var(--text-muted)" }}>No attacks yet — add them on the Combat tab.</small></p>
              )}
              {sheet.attacks.map((atk) => (
                <div key={atk.id} className="r20-attack-row">
                  {!readOnly && (
                    <AttackRollControl
                      name={atk.name}
                      attackBonus={attackBonus(sheet, atk)}
                      magicBonus={attackDamageBonus(sheet, atk)}
                      damageDice={atk.damageDice}
                      damageType={atk.damageType}
                      campaignId={character.campaignId}
                      extraAttackDice={activeEffectAttackDice(sheet)}
                      critThreshold={sheet.critThreshold}
                      extraCritDice={totalExtraCritDice}
                      optionalModifiers={featOptionalAttackModifiers(sheet)}
                      conditionSource={conditionRoll}
                      inspirationAvailable={sheet.inspiration}
                      onSpendInspiration={spendInspirationToken}
                    />
                  )}
                  <small style={{ color: "var(--text-muted)" }}>{atk.damageDice || ""}</small>
                </div>
              ))}
              {sheet.attacks.some((a) => rollResults[`attack-${a.id}`]) && (
                <p style={{ margin: "0.4rem 0 0" }}>
                  <small style={{ color: "var(--text-muted)" }}>
                    {sheet.attacks.map((a) => rollResults[`attack-${a.id}`] ? `${a.name}: ${rollResults[`attack-${a.id}`]}` : null).filter(Boolean).join(" · ")}
                  </small>
                </p>
              )}
            </div>

          </div>
            {/* Everything the classic layout carries, unchanged, below the Roll20 chrome. */}
            <div style={{ display: "grid", gap: "0.75rem" }}>
      <nav className="sub-nav" aria-label="Combat type">
        {sheetLayout.combatSubOrder.map((id) => (
          <button key={id} type="button" aria-pressed={combatSub === id} className={combatSub === id ? "is-selected" : ""} onClick={() => setCombatSub(id)}>
            {COMBAT_SUB_LABELS[id]}
          </button>
        ))}
      </nav>

              {view === "combat" && (<>
                <div className="r20-panel">
                  <h3 className="r20-panel__title">Actions &amp; Effects</h3>
                  <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                    {sheetRollMode("Next d20 roll:")}
                    <button type="button" onClick={shortRest} disabled={restBusy || sheet.hitDiceAvailable < 1}>Short rest</button>
                    <button type="button" onClick={longRest}>Long rest</button>
                  </div>
                  {sheet.activeEffects.length > 0 && (
                    <ul style={{ margin: "0.5rem 0 0", paddingLeft: "1.2rem" }}>
                      {sheet.activeEffects.map((e) => (
                        <li key={e.id}>
                          <strong>{e.name}</strong>{" "}
                          
                        </li>
                      ))}
                    </ul>
                  )}
                  {restMessage && (
                    <p style={{ margin: "0.4rem 0 0" }}>
                      <small style={{ color: "var(--text-muted)" }}>{restMessage}</small>
                    </p>
                  )}
                </div>
                </>)}
            </div>

          {/* Right rail: Defenses, Conditions, Senses, Proficiencies — Roll20's info column. */}
          <aside className="r20-rail">
            <div className="r20-panel">
              <h3 className="r20-panel__title">Defenses</h3>
              <dl className="r20-kv">
                <dt>Armor Class</dt>
                <dd title={acBreakdownText(sheet) ?? undefined}>{effectiveAC(sheet)}</dd>
                <dt>Speed</dt>
                <dd>
                  {effectiveSpeed(sheet)} ft.
                  {speedAdjust.tags.length > 0 && <> · {speedAdjust.tags.join(", ")}</>}
                  {sheet.climbSpeed ? ` · climb ${adjustedMovementSpeed(sheet.climbSpeed, conditionRoll)}` : ""}
                  {sheet.swimSpeed ? ` · swim ${adjustedMovementSpeed(sheet.swimSpeed, conditionRoll)}` : ""}
                  {(sheet.flySpeed ?? 0) > 0 ? ` · fly ${adjustedMovementSpeed(sheet.flySpeed ?? 0, conditionRoll)}` : ""}
                  {sheet.burrowSpeed ? ` · burrow ${adjustedMovementSpeed(sheet.burrowSpeed, conditionRoll)}` : ""}
                </dd>
                <dt>Resist.</dt>
                <dd>{effectiveDamageResistances(sheet).length > 0 ? effectiveDamageResistances(sheet).join(", ") : "—"}</dd>
              </dl>
            </div>

            <div className="r20-panel">
              <h3 className="r20-panel__title">Conditions</h3>
              {(() => {
                const active = sheet.conditions.map((c) => DND5E_CONDITION_LABELS[c]);
                return (
                  <>
                    <p style={{ margin: "0 0 0.4rem" }}>
                      {active.length > 0 ? <strong>{active.join(", ")}</strong> : <small style={{ color: "var(--text-muted)" }}>None</small>}
                      {sheet.exhaustionLevel > 0 && <> · Exhaustion {sheet.exhaustionLevel}</>}
                    </p>
                    <div style={{ columnCount: 2, columnGap: "0.75rem", fontSize: "0.8rem" }}>
                      {DND5E_CONDITIONS.map((c) => (
                        <label key={c} style={{ display: "flex", alignItems: "center", gap: "0.3rem", breakInside: "avoid" }}>
                          <input type="checkbox" checked={sheet.conditions.includes(c)} onChange={() => toggleCondition(c)} />
                          {DND5E_CONDITION_LABELS[c]}
                          <LookUpInBooks query={DND5E_CONDITION_LABELS[c]} />
                        </label>
                      ))}
                    </div>
                    <ConditionEffectNotes source={conditionRoll} baseHpMax={storedHpMax} />
                  </>
                );
              })()}
            </div>

            <div className="r20-panel">
              <h3 className="r20-panel__title">Senses</h3>
              <dl className="r20-kv">
                <dt>Passive Perception</dt>
                <dd>{10 + skillBonus(sheet, "perception")}</dd>
                <dt>Darkvision</dt>
                <dd>{effectiveDarkvision(sheet) > 0 ? `${effectiveDarkvision(sheet)} ft.` : "—"}</dd>
              </dl>
            </div>

            <div className="r20-panel">
              <h3 className="r20-panel__title">Proficiencies &amp; Languages</h3>
              <p style={{ margin: 0, whiteSpace: "pre-wrap", fontSize: "0.85rem" }}>
                {sheet.proficienciesText || <small style={{ color: "var(--text-muted)" }}>None recorded yet — add them on the Feats tab.</small>}
              </p>
            </div>
          </aside>
        </div>

      {/* Resource tracker strip (reference's combat-header trackers) */}
      {(sheet.spellSlots.length > 0 || sheet.concentratingOn || martialPools.length > 0) && (
        <div className="tracker-strip">
          {sheet.spellSlots.map((s) => (
            <span key={`${s.pool ?? "spell"}-${s.level}`} className={`tracker-pill${s.available > 0 ? " tracker-pill--active" : ""}`}>
              {s.pool === "pact" ? `Pact ${s.level}` : `L${s.level}`}
              <span className="tracker-pill__value">
                {s.available} / {s.total}
              </span>
            </span>
          ))}
          {(sheet.spellSlots.length > 0 || sheet.concentratingOn) && <span className={`tracker-pill${sheet.concentratingOn ? " tracker-pill--active" : ""}`}>
            Concentration
            <span className="tracker-pill__value">{concentrationTrackerValue(sheet)}</span>
          </span>}
          {martialPools.map((pool, poolIndex) => {
            const available = martialResourceAvailable(sheet, pool);
            const unlimited = available === -1;
            return (
              <span key={`strip-${pool.key}-${poolIndex}`} className={`tracker-pill${available > 0 || unlimited ? " tracker-pill--active" : ""}`}>
                {pool.label}
                <span className="tracker-pill__value">{unlimited ? "∞" : `${available} / ${pool.max}`}</span>
                {!unlimited && (
                  <button type="button" className="btn" onClick={() => useMartialResource(pool)} disabled={available <= 0}>
                    Use
                  </button>
                )}
              </span>
            );
          })}
        </div>
      )}
      </div>
      </>)}
      {sheet.uiVariant !== "roll20" && view === "combat" && (<>
      <div className="combat-tools">
      <nav className="sub-nav" aria-label="Combat type">
        {sheetLayout.combatSubOrder.map((id) => (
          <button key={id} type="button" aria-pressed={combatSub === id} className={combatSub === id ? "is-selected" : ""} onClick={() => setCombatSub(id)}>
            {COMBAT_SUB_LABELS[id]}
          </button>
        ))}
      </nav>
      {/* Resource tracker strip (reference's combat-header trackers) */}
      {(sheet.spellSlots.length > 0 || sheet.concentratingOn || martialPools.length > 0) && (
        <div className="tracker-strip">
          {sheet.spellSlots.map((s) => (
            <span key={`${s.pool ?? "spell"}-${s.level}`} className={`tracker-pill${s.available > 0 ? " tracker-pill--active" : ""}`}>
              {s.pool === "pact" ? `Pact ${s.level}` : `L${s.level}`}
              <span className="tracker-pill__value">
                {s.available} / {s.total}
              </span>
            </span>
          ))}
          {(sheet.spellSlots.length > 0 || sheet.concentratingOn) && <span className={`tracker-pill${sheet.concentratingOn ? " tracker-pill--active" : ""}`}>
            Concentration
            <span className="tracker-pill__value">{concentrationTrackerValue(sheet)}</span>
          </span>}
          {martialPools.map((pool, poolIndex) => {
            const available = martialResourceAvailable(sheet, pool);
            const unlimited = available === -1;
            return (
              <span key={`strip-${pool.key}-${poolIndex}`} className={`tracker-pill${available > 0 || unlimited ? " tracker-pill--active" : ""}`}>
                {pool.label}
                <span className="tracker-pill__value">{unlimited ? "∞" : `${available} / ${pool.max}`}</span>
                {!unlimited && (
                  <button type="button" className="btn" onClick={() => useMartialResource(pool)} disabled={available <= 0}>
                    Use
                  </button>
                )}
              </span>
            );
          })}
        </div>
      )}
      </div>
      </>)}

      {(showClassicCombat || showAttacks || showSpells) && (
      <div className={playSheet && view === "combat" ? "play-combat" : "sheet-combat-stack"}>
      {showClassicCombat && (
      <div className={playSheet ? "table-sheet" : "sheet-stack"}>
        {playSheet && (
          <section className="table-vitals" aria-label="Hit points and combat stats">
            <div className="table-vitals__hp">
              <div className="table-vitals__hp-read">
                <span className="table-vitals__kicker">Hit points</span>
                <span className="table-vitals__hp-nums">
                  <input
                    type="number"
                    aria-label="Current HP"
                    value={hpCurrent}
                    onChange={(e) => setHpCurrent(e.target.value)}
                  />
                  <span className="table-vitals__slash">/</span>
                  <input
                    type="number"
                    aria-label="Max HP"
                    value={hpMax}
                    onChange={(e) => setHpMax(e.target.value)}
                  />
                </span>
                {hpAdjust.tag && (
                  <span title={`Stored maximum ${storedHpMax} is unchanged`}>
                    <strong style={{ color: "var(--danger)" }}>→ {hpAdjust.max}</strong>{" "}
                    <RollTags tags={[hpAdjust.tag]} />
                  </span>
                )}
                {sheet.tempHp > 0 && <span className="table-vitals__temp">+{sheet.tempHp} temp</span>}
              </div>
              <div
                className={`hp-meter${hpRatio <= 0.25 ? " is-critical" : hpRatio <= 0.5 ? " is-low" : ""}`}
                aria-hidden="true"
              >
                <span style={{ width: `${Math.round(hpRatio * 100)}%` }} />
              </div>
              {!readOnly && (
                <div className="table-vitals__hp-actions">
                  <input
                    type="number"
                    min={0}
                    className="table-vitals__amount"
                    value={hpAmount}
                    onChange={(e) => setHpAmount(e.target.value)}
                    placeholder="Amount"
                    aria-label="Damage or healing"
                    onKeyDown={(e) => {
                      if (e.key === "Enter") takeDamage();
                    }}
                  />
                  <button type="button" className="hp-damage" onClick={takeDamage} disabled={hpAmount === "" || Number(hpAmount) <= 0}>
                    Damage
                  </button>
                  <button type="button" className="hp-heal" onClick={heal} disabled={hpAmount === "" || Number(hpAmount) <= 0}>
                    Heal
                  </button>
                  <label className="table-vitals__crit" title="A critical hit at 0 HP costs two death save failures">
                    <input type="checkbox" checked={hpWasCrit} onChange={(e) => setHpWasCrit(e.target.checked)} />
                    Crit
                  </label>
                  <label className="table-vitals__temp-edit" title="Temporary hit points are spent before real HP and are not restored by healing">
                    Temp
                    <input
                      type="number"
                      min={0}
                      aria-label="Temporary hit points"
                      value={sheet.tempHp}
                      onChange={(e) => set("tempHp", Math.max(0, Number(e.target.value) || 0))}
                    />
                  </label>
                </div>
              )}
              {hpMessage && <p className="table-vitals__note">{hpMessage}</p>}
              {(hpCurrent === "0" || sheet.deathSaveSuccesses > 0 || sheet.deathSaveFailures > 0 || deathSaveMessage) && (
                <div className="table-vitals__death">
                  <span>Death saves {sheet.deathSaveSuccesses} / {sheet.deathSaveFailures}</span>
                  {hpCurrent === "0" && sheet.deathSaveSuccesses < 3 && sheet.deathSaveFailures < 3 && (
                    <>
                      <button type="button" onClick={rollDeathSave} disabled={deathSaveBusy}>
                        Roll death save
                      </button>
                      <RollTags tags={tagsFor({ kind: "death" })} />
                    </>
                  )}
                  {sheet.deathSaveSuccesses >= 3 && <strong style={{ color: "var(--success)" }}>Stabilized</strong>}
                  {sheet.deathSaveFailures >= 3 && (
                    <span style={{ color: "var(--danger)" }}>
                      <strong>Dead.</strong>{" "}
                      <button type="button" onClick={() => setStatus("dead")}>Mark as dead</button>
                    </span>
                  )}
                  {deathSaveMessage && <span>{deathSaveMessage}</span>}
                </div>
              )}
            </div>
            <div className="table-vitals__stats">
              <InspirationToggle
                variant="vital"
                value={sheet.inspiration}
                disabled={readOnly}
                onChange={setInspirationGranted}
              />
              <div className="vital" title={acBreakdownText(sheet) ?? undefined}>
                <span className="vital__value">{effectiveAC(sheet)}</span>
                <span className="vital__label">Armor</span>
              </div>
              <button
                type="button"
                className="vital"
                title={["Dexterity plus initiative bonuses — click to roll", ...tagsFor({ kind: "initiative" })].join(". ")}
                onClick={() => rollCheck("initiative", initiativeBonus(sheet), "Initiative", { kind: "initiative" })}
              >
                <span className="vital__value">{formatModifier(initiativeBonus(sheet))}</span>
                <span className="vital__label">Initiative</span>
                <RollTags tags={tagsFor({ kind: "initiative" })} />
                {rollResults["initiative"] && <span className="vital__result">{rollResults["initiative"]}</span>}
              </button>
              <div className="vital" title={speedAdjust.tags.join(", ") || undefined}>
                <span className="vital__value">{effectiveSpeed(sheet)}</span>
                <span className="vital__label">Speed</span>
                <RollTags tags={speedAdjust.tags} />
              </div>
              <div className="vital">
                <span className="vital__value">{formatModifier(pb)}</span>
                <span className="vital__label">Proficiency</span>
              </div>
              <div className="vital">
                <span className="vital__value">{passiveScore(sheet, "perception")}</span>
                <span className="vital__label">Passive Perc.</span>
              </div>
            </div>
          </section>
        )}
        {playSheet && !readOnly && (
          <div className="table-rollmode">
            {sheetRollMode("Next check or save:")}
            <p className="table-hint">Tap a modifier or a skill to roll. That choice applies once, then clears, and cancels any opposing advantage or disadvantage from conditions.</p>
          </div>
        )}
        <section className="table-abilities" style={cardRaised}>
          <h3 style={{ margin: 0 }}>Abilities</h3>
          <div className="ability-stack">
          {(() => {
            const grantedSaveAbilities = effectSaveProficiencies(sheet);
            return DND5E_ABILITIES.map((a) => {
              const eqBonus = equippedAbilityBonus(sheet, a);
              const manuallyChecked = sheet.saveProficiencies.includes(a);
              const effectGranted = grantedSaveAbilities.includes(a);
              const mod = abilityModifier(effectiveAbilityScore(sheet, a));
              const checkTags = tagsFor({ kind: "ability", ability: a });
              const saveTags = tagsFor({ kind: "save", ability: a });
              return (
                <div key={a} className="ability-line">
                  <span className="ability-line__name">{DND5E_ABILITY_NAMES[a]}</span>
                  <button
                    type="button"
                    className="ability-line__mod"
                    title={["Click to roll an ability check", ...checkTags].join(". ")}
                    onClick={() => rollCheck(`ability-${a}`, mod, `${DND5E_ABILITY_NAMES[a]} check`, { kind: "ability", ability: a })}
                  >
                    {formatModifier(mod)}
                  </button>
                  <span className="ability-line__scorebox">
                    <input
                      type="number"
                      min={1}
                      max={30}
                      value={sheet.abilities[a]}
                      onChange={(e) => setAbility(a, e.target.value)}
                      className="ability-line__score"
                      aria-label={`${DND5E_ABILITY_NAMES[a]} score`}
                    />
                    {eqBonus !== 0 && (
                      <small className="ability-line__eq" title="Bonus from equipped items">
                        {formatModifier(eqBonus)} eq
                      </small>
                    )}
                  </span>
                  <span className="ability-line__save">
                    <input
                      type="checkbox"
                      checked={manuallyChecked || effectGranted}
                      disabled={effectGranted && !manuallyChecked}
                      onChange={() => toggleSaveProf(a)}
                      title={effectGranted && !manuallyChecked ? "Granted by a feat/feature (e.g. Resilient)" : "Saving throw proficiency"}
                      aria-label={`${DND5E_ABILITY_NAMES[a]} save proficiency`}
                    />
                    <button
                      type="button"
                      className={`ability-line__savebtn${manuallyChecked || effectGranted ? " is-proficient" : ""}`}
                      title={["Click to roll a saving throw", ...saveTags].join(". ")}
                      onClick={() => rollCheck(`save-${a}`, saveBonus(sheet, a), `${DND5E_ABILITY_NAMES[a]} save`, { kind: "save", ability: a }, activeEffectSaveDice(sheet))}
                    >
                      Save {formatModifier(saveBonus(sheet, a))}
                      {effectGranted && !manuallyChecked ? " *" : ""}
                    </button>
                  </span>
                  {(checkTags.length > 0 || saveTags.length > 0) && (
                    <span className="ability-line__result">
                      {checkTags.length > 0 && (
                        <span className="roll-tags-group">
                          <span className="roll-tags-group__label">Check</span>
                          <RollTags tags={checkTags} />
                        </span>
                      )}
                      {saveTags.length > 0 && (
                        <span className="roll-tags-group">
                          <span className="roll-tags-group__label">Save</span>
                          <RollTags tags={saveTags} />
                        </span>
                      )}
                    </span>
                  )}
                  {rollResults[`save-${a}`] && <small className="ability-line__result">{rollResults[`save-${a}`]}</small>}
                  {rollResults[`ability-${a}`] && <small className="ability-line__result">{rollResults[`ability-${a}`]}</small>}
                </div>
              );
            });
          })()}
          </div>
        </section>

        <section className="table-skills" style={box}>
          <h3>Skills</h3>
          <div className="skill-stack">
            {(() => {
              const grantedSkillIds = effectSkillProficiencies(sheet);
              return DND5E_ABILITIES.map((a) => {
                const skillsForAbility = DND5E_SKILLS.filter((s) => s.ability === a);
                if (skillsForAbility.length === 0) return null;
                return (
                  <div key={a} className="skill-group">
                    <div className="skill-group__name">{DND5E_ABILITY_NAMES[a]}</div>
                    {skillsForAbility.map((s) => {
                      const manuallyChecked = sheet.skillProficiencies.includes(s.id);
                      const effectGranted = grantedSkillIds.includes(s.id);
                      const proficient = manuallyChecked || effectGranted;
                      const bonus = skillBonus(sheet, s.id);
                      const skillTags = tagsFor({ kind: "skill", skillId: s.id });
                      return (
                        <div key={s.id}>
                          <div className="skill-line">
                            <input
                              type="checkbox"
                              checked={proficient}
                              disabled={effectGranted && !manuallyChecked}
                              onChange={() => toggleSkillProf(s.id)}
                              title={effectGranted && !manuallyChecked ? "Granted by a feat/feature/invocation" : `${s.name} proficiency`}
                              aria-label={`${s.name} proficiency`}
                            />
                            <button
                              type="button"
                              className={proficient ? "skill-line__name is-proficient" : "skill-line__name"}
                              title={["Click to roll", ...skillTags].join(". ")}
                              onClick={() => rollCheck(`skill-${s.id}`, bonus, `${s.name} check`, { kind: "skill", skillId: s.id })}
                            >
                              {s.name}
                              {effectGranted && !manuallyChecked ? " *" : ""}
                            </button>
                            <button
                              type="button"
                              className={proficient ? "skill-line__bonus is-proficient" : "skill-line__bonus"}
                              title={["Click to roll", ...skillTags].join(". ")}
                              onClick={() => rollCheck(`skill-${s.id}`, bonus, `${s.name} check`, { kind: "skill", skillId: s.id })}
                            >
                              {formatModifier(bonus)}
                            </button>
                          </div>
                          <RollTags className="roll-tags--indent" tags={skillTags} />
                          {rollResults[`skill-${s.id}`] && (
                            <div className="skill-line__result">{rollResults[`skill-${s.id}`]}</div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              });
            })()}
          </div>
          <div className="passive-row">
            <span>Passive Perception <strong>{passiveScore(sheet, "perception")}</strong></span>
            <span>Investigation <strong>{passiveScore(sheet, "investigation")}</strong></span>
            <span>Insight <strong>{passiveScore(sheet, "insight")}</strong></span>
          </div>
        </section>

        <div className="table-follow">
        {(!playSheet || combatSub === "martial") && (<>
        {/* Martial features */}
        {(martialLines.length > 0 || martialPools.length > 0) && (
          <div className="play-card" style={{ ...box, flex: "0 0 auto" }}>
            <h3>Martial features</h3>
            {martialPools.length > 0 && (
              <div style={{ fontSize: "0.9rem", marginBottom: martialLines.length > 0 ? "0.5rem" : 0 }}>
                {martialPools.map((pool, poolIndex) => {
                  const available = martialResourceAvailable(sheet, pool);
                  const unlimited = available === -1;
                  return (
                    // Index, not pool.key -- a resolved "spends from" pool (#179) shares its
                    // target's key on purpose (Use/Reset must hit the same counter), so pool.key
                    // is no longer unique across rows the way it always was before.
                    <div key={`${pool.key}-${poolIndex}`} style={{ display: "flex", alignItems: "center", gap: "0.4rem", marginBottom: "0.3rem", flexWrap: "wrap" }}>
                      <span>
                        {pool.label}: <strong>{unlimited ? "Unlimited" : `${available} / ${pool.max}`}</strong>
                        {pool.note ? ` (${pool.note})` : ""}
                        {pool.spendsFrom && (
                          <small style={{ color: "var(--text-muted)" }} title="Shares its counter with this pool rather than tracking separately">
                            {" "}
                            (spends from {pool.spendsFrom})
                          </small>
                        )}
                        {pool.options && pool.options.length > 0 && (
                          <small style={{ color: "var(--text-muted)" }}> -- options: {pool.options.join(", ")}</small>
                        )}
                      </span>
                      {!unlimited && (
                        <>
                          <button type="button" onClick={() => useMartialResource(pool)} disabled={available <= 0}>
                            Use
                          </button>
                          <button type="button" onClick={() => resetMartialResource(pool.key)} disabled={available >= pool.max}>
                            Reset
                          </button>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            {martialLines.length > 0 && (
              <div style={{ fontSize: "0.9rem" }}>
                {martialLines.map((line) => (
                  <div key={line}>{line}</div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Combat */}
        <div className="play-card play-card--wide" style={{ ...box, flex: "0 0 auto" }}>
          <h3>{playSheet ? "Defense" : "Combat"}</h3>
          {!playSheet && !readOnly && (
            <div style={{ marginBottom: "0.4rem" }}>
              {/* Applies to the next check/save/death save rolled from this sheet, then resets.
                  Attack and spell surfaces carry their own selector (#176). */}
              {sheetRollMode("Next d20 roll:")}
            </div>
          )}
          <div className="play-fields">
            <span>AC</span>
            <span>
              {acBreakdownText(sheet) ? (
                <>
                  <strong style={{ fontSize: "1.1rem" }}>{effectiveAC(sheet)}</strong>{" "}
                  <small style={{ color: "var(--text-muted)" }}>({acBreakdownText(sheet)})</small>
                </>
              ) : (
                <>
                  <input type="number" value={sheet.ac} onChange={(e) => set("ac", Number(e.target.value) || 0)} style={numInput} />{" "}
                  {effectiveAC(sheet) !== sheet.ac && (
                    <small style={{ color: "var(--text-muted)" }} title="Effective AC including equipped items">
                      → {effectiveAC(sheet)}
                    </small>
                  )}
                </>
              )}
              {armorOverlapWarning(sheet) && (
                <div style={{ color: "var(--danger)", fontSize: "0.8rem" }}>{armorOverlapWarning(sheet)}</div>
              )}
            </span>
            {!playSheet && (
              <>
                <span>Initiative</span>
                <span>
                  <strong
                    title="Dexterity modifier plus any feat/feature initiative bonus (e.g. Alert) — click to roll"
                    style={{ cursor: "pointer", textDecoration: "underline dotted" }}
                    onClick={() => rollCheck("initiative", initiativeBonus(sheet), "Initiative", { kind: "initiative" })}
                  >{formatModifier(initiativeBonus(sheet))}</strong>
                  <RollTags tags={tagsFor({ kind: "initiative" })} />
                  {rollResults["initiative"] && (
                    <small style={{ color: "var(--text-muted)" }}>{rollResults["initiative"]}</small>
                  )}
                </span>
              </>
            )}
            <span>Speed</span>
            <span>
              <input type="number" value={sheet.speed} onChange={(e) => set("speed", Number(e.target.value) || 0)} style={numInput} />
              {/* The input stays the base speed. The arrow is the derived value after buffs,
                  exhaustion, and conditions that set speed to 0. */}
              {effectiveSpeed(sheet) !== sheet.speed && (
                <strong
                  title={speedAdjust.tags.join(", ") || "After active effects (e.g. Longstrider, Boots of Speed)"}
                  style={{ color: effectiveSpeed(sheet) < sheet.speed ? "var(--danger)" : "var(--success)" }}
                >
                  {" "}
                  → {effectiveSpeed(sheet)}
                </strong>
              )}
              <RollTags tags={speedAdjust.tags} />
              {/* Movement beyond walking (#182) -- undefined means "no such speed", so only set
                  ones show at all, matching darkvisionFeet's "0 means none" convention below.
                  Fly also takes the best of any active-effect grant (Broom of Flying), since a
                  toggled item's flySpeed isn't otherwise reflected here. */}
              {(
                [
                  ["Climb", sheet.climbSpeed],
                  ["Swim", sheet.swimSpeed],
                  ["Fly", Math.max(sheet.flySpeed ?? 0, ...sheet.activeEffects.map((e) => e.flySpeed)) || undefined],
                  ["Burrow", sheet.burrowSpeed],
                ] as [string, number | undefined][]
              )
                .filter((entry): entry is [string, number] => typeof entry[1] === "number" && entry[1] > 0)
                .map(([label, base]) => (
                  <small key={label} style={{ marginLeft: "0.5rem", color: "var(--text-muted)" }}>
                    {label} {adjustedMovementSpeed(base, conditionRoll)}
                  </small>
                ))}
            </span>
            <span>Darkvision</span>
            <span>
              <input
                type="number"
                min={0}
                max={300}
                value={sheet.darkvisionFeet}
                onChange={(e) => set("darkvisionFeet", Number(e.target.value) || 0)}
                style={numInput}
              />{" "}
              ft
              {/* Only shown when a granted feat/feature (e.g. Twilight Domain's Eyes of Night)
                  actually pushes it higher, same "editable base + computed arrow" pattern the
                  Speed row above already uses (#182). */}
              {effectiveDarkvision(sheet) !== sheet.darkvisionFeet && (
                <strong title="After granted feats/features" style={{ color: "var(--success)" }}>
                  {" "}
                  → {effectiveDarkvision(sheet)} ft
                </strong>
              )}
            </span>
            <span>Resistances</span>
            <input
              value={resistancesText}
              onChange={(e) => {
                setResistancesText(e.target.value);
                set("damageResistances", e.target.value.split(",").map((s) => s.trim()).filter(Boolean));
              }}
              placeholder="e.g. fire, poison"
              style={{ width: "100%", maxWidth: "16rem" }}
            />
            {(() => {
              const fromItems = effectiveDamageResistances(sheet).filter((r) => !sheet.damageResistances.includes(r));
              return (
                fromItems.length > 0 && (
                  <>
                    <span />
                    <small style={{ color: "var(--text-muted)" }}>Also from equipped items: {fromItems.join(", ")}</small>
                  </>
                )
              );
            })()}
            <span>Crit on</span>
            <span>
              <input
                type="number"
                min={2}
                max={20}
                value={sheet.critThreshold}
                onChange={(e) => set("critThreshold", Number(e.target.value) || 20)}
                style={numInput}
              />{" "}
              +
              {sheet.critThreshold !== suggestedCritThresholdForSheet && (
                <button
                  type="button"
                  onClick={() => set("critThreshold", suggestedCritThresholdForSheet)}
                  style={{ marginLeft: "0.4rem", fontSize: "0.75rem" }}
                  title={`Champion's Improved/Superior Critical, or a custom subclass's own threshold, suggest ${suggestedCritThresholdForSheet}`}
                >
                  Suggest ({suggestedCritThresholdForSheet})
                </button>
              )}
            </span>
            {!playSheet && (
              <>
                <span>
                  {/* The label opens the damage/heal panel rather than the number inputs themselves,
                      so typing a corrected HP value directly still works. */}
                  <button
                    type="button"
                    onClick={() => setHpPanelOpen((v) => !v)}
                    title="Take damage or healing"
                    style={{ background: "none", border: "none", padding: 0, font: "inherit", color: "inherit", cursor: "pointer", textDecoration: "underline dotted" }}
                  >
                    HP
                  </button>
                </span>
                <span>
                  <input type="number" value={hpCurrent} onChange={(e) => setHpCurrent(e.target.value)} style={numInput} /> /{" "}
                  <input type="number" value={hpMax} onChange={(e) => setHpMax(e.target.value)} style={numInput} />
                  {hpAdjust.tag && (
                    <span title={`Stored maximum ${storedHpMax} is unchanged`}>
                      {" "}
                      <strong style={{ color: "var(--danger)" }}>→ {hpAdjust.max}</strong> <RollTags tags={[hpAdjust.tag]} />
                    </span>
                  )}
                  {sheet.tempHp > 0 && (
                    <span title="Temporary hit points -- spent before real HP, and not restored by healing" style={{ color: "var(--success)" }}>
                      {" "}
                      +{sheet.tempHp} temp
                    </span>
                  )}
                  {hpMax !== "" && Number(hpMax) !== computeHpMax(sheet) && (
                    <button
                      type="button"
                      title="Max HP formula (hit die history + level x current CON mod) doesn't match the stored value -- likely a CON change since the last level-up"
                      onClick={() => {
                        const newMax = computeHpMax(sheet);
                        const delta = newMax - Number(hpMax);
                        setHpMax(String(newMax));
                        if (hpCurrent !== "") setHpCurrent(String(Number(hpCurrent) + delta));
                      }}
                      style={{ marginLeft: "0.4rem", fontSize: "0.8rem" }}
                    >
                      Recalculate max HP ({formatModifier(computeHpMax(sheet) - Number(hpMax))})
                    </button>
                  )}
                </span>
              </>
            )}
            <span>Hit dice</span>
            <input value={sheet.hitDice} onChange={(e) => set("hitDice", e.target.value)} style={{ width: "5rem" }} />
            <span>Hit dice (avail/total)</span>
            <span>
              <input
                type="number"
                min={0}
                max={20}
                value={sheet.hitDiceAvailable}
                onChange={(e) => set("hitDiceAvailable", Math.max(0, Number(e.target.value) || 0))}
                style={{ width: "2.8rem" }}
              />{" "}
              /{" "}
              <input
                type="number"
                min={0}
                max={20}
                value={sheet.hitDiceTotal}
                onChange={(e) => set("hitDiceTotal", Math.max(0, Number(e.target.value) || 0))}
                style={{ width: "2.8rem" }}
              />
            </span>
            <span>Death saves</span>
            <span>
              ✓{" "}
              <input
                type="number"
                min={0}
                max={3}
                value={sheet.deathSaveSuccesses}
                onChange={(e) => set("deathSaveSuccesses", Number(e.target.value) || 0)}
                style={{ width: "2.5rem" }}
              />{" "}
              ✗{" "}
              <input
                type="number"
                min={0}
                max={3}
                value={sheet.deathSaveFailures}
                onChange={(e) => set("deathSaveFailures", Number(e.target.value) || 0)}
                style={{ width: "2.5rem" }}
              />
            </span>
          </div>
          {playSheet && !readOnly && hpMax !== "" && Number(hpMax) !== computeHpMax(sheet) && (
            <p className="table-vitals__note">
              Stored max HP doesn't match the hit-die formula.{" "}
              <button
                type="button"
                title="Max HP formula (hit die history + level x current CON mod) doesn't match the stored value -- likely a CON change since the last level-up"
                onClick={() => {
                  const newMax = computeHpMax(sheet);
                  const delta = newMax - Number(hpMax);
                  setHpMax(String(newMax));
                  if (hpCurrent !== "") setHpCurrent(String(Number(hpCurrent) + delta));
                }}
              >
                Recalculate max ({formatModifier(computeHpMax(sheet) - Number(hpMax))})
              </button>
            </p>
          )}
          {/* Damage/heal panel (#173) -- inline rather than a modal, matching the Concentration
              and level-up prompts, since this is a very frequent in-combat action. */}
          {!playSheet && hpPanelOpen && !readOnly && (
            <div style={{ marginTop: "0.5rem", padding: "0.5rem", border: "1px solid var(--border-subtle)", borderRadius: 4 }}>
              <div style={{ display: "flex", gap: "0.4rem", alignItems: "center", flexWrap: "wrap" }}>
                <input
                  type="number"
                  min={0}
                  value={hpAmount}
                  onChange={(e) => setHpAmount(e.target.value)}
                  placeholder="Amount"
                  style={{ width: "5rem" }}
                  autoFocus
                />
                <button type="button" className="hp-damage" onClick={takeDamage} disabled={hpAmount === "" || Number(hpAmount) <= 0}>
                  Damage
                </button>
                <button type="button" className="hp-heal" onClick={heal} disabled={hpAmount === "" || Number(hpAmount) <= 0}>
                  Heal
                </button>
                <label title="A critical hit against a character at 0 HP costs two death save failures instead of one">
                  <input type="checkbox" checked={hpWasCrit} onChange={(e) => setHpWasCrit(e.target.checked)} /> Critical hit
                </label>
                <label style={{ marginLeft: "auto" }} title="Temporary hit points -- damage spends these first, and healing never restores them">
                  Temp HP{" "}
                  <input
                    type="number"
                    min={0}
                    value={sheet.tempHp}
                    onChange={(e) => set("tempHp", Math.max(0, Number(e.target.value) || 0))}
                    style={{ width: "3.5rem" }}
                  />
                </label>
                <button type="button" onClick={() => { setHpPanelOpen(false); setHpMessage(null); }}>
                  Close
                </button>
              </div>
              {hpMessage && (
                <div style={{ marginTop: "0.3rem" }}>
                  <small>{hpMessage}</small>
                </div>
              )}
            </div>
          )}
          {!playSheet && hpCurrent === "0" && sheet.deathSaveSuccesses < 3 && sheet.deathSaveFailures < 3 && (
            <div style={{ marginTop: "0.5rem" }}>
              <button type="button" onClick={rollDeathSave} disabled={deathSaveBusy}>
                Roll death save
              </button>
              <RollTags tags={tagsFor({ kind: "death" })} />
            </div>
          )}
          {!playSheet && sheet.deathSaveSuccesses >= 3 && (
            <div style={{ marginTop: "0.5rem", color: "var(--success)" }}>
              <strong>Stabilized.</strong>
            </div>
          )}
          {!playSheet && sheet.deathSaveFailures >= 3 && (
            <div style={{ marginTop: "0.5rem", color: "var(--danger)" }}>
              <strong>Character has died.</strong>{" "}
              <button type="button" onClick={() => setStatus("dead")}>
                Mark as dead
              </button>
            </div>
          )}
          {!playSheet && deathSaveMessage && (
            <div style={{ marginTop: "0.3rem" }}>
              <small>{deathSaveMessage}</small>
            </div>
          )}
        </div>
        </>)}

        {/* Concentration -- only rendered while actually concentrating, so it stays out of the
            way for characters who never cast one. */}
        {(sheet.concentratingOn || concentrationMessage) && (
          <div className="play-card" style={{ ...box, flex: "0 0 auto" }}>
            <h3>Concentration</h3>
            {sheet.concentratingOn ? (
              <>
            <div style={{ marginBottom: "0.4rem" }}>
              Concentrating on <strong>{sheet.concentratingOn.spellName}</strong>
              {formatEffectDuration(sheet.concentratingOn.duration) && (
                <small style={{ color: "var(--text-muted)" }}> ({formatEffectDuration(sheet.concentratingOn.duration)})</small>
              )}
            </div>
            <div style={{ marginBottom: "0.4rem" }}>
              <DurationEditor
                label="Concentration duration"
                duration={sheet.concentratingOn.duration}
                onChange={(duration) =>
                  setSheet((prev) =>
                    prev.concentratingOn ? { ...prev, concentratingOn: { ...prev.concentratingOn, duration } } : prev,
                  )
                }
              />
            </div>
            <div style={{ display: "flex", gap: "0.4rem", alignItems: "center", flexWrap: "wrap" }}>
              <label>
                Damage taken{" "}
                <input
                  type="number"
                  min={0}
                  value={concentrationDamage}
                  onChange={(e) => setConcentrationDamage(e.target.value)}
                  style={{ width: "4rem" }}
                />
              </label>
              <button type="button" onClick={() => rollConcentrationSave()} disabled={concentrationBusy || concentrationDamage === ""}>
                Roll DC {concentrationSaveDC(Number(concentrationDamage) || 0)} CON save
              </button>
              <RollTags tags={tagsFor({ kind: "save", ability: "con" })} />
              <button type="button" onClick={() => breakConcentration("Concentration dropped")}>
                Break
              </button>
            </div>
              </>
            ) : (
              // Not concentrating, but there's still an outcome to report -- the save that failed,
              // or a manual break. Without this the panel would unmount the instant concentration
              // ended and take the roll result with it.
              <div>
                <button type="button" onClick={() => setConcentrationMessage(null)} style={{ float: "right" }}>
                  Dismiss
                </button>
              </div>
            )}
            {concentrationMessage && (
              <div style={{ marginTop: "0.3rem" }}>
                <small>{concentrationMessage}</small>
              </div>
            )}
          </div>
        )}

        {/* Active effects -- buffs currently in effect from a cast spell (#110-113), a toggled
            item, or a quick-toggled common condition (#169). Always rendered (not gated on
            having any yet) so the quick-toggle checkboxes below stay reachable at zero. */}
        <div className="play-card" style={{ ...box, flex: "0 0 auto" }}>
          <h3>Active effects</h3>
          {durationNotice && (
            <p style={{ margin: "0 0 0.4rem", fontSize: "0.85rem" }}>
              <small>{durationNotice}</small>{" "}
              <button type="button" onClick={() => setDurationNotice(null)}>
                Dismiss
              </button>
            </p>
          )}
          <div style={{ marginBottom: sheet.activeEffects.length > 0 ? "0.5rem" : 0 }}>
            {QUICK_CONDITIONS.map((c) => {
              const buff = SRD_SPELL_EFFECTS[c.srdId];
              if (!buff) return null;
              const spellDuration = spellDurationFromText(SRD_SPELLS.find((s) => s.id === c.srdId)?.duration);
              // Checked against sourceSpellId, not a fixed id, so this reads as the same status
              // whether it came from actually casting the spell (SpellCastControl's onBuff,
              // which stamps sourceSpellId) or from this toggle -- prevents double-stacking if a
              // player casts Bless on themselves and also flips the quick toggle.
              const active = sheet.activeEffects.some((e) => e.sourceSpellId === c.srdId);
              return (
                <label key={c.srdId} style={{ marginRight: "1rem" }}>
                  <input
                    type="checkbox"
                    checked={active}
                    onChange={() =>
                      set(
                        "activeEffects",
                        active
                          ? sheet.activeEffects.filter((e) => e.sourceSpellId !== c.srdId)
                          : [
                              ...sheet.activeEffects,
                              {
                                id: `quick-condition-${c.srdId}`,
                                name: c.name,
                                sourceSpellId: c.srdId,
                                ...buff,
                                // Someone else's Bless isn't our concentration, so it doesn't end
                                // when we cast. It does take the spell's own duration when we know it.
                                endsWithConcentration: false,
                                ...(spellDuration ? { duration: { ...spellDuration } } : {}),
                              },
                            ],
                      )
                    }
                  />{" "}
                  {c.name}
                </label>
              );
            })}
          </div>
          {sheet.activeEffects.map((e) => (
            <div key={e.id} style={{ display: "flex", gap: "0.4rem", alignItems: "center", marginBottom: "0.3rem", flexWrap: "wrap" }}>
              <span>
                <strong>{e.name}</strong>
                {": "}
                {[
                  e.attackDice ? `${formatDiceTerm(e.attackDice)} to hit` : "",
                  e.attackBonus ? formatModifier(e.attackBonus) + " to hit" : "",
                  e.damageDice ? `${formatDiceTerm(e.damageDice)}${e.damageType ? ` ${e.damageType}` : ""} dmg` : "",
                  e.damageBonus ? formatModifier(e.damageBonus) + " dmg" : "",
                  e.saveDice ? `${formatDiceTerm(e.saveDice)} to saves` : "",
                  e.acBonus ? `${formatModifier(e.acBonus)} AC` : "",
                  e.speedBonus ? `${formatModifier(e.speedBonus)} ft speed` : "",
                  e.speedMultiplier !== 1 ? `speed x${e.speedMultiplier}` : "",
                  e.flySpeed ? `fly speed ${e.flySpeed}` : "",
                ]
                  .filter(Boolean)
                  .join(", ")}
                <small style={{ color: "var(--text-muted)" }}>
                  {" "}
                  ({[formatEffectDuration(e.duration), e.consumption === "once" ? "next hit" : "per hit"].filter(Boolean).join(", ")})
                </small>
              </span>
              <DurationEditor
                label={`Duration for ${e.name}`}
                duration={e.duration}
                onChange={(duration) =>
                  setSheet((prev) => ({
                    ...prev,
                    activeEffects: prev.activeEffects.map((effect) => (effect.id === e.id ? { ...effect, duration } : effect)),
                  }))
                }
              />
              <button
                type="button"
                onClick={() =>
                  setSheet((prev) => ({ ...prev, activeEffects: prev.activeEffects.filter((x) => x.id !== e.id) }))
                }
              >
                Remove
              </button>
            </div>
          ))}
        </div>

        {/* Conditions */}
        <div className="play-card" style={{ ...box, flex: "0 0 auto" }}>
          <h3>Conditions</h3>
          <div className="condition-grid">
            {DND5E_CONDITIONS.map((c) => (
              <label key={c} style={{ display: "flex", alignItems: "center", gap: "0.3rem", breakInside: "avoid" }}>
                <input type="checkbox" checked={sheet.conditions.includes(c)} onChange={() => toggleCondition(c)} />
                {DND5E_CONDITION_LABELS[c]}
                <LookUpInBooks query={DND5E_CONDITION_LABELS[c]} />
              </label>
            ))}
          </div>
          <label style={{ display: "block", marginTop: "0.5rem" }}>
            Exhaustion level (0-6){" "}
            <input
              type="number"
              min={0}
              max={6}
              value={sheet.exhaustionLevel}
              onChange={(e) => set("exhaustionLevel", Math.max(0, Math.min(6, Number(e.target.value) || 0)))}
              style={{ width: "3rem" }}
            />
          </label>
          <ConditionEffectNotes source={conditionRoll} baseHpMax={storedHpMax} />
          {character.campaignId !== null && (
            <p>
              <small>Conditions here sync to the initiative tracker while this character is in an active encounter.</small>
            </p>
          )}
        </div>

        {/* Rest */}
        <div className="play-card" style={{ ...box, flex: "0 0 auto" }}>
          <h3>Rest</h3>
          <button type="button" onClick={longRest} style={{ marginBottom: "0.6rem" }}>
            Long rest
          </button>
          <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", marginBottom: "0.4rem" }}>
            {hitDiceGroups.length > 1 && (
              <label>
                Die{" "}
                <select
                  value={restDieSides ?? hitDiceGroups.find((pool) => pool.available > 0)?.sides ?? hitDiceGroups[0].sides}
                  onChange={(e) => setRestDieSides(Number(e.target.value))}
                  aria-label="Hit die to spend"
                >
                  {hitDiceGroups.map((pool) => (
                    <option key={pool.sides} value={pool.sides}>
                      d{pool.sides} ({pool.available}/{pool.total})
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              Hit dice to spend{" "}
              <input
                type="number"
                min={1}
                max={Math.max(1, sheet.hitDiceAvailable)}
                value={restDiceCount}
                onChange={(e) => setRestDiceCount(Math.max(1, Number(e.target.value) || 1))}
                style={{ width: "3rem" }}
              />
            </label>
            <button type="button" onClick={shortRest} disabled={restBusy || sheet.hitDiceAvailable < 1}>
              Short rest
            </button>
          </div>
          <div>
            Hit dice available: <strong>{sheet.hitDiceAvailable}</strong> / {sheet.hitDiceTotal}
            {hitDiceLabel ? ` (${hitDiceLabel})` : ""}
          </div>
          {restMessage && <p style={{ fontSize: "0.85rem", color: "var(--text-muted)", maxWidth: "16rem" }}>{restMessage}</p>}
        </div>
      </div>
      </div>
      )}
      {/* Attacks */}
      {showAttacks && (
      <div className="play-actions" style={cardRaised}>
        <h3 style={{ marginTop: 0 }}>Attacks</h3>
        <p className="table-hint">Roll from the card. Open edit when the weapon itself changes.</p>
        {!playSheet && sheet.attacks.length > 0 && (
          <table className="yaml-table">
            <thead>
              <tr>
                <th>Attack</th>
                <th>To Hit</th>
                <th>Damage</th>
              </tr>
            </thead>
            <tbody>
              {sheet.attacks.map((atk) => (
                <tr key={atk.id}>
                  <td>{atk.name || "—"}</td>
                  <td className="num">{formatModifier(attackBonus(sheet, atk))}</td>
                  <td>
                    {atk.damageDice ? `${atk.damageDice}${attackDamageBonus(sheet, atk) !== 0 ? ` ${formatModifier(attackDamageBonus(sheet, atk))}` : ""} ${atk.damageType.toLowerCase()}` : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div className="attack-list">
        {sheet.attacks.map((atk, i) => {
          function updateAttack(patch: Partial<Dnd5eSheetData["attacks"][number]>) {
            set("attacks", sheet.attacks.map((x, j) => (j === i ? { ...x, ...patch } : x)));
          }
          const bonus = attackBonus(sheet, atk);
          // Ability modifier applies to weapon damage too (RAW), not just the attack roll --
          // AttackRollControl's "magicBonus" prop is really "everything added to the damage
          // roll besides the dice", so it carries ability + the item's magic bonus + feat bonuses
          // + active buff effects' flat damage bonus (attackBonus() already folds their flat
          // attack bonus into `bonus` above).
          const damageBonus = attackDamageBonus(sheet, atk);
          return (
            <div key={atk.id} className="attack-card">
              <div className="attack-card__id">
                <strong className="attack-card__name">{atk.name || "New attack"}</strong>
                <span className="attack-card__bonus">{formatModifier(bonus)}</span>
                {atk.damageDice && (
                  <span className="attack-card__damage">
                    {atk.damageDice}
                    {damageBonus !== 0 ? ` ${formatModifier(damageBonus)}` : ""} {atk.damageType.toLowerCase()}
                  </span>
                )}
              </div>
              <AttackRollControl
                name={atk.name}
                attackBonus={bonus}
                magicBonus={damageBonus}
                damageDice={atk.damageDice}
                damageType={atk.damageType}
                campaignId={character.campaignId}
                extraAttackDice={activeEffectAttackDice(sheet)}
                extraDamage={activeEffectDamageDice(sheet).map((e) => ({
                  id: e.id,
                  label: e.name,
                  dice: e.damageDice,
                  type: e.damageType,
                }))}
                critThreshold={sheet.critThreshold}
                extraCritDice={totalExtraCritDice}
                optionalModifiers={featOptionalAttackModifiers(sheet)}
                conditionSource={conditionRoll}
                inspirationAvailable={sheet.inspiration && !readOnly}
                onSpendInspiration={spendInspirationToken}
                onHit={() =>
                  setSheet((prev) => ({
                    ...prev,
                    activeEffects: prev.activeEffects.filter((e) => e.consumption !== "once"),
                  }))
                }
              />
              {atk.id === PACT_WEAPON_ATTACK_ID && (hasThirstingBlade || hasLifedrinker) && (
                <p style={{ fontSize: "0.8rem", color: "var(--text-muted)", margin: "0.15rem 0" }}>
                  {hasThirstingBlade && "Thirsting Blade: attacks twice with the Attack action. "}
                  {hasLifedrinker &&
                    `Lifedrinker: +${Math.max(1, abilityModifier(effectiveAbilityScore(sheet, "cha")))} necrotic damage on hit.`}
                </p>
              )}
              <AttackDetails unnamed={!atk.name}>
                <summary>{atk.name ? "Edit attack" : "Name this attack"}</summary>
                <div className="attack-edit__fields">
                  <input placeholder="Name" value={atk.name} onChange={(e) => updateAttack({ name: e.target.value })} aria-label="Attack name" />
                  <label>
                    Ability{" "}
                    <select value={atk.ability} onChange={(e) => updateAttack({ ability: e.target.value as Dnd5eAbility })}>
                      {DND5E_ABILITIES.map((a) => (
                        <option key={a} value={a}>
                          {a.toUpperCase()}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Magic bonus{" "}
                    <input
                      type="number"
                      value={atk.magicBonus}
                      onChange={(e) => updateAttack({ magicBonus: Number(e.target.value) || 0 })}
                      style={{ width: "3rem" }}
                      aria-label="Magic bonus"
                    />
                  </label>
                  <input
                    placeholder="Damage dice, e.g. 1d8"
                    value={atk.damageDice}
                    onChange={(e) => updateAttack({ damageDice: e.target.value })}
                    style={{ width: "8rem" }}
                    aria-label="Damage dice"
                  />
                  <input
                    placeholder="Damage type"
                    value={atk.damageType}
                    onChange={(e) => updateAttack({ damageType: e.target.value })}
                    style={{ width: "7rem" }}
                    aria-label="Damage type"
                  />
                  <button type="button" onClick={() => set("attacks", sheet.attacks.filter((_, j) => j !== i))}>
                    Remove
                  </button>
                </div>
              </AttackDetails>
            </div>
          );
        })}
        </div>
        <button
          type="button"
          onClick={() =>
            set("attacks", [
              ...sheet.attacks,
              { id: `atk-${crypto.randomUUID()}`, name: "", ability: "str", magicBonus: 0, damageDice: "", damageType: "" },
            ])
          }
        >
          Add attack
        </button>
      </div>
      )}

      {/* Spellcasting */}
      {showSpells && (
      <div className="play-actions">
      <CollapsibleSection
        characterId={character.id}
        sectionId="spellcasting"
        title="Spellcasting"
        relevant={spellcastingRelevant}
        summary="not used"
        style={cardRaised}
      >
        <div className="spell-stats">
          <label>
            Spellcasting ability{" "}
            <select
              value={sheet.spellcastingAbility}
              onChange={(e) => set("spellcastingAbility", e.target.value as Dnd5eSheetData["spellcastingAbility"])}
            >
              <option value="">None</option>
              {DND5E_ABILITIES.map((a) => (
                <option key={a} value={a}>
                  {DND5E_ABILITY_NAMES[a]}
                </option>
              ))}
            </select>
          </label>
          <div>
            Spell save DC: <strong>{saveDC ?? "—"}</strong>
          </div>
          <div>
            Spell attack bonus: <strong>{atkBonus !== null ? formatModifier(atkBonus) : "—"}</strong>
          </div>
        </div>

        <h4>
          Spell slots (avail/total){" "}
          {(Object.keys(slotsExpected).length > 0 || pactExpected) && (
            <button
              type="button"
              onClick={() => set("spellSlots", rebuildSpellSlots(sheet.spellSlots, classList))}
              style={{ fontSize: "0.8rem" }}
            >
              {classList.length > 1
                ? `Set to multiclass slots (level ${sheet.level})`
                : `Set to expected for ${sheet.class || "class"} lvl ${sheet.level}`}
            </button>
          )}
        </h4>
        {sheet.spellSlots.map((slot, i) => {
          const expectedTotal = slot.pool === "pact"
            ? pactExpected && pactExpected.slotLevel === slot.level ? pactExpected.total : undefined
            : slotsExpected[slot.level];
          return (
          <span key={`${slot.pool ?? "spell"}-${slot.level}`} style={{ marginRight: "1rem" }}>
            {slot.pool === "pact" ? `Pact ${slot.level}` : `Lv ${slot.level}`}:{" "}
            <input
              type="number"
              min={0}
              value={slot.available}
              onChange={(e) =>
                set(
                  "spellSlots",
                  sheet.spellSlots.map((x, j) => (j === i ? { ...x, available: Number(e.target.value) || 0 } : x)),
                )
              }
              style={{ width: "2.8rem" }}
              title="Available (unspent) slots"
            />{" "}
            /{" "}
            <input
              type="number"
              min={0}
              value={slot.total}
              onChange={(e) =>
                set("spellSlots", sheet.spellSlots.map((x, j) => (j === i ? { ...x, total: Number(e.target.value) || 0 } : x)))
              }
              style={{ width: "2.8rem" }}
            />
            {expectedTotal !== undefined && expectedTotal !== slot.total && (
              <small style={{ color: "var(--warning)" }}> (expected {expectedTotal})</small>
            )}
          </span>
          );
        })}
        {sheet.spellSlots.length < 9 && (
          <button
            type="button"
            onClick={() => {
              const nextLevel = sheet.spellSlots.length > 0 ? Math.max(...sheet.spellSlots.map((s) => s.level)) + 1 : 1;
              if (nextLevel <= 9) set("spellSlots", [...sheet.spellSlots, { level: nextLevel, total: 0, available: 0 }]);
            }}
          >
            Add slot level
          </button>
        )}

        <h4>
          Spells known / prepared
          {(() => {
            // One "X/Y label" counter per applicable category. A counter is hidden when the
            // player is exactly at the expected number (X === Y), and shown red when over it.
            const counter = (label: string, x: number, y: number | null | undefined) => {
              if (y === null || y === undefined || x === y) return null;
              return (
                <small key={label} style={{ marginLeft: "0.6rem", fontWeight: "normal", color: x > y ? "var(--danger)" : undefined }}>
                  {x}/{y} {label}
                </small>
              );
            };
            const cantripsCount = sheet.spells.filter((s) => s.level === 0).length;
            const spellsKnownCount = sheet.spells.filter((s) => s.level >= 1).length;
            const preparedCount = sheet.spells.filter((s) => s.level >= 1 && s.prepared).length;
            return (
              <>
                {counter("cantrips known", cantripsCount, cantripsExpected)}
                {counter("spells known", spellsKnownCount, knownExpected)}
                {casterType === "prepared" && counter("spells prepared", preparedCount, maxPreparedSpells(sheet))}
              </>
            );
          })()}
        </h4>
        {sheet.spells.map((sp, i) => {
          const baseSrdSpell = sp.srdId
            ? (SRD_SPELLS.find((s) => s.id === sp.srdId) ??
              (() => {
                const custom = customSpells.find((c) => `custom-${c.id}` === sp.srdId);
                return custom ? customSpellToSrdShape(custom) : undefined;
              })())
            : undefined;
          // Cantrip growth (#120) is applied here, at the single point the spell is resolved, so
          // the damage line and the cast control can't disagree about what a cantrip rolls.
          // Leveled spells, Eldritch Blast (scales by beams) and compound dice pass through
          // untouched -- see scaledCantripDamage.
          const srdSpell = baseSrdSpell
            ? { ...withSpellRules(baseSrdSpell), damageDice: scaledCantripDamage(baseSrdSpell, sheet.level) }
            : undefined;
          const componentMark = srdSpell ? spellComponentMark(srdSpell) : undefined;
          const isCustom = !sp.srdId;
          const effectiveAbility = sp.abilityOverride ?? sheet.spellcastingAbility;
          const effectiveAtkBonus = spellAttackBonusForAbility(sheet, effectiveAbility);
          const effectiveSaveDC = spellSaveDCForAbility(sheet, effectiveAbility);
          // Healing spells (#182) add the caster's own ability modifier, not the full spell
          // attack bonus (which also includes proficiency -- Cure Wounds' "1d8 + spellcasting
          // ability modifier" never adds proficiency the way an attack roll does).
          const effectiveAbilityMod = effectiveAbility ? abilityModifier(effectiveAbilityScore(sheet, effectiveAbility)) : 0;
          // Cantrips and at-will granted spells (e.g. an invocation's mage armor) have no prepared
          // flag -- always treated as prepared/castable.
          const preparedOrCantrip = sp.prepared || sp.level === 0 || sp.atWill;
          // Ritual-only casts (unprepared wizard spellbook rituals), cantrips, and at-will grants
          // never spend a slot.
          const consumesSlot = sp.level >= 1 && sp.prepared && !sp.atWill;
          const candidateSlots = consumesSlot
            ? sheet.spellSlots.filter((s) => s.level >= sp.level && s.available > 0).sort((a, b) => a.level - b.level)
            : [];
          const hasSlot = candidateSlots.length > 0;
          // Distinct levels with a slot free, for the cast control's upcast selector. One entry
          // (or none) means there's no choice to offer -- every Warlock lands here, since Pact
          // Magic grants a single slot level.
          const availableSlotLevels = [...new Set(candidateSlots.map((s) => s.level))];

          function updateSpell(patch: Partial<Dnd5eSheetData["spells"][number]>) {
            set("spells", sheet.spells.map((x, j) => (j === i ? { ...x, ...patch } : x)));
          }

          /** Spends a slot of exactly `slotLevel` -- the level chosen in the cast control. Falls
           * back to the lowest available at or above the spell's level when the requested one
           * isn't free, so a stale selection can't burn the wrong slot or silently no-op. */
          function consumeSlot(slotLevel: number) {
            const next = spendSpellSlot(sheet.spellSlots, sp.level, slotLevel);
            if (next !== sheet.spellSlots) set("spellSlots", next);
          }

          return (
            <div key={sp.id} className={`spell-card${preparedOrCantrip ? " is-ready" : ""}`} style={{ ...card, marginBottom: "0.5rem" }}>
              <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
                <strong style={{ minWidth: "8rem" }}>{sp.name || "(unnamed)"}</strong>
                <LookUpInBooks query={sp.name} />
                <ViewInBookLink source={bookSourceForId(customSpells, sp.srdId)} />
                {sp.level !== 0 && !sp.atWill && !sp.prepared && <span style={badge}>Not prepared</span>}
                {isCustom && (
                  <>
                    <input
                      placeholder="Spell name"
                      value={sp.name}
                      onChange={(e) => updateSpell({ name: e.target.value })}
                      style={{ flex: 1, minWidth: "8rem" }}
                    />
                    <input
                      type="number"
                      min={0}
                      max={9}
                      value={sp.level}
                      onChange={(e) => updateSpell({ level: Number(e.target.value) || 0 })}
                      style={{ width: "2.8rem" }}
                      title="Spell level (0 = cantrip)"
                    />
                  </>
                )}

                {srdSpell && (
                  <label>
                    Ability{" "}
                    <select
                      value={sp.abilityOverride ?? ""}
                      onChange={(e) =>
                        updateSpell({ abilityOverride: (e.target.value || undefined) as Dnd5eAbility | undefined })
                      }
                    >
                      <option value="">
                        default{sheet.spellcastingAbility ? ` (${sheet.spellcastingAbility.toUpperCase()})` : ""}
                      </option>
                      {DND5E_ABILITIES.map((a) => (
                        <option key={a} value={a}>
                          {a.toUpperCase()}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {sp.level !== 0 && !sp.atWill && (
                  <label>
                    <input
                      type="checkbox"
                      checked={sp.prepared}
                      onChange={(e) => updateSpell({ prepared: e.target.checked })}
                    />{" "}
                    Prepared
                  </label>
                )}
                {sp.atWill && <small style={{ color: "var(--text-muted)" }}>(at will)</small>}
                <button type="button" onClick={() => set("spells", sheet.spells.filter((_, j) => j !== i))}>
                  Remove
                </button>
              </div>

              {srdSpell && (
                <div style={{ fontSize: "0.85rem", color: "var(--text-muted)", marginTop: "0.2rem" }}>
                  {srdSpell.school} · {srdSpell.castingTime} · {srdSpell.range} · {srdSpell.duration}
                  {componentMark && <> · {componentMark}</>}
                  {srdSpell.ritual && <> · ritual</>}
                  {srdSpell.concentration && <> · concentration</>}
                  {srdSpell.saveAbility && (
                    <>
                      {" "}
                      · {srdSpell.saveAbility.toUpperCase()} save (DC {effectiveSaveDC ?? "—"})
                    </>
                  )}
                  {srdSpell.requiresAttackRoll && (
                    <> · spell attack {effectiveAtkBonus !== null ? formatModifier(effectiveAtkBonus) : "—"}</>
                  )}
                  {srdSpell.damageDice && (
                    <>
                      {" "}
                      · {srdSpell.damageDice} {srdSpell.damageType}
                    </>
                  )}
                </div>
              )}
              {srdSpell && <SpellRulesText spell={srdSpell} mode="sheet" />}
              {srdSpell?.id === "eldritch-blast" ? (
                <EldritchBlastControl
                  key={`eb-${effectiveAbility}`}
                  profile={eldritchBlastProfile(sheet)}
                  spellAttackBonus={effectiveAtkBonus}
                  campaignId={character.campaignId}
                  critThreshold={sheet.critThreshold}
                  extraAttackDice={activeEffectSpellAttackDice(sheet)}
                  extraDamage={activeEffectSpellDamageDice(sheet).map((e) => ({
                    id: e.id,
                    label: e.name,
                    dice: e.damageDice,
                    type: e.damageType,
                  }))}
                  conditionSource={conditionRoll}
                  inspirationAvailable={sheet.inspiration && !readOnly}
                  onSpendInspiration={spendInspirationToken}
                />
              ) : (
                srdSpell &&
                (preparedOrCantrip || (srdSpell.ritual && isWizardCaster)) && (
                  <SpellCastControl
                    key={srdSpell.id + effectiveAbility}
                    spell={srdSpell}
                    spellAttackBonus={effectiveAtkBonus}
                    campaignId={character.campaignId}
                    conditionSource={conditionRoll}
                    inspirationAvailable={sheet.inspiration && !readOnly}
                    onSpendInspiration={spendInspirationToken}
                    ritualOnly={!preparedOrCantrip}
                    consumesSlot={consumesSlot}
                    hasSlot={hasSlot}
                    onConsumeSlot={consumeSlot}
                    availableSlotLevels={availableSlotLevels}
                    scaling={resolveSpellScaling(srdSpell.id, customSpells)}
                    replacesConcentration={
                      sheet.concentratingOn && sheet.concentratingOn.spellId !== srdSpell.id
                        ? sheet.concentratingOn.spellName
                        : null
                    }
                    onConcentrate={() => {
                      const duration = spellDurationFromText(srdSpell.duration);
                      setConcentrationMessage(null);
                      setConcentrationDamage("");
                      setSheet((prev) => ({
                        ...prev,
                        concentratingOn: {
                          spellId: srdSpell.id,
                          spellName: srdSpell.name,
                          ...(duration ? { duration: { ...duration } } : {}),
                        },
                        // Only one concentration spell at a time, so whatever the previous one
                        // was contributing ends the moment this one starts -- runs before onBuff
                        // below adds this spell's own effect (functional setSheet updates apply
                        // in call order within the same tick).
                        activeEffects: prev.activeEffects.filter((e) => !e.endsWithConcentration),
                      }));
                    }}
                    buff={resolveSpellBuff(srdSpell.id, customSpells)}
                    onBuff={(buff) => {
                      const duration = spellDurationFromText(srdSpell.duration);
                      setSheet((prev) => ({
                        ...prev,
                        activeEffects: [
                          ...prev.activeEffects,
                          {
                            id: `effect-${crypto.randomUUID()}`,
                            name: srdSpell.name,
                            sourceSpellId: srdSpell.id,
                            ...buff,
                            endsWithConcentration: srdSpell.concentration ?? false,
                            ...(duration ? { duration: { ...duration } } : {}),
                          },
                        ],
                      }));
                    }}
                    critThreshold={sheet.critThreshold}
                    extraAttackDice={activeEffectSpellAttackDice(sheet)}
                    extraDamage={activeEffectSpellDamageDice(sheet).map((e) => ({
                      id: e.id,
                      label: e.name,
                      dice: e.damageDice,
                      type: e.damageType,
                    }))}
                    onHit={() =>
                      setSheet((prev) => ({
                        ...prev,
                        activeEffects: prev.activeEffects.filter((e) => e.consumption !== "once"),
                      }))
                    }
                    healing={resolveSpellHealing(srdSpell.id, customSpells)}
                    healingAbilityMod={effectiveAbilityMod}
                    onHeal={(amount) => setHpMessage(applyHealAmount(amount))}
                  />
                )
              )}
            </div>
          );
        })}
        <button type="button" onClick={() => setPickerOpen(true)}>
          Add spell
        </button>{" "}
        <button
          type="button"
          onClick={() =>
            set("spells", [...sheet.spells, { id: `spell-${crypto.randomUUID()}`, name: "", level: 0, prepared: false, atWill: false }])
          }
        >
          Add custom spell
        </button>

        {pickerOpen && (
          <SpellPickerModal
            characterClass={sheet.class}
            characterLevel={sheet.level}
            classLevels={classList.map((entry) => ({ name: entry.name, level: entry.level }))}
            // Book of Shadows (Pact of the Tome) cantrips are a separate pool managed only by
            // their own picker below -- excluded here so they don't show pre-checked (which would
            // let un-checking them here silently delete a tome slot) and so a player can still add
            // the same cantrip as a normal known spell alongside its tome copy, per RAW ("don't
            // count against the number of spells you know").
            currentSpells={sheet.spells.filter((s) => !s.id.startsWith(TOME_CANTRIP_PREFIX))}
            customSpells={customSpells}
            extraSpellIds={subclassExtraSpellIds}
            onToggle={(spell, adding) => {
              if (adding) {
                set("spells", [
                  ...sheet.spells,
                  { id: `spell-${crypto.randomUUID()}`, srdId: spell.id, name: spell.name, level: spell.level, prepared: false, atWill: false },
                ]);
              } else {
                // Keep every tome-tagged entry regardless of srdId match -- only remove a
                // non-tome spell with this srdId, mirroring the tome picker's own scoping.
                set("spells", sheet.spells.filter((s) => s.id.startsWith(TOME_CANTRIP_PREFIX) || s.srdId !== spell.id));
              }
            }}
            onClose={() => setPickerOpen(false)}
          />
        )}
      </CollapsibleSection>
      </div>
      )}
      </div>
      )}
      {/* Rendered outside the Spellcasting CollapsibleSection above: a prepared caster who hid
          that section would otherwise get no modal when longRest() sets prepareSpellsOpen, since
          the section unmounts its children while collapsed. */}
      {prepareSpellsOpen && (
        <PrepareSpellsModal
          sheet={sheet}
          customSpells={customSpells}
          extraSpellIds={subclassExtraSpellIds}
          onConfirm={(spells) => {
            set("spells", spells);
            setPrepareSpellsOpen(false);
          }}
          onClose={() => setPrepareSpellsOpen(false)}
        />
      )}

      {/* Inventory */}
      {view === "equipment" && (<>
      <CollapsibleSection
        characterId={character.id}
        sectionId="inventory"
        title={
          <>
            Inventory{" "}
            {(() => {
              const attunedCount = sheet.items.filter((item) => item.attuned).length;
              return (
                <small style={{ fontWeight: "normal", color: attunedCount > 3 ? "var(--danger)" : "var(--text-muted)" }}>
                  Attuned: {attunedCount} / 3
                </small>
              );
            })()}
          </>
        }
        relevant
        style={cardRaised}
      >
        <datalist id="srd-magic-items-list">
          {SRD_MAGIC_ITEMS.map((mi) => (
            <option key={mi.id} value={mi.name} />
          ))}
          {SRD_WEAPONS.map((w) => (
            <option key={w.id} value={w.name} />
          ))}
          {SRD_ARMOR.map((a) => (
            <option key={a.id} value={a.name} />
          ))}
          {SRD_GEAR.map((g) => (
            <option key={g.id} value={g.name} />
          ))}
          {customItems.map((ci) => (
            <option key={ci.id} value={ci.name} />
          ))}
        </datalist>
        <p className="item-legend">Each row is name, quantity, weight in pounds, value in gold, then notes.</p>
        {sheet.items.map((item, i) => {
          function updateItem(patch: Partial<Dnd5eSheetData["items"][number]>) {
            set("items", sheet.items.map((x, j) => (j === i ? { ...x, ...patch } : x)));
          }
          function handleNameChange(newName: string) {
            updateItem(itemPatchForName(newName, customItems));
          }
          const hasBonuses =
            item.equipped ||
            item.acBonus !== 0 ||
            item.saveBonus !== 0 ||
            item.requiresAttunement ||
            Object.values(item.abilityBonuses).some((v) => v);
          // Reference-only (#121): shown for a matched custom item, never copied onto `notes`
          // (that field is the player's own editable mechanical summary, seeded once at pick
          // time by customItemNotesText -- overwriting it with prose would clobber their edits).
          const itemDescription = (
            customItems.find((ci) => ci.name.toLowerCase() === item.name.trim().toLowerCase())?.data as
              | CustomItemData
              | undefined
          )?.description;
          return (
            <div key={item.id} style={{ ...card, marginBottom: "0.5rem" }}>
              <div className="item-row" style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", alignItems: "center" }}>
                <input
                  placeholder="Item"
                  list="srd-magic-items-list"
                  value={item.name}
                  onChange={(e) => handleNameChange(e.target.value)}
                  style={{ flex: 1 }}
                />
                <input
                  type="number"
                  min={0}
                  value={item.quantity}
                  onChange={(e) => updateItem({ quantity: Number(e.target.value) || 0 })}
                  style={{ width: "3.5rem" }}
                  title="Quantity"
                />
                <input
                  type="number"
                  min={0}
                  step={0.1}
                  value={item.weight}
                  onChange={(e) => updateItem({ weight: Number(e.target.value) || 0 })}
                  style={{ width: "4rem" }}
                  title="Weight (lb, each)"
                />
                <input
                  type="number"
                  min={0}
                  value={item.value}
                  onChange={(e) => updateItem({ value: Number(e.target.value) || 0 })}
                  style={{ width: "4rem" }}
                  title="Value (gp, each) -- used when selling to a campaign shop"
                />
                <input
                  placeholder="Notes"
                  value={item.notes}
                  onChange={(e) => updateItem({ notes: e.target.value })}
                  style={{ flex: 1 }}
                />
                <label style={{ display: "flex", alignItems: "center", gap: "0.2rem", whiteSpace: "nowrap" }}>
                  <input type="checkbox" checked={item.equipped} onChange={(e) => updateItem({ equipped: e.target.checked })} />
                  Equipped
                </label>
                <label
                  style={{ display: "flex", alignItems: "center", gap: "0.2rem", whiteSpace: "nowrap" }}
                  title="Only grants this item's bonuses once attuned (if it requires attunement)"
                >
                  <input type="checkbox" checked={item.attuned} onChange={(e) => updateItem({ attuned: e.target.checked })} />
                  Attuned
                </label>
                <button
                  type="button"
                  title="Add a row to Attacks pre-filled with this item's name"
                  onClick={() => {
                    const weapon = findSrdWeapon(item.name);
                    const customWeapon = customItems.find(
                      (ci) => ci.name.toLowerCase() === item.name.trim().toLowerCase() && (ci.data as CustomItemData).kind === "weapon",
                    );
                    const customWeaponData = customWeapon?.data as CustomItemData | undefined;
                    // CustomItemData has no melee/ranged distinction -- only its Finesse property
                    // (if set) can inform the default, so pass an empty range (never "Ranged").
                    const strScore = effectiveAbilityScore(sheet, "str");
                    const dexScore = effectiveAbilityScore(sheet, "dex");
                    const ability = weapon
                      ? weaponDefaultAbility(weapon.properties, weapon.range, strScore, dexScore)
                      : customWeaponData
                        ? weaponDefaultAbility(customWeaponData.properties, "", strScore, dexScore)
                        : "str";
                    set("attacks", [
                      ...sheet.attacks,
                      {
                        id: `atk-${crypto.randomUUID()}`,
                        name: item.name,
                        ability,
                        // SRD weapons have no magic bonus field at all (SrdWeapon carries no
                        // such data); only a custom weapon can seed this, from the flat +X the
                        // item's author entered.
                        magicBonus: customWeaponData?.magicBonus ?? 0,
                        damageDice: weapon?.damageDice ?? customWeaponData?.damageDice ?? "",
                        damageType: weapon?.damageType ?? customWeaponData?.damageType ?? "",
                      },
                    ]);
                  }}
                >
                  Add to Attacks
                </button>
                {hasBuffEffect(item.toggledEffect) &&
                  (() => {
                    const toggleId = `item-toggle-${item.id}`;
                    const active = sheet.activeEffects.some((e) => e.id === toggleId);
                    // Turning ON requires the item to actually be equipped (and attuned, if it
                    // needs it) -- a Flame Tongue sitting in a backpack can't flare with fire.
                    // Turning OFF stays available regardless, so unequipping doesn't strand an
                    // active effect the player has no way left to clear.
                    if (!active && !itemBonusesActive(item)) return null;
                    return (
                      <button
                        type="button"
                        title={active ? "Turn off this item's toggled effect" : "Turn on this item's toggled effect (e.g. Flame Tongue's fire)"}
                        onClick={() =>
                          set(
                            "activeEffects",
                            active
                              ? sheet.activeEffects.filter((e) => e.id !== toggleId)
                              : [...sheet.activeEffects, { id: toggleId, name: item.name, ...item.toggledEffect, endsWithConcentration: false }],
                          )
                        }
                      >
                        {active ? "Deactivate" : "Activate"}
                      </button>
                    );
                  })()}
                {/* Charge/usage tracking (#182) -- Wand of Magic Missiles-style "N total
                    charges, each use costs M". Reuses the exact martialUsed counter/
                    Use-Reset machinery class/subclass resources already have, keyed under
                    `item-charges-${item.id}` rather than a parallel mechanism. */}
                {item.maxCharges > 0 &&
                  (() => {
                    const pool: MartialResourcePool = {
                      key: `item-charges-${item.id}`,
                      label: item.name || "Charges",
                      max: item.maxCharges,
                      resetOn: item.chargeRecharge,
                    };
                    const available = martialResourceAvailable(sheet, pool);
                    const spendAmount = Number(chargeSpendAmounts[item.id] ?? item.chargeCost) || item.chargeCost;
                    return (
                      <span style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem" }}>
                        <strong>
                          {available} / {item.maxCharges} charges
                        </strong>
                        <input
                          type="number"
                          min={1}
                          max={item.maxCharges}
                          value={chargeSpendAmounts[item.id] ?? String(item.chargeCost)}
                          onChange={(e) => setChargeSpendAmounts((prev) => ({ ...prev, [item.id]: e.target.value }))}
                          style={{ width: "2.6rem" }}
                          title={`Charges to spend (defaults to this item's cost per use, ${item.chargeCost})`}
                        />
                        <button type="button" onClick={() => useMartialResource(pool, spendAmount)} disabled={available <= 0}>
                          Use
                        </button>
                        <button type="button" onClick={() => resetMartialResource(pool.key)} disabled={available >= item.maxCharges}>
                          Reset
                        </button>
                      </span>
                    );
                  })()}
                <button type="button" onClick={() => set("items", sheet.items.filter((_, j) => j !== i))}>
                  Remove
                </button>
              </div>
              {itemDescription && (
                <div style={{ marginTop: "0.2rem", marginLeft: "0.5rem", fontSize: "0.85rem", color: "var(--text-muted)" }}>
                  {itemDescription}
                </div>
              )}
              {hasBonuses && (
                <div
                  style={{
                    display: "flex",
                    gap: "0.6rem",
                    alignItems: "center",
                    flexWrap: "wrap",
                    marginTop: "0.25rem",
                    marginLeft: "0.5rem",
                    fontSize: "0.85rem",
                    color: "var(--text-muted)",
                  }}
                >
                  <span>When equipped:</span>
                  <label>
                    <input
                      type="checkbox"
                      checked={item.requiresAttunement}
                      onChange={(e) => updateItem({ requiresAttunement: e.target.checked })}
                    />{" "}
                    Requires attunement
                  </label>
                  <label>
                    AC{" "}
                    <input
                      type="number"
                      value={item.acBonus}
                      onChange={(e) => updateItem({ acBonus: Number(e.target.value) || 0 })}
                      style={{ width: "3rem" }}
                    />
                  </label>
                  <label>
                    Save{" "}
                    <input
                      type="number"
                      value={item.saveBonus}
                      onChange={(e) => updateItem({ saveBonus: Number(e.target.value) || 0 })}
                      style={{ width: "3rem" }}
                    />
                  </label>
                  {DND5E_ABILITIES.map((a) => (
                    <label key={a}>
                      {a.toUpperCase()}{" "}
                      <input
                        type="number"
                        value={item.abilityBonuses[a] ?? 0}
                        onChange={(e) =>
                          updateItem({
                            abilityBonuses: { ...item.abilityBonuses, [a]: Number(e.target.value) || 0 },
                          })
                        }
                        style={{ width: "2.8rem" }}
                      />
                    </label>
                  ))}
                </div>
              )}
            </div>
          );
        })}
        <button
          type="button"
          onClick={() =>
            set("items", [
              ...sheet.items,
              {
                id: `item-${crypto.randomUUID()}`,
                name: "",
                quantity: 1,
                weight: 0,
                notes: "",
                equipped: false,
                abilityBonuses: {},
                abilityScoreSetTo: {},
                maxCharges: 0,
                chargeCost: 1,
                chargeRecharge: "long" as const,
                acBonus: 0,
                saveBonus: 0,
                requiresAttunement: false,
                attuned: false,
                value: 0,
                grantedResistances: [],
                toggledEffect: { attackBonus: 0, attackDice: "", damageBonus: 0, damageDice: "", damageType: "", saveDice: "", consumption: "per-hit" as const, appliesToSpellAttacks: false, acBonus: 0, speedBonus: 0, speedMultiplier: 1, damageTypeOptions: [], flySpeed: 0 },
              },
            ])
          }
        >
          Add item
        </button>
        <p>
          Total weight: <strong>{totalInventoryWeight(sheet)} lb</strong>
        </p>

        <h4>Currency</h4>
        <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap" }}>
          {(["cp", "sp", "ep", "gp", "pp"] as const).map((coin) => (
            <label key={coin}>
              {coin.toUpperCase()}{" "}
              <input
                type="number"
                min={0}
                value={sheet.currency[coin]}
                onChange={(e) => set("currency", { ...sheet.currency, [coin]: Number(e.target.value) || 0 })}
                style={{ width: "4rem" }}
              />
            </label>
          ))}
        </div>

        <h4>Other equipment notes</h4>
        <textarea value={sheet.equipmentText} onChange={(e) => set("equipmentText", e.target.value)} rows={3} style={{ width: "100%" }} />
      </CollapsibleSection>
      </>)}

      {view === "combat" && combatSub === "magic" && (<>
      {/* Wild Shape (Druid) */}
      {isDruid && <WildShapePanel sheet={sheet} setSheet={setSheet} campaignId={character.campaignId} />}

      {/* Familiar (any class that knows find familiar; Pact of the Chain widens the form list) */}
      {showFamiliar && (
        <FamiliarPanel
          sheet={sheet}
          setSheet={setSheet}
          campaignId={character.campaignId}
          chainPact={isChainPact}
          chainMasterVoice={hasChainMasterVoice}
        />
      )}

      {/* Companion creature (any subclass/class feature with grantsCompanion set) */}
      {showCompanion && <CompanionPanel sheet={sheet} setSheet={setSheet} campaignId={character.campaignId} />}
      </>)}

      {view === "combat" && combatSub === "magic" && (<>
      {/* Pact Magic (Warlock): invocations, Mystic Arcanum, Pact Boon */}
      {isWarlock && (
        <div style={box}>
          <h3>Pact Magic</h3>

          <div style={{ marginBottom: "0.75rem" }}>
            <h4 style={{ marginBottom: "0.25rem" }}>Eldritch Invocations</h4>
            {(() => {
              const knownNames = knownInvocationNames;
              const knownIds = new Set(SRD_INVOCATIONS.filter((inv) => knownNames.has(inv.name)).map((inv) => inv.id));
              const expected = expectedInvocationsKnown(warlockLevel);
              const sensesLines = SRD_INVOCATIONS.filter((inv) => knownIds.has(inv.id) && inv.grants?.sensesText).map(
                (inv) => inv.grants!.sensesText!,
              );
              return (
                <>
                  <p style={{ margin: "0.25rem 0" }}>
                    Known: <strong>{knownNames.size}</strong> (expected {expected} at warlock level {warlockLevel})
                  </p>
                  {sensesLines.length > 0 && (
                    <p style={{ margin: "0.25rem 0" }}>
                      Senses: <strong>{sensesLines.join(", ")}</strong>
                    </p>
                  )}
                  <button type="button" onClick={() => setInvocationPickerOpen(true)}>
                    Add invocation
                  </button>{" "}
                  <small style={{ color: "var(--text-muted)" }}>Manage individual invocations in Features &amp; traits below.</small>
                  {invocationPickerOpen && (
                    <InvocationPickerModal
                      level={sheet.level}
                      alreadyKnownIds={knownIds}
                      onPick={addInvocation}
                      onClose={() => setInvocationPickerOpen(false)}
                    />
                  )}
                </>
              );
            })()}
          </div>

          <div style={{ marginBottom: "0.75rem" }}>
            <h4 style={{ marginBottom: "0.25rem" }}>Mystic Arcanum</h4>
            {(() => {
              const unlocked = unlockedArcanumTiers(sheet.level);
              if (unlocked.length === 0) {
                return <p style={{ color: "var(--text-dim)" }}>Unlocks at level 11 (one 6th-level spell, castable once per long rest).</p>;
              }
              return (
                <>
                  {unlocked.map((tier) => {
                    const idx = sheet.mysticArcanum.findIndex((a) => a.spellLevel === tier);
                    if (idx === -1) {
                      return (
                        <p key={tier}>
                          <button type="button" onClick={() => addArcanumTier(tier as 6 | 7 | 8 | 9)}>
                            + Add {tier}th-level Arcanum slot
                          </button>
                        </p>
                      );
                    }
                    const entry = sheet.mysticArcanum[idx];
                    return (
                      <p key={tier} style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                        <strong>{tier}th level:</strong>
                        <input
                          placeholder="Spell name"
                          value={entry.spellName}
                          onChange={(e) => updateArcanum(idx, { spellName: e.target.value })}
                        />
                        <label>
                          <input
                            type="checkbox"
                            checked={entry.used}
                            onChange={(e) => updateArcanum(idx, { used: e.target.checked })}
                          />{" "}
                          Used (resets on long rest)
                        </label>
                      </p>
                    );
                  })}
                </>
              );
            })()}
          </div>

          <div>
            <h4 style={{ marginBottom: "0.25rem" }}>Pact Boon</h4>
            {sheet.level < 3 ? (
              <p style={{ color: "var(--text-dim)" }}>Unlocks at level 3.</p>
            ) : (
              <>
                <select value={sheet.pactBoon} onChange={(e) => changePactBoon(e.target.value as Dnd5eSheetData["pactBoon"])}>
                  <option value="">Not chosen</option>
                  <option value="chain">Pact of the Chain</option>
                  <option value="blade">Pact of the Blade</option>
                  <option value="tome">Pact of the Tome</option>
                </select>
                {sheet.pactBoon === "chain" && (
                  <p style={{ fontSize: "0.85rem", color: "var(--text-muted)" }}>
                    You learn the find familiar spell and can cast it as a ritual, with an expanded choice of familiar forms.
                    Summon and manage your familiar in the <strong>Familiar</strong> section above.
                  </p>
                )}
                {sheet.pactBoon === "blade" && (
                  <div>
                    <p style={{ fontSize: "0.85rem", color: "var(--text-muted)" }}>
                      You can use your action to create a pact weapon in your empty hand, which counts as magical for overcoming
                      resistance.
                    </p>
                    {sheet.attacks.some((a) => a.id === PACT_WEAPON_ATTACK_ID) ? (
                      <p style={{ fontSize: "0.85rem", color: "var(--text-muted)" }}>
                        Pact weapon created — set its damage dice/type in Attacks above.
                        {hasThirstingBlade && " Thirsting Blade: attacks twice."}
                        {hasLifedrinker && " Lifedrinker: bonus necrotic damage on hit."}
                      </p>
                    ) : (
                      <button type="button" onClick={createPactWeapon}>
                        Create pact weapon
                      </button>
                    )}
                  </div>
                )}
                {sheet.pactBoon === "tome" && (
                  <div>
                    <p style={{ fontSize: "0.85rem", color: "var(--text-muted)" }}>
                      Your patron gives you a Book of Shadows containing three cantrips of your choice from any class's spell list.
                    </p>
                    {(() => {
                      const tomeCantrips = sheet.spells.filter((s) => s.id.startsWith(TOME_CANTRIP_PREFIX));
                      return (
                        <>
                          <p style={{ margin: "0.25rem 0" }}>
                            Book of Shadows: <strong>{tomeCantrips.length}</strong> / 3
                          </p>
                          {tomeCantrips.length > 0 && (
                            <ul style={{ margin: "0.25rem 0" }}>
                              {tomeCantrips.map((c) => (
                                <li key={c.id}>
                                  {c.name}{" "}
                                  <button type="button" onClick={() => removeTomeCantrip(c.id)}>
                                    Remove
                                  </button>
                                </li>
                              ))}
                            </ul>
                          )}
                          <button type="button" onClick={() => setTomePickerOpen(true)} disabled={tomeCantrips.length >= 3}>
                            Add cantrip
                          </button>
                          {hasBookOfAncientSecrets && (
                            <p style={{ fontSize: "0.85rem", color: "var(--text-muted)" }}>
                              Book of Ancient Secrets: ritual spells in your book are castable as rituals.
                            </p>
                          )}
                          {tomePickerOpen && (
                            <SpellPickerModal
                              characterClass={sheet.class}
                              characterLevel={sheet.level}
                              currentSpells={tomeCantrips}
                              customSpells={customSpells}
                              cantripsOnly
                              maxPicks={3}
                              onToggle={(spell, adding) => {
                                if (adding) {
                                  set("spells", [
                                    ...sheet.spells,
                                    { id: `${TOME_CANTRIP_PREFIX}${crypto.randomUUID()}`, srdId: spell.id, name: spell.name, level: spell.level, prepared: false, atWill: false },
                                  ]);
                                } else {
                                  set(
                                    "spells",
                                    sheet.spells.filter((s) => !(s.id.startsWith(TOME_CANTRIP_PREFIX) && s.srdId === spell.id)),
                                  );
                                }
                              }}
                              onClose={() => setTomePickerOpen(false)}
                            />
                          )}
                        </>
                      );
                    })()}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
      </>)}

      {/* Feats */}
      {view === "feats" && (<>
      <CollapsibleSection
        characterId={character.id}
        sectionId="feats"
        title="Feats"
        relevant={featsRelevant}
        summary="none"
        style={cardRaised}
      >
        {sheet.feats.map((feat, i) => {
          function updateFeat(patch: Partial<Dnd5eSheetData["feats"][number]>) {
            set("feats", sheet.feats.map((x, j) => (j === i ? { ...x, ...patch } : x)));
          }
          return (
            <div key={feat.id} style={{ ...card, marginBottom: "0.6rem" }}>
              <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
                <input
                  placeholder="Feat name"
                  value={feat.name}
                  onChange={(e) => updateFeat({ name: e.target.value })}
                  style={{ flex: 1 }}
                />
                <button type="button" onClick={() => removeFeat(feat)}>
                  Remove
                </button>
              </div>
              <input
                placeholder="Description (optional)"
                value={feat.description}
                onChange={(e) => updateFeat({ description: e.target.value })}
                style={{ width: "100%", marginTop: "0.25rem" }}
              />
              <div
                style={{
                  display: "flex",
                  gap: "0.6rem",
                  alignItems: "center",
                  flexWrap: "wrap",
                  marginTop: "0.25rem",
                  fontSize: "0.85rem",
                  color: "var(--text-muted)",
                }}
              >
                <span>Bonuses:</span>
                {DND5E_ABILITIES.map((a) => (
                  <label key={a}>
                    {a.toUpperCase()}{" "}
                    <input
                      type="number"
                      value={feat.abilityBonuses[a] ?? 0}
                      onChange={(e) =>
                        updateFeat({ abilityBonuses: { ...feat.abilityBonuses, [a]: Number(e.target.value) || 0 } })
                      }
                      style={{ width: "2.6rem" }}
                    />
                  </label>
                ))}
                <label>
                  AC{" "}
                  <input type="number" value={feat.acBonus} onChange={(e) => updateFeat({ acBonus: Number(e.target.value) || 0 })} style={{ width: "2.6rem" }} />
                </label>
                <label>
                  Atk{" "}
                  <input type="number" value={feat.attackBonus} onChange={(e) => updateFeat({ attackBonus: Number(e.target.value) || 0 })} style={{ width: "2.6rem" }} />
                </label>
                <label>
                  Dmg{" "}
                  <input type="number" value={feat.damageBonus} onChange={(e) => updateFeat({ damageBonus: Number(e.target.value) || 0 })} style={{ width: "2.6rem" }} />
                </label>
                <label>
                  Spell DC{" "}
                  <input type="number" value={feat.spellDCBonus} onChange={(e) => updateFeat({ spellDCBonus: Number(e.target.value) || 0 })} style={{ width: "2.6rem" }} />
                </label>
                <label>
                  Spell atk{" "}
                  <input type="number" value={feat.spellAttackBonus} onChange={(e) => updateFeat({ spellAttackBonus: Number(e.target.value) || 0 })} style={{ width: "2.6rem" }} />
                </label>
                <label>
                  Save{" "}
                  <input type="number" value={feat.saveBonus} onChange={(e) => updateFeat({ saveBonus: Number(e.target.value) || 0 })} style={{ width: "2.6rem" }} />
                </label>
              </div>
            </div>
          );
        })}
        <button type="button" onClick={() => setFeatPickerContext("standalone")}>
          Add feat
        </button>
      </CollapsibleSection>
      </>)}
      {/* Rendered outside the Feats CollapsibleSection above: that section defaults collapsed
          (unmounting its children) whenever the character has no feats yet -- exactly the state
          at a first ASI's "take a feat" pick, which would otherwise silently consume the ASI with
          no modal ever mounting to resolve it. */}
      {featPickerContext !== null && (
        <FeatPickerModal sheet={sheet} customFeats={customFeats} onPick={addFeat} onClose={() => setFeatPickerContext(null)} />
      )}

      {/* Features & traits */}
      {view === "feats" && (<>
      <CollapsibleSection
        characterId={character.id}
        sectionId="features"
        title="Features & traits"
        relevant={featuresRelevant}
        summary="none"
        style={cardRaised}
      >
        {sheet.features.map((feature, i) => {
          function updateFeature(patch: Partial<Dnd5eSheetData["features"][number]>) {
            set("features", sheet.features.map((x, j) => (j === i ? { ...x, ...patch } : x)));
          }
          return (
            <div key={feature.id} style={{ ...card, marginBottom: "0.6rem" }}>
              <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
                <input
                  placeholder="Feature/trait name"
                  value={feature.name}
                  onChange={(e) => updateFeature({ name: e.target.value })}
                  style={{ flex: 1 }}
                />
                <button type="button" onClick={() => removeFeature(feature)}>
                  Remove
                </button>
              </div>
              <input
                placeholder="Description (optional)"
                value={feature.description}
                onChange={(e) => updateFeature({ description: e.target.value })}
                style={{ width: "100%", marginTop: "0.25rem" }}
              />
              <div
                style={{
                  display: "flex",
                  gap: "0.6rem",
                  alignItems: "center",
                  flexWrap: "wrap",
                  marginTop: "0.25rem",
                  fontSize: "0.85rem",
                  color: "var(--text-muted)",
                }}
              >
                <span>Bonuses:</span>
                {DND5E_ABILITIES.map((a) => (
                  <label key={a}>
                    {a.toUpperCase()}{" "}
                    <input
                      type="number"
                      value={feature.abilityBonuses[a] ?? 0}
                      onChange={(e) =>
                        updateFeature({ abilityBonuses: { ...feature.abilityBonuses, [a]: Number(e.target.value) || 0 } })
                      }
                      style={{ width: "2.6rem" }}
                    />
                  </label>
                ))}
                <label>
                  AC{" "}
                  <input type="number" value={feature.acBonus} onChange={(e) => updateFeature({ acBonus: Number(e.target.value) || 0 })} style={{ width: "2.6rem" }} />
                </label>
                <label>
                  Atk{" "}
                  <input type="number" value={feature.attackBonus} onChange={(e) => updateFeature({ attackBonus: Number(e.target.value) || 0 })} style={{ width: "2.6rem" }} />
                </label>
                <label>
                  Dmg{" "}
                  <input type="number" value={feature.damageBonus} onChange={(e) => updateFeature({ damageBonus: Number(e.target.value) || 0 })} style={{ width: "2.6rem" }} />
                </label>
                <label>
                  Spell DC{" "}
                  <input type="number" value={feature.spellDCBonus} onChange={(e) => updateFeature({ spellDCBonus: Number(e.target.value) || 0 })} style={{ width: "2.6rem" }} />
                </label>
                <label>
                  Spell atk{" "}
                  <input type="number" value={feature.spellAttackBonus} onChange={(e) => updateFeature({ spellAttackBonus: Number(e.target.value) || 0 })} style={{ width: "2.6rem" }} />
                </label>
                <label>
                  Save{" "}
                  <input type="number" value={feature.saveBonus} onChange={(e) => updateFeature({ saveBonus: Number(e.target.value) || 0 })} style={{ width: "2.6rem" }} />
                </label>
              </div>
            </div>
          );
        })}
        <button
          type="button"
          onClick={() =>
            set("features", [
              ...sheet.features,
              {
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
              },
            ])
          }
        >
          Add feature
        </button>
        <h4 style={{ marginTop: "0.75rem" }}>
          Other notes / history <small style={{ color: "var(--text-muted)", fontWeight: "normal" }}>(freeform — the structured list above is now the source of truth)</small>
        </h4>
        <textarea value={sheet.featuresText} onChange={(e) => set("featuresText", e.target.value)} rows={5} style={{ width: "100%" }} />
      </CollapsibleSection>
      </>)}

      {/* Text sections */}
      {view === "overview" && (<>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1rem" }}>
        <label style={box}>
          Proficiencies &amp; languages
          <textarea value={sheet.proficienciesText} onChange={(e) => set("proficienciesText", e.target.value)} rows={5} style={{ width: "100%" }} />
        </label>
        <CollapsibleSection
          characterId={character.id}
          sectionId="notes"
          title="Personality & notes"
          relevant={notesRelevant}
          summary="empty"
          style={{ ...cardRaised, gridColumn: "1 / -1" }}
        >
          <label style={{ display: "block", marginBottom: isOwner ? "0.75rem" : 0 }}>
            Personality, ideals, bonds &amp; flaws
            <textarea value={sheet.personalityText} onChange={(e) => set("personalityText", e.target.value)} rows={5} style={{ width: "100%" }} />
          </label>
          {isOwner && (
            <label style={{ display: "block" }}>
              Personal notes <small style={{ color: "var(--text-muted)" }}>(private — never visible to your DM)</small>
              <textarea
                value={sheet.privateNotes}
                onChange={(e) => set("privateNotes", e.target.value)}
                rows={5}
                style={{ width: "100%" }}
              />
            </label>
          )}
        </CollapsibleSection>
      </div>
      </>)}

      {error && <p style={{ color: "var(--danger)" }}>{error}</p>}
      {!readOnly && (
        <div style={{ fontSize: "1.1rem" }}>
          {autosaveStatus === "saving" && <span style={{ color: "var(--text-muted)" }}>Saving…</span>}
          {autosaveStatus === "pending" && <span style={{ color: "var(--text-muted)" }}>Unsaved changes…</span>}
          {autosaveStatus === "saved" && <span style={{ color: "var(--success)" }}>All changes saved ✓</span>}
          {autosaveStatus === "error" && !conflict.blocking && (
            <span style={{ color: "var(--danger)" }}>
              Save failed{autosaveError ? `: ${autosaveError}` : ""} —{" "}
              <button type="button" onClick={() => void persist()}>
                Retry
              </button>
            </span>
          )}
          {conflict.blocking && (
            <span style={{ color: "var(--danger)" }}>This character was edited elsewhere — choose which version to keep.</span>
          )}
        </div>
      )}

      {view === "overview" && (<>
      <div style={box}>
        <DiceRoller campaignId={character.campaignId} />
      </div>
      </>)}
      </fieldset>
      {conflict.dialog}
    </div>
  );
}
