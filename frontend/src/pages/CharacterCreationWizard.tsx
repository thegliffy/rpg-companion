import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import type { SystemId, Dnd5eAbility } from "shared";
import type { CustomRaceData, CustomSubraceData, CustomBackgroundData, EquipmentEntry, EquipmentChoice, ClassStartingEquipment } from "shared";
import {
  SYSTEMS,
  DND5E_ABILITIES,
  DND5E_ABILITY_NAMES,
  DND5E_CLASSES,
  DND5E_SKILLS,
  DND5E_LANGUAGES,
  SRD_RACES,
  SRD_SUBRACES,
  SRD_BACKGROUNDS,
  DND5E_STANDARD_ARRAY,
  DND5E_POINT_BUY_COSTS,
  DND5E_POINT_BUY_BUDGET,
  abilityModifier,
  formatModifier,
  emptyDnd5eSheet,
  emptyPf2eSheet,
  recommendedStatPriority,
  normalizeClassId,
  customBackgroundDataSchema,
  customRaceDataSchema,
  customSubraceDataSchema,
  resolveGrantedFeat,
  newEntityId,
  expectedCantripsKnown,
  expectedSlots,
  classProficiencies,
  SRD_WEAPONS,
  SRD_ARMOR,
  SRD_GEAR,
  resolveEquipmentEntry,
  classStartingEquipment,
  weaponDefaultAbility,
} from "shared";
import * as charactersApi from "../api/characters";
import { useDiceRoll } from "../dice/DiceRollContext";
import { useCustomContent } from "../hooks/useCustomContent";
import type { PickedSpell } from "../components/systems/WizardSpellbookPicker";
import { cardRaised } from "../styles";

const WizardSpellbookPicker = lazy(() =>
  import("../components/systems/WizardSpellbookPicker").then((m) => ({ default: m.WizardSpellbookPicker })),
);

type StatMethod = "roll" | "array" | "pointbuy" | "manual";

type Abilities = Record<Dnd5eAbility, number>;

const DEFAULT_ABILITIES: Abilities = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 };

// A no-op BuffEffect, for an inventory item with no toggleable effect (#166) -- most items.
const EMPTY_BUFF = {
  attackBonus: 0,
  attackDice: "",
  damageBonus: 0,
  damageDice: "",
  damageType: "",
  saveDice: "",
  consumption: "per-hit" as const,
  appliesToSpellAttacks: false,
  acBonus: 0,
  speedBonus: 0,
  speedMultiplier: 1,
  damageTypeOptions: [] as string[],
  flySpeed: 0,
};

export function CharacterCreationWizard({
  campaignId,
  onDone,
}: {
  campaignId: number | null;
  onDone: (characterId: number | null) => void;
}) {
  type WizardStep = "system" | "basics" | "equipment" | "abilities" | "spellbook" | "warlock" | "review";
  const [step, setStep] = useState<WizardStep>("system");
  // Empty class/race/background used to look selected as "Other (homebrew)", because an
  // unmatched value and an explicit homebrew choice were the same string. These flags
  // keep "not chosen yet" distinct from "I am typing a homebrew name".
  const [classMode, setClassMode] = useState<"pick" | "other">("pick");
  const [raceMode, setRaceMode] = useState<"pick" | "other">("pick");
  const [backgroundMode, setBackgroundMode] = useState<"pick" | "other">("pick");
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const { session } = useDiceRoll();
  const {
    classes: customClasses,
    races: customRaces,
    backgrounds: customBackgrounds,
    subraces: customSubraces,
    feats: customFeats,
    customItems,
  } = useCustomContent();

  // step 1
  const [name, setName] = useState("");
  const [system, setSystem] = useState<SystemId>("dnd5e");

  // step 2 (basics, 5e/pf2e)
  const [charClass, setCharClass] = useState("");
  const [raceOrAncestry, setRaceOrAncestry] = useState("");
  const [subrace, setSubrace] = useState("");
  const [background, setBackground] = useState("");
  const [level, setLevel] = useState(1);

  // step 3 (abilities)
  const [method, setMethod] = useState<StatMethod>("roll");
  const [abilities, setAbilities] = useState<Abilities>({ ...DEFAULT_ABILITIES });
  const [pool, setPool] = useState<number[]>([]);
  const [assignments, setAssignments] = useState<Partial<Record<Dnd5eAbility, number>>>({});
  const [rolling, setRolling] = useState(false);
  const [rollDetails, setRollDetails] = useState<string[]>([]);

  // spellbook (Wizard only)
  const [spellbookSpells, setSpellbookSpells] = useState<PickedSpell[]>([]);
  const [spellbookPickerOpen, setSpellbookPickerOpen] = useState(false);

  // warlock (Warlock only): starting cantrips (player choice, count from expectedCantripsKnown)
  // and Pact Boon (only relevant when starting at level >= 3, when the feature is already known).
  const [warlockCantrips, setWarlockCantrips] = useState<PickedSpell[]>([]);
  const [warlockCantripPickerOpen, setWarlockCantripPickerOpen] = useState(false);
  const [pactBoon, setPactBoon] = useState<"" | "chain" | "blade" | "tome">("");

  // review
  const [hpMax, setHpMax] = useState<string>("");
  const [notes, setNotes] = useState("");

  const isStructured = system === "dnd5e" || system === "pf2e";

  const pointsSpent = useMemo(
    () => DND5E_ABILITIES.reduce((sum, a) => sum + (DND5E_POINT_BUY_COSTS[abilities[a]] ?? 99), 0),
    [abilities],
  );

  const baseAbilities: Abilities = useMemo(() => {
    if (method === "roll" || method === "array") {
      const result = { ...DEFAULT_ABILITIES };
      for (const a of DND5E_ABILITIES) {
        if (assignments[a] !== undefined) result[a] = assignments[a]!;
      }
      return result;
    }
    return abilities;
  }, [method, abilities, assignments]);

  function raceBonusesFor(raceName: string): Partial<Record<Dnd5eAbility, number>> {
    if (system !== "dnd5e") return {};
    const custom = customRaces.find((r) => r.name.toLowerCase() === raceName.trim().toLowerCase());
    if (custom) return (custom.data as CustomRaceData).abilityBonuses;
    return SRD_RACES.find((r) => r.name.toLowerCase() === raceName.trim().toLowerCase())?.abilityBonuses ?? {};
  }

  const raceBonuses = useMemo(() => raceBonusesFor(raceOrAncestry), [raceOrAncestry, customRaces, system]);

  // Subraces whose parent matches the chosen race (SRD + approved/own-pending custom).
  const subraceOptions = useMemo(() => {
    if (system !== "dnd5e" || !raceOrAncestry.trim()) return [];
    const race = raceOrAncestry.trim().toLowerCase();
    const srd = SRD_SUBRACES.filter((s) => s.parentRace.toLowerCase() === race).map((s) => ({
      name: s.name,
      pending: false,
    }));
    const custom = customSubraces
      .filter((s) => (s.data as CustomSubraceData).parentRace.trim().toLowerCase() === race)
      .map((s) => ({ name: s.name, pending: s.status === "pending" }));
    return [...srd, ...custom];
  }, [system, raceOrAncestry, customSubraces]);

  function subraceBonusesFor(subraceName: string): Partial<Record<Dnd5eAbility, number>> {
    if (system !== "dnd5e" || !subraceName.trim()) return {};
    const custom = customSubraces.find((s) => s.name.toLowerCase() === subraceName.trim().toLowerCase());
    if (custom) return (custom.data as CustomSubraceData).abilityBonuses;
    return SRD_SUBRACES.find((s) => s.name.toLowerCase() === subraceName.trim().toLowerCase())?.abilityBonuses ?? {};
  }

  const subraceBonuses = useMemo(() => subraceBonusesFor(subrace), [subrace, customSubraces, system]);

  // Clear a stale subrace when the race changes so it can't be saved for a mismatched race.
  useEffect(() => {
    if (subrace && !subraceOptions.some((s) => s.name === subrace)) setSubrace("");
  }, [subraceOptions, subrace]);

  // Structured trait/mechanics data for the selected race/subrace (#124) -- from custom content
  // directly, or synthesized from the (much sparser) SRD entry so both sources share one
  // resolution path, the same pattern resolvedBackgroundData below already established.
  const resolvedRaceData = useMemo((): CustomRaceData | null => {
    if (system !== "dnd5e" || !raceOrAncestry.trim()) return null;
    const custom = customRaces.find((r) => r.name.toLowerCase() === raceOrAncestry.trim().toLowerCase());
    if (custom) return customRaceDataSchema.parse(custom.data);
    const srd = SRD_RACES.find((r) => r.name.toLowerCase() === raceOrAncestry.trim().toLowerCase());
    if (srd) {
      return customRaceDataSchema.parse({
        abilityBonuses: srd.abilityBonuses,
        speed: srd.speed,
        size: srd.size,
        languages: srd.languages,
        traits: srd.traits,
      });
    }
    return null;
  }, [system, raceOrAncestry, customRaces]);

  const resolvedSubraceData = useMemo((): CustomSubraceData | null => {
    if (system !== "dnd5e" || !subrace.trim()) return null;
    const custom = customSubraces.find((s) => s.name.toLowerCase() === subrace.trim().toLowerCase());
    if (custom) return customSubraceDataSchema.parse(custom.data);
    const srd = SRD_SUBRACES.find((s) => s.name.toLowerCase() === subrace.trim().toLowerCase());
    if (srd) {
      return customSubraceDataSchema.parse({
        parentRace: srd.parentRace,
        abilityBonuses: srd.abilityBonuses,
        speed: 0,
        traits: srd.traits,
      });
    }
    return null;
  }, [system, subrace, customSubraces]);

  // Flexible ASI (#124): "+2 to one ability of your choice, +1 to another" -- one ability pick per
  // resolvedRaceData.abilityBonusChoices slot. Reset whenever the race changes so a leftover pick
  // from a different race can't carry over or point past the end of a shorter/absent list.
  const [raceAbilityChoiceSel, setRaceAbilityChoiceSel] = useState<(Dnd5eAbility | "")[]>([]);
  useEffect(() => {
    setRaceAbilityChoiceSel(new Array(resolvedRaceData?.abilityBonusChoices.length ?? 0).fill(""));
  }, [raceOrAncestry, resolvedRaceData?.abilityBonusChoices.length]);

  function setRaceAbilityChoice(index: number, ability: Dnd5eAbility | "") {
    setRaceAbilityChoiceSel((prev) => prev.map((a, i) => (i === index ? ability : a)));
  }

  // Combined race + subrace ability bonuses -- fixed bonuses both stack on top of the base
  // scores, plus whichever ability each flexible-ASI slot above was pointed at.
  const raceAndSubraceBonuses = useMemo(() => {
    const combined: Partial<Record<Dnd5eAbility, number>> = { ...raceBonuses };
    for (const a of DND5E_ABILITIES) {
      const sub = subraceBonuses[a];
      if (sub) combined[a] = (combined[a] ?? 0) + sub;
    }
    (resolvedRaceData?.abilityBonusChoices ?? []).forEach((choice, i) => {
      const ability = raceAbilityChoiceSel[i];
      if (ability) combined[ability] = (combined[ability] ?? 0) + choice.amount;
    });
    return combined;
  }, [raceBonuses, subraceBonuses, resolvedRaceData, raceAbilityChoiceSel]);

  const raceAbilityChoicesComplete = raceAbilityChoiceSel.every((a) => a !== "");

  const statPriority = useMemo(
    () => (system === "dnd5e" ? recommendedStatPriority(charClass) : null),
    [system, charClass],
  );

  const isWizardClass = system === "dnd5e" && normalizeClassId(charClass) === "wizard";
  const isWarlockClass = system === "dnd5e" && normalizeClassId(charClass) === "warlock";
  const warlockCantripsExpected = expectedCantripsKnown("Warlock", level) ?? 2;

  // Background entries store skill proficiencies either as ids (SRD data) or as
  // human-typed names (custom content) -- resolve either against the skill list.
  function resolveSkillId(value: string): string | undefined {
    const trimmed = value.trim().toLowerCase();
    return DND5E_SKILLS.find((s) => s.id === trimmed || s.name.toLowerCase() === trimmed)?.id;
  }

  // Structured grant data for the selected background -- from custom content directly, or
  // synthesized from the (much sparser) SRD entry so both sources share one resolution path.
  const resolvedBackgroundData = useMemo((): CustomBackgroundData | null => {
    if (system !== "dnd5e" || !background.trim()) return null;
    const custom = customBackgrounds.find((b) => b.name.toLowerCase() === background.trim().toLowerCase());
    if (custom) return customBackgroundDataSchema.parse(custom.data);
    const srd = SRD_BACKGROUNDS.find((b) => b.name.toLowerCase() === background.trim().toLowerCase());
    if (srd) {
      return customBackgroundDataSchema.parse({
        skills: { fixed: srd.skillProficiencies },
        feature: { name: srd.feature },
      });
    }
    return null;
  }, [system, background, customBackgrounds]);

  const backgroundFixedSkillIds = useMemo(
    () => (resolvedBackgroundData?.skills.fixed ?? []).map(resolveSkillId).filter((id): id is string => id !== undefined),
    [resolvedBackgroundData],
  );

  const backgroundSkillNames = useMemo(
    () => backgroundFixedSkillIds.map((id) => DND5E_SKILLS.find((s) => s.id === id)?.name ?? id),
    [backgroundFixedSkillIds],
  );

  // Player selections for each of the background's choice slots -- reset whenever the chosen
  // background changes so a leftover pick from a previous background can't carry over.
  const [bgSkillChoiceSel, setBgSkillChoiceSel] = useState<string[][]>([]);
  const [bgToolChoiceSel, setBgToolChoiceSel] = useState<string[][]>([]);
  const [bgLanguageSel, setBgLanguageSel] = useState<string[]>([]);
  const [bgVariantSel, setBgVariantSel] = useState<string[]>([]);

  useEffect(() => {
    setBgSkillChoiceSel([]);
    setBgToolChoiceSel([]);
    setBgLanguageSel([]);
    setBgVariantSel([]);
  }, [background]);

  // Class-granted skill proficiencies the player chooses (SRD "choose N from list"); reset when
  // the class changes so a leftover pick from a different class can't carry over.
  const [classSkillSel, setClassSkillSel] = useState<string[]>([]);
  useEffect(() => {
    setClassSkillSel([]);
  }, [charClass]);

  function skillChoiceOptions(choice: NonNullable<typeof resolvedBackgroundData>["skills"]["choices"][number]) {
    if (choice.from.kind === "list") {
      return choice.from.skillIds.map(resolveSkillId).filter((id): id is string => id !== undefined);
    }
    if (choice.from.kind === "ability") {
      return DND5E_SKILLS.filter((s) => choice.from.kind === "ability" && choice.from.abilities.includes(s.ability)).map(
        (s) => s.id,
      );
    }
    return DND5E_SKILLS.map((s) => s.id);
  }

  function toggleSkillChoice(rowIndex: number, count: number, skillId: string) {
    setBgSkillChoiceSel((prev) => {
      const next = prev.slice();
      const current = next[rowIndex] ?? [];
      if (current.includes(skillId)) {
        next[rowIndex] = current.filter((id) => id !== skillId);
      } else if (current.length < count) {
        next[rowIndex] = [...current, skillId];
      } else {
        next[rowIndex] = current;
      }
      return next;
    });
  }

  function toggleToolChoice(rowIndex: number, count: number, option: string) {
    setBgToolChoiceSel((prev) => {
      const next = prev.slice();
      const current = next[rowIndex] ?? [];
      if (current.includes(option)) {
        next[rowIndex] = current.filter((o) => o !== option);
      } else if (current.length < count) {
        next[rowIndex] = [...current, option];
      } else {
        next[rowIndex] = current;
      }
      return next;
    });
  }

  function toggleLanguage(count: number, lang: string) {
    setBgLanguageSel((prev) => {
      if (prev.includes(lang)) return prev.filter((l) => l !== lang);
      if (prev.length < count) return [...prev, lang];
      return prev;
    });
  }

  // Tables are independent (#180): picking in one must never touch a selection already made in
  // another (Far Traveler's "reason" and "homeland" tables are chosen separately). Scoped by which
  // variant ids belong to *this* table -- everything selected outside it passes through untouched.
  function toggleVariant(table: { pickCount: number; variants: { id: string }[] }, variantId: string) {
    const tableIds = new Set(table.variants.map((v) => v.id));
    setBgVariantSel((prev) => {
      const outside = prev.filter((id) => !tableIds.has(id));
      const inside = prev.filter((id) => tableIds.has(id));
      if (inside.includes(variantId)) return [...outside, ...inside.filter((id) => id !== variantId)];
      if (table.pickCount <= 1) return [...outside, variantId];
      if (inside.length < table.pickCount) return [...outside, ...inside, variantId];
      return prev;
    });
  }

  const backgroundChoicesComplete = useMemo(() => {
    if (!resolvedBackgroundData) return true;
    const skillOk = resolvedBackgroundData.skills.choices.every(
      (c, i) => (bgSkillChoiceSel[i]?.length ?? 0) === c.count,
    );
    const toolOk = resolvedBackgroundData.tools.choices.every((c, i) => (bgToolChoiceSel[i]?.length ?? 0) === c.count);
    const langOk = bgLanguageSel.length === resolvedBackgroundData.languages.anyCount;
    // Every table with an actual pick requirement must be satisfied independently -- a
    // pickCount: 0 (reference-only) table has nothing to check.
    const variantOk = resolvedBackgroundData.variantTables.every((t) => {
      if (t.pickCount === 0) return true;
      const picked = bgVariantSel.filter((id) => t.variants.some((v) => v.id === id)).length;
      return picked === t.pickCount;
    });
    return skillOk && toolOk && langOk && variantOk;
  }, [resolvedBackgroundData, bgSkillChoiceSel, bgToolChoiceSel, bgLanguageSel, bgVariantSel]);

  const backgroundGrantSkillIds = useMemo(
    () => Array.from(new Set([...backgroundFixedSkillIds, ...bgSkillChoiceSel.flat()])),
    [backgroundFixedSkillIds, bgSkillChoiceSel],
  );

  // Class proficiencies (SRD) for the chosen class -- null for custom/homebrew classes.
  const classProfs = useMemo(() => (system === "dnd5e" ? classProficiencies(charClass) : null), [system, charClass]);

  // Class skill options exclude anything the background already grants (RAW: a class and
  // background that would overlap force a different choice), so the player can't double up.
  const classSkillOptions = useMemo(
    () => (classProfs ? classProfs.skillChoices.filter((id) => !backgroundGrantSkillIds.includes(id)) : []),
    [classProfs, backgroundGrantSkillIds],
  );

  // If a background change (picked after class skills were already chosen) newly overlaps with
  // one of those picks, its checkbox disappears from classSkillOptions above -- prune it from the
  // selection too, or it stays silently counted toward classChoicesComplete while invisible, and
  // create()'s merge with backgroundGrantSkillIds would then dedupe it away, granting the
  // character fewer skills than the class actually allows.
  useEffect(() => {
    setClassSkillSel((prev) => prev.filter((id) => classSkillOptions.includes(id)));
  }, [classSkillOptions]);

  function toggleClassSkill(skillId: string) {
    if (!classProfs) return;
    setClassSkillSel((prev) => {
      if (prev.includes(skillId)) return prev.filter((id) => id !== skillId);
      if (prev.length < classProfs.skillChoiceCount) return [...prev, skillId];
      return prev;
    });
  }

  // Clamped to the options actually available: an over-eager custom background can grant enough
  // fixed skills to shrink classSkillOptions below skillChoiceCount, and requiring the full count
  // in that case would be unsatisfiable -- deadlocking the wizard with no way to proceed.
  const classSkillRequiredCount = classProfs ? Math.min(classProfs.skillChoiceCount, classSkillOptions.length) : 0;
  const classChoicesComplete = !classProfs || classSkillSel.length === classSkillRequiredCount;

  const classKnown =
    DND5E_CLASSES.some((c) => c.name.toLowerCase() === charClass.trim().toLowerCase()) ||
    customClasses.some((c) => c.name.toLowerCase() === charClass.trim().toLowerCase());
  const raceKnown =
    SRD_RACES.some((r) => r.name.toLowerCase() === raceOrAncestry.trim().toLowerCase()) ||
    customRaces.some((r) => r.name.toLowerCase() === raceOrAncestry.trim().toLowerCase());
  const backgroundKnown =
    SRD_BACKGROUNDS.some((b) => b.name.toLowerCase() === background.trim().toLowerCase()) ||
    customBackgrounds.some((b) => b.name.toLowerCase() === background.trim().toLowerCase());

  function pickerValue(value: string, known: boolean, mode: "pick" | "other"): string {
    if (mode === "other" || (value.trim() !== "" && !known)) return "__other__";
    return known ? value : "";
  }

  function chooseListed(value: string, setMode: (mode: "pick" | "other") => void, setValue: (value: string) => void) {
    if (value === "__other__") {
      setMode("other");
      setValue("");
    } else {
      setMode("pick");
      setValue(value);
    }
  }

  // A blank class/race/background used to count as "done" whenever the SRD lookup returned
  // nothing, so Next was enabled before the player had chosen anything.
  const identityComplete =
    !isStructured ||
    (charClass.trim() !== "" && raceOrAncestry.trim() !== "" && (system !== "dnd5e" || background.trim() !== ""));

  // Starting equipment (#156-161) -- SRD data for an SRD class, or the custom class's own
  // authored equivalent (#158, same shape). null for a class name that resolves to neither
  // (freeform text, or not yet chosen), same as classProfs above.
  const resolvedClassStartingEquipment = useMemo((): ClassStartingEquipment | null => {
    if (system !== "dnd5e" || !charClass.trim()) return null;
    const custom = customClasses.find((c) => c.name.toLowerCase() === charClass.trim().toLowerCase());
    if (custom) {
      const d = custom.data as { startingEquipment?: ClassStartingEquipment };
      return d.startingEquipment ?? { fixed: [], choices: [] };
    }
    return classStartingEquipment(charClass);
  }, [system, charClass, customClasses]);

  const hasEquipmentStep =
    !!resolvedClassStartingEquipment &&
    (resolvedClassStartingEquipment.fixed.length > 0 || resolvedClassStartingEquipment.choices.length > 0);

  // One selected option index (as a string, "" = unpicked) per equipment choice, index-aligned
  // with resolvedClassStartingEquipment.choices -- same convention as classSkillSel, reset when
  // the class changes so a leftover pick from a different class's choice list can't carry over.
  const [classEquipmentChoiceSel, setClassEquipmentChoiceSel] = useState<string[]>([]);
  useEffect(() => {
    setClassEquipmentChoiceSel([]);
  }, [charClass]);

  const equipmentChoicesComplete =
    !resolvedClassStartingEquipment || resolvedClassStartingEquipment.choices.every((_, i) => classEquipmentChoiceSel[i] !== undefined && classEquipmentChoiceSel[i] !== "");

  /** Every EquipmentEntry the class grants at creation: the fixed grants plus whichever option was
   * picked for each choice. Empty array (not blocking) for an unresolved choice -- the Next button
   * on the equipment step is what actually enforces equipmentChoicesComplete. */
  const classEquipmentEntries = useMemo((): EquipmentEntry[] => {
    if (!resolvedClassStartingEquipment) return [];
    const fromChoices = resolvedClassStartingEquipment.choices.flatMap((choice: EquipmentChoice, i) => {
      const idx = Number(classEquipmentChoiceSel[i]);
      return Number.isInteger(idx) ? (choice.options[idx]?.items ?? []) : [];
    });
    return [...resolvedClassStartingEquipment.fixed, ...fromChoices];
  }, [resolvedClassStartingEquipment, classEquipmentChoiceSel]);

  // Running total weight for the equipment step, resolving packs into their real contents (#156)
  // the same way classEquipmentGrants() does for the final sheet.
  const classEquipmentWeight = useMemo(
    () => classEquipmentEntries.reduce((sum, e) => sum + resolveEquipmentEntry(e, findCustomItem).reduce((s, r) => s + r.weight * r.quantity, 0), 0),
    [classEquipmentEntries, customItems],
  );

  // Text lines for the class's fixed (non-skill, non-save) proficiencies, for proficienciesText.
  /** Resolves a visible custom "item" by the bare (unprefixed) id resolveEquipmentEntry passes in
   * -- shared to compare custom content ids (number) against the string id resolveEquipmentEntry
   * works with. */
  function findCustomItem(id: string) {
    return customItems.find((ci) => String(ci.id) === id);
  }

  /** Selects option index `optionIndex` for equipment choice `choiceIndex`; pads with "" so a pick
   * on a later choice doesn't crash on a not-yet-touched earlier one. */
  function setClassEquipmentChoice(choiceIndex: number, optionIndex: number) {
    setClassEquipmentChoiceSel((prev) => {
      const next = [...prev];
      while (next.length <= choiceIndex) next.push("");
      next[choiceIndex] = String(optionIndex);
      return next;
    });
  }

  /** Display name for an EquipmentEntry's itemId, for the equipment step's read-only fixed-items
   * list -- an SRD weapon/armor/gear name, or a visible custom item's name. */
  function itemDisplayName(itemId: string): string {
    if (itemId.startsWith("custom-")) {
      const custom = findCustomItem(itemId.slice("custom-".length));
      if (custom) return custom.name;
    }
    return SRD_WEAPONS.find((w) => w.id === itemId)?.name ?? SRD_ARMOR.find((a) => a.id === itemId)?.name ?? SRD_GEAR.find((g) => g.id === itemId)?.name ?? itemId;
  }

  /** Best-effort name match for a background's free-text equipment item against an SRD weapon/
   * armor/gear name or a visible custom item -- most background equipment text is prose ("a
   * belt pouch containing 15 gp") that will never match, and stays an inert plain-name item
   * exactly as before; anything typed as an exact item name now resolves to real weight/AC/damage
   * data via resolveEquipmentEntry instead of landing inert. */
  function resolveBackgroundItemId(name: string): string | null {
    const key = name.trim().toLowerCase();
    if (!key) return null;
    const weapon = SRD_WEAPONS.find((w) => w.name.toLowerCase() === key);
    if (weapon) return weapon.id;
    const armor = SRD_ARMOR.find((a) => a.name.toLowerCase() === key);
    if (armor) return armor.id;
    const gear = SRD_GEAR.find((g) => g.name.toLowerCase() === key);
    if (gear) return gear.id;
    const custom = customItems.find((i) => i.name.trim().toLowerCase() === key);
    if (custom) return `custom-${custom.id}`;
    return null;
  }

  function classProficiencyLines(): string[] {
    if (!classProfs) return [];
    const lines: string[] = [];
    if (classProfs.armor.length) lines.push(`Armor: ${classProfs.armor.join(", ")}`);
    if (classProfs.weapons.length) lines.push(`Weapons: ${classProfs.weapons.join(", ")}`);
    if (classProfs.tools.length) lines.push(`Tools: ${classProfs.tools.join(", ")}`);
    return lines;
  }

  // Everything from the background that isn't a skill proficiency (tools/languages as text,
  // the feature + any chosen variants as structured feature entries, equipment as items/currency).
  function backgroundGrants() {
    const data = resolvedBackgroundData;
    if (!data) {
      return {
        proficienciesText: "",
        features: [] as ReturnType<typeof emptyDnd5eSheet>["features"],
        items: [] as ReturnType<typeof emptyDnd5eSheet>["items"],
        startingCurrency: emptyDnd5eSheet().currency,
        feats: [] as ReturnType<typeof emptyDnd5eSheet>["feats"],
        grantedSpells: [] as ReturnType<typeof emptyDnd5eSheet>["spells"],
      };
    }

    const toolNames = [...data.tools.fixed, ...bgToolChoiceSel.flat()];
    const languageNames = [...data.languages.fixed, ...bgLanguageSel];
    const profLines: string[] = [];
    if (toolNames.length) profLines.push(`Tool Proficiencies: ${toolNames.join(", ")}`);
    if (languageNames.length) profLines.push(`Languages: ${languageNames.join(", ")}`);

    const features: ReturnType<typeof emptyDnd5eSheet>["features"] = [];
    for (const feature of data.features) {
      features.push({
        id: `bg-feature-${feature.id}-${crypto.randomUUID()}`,
        name: feature.name,
        description: feature.description,
        abilityBonuses: feature.abilityBonuses,
        acBonus: feature.acBonus,
        attackBonus: feature.attackBonus,
        damageBonus: feature.damageBonus,
        spellDCBonus: feature.spellDCBonus,
        spellAttackBonus: feature.spellAttackBonus,
        saveBonus: feature.saveBonus,
        initiativeBonus: feature.initiativeBonus,
        skillProficiencies: feature.skillProficiencies,
        optionalAttackModifier: feature.optionalAttackModifier,
        damageAbilityBonus: feature.damageAbilityBonus,
        hpBonusPerLevel: feature.hpBonusPerLevel,
        speedBonus: feature.speedBonus,
        savingThrowProficiencies: feature.savingThrowProficiencies,
        grantsCompanion: feature.grantsCompanion,
        darkvisionFeet: feature.darkvisionFeet,
        naturalArmorAllowsLightArmor: feature.naturalArmorAllowsLightArmor,
        companionKind: feature.companionKind,
        companionMaxCR: feature.companionMaxCR,
      });
    }
    const allVariants = data.variantTables.flatMap((t) => t.variants);
    for (const variantId of bgVariantSel) {
      const variant = allVariants.find((v) => v.id === variantId);
      if (!variant) continue;
      features.push({
        id: `bg-variant-${variant.id}-${crypto.randomUUID()}`,
        name: variant.title,
        description: variant.description,
        abilityBonuses: {},
        skillProficiencies: [],
        acBonus: 0,
        attackBonus: 0,
        damageBonus: 0,
        spellDCBonus: 0,
        spellAttackBonus: 0,
        saveBonus: 0,
        initiativeBonus: 0,
        hpBonusPerLevel: 0,
        speedBonus: 0,
        savingThrowProficiencies: [],
        grantsCompanion: false,
        naturalArmorAllowsLightArmor: false,
        companionKind: "monster",
      });
    }

    // Best-effort resolved (#156-161): an exact-name match against SRD/custom items gets real
    // weight/AC/damage data (and a pack expands into its contents); prose that doesn't match
    // stays an inert plain-name item, same as before this resolver existed.
    const items: ReturnType<typeof emptyDnd5eSheet>["items"] = data.equipment.items.flatMap((name, i) => {
      const itemId = resolveBackgroundItemId(name);
      if (!itemId) {
        return [
          {
            id: `bg-item-${crypto.randomUUID()}-${i}`,
            name,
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
        initiativeBonus: 0,
            armor: undefined,
            requiresAttunement: false,
            attuned: false,
            value: 0,
            grantedResistances: [],
            toggledEffect: EMPTY_BUFF,
          },
        ];
      }
      return resolveEquipmentEntry({ itemId, quantity: 1 }, findCustomItem).map((r) => ({
        id: `bg-item-${crypto.randomUUID()}`,
        name: r.name,
        quantity: r.quantity,
        weight: r.weight,
        notes: r.notes,
        equipped: false,
        abilityBonuses: {},
        abilityScoreSetTo: r.abilityScoreSetTo,
        maxCharges: r.maxCharges,
        chargeCost: r.chargeCost,
        chargeRecharge: r.chargeRecharge,
        acBonus: 0,
        saveBonus: r.saveBonus,
        armor: r.armor,
        requiresAttunement: r.requiresAttunement,
        attuned: false,
        value: r.value,
        grantedResistances: r.grantedResistances,
        toggledEffect: r.toggledEffect,
      }));
    });

    // Feats the background grants outright (#126) -- resolved once at creation, same as every
    // other background grant here; a reference that no longer resolves (e.g. a deleted custom
    // feat) is silently skipped rather than blocking character creation.
    const feats: ReturnType<typeof emptyDnd5eSheet>["feats"] = [];
    const grantedSpells: ReturnType<typeof emptyDnd5eSheet>["spells"] = [];
    for (const ref of data.grantedFeats) {
      const resolved = resolveGrantedFeat(ref, customFeats);
      if (!resolved) continue;
      const featId = newEntityId("bg-feat");
      feats.push({
        id: featId,
        name: resolved.name,
        description: resolved.description,
        abilityBonuses: resolved.abilityBonuses,
        acBonus: resolved.acBonus,
        attackBonus: resolved.attackBonus,
        damageBonus: resolved.damageBonus,
        spellDCBonus: resolved.spellDCBonus,
        spellAttackBonus: resolved.spellAttackBonus,
        saveBonus: resolved.saveBonus,
        initiativeBonus: resolved.initiativeBonus,
        skillProficiencies: resolved.skillProficiencies,
        hpBonusPerLevel: resolved.hpBonusPerLevel,
        speedBonus: resolved.speedBonus,
        savingThrowProficiencies: resolved.savingThrowProficiencies,
        grantsCompanion: resolved.grantsCompanion,
        naturalArmorAllowsLightArmor: resolved.naturalArmorAllowsLightArmor,
        companionKind: resolved.companionKind,
        companionMaxCR: resolved.companionMaxCR,
      });
      // Same feat-spell-${feat.id}-${i} tagging addFeat() uses on the sheet, so removing this
      // feat later still cleans up the spells it granted.
      resolved.grantedSpells.forEach((gs, i) => {
        grantedSpells.push({
          id: `feat-spell-${featId}-${i}`,
          srdId: gs.srdId,
          name: gs.name,
          level: gs.level,
          prepared: false,
          atWill: gs.atWill,
        });
      });
    }

    return { proficienciesText: profLines.join("\n"), features, items, startingCurrency: data.equipment.startingCurrency, feats, grantedSpells };
  }

  // Class-granted starting equipment (#156-161): the fixed items plus whichever option was picked
  // for each choice (classEquipmentEntries), resolved into real inventory items via
  // resolveEquipmentEntry -- a pack expands into its contents rather than landing as one opaque
  // row. Armor/shields are auto-equipped, and every resolved weapon gets an Attacks row using the
  // same RAW weaponDefaultAbility logic as the sheet's own "Add to Attacks" button, so a Rogue
  // created here already has the Rapier and Shortbow attacking correctly -- ammunition (arrows,
  // bolts) never gets a row since gear-only items have no `.weapon`.
  function classEquipmentGrants() {
    const items: ReturnType<typeof emptyDnd5eSheet>["items"] = [];
    const attacks: ReturnType<typeof emptyDnd5eSheet>["attacks"] = [];
    for (const entry of classEquipmentEntries) {
      for (const r of resolveEquipmentEntry(entry, findCustomItem)) {
        items.push({
          id: `class-item-${crypto.randomUUID()}`,
          name: r.name,
          quantity: r.quantity,
          weight: r.weight,
          notes: r.notes,
          equipped: !!r.armor,
          abilityBonuses: {},
          abilityScoreSetTo: r.abilityScoreSetTo,
          maxCharges: r.maxCharges,
          chargeCost: r.chargeCost,
          chargeRecharge: r.chargeRecharge,
          acBonus: 0,
          saveBonus: r.saveBonus,
          armor: r.armor,
          requiresAttunement: r.requiresAttunement,
          attuned: false,
          value: r.value,
          grantedResistances: r.grantedResistances,
          toggledEffect: r.toggledEffect,
        });
        if (r.weapon) {
          attacks.push({
            id: `atk-${crypto.randomUUID()}`,
            name: r.name,
            ability: weaponDefaultAbility(r.weapon.properties, r.weapon.range ?? "", finalAbilities.str, finalAbilities.dex),
            magicBonus: r.weapon.magicBonus,
            damageDice: r.weapon.damageDice,
            damageType: r.weapon.damageType,
          });
        }
      }
    }
    return { items, attacks };
  }

  // Everything race/subrace traits grant beyond ability bonuses (#124): speed, darkvision,
  // damage resistances, and any spells the traits grant outright (e.g. a Tiefling's Infernal
  // Legacy) -- same one-shot-at-creation resolution as backgroundGrants() above. Race and subrace
  // traits are combined into one pool since a subrace's traits (e.g. Drow's Superior Darkvision)
  // are just as mechanical as the parent race's.
  function raceGrants() {
    if (!resolvedRaceData) {
      return {
        speed: 30,
        darkvisionFeet: 0,
        damageResistances: [] as string[],
        features: [] as ReturnType<typeof emptyDnd5eSheet>["features"],
        grantedSpells: [] as ReturnType<typeof emptyDnd5eSheet>["spells"],
      };
    }
    const allTraits = [...resolvedRaceData.traits, ...(resolvedSubraceData?.traits ?? [])];
    const features: ReturnType<typeof emptyDnd5eSheet>["features"] = [];
    const grantedSpells: ReturnType<typeof emptyDnd5eSheet>["spells"] = [];
    let darkvisionFeet = 0;
    let climbSpeed: number | undefined;
    let swimSpeed: number | undefined;
    let flySpeed: number | undefined;
    let burrowSpeed: number | undefined;
    const damageResistances = new Set<string>();
    for (const trait of allTraits) {
      features.push({
        id: `race-trait-${trait.id}-${crypto.randomUUID()}`,
        name: trait.name,
        description: trait.description,
        abilityBonuses: trait.abilityBonuses,
        acBonus: trait.acBonus,
        attackBonus: trait.attackBonus,
        damageBonus: trait.damageBonus,
        spellDCBonus: trait.spellDCBonus,
        spellAttackBonus: trait.spellAttackBonus,
        saveBonus: trait.saveBonus,
        initiativeBonus: trait.initiativeBonus,
        skillProficiencies: trait.skillProficiencies,
        optionalAttackModifier: trait.optionalAttackModifier,
        damageAbilityBonus: trait.damageAbilityBonus,
        hpBonusPerLevel: trait.hpBonusPerLevel,
        speedBonus: trait.speedBonus,
        savingThrowProficiencies: trait.savingThrowProficiencies,
        naturalArmorBase: trait.naturalArmorBase,
        naturalArmorAbility: trait.naturalArmorAbility,
        naturalArmorAllowsLightArmor: trait.naturalArmorAllowsLightArmor,
        companionKind: trait.companionKind,
        companionMaxCR: trait.companionMaxCR,
        grantsCompanion: trait.grantsCompanion,
      });
      darkvisionFeet = Math.max(darkvisionFeet, trait.darkvisionFeet);
      if (trait.climbSpeed) climbSpeed = Math.max(climbSpeed ?? 0, trait.climbSpeed);
      if (trait.swimSpeed) swimSpeed = Math.max(swimSpeed ?? 0, trait.swimSpeed);
      if (trait.flySpeed) flySpeed = Math.max(flySpeed ?? 0, trait.flySpeed);
      if (trait.burrowSpeed) burrowSpeed = Math.max(burrowSpeed ?? 0, trait.burrowSpeed);
      for (const r of trait.damageResistances) damageResistances.add(r);
      // Same feat-spell-${feat.id}-${i} tagging addFeat()/backgroundGrants() use, so removing
      // this trait's source race later would clean up the same way (traits aren't individually
      // removable post-creation today, but the tag keeps the convention consistent). The same
      // id shape lets levelUp() (Dnd5eSheet.tsx) recognize "already granted" and re-check for
      // newly-unlocked ones -- only what's already available at the creation level gets seeded
      // here; anything gated behind a higher minLevel is picked up later at level-up instead.
      trait.grantedSpells.forEach((gs, i) => {
        if (gs.minLevel && level < gs.minLevel) return;
        grantedSpells.push({
          id: `race-trait-spell-${trait.id}-${i}`,
          srdId: gs.srdId,
          name: gs.name,
          level: gs.castAtLevel ?? gs.level,
          prepared: false,
          atWill: gs.atWill,
        });
      });
    }
    // A subrace's own speed override (nonzero) wins over the parent race's; 0/unset means inherit.
    const speed = resolvedSubraceData?.speed || resolvedRaceData.speed;
    return {
      speed,
      darkvisionFeet,
      climbSpeed,
      swimSpeed,
      flySpeed,
      burrowSpeed,
      damageResistances: Array.from(damageResistances),
      features,
      grantedSpells,
    };
  }

  // The racial (race + subrace) ability bonuses are applied on top of the base scores from
  // whichever generation method was used — this combined value is what
  // actually gets saved as the character's abilities.
  const finalAbilities: Abilities = useMemo(() => {
    const result = { ...baseAbilities };
    for (const a of DND5E_ABILITIES) {
      result[a] = baseAbilities[a] + (raceAndSubraceBonuses[a] ?? 0);
    }
    return result;
  }, [baseAbilities, raceAndSubraceBonuses]);

  // "Ability modifier + level" spells prepared by default at creation, min 1.
  const wizardPrepCap = Math.max(1, abilityModifier(finalAbilities.int) + level);

  const assignmentComplete = DND5E_ABILITIES.every((a) => assignments[a] !== undefined);

  async function rollStats() {
    setRolling(true);
    setError(null);
    try {
      // All six rolls join one session/modal (#138) rather than popping six dialogs in a row --
      // the die groups accumulate live in the same box as the loop runs.
      const { totals, details } = await session(null, "Ability scores", async (roll) => {
        const totals: number[] = [];
        const details: string[] = [];
        for (let i = 0; i < 6; i++) {
          const r = await roll("4d6kh3", `Ability score roll ${i + 1}`);
          totals.push(r.total);
          details.push(r.breakdown);
        }
        return { totals, details };
      });
      setPool(totals);
      setRollDetails(details);
      setAssignments({});
    } catch (err) {
      setError(err instanceof Error ? err.message : "Rolling failed");
    } finally {
      setRolling(false);
    }
  }

  function selectMethod(m: StatMethod) {
    setMethod(m);
    setAssignments({});
    setRollDetails([]);
    if (m === "array") setPool([...DND5E_STANDARD_ARRAY]);
    else if (m === "roll") setPool([]);
    else if (m === "pointbuy") setAbilities({ str: 8, dex: 8, con: 8, int: 8, wis: 8, cha: 8 });
    else setAbilities({ ...DEFAULT_ABILITIES });
  }

  // Values still assignable: pool minus already-assigned (by count)
  function availableFor(ability: Dnd5eAbility): number[] {
    const used = new Map<number, number>();
    for (const a of DND5E_ABILITIES) {
      if (a !== ability && assignments[a] !== undefined) {
        used.set(assignments[a]!, (used.get(assignments[a]!) ?? 0) + 1);
      }
    }
    const avail: number[] = [];
    const seen = new Map<number, number>();
    for (const v of pool) {
      seen.set(v, (seen.get(v) ?? 0) + 1);
      if (seen.get(v)! > (used.get(v) ?? 0) && !avail.includes(v)) avail.push(v);
    }
    return avail.sort((a, b) => b - a);
  }

  function hitDieForClass(className: string): number | undefined {
    const custom = customClasses.find((c) => c.name.toLowerCase() === className.trim().toLowerCase());
    if (custom) return (custom.data as { hitDie: number }).hitDie;
    return DND5E_CLASSES.find((c) => c.name.toLowerCase() === className.trim().toLowerCase())?.hitDie;
  }

  const suggestedHp = useMemo(() => {
    if (system !== "dnd5e") return null;
    const hitDie = hitDieForClass(charClass);
    if (hitDie === undefined) return null;
    return hitDie + abilityModifier(finalAbilities.con);
  }, [system, charClass, finalAbilities, customClasses]);

  async function create() {
    setCreating(true);
    setError(null);
    try {
      let sheetData: unknown;
      if (system === "dnd5e") {
        const grants = backgroundGrants();
        const classEquipment = classEquipmentGrants();
        const race = raceGrants();
        // Merge class + background grants: skill proficiencies (deduped), and class armor/weapon/
        // tool lines above the background's tool/language lines in proficienciesText.
        const mergedSkillIds = Array.from(new Set([...backgroundGrantSkillIds, ...classSkillSel]));
        const proficienciesText = [...classProficiencyLines(), grants.proficienciesText]
          .filter((s) => s.length > 0)
          .join("\n");
        sheetData = {
          ...emptyDnd5eSheet(),
          class: charClass,
          race: raceOrAncestry,
          subrace,
          background,
          level,
          abilities: finalAbilities,
          speed: race.speed,
          darkvisionFeet: race.darkvisionFeet,
          climbSpeed: race.climbSpeed,
          swimSpeed: race.swimSpeed,
          flySpeed: race.flySpeed,
          burrowSpeed: race.burrowSpeed,
          damageResistances: race.damageResistances,
          saveProficiencies: classProfs?.savingThrows ?? [],
          skillProficiencies: mergedSkillIds,
          proficienciesText,
          // Race/subrace trait features (#124) precede the background's, matching the order the
          // sheet's own Race/Background fields appear in.
          features: [...race.features, ...grants.features],
          items: [...grants.items, ...classEquipment.items],
          attacks: classEquipment.attacks,
          feats: grants.feats,
          currency: grants.startingCurrency,
          hitDice: hitDieForClass(charClass) !== undefined ? `${level}d${hitDieForClass(charClass)}` : "",
          hitDiceTotal: level,
          hitDiceAvailable: level,
          // Level-1 entry only (die-only, CON excluded) -- matches suggestedHp's formula and
          // seeds computeHpMax() for later level-ups; starting above level 1 doesn't backfill
          // history for the skipped levels, same simplification already made for suggestedHp.
          hpDiceHistory: hitDieForClass(charClass) !== undefined ? [hitDieForClass(charClass)!] : [],
          spellcastingAbility: isWizardClass ? "int" : isWarlockClass ? "cha" : "",
          spells: [
            ...(isWizardClass
              ? spellbookSpells.map((s, i) => ({
                  id: `spell-${crypto.randomUUID()}-${i}`,
                  srdId: s.id,
                  name: s.name,
                  level: s.level,
                  prepared: i < wizardPrepCap,
                }))
              : isWarlockClass
                ? warlockCantrips.map((s, i) => ({
                    id: `spell-${crypto.randomUUID()}-${i}`,
                    srdId: s.id,
                    name: s.name,
                    level: 0,
                    prepared: false,
                  }))
                : []),
            // A background-granted feat's own fixed spells (#126) -- e.g. Magic Initiate granted
            // outright by a background rather than picked later on the sheet.
            ...grants.grantedSpells,
            // A race/subrace trait's own granted spells (#124) -- e.g. a Tiefling's Infernal Legacy.
            ...race.grantedSpells,
          ],
          // Pact Magic slots are fixed by level (no player choice, unlike which cantrips/spells
          // are known) -- seed them from the same table the sheet's "Set to expected" button uses,
          // so a Warlock isn't created with an empty Spell slots block.
          spellSlots: isWarlockClass
            ? Object.entries(expectedSlots("Warlock", level)).map(([lvl, total]) => ({
                level: Number(lvl),
                total,
                available: total,
              }))
            : [],
          pactBoon: isWarlockClass && level >= 3 ? pactBoon : "",
        };
      } else if (system === "pf2e") {
        sheetData = {
          ...emptyPf2eSheet(),
          class: charClass,
          ancestry: raceOrAncestry,
          background,
          level,
          abilities: finalAbilities,
        };
      } else {
        sheetData = [];
      }

      const hp = hpMax === "" ? null : Number(hpMax);
      const character = await charactersApi.createCharacter({
        campaignId,
        name,
        system,
        hpCurrent: hp,
        hpMax: hp,
        notes: notes || undefined,
        sheetData,
      });
      onDone(character.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create character");
    } finally {
      setCreating(false);
    }
  }

  const wizardSteps: { id: WizardStep; label: string }[] = [
    { id: "system", label: "Start" },
    ...(isStructured ? [{ id: "basics" as const, label: "Basics" }] : []),
    ...(hasEquipmentStep ? [{ id: "equipment" as const, label: "Gear" }] : []),
    ...(isStructured ? [{ id: "abilities" as const, label: "Scores" }] : []),
    ...(isWizardClass ? [{ id: "spellbook" as const, label: "Spellbook" }] : []),
    ...(isWarlockClass ? [{ id: "warlock" as const, label: "Pact" }] : []),
    { id: "review", label: "Review" },
  ];
  const wizardIndex = Math.max(0, wizardSteps.findIndex((s) => s.id === step));

  return (
    <div className="page wizard" style={{ maxWidth: 760 }}>
      <button type="button" className="btn" onClick={() => onDone(null)}>&larr; Cancel</button>
      <header className="page-intro">
        <p className="eyebrow">Character creation</p>
        <h1>New character</h1>
      </header>
      <ol className="wizard-steps" aria-label="Creation progress">
        {wizardSteps.map((s, i) => (
          <li key={s.id} className={i === wizardIndex ? "is-current" : i < wizardIndex ? "is-done" : undefined}>
            {i < wizardIndex ? (
              <button type="button" onClick={() => setStep(s.id)}>
                <span className="wizard-steps__n">{i + 1}</span>
                {s.label}
              </button>
            ) : (
              <span>
                <span className="wizard-steps__n">{i + 1}</span>
                {s.label}
              </span>
            )}
          </li>
        ))}
      </ol>
      {error && <p className="form-error">{error}</p>}

      {step === "system" && (
        <div style={cardRaised}>
          <label>
            Name
            <br />
            <input value={name} onChange={(e) => setName(e.target.value)} style={{ fontSize: "1.1rem", width: "100%" }} />
          </label>
          <h3>Game system</h3>
          {(Object.keys(SYSTEMS) as SystemId[]).map((id) => (
            <label key={id} style={{ display: "block", marginBottom: "0.4rem" }}>
              <input type="radio" name="system" checked={system === id} onChange={() => setSystem(id)} />{" "}
              {SYSTEMS[id].name}
            </label>
          ))}
          <button
            disabled={name.trim() === ""}
            onClick={() => {
              if (isStructured) {
                setStep("basics");
              } else {
                setStep("review");
              }
            }}
          >
            Next
          </button>
        </div>
      )}

      {step === "basics" && (
        <div style={cardRaised}>
          <h3>Basics</h3>
          <div style={{ display: "flex", flexDirection: "column", gap: "0.6rem" }}>
            <label>
              Class
              <br />
              {system === "dnd5e" ? (
                <>
                  <select
                    value={pickerValue(charClass, classKnown, classMode)}
                    onChange={(e) => chooseListed(e.target.value, setClassMode, setCharClass)}
                  >
                    <option value="">Choose a class…</option>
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
                  {pickerValue(charClass, classKnown, classMode) === "__other__" && (
                    <input
                      placeholder="Homebrew class name"
                      value={charClass}
                      onChange={(e) => setCharClass(e.target.value)}
                    />
                  )}
                  {classProfs && (
                    <div style={{ marginTop: "0.5rem" }}>
                      <p style={{ margin: "0.2rem 0" }}>
                        <small>
                          <strong>{charClass}</strong> grants: saving throws in{" "}
                          {classProfs.savingThrows.map((a) => DND5E_ABILITY_NAMES[a]).join(" & ")}
                          {[...classProfs.armor, ...classProfs.weapons].length > 0 &&
                            `; proficiency with ${[...classProfs.armor, ...classProfs.weapons].join(", ")}`}
                          {classProfs.tools.length > 0 && `; ${classProfs.tools.join(", ")}`} — applied automatically.
                        </small>
                      </p>
                      <small>
                        Choose {classSkillRequiredCount} class skill{classSkillRequiredCount === 1 ? "" : "s"} (
                        {classSkillSel.length}/{classSkillRequiredCount} selected):
                        {classSkillRequiredCount < classProfs.skillChoiceCount &&
                          ` (background overlap reduced this from ${classProfs.skillChoiceCount})`}
                      </small>
                      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                        {classSkillOptions.map((skillId) => (
                          <label key={skillId} style={{ fontSize: "0.85rem" }}>
                            <input
                              type="checkbox"
                              checked={classSkillSel.includes(skillId)}
                              onChange={() => toggleClassSkill(skillId)}
                            />{" "}
                            {DND5E_SKILLS.find((s) => s.id === skillId)?.name ?? skillId}
                          </label>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <input value={charClass} onChange={(e) => setCharClass(e.target.value)} />
              )}
            </label>
            <label>
              {system === "pf2e" ? "Ancestry" : "Race"}
              <br />
              {system === "dnd5e" ? (
                <>
                  <select
                    value={pickerValue(raceOrAncestry, raceKnown, raceMode)}
                    onChange={(e) => chooseListed(e.target.value, setRaceMode, setRaceOrAncestry)}
                  >
                    <option value="">Choose a race…</option>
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
                  {pickerValue(raceOrAncestry, raceKnown, raceMode) === "__other__" && (
                    <input
                      placeholder="Homebrew race name"
                      value={raceOrAncestry}
                      onChange={(e) => setRaceOrAncestry(e.target.value)}
                      style={{ marginLeft: "0.4rem" }}
                    />
                  )}
                  {(resolvedRaceData?.abilityBonusChoices.length ?? 0) > 0 && (
                    <div style={{ marginTop: "0.5rem" }}>
                      <small>Choose a different ability for each racial bonus:</small>
                      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginTop: "0.2rem" }}>
                        {resolvedRaceData!.abilityBonusChoices.map((choice, i) => (
                          <label key={i} style={{ fontSize: "0.85rem" }}>
                            +{choice.amount}{" "}
                            <select
                              value={raceAbilityChoiceSel[i] ?? ""}
                              onChange={(e) => setRaceAbilityChoice(i, e.target.value as Dnd5eAbility | "")}
                            >
                              <option value="">—</option>
                              {DND5E_ABILITIES.filter(
                                (a) => a === raceAbilityChoiceSel[i] || !raceAbilityChoiceSel.includes(a),
                              ).map((a) => (
                                <option key={a} value={a}>
                                  {DND5E_ABILITY_NAMES[a]}
                                </option>
                              ))}
                            </select>
                          </label>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <input value={raceOrAncestry} onChange={(e) => setRaceOrAncestry(e.target.value)} />
              )}
            </label>
            {system === "dnd5e" && subraceOptions.length > 0 && (
              <label>
                Subrace
                <br />
                <select value={subrace} onChange={(e) => setSubrace(e.target.value)}>
                  <option value="">(none)</option>
                  {subraceOptions.map((s) => (
                    <option key={s.name} value={s.name}>
                      {s.name}
                      {s.pending ? " (pending)" : ""}
                    </option>
                  ))}
                </select>
                {Object.keys(subraceBonuses).length > 0 && (
                  <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: "0.2rem" }}>
                    {Object.entries(subraceBonuses)
                      .map(([a, b]) => `${a.toUpperCase()} ${formatModifier(b!)}`)
                      .join(", ")}{" "}
                    — stacks on top of the race bonus.
                  </div>
                )}
              </label>
            )}
            <label>
              Background
              <br />
              {system === "dnd5e" ? (
                <>
                  <select
                    value={pickerValue(background, backgroundKnown, backgroundMode)}
                    onChange={(e) => chooseListed(e.target.value, setBackgroundMode, setBackground)}
                  >
                    <option value="">Choose a background…</option>
                    {SRD_BACKGROUNDS.map((b) => (
                      <option key={b.id} value={b.name}>
                        {b.name}
                      </option>
                    ))}
                    {customBackgrounds.length > 0 && (
                      <optgroup label="Custom">
                        {customBackgrounds.map((b) => (
                          <option key={b.id} value={b.name}>
                            {b.name}
                            {b.status === "pending" ? " (pending)" : ""}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    <option value="__other__">Other (homebrew)</option>
                  </select>
                  {pickerValue(background, backgroundKnown, backgroundMode) === "__other__" && (
                    <input
                      placeholder="Homebrew background name"
                      value={background}
                      onChange={(e) => setBackground(e.target.value)}
                    />
                  )}
                  {backgroundSkillNames.length > 0 && (
                    <p>
                      <small>
                        <strong>{background}</strong> grants proficiency in: {backgroundSkillNames.join(", ")} —
                        applied automatically.
                      </small>
                    </p>
                  )}
                  {resolvedBackgroundData && resolvedBackgroundData.skills.choices.length > 0 && (
                    <div style={{ marginTop: "0.5rem" }}>
                      {resolvedBackgroundData.skills.choices.map((choice, i) => (
                        <div key={i} style={{ marginBottom: "0.4rem" }}>
                          <small>
                            Choose {choice.count} skill{choice.count > 1 ? "s" : ""} ({(bgSkillChoiceSel[i]?.length ?? 0)}/
                            {choice.count} selected):
                          </small>
                          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                            {skillChoiceOptions(choice).map((skillId) => (
                              <label key={skillId} style={{ fontSize: "0.85rem" }}>
                                <input
                                  type="checkbox"
                                  checked={(bgSkillChoiceSel[i] ?? []).includes(skillId)}
                                  onChange={() => toggleSkillChoice(i, choice.count, skillId)}
                                />{" "}
                                {DND5E_SKILLS.find((s) => s.id === skillId)?.name ?? skillId}
                              </label>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  {resolvedBackgroundData && resolvedBackgroundData.tools.choices.length > 0 && (
                    <div style={{ marginTop: "0.5rem" }}>
                      {resolvedBackgroundData.tools.choices.map((choice, i) => (
                        <div key={i} style={{ marginBottom: "0.4rem" }}>
                          <small>
                            Choose {choice.count} tool{choice.count > 1 ? "s" : ""} ({(bgToolChoiceSel[i]?.length ?? 0)}/
                            {choice.count} selected):
                          </small>
                          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                            {choice.from.map((option) => (
                              <label key={option} style={{ fontSize: "0.85rem" }}>
                                <input
                                  type="checkbox"
                                  checked={(bgToolChoiceSel[i] ?? []).includes(option)}
                                  onChange={() => toggleToolChoice(i, choice.count, option)}
                                />{" "}
                                {option}
                              </label>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  {resolvedBackgroundData && resolvedBackgroundData.languages.anyCount > 0 && (
                    <div style={{ marginTop: "0.5rem" }}>
                      <small>
                        Choose {resolvedBackgroundData.languages.anyCount} language
                        {resolvedBackgroundData.languages.anyCount > 1 ? "s" : ""} ({bgLanguageSel.length}/
                        {resolvedBackgroundData.languages.anyCount} selected):
                      </small>
                      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                        {DND5E_LANGUAGES.filter((lang) => !resolvedBackgroundData.languages.fixed.includes(lang)).map(
                          (lang) => (
                            <label key={lang} style={{ fontSize: "0.85rem" }}>
                              <input
                                type="checkbox"
                                checked={bgLanguageSel.includes(lang)}
                                onChange={() => toggleLanguage(resolvedBackgroundData.languages.anyCount, lang)}
                              />{" "}
                              {lang}
                            </label>
                          ),
                        )}
                      </div>
                    </div>
                  )}
                  {resolvedBackgroundData?.variantTables.map((table) => {
                    const pickedInTable = bgVariantSel.filter((id) => table.variants.some((v) => v.id === id)).length;
                    return (
                      <div key={table.id} style={{ marginTop: "0.5rem" }}>
                        <small>
                          {table.title || "Variants"}
                          {table.pickCount > 0 ? ` -- choose ${table.pickCount} (${pickedInTable}/${table.pickCount} selected):` : ":"}
                        </small>
                        {table.variants.map((v) => (
                          <label
                            key={v.id}
                            style={{
                              display: "block",
                              border: "1px solid var(--border-subtle)",
                              borderRadius: 6,
                              padding: "0.4rem",
                              marginTop: "0.3rem",
                            }}
                          >
                            {/* pickCount 0 is reference-only (oath tenets, Mercy's masks) -- shown
                                as flavor text, nothing to pick, so no checkbox at all (#180). */}
                            {table.pickCount > 0 && (
                              <>
                                <input type="checkbox" checked={bgVariantSel.includes(v.id)} onChange={() => toggleVariant(table, v.id)} />{" "}
                              </>
                            )}
                            <strong>{v.title}</strong>
                            {v.description && <div style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>{v.description}</div>}
                          </label>
                        ))}
                      </div>
                    );
                  })}
                </>
              ) : (
                <input value={background} onChange={(e) => setBackground(e.target.value)} />
              )}
            </label>
            <label>
              Level
              <br />
              <input
                type="number"
                min={1}
                max={20}
                value={level}
                onChange={(e) => setLevel(Number(e.target.value) || 1)}
                style={{ width: "4rem" }}
              />
            </label>
          </div>
          {!(identityComplete && backgroundChoicesComplete && classChoicesComplete && raceAbilityChoicesComplete) && (
            <p className="form-error">
              {!identityComplete
                ? "Choose a class, race, and background to continue."
                : !classChoicesComplete
                  ? "Pick the remaining class skills before continuing."
                  : !raceAbilityChoicesComplete
                    ? "Assign each racial ability bonus before continuing."
                    : "Finish the background choices before continuing."}
            </p>
          )}
          <p>
            <button type="button" onClick={() => setStep("system")}>Back</button>{" "}
            <button
              type="button"
              onClick={() => setStep(hasEquipmentStep ? "equipment" : "abilities")}
              disabled={!identityComplete || !backgroundChoicesComplete || !classChoicesComplete || !raceAbilityChoicesComplete}
            >
              {hasEquipmentStep ? "Next: equipment" : "Next: ability scores"}
            </button>
          </p>
        </div>
      )}

      {step === "equipment" && resolvedClassStartingEquipment && (
        <div style={cardRaised}>
          <h3>Starting equipment</h3>
          <p style={{ fontSize: "0.9rem", color: "var(--text-muted)" }}>
            {charClass}'s equipment, in addition to what {background || "your background"} grants. Packs are expanded
            into their real contents.
          </p>
          {resolvedClassStartingEquipment.fixed.length > 0 && (
            <>
              <h4 style={{ marginBottom: "0.3rem" }}>You start with</h4>
              <ul style={{ margin: "0 0 0.8rem", paddingLeft: "1.2rem" }}>
                {resolvedClassStartingEquipment.fixed.map((f: EquipmentEntry, i) => (
                  <li key={i}>
                    {itemDisplayName(f.itemId)}
                    {f.quantity > 1 ? ` ×${f.quantity}` : ""}
                  </li>
                ))}
              </ul>
            </>
          )}
          {resolvedClassStartingEquipment.choices.map((choice: EquipmentChoice, i) => (
            <div key={i} style={{ marginBottom: "0.8rem" }}>
              <h4 style={{ marginBottom: "0.3rem" }}>Choice {i + 1}</h4>
              {choice.options.map((option, j) => (
                <label key={j} style={{ display: "block", marginTop: "0.2rem" }}>
                  <input
                    type="radio"
                    name={`class-equip-choice-${i}`}
                    checked={classEquipmentChoiceSel[i] === String(j)}
                    onChange={() => setClassEquipmentChoice(i, j)}
                  />{" "}
                  {option.label}
                </label>
              ))}
            </div>
          ))}
          <p style={{ fontSize: "0.9rem", color: "var(--text-muted)" }}>
            Total weight so far: {classEquipmentWeight.toFixed(1)} lb
          </p>
          {!equipmentChoicesComplete && (
            <p>
              <small style={{ color: "var(--danger)" }}>Pick one option for each choice above before continuing.</small>
            </p>
          )}
          <p>
            <button onClick={() => setStep("basics")}>Back</button>{" "}
            <button onClick={() => setStep("abilities")} disabled={!equipmentChoicesComplete}>
              Next: ability scores
            </button>
          </p>
        </div>
      )}

      {step === "abilities" && (
        <div style={cardRaised}>
          <h3>Ability scores</h3>
          {system === "dnd5e" && Object.keys(raceAndSubraceBonuses).length > 0 && (
            <p>
              <strong>{[raceOrAncestry, subrace].filter(Boolean).join(" / ")}</strong> racial bonus:{" "}
              {Object.entries(raceAndSubraceBonuses)
                .map(([a, bonus]) => `${a.toUpperCase()} ${formatModifier(bonus!)}`)
                .join(", ")}{" "}
              — applied automatically on top of the scores below.
            </p>
          )}
          {statPriority && (
            <p>
              <strong>{charClass}</strong> recommended priority:{" "}
              {statPriority.map((a) => DND5E_ABILITY_NAMES[a]).join(" > ")}.
            </p>
          )}
          <p>
            {(
              [
                ["roll", "Roll 4d6 drop lowest"],
                ["array", "Standard array"],
                ["pointbuy", "Point buy"],
                ["manual", "Manual entry"],
              ] as [StatMethod, string][]
            ).map(([m, label]) => (
              <label key={m} style={{ marginRight: "1rem" }}>
                <input type="radio" name="method" checked={method === m} onChange={() => selectMethod(m)} /> {label}
              </label>
            ))}
          </p>

          {method === "roll" && (
            <div>
              <button onClick={rollStats} disabled={rolling}>
                {rolling ? "Rolling…" : pool.length > 0 ? "Reroll all six" : "Roll 4d6 drop lowest ×6"}
              </button>
              {rollDetails.length > 0 && (
                <ul>
                  {rollDetails.map((d, i) => (
                    <li key={i}>{d}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {(method === "roll" || method === "array") && pool.length > 0 && (
            <div>
              <p>Assign your scores ({pool.join(", ")}):</p>
              {DND5E_ABILITIES.map((a) => (
                <div key={a} style={{ marginBottom: "0.3rem" }}>
                  <span style={{ display: "inline-block", width: "7rem" }}>{DND5E_ABILITY_NAMES[a]}</span>
                  <select
                    value={assignments[a] ?? ""}
                    onChange={(e) =>
                      setAssignments((prev) => ({
                        ...prev,
                        [a]: e.target.value === "" ? undefined : Number(e.target.value),
                      }))
                    }
                  >
                    <option value="">—</option>
                    {availableFor(a).map((v) => (
                      <option key={v} value={v}>
                        {v}
                      </option>
                    ))}
                    {assignments[a] !== undefined && !availableFor(a).includes(assignments[a]!) && (
                      <option value={assignments[a]}>{assignments[a]}</option>
                    )}
                  </select>
                  {assignments[a] !== undefined && (
                    <>
                      <strong style={{ marginLeft: "0.5rem" }}>{formatModifier(abilityModifier(assignments[a]!))}</strong>
                      {(raceAndSubraceBonuses[a] ?? 0) !== 0 && (
                        <small style={{ marginLeft: "0.5rem" }}>
                          {formatModifier(raceAndSubraceBonuses[a]!)} racial = {finalAbilities[a]} (
                          {formatModifier(abilityModifier(finalAbilities[a]))})
                        </small>
                      )}
                    </>
                  )}
                </div>
              ))}
            </div>
          )}

          {(method === "pointbuy" || method === "manual") && (
            <div>
              {method === "pointbuy" && (
                <p>
                  Points spent: <strong>{pointsSpent}</strong> / {DND5E_POINT_BUY_BUDGET}
                  {pointsSpent > DND5E_POINT_BUY_BUDGET && <span style={{ color: "var(--danger)" }}> — over budget!</span>}
                </p>
              )}
              {DND5E_ABILITIES.map((a) => (
                <div key={a} style={{ marginBottom: "0.3rem" }}>
                  <span style={{ display: "inline-block", width: "7rem" }}>{DND5E_ABILITY_NAMES[a]}</span>
                  <input
                    type="number"
                    min={method === "pointbuy" ? 8 : 1}
                    max={method === "pointbuy" ? 15 : 30}
                    value={abilities[a]}
                    onChange={(e) =>
                      setAbilities((prev) => ({ ...prev, [a]: Number(e.target.value) || (method === "pointbuy" ? 8 : 10) }))
                    }
                    style={{ width: "4rem" }}
                  />
                  <strong style={{ marginLeft: "0.5rem" }}>{formatModifier(abilityModifier(abilities[a]))}</strong>
                  {method === "pointbuy" && (
                    <small style={{ marginLeft: "0.5rem" }}>cost {DND5E_POINT_BUY_COSTS[abilities[a]] ?? "—"}</small>
                  )}
                  {(raceAndSubraceBonuses[a] ?? 0) !== 0 && (
                    <small style={{ marginLeft: "0.5rem" }}>
                      {formatModifier(raceAndSubraceBonuses[a]!)} racial = {finalAbilities[a]} (
                      {formatModifier(abilityModifier(finalAbilities[a]))})
                    </small>
                  )}
                </div>
              ))}
            </div>
          )}

          <p>
            <button onClick={() => setStep(hasEquipmentStep ? "equipment" : "basics")}>Back</button>{" "}
            <button
              onClick={() => setStep(isWizardClass ? "spellbook" : isWarlockClass ? "warlock" : "review")}
              disabled={
                (method === "roll" || method === "array") ? !assignmentComplete :
                method === "pointbuy" ? pointsSpent > DND5E_POINT_BUY_BUDGET : false
              }
            >
              {isWizardClass ? "Next: spellbook" : isWarlockClass ? "Next: warlock" : "Next: review"}
            </button>
          </p>
        </div>
      )}

      {step === "spellbook" && (
        <div style={cardRaised}>
          <h3>Spellbook</h3>
          <p>
            <small>
              Wizards start with 6 first-level spells in their spellbook. Up to {wizardPrepCap} of them (Intelligence
              modifier + level) are prepared by default — the rest stay in the spellbook, ready to prepare later.
            </small>
          </p>
          <p>
            {spellbookSpells.length} / 6 chosen
            {spellbookSpells.length > 0 && ": " + spellbookSpells.map((s) => s.name).join(", ")}
          </p>
          <button type="button" onClick={() => setSpellbookPickerOpen(true)}>
            {spellbookSpells.length > 0 ? "Change spells" : "Choose spells"}
          </button>
          {spellbookPickerOpen && (
            <Suspense fallback={<p>Loading spells…</p>}>
              <WizardSpellbookPicker
                title="Choose 6 first-level spells for your spellbook"
                requiredCount={6}
                maxLevel={1}
                onlyLevel={1}
                excludeIds={[]}
                onConfirm={(spells) => {
                  setSpellbookSpells(spells);
                  setSpellbookPickerOpen(false);
                }}
                onClose={() => setSpellbookPickerOpen(false)}
              />
            </Suspense>
          )}
          <p>
            <button onClick={() => setStep("abilities")}>Back</button>{" "}
            <button onClick={() => setStep("review")} disabled={spellbookSpells.length !== 6}>
              Next: review
            </button>
          </p>
        </div>
      )}

      {step === "warlock" && (
        <div style={cardRaised}>
          <h3>Warlock</h3>
          <p>
            <small>
              Choose {warlockCantripsExpected} cantrip{warlockCantripsExpected === 1 ? "" : "s"} from the Warlock spell list.
            </small>
          </p>
          <p>
            {warlockCantrips.length} / {warlockCantripsExpected} chosen
            {warlockCantrips.length > 0 && ": " + warlockCantrips.map((s) => s.name).join(", ")}
          </p>
          <button type="button" onClick={() => setWarlockCantripPickerOpen(true)}>
            {warlockCantrips.length > 0 ? "Change cantrips" : "Choose cantrips"}
          </button>
          {warlockCantripPickerOpen && (
            <Suspense fallback={<p>Loading spells…</p>}>
              <WizardSpellbookPicker
                title={`Choose ${warlockCantripsExpected} Warlock cantrip${warlockCantripsExpected === 1 ? "" : "s"}`}
                requiredCount={warlockCantripsExpected}
                maxLevel={0}
                onlyLevel={0}
                classId="warlock"
                excludeIds={[]}
                onConfirm={(spells) => {
                  setWarlockCantrips(spells);
                  setWarlockCantripPickerOpen(false);
                }}
                onClose={() => setWarlockCantripPickerOpen(false)}
              />
            </Suspense>
          )}

          {level >= 3 && (
            <div style={{ marginTop: "1rem" }}>
              <h4 style={{ marginBottom: "0.25rem" }}>Pact Boon</h4>
              <p>
                <small>Starting at level 3 or higher, choose the boon your patron grants (can also be set later on the sheet).</small>
              </p>
              <select value={pactBoon} onChange={(e) => setPactBoon(e.target.value as typeof pactBoon)}>
                <option value="">Not chosen yet</option>
                <option value="chain">Pact of the Chain</option>
                <option value="blade">Pact of the Blade</option>
                <option value="tome">Pact of the Tome</option>
              </select>
            </div>
          )}

          <p>
            <button onClick={() => setStep("abilities")}>Back</button>{" "}
            <button onClick={() => setStep("review")} disabled={warlockCantrips.length !== warlockCantripsExpected}>
              Next: review
            </button>
          </p>
        </div>
      )}

      {step === "review" && (
        <div style={cardRaised}>
          <h3>Review</h3>
          <p>
            <strong>{name}</strong> — {SYSTEMS[system].name}
            {isStructured && (
              <>
                {" "}
                · {charClass || "no class"} {level} · {[raceOrAncestry, subrace].filter(Boolean).join(" / ") || "—"}
              </>
            )}
            {campaignId !== null && " · will be added to this campaign"}
          </p>
          {isStructured && (
            <ul>
              {DND5E_ABILITIES.map((a) => {
                const bonus = raceAndSubraceBonuses[a] ?? 0;
                return (
                  <li key={a}>
                    {DND5E_ABILITY_NAMES[a]}:{" "}
                    {bonus !== 0 ? (
                      <>
                        {baseAbilities[a]} base {formatModifier(bonus)} racial ={" "}
                        <strong>{finalAbilities[a]}</strong> ({formatModifier(abilityModifier(finalAbilities[a]))})
                      </>
                    ) : (
                      <>
                        {finalAbilities[a]} ({formatModifier(abilityModifier(finalAbilities[a]))})
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          <label>
            Max HP{suggestedHp !== null && ` (suggested for level-1 ${charClass}: ${suggestedHp})`}
            <br />
            <input type="number" value={hpMax} onChange={(e) => setHpMax(e.target.value)} style={{ width: "5rem" }} />
            {suggestedHp !== null && hpMax === "" && (
              <button type="button" onClick={() => setHpMax(String(suggestedHp))} style={{ marginLeft: "0.5rem" }}>
                Use suggestion
              </button>
            )}
          </label>
          <br />
          <label>
            Notes
            <br />
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} style={{ width: "100%" }} />
          </label>
          <p>
            <button onClick={() => setStep(isStructured ? "abilities" : "system")}>Back</button>{" "}
            <button
              onClick={create}
              disabled={creating || !backgroundChoicesComplete || !classChoicesComplete || !raceAbilityChoicesComplete}
            >
              {creating ? "Creating…" : "Create character"}
            </button>
          </p>
        </div>
      )}
    </div>
  );
}
