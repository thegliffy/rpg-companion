import { useEffect, useMemo, useState } from "react";
import type {
  CustomContent,
  CustomContentType,
  CustomContentSystem,
  Dnd5eAbility,
  CustomBackgroundData,
  SpellChoice,
  SubclassFeature,
  SubclassSpell,
  SubclassResource,
  RaceTrait,
  ImportCustomContentResult,
  AdminContentSummary,
} from "shared";
import {
  DND5E_ABILITIES,
  DND5E_ABILITY_NAMES,
  DND5E_CLASSES,
  DND5E_SKILLS,
  DND5E_LANGUAGES,
  SRD_BACKGROUNDS,
  SRD_RACES,
  SRD_SPELLS,
  SRD_FEATS,
  SRD_WEAPONS,
  SRD_ARMOR,
  SRD_GEAR,
  CUSTOM_CONTENT_TYPES_BY_SYSTEM,
  SYSTEM_IDS,
  customBackgroundDataSchema,
  customRaceDataSchema,
  customSubraceDataSchema,
  customContentDataSchemaFor,
  formatBackgroundGrants,
  formatModifier,
} from "shared";
import type { EquipmentEntry } from "shared";
import * as customContentApi from "../api/customContent";
import * as adminApi from "../api/admin";
import { useAuth } from "../context/AuthContext";
import { cardRaised } from "../styles";
import { GrimoireImportPanel } from "../components/GrimoireImportPanel";
import { BookImportPanel } from "../components/BookImportPanel";
import { ViewInBookLink } from "../components/BookCitations";

const box: React.CSSProperties = { ...cardRaised, marginBottom: "1rem" };

// Exported for AdminPanel's content tab (#130), so the two admin-facing item lists can't drift.
export const TYPE_LABELS: Record<CustomContentType, string> = {
  race: "Race",
  subrace: "Subrace",
  class: "Class",
  subclass: "Subclass",
  background: "Background",
  feat: "Feat",
  spell: "Spell",
  item: "Item",
  monster: "Monster",
  deity: "Deity",
  language: "Language",
};

export const SYSTEM_LABELS: Record<CustomContentSystem, string> = {
  dnd5e: "D&D 5e",
  pf2e: "Pathfinder 2e",
  generic: "Generic",
};

/** Same "a stored row can predate a field its schema now defaults" backfill useCustomContent.ts
 * applies (#181) -- this page fetches independently rather than through that hook, so it needs
 * its own pass over the same choke point before any editor reads `item.data`. */
function backfillDefaults(items: CustomContent[]): CustomContent[] {
  return items.map((item) => {
    const parsed = customContentDataSchemaFor(item.type).safeParse(item.data);
    return parsed.success ? { ...item, data: parsed.data } : item;
  });
}

interface LevelRow {
  level: string;
  cantripsKnown: string;
  spellsKnown: string;
  slotsText: string;
  featuresText: string;
  martialText: string;
}

const emptyLevelRow = (level: number): LevelRow => ({
  level: String(level),
  cantripsKnown: "",
  spellsKnown: "",
  slotsText: "",
  featuresText: "",
  martialText: "",
});

const MARTIAL_NUMERIC_KEYS = [
  "extraAttacks",
  "actionSurges",
  "indomitableUses",
  "rageCount",
  "rageDamageBonus",
  "brutalCriticalDice",
  "kiPoints",
  "unarmoredMovement",
  "auraRange",
  "favoredEnemies",
  "favoredTerrain",
] as const;
const MARTIAL_DICE_KEYS = ["sneakAttack", "martialArts"] as const;

interface ParsedMartial {
  extraAttacks?: number;
  actionSurges?: number;
  indomitableUses?: number;
  rageCount?: number;
  rageDamageBonus?: number;
  brutalCriticalDice?: number;
  kiPoints?: number;
  unarmoredMovement?: number;
  auraRange?: number;
  favoredEnemies?: number;
  favoredTerrain?: number;
  sneakAttack?: { diceCount: number; diceValue: number };
  martialArts?: { diceCount: number; diceValue: number };
}

// Compact "key:value" text editor for martial features, matching this form's existing
// slots/features text-shorthand convention rather than one input per field. Dice fields
// (sneakAttack, martialArts) use "NdM" shorthand, e.g. "sneakAttack:1d6".
function parseMartialText(text: string): ParsedMartial | undefined {
  const result: ParsedMartial = {};
  text
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .forEach((pair) => {
      const [rawKey, rawValue] = pair.split(":").map((s) => s.trim());
      if (!rawKey || !rawValue) return;
      if ((MARTIAL_NUMERIC_KEYS as readonly string[]).includes(rawKey)) {
        (result as Record<string, number>)[rawKey] = Number(rawValue) || 0;
      } else if ((MARTIAL_DICE_KEYS as readonly string[]).includes(rawKey)) {
        const [count, value] = rawValue.split(/d/i).map((s) => Number(s.trim()));
        if (count && value) (result as Record<string, { diceCount: number; diceValue: number }>)[rawKey] = { diceCount: count, diceValue: value };
      }
    });
  return Object.keys(result).length > 0 ? result : undefined;
}

function martialToText(martial: ParsedMartial | undefined): string {
  if (!martial) return "";
  const parts: string[] = [];
  for (const k of MARTIAL_NUMERIC_KEYS) {
    if (martial[k] !== undefined) parts.push(`${k}:${martial[k]}`);
  }
  for (const k of MARTIAL_DICE_KEYS) {
    const d = martial[k];
    if (d) parts.push(`${k}:${d.diceCount}d${d.diceValue}`);
  }
  return parts.join(", ");
}

interface MonsterAction {
  name: string;
  desc: string;
  attackBonus?: number;
  damageDice?: string;
  damageType?: string;
}
interface MonsterSpecialAbility {
  name: string;
  desc: string;
}
interface MonsterLegendaryAction {
  name: string;
  desc: string;
  cost?: number;
  attackBonus?: number;
  damageDice?: string;
  damageType?: string;
}
interface MonsterSkill {
  name: string;
  bonus: number;
}

// One skill per line: "Name: +bonus" (#125).
function parseSkillsText(text: string): MonsterSkill[] {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const idx = line.indexOf(":");
      if (idx === -1) return { name: line, bonus: 0 };
      return { name: line.slice(0, idx).trim(), bonus: Number(line.slice(idx + 1).trim()) || 0 };
    });
}
function skillsToText(skills: MonsterSkill[]): string {
  return skills.map((s) => `${s.name}: +${s.bonus}`).join("\n");
}

// One legendary action per line: "Name | cost | attackBonus | damageDice | damageType | description"
// -- same convention as parseActionsText below, with cost inserted after name (#125). Cost blank
// means 1, matching MonsterLegendaryAction.cost's "undefined means 1" convention.
function parseLegendaryActionsText(text: string): MonsterLegendaryAction[] {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const [name, cost, attackBonus, damageDice, damageType, desc] = line.split("|").map((s) => s.trim());
      return {
        name: name || "",
        desc: desc || "",
        cost: cost ? Number(cost) : undefined,
        attackBonus: attackBonus ? Number(attackBonus) : undefined,
        damageDice: damageDice || undefined,
        damageType: damageType || undefined,
      };
    });
}
function legendaryActionsToText(actions: MonsterLegendaryAction[]): string {
  return actions
    .map((a) => [a.name, a.cost ?? "", a.attackBonus ?? "", a.damageDice ?? "", a.damageType ?? "", a.desc].join(" | "))
    .join("\n");
}

// A race/subrace trait row (#124) -- shared by both the race and subrace editors, same as
// abilityBonuses. A trait's own granted spells (e.g. a Tiefling's Infernal Legacy) are authored as
// pipe-delimited text nested inside the card rather than a third level of repeatable rows, the same
// one-more-level-flat convention monster legendary actions use above.
// abilityBonuses/acBonus/.../saveBonus mirror SubclassFeatureRow's shape exactly -- raceTraitSchema
// extends the same effectBonusesSchema a subclass feature does, so a trait like Warforged's
// Integrated Protection (+1 AC) needs the identical fields; before this they existed only on the
// schema (reachable via direct API/JSON import) with no form field to reach them from the UI.
interface TraitRow {
  id: string;
  name: string;
  description: string;
  darkvisionFeet: string;
  damageResistancesText: string; // comma-separated
  grantedSpells: TraitGrantedSpellRow[];
  extraCritDice: string; // #144 -- e.g. a homebrew Savage-Attacks-alike
  abilityBonuses: Partial<Record<Dnd5eAbility, string>>;
  acBonus: string;
  attackBonus: string;
  damageBonus: string;
  spellDCBonus: string;
  spellAttackBonus: string;
  saveBonus: string;
  initiativeBonus: string;
  // Sharpshooter/GWM-style optional per-attack tradeoff (#178) -- was feat-only, now available
  // here too since effectEntrySchema (dnd5e.ts) already carries it for any feat/feature/trait.
  optAttackPenalty: string;
  optDamageBonus: string;
  damageAbilityBonus: Dnd5eAbility | "";
  hpBonusPerLevel: string;
  speedBonus: string;
  savingThrowProficiencies: Dnd5eAbility[];
  naturalArmorBase: string;
  naturalArmorAbility: Dnd5eAbility | "";
  naturalArmorAllowsLightArmor: boolean;
  climbSpeed: string;
  swimSpeed: string;
  flySpeed: string;
  burrowSpeed: string;
  skillProficiencies: string[];
}
const emptyTraitRow = (): TraitRow => ({
  id: `trait-${crypto.randomUUID()}`,
  name: "",
  description: "",
  darkvisionFeet: "0",
  damageResistancesText: "",
  grantedSpells: [],
  extraCritDice: "0",
  abilityBonuses: {},
  acBonus: "0",
  attackBonus: "0",
  damageBonus: "0",
  spellDCBonus: "0",
  spellAttackBonus: "0",
  saveBonus: "0",
  initiativeBonus: "0",
  optAttackPenalty: "0",
  optDamageBonus: "0",
  damageAbilityBonus: "",
  hpBonusPerLevel: "0",
  speedBonus: "0",
  savingThrowProficiencies: [],
  naturalArmorBase: "",
  naturalArmorAbility: "",
  naturalArmorAllowsLightArmor: false,
  climbSpeed: "",
  swimSpeed: "",
  flySpeed: "",
  burrowSpeed: "",
  skillProficiencies: [],
});

// A trait's granted spell as labeled row state (#178) -- was a positional
// "Name | atWill | minLevel | castAtLevel" line in a shared textarea, easy to get wrong and
// impossible to validate as you type. minLevel/castAtLevel (#168) are blank = "no gate" /
// "cast at the spell's own level", same meaning the old omitted-column form had.
interface TraitGrantedSpellRow {
  id: string;
  name: string;
  atWill: boolean;
  minLevel: string;
  castAtLevel: string;
}
const emptyTraitGrantedSpellRow = (): TraitGrantedSpellRow => ({
  id: `tgs-${crypto.randomUUID()}`,
  name: "",
  atWill: true,
  minLevel: "",
  castAtLevel: "",
});

function dataToTraitRows(traits: RaceTrait[]): TraitRow[] {
  return traits.map((t) => {
    const bonuses: Partial<Record<Dnd5eAbility, string>> = {};
    for (const [k, v] of Object.entries(t.abilityBonuses)) bonuses[k as Dnd5eAbility] = String(v);
    return {
      id: t.id,
      name: t.name,
      description: t.description,
      darkvisionFeet: String(t.darkvisionFeet),
      damageResistancesText: t.damageResistances.join(", "),
      grantedSpells: t.grantedSpells.map((s) => ({
        id: `tgs-${crypto.randomUUID()}`,
        name: s.name,
        atWill: s.atWill,
        minLevel: s.minLevel ? String(s.minLevel) : "",
        castAtLevel: s.castAtLevel !== undefined ? String(s.castAtLevel) : "",
      })),
      extraCritDice: String(t.extraCritDice),
      abilityBonuses: bonuses,
      acBonus: String(t.acBonus),
      attackBonus: String(t.attackBonus),
      damageBonus: String(t.damageBonus),
      spellDCBonus: String(t.spellDCBonus),
      spellAttackBonus: String(t.spellAttackBonus),
      saveBonus: String(t.saveBonus),
      initiativeBonus: String(t.initiativeBonus),
      optAttackPenalty: String(t.optionalAttackModifier?.attackPenalty ?? 0),
      optDamageBonus: String(t.optionalAttackModifier?.damageBonus ?? 0),
      damageAbilityBonus: t.damageAbilityBonus ?? "",
      hpBonusPerLevel: String(t.hpBonusPerLevel),
      speedBonus: String(t.speedBonus),
      savingThrowProficiencies: t.savingThrowProficiencies,
      naturalArmorBase: t.naturalArmorBase !== undefined ? String(t.naturalArmorBase) : "",
      naturalArmorAbility: t.naturalArmorAbility ?? "",
      naturalArmorAllowsLightArmor: t.naturalArmorAllowsLightArmor,
      climbSpeed: t.climbSpeed !== undefined ? String(t.climbSpeed) : "",
      swimSpeed: t.swimSpeed !== undefined ? String(t.swimSpeed) : "",
      flySpeed: t.flySpeed !== undefined ? String(t.flySpeed) : "",
      burrowSpeed: t.burrowSpeed !== undefined ? String(t.burrowSpeed) : "",
      skillProficiencies: t.skillProficiencies,
    };
  });
}

// One special ability per line: "Name: description".
function parseSpecialAbilitiesText(text: string): MonsterSpecialAbility[] {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const idx = line.indexOf(":");
      return idx === -1
        ? { name: line, desc: "" }
        : { name: line.slice(0, idx).trim(), desc: line.slice(idx + 1).trim() };
    });
}
function specialAbilitiesToText(abilities: MonsterSpecialAbility[]): string {
  return abilities.map((a) => `${a.name}: ${a.desc}`).join("\n");
}

// One action per line: "Name | attackBonus | damageDice | damageType | description" -- the
// last three attack fields may be left blank for non-attack actions (e.g. Multiattack).
function parseActionsText(text: string): MonsterAction[] {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const [name, attackBonus, damageDice, damageType, desc] = line.split("|").map((s) => s.trim());
      return {
        name: name || "",
        desc: desc || "",
        attackBonus: attackBonus ? Number(attackBonus) : undefined,
        damageDice: damageDice || undefined,
        damageType: damageType || undefined,
      };
    });
}
function actionsToText(actions: MonsterAction[]): string {
  return actions.map((a) => [a.name, a.attackBonus ?? "", a.damageDice ?? "", a.damageType ?? "", a.desc].join(" | ")).join("\n");
}

// Speed as "walk:30, fly:60" text, matching the slots/martial shorthand convention.
function parseSpeedText(text: string): Record<string, number> {
  const result: Record<string, number> = {};
  text
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .forEach((pair) => {
      const [k, v] = pair.split(":").map((s) => s.trim());
      if (k && v) result[k] = Number(v) || 0;
    });
  return result;
}
function speedToText(speed: Record<string, number | undefined>): string {
  return Object.entries(speed)
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}:${v}`)
    .join(", ");
}

// Background skill-choice row editor state ("choose N from [a specific list | an ability group
// | any skill]"). `skillIds`/`abilities` are only meaningful for the matching `kind`.
interface BgSkillChoiceRow {
  count: string;
  kind: "list" | "ability" | "any";
  skillIds: string[];
  abilities: Dnd5eAbility[];
}
const emptyBgSkillChoiceRow = (): BgSkillChoiceRow => ({ count: "1", kind: "ability", skillIds: [], abilities: [] });

interface BgToolChoiceRow {
  count: string;
  from: string; // comma-separated tool names
}
const emptyBgToolChoiceRow = (): BgToolChoiceRow => ({ count: "1", from: "" });

interface BgVariantRow {
  id: string;
  title: string;
  description: string;
}
const emptyBgVariantRow = (): BgVariantRow => ({ id: `variant-${crypto.randomUUID()}`, title: "", description: "" });

// A titled table of variants (#180) -- e.g. Far Traveler's independent "reason for travelling"
// and "homeland" tables. `pickCount: "0"` is a pure-reference table (oath tenets, Mercy's masks):
// shown as flavor text in the wizard, nothing to pick, nothing granted.
interface BgVariantTableRow {
  id: string;
  title: string;
  pickCount: string;
  variants: BgVariantRow[];
}
const emptyBgVariantTableRow = (): BgVariantTableRow => ({
  id: `variant-table-${crypto.randomUUID()}`,
  title: "",
  pickCount: "1",
  variants: [],
});

// #100: a background can grant more than one feature, each carrying the same effect-bonus row a
// feat does. Numbers are kept as form-input strings, same convention as every other numeric field
// in this manager (parsed with Number(...) || 0 at submit time in buildBackgroundData()).
interface BgFeatureRow {
  id: string;
  name: string;
  description: string;
  abilityBonuses: Partial<Record<Dnd5eAbility, string>>;
  acBonus: string;
  attackBonus: string;
  damageBonus: string;
  spellDCBonus: string;
  spellAttackBonus: string;
  saveBonus: string;
  initiativeBonus: string;
  optAttackPenalty: string;
  optDamageBonus: string;
  damageAbilityBonus: Dnd5eAbility | "";
  hpBonusPerLevel: string;
  speedBonus: string;
  savingThrowProficiencies: Dnd5eAbility[];
  skillProficiencies: string[];
  darkvisionFeet: string;
}
const emptyBgFeatureRow = (): BgFeatureRow => ({
  id: `bg-feature-${crypto.randomUUID()}`,
  name: "",
  description: "",
  abilityBonuses: {},
  acBonus: "0",
  attackBonus: "0",
  damageBonus: "0",
  spellDCBonus: "0",
  spellAttackBonus: "0",
  saveBonus: "0",
  initiativeBonus: "0",
  optAttackPenalty: "0",
  optDamageBonus: "0",
  damageAbilityBonus: "",
  hpBonusPerLevel: "0",
  speedBonus: "0",
  savingThrowProficiencies: [],
  skillProficiencies: [],
  darkvisionFeet: "0",
});

interface FeatGrantedSpellRow {
  name: string;
  level: string;
  atWill: boolean;
}
const emptyFeatGrantedSpellRow = (): FeatGrantedSpellRow => ({ name: "", level: "0", atWill: true });

// A spellChoices row (e.g. Magic Initiate's "2 cantrips from a class you choose"), edited as
// form-input strings same as everything else here. `kind` picks which of `classId`/`srdIdsText`
// is used to build the schema's discriminated-union `from` field on save.
interface FeatSpellChoiceRow {
  id: string;
  count: string;
  kind: "class" | "list" | "any";
  classId: string;
  srdIdsText: string; // comma-separated SRD spell ids, only used when kind === "list"
  maxLevel: string;
  atWill: boolean;
}
const splitCsv = (text: string): string[] => text.split(",").map((s) => s.trim()).filter(Boolean);

// Shared by the class (#127) and subclass (#105) save paths -- same row shape, same filter/map.
function resourceRowsToData(rows: ResourceRow[]): SubclassResource[] {
  return rows
    .filter((r) => r.name.trim() !== "")
    .map((r) => ({
      id: r.id,
      name: r.name.trim(),
      level: Number(r.level) || 1,
      uses: Number(r.uses) || 1,
      usesFormula: r.usesFormula,
      usesAbility: r.usesFormula === "abilityModifier" ? r.usesAbility : undefined,
      recharge: r.recharge,
      note: r.note.trim(),
      spendsFrom: r.spendsFrom.trim() || undefined,
      options: splitCsv(r.optionsText),
    }));
}

// Subclass sub-editors (#103-105). Same form-input-strings convention as every other row type
// here; numbers are parsed on save.
interface SubclassFeatureRow {
  id: string;
  level: string;
  name: string;
  description: string;
  abilityBonuses: Partial<Record<Dnd5eAbility, string>>;
  acBonus: string;
  attackBonus: string;
  damageBonus: string;
  spellDCBonus: string;
  spellAttackBonus: string;
  saveBonus: string;
  initiativeBonus: string;
  skillProficiencies: string[];
  armorText: string; // comma-separated -- appended to the sheet's free-text proficiencies line
  weaponText: string;
  toolText: string;
  // Optional per-attack tradeoff (#178) -- was feat-only; effectBonusesSchema carries it for any
  // feat/feature/trait now.
  optAttackPenalty: string;
  optDamageBonus: string;
  damageAbilityBonus: Dnd5eAbility | "";
  hpBonusPerLevel: string;
  speedBonus: string;
  savingThrowProficiencies: Dnd5eAbility[];
  naturalArmorBase: string;
  naturalArmorAbility: Dnd5eAbility | "";
  // Bladesong-style "still works in light armor, blocked by a shield" (#182).
  naturalArmorAllowsLightArmor: boolean;
  // Unlocks the sheet's CompanionPanel (#182 soft-gap round) -- a Ranger's Beast Master
  // companion, an Echo Knight's Echo, etc. Subclass/class-feature-only in the UI (not exposed on
  // feat/background-feature/race-trait editors) since every real example is a class feature.
  grantsCompanion: boolean;
  // Only meaningful when grantsCompanion is checked (#182). "echo" hides the max-CR input --
  // Echo Knight's Echo isn't a monster, there's no picker to cap.
  companionKind: "monster" | "echo";
  // Caps the companion picker's monster choices to this CR or lower (#182, Beast Master's real
  // CR <= 1/4 restriction) -- blank means unrestricted, same as every #189 companion grant.
  companionMaxCR: string;
  // Darkvision range in feet (#182) -- e.g. Twilight Domain's Eyes of Night.
  darkvisionFeet: string;
}
const emptySubclassFeatureRow = (level: number): SubclassFeatureRow => ({
  id: `subclass-feature-${crypto.randomUUID()}`,
  level: String(level),
  name: "",
  description: "",
  abilityBonuses: {},
  acBonus: "0",
  attackBonus: "0",
  damageBonus: "0",
  spellDCBonus: "0",
  spellAttackBonus: "0",
  saveBonus: "0",
  initiativeBonus: "0",
  skillProficiencies: [],
  armorText: "",
  weaponText: "",
  toolText: "",
  optAttackPenalty: "0",
  optDamageBonus: "0",
  damageAbilityBonus: "",
  hpBonusPerLevel: "0",
  speedBonus: "0",
  savingThrowProficiencies: [],
  naturalArmorBase: "",
  naturalArmorAbility: "",
  naturalArmorAllowsLightArmor: false,
  grantsCompanion: false,
  companionKind: "monster",
  companionMaxCR: "",
  darkvisionFeet: "0",
});

interface SubclassSpellRow {
  id: string;
  level: string; // character level the spell becomes available
  name: string; // matched to an SRD spell by exact name, same as a feat's granted spells
  mode: "list" | "granted";
  atWill: boolean;
}
const emptySubclassSpellRow = (level: number): SubclassSpellRow => ({
  id: `subclass-spell-${crypto.randomUUID()}`,
  level: String(level),
  name: "",
  mode: "list",
  atWill: false,
});

// Shared by class (#127) and subclass (#105) resource editors -- same shape either way, so one
// row type covers both rather than two identical interfaces.
interface ResourceRow {
  id: string;
  name: string;
  level: string;
  uses: string;
  usesFormula: "fixed" | "proficiencyBonus" | "abilityModifier";
  usesAbility: Dnd5eAbility;
  recharge: "short" | "long";
  note: string;
  // Draws from another pool instead of getting its own counter (#179) -- e.g. Way of Mercy
  // spending Ki Points. Blank = independent, the existing behavior.
  spendsFrom: string;
  optionsText: string; // comma-separated, e.g. "Turn Undead, Radiance of the Dawn"
}
const emptyResourceRow = (idPrefix: "class" | "subclass"): ResourceRow => ({
  id: `${idPrefix}-resource-${crypto.randomUUID()}`,
  name: "",
  level: "1",
  uses: "1",
  usesFormula: "fixed",
  usesAbility: "cha",
  recharge: "long",
  note: "",
  spendsFrom: "",
  optionsText: "",
});

// A class's fixed starting-equipment grant (#158) -- `name` is typed against itemNameOptions and
// resolved to an SRD id or `custom-${id}` on save (resolveItemId), same convention as a
// background's grantedFeats. Quantity is a plain count, not a dice formula -- starting gear is
// always a fixed amount (2 daggers, 20 arrows), never rolled.
interface ClassEquipmentFixedRow {
  id: string;
  name: string;
  quantity: string;
}
const emptyClassEquipmentFixedRow = (): ClassEquipmentFixedRow => ({
  id: `class-equip-fixed-${crypto.randomUUID()}`,
  name: "",
  quantity: "1",
});

// One equipment CHOICE (e.g. "(a) a rapier or (b) a shortsword"), authored as one option per line
// rather than a repeatable sub-row editor -- same pipe-delimited-text convention #125 used for
// monster actions, chosen because a nested repeatable-of-repeatable editor for what's usually 2-3
// options isn't worth the UI weight. Format: "Label | item xQty, item xQty" (qty defaults to 1).
interface ClassEquipmentChoiceRow {
  id: string;
  optionsText: string;
}
const emptyClassEquipmentChoiceRow = (): ClassEquipmentChoiceRow => ({
  id: `class-equip-choice-${crypto.randomUUID()}`,
  optionsText: "",
});

const emptyFeatSpellChoiceRow = (): FeatSpellChoiceRow => ({
  id: `feat-spell-choice-${crypto.randomUUID()}`,
  count: "1",
  kind: "class",
  classId: "wizard",
  srdIdsText: "",
  maxLevel: "0",
  atWill: false,
});

function rowsToLevels(rows: LevelRow[]) {
  return rows
    .filter((r) => r.level.trim() !== "")
    .map((r) => {
      const slots: Record<string, number> = {};
      r.slotsText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .forEach((pair) => {
          const [lvl, count] = pair.split(":").map((s) => s.trim());
          if (lvl && count) slots[lvl] = Number(count) || 0;
        });
      const features = r.featuresText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const level = Number(r.level) || 1;
      const martial = parseMartialText(r.martialText);
      return {
        level,
        cantripsKnown: r.cantripsKnown ? Number(r.cantripsKnown) : undefined,
        spellsKnown: r.spellsKnown ? Number(r.spellsKnown) : undefined,
        slots: Object.keys(slots).length > 0 ? slots : undefined,
        features: features.length > 0 ? features : undefined,
        martial: martial ? { level, ...martial } : undefined,
      };
    })
    .sort((a, b) => a.level - b.level);
}

function levelsToRows(
  levels: {
    level: number;
    cantripsKnown?: number;
    spellsKnown?: number;
    slots?: Record<string, number>;
    features?: string[];
    martial?: ParsedMartial;
  }[],
): LevelRow[] {
  if (levels.length === 0) return [emptyLevelRow(1)];
  return levels.map((l) => ({
    level: String(l.level),
    cantripsKnown: l.cantripsKnown !== undefined ? String(l.cantripsKnown) : "",
    spellsKnown: l.spellsKnown !== undefined ? String(l.spellsKnown) : "",
    slotsText: l.slots ? Object.entries(l.slots).map(([k, v]) => `${k}:${v}`).join(", ") : "",
    featuresText: l.features ? l.features.join(", ") : "",
    martialText: martialToText(l.martial),
  }));
}

export function CustomContentManager({
  onBack,
  editContentId,
}: {
  onBack: () => void;
  // Opens straight into editing this item on mount (#134) -- how the admin portal's content tab
  // links here for editing instead of duplicating a second editor for every content type.
  editContentId?: number;
}) {
  const { user } = useAuth();
  // Any DM or admin can manage anyone's content (#169), not just their own -- DMs are already
  // the only non-admin role that can create custom content at all (requireGlobalRole("dm",
  // "admin") on POST/import), so extending "manage anyone's" to them too is the same trust
  // level, just broader scope. Approval stays a separate, admin-only decision (AdminPanel.tsx).
  const canManageAllContent = user?.role === "dm" || user?.role === "admin";
  const [items, setItems] = useState<CustomContent[]>([]);
  // Site-wide, every item regardless of owner/status (#134) -- DM-or-admin only, lean (no
  // `data`), backs the "All items" list in place of the own-items-only `items` above. Edit still
  // fetches the full item by id (getCustomContent) since this summary shape doesn't carry it.
  const [allContentSummaries, setAllContentSummaries] = useState<AdminContentSummary[]>([]);
  const [visibleSpells, setVisibleSpells] = useState<CustomContent[]>([]);
  const [visibleFeats, setVisibleFeats] = useState<CustomContent[]>([]);
  // Same "visible, not just own" convention, backing the parentClass/parentRace dropdowns (#114/
  // #115) so a subclass/subrace author picks from classes/races a character can actually have.
  const [visibleClasses, setVisibleClasses] = useState<CustomContent[]>([]);
  const [visibleRaces, setVisibleRaces] = useState<CustomContent[]>([]);
  // Backs the starting-equipment name autocomplete/unresolved-name check (#158), same "visible,
  // not just own" convention -- a class can grant a teammate's custom weapon.
  const [visibleItems, setVisibleItems] = useState<CustomContent[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  // Generated art (edit form only): busy flag + cache-buster for the preview <img>.
  const [artBusy, setArtBusy] = useState(false);
  const [artVersion, setArtVersion] = useState(0);

  const [system, setSystem] = useState<CustomContentSystem>("dnd5e");
  const [type, setType] = useState<CustomContentType>("race");
  const [name, setName] = useState("");

  // JSON pack import (#123).
  const [importText, setImportText] = useState("");
  const [importBusy, setImportBusy] = useState(false);
  const [importResults, setImportResults] = useState<ImportCustomContentResult[] | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  const validTypes = CUSTOM_CONTENT_TYPES_BY_SYSTEM[system];

  function changeSystem(next: CustomContentSystem) {
    setSystem(next);
    const nextValidTypes = CUSTOM_CONTENT_TYPES_BY_SYSTEM[next];
    if (!nextValidTypes.includes(type) && nextValidTypes.length > 0) {
      setType(nextValidTypes[0]);
    }
  }

  // Race fields
  const [abilityBonuses, setAbilityBonuses] = useState<Partial<Record<Dnd5eAbility, string>>>({});
  // Flexible ASI (#124) -- comma-separated bonus amounts, e.g. "2, 1" for "+2 to one ability of
  // your choice, +1 to another" (the modern default). Race only; subraces keep fixed bonuses.
  const [raceAbilityChoicesText, setRaceAbilityChoicesText] = useState("");
  const [speed, setSpeed] = useState("30");
  const [size, setSize] = useState("Medium");
  const [languages, setLanguages] = useState("");
  // Traits (#124) -- shared between the race and subrace editors, same as abilityBonuses above.
  const [traitRows, setTraitRows] = useState<TraitRow[]>([]);

  // Class fields
  const [hitDie, setHitDie] = useState("8");
  const [casterType, setCasterType] = useState<"none" | "prepared" | "known" | "pact">("none");
  const [classResourceRows, setClassResourceRows] = useState<ResourceRow[]>([]);
  const [levelRows, setLevelRows] = useState<LevelRow[]>([emptyLevelRow(1)]);
  const [classEquipmentFixed, setClassEquipmentFixed] = useState<ClassEquipmentFixedRow[]>([]);
  const [classEquipmentChoices, setClassEquipmentChoices] = useState<ClassEquipmentChoiceRow[]>([]);

  // Background fields
  const [bgSkillsFixed, setBgSkillsFixed] = useState<string[]>([]);
  const [bgSkillChoices, setBgSkillChoices] = useState<BgSkillChoiceRow[]>([]);
  const [bgToolsFixed, setBgToolsFixed] = useState(""); // comma-separated -- no fixed SRD tool list to check against
  const [bgToolChoices, setBgToolChoices] = useState<BgToolChoiceRow[]>([]);
  const [bgLanguagesFixed, setBgLanguagesFixed] = useState<string[]>([]);
  const [bgLanguagesAnyCount, setBgLanguagesAnyCount] = useState("0");
  const [bgEquipmentItems, setBgEquipmentItems] = useState(""); // comma-separated
  // Starting currency (#182 soft-gap round) -- five denominations, not gold-only, mirroring the
  // sheet's own Currency section exactly so a background can grant "5 sp" without an awkward
  // fractional gold value.
  const [bgStartingCurrency, setBgStartingCurrency] = useState<Record<"cp" | "sp" | "ep" | "gp" | "pp", string>>({
    cp: "0",
    sp: "0",
    ep: "0",
    gp: "0",
    pp: "0",
  });
  const [bgFeatures, setBgFeatures] = useState<BgFeatureRow[]>([]);
  const [bgVariantTables, setBgVariantTables] = useState<BgVariantTableRow[]>([]);
  const [bgCloneFrom, setBgCloneFrom] = useState("");
  const [bgGrantedFeatsText, setBgGrantedFeatsText] = useState(""); // comma-separated feat names (#126)

  // Subrace / subclass parent (ability bonuses, traits, and level rows are reused from above).
  const [parentRace, setParentRace] = useState("");
  const [parentClass, setParentClass] = useState("");
  const [subclassFeatureRows, setSubclassFeatureRows] = useState<SubclassFeatureRow[]>([]);
  const [subclassSpellRows, setSubclassSpellRows] = useState<SubclassSpellRow[]>([]);
  const [subclassResourceRows, setSubclassResourceRows] = useState<ResourceRow[]>([]);

  // Feat fields (ability bonuses reused from above).
  const [featDescription, setFeatDescription] = useState("");
  const [featAc, setFeatAc] = useState("0");
  const [featAtk, setFeatAtk] = useState("0");
  const [featDmg, setFeatDmg] = useState("0");
  const [featDC, setFeatDC] = useState("0");
  const [featSpellAtk, setFeatSpellAtk] = useState("0");
  const [featSaveBonus, setFeatSaveBonus] = useState("0");
  const [featInitiativeBonus, setFeatInitiativeBonus] = useState("0");
  const [featSkillProficiencies, setFeatSkillProficiencies] = useState<string[]>([]);
  const [featGrantedSpells, setFeatGrantedSpells] = useState<FeatGrantedSpellRow[]>([]);
  const [featSpellChoices, setFeatSpellChoices] = useState<FeatSpellChoiceRow[]>([]);
  const [featPrereqAbility, setFeatPrereqAbility] = useState<Partial<Record<Dnd5eAbility, string>>>({});
  const [featPrereqLevel, setFeatPrereqLevel] = useState("0");
  const [featPrereqText, setFeatPrereqText] = useState("");
  // Sharpshooter/GWM-style optional attack tradeoff (#167) -- attackPenalty 0 means "no tradeoff
  // authored", matching how the other optional-feature fields here use a zero/blank sentinel.
  const [featOptAttackPenalty, setFeatOptAttackPenalty] = useState("0");
  const [featOptDamageBonus, setFeatOptDamageBonus] = useState("0");
  // "" = no ability-to-damage bonus (#167) -- the generic Agonizing-Blast-alike.
  const [featDamageAbilityBonus, setFeatDamageAbilityBonus] = useState<Dnd5eAbility | "">("");
  // Tough/Mobile/Resilient (#182) -- extra HP per level, always-on speed bonus, and saving-throw
  // proficiency grants.
  const [featHpBonusPerLevel, setFeatHpBonusPerLevel] = useState("0");
  const [featSpeedBonus, setFeatSpeedBonus] = useState("0");
  const [featSavingThrowProficiencies, setFeatSavingThrowProficiencies] = useState<Dnd5eAbility[]>([]);
  // Darkvision range in feet (#182) -- previously race-trait-only; a feat can now grant it too.
  const [featDarkvisionFeet, setFeatDarkvisionFeet] = useState("0");

  // Spell fields
  const [spellDescription, setSpellDescription] = useState("");
  const [spellLevel, setSpellLevel] = useState("0");
  const [spellSchool, setSpellSchool] = useState("");
  const [spellCastingTime, setSpellCastingTime] = useState("1 action");
  const [spellRange, setSpellRange] = useState("");
  const [spellDuration, setSpellDuration] = useState("");
  const [spellRequiresAttackRoll, setSpellRequiresAttackRoll] = useState(false);
  const [spellSaveAbility, setSpellSaveAbility] = useState<Dnd5eAbility | "">("");
  const [spellDamageDice, setSpellDamageDice] = useState("");
  const [spellDamageType, setSpellDamageType] = useState("");
  // Verbal/Somatic/Material components (#182) -- previously only expressible in free-text
  // description.
  const [spellVerbal, setSpellVerbal] = useState(false);
  const [spellSomatic, setSpellSomatic] = useState(false);
  const [spellMaterial, setSpellMaterial] = useState(false);
  const [spellMaterialConsumed, setSpellMaterialConsumed] = useState(false);
  const [spellMaterialCost, setSpellMaterialCost] = useState("");
  // First-class healing (#182) -- mirrors spellDamageDice's shape; kept separate so a spell
  // can't be "damage" and "healing" at once by accident.
  const [spellHealingDice, setSpellHealingDice] = useState("");
  const [spellHealingBonus, setSpellHealingBonus] = useState("0");
  // Lightweight structured save-effect riders (#182) -- a hint, not a simulation, same register
  // as the optional attack tradeoff below.
  const [spellSaveEffect, setSpellSaveEffect] = useState<"none" | "half" | "negates">("none");
  const [spellConditionImposed, setSpellConditionImposed] = useState("");
  const [spellAreaOfEffect, setSpellAreaOfEffect] = useState("");
  const [spellRitual, setSpellRitual] = useState(false);
  const [spellConcentration, setSpellConcentration] = useState(false);
  const [spellClasses, setSpellClasses] = useState("");
  // Attack/damage buff this spell grants on cast (#110-113) -- distinct from spellDamageDice/
  // spellDamageType above, which is damage the spell itself deals (Magic Missile); this is
  // bonus applied to the caster's own later weapon attack (Wrathful Smite, Bless).
  const [spellBuffAttackBonus, setSpellBuffAttackBonus] = useState("0");
  const [spellBuffAttackDice, setSpellBuffAttackDice] = useState("");
  const [spellBuffDamageBonus, setSpellBuffDamageBonus] = useState("0");
  const [spellBuffDamageDice, setSpellBuffDamageDice] = useState("");
  const [spellBuffDamageType, setSpellBuffDamageType] = useState("");
  // Extra dice added to a saving throw roll (e.g. Bless's +1d4 to saves) -- schema field existed
  // since #166 but this form never exposed it until now (#169), same class of gap as the trait/
  // feat editors already found and fixed.
  const [spellBuffSaveDice, setSpellBuffSaveDice] = useState("");
  const [spellBuffConsumption, setSpellBuffConsumption] = useState<"per-hit" | "once">("per-hit");
  // Whether this buff also applies to a spell attack (a cantrip, Eldritch Blast), not just a
  // weapon attack (#169) -- e.g. Hex's "whenever you hit it with an attack", vs. Hunter's Mark's
  // weapon-only text.
  const [spellBuffAppliesToSpellAttacks, setSpellBuffAppliesToSpellAttacks] = useState(false);
  // AC/speed while the buff is up (#174) -- Shield's +5 AC, Longstrider's +10 ft, Boots of
  // Speed's doubling. Kept as strings like every other numeric field in this form.
  const [spellBuffAcBonus, setSpellBuffAcBonus] = useState("0");
  const [spellBuffSpeedBonus, setSpellBuffSpeedBonus] = useState("0");
  const [spellBuffSpeedMultiplier, setSpellBuffSpeedMultiplier] = useState("1");
  // A choice of damage type instead of one fixed type (#180) -- e.g. Spirit-Guardians-style
  // radiant-or-necrotic, decided by the caster when the effect is created. Comma-separated;
  // empty means "use Damage type as-is" (the existing single-type behavior).
  const [spellBuffDamageTypeOptionsText, setSpellBuffDamageTypeOptionsText] = useState("");
  // Grants a flying speed while active (#182) -- the Fly spell. 0 = grants nothing.
  const [spellBuffFlySpeed, setSpellBuffFlySpeed] = useState("0");
  // "At Higher Levels" scaling (#117-120) -- dice appended per slot level above the spell's own
  // level, plus a freeform note for upcasts that aren't extra dice on one roll.
  const [spellScalingDicePerLevel, setSpellScalingDicePerLevel] = useState("");
  const [spellScalingNote, setSpellScalingNote] = useState("");

  // Item fields (abilityBonuses reused from above; kind drives which fields apply)
  const [itemDescription, setItemDescription] = useState("");
  const [itemKind, setItemKind] = useState<"weapon" | "armor" | "gear" | "magic">("weapon");
  const [itemWeight, setItemWeight] = useState("0");
  const [itemValue, setItemValue] = useState("0");
  const [itemDamageDice, setItemDamageDice] = useState("");
  const [itemDamageType, setItemDamageType] = useState("");
  const [itemProperties, setItemProperties] = useState("");
  const [itemBaseAC, setItemBaseAC] = useState("10");
  const [itemDexBonus, setItemDexBonus] = useState(false);
  const [itemMaxDexBonus, setItemMaxDexBonus] = useState("");
  const [itemStealthDisadvantage, setItemStealthDisadvantage] = useState(false);
  const [itemArmorCategory, setItemArmorCategory] = useState<"light" | "medium" | "heavy" | "shield">("medium");
  const [itemCategory, setItemCategory] = useState("");
  const [itemRarity, setItemRarity] = useState("");
  const [itemAcBonus, setItemAcBonus] = useState("0");
  const [itemSaveBonus, setItemSaveBonus] = useState("0");
  // Sets an ability score to a fixed value while equipped, rather than adding to it (#182) --
  // Amulet of Health-style. Blank = doesn't set that ability.
  const [itemAbilityScoreSetTo, setItemAbilityScoreSetTo] = useState<Partial<Record<Dnd5eAbility, string>>>({});
  // Charge/usage tracking (#182) -- Wand of Magic Missiles-style "N total charges, each use
  // costs M, recharges on a rest". 0 max charges = no tracking (the default, every existing item).
  const [itemMaxCharges, setItemMaxCharges] = useState("0");
  const [itemChargeCost, setItemChargeCost] = useState("1");
  const [itemChargeRecharge, setItemChargeRecharge] = useState<"short" | "long" | "none">("long");
  const [itemMagicBonus, setItemMagicBonus] = useState("0");
  const [itemRequiresAttunement, setItemRequiresAttunement] = useState(false);
  const [itemGrantedResistancesText, setItemGrantedResistancesText] = useState(""); // comma-separated
  // A toggleable effect (#166) -- e.g. Flame Tongue's activatable +2d6 fire. Same field set and
  // "always present, hasBuffEffect() decides if it's meaningful" convention as the spell buff
  // fields above (spellBuffAttackBonus etc.).
  const [itemToggleAttackBonus, setItemToggleAttackBonus] = useState("0");
  const [itemToggleAttackDice, setItemToggleAttackDice] = useState("");
  const [itemToggleDamageBonus, setItemToggleDamageBonus] = useState("0");
  const [itemToggleDamageDice, setItemToggleDamageDice] = useState("");
  const [itemToggleDamageType, setItemToggleDamageType] = useState("");
  // Same two additions as the spell buff editor above, same reason (#169).
  const [itemToggleSaveDice, setItemToggleSaveDice] = useState("");
  const [itemToggleAppliesToSpellAttacks, setItemToggleAppliesToSpellAttacks] = useState(false);
  const [itemToggleAcBonus, setItemToggleAcBonus] = useState("0");
  const [itemToggleSpeedBonus, setItemToggleSpeedBonus] = useState("0");
  const [itemToggleSpeedMultiplier, setItemToggleSpeedMultiplier] = useState("1");
  const [itemToggleDamageTypeOptionsText, setItemToggleDamageTypeOptionsText] = useState("");
  // Grants a flying speed while active (#182) -- Broom of Flying. 0 = grants nothing.
  const [itemToggleFlySpeed, setItemToggleFlySpeed] = useState("0");

  // Monster fields
  const [monsterSize, setMonsterSize] = useState("Medium");
  const [monsterType, setMonsterType] = useState("beast");
  const [monsterAlignment, setMonsterAlignment] = useState("unaligned");
  const [monsterCr, setMonsterCr] = useState("1");
  const [monsterXp, setMonsterXp] = useState("0");
  const [monsterAc, setMonsterAc] = useState("10");
  const [monsterHp, setMonsterHp] = useState("10");
  const [monsterHitDice, setMonsterHitDice] = useState("");
  const [monsterSpeedText, setMonsterSpeedText] = useState("walk:30");
  const [monsterStr, setMonsterStr] = useState("10");
  const [monsterDex, setMonsterDex] = useState("10");
  const [monsterCon, setMonsterCon] = useState("10");
  const [monsterInt, setMonsterInt] = useState("10");
  const [monsterWis, setMonsterWis] = useState("10");
  const [monsterCha, setMonsterCha] = useState("10");
  const [monsterPassivePerception, setMonsterPassivePerception] = useState("10");
  // #125: darkvision/blindsight/tremorsense/truesight -- previously only passivePerception
  // existed, so a custom monster could never have darkvision (see customMonsterToSrdShape).
  const [monsterDarkvision, setMonsterDarkvision] = useState("");
  const [monsterBlindsight, setMonsterBlindsight] = useState("");
  const [monsterTremorsense, setMonsterTremorsense] = useState("");
  const [monsterTruesight, setMonsterTruesight] = useState("");
  const [monsterLanguages, setMonsterLanguages] = useState("");
  const [monsterVulnerabilities, setMonsterVulnerabilities] = useState("");
  const [monsterResistances, setMonsterResistances] = useState("");
  const [monsterImmunities, setMonsterImmunities] = useState("");
  const [monsterConditionImmunities, setMonsterConditionImmunities] = useState("");
  const [monsterSkillsText, setMonsterSkillsText] = useState("");
  const [monsterSpecialAbilitiesText, setMonsterSpecialAbilitiesText] = useState("");
  const [monsterActionsText, setMonsterActionsText] = useState("");
  const [monsterLegendaryActionsText, setMonsterLegendaryActionsText] = useState("");
  const [monsterLegendaryActionsPerRound, setMonsterLegendaryActionsPerRound] = useState("3");

  // Deity fields (reference content; nothing computes off them yet)
  const [deityPantheon, setDeityPantheon] = useState("");
  const [deityTitle, setDeityTitle] = useState("");
  const [deityCategory, setDeityCategory] = useState("");
  const [deityAlignment, setDeityAlignment] = useState("");
  const [deityDomainsText, setDeityDomainsText] = useState("");
  const [deityProvince, setDeityProvince] = useState("");
  const [deitySymbol, setDeitySymbol] = useState("");
  const [deityDescription, setDeityDescription] = useState("");

  // Language fields
  const [languageType, setLanguageType] = useState("");
  const [languageScript, setLanguageScript] = useState("");
  const [languageSpeakersText, setLanguageSpeakersText] = useState("");
  const [languageDescription, setLanguageDescription] = useState("");

  async function approveItem(id: number) {
    setError(null);
    try {
      await customContentApi.approveCustomContent(id);
      refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Approve failed");
    }
  }

  function refresh() {
    customContentApi
      .listCustomContent()
      .then(backfillDefaults)
      .then((all) => {
        setItems(all.filter((i) => i.createdByUserId === user?.id));
        // Every custom spell *visible* to this user, not just their own -- these feed both the
        // spell-name autocompletes and the unresolved-name warning, and the sheet resolves against
        // the same set, so anything narrower would suggest too little and warn too much.
        setVisibleSpells(all.filter((i) => i.type === "spell"));
        // Same "visible, not just own" convention for feats (#126) -- backs the background
        // editor's grantedFeats autocomplete/warning, and the wizard resolves grants against the
        // same set.
        setVisibleFeats(all.filter((i) => i.type === "feat"));
        setVisibleClasses(all.filter((i) => i.type === "class"));
        setVisibleRaces(all.filter((i) => i.type === "race"));
        setVisibleItems(all.filter((i) => i.type === "item"));
      })
      .catch((err) => setError(err.message));
    if (canManageAllContent) {
      adminApi.listAllContent().then(setAllContentSummaries).catch((err) => setError(err.message));
    }
  }

  useEffect(refresh, [user?.id]);

  // Opens straight into the editor for editContentId (#134) once on mount -- the full item is
  // fetched separately since the admin summary list it was clicked from doesn't carry `data`.
  useEffect(() => {
    if (editContentId === undefined) return;
    customContentApi
      .getCustomContent(editContentId)
      .then((item) => backfillDefaults([item])[0])
      .then(startEdit)
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load item"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editContentId]);

  /** Parses and uploads a JSON pack against the currently selected System -- each row is
   * validated server-side through the same per-type schema the New Item form uses, so nothing an
   * import creates could not also have been hand-entered. Errors are per-row (#123): one bad row
   * in a 60-item pack doesn't lose the other 59. */
  async function handleImport() {
    setImportError(null);
    setImportResults(null);
    let parsed: unknown;
    try {
      parsed = JSON.parse(importText);
    } catch {
      setImportError("Not valid JSON.");
      return;
    }
    if (!Array.isArray(parsed)) {
      setImportError('Expected a JSON array of { "type", "name", "data" } objects.');
      return;
    }
    setImportBusy(true);
    try {
      const results = await customContentApi.importCustomContent(system, parsed as { type: CustomContentType; name: string; data: unknown }[]);
      setImportResults(results);
      refresh();
    } catch (err) {
      setImportError(err instanceof Error ? err.message : "Import failed");
    } finally {
      setImportBusy(false);
    }
  }

  function handleImportFile(file: File) {
    const reader = new FileReader();
    reader.onload = () => {
      setImportText(String(reader.result ?? ""));
      setImportResults(null);
      setImportError(null);
    };
    reader.readAsText(file);
  }

  // SRD plus every visible custom spell, deduped by name (a homebrew spell may deliberately
  // shadow an SRD one). Backs both spell-name autocompletes and the unresolved-name check, so
  // the thing suggested and the thing accepted can't drift apart.
  const spellNameOptions = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const name of [...SRD_SPELLS.map((s) => s.name), ...visibleSpells.map((i) => i.name.trim())]) {
      const key = name.trim().toLowerCase();
      if (key && !seen.has(key)) {
        seen.add(key);
        out.push(name);
      }
    }
    return out;
  }, [visibleSpells]);
  const knownSpellNames = useMemo(
    () => new Set(spellNameOptions.map((n) => n.toLowerCase())),
    [spellNameOptions],
  );

  /** Resolves a typed spell name to the id and level stored on the sheet: an SRD spell, else a
   * visible custom one (`custom-${id}`, matching customSpellToSrdShape). Without the custom leg a
   * homebrew spell saves with an empty id and renders on the sheet as a bare name. */
  function resolveSpellName(name: string): { srdId: string; level: number } | null {
    const key = name.trim().toLowerCase();
    if (!key) return null;
    const srd = SRD_SPELLS.find((sp) => sp.name.toLowerCase() === key);
    if (srd) return { srdId: srd.id, level: srd.level };
    const custom = visibleSpells.find((i) => i.name.trim().toLowerCase() === key);
    if (custom) return { srdId: `custom-${custom.id}`, level: (custom.data as { level?: number }).level ?? 0 };
    return null;
  }

  // SRD plus every visible custom feat, deduped by name -- same convention as spellNameOptions,
  // backing the background editor's grantedFeats (#126) autocomplete and unresolved-name check.
  const featNameOptions = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const name of [...SRD_FEATS.map((f) => f.name), ...visibleFeats.map((i) => i.name.trim())]) {
      const key = name.trim().toLowerCase();
      if (key && !seen.has(key)) {
        seen.add(key);
        out.push(name);
      }
    }
    return out;
  }, [visibleFeats]);

  /** Resolves a typed feat name to the reference id a background's grantedFeats stores -- an SRD
   * feat id, or `custom-${id}` matching resolveGrantedFeat's (custom-content.ts) expectation. */
  function resolveFeatId(name: string): string | null {
    const key = name.trim().toLowerCase();
    if (!key) return null;
    const srd = SRD_FEATS.find((f) => f.name.toLowerCase() === key);
    if (srd) return srd.id;
    const custom = visibleFeats.find((i) => i.name.trim().toLowerCase() === key);
    if (custom) return `custom-${custom.id}`;
    return null;
  }

  // SRD weapons/armor/gear plus every visible custom item, deduped by name -- backs the class
  // starting-equipment name autocomplete (#158) and its unresolved-name check.
  const itemNameOptions = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const name of [
      ...SRD_WEAPONS.map((w) => w.name),
      ...SRD_ARMOR.map((a) => a.name),
      ...SRD_GEAR.map((g) => g.name),
      ...visibleItems.map((i) => i.name.trim()),
    ]) {
      const key = name.trim().toLowerCase();
      if (key && !seen.has(key)) {
        seen.add(key);
        out.push(name);
      }
    }
    return out;
  }, [visibleItems]);
  const knownItemNames = useMemo(() => new Set(itemNameOptions.map((n) => n.toLowerCase())), [itemNameOptions]);

  /** Resolves a typed item name to the itemId a class's startingEquipment stores -- an SRD
   * weapon/armor/gear id, or `custom-${id}` matching resolveEquipmentEntry's expectation. */
  function resolveItemId(name: string): string | null {
    const key = name.trim().toLowerCase();
    if (!key) return null;
    const weapon = SRD_WEAPONS.find((w) => w.name.toLowerCase() === key);
    if (weapon) return weapon.id;
    const armor = SRD_ARMOR.find((a) => a.name.toLowerCase() === key);
    if (armor) return armor.id;
    const gear = SRD_GEAR.find((g) => g.name.toLowerCase() === key);
    if (gear) return gear.id;
    const custom = visibleItems.find((i) => i.name.trim().toLowerCase() === key);
    if (custom) return `custom-${custom.id}`;
    return null;
  }

  /** Reverses resolveItemId for loading an existing class into the editor -- an itemId back to
   * its display name, so the fixed-equipment rows show "Rapier" instead of the raw id. */
  function itemNameFromId(itemId: string): string {
    if (itemId.startsWith("custom-")) {
      const custom = visibleItems.find((i) => `custom-${i.id}` === itemId);
      if (custom) return custom.name;
    }
    const weapon = SRD_WEAPONS.find((w) => w.id === itemId);
    if (weapon) return weapon.name;
    const armor = SRD_ARMOR.find((a) => a.id === itemId);
    if (armor) return armor.name;
    const gear = SRD_GEAR.find((g) => g.id === itemId);
    if (gear) return gear.name;
    return itemId;
  }

  /** Parses one equipmentOptionsText line ("Label | item xQty, item xQty") into an EquipmentOption,
   * resolving each item name through resolveItemId. Unresolved names fall back to the raw typed
   * text as itemId (mirroring resolveFeatId's `?? name` fallback) so a typo is visibly wrong on
   * the sheet rather than silently dropped. */
  // Items within an option are ";"-separated, not ","  -- 24 SRD weapon/gear names contain a
  // literal comma ("Crossbow, hand", "Hammer, sledge", "Pick, miner's", "Oil (flask)" and others),
  // so splitting on "," silently shredded those names into two unresolvable fragments. No SRD
  // name contains a semicolon.
  function parseEquipmentOptionLine(line: string): { label: string; items: EquipmentEntry[] } | null {
    const [labelPart, itemsPart] = line.split("|");
    const label = labelPart?.trim();
    if (!label) return null;
    const items = (itemsPart ?? "")
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((entry) => {
        const match = entry.match(/^(.*?)(?:\s*x\s*(\d+))?$/i);
        const rawName = (match?.[1] ?? entry).trim();
        const quantity = match?.[2] ? Number(match[2]) : 1;
        return { itemId: resolveItemId(rawName) ?? rawName, quantity };
      });
    return { label, items };
  }

  /** Every item name typed in an equipment-choices textarea, raw (pre-resolution) -- used only for
   * the unresolved-name warning, kept separate from parseEquipmentOptionLine so the warning check
   * never has to guess whether an already-resolved itemId was a match or a same-as-typed miss. */
  function itemNamesInOptionsText(text: string): string[] {
    return text
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .flatMap((line) =>
        (line.split("|")[1] ?? "")
          .split(";")
          .map((s) => s.trim())
          .filter(Boolean)
          .map((entry) => entry.replace(/\s*x\s*\d+$/i, "").trim()),
      );
  }

  /** Reverse of parseEquipmentOptionLine, for loading an existing class's choices into the
   * editor's textarea form. */
  function formatEquipmentOptionLine(option: { label: string; items: EquipmentEntry[] }): string {
    const itemsText = option.items.map((it) => (it.quantity > 1 ? `${itemNameFromId(it.itemId)} x${it.quantity}` : itemNameFromId(it.itemId))).join("; ");
    return itemsText ? `${option.label} | ${itemsText}` : option.label;
  }

  // Shared by the race and subrace save paths (#124) -- a closure (not a top-level helper) since
  // resolving a trait's granted spell names needs resolveSpellName's visibleSpells lookup, the
  // same resolver a feat's grantedSpells already uses.
  function traitRowsToData(rows: TraitRow[]): RaceTrait[] {
    return rows
      .filter((r) => r.name.trim() !== "")
      .map((r) => ({
        id: r.id,
        name: r.name.trim(),
        description: r.description.trim(),
        darkvisionFeet: Number(r.darkvisionFeet) || 0,
        damageResistances: splitCsv(r.damageResistancesText),
        grantedSpells: r.grantedSpells
          .filter((s) => s.name.trim() !== "")
          .map((s) => {
            const resolved = resolveSpellName(s.name.trim());
            return {
              name: s.name.trim(),
              srdId: resolved?.srdId,
              level: resolved?.level ?? 0,
              atWill: s.atWill,
              minLevel: s.minLevel.trim() ? Number(s.minLevel) || undefined : undefined,
              castAtLevel: s.castAtLevel.trim() ? Number(s.castAtLevel) || undefined : undefined,
            };
          }),
        extraCritDice: Number(r.extraCritDice) || 0,
        abilityBonuses: Object.fromEntries(
          Object.entries(r.abilityBonuses)
            .map(([k, v]) => [k, Number(v) || 0])
            .filter(([, v]) => v !== 0),
        ),
        acBonus: Number(r.acBonus) || 0,
        attackBonus: Number(r.attackBonus) || 0,
        damageBonus: Number(r.damageBonus) || 0,
        spellDCBonus: Number(r.spellDCBonus) || 0,
        spellAttackBonus: Number(r.spellAttackBonus) || 0,
        saveBonus: Number(r.saveBonus) || 0,
        initiativeBonus: Number(r.initiativeBonus) || 0,
        optionalAttackModifier:
          Number(r.optAttackPenalty) > 0 || Number(r.optDamageBonus) > 0
            ? { attackPenalty: Number(r.optAttackPenalty) || 0, damageBonus: Number(r.optDamageBonus) || 0 }
            : undefined,
        damageAbilityBonus: r.damageAbilityBonus || undefined,
        hpBonusPerLevel: Number(r.hpBonusPerLevel) || 0,
        speedBonus: Number(r.speedBonus) || 0,
        savingThrowProficiencies: r.savingThrowProficiencies,
        naturalArmorBase: r.naturalArmorBase.trim() ? Number(r.naturalArmorBase) || 0 : undefined,
        naturalArmorAbility: r.naturalArmorAbility || undefined,
        naturalArmorAllowsLightArmor: r.naturalArmorAllowsLightArmor,
        companionKind: "monster",
        climbSpeed: r.climbSpeed.trim() ? Number(r.climbSpeed) || 0 : undefined,
        swimSpeed: r.swimSpeed.trim() ? Number(r.swimSpeed) || 0 : undefined,
        flySpeed: r.flySpeed.trim() ? Number(r.flySpeed) || 0 : undefined,
        burrowSpeed: r.burrowSpeed.trim() ? Number(r.burrowSpeed) || 0 : undefined,
        grantsCompanion: false,
        skillProficiencies: r.skillProficiencies,
      }));
  }

  function resetForm() {
    setEditingId(null);
    setName("");
    setAbilityBonuses({});
    setRaceAbilityChoicesText("");
    setSpeed("30");
    setSize("Medium");
    setLanguages("");
    setTraitRows([]);
    setHitDie("8");
    setCasterType("none");
    setClassResourceRows([]);
    setLevelRows([emptyLevelRow(1)]);
    setClassEquipmentFixed([]);
    setClassEquipmentChoices([]);
    setBgSkillsFixed([]);
    setBgSkillChoices([]);
    setBgToolsFixed("");
    setBgToolChoices([]);
    setBgLanguagesFixed([]);
    setBgLanguagesAnyCount("0");
    setBgEquipmentItems("");
    setBgStartingCurrency({ cp: "0", sp: "0", ep: "0", gp: "0", pp: "0" });
    setBgFeatures([]);
    setBgVariantTables([]);
    setBgCloneFrom("");
    setBgGrantedFeatsText("");
    setParentRace("");
    setParentClass("");
    setSubclassFeatureRows([]);
    setSubclassSpellRows([]);
    setSubclassResourceRows([]);
    setFeatDescription("");
    setFeatAc("0");
    setFeatAtk("0");
    setFeatDmg("0");
    setFeatDC("0");
    setFeatSpellAtk("0");
    setFeatSaveBonus("0");
    setFeatInitiativeBonus("0");
    setFeatOptAttackPenalty("0");
    setFeatOptDamageBonus("0");
    setFeatDamageAbilityBonus("");
    setFeatHpBonusPerLevel("0");
    setFeatSpeedBonus("0");
    setFeatSavingThrowProficiencies([]);
    setFeatSkillProficiencies([]);
    setFeatDarkvisionFeet("0");
    setFeatGrantedSpells([]);
    setFeatSpellChoices([]);
    setFeatPrereqAbility({});
    setFeatPrereqLevel("0");
    setFeatPrereqText("");
    setSpellDescription("");
    setSpellLevel("0");
    setSpellSchool("");
    setSpellCastingTime("1 action");
    setSpellRange("");
    setSpellDuration("");
    setSpellRequiresAttackRoll(false);
    setSpellSaveAbility("");
    setSpellDamageDice("");
    setSpellDamageType("");
    setSpellVerbal(false);
    setSpellSomatic(false);
    setSpellMaterial(false);
    setSpellMaterialConsumed(false);
    setSpellMaterialCost("");
    setSpellHealingDice("");
    setSpellHealingBonus("0");
    setSpellSaveEffect("none");
    setSpellConditionImposed("");
    setSpellAreaOfEffect("");
    setSpellRitual(false);
    setSpellConcentration(false);
    setSpellClasses("");
    setSpellBuffAttackBonus("0");
    setSpellBuffAttackDice("");
    setSpellBuffDamageBonus("0");
    setSpellBuffDamageDice("");
    setSpellBuffDamageType("");
    setSpellBuffSaveDice("");
    setSpellBuffConsumption("per-hit");
    setSpellBuffAppliesToSpellAttacks(false);
    setSpellBuffAcBonus("0");
    setSpellBuffSpeedBonus("0");
    setSpellBuffSpeedMultiplier("1");
    setSpellBuffDamageTypeOptionsText("");
    setSpellBuffFlySpeed("0");
    setSpellScalingDicePerLevel("");
    setSpellScalingNote("");
    setItemDescription("");
    setItemKind("weapon");
    setItemWeight("0");
    setItemValue("0");
    setItemDamageDice("");
    setItemDamageType("");
    setItemProperties("");
    setItemBaseAC("10");
    setItemDexBonus(false);
    setItemMaxDexBonus("");
    setItemStealthDisadvantage(false);
    setItemArmorCategory("medium");
    setItemCategory("");
    setItemRarity("");
    setItemAcBonus("0");
    setItemSaveBonus("0");
    setItemAbilityScoreSetTo({});
    setItemMaxCharges("0");
    setItemChargeCost("1");
    setItemChargeRecharge("long");
    setItemMagicBonus("0");
    setItemRequiresAttunement(false);
    setItemGrantedResistancesText("");
    setItemToggleAttackBonus("0");
    setItemToggleAttackDice("");
    setItemToggleDamageBonus("0");
    setItemToggleDamageDice("");
    setItemToggleDamageType("");
    setItemToggleSaveDice("");
    setItemToggleAppliesToSpellAttacks(false);
    setItemToggleAcBonus("0");
    setItemToggleSpeedBonus("0");
    setItemToggleSpeedMultiplier("1");
    setItemToggleDamageTypeOptionsText("");
    setItemToggleFlySpeed("0");
    setMonsterSize("Medium");
    setMonsterType("beast");
    setMonsterAlignment("unaligned");
    setMonsterCr("1");
    setMonsterXp("0");
    setMonsterAc("10");
    setMonsterHp("10");
    setMonsterHitDice("");
    setMonsterSpeedText("walk:30");
    setMonsterStr("10");
    setMonsterDex("10");
    setMonsterCon("10");
    setMonsterInt("10");
    setMonsterWis("10");
    setMonsterCha("10");
    setMonsterPassivePerception("10");
    setMonsterDarkvision("");
    setMonsterBlindsight("");
    setMonsterTremorsense("");
    setMonsterTruesight("");
    setMonsterLanguages("");
    setMonsterVulnerabilities("");
    setMonsterResistances("");
    setMonsterImmunities("");
    setMonsterConditionImmunities("");
    setMonsterSkillsText("");
    setMonsterSpecialAbilitiesText("");
    setMonsterActionsText("");
    setMonsterLegendaryActionsText("");
    setMonsterLegendaryActionsPerRound("3");
    setDeityPantheon("");
    setDeityTitle("");
    setDeityCategory("");
    setDeityAlignment("");
    setDeityDomainsText("");
    setDeityProvince("");
    setDeitySymbol("");
    setDeityDescription("");
    setLanguageType("");
    setLanguageScript("");
    setLanguageSpeakersText("");
    setLanguageDescription("");
  }

  function startEdit(item: CustomContent) {
    setEditingId(item.id);
    setSystem(item.system);
    setType(item.type);
    setName(item.name);
    if (item.type === "race") {
      // Normalizes legacy string[] traits through the same schema the backend validates
      // against (upgradeTraitStrings), same as the background parse below.
      const d = customRaceDataSchema.parse(item.data);
      const bonuses: Partial<Record<Dnd5eAbility, string>> = {};
      for (const [k, v] of Object.entries(d.abilityBonuses)) bonuses[k as Dnd5eAbility] = String(v);
      setAbilityBonuses(bonuses);
      setRaceAbilityChoicesText(d.abilityBonusChoices.map((c) => c.amount).join(", "));
      setSpeed(String(d.speed));
      setSize(d.size);
      setLanguages(d.languages.join(", "));
      setTraitRows(dataToTraitRows(d.traits));
    } else if (item.type === "class") {
      const d = item.data as {
        hitDie: number;
        casterType: "none" | "prepared" | "known" | "pact";
        levels: { level: number; cantripsKnown?: number; spellsKnown?: number; slots?: Record<string, number>; features?: string[]; martial?: ParsedMartial }[];
        resources?: SubclassResource[];
        startingEquipment?: { fixed: EquipmentEntry[]; choices: { options: { label: string; items: EquipmentEntry[] }[] }[] };
      };
      setHitDie(String(d.hitDie));
      setCasterType(d.casterType);
      setLevelRows(levelsToRows(d.levels));
      setClassResourceRows(
        (d.resources ?? []).map((r) => ({
          id: r.id,
          name: r.name,
          level: String(r.level),
          uses: String(r.uses),
          usesFormula: r.usesFormula,
          usesAbility: r.usesAbility ?? "cha",
          recharge: r.recharge,
          note: r.note,
          spendsFrom: r.spendsFrom ?? "",
          optionsText: (r.options ?? []).join(", "),
        })),
      );
      setClassEquipmentFixed(
        (d.startingEquipment?.fixed ?? []).map((f) => ({
          id: `class-equip-fixed-${crypto.randomUUID()}`,
          name: itemNameFromId(f.itemId),
          quantity: String(f.quantity),
        })),
      );
      setClassEquipmentChoices(
        (d.startingEquipment?.choices ?? []).map((c) => ({
          id: `class-equip-choice-${crypto.randomUUID()}`,
          optionsText: c.options.map(formatEquipmentOptionLine).join("\n"),
        })),
      );
    } else if (item.type === "background") {
      // Normalizes both legacy flat rows and the new structured shape through the same schema
      // the backend validates against, so the builder never needs its own duplicate shim.
      const d = customBackgroundDataSchema.parse(item.data);
      setBgSkillsFixed(d.skills.fixed);
      setBgSkillChoices(
        d.skills.choices.map((c) => ({
          count: String(c.count),
          kind: c.from.kind,
          skillIds: c.from.kind === "list" ? c.from.skillIds : [],
          abilities: c.from.kind === "ability" ? c.from.abilities : [],
        })),
      );
      setBgToolsFixed(d.tools.fixed.join(", "));
      setBgToolChoices(d.tools.choices.map((c) => ({ count: String(c.count), from: c.from.join(", ") })));
      setBgLanguagesFixed(d.languages.fixed);
      setBgLanguagesAnyCount(String(d.languages.anyCount));
      setBgEquipmentItems(d.equipment.items.join(", "));
      setBgStartingCurrency({
        cp: String(d.equipment.startingCurrency.cp),
        sp: String(d.equipment.startingCurrency.sp),
        ep: String(d.equipment.startingCurrency.ep),
        gp: String(d.equipment.startingCurrency.gp),
        pp: String(d.equipment.startingCurrency.pp),
      });
      setBgFeatures(
        d.features.map((f) => ({
          id: f.id,
          name: f.name,
          description: f.description,
          abilityBonuses: Object.fromEntries(
            Object.entries(f.abilityBonuses).map(([k, v]) => [k, String(v)]),
          ) as Partial<Record<Dnd5eAbility, string>>,
          acBonus: String(f.acBonus),
          attackBonus: String(f.attackBonus),
          damageBonus: String(f.damageBonus),
          spellDCBonus: String(f.spellDCBonus),
          spellAttackBonus: String(f.spellAttackBonus),
          saveBonus: String(f.saveBonus),
          initiativeBonus: String(f.initiativeBonus),
          optAttackPenalty: String(f.optionalAttackModifier?.attackPenalty ?? 0),
          optDamageBonus: String(f.optionalAttackModifier?.damageBonus ?? 0),
          damageAbilityBonus: f.damageAbilityBonus ?? "",
          hpBonusPerLevel: String(f.hpBonusPerLevel),
          speedBonus: String(f.speedBonus),
          savingThrowProficiencies: f.savingThrowProficiencies,
          skillProficiencies: f.skillProficiencies,
          darkvisionFeet: f.darkvisionFeet !== undefined ? String(f.darkvisionFeet) : "0",
        })),
      );
      setBgVariantTables(
        d.variantTables.map((t) => ({
          id: t.id,
          title: t.title,
          pickCount: String(t.pickCount),
          variants: t.variants,
        })),
      );
      // Stored as reference ids; shown as names to edit, matching every other name-typed field
      // here. A ref that no longer resolves (SRD id typo'd, custom feat deleted) is shown as the
      // raw stored string rather than silently dropped, so re-saving the background doesn't lose
      // it -- the unresolved-name warning below will flag it for the author to fix or remove.
      setBgGrantedFeatsText(
        d.grantedFeats
          .map((ref) => {
            if (ref.startsWith("custom-")) {
              const id = Number(ref.slice("custom-".length));
              return visibleFeats.find((f) => f.id === id)?.name ?? ref;
            }
            return SRD_FEATS.find((f) => f.id === ref)?.name ?? ref;
          })
          .join(", "),
      );
    } else if (item.type === "subrace") {
      const d = customSubraceDataSchema.parse(item.data);
      setParentRace(d.parentRace);
      const bonuses: Partial<Record<Dnd5eAbility, string>> = {};
      for (const [k, v] of Object.entries(d.abilityBonuses)) bonuses[k as Dnd5eAbility] = String(v);
      setAbilityBonuses(bonuses);
      setTraitRows(dataToTraitRows(d.traits));
    } else if (item.type === "subclass") {
      const d = item.data as {
        parentClass: string;
        levels: { level: number; features?: string[]; martial?: ParsedMartial }[];
        features?: SubclassFeature[];
        spells?: SubclassSpell[];
        resources?: SubclassResource[];
      };
      setParentClass(d.parentClass);
      setLevelRows(levelsToRows(d.levels));
      setSubclassFeatureRows(
        (d.features ?? []).map((f) => ({
          id: f.id,
          level: String(f.level),
          name: f.name,
          description: f.description,
          abilityBonuses: Object.fromEntries(
            Object.entries(f.abilityBonuses).map(([k, v]) => [k, String(v)]),
          ) as Partial<Record<Dnd5eAbility, string>>,
          acBonus: String(f.acBonus),
          attackBonus: String(f.attackBonus),
          damageBonus: String(f.damageBonus),
          spellDCBonus: String(f.spellDCBonus),
          spellAttackBonus: String(f.spellAttackBonus),
          saveBonus: String(f.saveBonus),
          initiativeBonus: String(f.initiativeBonus),
          skillProficiencies: f.skillProficiencies,
          armorText: f.armorProficiencies.join(", "),
          weaponText: f.weaponProficiencies.join(", "),
          toolText: f.toolProficiencies.join(", "),
          optAttackPenalty: String(f.optionalAttackModifier?.attackPenalty ?? 0),
          optDamageBonus: String(f.optionalAttackModifier?.damageBonus ?? 0),
          damageAbilityBonus: f.damageAbilityBonus ?? "",
          hpBonusPerLevel: String(f.hpBonusPerLevel),
          speedBonus: String(f.speedBonus),
          savingThrowProficiencies: f.savingThrowProficiencies,
          naturalArmorBase: f.naturalArmorBase !== undefined ? String(f.naturalArmorBase) : "",
          naturalArmorAbility: f.naturalArmorAbility ?? "",
          naturalArmorAllowsLightArmor: f.naturalArmorAllowsLightArmor,
          grantsCompanion: f.grantsCompanion,
          companionKind: f.companionKind,
          companionMaxCR: f.companionMaxCR !== undefined ? String(f.companionMaxCR) : "",
          darkvisionFeet: f.darkvisionFeet !== undefined ? String(f.darkvisionFeet) : "0",
        })),
      );
      setSubclassSpellRows(
        (d.spells ?? []).map((s) => ({
          id: s.id,
          level: String(s.level),
          name: s.name,
          mode: s.mode,
          atWill: s.atWill,
        })),
      );
      setSubclassResourceRows(
        (d.resources ?? []).map((r) => ({
          id: r.id,
          name: r.name,
          level: String(r.level),
          uses: String(r.uses),
          usesFormula: r.usesFormula,
          usesAbility: r.usesAbility ?? "cha",
          recharge: r.recharge,
          note: r.note,
          spendsFrom: r.spendsFrom ?? "",
          optionsText: (r.options ?? []).join(", "),
        })),
      );
    } else if (item.type === "feat") {
      const d = item.data as {
        description: string;
        abilityBonuses: Partial<Record<Dnd5eAbility, number>>;
        acBonus: number;
        attackBonus: number;
        damageBonus: number;
        spellDCBonus: number;
        spellAttackBonus: number;
        saveBonus?: number;
        initiativeBonus?: number;
        skillProficiencies?: string[];
        grantedSpells?: { name: string; level: number; atWill: boolean }[];
        spellChoices?: SpellChoice[];
        prereqAbility?: Partial<Record<Dnd5eAbility, number>>;
        prereqLevel?: number;
        prereqText?: string;
        optionalAttackModifier?: { attackPenalty: number; damageBonus: number };
        damageAbilityBonus?: Dnd5eAbility;
        hpBonusPerLevel?: number;
        speedBonus?: number;
        savingThrowProficiencies?: Dnd5eAbility[];
        darkvisionFeet?: number;
      };
      setFeatDescription(d.description);
      const bonuses: Partial<Record<Dnd5eAbility, string>> = {};
      for (const [k, v] of Object.entries(d.abilityBonuses)) bonuses[k as Dnd5eAbility] = String(v);
      setAbilityBonuses(bonuses);
      setFeatAc(String(d.acBonus));
      setFeatAtk(String(d.attackBonus));
      setFeatDmg(String(d.damageBonus));
      setFeatDC(String(d.spellDCBonus));
      setFeatSpellAtk(String(d.spellAttackBonus));
      setFeatSaveBonus(String(d.saveBonus ?? 0));
      setFeatInitiativeBonus(String(d.initiativeBonus ?? 0));
      setFeatOptAttackPenalty(String(d.optionalAttackModifier?.attackPenalty ?? 0));
      setFeatOptDamageBonus(String(d.optionalAttackModifier?.damageBonus ?? 0));
      setFeatDamageAbilityBonus(d.damageAbilityBonus ?? "");
      setFeatHpBonusPerLevel(String(d.hpBonusPerLevel ?? 0));
      setFeatSpeedBonus(String(d.speedBonus ?? 0));
      setFeatSavingThrowProficiencies(d.savingThrowProficiencies ?? []);
      setFeatSkillProficiencies(d.skillProficiencies ?? []);
      setFeatDarkvisionFeet(String(d.darkvisionFeet ?? 0));
      setFeatGrantedSpells(
        (d.grantedSpells ?? []).map((gs) => ({ name: gs.name, level: String(gs.level), atWill: gs.atWill })),
      );
      setFeatSpellChoices(
        (d.spellChoices ?? []).map((sc) => ({
          id: `feat-spell-choice-${crypto.randomUUID()}`,
          count: String(sc.count),
          kind: sc.from.kind,
          classId: sc.from.kind === "class" ? (sc.from.classId ?? "") : "wizard",
          srdIdsText: sc.from.kind === "list" ? sc.from.srdIds.join(", ") : "",
          maxLevel: String(sc.maxLevel),
          atWill: sc.atWill,
        })),
      );
      const prereqBonuses: Partial<Record<Dnd5eAbility, string>> = {};
      for (const [k, v] of Object.entries(d.prereqAbility ?? {})) prereqBonuses[k as Dnd5eAbility] = String(v);
      setFeatPrereqAbility(prereqBonuses);
      setFeatPrereqLevel(String(d.prereqLevel ?? 0));
      setFeatPrereqText(d.prereqText ?? "");
    } else if (item.type === "spell") {
      const d = item.data as {
        description?: string;
        level: number;
        school: string;
        castingTime: string;
        range: string;
        duration: string;
        requiresAttackRoll: boolean;
        saveAbility?: Dnd5eAbility;
        damageDice?: string;
        damageType?: string;
        components?: { verbal: boolean; somatic: boolean; material: boolean; materialConsumed: boolean; materialCost: string };
        healingDice?: string;
        healingBonus?: number;
        saveEffect?: "none" | "half" | "negates";
        conditionImposed?: string;
        areaOfEffect?: string;
        ritual: boolean;
        concentration?: boolean;
        classes: string[];
        buff?: {
          attackBonus: number;
          attackDice: string;
          damageBonus: number;
          damageDice: string;
          damageType: string;
          saveDice: string;
          consumption: "per-hit" | "once";
          appliesToSpellAttacks: boolean;
          acBonus: number;
          speedBonus: number;
          speedMultiplier: number;
          damageTypeOptions?: string[];
          flySpeed?: number;
        };
        scalingDicePerLevel?: string;
        scalingNote?: string;
      };
      setSpellDescription(d.description ?? "");
      setSpellLevel(String(d.level));
      setSpellSchool(d.school);
      setSpellCastingTime(d.castingTime);
      setSpellRange(d.range);
      setSpellDuration(d.duration);
      setSpellRequiresAttackRoll(d.requiresAttackRoll);
      setSpellSaveAbility(d.saveAbility ?? "");
      setSpellDamageDice(d.damageDice ?? "");
      setSpellDamageType(d.damageType ?? "");
      setSpellVerbal(d.components?.verbal ?? false);
      setSpellSomatic(d.components?.somatic ?? false);
      setSpellMaterial(d.components?.material ?? false);
      setSpellMaterialConsumed(d.components?.materialConsumed ?? false);
      setSpellMaterialCost(d.components?.materialCost ?? "");
      setSpellHealingDice(d.healingDice ?? "");
      setSpellHealingBonus(String(d.healingBonus ?? 0));
      setSpellSaveEffect(d.saveEffect ?? "none");
      setSpellConditionImposed(d.conditionImposed ?? "");
      setSpellAreaOfEffect(d.areaOfEffect ?? "");
      setSpellRitual(d.ritual);
      setSpellConcentration(d.concentration ?? false);
      setSpellClasses(d.classes.join(", "));
      setSpellBuffAttackBonus(String(d.buff?.attackBonus ?? 0));
      setSpellBuffAttackDice(d.buff?.attackDice ?? "");
      setSpellBuffDamageBonus(String(d.buff?.damageBonus ?? 0));
      setSpellBuffDamageDice(d.buff?.damageDice ?? "");
      setSpellBuffDamageType(d.buff?.damageType ?? "");
      setSpellBuffSaveDice(d.buff?.saveDice ?? "");
      setSpellBuffConsumption(d.buff?.consumption ?? "per-hit");
      setSpellBuffAppliesToSpellAttacks(d.buff?.appliesToSpellAttacks ?? false);
      setSpellBuffAcBonus(String(d.buff?.acBonus ?? 0));
      setSpellBuffSpeedBonus(String(d.buff?.speedBonus ?? 0));
      setSpellBuffSpeedMultiplier(String(d.buff?.speedMultiplier ?? 1));
      setSpellBuffDamageTypeOptionsText((d.buff?.damageTypeOptions ?? []).join(", "));
      setSpellBuffFlySpeed(String(d.buff?.flySpeed ?? 0));
      setSpellScalingDicePerLevel(d.scalingDicePerLevel ?? "");
      setSpellScalingNote(d.scalingNote ?? "");
    } else if (item.type === "item") {
      const d = item.data as {
        description?: string;
        kind: "weapon" | "armor" | "gear" | "magic";
        weight: number;
        value: number;
        damageDice: string;
        damageType: string;
        properties: string[];
        baseAC: number;
        dexBonus: boolean;
        maxDexBonus?: number;
        stealthDisadvantage: boolean;
        armorCategory?: "light" | "medium" | "heavy" | "shield";
        category: string;
        rarity: string;
        abilityBonuses: Partial<Record<Dnd5eAbility, number>>;
        abilityScoreSetTo?: Partial<Record<Dnd5eAbility, number>>;
        maxCharges?: number;
        chargeCost?: number;
        chargeRecharge?: "short" | "long" | "none";
        acBonus: number;
        saveBonus?: number;
        magicBonus?: number;
        requiresAttunement?: boolean;
        grantedResistances?: string[];
        toggledEffect?: {
          attackBonus: number;
          attackDice: string;
          damageBonus: number;
          damageDice: string;
          damageType: string;
          saveDice: string;
          appliesToSpellAttacks: boolean;
          acBonus: number;
          speedBonus: number;
          speedMultiplier: number;
          damageTypeOptions?: string[];
          flySpeed?: number;
        };
      };
      setItemDescription(d.description ?? "");
      setItemKind(d.kind);
      setItemWeight(String(d.weight));
      setItemValue(String(d.value));
      setItemDamageDice(d.damageDice);
      setItemDamageType(d.damageType);
      setItemProperties(d.properties.join(", "));
      setItemBaseAC(String(d.baseAC));
      setItemDexBonus(d.dexBonus);
      setItemMaxDexBonus(d.maxDexBonus !== undefined ? String(d.maxDexBonus) : "");
      setItemStealthDisadvantage(d.stealthDisadvantage);
      setItemArmorCategory(d.armorCategory ?? "medium");
      setItemCategory(d.category);
      setItemRarity(d.rarity);
      const bonuses: Partial<Record<Dnd5eAbility, string>> = {};
      for (const [k, v] of Object.entries(d.abilityBonuses)) bonuses[k as Dnd5eAbility] = String(v);
      setAbilityBonuses(bonuses);
      const setToBonuses: Partial<Record<Dnd5eAbility, string>> = {};
      for (const [k, v] of Object.entries(d.abilityScoreSetTo ?? {})) setToBonuses[k as Dnd5eAbility] = String(v);
      setItemAbilityScoreSetTo(setToBonuses);
      setItemMaxCharges(String(d.maxCharges ?? 0));
      setItemChargeCost(String(d.chargeCost ?? 1));
      setItemChargeRecharge(d.chargeRecharge ?? "long");
      setItemAcBonus(String(d.acBonus));
      setItemSaveBonus(String(d.saveBonus ?? 0));
      setItemMagicBonus(String(d.magicBonus ?? 0));
      setItemRequiresAttunement(d.requiresAttunement ?? false);
      setItemGrantedResistancesText((d.grantedResistances ?? []).join(", "));
      setItemToggleAttackBonus(String(d.toggledEffect?.attackBonus ?? 0));
      setItemToggleAttackDice(d.toggledEffect?.attackDice ?? "");
      setItemToggleDamageBonus(String(d.toggledEffect?.damageBonus ?? 0));
      setItemToggleDamageDice(d.toggledEffect?.damageDice ?? "");
      setItemToggleDamageType(d.toggledEffect?.damageType ?? "");
      setItemToggleSaveDice(d.toggledEffect?.saveDice ?? "");
      setItemToggleAppliesToSpellAttacks(d.toggledEffect?.appliesToSpellAttacks ?? false);
      setItemToggleAcBonus(String(d.toggledEffect?.acBonus ?? 0));
      setItemToggleSpeedBonus(String(d.toggledEffect?.speedBonus ?? 0));
      setItemToggleSpeedMultiplier(String(d.toggledEffect?.speedMultiplier ?? 1));
      setItemToggleDamageTypeOptionsText((d.toggledEffect?.damageTypeOptions ?? []).join(", "));
      setItemToggleFlySpeed(String(d.toggledEffect?.flySpeed ?? 0));
    } else if (item.type === "deity") {
      const d = item.data as {
        pantheon?: string; title?: string; category?: string; alignment?: string;
        domains?: string[]; province?: string; symbol?: string; description?: string;
      };
      setDeityPantheon(d.pantheon ?? "");
      setDeityTitle(d.title ?? "");
      setDeityCategory(d.category ?? "");
      setDeityAlignment(d.alignment ?? "");
      setDeityDomainsText((d.domains ?? []).join(", "));
      setDeityProvince(d.province ?? "");
      setDeitySymbol(d.symbol ?? "");
      setDeityDescription(d.description ?? "");
    } else if (item.type === "language") {
      const d = item.data as {
        languageType?: string; script?: string; typicalSpeakers?: string[]; description?: string;
      };
      setLanguageType(d.languageType ?? "");
      setLanguageScript(d.script ?? "");
      setLanguageSpeakersText((d.typicalSpeakers ?? []).join(", "));
      setLanguageDescription(d.description ?? "");
    } else {
      const d = item.data as {
        size: string;
        type: string;
        alignment: string;
        cr: number;
        xp: number;
        ac: number;
        hp: number;
        hitDice: string;
        speed: Record<string, number | undefined>;
        str: number;
        dex: number;
        con: number;
        int: number;
        wis: number;
        cha: number;
        passivePerception: number;
        darkvision?: number;
        blindsight?: number;
        tremorsense?: number;
        truesight?: number;
        languages: string;
        damageVulnerabilities: string[];
        damageResistances: string[];
        damageImmunities: string[];
        conditionImmunities: string[];
        skills?: MonsterSkill[];
        specialAbilities: MonsterSpecialAbility[];
        actions: MonsterAction[];
        legendaryActions?: MonsterLegendaryAction[];
        legendaryActionsPerRound?: number;
      };
      setMonsterSize(d.size);
      setMonsterType(d.type);
      setMonsterAlignment(d.alignment);
      setMonsterCr(String(d.cr));
      setMonsterXp(String(d.xp));
      setMonsterAc(String(d.ac));
      setMonsterHp(String(d.hp));
      setMonsterHitDice(d.hitDice);
      setMonsterSpeedText(speedToText(d.speed));
      setMonsterStr(String(d.str));
      setMonsterDex(String(d.dex));
      setMonsterCon(String(d.con));
      setMonsterInt(String(d.int));
      setMonsterWis(String(d.wis));
      setMonsterCha(String(d.cha));
      setMonsterPassivePerception(String(d.passivePerception));
      setMonsterDarkvision(d.darkvision !== undefined ? String(d.darkvision) : "");
      setMonsterBlindsight(d.blindsight !== undefined ? String(d.blindsight) : "");
      setMonsterTremorsense(d.tremorsense !== undefined ? String(d.tremorsense) : "");
      setMonsterTruesight(d.truesight !== undefined ? String(d.truesight) : "");
      setMonsterLanguages(d.languages);
      setMonsterVulnerabilities(d.damageVulnerabilities.join(", "));
      setMonsterResistances(d.damageResistances.join(", "));
      setMonsterImmunities(d.damageImmunities.join(", "));
      setMonsterConditionImmunities(d.conditionImmunities.join(", "));
      setMonsterSkillsText(skillsToText(d.skills ?? []));
      setMonsterSpecialAbilitiesText(specialAbilitiesToText(d.specialAbilities));
      setMonsterActionsText(actionsToText(d.actions));
      setMonsterLegendaryActionsText(legendaryActionsToText(d.legendaryActions ?? []));
      setMonsterLegendaryActionsPerRound(String(d.legendaryActionsPerRound ?? 3));
    }
  }

  // Builds the structured background payload from the form fields -- shared by handleSubmit
  // (to save) and the live preview (to render), so the two can never drift apart.
  function buildBackgroundData(): CustomBackgroundData {
    return {
      skills: {
        fixed: bgSkillsFixed,
        choices: bgSkillChoices
          .filter((c) => c.kind === "any" || (c.kind === "list" ? c.skillIds.length > 0 : c.abilities.length > 0))
          .map((c) => ({
            count: Number(c.count) || 1,
            from:
              c.kind === "list"
                ? { kind: "list" as const, skillIds: c.skillIds }
                : c.kind === "ability"
                  ? { kind: "ability" as const, abilities: c.abilities }
                  : { kind: "any" as const },
          })),
      },
      tools: {
        fixed: bgToolsFixed.split(",").map((s) => s.trim()).filter(Boolean),
        choices: bgToolChoices
          .filter((c) => c.from.trim() !== "")
          .map((c) => ({ count: Number(c.count) || 1, from: c.from.split(",").map((s) => s.trim()).filter(Boolean) })),
      },
      languages: { fixed: bgLanguagesFixed, anyCount: Number(bgLanguagesAnyCount) || 0 },
      equipment: {
        items: bgEquipmentItems.split(",").map((s) => s.trim()).filter(Boolean),
        gold: 0,
        startingCurrency: {
          cp: Number(bgStartingCurrency.cp) || 0,
          sp: Number(bgStartingCurrency.sp) || 0,
          ep: Number(bgStartingCurrency.ep) || 0,
          gp: Number(bgStartingCurrency.gp) || 0,
          pp: Number(bgStartingCurrency.pp) || 0,
        },
      },
      features: bgFeatures
        .filter((f) => f.name.trim() !== "")
        .map((f) => ({
          id: f.id,
          name: f.name.trim(),
          description: f.description.trim(),
          abilityBonuses: Object.fromEntries(
            Object.entries(f.abilityBonuses)
              .map(([k, v]) => [k, Number(v) || 0])
              .filter(([, v]) => v !== 0),
          ),
          acBonus: Number(f.acBonus) || 0,
          attackBonus: Number(f.attackBonus) || 0,
          damageBonus: Number(f.damageBonus) || 0,
          spellDCBonus: Number(f.spellDCBonus) || 0,
          spellAttackBonus: Number(f.spellAttackBonus) || 0,
          saveBonus: Number(f.saveBonus) || 0,
          initiativeBonus: Number(f.initiativeBonus) || 0,
          optionalAttackModifier:
            Number(f.optAttackPenalty) > 0 || Number(f.optDamageBonus) > 0
              ? { attackPenalty: Number(f.optAttackPenalty) || 0, damageBonus: Number(f.optDamageBonus) || 0 }
              : undefined,
          damageAbilityBonus: f.damageAbilityBonus || undefined,
          hpBonusPerLevel: Number(f.hpBonusPerLevel) || 0,
          speedBonus: Number(f.speedBonus) || 0,
          savingThrowProficiencies: f.savingThrowProficiencies,
          grantsCompanion: false,
          naturalArmorAllowsLightArmor: false,
          companionKind: "monster",
          skillProficiencies: f.skillProficiencies,
          darkvisionFeet: f.darkvisionFeet.trim() ? Number(f.darkvisionFeet) || 0 : undefined,
        })),
      variantTables: bgVariantTables
        .filter((t) => t.variants.some((v) => v.title.trim() !== ""))
        .map((t) => ({
          id: t.id,
          title: t.title.trim(),
          pickCount: Number(t.pickCount) || 0,
          variants: t.variants.filter((v) => v.title.trim() !== ""),
        })),
      grantedFeats: bgGrantedFeatsText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .map((name) => resolveFeatId(name) ?? name),
    };
  }

  // Clones an SRD background's fixed grants into the form fields as a starting point to tweak.
  function cloneSrdBackground(name: string) {
    const src = SRD_BACKGROUNDS.find((b) => b.name === name);
    if (!src) return;
    setBgSkillsFixed(src.skillProficiencies);
    setBgSkillChoices([]);
    setBgFeatures([{ ...emptyBgFeatureRow(), name: src.feature }]);
  }

  async function handleSubmit() {
    setError(null);
    try {
      const abilityBonusesObj = Object.fromEntries(
        Object.entries(abilityBonuses).filter(([, v]) => v && v.trim() !== "").map(([k, v]) => [k, Number(v)]),
      );
      const traitsArr = traitRowsToData(traitRows);

      let data: unknown;
      if (type === "race") {
        data = {
          abilityBonuses: abilityBonusesObj,
          abilityBonusChoices: splitCsv(raceAbilityChoicesText)
            .map((s) => Number(s))
            .filter((n) => Number.isFinite(n) && n > 0)
            .map((amount) => ({ amount })),
          speed: Number(speed) || 30,
          size,
          languages: languages.split(",").map((s) => s.trim()).filter(Boolean),
          traits: traitsArr,
        };
      } else if (type === "class") {
        data = {
          hitDie: Number(hitDie),
          casterType,
          levels: rowsToLevels(levelRows),
          resources: resourceRowsToData(classResourceRows),
          startingEquipment: {
            fixed: classEquipmentFixed
              .filter((r) => r.name.trim() !== "")
              .map((r) => ({ itemId: resolveItemId(r.name) ?? r.name.trim(), quantity: Number(r.quantity) || 1 })),
            choices: classEquipmentChoices
              .map((r) => ({
                options: r.optionsText
                  .split("\n")
                  .map((line) => parseEquipmentOptionLine(line))
                  .filter((o): o is { label: string; items: EquipmentEntry[] } => o !== null),
              }))
              .filter((c) => c.options.length > 0),
          },
        };
      } else if (type === "background") {
        data = buildBackgroundData();
      } else if (type === "subrace") {
        data = { parentRace: parentRace.trim(), abilityBonuses: abilityBonusesObj, speed: 0, traits: traitsArr };
      } else if (type === "subclass") {
        data = {
          parentClass: parentClass.trim(),
          levels: rowsToLevels(levelRows),
          features: subclassFeatureRows
            .filter((f) => f.name.trim() !== "")
            .map((f) => ({
              id: f.id,
              level: Number(f.level) || 1,
              name: f.name.trim(),
              description: f.description.trim(),
              abilityBonuses: Object.fromEntries(
                Object.entries(f.abilityBonuses)
                  .map(([k, v]) => [k, Number(v) || 0])
                  .filter(([, v]) => v !== 0),
              ),
              acBonus: Number(f.acBonus) || 0,
              attackBonus: Number(f.attackBonus) || 0,
              damageBonus: Number(f.damageBonus) || 0,
              spellDCBonus: Number(f.spellDCBonus) || 0,
              spellAttackBonus: Number(f.spellAttackBonus) || 0,
              saveBonus: Number(f.saveBonus) || 0,
              initiativeBonus: Number(f.initiativeBonus) || 0,
              skillProficiencies: f.skillProficiencies,
              armorProficiencies: splitCsv(f.armorText),
              weaponProficiencies: splitCsv(f.weaponText),
              toolProficiencies: splitCsv(f.toolText),
              optionalAttackModifier:
                Number(f.optAttackPenalty) > 0 || Number(f.optDamageBonus) > 0
                  ? { attackPenalty: Number(f.optAttackPenalty) || 0, damageBonus: Number(f.optDamageBonus) || 0 }
                  : undefined,
              damageAbilityBonus: f.damageAbilityBonus || undefined,
              hpBonusPerLevel: Number(f.hpBonusPerLevel) || 0,
              speedBonus: Number(f.speedBonus) || 0,
              savingThrowProficiencies: f.savingThrowProficiencies,
              naturalArmorBase: f.naturalArmorBase.trim() ? Number(f.naturalArmorBase) || 0 : undefined,
              naturalArmorAbility: f.naturalArmorAbility || undefined,
              naturalArmorAllowsLightArmor: f.naturalArmorAllowsLightArmor,
              grantsCompanion: f.grantsCompanion,
              companionKind: f.companionKind,
              companionMaxCR: f.companionMaxCR.trim() ? Number(f.companionMaxCR) || 0 : undefined,
              darkvisionFeet: f.darkvisionFeet.trim() ? Number(f.darkvisionFeet) || 0 : undefined,
            })),
          spells: subclassSpellRows
            .filter((s) => s.name.trim() !== "")
            .map((s) => {
              const resolved = resolveSpellName(s.name);
              return {
                id: s.id,
                level: Number(s.level) || 1,
                srdId: resolved?.srdId ?? "",
                name: s.name.trim(),
                spellLevel: resolved?.level ?? 0,
                mode: s.mode,
                atWill: s.atWill,
              };
            }),
          resources: resourceRowsToData(subclassResourceRows),
        };
      } else if (type === "feat") {
        data = {
          description: featDescription.trim(),
          abilityBonuses: abilityBonusesObj,
          acBonus: Number(featAc) || 0,
          attackBonus: Number(featAtk) || 0,
          damageBonus: Number(featDmg) || 0,
          spellDCBonus: Number(featDC) || 0,
          spellAttackBonus: Number(featSpellAtk) || 0,
          saveBonus: Number(featSaveBonus) || 0,
          initiativeBonus: Number(featInitiativeBonus) || 0,
          skillProficiencies: featSkillProficiencies,
          optionalAttackModifier:
            Number(featOptAttackPenalty) > 0 || Number(featOptDamageBonus) > 0
              ? { attackPenalty: Number(featOptAttackPenalty) || 0, damageBonus: Number(featOptDamageBonus) || 0 }
              : undefined,
          damageAbilityBonus: featDamageAbilityBonus || undefined,
          hpBonusPerLevel: Number(featHpBonusPerLevel) || 0,
          speedBonus: Number(featSpeedBonus) || 0,
          savingThrowProficiencies: featSavingThrowProficiencies,
          darkvisionFeet: featDarkvisionFeet.trim() ? Number(featDarkvisionFeet) || 0 : undefined,
          grantedSpells: featGrantedSpells
            .filter((r) => r.name.trim() !== "")
            .map((r) => {
              const resolved = resolveSpellName(r.name);
              return {
                name: r.name.trim(),
                srdId: resolved?.srdId,
                level: resolved?.level ?? (Number(r.level) || 0),
                atWill: r.atWill,
              };
            }),
          spellChoices: featSpellChoices
            .filter((r) => Number(r.count) > 0 && (r.kind !== "list" || r.srdIdsText.trim() !== ""))
            .map((r) => ({
              count: Number(r.count) || 1,
              from:
                r.kind === "class"
                  ? { kind: "class" as const, classId: r.classId.trim() ? r.classId.trim().toLowerCase() : undefined }
                  : r.kind === "list"
                    ? {
                        kind: "list" as const,
                        srdIds: r.srdIdsText
                          .split(",")
                          .map((s) => s.trim())
                          .filter((s) => s !== ""),
                      }
                    : { kind: "any" as const },
              maxLevel: Number(r.maxLevel) || 0,
              atWill: r.atWill,
            })),
          prereqAbility: Object.fromEntries(
            Object.entries(featPrereqAbility).map(([k, v]) => [k, Number(v) || 0]).filter(([, v]) => v !== 0),
          ),
          prereqLevel: Number(featPrereqLevel) || 0,
          prereqText: featPrereqText.trim(),
        };
      } else if (type === "spell") {
        data = {
          description: spellDescription.trim(),
          level: Number(spellLevel) || 0,
          school: spellSchool.trim(),
          castingTime: spellCastingTime.trim(),
          range: spellRange.trim(),
          duration: spellDuration.trim(),
          requiresAttackRoll: spellRequiresAttackRoll,
          saveAbility: spellSaveAbility || undefined,
          damageDice: spellDamageDice.trim() || undefined,
          damageType: spellDamageType.trim() || undefined,
          components: {
            verbal: spellVerbal,
            somatic: spellSomatic,
            material: spellMaterial,
            materialConsumed: spellMaterialConsumed,
            materialCost: spellMaterialCost.trim(),
          },
          healingDice: spellHealingDice.trim() || undefined,
          healingBonus: Number(spellHealingBonus) || undefined,
          saveEffect: spellSaveEffect,
          conditionImposed: spellConditionImposed.trim(),
          areaOfEffect: spellAreaOfEffect.trim(),
          ritual: spellRitual,
          concentration: spellConcentration,
          classes: spellClasses.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean),
          buff: {
            attackBonus: Number(spellBuffAttackBonus) || 0,
            attackDice: spellBuffAttackDice.trim(),
            damageBonus: Number(spellBuffDamageBonus) || 0,
            damageDice: spellBuffDamageDice.trim(),
            damageType: spellBuffDamageType.trim(),
            saveDice: spellBuffSaveDice.trim(),
            consumption: spellBuffConsumption,
            appliesToSpellAttacks: spellBuffAppliesToSpellAttacks,
            acBonus: Number(spellBuffAcBonus) || 0,
            speedBonus: Number(spellBuffSpeedBonus) || 0,
            speedMultiplier: Number(spellBuffSpeedMultiplier) || 1,
            damageTypeOptions: splitCsv(spellBuffDamageTypeOptionsText),
            flySpeed: Number(spellBuffFlySpeed) || 0,
          },
          scalingDicePerLevel: spellScalingDicePerLevel.trim(),
          scalingNote: spellScalingNote.trim(),
        };
      } else if (type === "item") {
        data = {
          description: itemDescription.trim(),
          kind: itemKind,
          weight: Number(itemWeight) || 0,
          value: Number(itemValue) || 0,
          damageDice: itemDamageDice.trim(),
          damageType: itemDamageType.trim(),
          properties: itemProperties.split(",").map((s) => s.trim()).filter(Boolean),
          baseAC: Number(itemBaseAC) || 0,
          dexBonus: itemDexBonus,
          maxDexBonus: itemMaxDexBonus.trim() ? Number(itemMaxDexBonus) : undefined,
          stealthDisadvantage: itemStealthDisadvantage,
          armorCategory: itemArmorCategory,
          category: itemCategory.trim(),
          rarity: itemRarity.trim(),
          abilityBonuses: abilityBonusesObj,
          abilityScoreSetTo: Object.fromEntries(
            Object.entries(itemAbilityScoreSetTo)
              .map(([k, v]) => [k, Number(v) || 0])
              .filter(([, v]) => v !== 0),
          ),
          acBonus: Number(itemAcBonus) || 0,
          saveBonus: Number(itemSaveBonus) || 0,
          magicBonus: Number(itemMagicBonus) || 0,
          requiresAttunement: itemRequiresAttunement,
          grantedResistances: splitCsv(itemGrantedResistancesText),
          maxCharges: Number(itemMaxCharges) || 0,
          chargeCost: Number(itemChargeCost) || 1,
          chargeRecharge: itemChargeRecharge,
          toggledEffect: {
            attackBonus: Number(itemToggleAttackBonus) || 0,
            attackDice: itemToggleAttackDice.trim(),
            damageBonus: Number(itemToggleDamageBonus) || 0,
            damageDice: itemToggleDamageDice.trim(),
            damageType: itemToggleDamageType.trim(),
            saveDice: itemToggleSaveDice.trim(),
            appliesToSpellAttacks: itemToggleAppliesToSpellAttacks,
            acBonus: Number(itemToggleAcBonus) || 0,
            speedBonus: Number(itemToggleSpeedBonus) || 0,
            speedMultiplier: Number(itemToggleSpeedMultiplier) || 1,
            damageTypeOptions: splitCsv(itemToggleDamageTypeOptionsText),
            flySpeed: Number(itemToggleFlySpeed) || 0,
          },
        };
      } else if (type === "deity") {
        data = {
          pantheon: deityPantheon.trim(),
          title: deityTitle.trim(),
          category: deityCategory.trim(),
          alignment: deityAlignment.trim(),
          domains: splitCsv(deityDomainsText),
          province: deityProvince.trim(),
          symbol: deitySymbol.trim(),
          description: deityDescription.trim(),
        };
      } else if (type === "language") {
        data = {
          languageType: languageType.trim(),
          script: languageScript.trim(),
          typicalSpeakers: splitCsv(languageSpeakersText),
          description: languageDescription.trim(),
        };
      } else {
        data = {
          size: monsterSize.trim(),
          type: monsterType.trim(),
          alignment: monsterAlignment.trim(),
          cr: Number(monsterCr) || 0,
          xp: Number(monsterXp) || 0,
          ac: Number(monsterAc) || 10,
          hp: Number(monsterHp) || 1,
          hitDice: monsterHitDice.trim(),
          speed: parseSpeedText(monsterSpeedText),
          str: Number(monsterStr) || 10,
          dex: Number(monsterDex) || 10,
          con: Number(monsterCon) || 10,
          int: Number(monsterInt) || 10,
          wis: Number(monsterWis) || 10,
          cha: Number(monsterCha) || 10,
          passivePerception: Number(monsterPassivePerception) || 10,
          darkvision: monsterDarkvision.trim() ? Number(monsterDarkvision) : undefined,
          blindsight: monsterBlindsight.trim() ? Number(monsterBlindsight) : undefined,
          tremorsense: monsterTremorsense.trim() ? Number(monsterTremorsense) : undefined,
          truesight: monsterTruesight.trim() ? Number(monsterTruesight) : undefined,
          languages: monsterLanguages.trim(),
          damageVulnerabilities: monsterVulnerabilities.split(",").map((s) => s.trim()).filter(Boolean),
          damageResistances: monsterResistances.split(",").map((s) => s.trim()).filter(Boolean),
          damageImmunities: monsterImmunities.split(",").map((s) => s.trim()).filter(Boolean),
          conditionImmunities: monsterConditionImmunities.split(",").map((s) => s.trim()).filter(Boolean),
          skills: parseSkillsText(monsterSkillsText),
          specialAbilities: parseSpecialAbilitiesText(monsterSpecialAbilitiesText),
          actions: parseActionsText(monsterActionsText),
          legendaryActions: parseLegendaryActionsText(monsterLegendaryActionsText),
          legendaryActionsPerRound: Number(monsterLegendaryActionsPerRound) || 3,
        };
      }

      if (editingId !== null) {
        await customContentApi.updateCustomContent(editingId, { name, data });
      } else {
        await customContentApi.createCustomContent(type, system, name, data);
      }
      resetForm();
      refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    }
  }

  async function handleDelete(id: number) {
    setError(null);
    try {
      await customContentApi.deleteCustomContent(id);
      if (editingId === id) resetForm();
      refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed");
    }
  }

  // Admin "All items" row Edit (#134) -- the row only carries the lean AdminContentSummary shape,
  // so the full item (with `data`) is fetched by id before handing it to the normal startEdit path.
  async function startEditById(id: number) {
    setError(null);
    try {
      const item = await customContentApi.getCustomContent(id);
      startEdit(item);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load item");
    }
  }

  // Repeatable trait-card editor (#124) -- shared by the race and subrace forms, same as
  // abilityBonuses, since traitRows is one state array reused between them.
  function renderTraitRows() {
    return (
      <div style={{ marginTop: "0.5rem" }}>
        <h4 style={{ marginBottom: "0.25rem" }}>Traits</h4>
        {traitRows.map((row, i) => (
          <div key={row.id} style={{ border: "1px solid var(--border-subtle)", borderRadius: 6, padding: "0.5rem", marginBottom: "0.4rem" }}>
            <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap", alignItems: "center" }}>
              <input
                placeholder="Trait name, e.g. Darkvision"
                value={row.name}
                onChange={(e) => setTraitRows((prev) => prev.map((r, j) => (j === i ? { ...r, name: e.target.value } : r)))}
                style={{ flex: 1, minWidth: "10rem" }}
              />
              <label title="Darkvision range in feet, 0 = none">
                Darkvision{" "}
                <input
                  type="number"
                  min={0}
                  max={300}
                  value={row.darkvisionFeet}
                  onChange={(e) =>
                    setTraitRows((prev) => prev.map((r, j) => (j === i ? { ...r, darkvisionFeet: e.target.value } : r)))
                  }
                  style={{ width: "4rem" }}
                />{" "}
                ft
              </label>
              <label title="Extra weapon damage dice added (not doubled) on a crit, e.g. a Savage-Attacks-alike">
                Extra crit dice{" "}
                <input
                  type="number"
                  min={0}
                  max={3}
                  value={row.extraCritDice}
                  onChange={(e) =>
                    setTraitRows((prev) => prev.map((r, j) => (j === i ? { ...r, extraCritDice: e.target.value } : r)))
                  }
                  style={{ width: "3rem" }}
                />
              </label>
              <button type="button" onClick={() => setTraitRows((prev) => prev.filter((_, j) => j !== i))}>
                Remove
              </button>
            </div>
            <textarea
              placeholder="Description"
              value={row.description}
              onChange={(e) => setTraitRows((prev) => prev.map((r, j) => (j === i ? { ...r, description: e.target.value } : r)))}
              rows={2}
              style={{ width: "100%", marginTop: "0.3rem" }}
            />
            <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap", marginTop: "0.3rem", fontSize: "0.85rem", alignItems: "center" }}>
              <label title="Formula-based AC instead of the normal armor/unarmored calculation -- e.g. Lizardfolk/Tortle's Natural Armor (13 + Dex). Only applies with no body armor equipped. Blank = none.">
                Natural armor base{" "}
                <input
                  type="number"
                  min={0}
                  max={30}
                  placeholder="none"
                  value={row.naturalArmorBase}
                  onChange={(e) => setTraitRows((prev) => prev.map((r, j) => (j === i ? { ...r, naturalArmorBase: e.target.value } : r)))}
                  style={{ width: "4rem" }}
                />
              </label>
              <label title="A second ability added on top of Dex, if any (e.g. a Bladesong-style INT-to-AC). Leave blank for base + Dex only.">
                + ability{" "}
                <select
                  value={row.naturalArmorAbility}
                  onChange={(e) =>
                    setTraitRows((prev) => prev.map((r, j) => (j === i ? { ...r, naturalArmorAbility: e.target.value as Dnd5eAbility | "" } : r)))
                  }
                >
                  <option value="">(none)</option>
                  {DND5E_ABILITIES.map((a) => (
                    <option key={a} value={a}>
                      {DND5E_ABILITY_NAMES[a]}
                    </option>
                  ))}
                </select>
              </label>
              <label title="Bladesong-style: still applies in light armor, but blocked by a shield. Off (the default) is real Natural Armor's rule instead -- blocked by any armor, doesn't care about a shield.">
                <input
                  type="checkbox"
                  checked={row.naturalArmorAllowsLightArmor}
                  onChange={(e) =>
                    setTraitRows((prev) => prev.map((r, j) => (j === i ? { ...r, naturalArmorAllowsLightArmor: e.target.checked } : r)))
                  }
                />{" "}
                Also works in light armor (blocked by a shield)
              </label>
            </div>
            <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap", marginTop: "0.3rem", fontSize: "0.85rem" }}>
              {(
                [
                  ["Climb", "climbSpeed"],
                  ["Swim", "swimSpeed"],
                  ["Fly", "flySpeed"],
                  ["Burrow", "burrowSpeed"],
                ] as const
              ).map(([label, key]) => (
                <label key={key}>
                  {label} speed{" "}
                  <input
                    type="number"
                    min={0}
                    max={200}
                    placeholder="none"
                    value={row[key]}
                    onChange={(e) => setTraitRows((prev) => prev.map((r, j) => (j === i ? { ...r, [key]: e.target.value } : r)))}
                    style={{ width: "4rem" }}
                  />
                </label>
              ))}
            </div>
            <input
              placeholder="Damage resistances (comma-separated, e.g. fire, poison)"
              value={row.damageResistancesText}
              onChange={(e) =>
                setTraitRows((prev) => prev.map((r, j) => (j === i ? { ...r, damageResistancesText: e.target.value } : r)))
              }
              style={{ width: "100%", marginTop: "0.3rem" }}
            />
            <datalist id="srd-spells-list-trait">
              {spellNameOptions.map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
            <div style={{ marginTop: "0.3rem" }}>
              <small style={{ color: "var(--text-muted)" }}>Granted spells</small>
              {row.grantedSpells.map((sp, si) => (
                <div key={sp.id} style={{ display: "flex", gap: "0.4rem", alignItems: "center", flexWrap: "wrap", marginTop: "0.2rem" }}>
                  <input
                    placeholder="Spell name (matches an SRD spell if spelled exactly)"
                    list="srd-spells-list-trait"
                    value={sp.name}
                    onChange={(e) =>
                      setTraitRows((prev) =>
                        prev.map((r, j) =>
                          j === i
                            ? { ...r, grantedSpells: r.grantedSpells.map((s, k) => (k === si ? { ...s, name: e.target.value } : s)) }
                            : r,
                        ),
                      )
                    }
                    style={{ flex: 1, minWidth: "10rem" }}
                  />
                  <label>
                    <input
                      type="checkbox"
                      checked={sp.atWill}
                      onChange={(e) =>
                        setTraitRows((prev) =>
                          prev.map((r, j) =>
                            j === i
                              ? { ...r, grantedSpells: r.grantedSpells.map((s, k) => (k === si ? { ...s, atWill: e.target.checked } : s)) }
                              : r,
                          ),
                        )
                      }
                    />{" "}
                    At will
                  </label>
                  <label title="Character level required before this spell is granted -- blank means available from 1st level">
                    Min level{" "}
                    <input
                      type="number"
                      min={1}
                      max={20}
                      placeholder="—"
                      value={sp.minLevel}
                      onChange={(e) =>
                        setTraitRows((prev) =>
                          prev.map((r, j) =>
                            j === i
                              ? { ...r, grantedSpells: r.grantedSpells.map((s, k) => (k === si ? { ...s, minLevel: e.target.value } : s)) }
                              : r,
                          ),
                        )
                      }
                      style={{ width: "3.2rem" }}
                    />
                  </label>
                  <label title="Fixed slot level this is cast at when granted, e.g. Infernal Legacy's Hellish Rebuke at 2nd -- blank means the spell's own level">
                    Cast at{" "}
                    <input
                      type="number"
                      min={0}
                      max={9}
                      placeholder="—"
                      value={sp.castAtLevel}
                      onChange={(e) =>
                        setTraitRows((prev) =>
                          prev.map((r, j) =>
                            j === i
                              ? { ...r, grantedSpells: r.grantedSpells.map((s, k) => (k === si ? { ...s, castAtLevel: e.target.value } : s)) }
                              : r,
                          ),
                        )
                      }
                      style={{ width: "3.2rem" }}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setTraitRows((prev) =>
                        prev.map((r, j) => (j === i ? { ...r, grantedSpells: r.grantedSpells.filter((_, k) => k !== si) } : r)),
                      )
                    }
                  >
                    Remove
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={() =>
                  setTraitRows((prev) =>
                    prev.map((r, j) => (j === i ? { ...r, grantedSpells: [...r.grantedSpells, emptyTraitGrantedSpellRow()] } : r)),
                  )
                }
                style={{ marginTop: "0.2rem" }}
              >
                Add granted spell
              </button>
            </div>
            <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap", marginTop: "0.4rem", fontSize: "0.9rem" }}>
              {DND5E_ABILITIES.map((a) => (
                <label key={a}>
                  {DND5E_ABILITY_NAMES[a]}{" "}
                  <input
                    type="number"
                    style={{ width: "2.6rem" }}
                    value={row.abilityBonuses[a] ?? ""}
                    onChange={(e) =>
                      setTraitRows((prev) =>
                        prev.map((r, j) => (j === i ? { ...r, abilityBonuses: { ...r.abilityBonuses, [a]: e.target.value } } : r)),
                      )
                    }
                  />
                </label>
              ))}
              {(
                [
                  ["AC", "acBonus"],
                  ["Attack", "attackBonus"],
                  ["Damage", "damageBonus"],
                  ["Spell DC", "spellDCBonus"],
                  ["Spell atk", "spellAttackBonus"],
                  ["Save", "saveBonus"],
                  ["Init", "initiativeBonus"],
                  ["HP/lvl", "hpBonusPerLevel"],
                  ["Speed", "speedBonus"],
                ] as const
              ).map(([label, key]) => (
                <label key={key}>
                  {label}{" "}
                  <input
                    type="number"
                    style={{ width: "2.6rem" }}
                    value={row[key]}
                    onChange={(e) => setTraitRows((prev) => prev.map((r, j) => (j === i ? { ...r, [key]: e.target.value } : r)))}
                  />
                </label>
              ))}
            </div>
            {/* Optional per-attack tradeoff (#178) -- was feat-only; effectBonusesSchema carries it
                for any feat/feature/trait now, so a homebrew race/subclass can grant one too. */}
            <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap", marginTop: "0.4rem", fontSize: "0.9rem", alignItems: "center" }}>
              <label title="Sharpshooter/GWM-style optional -N attack for +N damage, chosen per-attack on the sheet. 0/0 = no tradeoff.">
                Opt. attack penalty{" "}
                <input
                  type="number"
                  min={0}
                  max={10}
                  style={{ width: "2.6rem" }}
                  value={row.optAttackPenalty}
                  onChange={(e) => setTraitRows((prev) => prev.map((r, j) => (j === i ? { ...r, optAttackPenalty: e.target.value } : r)))}
                />
              </label>
              <label>
                Opt. damage bonus{" "}
                <input
                  type="number"
                  min={0}
                  max={20}
                  style={{ width: "2.6rem" }}
                  value={row.optDamageBonus}
                  onChange={(e) => setTraitRows((prev) => prev.map((r, j) => (j === i ? { ...r, optDamageBonus: e.target.value } : r)))}
                />
              </label>
              <label title="Adds this ability's modifier to damage on every hit (Agonizing Blast-style)">
                Damage ability{" "}
                <select
                  value={row.damageAbilityBonus}
                  onChange={(e) =>
                    setTraitRows((prev) =>
                      prev.map((r, j) => (j === i ? { ...r, damageAbilityBonus: e.target.value as Dnd5eAbility | "" } : r)),
                    )
                  }
                >
                  <option value="">None</option>
                  {DND5E_ABILITIES.map((a) => (
                    <option key={a} value={a}>
                      {DND5E_ABILITY_NAMES[a]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap", marginTop: "0.3rem", fontSize: "0.85rem", alignItems: "center" }}>
              <span>Save proficiencies:</span>
              {DND5E_ABILITIES.map((a) => (
                <label key={a}>
                  <input
                    type="checkbox"
                    checked={row.savingThrowProficiencies.includes(a)}
                    onChange={(e) =>
                      setTraitRows((prev) =>
                        prev.map((r, j) =>
                          j === i
                            ? {
                                ...r,
                                savingThrowProficiencies: e.target.checked
                                  ? [...r.savingThrowProficiencies, a]
                                  : r.savingThrowProficiencies.filter((x) => x !== a),
                              }
                            : r,
                        ),
                      )
                    }
                  />{" "}
                  {a.toUpperCase()}
                </label>
              ))}
            </div>
            <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap", marginTop: "0.3rem", fontSize: "0.85rem", alignItems: "center" }}>
              <span>Skill proficiencies:</span>
              {DND5E_SKILLS.map((s) => (
                <label key={s.id}>
                  <input
                    type="checkbox"
                    checked={row.skillProficiencies.includes(s.id)}
                    onChange={(e) =>
                      setTraitRows((prev) =>
                        prev.map((r, j) =>
                          j === i
                            ? {
                                ...r,
                                skillProficiencies: e.target.checked
                                  ? [...r.skillProficiencies, s.id]
                                  : r.skillProficiencies.filter((id) => id !== s.id),
                              }
                            : r,
                        ),
                      )
                    }
                  />{" "}
                  {s.name}
                </label>
              ))}
            </div>
            {/* A trait authored (or imported) as a bare name with every mechanical field still at
                its default looks identical, on save, to one that genuinely has no mechanics --
                the exact "string trait silently became an empty shell" trap this warns about. */}
            {row.name.trim() !== "" &&
              Number(row.darkvisionFeet) === 0 &&
              row.damageResistancesText.trim() === "" &&
              row.grantedSpells.every((s) => s.name.trim() === "") &&
              Number(row.extraCritDice) === 0 &&
              Object.values(row.abilityBonuses).every((v) => !v || Number(v) === 0) &&
              [
                row.acBonus,
                row.attackBonus,
                row.damageBonus,
                row.spellDCBonus,
                row.spellAttackBonus,
                row.saveBonus,
                row.initiativeBonus,
                row.hpBonusPerLevel,
                row.speedBonus,
              ].every((v) => Number(v) === 0) &&
              Number(row.optAttackPenalty) === 0 &&
              Number(row.optDamageBonus) === 0 &&
              row.damageAbilityBonus === "" &&
              row.savingThrowProficiencies.length === 0 &&
              row.naturalArmorBase.trim() === "" &&
              row.climbSpeed.trim() === "" &&
              row.swimSpeed.trim() === "" &&
              row.flySpeed.trim() === "" &&
              row.burrowSpeed.trim() === "" &&
              row.skillProficiencies.length === 0 && (
                <p style={{ margin: "0.3rem 0 0", fontSize: "0.85rem", color: "var(--danger)" }}>
                  This trait has no mechanical effect set -- it will grant "{row.name.trim()}" as a name only.
                </p>
              )}
          </div>
        ))}
        <button type="button" onClick={() => setTraitRows((prev) => [...prev, emptyTraitRow()])}>
          Add trait
        </button>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: 800, margin: "0 auto", padding: "1rem" }}>
      <button onClick={onBack}>← Back</button>
      <h2>My custom content (races, subraces, classes, subclasses, backgrounds, feats)</h2>
      <p>
        <small>
          Usable on your own characters and any campaign you DM right away. An admin must approve an item before
          everyone else can use it too.
        </small>
      </p>
      {error && <p style={{ color: "var(--danger)" }}>{error}</p>}
      <div className="panel import-panel">
        <h3 className="panel__title">📦 Import a pack</h3>
        <p style={{ margin: "0 0 0.75rem", fontSize: "0.9rem", color: "var(--text-muted)" }}>
          Upload or paste a JSON array of <code>{"{ type, name, data }"}</code> objects, validated against the same
          per-type rules as the form below. All rows import into the <strong>System</strong> selected below (currently{" "}
          <strong>{SYSTEM_LABELS[system]}</strong>). Re-importing a corrected pack updates rows that match an
          existing item of yours by name instead of duplicating them.
        </p>
        <label className="drop-zone">
          <input
            type="file"
            accept="application/json"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleImportFile(file);
              e.target.value = "";
            }}
          />
          <span>Choose a .json pack file…</span>
        </label>
        <div style={{ marginTop: "0.6rem" }}>
          <textarea
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            rows={6}
            style={{ width: "100%", fontFamily: "monospace", fontSize: "0.85rem" }}
            placeholder='[&#10;  { "type": "spell", "name": "Wrathful Smite", "data": { "level": 1, ... } }&#10;]'
          />
        </div>
        <button type="button" className="btn btn--primary" onClick={handleImport} disabled={importBusy || !importText.trim()} style={{ marginTop: "0.6rem" }}>
          {importBusy ? "Importing…" : "Import"}
        </button>
        {importError && <p style={{ color: "var(--danger)" }}>{importError}</p>}
        {importResults && (
          <div className="import-results">
            <div className="stat-pills">
              <span className="stat-pill">{importResults.filter((r) => r.status === "created").length} created</span>
              <span className="stat-pill">{importResults.filter((r) => r.status === "updated").length} updated</span>
              <span className="stat-pill">{importResults.filter((r) => r.status === "error").length} failed</span>
            </div>
            {importResults.map((r) => (
              <div key={r.index} style={{ fontSize: "0.85rem", padding: "0.15rem 0" }}>
                {r.status === "error" ? (
                  <span style={{ color: "var(--danger)" }}>
                    ✗ Row {r.index + 1} ({r.name || "unnamed"}): {r.error}
                    {r.issues && r.issues.length > 0 && (
                      <> — {r.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}</>
                    )}
                  </span>
                ) : (
                  <span style={{ color: "var(--success)" }}>
                    ✓ Row {r.index + 1} ({r.name}): {r.status}
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <GrimoireImportPanel isAdmin={user?.role === "admin"} onImported={refresh} />
      <BookImportPanel onImported={refresh} />

      <div style={box}>
        <PendingImports
          items={canManageAllContent ? allContentSummaries : items}
          canApprove={user?.role === "admin"}
          onApprove={(id) => void approveItem(id)}
        />
        <h3>{canManageAllContent ? "All items" : "My items"}</h3>
        {canManageAllContent ? (
          <>
            {allContentSummaries.length === 0 && <p>None yet.</p>}
            {allContentSummaries.map((item) => (
              <div
                key={item.id}
                style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "0.3rem 0", borderBottom: "1px solid var(--border-faint)" }}
              >
                <span>
                  <strong>{item.name}</strong> ({SYSTEM_LABELS[item.system]} {TYPE_LABELS[item.type]})
                  {item.status === "pending" ? <strong> (pending)</strong> : ` — ${item.status}`} — by {item.createdByUsername}{" "}
                  <ViewInBookLink source={item.bookSource} />
                </span>
                <span>
                  {user?.role === "admin" && item.status === "pending" && (
                    <button type="button" onClick={() => void approveItem(item.id)}>
                      Approve
                    </button>
                  )}{" "}
                  <button type="button" onClick={() => startEditById(item.id)}>
                    Edit
                  </button>{" "}
                  <button type="button" onClick={() => handleDelete(item.id)}>
                    Delete
                  </button>
                </span>
              </div>
            ))}
          </>
        ) : (
          <>
            {items.length === 0 && <p>None yet.</p>}
            {items.map((item) => (
              <div key={item.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "0.3rem 0", borderBottom: "1px solid var(--border-faint)" }}>
                <span>
                  <strong>{item.name}</strong> ({SYSTEM_LABELS[item.system]} {TYPE_LABELS[item.type]})
                  {item.status === "pending" ? <strong> (pending)</strong> : ` — ${item.status}`}{" "}
                  <ViewInBookLink source={item.bookSource} />
                </span>
                <span>
                  {user?.role === "admin" && item.status === "pending" && (
                    <button type="button" onClick={() => void approveItem(item.id)}>
                      Approve
                    </button>
                  )}{" "}
                  <button type="button" onClick={() => startEdit(item)}>
                    Edit
                  </button>{" "}
                  <button type="button" onClick={() => handleDelete(item.id)}>
                    Delete
                  </button>
                </span>
              </div>
            ))}
          </>
        )}
      </div>

      <div style={box}>
        <h3>{editingId !== null ? "Edit item" : "New item"}</h3>
        {editingId === null && (
          <>
            <label>
              System{" "}
              <select value={system} onChange={(e) => changeSystem(e.target.value as CustomContentSystem)}>
                {SYSTEM_IDS.map((s) => (
                  <option key={s} value={s}>
                    {SYSTEM_LABELS[s as CustomContentSystem]}
                  </option>
                ))}
              </select>
            </label>{" "}
            {validTypes.length > 0 && (
              <label>
                Type{" "}
                <select value={type} onChange={(e) => setType(e.target.value as CustomContentType)}>
                  {validTypes.map((t) => (
                    <option key={t} value={t}>
                      {TYPE_LABELS[t]}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </>
        )}

        {validTypes.length === 0 ? (
          <p style={{ marginTop: "0.75rem", color: "var(--text-muted)" }}>
            No custom content types are available for {SYSTEM_LABELS[system]} yet.
          </p>
        ) : (
          <>
            <div style={{ marginTop: "0.5rem" }}>
              <label>
                Name <input value={name} onChange={(e) => setName(e.target.value)} />
              </label>
            </div>

            {editingId !== null && (
              <div style={{ marginTop: "0.5rem", border: "1px solid var(--border)", borderRadius: 8, padding: "0.5rem 0.75rem" }}>
                <h4 style={{ marginTop: 0 }}>Generated art</h4>
                <p style={{ fontSize: "0.8rem", color: "var(--text-dim)" }}>
                  ComfyUI illustration from this item&apos;s name and description. Save the item first so the prompt includes your latest edits.
                </p>
                <button type="button" disabled={artBusy} onClick={async () => {
                  setArtBusy(true);
                  setError(null);
                  try {
                    const updated = await customContentApi.generateContentArt(editingId);
                    setItems((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
                    setArtVersion((v) => v + 1);
                  } catch (err) {
                    setError(err instanceof Error ? err.message : "Art generation failed");
                  } finally {
                    setArtBusy(false);
                  }
                }}>
                  {artBusy ? "Generating… (this can take a minute)" : items.find((i) => i.id === editingId)?.imageFilename ? "Regenerate art" : "Generate art"}
                </button>
                {items.find((i) => i.id === editingId)?.imageFilename && (
                  <div style={{ marginTop: "0.5rem" }}>
                    <img
                      src={customContentApi.contentImageUrl(editingId, artVersion)}
                      alt="Generated item art"
                      style={{ width: 200, borderRadius: 6, border: "1px solid var(--border)" }}
                    />
                  </div>
                )}
              </div>
            )}

            {type === "race" ? (
          <>
            <h4>Ability score bonuses (race)</h4>
            <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap" }}>
              {DND5E_ABILITIES.map((a) => (
                <label key={a}>
                  {DND5E_ABILITY_NAMES[a]}{" "}
                  <input
                    type="number"
                    style={{ width: "3rem" }}
                    value={abilityBonuses[a] ?? ""}
                    onChange={(e) => setAbilityBonuses((prev) => ({ ...prev, [a]: e.target.value }))}
                  />
                </label>
              ))}
            </div>
            <div style={{ marginTop: "0.5rem", display: "flex", gap: "1rem", flexWrap: "wrap" }}>
              <label>
                Speed <input type="number" style={{ width: "4rem" }} value={speed} onChange={(e) => setSpeed(e.target.value)} />
              </label>
              <label>
                Size <input value={size} onChange={(e) => setSize(e.target.value)} style={{ width: "6rem" }} />
              </label>
            </div>
            <div style={{ marginTop: "0.5rem" }}>
              <label style={{ display: "block" }}>
                Languages (comma-separated)
                <br />
                <input value={languages} onChange={(e) => setLanguages(e.target.value)} style={{ width: "100%" }} />
              </label>
            </div>
            <div style={{ marginTop: "0.5rem" }}>
              <label style={{ display: "block" }} title='"+2 to one ability of your choice, +1 to another" -- each amount is a separate slot resolved during character creation, on top of the fixed bonuses above'>
                Flexible ability bonuses (comma-separated amounts, e.g. "2, 1")
                <br />
                <input
                  value={raceAbilityChoicesText}
                  onChange={(e) => setRaceAbilityChoicesText(e.target.value)}
                  style={{ width: "100%" }}
                />
              </label>
            </div>
            {renderTraitRows()}
          </>
        ) : type === "class" ? (
          <>
            <div style={{ marginTop: "0.5rem", display: "flex", gap: "1rem", flexWrap: "wrap" }}>
              <label>
                Hit die{" "}
                <select value={hitDie} onChange={(e) => setHitDie(e.target.value)}>
                  <option value="6">d6</option>
                  <option value="8">d8</option>
                  <option value="10">d10</option>
                  <option value="12">d12</option>
                </select>
              </label>
              <label>
                Caster type{" "}
                <select value={casterType} onChange={(e) => setCasterType(e.target.value as typeof casterType)}>
                  <option value="none">None</option>
                  <option value="prepared">Prepared (like Cleric/Druid)</option>
                  <option value="known">Known (like Bard/Sorcerer)</option>
                  <option value="pact">Pact (like Warlock)</option>
                </select>
              </label>
            </div>

            <h4 style={{ marginTop: "1rem" }}>Level progression</h4>
            <p>
              <small>
                Slots format: "1:4, 2:3" (slot level : total). Features: comma-separated names. Martial: key:value
                pairs — extraAttacks, actionSurges, indomitableUses, rageCount, rageDamageBonus, brutalCriticalDice,
                kiPoints, unarmoredMovement, auraRange, favoredEnemies, favoredTerrain (numbers), sneakAttack /
                martialArts (dice, e.g. "sneakAttack:1d6").
              </small>
            </p>
            {levelRows.map((row, i) => (
              <div key={i} style={{ display: "flex", gap: "0.4rem", marginBottom: "0.3rem", alignItems: "center", flexWrap: "wrap" }}>
                <input
                  type="number"
                  min={1}
                  max={20}
                  placeholder="Lvl"
                  value={row.level}
                  onChange={(e) => setLevelRows((prev) => prev.map((r, j) => (j === i ? { ...r, level: e.target.value } : r)))}
                  style={{ width: "3rem" }}
                  title="Level"
                />
                <input
                  type="number"
                  placeholder="Cantrips"
                  value={row.cantripsKnown}
                  onChange={(e) => setLevelRows((prev) => prev.map((r, j) => (j === i ? { ...r, cantripsKnown: e.target.value } : r)))}
                  style={{ width: "4.5rem" }}
                  title="Cantrips known"
                />
                <input
                  type="number"
                  placeholder="Spells"
                  value={row.spellsKnown}
                  onChange={(e) => setLevelRows((prev) => prev.map((r, j) => (j === i ? { ...r, spellsKnown: e.target.value } : r)))}
                  style={{ width: "4.5rem" }}
                  title="Spells known"
                />
                <input
                  placeholder="Slots e.g. 1:4, 2:3"
                  value={row.slotsText}
                  onChange={(e) => setLevelRows((prev) => prev.map((r, j) => (j === i ? { ...r, slotsText: e.target.value } : r)))}
                  style={{ width: "9rem" }}
                />
                <input
                  placeholder="Features (comma-separated)"
                  value={row.featuresText}
                  onChange={(e) => setLevelRows((prev) => prev.map((r, j) => (j === i ? { ...r, featuresText: e.target.value } : r)))}
                  style={{ flex: 1, minWidth: "10rem" }}
                />
                <input
                  placeholder="Martial e.g. rageCount:2, rageDamageBonus:2"
                  value={row.martialText}
                  onChange={(e) => setLevelRows((prev) => prev.map((r, j) => (j === i ? { ...r, martialText: e.target.value } : r)))}
                  style={{ flex: 1, minWidth: "14rem" }}
                  title="Martial features"
                />
                <button type="button" onClick={() => setLevelRows((prev) => prev.filter((_, j) => j !== i))}>
                  Remove
                </button>
              </div>
            ))}
            <button
              type="button"
              onClick={() => {
                const nextLevel = levelRows.length > 0 ? Math.max(...levelRows.map((r) => Number(r.level) || 0)) + 1 : 1;
                setLevelRows((prev) => [...prev, emptyLevelRow(Math.min(20, nextLevel))]);
              }}
            >
              Add level
            </button>

            <h4 style={{ marginTop: "1.2rem" }}>Limited-use resources</h4>
            <p style={{ margin: "0 0 0.4rem", fontSize: "0.85rem", color: "var(--text-muted)" }}>
              Gets a spend/reset counter on the sheet that clears on the matching rest, alongside Rage and Ki -- e.g.
              an Artificer's infusions or a Blood Hunter's hemocraft die.
            </p>
            {classResourceRows.map((row, i) => (
              <div key={row.id} style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap", marginTop: "0.4rem" }}>
                <label>
                  Lvl{" "}
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={row.level}
                    onChange={(e) => setClassResourceRows((prev) => prev.map((r, j) => (j === i ? { ...r, level: e.target.value } : r)))}
                    style={{ width: "3rem" }}
                  />
                </label>
                <input
                  placeholder="Resource name (e.g. Infusions)"
                  value={row.name}
                  onChange={(e) => setClassResourceRows((prev) => prev.map((r, j) => (j === i ? { ...r, name: e.target.value } : r)))}
                  style={{ flex: 1, minWidth: "10rem" }}
                />
                <select
                  value={row.usesFormula}
                  onChange={(e) =>
                    setClassResourceRows((prev) =>
                      prev.map((r, j) => (j === i ? { ...r, usesFormula: e.target.value as ResourceRow["usesFormula"] } : r)),
                    )
                  }
                  title="How many uses this resource has per rest"
                >
                  <option value="fixed">Fixed uses</option>
                  <option value="proficiencyBonus">= Proficiency bonus</option>
                  <option value="abilityModifier">= Ability modifier</option>
                </select>
                {row.usesFormula === "fixed" && (
                  <label>
                    Uses{" "}
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={row.uses}
                      onChange={(e) => setClassResourceRows((prev) => prev.map((r, j) => (j === i ? { ...r, uses: e.target.value } : r)))}
                      style={{ width: "3rem" }}
                    />
                  </label>
                )}
                {row.usesFormula === "abilityModifier" && (
                  <select
                    value={row.usesAbility}
                    onChange={(e) =>
                      setClassResourceRows((prev) => prev.map((r, j) => (j === i ? { ...r, usesAbility: e.target.value as Dnd5eAbility } : r)))
                    }
                  >
                    {DND5E_ABILITIES.map((a) => (
                      <option key={a} value={a}>
                        {DND5E_ABILITY_NAMES[a]} (min 1)
                      </option>
                    ))}
                  </select>
                )}
                <select
                  value={row.recharge}
                  onChange={(e) =>
                    setClassResourceRows((prev) =>
                      prev.map((r, j) => (j === i ? { ...r, recharge: e.target.value as ResourceRow["recharge"] } : r)),
                    )
                  }
                >
                  <option value="short">Per short rest</option>
                  <option value="long">Per long rest</option>
                </select>
                <input
                  placeholder="Note (optional)"
                  value={row.note}
                  onChange={(e) => setClassResourceRows((prev) => prev.map((r, j) => (j === i ? { ...r, note: e.target.value } : r)))}
                  style={{ flex: 1, minWidth: "8rem" }}
                />
                <input
                  placeholder="Spends from (optional, e.g. Ki Points)"
                  title="Draws from another pool instead of getting its own counter -- e.g. Way of Mercy spending Ki Points. Must match that pool's name exactly."
                  value={row.spendsFrom}
                  onChange={(e) => setClassResourceRows((prev) => prev.map((r, j) => (j === i ? { ...r, spendsFrom: e.target.value } : r)))}
                  style={{ flex: 1, minWidth: "9rem" }}
                />
                <input
                  placeholder="Options (comma-separated, optional)"
                  title="Named choices sharing this one counter, e.g. Turn Undead, Radiance of the Dawn"
                  value={row.optionsText}
                  onChange={(e) => setClassResourceRows((prev) => prev.map((r, j) => (j === i ? { ...r, optionsText: e.target.value } : r)))}
                  style={{ flex: 1, minWidth: "9rem" }}
                />
                <button type="button" onClick={() => setClassResourceRows((prev) => prev.filter((_, j) => j !== i))}>
                  Remove
                </button>
              </div>
            ))}
            <button
              type="button"
              onClick={() => setClassResourceRows((prev) => [...prev, emptyResourceRow("class")])}
              style={{ marginTop: "0.4rem" }}
            >
              Add resource
            </button>

            <h4 style={{ marginTop: "1.2rem" }}>Starting equipment (#156-161)</h4>
            <p style={{ margin: "0 0 0.4rem", fontSize: "0.85rem", color: "var(--text-muted)" }}>
              Granted at character creation IN ADDITION to the background's equipment. Fixed items are always
              granted; choices let the player pick one option per row in the creation wizard. Names match an SRD
              weapon/armor/gear item or one of your own custom items.
            </p>
            <datalist id="item-name-list-class">
              {itemNameOptions.map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>

            <p style={{ margin: "0.6rem 0 0.2rem", fontWeight: 600, fontSize: "0.9rem" }}>Fixed items</p>
            {classEquipmentFixed.map((row, i) => (
              <div key={row.id} style={{ display: "flex", gap: "0.5rem", alignItems: "center", marginTop: "0.3rem" }}>
                <input
                  list="item-name-list-class"
                  placeholder="Item name (e.g. Leather Armor)"
                  value={row.name}
                  onChange={(e) => setClassEquipmentFixed((prev) => prev.map((r, j) => (j === i ? { ...r, name: e.target.value } : r)))}
                  style={{ flex: 1, minWidth: "10rem" }}
                />
                <label>
                  Qty{" "}
                  <input
                    type="number"
                    min={1}
                    max={99}
                    value={row.quantity}
                    onChange={(e) => setClassEquipmentFixed((prev) => prev.map((r, j) => (j === i ? { ...r, quantity: e.target.value } : r)))}
                    style={{ width: "3.5rem" }}
                  />
                </label>
                <button type="button" onClick={() => setClassEquipmentFixed((prev) => prev.filter((_, j) => j !== i))}>
                  Remove
                </button>
              </div>
            ))}
            <button
              type="button"
              onClick={() => setClassEquipmentFixed((prev) => [...prev, emptyClassEquipmentFixedRow()])}
              style={{ marginTop: "0.4rem" }}
            >
              Add fixed item
            </button>
            {(() => {
              const unresolved = classEquipmentFixed
                .map((r) => r.name.trim())
                .filter(Boolean)
                .filter((n) => !knownItemNames.has(n.toLowerCase()));
              return (
                unresolved.length > 0 && (
                  <div style={{ color: "var(--danger)", fontSize: "0.85rem", marginTop: "0.2rem" }}>
                    No SRD or custom item named {unresolved.map((n) => `“${n}”`).join(", ")} — create it under Type →
                    Item first, then it will resolve by name.
                  </div>
                )
              );
            })()}

            <p style={{ margin: "0.8rem 0 0.2rem", fontWeight: 600, fontSize: "0.9rem" }}>Equipment choices</p>
            <p style={{ margin: "0 0 0.4rem", fontSize: "0.85rem", color: "var(--text-muted)" }}>
              One option per line: <code>Label | Item xQty; Item xQty</code> (semicolon-separated -- some item
              names, like "Crossbow, hand", contain a comma). Quantity defaults to 1. Example for Rogue's second
              choice:
              <br />
              <code>Shortbow and Quiver of 20 Arrows | Shortbow; Quiver; Arrow x20</code>
              <br />
              <code>Shortsword | Shortsword</code>
            </p>
            {classEquipmentChoices.map((row, i) => {
              const unresolved = itemNamesInOptionsText(row.optionsText).filter((n) => !knownItemNames.has(n.toLowerCase()));
              return (
                <div key={row.id} style={{ marginTop: "0.5rem", padding: "0.5rem", border: "1px solid var(--border)", borderRadius: "var(--radius)" }}>
                  <textarea
                    value={row.optionsText}
                    onChange={(e) => setClassEquipmentChoices((prev) => prev.map((r, j) => (j === i ? { ...r, optionsText: e.target.value } : r)))}
                    rows={3}
                    placeholder={"Rapier | Rapier\nShortsword | Shortsword"}
                    style={{ width: "100%", fontFamily: "var(--font-data)" }}
                  />
                  {unresolved.length > 0 && (
                    <div style={{ color: "var(--danger)", fontSize: "0.85rem", marginTop: "0.2rem" }}>
                      No SRD or custom item named {unresolved.map((n) => `“${n}”`).join(", ")}.
                    </div>
                  )}
                  <button type="button" onClick={() => setClassEquipmentChoices((prev) => prev.filter((_, j) => j !== i))} style={{ marginTop: "0.3rem" }}>
                    Remove choice
                  </button>
                </div>
              );
            })}
            <button
              type="button"
              onClick={() => setClassEquipmentChoices((prev) => [...prev, emptyClassEquipmentChoiceRow()])}
              style={{ marginTop: "0.4rem" }}
            >
              Add choice
            </button>
          </>
        ) : type === "background" ? (
          <>
            {editingId === null && (
              <div style={{ marginTop: "0.5rem" }}>
                <label>
                  Start from an SRD background (optional){" "}
                  <select
                    value={bgCloneFrom}
                    onChange={(e) => {
                      setBgCloneFrom(e.target.value);
                      if (e.target.value) cloneSrdBackground(e.target.value);
                    }}
                  >
                    <option value="">— none —</option>
                    {SRD_BACKGROUNDS.map((b) => (
                      <option key={b.id} value={b.name}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}

            <h4 style={{ marginTop: "1rem" }}>Skill proficiencies</h4>
            <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap", fontSize: "0.9rem" }}>
              {DND5E_SKILLS.map((s) => (
                <label key={s.id}>
                  <input
                    type="checkbox"
                    checked={bgSkillsFixed.includes(s.id)}
                    onChange={(e) =>
                      setBgSkillsFixed((prev) => (e.target.checked ? [...prev, s.id] : prev.filter((id) => id !== s.id)))
                    }
                  />{" "}
                  {s.name}
                </label>
              ))}
            </div>
            {bgSkillChoices.map((row, i) => (
              <div key={i} style={{ display: "flex", gap: "0.5rem", alignItems: "flex-start", flexWrap: "wrap", marginTop: "0.4rem" }}>
                <span>Choose</span>
                <input
                  type="number"
                  min={1}
                  value={row.count}
                  onChange={(e) => setBgSkillChoices((prev) => prev.map((r, j) => (j === i ? { ...r, count: e.target.value } : r)))}
                  style={{ width: "3rem" }}
                />
                <select
                  value={row.kind}
                  onChange={(e) =>
                    setBgSkillChoices((prev) =>
                      prev.map((r, j) => (j === i ? { ...r, kind: e.target.value as BgSkillChoiceRow["kind"] } : r)),
                    )
                  }
                >
                  <option value="ability">from an ability group</option>
                  <option value="list">from a specific list</option>
                  <option value="any">any skill</option>
                </select>
                {row.kind === "ability" && (
                  <span style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                    {DND5E_ABILITIES.map((a) => (
                      <label key={a} style={{ fontSize: "0.85rem" }}>
                        <input
                          type="checkbox"
                          checked={row.abilities.includes(a)}
                          onChange={(e) =>
                            setBgSkillChoices((prev) =>
                              prev.map((r, j) =>
                                j === i
                                  ? { ...r, abilities: e.target.checked ? [...r.abilities, a] : r.abilities.filter((x) => x !== a) }
                                  : r,
                              ),
                            )
                          }
                        />{" "}
                        {DND5E_ABILITY_NAMES[a]}
                      </label>
                    ))}
                  </span>
                )}
                {row.kind === "list" && (
                  <span style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap", maxWidth: "24rem" }}>
                    {DND5E_SKILLS.map((s) => (
                      <label key={s.id} style={{ fontSize: "0.85rem" }}>
                        <input
                          type="checkbox"
                          checked={row.skillIds.includes(s.id)}
                          onChange={(e) =>
                            setBgSkillChoices((prev) =>
                              prev.map((r, j) =>
                                j === i
                                  ? { ...r, skillIds: e.target.checked ? [...r.skillIds, s.id] : r.skillIds.filter((x) => x !== s.id) }
                                  : r,
                              ),
                            )
                          }
                        />{" "}
                        {s.name}
                      </label>
                    ))}
                  </span>
                )}
                <button type="button" onClick={() => setBgSkillChoices((prev) => prev.filter((_, j) => j !== i))}>
                  Remove
                </button>
              </div>
            ))}
            <button type="button" onClick={() => setBgSkillChoices((prev) => [...prev, emptyBgSkillChoiceRow()])} style={{ marginTop: "0.4rem" }}>
              Add skill choice
            </button>

            <h4 style={{ marginTop: "1rem" }}>Tool proficiencies</h4>
            <label style={{ display: "block" }}>
              Fixed (comma-separated, e.g. "Thieves' tools") — leave blank for "None"
              <input value={bgToolsFixed} onChange={(e) => setBgToolsFixed(e.target.value)} style={{ width: "100%" }} />
            </label>
            {bgToolChoices.map((row, i) => (
              <div key={i} style={{ display: "flex", gap: "0.5rem", alignItems: "center", marginTop: "0.4rem" }}>
                <span>Choose</span>
                <input
                  type="number"
                  min={1}
                  value={row.count}
                  onChange={(e) => setBgToolChoices((prev) => prev.map((r, j) => (j === i ? { ...r, count: e.target.value } : r)))}
                  style={{ width: "3rem" }}
                />
                <span>from</span>
                <input
                  placeholder="comma-separated, e.g. one type of gaming set, one musical instrument"
                  value={row.from}
                  onChange={(e) => setBgToolChoices((prev) => prev.map((r, j) => (j === i ? { ...r, from: e.target.value } : r)))}
                  style={{ flex: 1 }}
                />
                <button type="button" onClick={() => setBgToolChoices((prev) => prev.filter((_, j) => j !== i))}>
                  Remove
                </button>
              </div>
            ))}
            <button type="button" onClick={() => setBgToolChoices((prev) => [...prev, emptyBgToolChoiceRow()])} style={{ marginTop: "0.4rem" }}>
              Add tool choice
            </button>

            <h4 style={{ marginTop: "1rem" }}>Languages</h4>
            <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap", fontSize: "0.9rem" }}>
              {DND5E_LANGUAGES.map((lang) => (
                <label key={lang}>
                  <input
                    type="checkbox"
                    checked={bgLanguagesFixed.includes(lang)}
                    onChange={(e) =>
                      setBgLanguagesFixed((prev) => (e.target.checked ? [...prev, lang] : prev.filter((l) => l !== lang)))
                    }
                  />{" "}
                  {lang}
                </label>
              ))}
            </div>
            <label style={{ marginTop: "0.4rem", display: "inline-block" }}>
              Plus{" "}
              <input
                type="number"
                min={0}
                value={bgLanguagesAnyCount}
                onChange={(e) => setBgLanguagesAnyCount(e.target.value)}
                style={{ width: "3rem" }}
              />{" "}
              of your choice
            </label>

            <h4 style={{ marginTop: "1rem" }}>Equipment</h4>
            <label style={{ display: "block" }}>
              Items (comma-separated)
              <input value={bgEquipmentItems} onChange={(e) => setBgEquipmentItems(e.target.value)} style={{ width: "100%" }} />
            </label>
            <div style={{ marginTop: "0.4rem", display: "flex", gap: "0.6rem", flexWrap: "wrap" }}>
              {(["cp", "sp", "ep", "gp", "pp"] as const).map((denom) => (
                <label key={denom}>
                  {denom.toUpperCase()}{" "}
                  <input
                    type="number"
                    min={0}
                    value={bgStartingCurrency[denom]}
                    onChange={(e) => setBgStartingCurrency((prev) => ({ ...prev, [denom]: e.target.value }))}
                    style={{ width: "4rem" }}
                  />
                </label>
              ))}
            </div>

            <h4 style={{ marginTop: "1rem" }}>Granted feats (optional)</h4>
            <p style={{ margin: "0 0 0.4rem", fontSize: "0.85rem", color: "var(--text-muted)" }}>
              Feats this background grants outright at character creation -- comma-separated names, matching an SRD
              feat or one of your own custom feats. A feat with its own spell choices (Magic Initiate-style) grants
              only its fixed effects this way; the choices themselves aren't resolved.
            </p>
            <datalist id="feat-name-list-background">
              {featNameOptions.map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
            <input
              list="feat-name-list-background"
              value={bgGrantedFeatsText}
              onChange={(e) => setBgGrantedFeatsText(e.target.value)}
              placeholder="e.g. Tough"
              style={{ width: "100%" }}
            />
            {(() => {
              const unresolved = bgGrantedFeatsText
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean)
                .filter((n) => !featNameOptions.some((o) => o.toLowerCase() === n.toLowerCase()));
              return (
                unresolved.length > 0 && (
                  <div style={{ color: "var(--danger)", fontSize: "0.85rem", marginTop: "0.2rem" }}>
                    No SRD or custom feat named {unresolved.map((n) => `“${n}”`).join(", ")} — this background won't
                    grant {unresolved.length === 1 ? "it" : "them"}. Create the feat under Type → Feat first, then it
                    will resolve by name.
                  </div>
                )
              );
            })()}

            <h4 style={{ marginTop: "1rem" }}>Features</h4>
            <p>
              <small>Some backgrounds grant more than one distinct feature -- add a row per feature. Bonuses are optional.</small>
            </p>
            {bgFeatures.map((f, i) => (
              <div key={f.id} style={{ border: "1px solid var(--border-subtle)", borderRadius: 6, padding: "0.5rem", marginBottom: "0.4rem" }}>
                <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
                  <input
                    placeholder="Name"
                    value={f.name}
                    onChange={(e) => setBgFeatures((prev) => prev.map((r, j) => (j === i ? { ...r, name: e.target.value } : r)))}
                    style={{ flex: 1 }}
                  />
                  <button type="button" onClick={() => setBgFeatures((prev) => prev.filter((_, j) => j !== i))}>
                    Remove
                  </button>
                </div>
                <textarea
                  placeholder="Description"
                  value={f.description}
                  onChange={(e) => setBgFeatures((prev) => prev.map((r, j) => (j === i ? { ...r, description: e.target.value } : r)))}
                  rows={2}
                  style={{ width: "100%", marginTop: "0.3rem" }}
                />
                <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap", marginTop: "0.4rem", fontSize: "0.85rem" }}>
                  {DND5E_ABILITIES.map((a) => (
                    <label key={a}>
                      {a.toUpperCase()}{" "}
                      <input
                        type="number"
                        style={{ width: "2.6rem" }}
                        value={f.abilityBonuses[a] ?? ""}
                        onChange={(e) =>
                          setBgFeatures((prev) =>
                            prev.map((r, j) =>
                              j === i ? { ...r, abilityBonuses: { ...r.abilityBonuses, [a]: e.target.value } } : r,
                            ),
                          )
                        }
                      />
                    </label>
                  ))}
                  {(
                    [
                      ["AC", "acBonus"],
                      ["Attack", "attackBonus"],
                      ["Damage", "damageBonus"],
                      ["Spell DC", "spellDCBonus"],
                      ["Spell atk", "spellAttackBonus"],
                      ["Save", "saveBonus"],
                      ["Init", "initiativeBonus"],
                      ["HP/lvl", "hpBonusPerLevel"],
                      ["Speed", "speedBonus"],
                      ["Darkvision (ft)", "darkvisionFeet"],
                    ] as const
                  ).map(([label, key]) => (
                    <label key={key}>
                      {label}{" "}
                      <input
                        type="number"
                        style={{ width: "2.6rem" }}
                        value={f[key]}
                        onChange={(e) => setBgFeatures((prev) => prev.map((r, j) => (j === i ? { ...r, [key]: e.target.value } : r)))}
                      />
                    </label>
                  ))}
                </div>
                <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap", marginTop: "0.3rem", fontSize: "0.85rem", alignItems: "center" }}>
                  <label>
                    Opt. attack penalty{" "}
                    <input
                      type="number"
                      style={{ width: "2.6rem" }}
                      value={f.optAttackPenalty}
                      onChange={(e) => setBgFeatures((prev) => prev.map((r, j) => (j === i ? { ...r, optAttackPenalty: e.target.value } : r)))}
                    />
                  </label>
                  <label>
                    Opt. damage bonus{" "}
                    <input
                      type="number"
                      style={{ width: "2.6rem" }}
                      value={f.optDamageBonus}
                      onChange={(e) => setBgFeatures((prev) => prev.map((r, j) => (j === i ? { ...r, optDamageBonus: e.target.value } : r)))}
                    />
                  </label>
                  <label>
                    Damage ability{" "}
                    <select
                      value={f.damageAbilityBonus}
                      onChange={(e) =>
                        setBgFeatures((prev) =>
                          prev.map((r, j) => (j === i ? { ...r, damageAbilityBonus: e.target.value as Dnd5eAbility | "" } : r)),
                        )
                      }
                    >
                      <option value="">(none)</option>
                      {DND5E_ABILITIES.map((a) => (
                        <option key={a} value={a}>
                          {DND5E_ABILITY_NAMES[a]}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap", marginTop: "0.3rem", fontSize: "0.85rem", alignItems: "center" }}>
                  <span>Save proficiencies:</span>
                  {DND5E_ABILITIES.map((a) => (
                    <label key={a}>
                      <input
                        type="checkbox"
                        checked={f.savingThrowProficiencies.includes(a)}
                        onChange={(e) =>
                          setBgFeatures((prev) =>
                            prev.map((r, j) =>
                              j === i
                                ? {
                                    ...r,
                                    savingThrowProficiencies: e.target.checked
                                      ? [...r.savingThrowProficiencies, a]
                                      : r.savingThrowProficiencies.filter((x) => x !== a),
                                  }
                                : r,
                            ),
                          )
                        }
                      />{" "}
                      {a.toUpperCase()}
                    </label>
                  ))}
                </div>
                <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap", marginTop: "0.3rem", fontSize: "0.85rem", alignItems: "center" }}>
                  <span>Skill proficiencies:</span>
                  {DND5E_SKILLS.map((s) => (
                    <label key={s.id}>
                      <input
                        type="checkbox"
                        checked={f.skillProficiencies.includes(s.id)}
                        onChange={(e) =>
                          setBgFeatures((prev) =>
                            prev.map((r, j) =>
                              j === i
                                ? {
                                    ...r,
                                    skillProficiencies: e.target.checked
                                      ? [...r.skillProficiencies, s.id]
                                      : r.skillProficiencies.filter((id) => id !== s.id),
                                  }
                                : r,
                            ),
                          )
                        }
                      />{" "}
                      {s.name}
                    </label>
                  ))}
                </div>
              </div>
            ))}
            <button type="button" onClick={() => setBgFeatures((prev) => [...prev, emptyBgFeatureRow()])}>
              Add feature
            </button>

            <h4 style={{ marginTop: "1rem" }}>Variant tables ("lore boxes")</h4>
            <p>
              <small>
                Independent pick-one (or pick-N) sets of themed flavor options -- e.g. Far Traveler's separate
                "reason for travelling" and "homeland" tables. Add more than one table for choices the player makes
                independently of each other. A table with "Player picks" set to 0 is reference-only (oath tenets,
                Mercy's masks) -- shown as flavor text, nothing to pick.
              </small>
            </p>
            {bgVariantTables.map((table, ti) => (
              <div key={table.id} style={{ border: "1px solid var(--border-subtle)", borderRadius: 6, padding: "0.5rem", marginBottom: "0.5rem" }}>
                <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
                  <input
                    placeholder="Table title (e.g. Reason for Travelling)"
                    value={table.title}
                    onChange={(e) => setBgVariantTables((prev) => prev.map((t, j) => (j === ti ? { ...t, title: e.target.value } : t)))}
                    style={{ flex: 1 }}
                  />
                  <label title="How many the player picks from this table. 0 = reference-only, nothing to pick.">
                    Player picks{" "}
                    <input
                      type="number"
                      min={0}
                      max={5}
                      value={table.pickCount}
                      onChange={(e) => setBgVariantTables((prev) => prev.map((t, j) => (j === ti ? { ...t, pickCount: e.target.value } : t)))}
                      style={{ width: "3rem" }}
                    />
                  </label>
                  <button type="button" onClick={() => setBgVariantTables((prev) => prev.filter((_, j) => j !== ti))}>
                    Remove table
                  </button>
                </div>
                {table.variants.map((v, vi) => (
                  <div
                    key={v.id}
                    style={{ border: "1px solid var(--border-faint)", borderRadius: 6, padding: "0.5rem", marginTop: "0.4rem" }}
                  >
                    <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
                      <input
                        placeholder="Title"
                        value={v.title}
                        onChange={(e) =>
                          setBgVariantTables((prev) =>
                            prev.map((t, j) =>
                              j === ti ? { ...t, variants: t.variants.map((r, k) => (k === vi ? { ...r, title: e.target.value } : r)) } : t,
                            ),
                          )
                        }
                        style={{ flex: 1 }}
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setBgVariantTables((prev) =>
                            prev.map((t, j) => (j === ti ? { ...t, variants: t.variants.filter((_, k) => k !== vi) } : t)),
                          )
                        }
                      >
                        Remove
                      </button>
                    </div>
                    <textarea
                      placeholder="Description"
                      value={v.description}
                      onChange={(e) =>
                        setBgVariantTables((prev) =>
                          prev.map((t, j) =>
                            j === ti ? { ...t, variants: t.variants.map((r, k) => (k === vi ? { ...r, description: e.target.value } : r)) } : t,
                          ),
                        )
                      }
                      rows={2}
                      style={{ width: "100%", marginTop: "0.3rem" }}
                    />
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() =>
                    setBgVariantTables((prev) => prev.map((t, j) => (j === ti ? { ...t, variants: [...t.variants, emptyBgVariantRow()] } : t)))
                  }
                  style={{ marginTop: "0.4rem" }}
                >
                  Add variant
                </button>
              </div>
            ))}
            <button type="button" onClick={() => setBgVariantTables((prev) => [...prev, emptyBgVariantTableRow()])}>
              Add table
            </button>

            {(() => {
              const preview = formatBackgroundGrants(buildBackgroundData());
              return (
                <div style={{ marginTop: "1rem", background: "var(--surface-sunken)", border: "1px solid var(--border-subtle)", borderRadius: 6, padding: "0.75rem" }}>
                  <h4 style={{ marginTop: 0 }}>Preview</h4>
                  <p style={{ margin: "0.2rem 0" }}>
                    <strong>Skill Proficiencies:</strong> {preview.skills}
                  </p>
                  <p style={{ margin: "0.2rem 0" }}>
                    <strong>Tool Proficiencies:</strong> {preview.tools}
                  </p>
                  <p style={{ margin: "0.2rem 0" }}>
                    <strong>Languages:</strong> {preview.languages}
                  </p>
                  <p style={{ margin: "0.2rem 0" }}>
                    <strong>Equipment:</strong> {preview.equipment}
                  </p>
                  {bgGrantedFeatsText.trim() && (
                    <p style={{ margin: "0.2rem 0" }}>
                      <strong>Granted Feats:</strong> {bgGrantedFeatsText}
                    </p>
                  )}
                  {preview.features.map((f) => {
                    const bonusParts = [
                      ...DND5E_ABILITIES.filter((a) => f.abilityBonuses[a]).map((a) => `${formatModifier(f.abilityBonuses[a]!)} ${a.toUpperCase()}`),
                      f.acBonus !== 0 && `${formatModifier(f.acBonus)} AC`,
                      f.attackBonus !== 0 && `${formatModifier(f.attackBonus)} attack`,
                      f.damageBonus !== 0 && `${formatModifier(f.damageBonus)} damage`,
                      f.spellDCBonus !== 0 && `${formatModifier(f.spellDCBonus)} spell DC`,
                      f.spellAttackBonus !== 0 && `${formatModifier(f.spellAttackBonus)} spell attack`,
                    ].filter(Boolean);
                    return (
                      <p key={f.id} style={{ margin: "0.2rem 0" }}>
                        <strong>Feature: {f.name}.</strong> {f.description}
                        {bonusParts.length > 0 && <em> ({bonusParts.join(", ")})</em>}
                      </p>
                    );
                  })}
                  {preview.variantTables.map((t) => (
                    <p key={t.id} style={{ margin: "0.2rem 0" }}>
                      <strong>
                        {t.title || "Variants"}
                        {t.pickCount > 0 ? `: choose ${t.pickCount} of ${t.variants.length}` : " (reference only)"}
                      </strong>{" "}
                      {t.variants.map((v) => v.title).join(", ")}
                    </p>
                  ))}
                </div>
              );
            })()}
          </>
        ) : type === "subrace" ? (
          <>
            <div style={{ marginTop: "0.5rem" }}>
              <label>
                Parent race
                <br />
                <select
                  value={
                    SRD_RACES.some((r) => r.name.toLowerCase() === parentRace.trim().toLowerCase()) ||
                    visibleRaces.some((r) => r.name.toLowerCase() === parentRace.trim().toLowerCase())
                      ? parentRace
                      : "__other__"
                  }
                  onChange={(e) => setParentRace(e.target.value === "__other__" ? "" : e.target.value)}
                >
                  {SRD_RACES.map((r) => (
                    <option key={r.id} value={r.name}>
                      {r.name}
                    </option>
                  ))}
                  {visibleRaces.length > 0 && (
                    <optgroup label="Custom">
                      {visibleRaces.map((r) => (
                        <option key={r.id} value={r.name}>
                          {r.name}
                          {r.status === "pending" ? " (pending)" : ""}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  <option value="__other__">Other (homebrew)</option>
                </select>
                {!SRD_RACES.some((r) => r.name.toLowerCase() === parentRace.trim().toLowerCase()) &&
                  !visibleRaces.some((r) => r.name.toLowerCase() === parentRace.trim().toLowerCase()) && (
                  <input
                    placeholder="Homebrew race name"
                    value={parentRace}
                    onChange={(e) => setParentRace(e.target.value)}
                    style={{ marginLeft: "0.4rem" }}
                  />
                )}
              </label>
            </div>
            <h4>Ability score bonuses (subrace)</h4>
            <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap" }}>
              {DND5E_ABILITIES.map((a) => (
                <label key={a}>
                  {DND5E_ABILITY_NAMES[a]}{" "}
                  <input
                    type="number"
                    style={{ width: "3rem" }}
                    value={abilityBonuses[a] ?? ""}
                    onChange={(e) => setAbilityBonuses((prev) => ({ ...prev, [a]: e.target.value }))}
                  />
                </label>
              ))}
            </div>
            {renderTraitRows()}
          </>
        ) : type === "subclass" ? (
          <>
            <div style={{ marginTop: "0.5rem" }}>
              <label>
                Parent class
                <br />
                <select
                  value={
                    DND5E_CLASSES.some((c) => c.name.toLowerCase() === parentClass.trim().toLowerCase()) ||
                    visibleClasses.some((c) => c.name.toLowerCase() === parentClass.trim().toLowerCase())
                      ? parentClass
                      : "__other__"
                  }
                  onChange={(e) => setParentClass(e.target.value === "__other__" ? "" : e.target.value)}
                >
                  {DND5E_CLASSES.map((c) => (
                    <option key={c.name} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                  {visibleClasses.length > 0 && (
                    <optgroup label="Custom">
                      {visibleClasses.map((c) => (
                        <option key={c.id} value={c.name}>
                          {c.name}
                          {c.status === "pending" ? " (pending)" : ""}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  <option value="__other__">Other (homebrew)</option>
                </select>
                {!DND5E_CLASSES.some((c) => c.name.toLowerCase() === parentClass.trim().toLowerCase()) &&
                  !visibleClasses.some((c) => c.name.toLowerCase() === parentClass.trim().toLowerCase()) && (
                  <input
                    placeholder="Homebrew class name"
                    value={parentClass}
                    onChange={(e) => setParentClass(e.target.value)}
                    style={{ marginLeft: "0.4rem" }}
                  />
                )}
              </label>
            </div>
            <h4 style={{ marginTop: "1rem" }}>Features by level</h4>
            <p>
              <small>
                Feature names granted at each level (comma-separated). Martial: key:value pairs — see the class form
                for the full key list.
              </small>
            </p>
            {levelRows.map((row, i) => (
              <div key={i} style={{ display: "flex", gap: "0.4rem", marginBottom: "0.3rem", alignItems: "center", flexWrap: "wrap" }}>
                <input
                  type="number"
                  min={1}
                  max={20}
                  placeholder="Lvl"
                  value={row.level}
                  onChange={(e) => setLevelRows((prev) => prev.map((r, j) => (j === i ? { ...r, level: e.target.value } : r)))}
                  style={{ width: "3rem" }}
                  title="Level"
                />
                <input
                  placeholder="Features (comma-separated)"
                  value={row.featuresText}
                  onChange={(e) => setLevelRows((prev) => prev.map((r, j) => (j === i ? { ...r, featuresText: e.target.value } : r)))}
                  style={{ flex: 1, minWidth: "12rem" }}
                />
                <input
                  placeholder="Martial e.g. sneakAttack:1d6"
                  value={row.martialText}
                  onChange={(e) => setLevelRows((prev) => prev.map((r, j) => (j === i ? { ...r, martialText: e.target.value } : r)))}
                  style={{ flex: 1, minWidth: "12rem" }}
                  title="Martial features"
                />
                <button type="button" onClick={() => setLevelRows((prev) => prev.filter((_, j) => j !== i))}>
                  Remove
                </button>
              </div>
            ))}
            <button
              type="button"
              onClick={() => {
                const nextLevel = levelRows.length > 0 ? Math.max(...levelRows.map((r) => Number(r.level) || 0)) + 1 : 1;
                setLevelRows((prev) => [...prev, emptyLevelRow(Math.min(20, nextLevel))]);
              }}
            >
              Add level
            </button>

            <h4 style={{ marginTop: "1.2rem" }}>Features with rules text</h4>
            <p style={{ margin: "0 0 0.4rem", fontSize: "0.85rem", color: "var(--text-muted)" }}>
              Use these instead of the bare names above when a feature needs its actual rules text, a mechanical bonus,
              or a proficiency grant. A name listed both here and above is only added once.
            </p>
            {subclassFeatureRows.map((row, i) => (
              <div key={row.id} style={{ border: "1px solid var(--border-subtle)", borderRadius: 6, padding: "0.5rem", marginTop: "0.5rem" }}>
                <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
                  <label>
                    Lvl{" "}
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={row.level}
                      onChange={(e) =>
                        setSubclassFeatureRows((prev) => prev.map((r, j) => (j === i ? { ...r, level: e.target.value } : r)))
                      }
                      style={{ width: "3rem" }}
                    />
                  </label>
                  <input
                    placeholder="Feature name (e.g. Hexblade's Curse)"
                    value={row.name}
                    onChange={(e) =>
                      setSubclassFeatureRows((prev) => prev.map((r, j) => (j === i ? { ...r, name: e.target.value } : r)))
                    }
                    style={{ flex: 1 }}
                  />
                  <button type="button" onClick={() => setSubclassFeatureRows((prev) => prev.filter((_, j) => j !== i))}>
                    Remove
                  </button>
                </div>
                <textarea
                  placeholder="Rules text"
                  value={row.description}
                  onChange={(e) =>
                    setSubclassFeatureRows((prev) => prev.map((r, j) => (j === i ? { ...r, description: e.target.value } : r)))
                  }
                  rows={3}
                  style={{ width: "100%", marginTop: "0.4rem" }}
                />
                <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap", marginTop: "0.4rem", fontSize: "0.9rem" }}>
                  {DND5E_ABILITIES.map((a) => (
                    <label key={a}>
                      {DND5E_ABILITY_NAMES[a]}{" "}
                      <input
                        type="number"
                        style={{ width: "2.6rem" }}
                        value={row.abilityBonuses[a] ?? ""}
                        onChange={(e) =>
                          setSubclassFeatureRows((prev) =>
                            prev.map((r, j) => (j === i ? { ...r, abilityBonuses: { ...r.abilityBonuses, [a]: e.target.value } } : r)),
                          )
                        }
                      />
                    </label>
                  ))}
                  {(
                    [
                      ["AC", "acBonus"],
                      ["Attack", "attackBonus"],
                      ["Damage", "damageBonus"],
                      ["Spell DC", "spellDCBonus"],
                      ["Spell atk", "spellAttackBonus"],
                      ["Save", "saveBonus"],
                      ["Init", "initiativeBonus"],
                      ["HP/lvl", "hpBonusPerLevel"],
                      ["Speed", "speedBonus"],
                    ] as const
                  ).map(([label, key]) => (
                    <label key={key}>
                      {label}{" "}
                      <input
                        type="number"
                        style={{ width: "2.6rem" }}
                        value={row[key]}
                        onChange={(e) =>
                          setSubclassFeatureRows((prev) => prev.map((r, j) => (j === i ? { ...r, [key]: e.target.value } : r)))
                        }
                      />
                    </label>
                  ))}
                </div>
                <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginTop: "0.4rem" }}>
                  <input
                    placeholder="Armor proficiencies (comma-separated)"
                    value={row.armorText}
                    onChange={(e) =>
                      setSubclassFeatureRows((prev) => prev.map((r, j) => (j === i ? { ...r, armorText: e.target.value } : r)))
                    }
                    style={{ flex: 1, minWidth: "10rem" }}
                  />
                  <input
                    placeholder="Weapon proficiencies"
                    value={row.weaponText}
                    onChange={(e) =>
                      setSubclassFeatureRows((prev) => prev.map((r, j) => (j === i ? { ...r, weaponText: e.target.value } : r)))
                    }
                    style={{ flex: 1, minWidth: "10rem" }}
                  />
                  <input
                    placeholder="Tool proficiencies"
                    value={row.toolText}
                    onChange={(e) =>
                      setSubclassFeatureRows((prev) => prev.map((r, j) => (j === i ? { ...r, toolText: e.target.value } : r)))
                    }
                    style={{ flex: 1, minWidth: "10rem" }}
                  />
                </div>
                {/* Optional per-attack tradeoff (#178) -- was feat-only; effectBonusesSchema
                    carries it for any feat/feature/trait now. */}
                <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap", marginTop: "0.4rem", fontSize: "0.9rem", alignItems: "center" }}>
                  <label title="Sharpshooter/GWM-style optional -N attack for +N damage, chosen per-attack on the sheet. 0/0 = no tradeoff.">
                    Opt. attack penalty{" "}
                    <input
                      type="number"
                      min={0}
                      max={10}
                      style={{ width: "2.6rem" }}
                      value={row.optAttackPenalty}
                      onChange={(e) =>
                        setSubclassFeatureRows((prev) => prev.map((r, j) => (j === i ? { ...r, optAttackPenalty: e.target.value } : r)))
                      }
                    />
                  </label>
                  <label>
                    Opt. damage bonus{" "}
                    <input
                      type="number"
                      min={0}
                      max={20}
                      style={{ width: "2.6rem" }}
                      value={row.optDamageBonus}
                      onChange={(e) =>
                        setSubclassFeatureRows((prev) => prev.map((r, j) => (j === i ? { ...r, optDamageBonus: e.target.value } : r)))
                      }
                    />
                  </label>
                  <label title="Adds this ability's modifier to damage on every hit (Agonizing Blast-style)">
                    Damage ability{" "}
                    <select
                      value={row.damageAbilityBonus}
                      onChange={(e) =>
                        setSubclassFeatureRows((prev) =>
                          prev.map((r, j) => (j === i ? { ...r, damageAbilityBonus: e.target.value as Dnd5eAbility | "" } : r)),
                        )
                      }
                    >
                      <option value="">None</option>
                      {DND5E_ABILITIES.map((a) => (
                        <option key={a} value={a}>
                          {DND5E_ABILITY_NAMES[a]}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap", marginTop: "0.4rem", fontSize: "0.85rem", alignItems: "center" }}>
                  <span>Save proficiencies:</span>
                  {DND5E_ABILITIES.map((a) => (
                    <label key={a}>
                      <input
                        type="checkbox"
                        checked={row.savingThrowProficiencies.includes(a)}
                        onChange={(e) =>
                          setSubclassFeatureRows((prev) =>
                            prev.map((r, j) =>
                              j === i
                                ? {
                                    ...r,
                                    savingThrowProficiencies: e.target.checked
                                      ? [...r.savingThrowProficiencies, a]
                                      : r.savingThrowProficiencies.filter((x) => x !== a),
                                  }
                                : r,
                            ),
                          )
                        }
                      />{" "}
                      {a.toUpperCase()}
                    </label>
                  ))}
                </div>
                <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap", marginTop: "0.4rem", fontSize: "0.85rem", alignItems: "center" }}>
                  <label title="Formula-based AC (e.g. a Bladesong-style INT-to-AC feature). Only applies with no body armor equipped. Blank = none.">
                    Natural armor base{" "}
                    <input
                      type="number"
                      min={0}
                      max={30}
                      placeholder="none"
                      value={row.naturalArmorBase}
                      onChange={(e) =>
                        setSubclassFeatureRows((prev) => prev.map((r, j) => (j === i ? { ...r, naturalArmorBase: e.target.value } : r)))
                      }
                      style={{ width: "4rem" }}
                    />
                  </label>
                  <label title="A second ability added on top of Dex, if any. Leave blank for base + Dex only.">
                    + ability{" "}
                    <select
                      value={row.naturalArmorAbility}
                      onChange={(e) =>
                        setSubclassFeatureRows((prev) =>
                          prev.map((r, j) => (j === i ? { ...r, naturalArmorAbility: e.target.value as Dnd5eAbility | "" } : r)),
                        )
                      }
                    >
                      <option value="">(none)</option>
                      {DND5E_ABILITIES.map((a) => (
                        <option key={a} value={a}>
                          {DND5E_ABILITY_NAMES[a]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label title="Bladesong-style: still applies in light armor, but blocked by a shield. Off (the default) is real Natural Armor's rule instead -- blocked by any armor, doesn't care about a shield.">
                    <input
                      type="checkbox"
                      checked={row.naturalArmorAllowsLightArmor}
                      onChange={(e) =>
                        setSubclassFeatureRows((prev) =>
                          prev.map((r, j) => (j === i ? { ...r, naturalArmorAllowsLightArmor: e.target.checked } : r)),
                        )
                      }
                    />{" "}
                    Also works in light armor
                  </label>
                  <label title="Darkvision range in feet, if this feature grants it (e.g. Twilight Domain's Eyes of Night).">
                    Darkvision (ft){" "}
                    <input
                      type="number"
                      min={0}
                      max={300}
                      style={{ width: "3.5rem" }}
                      value={row.darkvisionFeet}
                      onChange={(e) =>
                        setSubclassFeatureRows((prev) => prev.map((r, j) => (j === i ? { ...r, darkvisionFeet: e.target.value } : r)))
                      }
                    />
                  </label>
                </div>
                <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap", marginTop: "0.4rem", fontSize: "0.85rem", alignItems: "center" }}>
                  <label title="Unlocks the sheet's companion panel (e.g. a Beast Master's companion, an Echo Knight's Echo) -- the player picks the specific creature on the sheet.">
                    <input
                      type="checkbox"
                      checked={row.grantsCompanion}
                      onChange={(e) =>
                        setSubclassFeatureRows((prev) => prev.map((r, j) => (j === i ? { ...r, grantsCompanion: e.target.checked } : r)))
                      }
                    />{" "}
                    Grants a companion creature
                  </label>
                  {row.grantsCompanion && (
                    <>
                      <label title="'Monster' picks any SRD/homebrew creature (Beast Master). 'Echo' is Echo Knight's Echo, which isn't a monster at all -- fixed 1 HP, AC 13 + proficiency bonus, attacks that mirror your own weapon attacks.">
                        Kind{" "}
                        <select
                          value={row.companionKind}
                          onChange={(e) =>
                            setSubclassFeatureRows((prev) =>
                              prev.map((r, j) => (j === i ? { ...r, companionKind: e.target.value as "monster" | "echo" } : r)),
                            )
                          }
                        >
                          <option value="monster">Monster (e.g. Beast Master)</option>
                          <option value="echo">Echo (Echo Knight)</option>
                        </select>
                      </label>
                      {row.companionKind === "monster" && (
                        <label title="Caps the companion picker to this CR or lower (Beast Master's real restriction is CR 1/4). Blank = unrestricted.">
                          Max CR{" "}
                          <input
                            type="number"
                            min={0}
                            max={30}
                            step={0.125}
                            placeholder="none"
                            style={{ width: "4rem" }}
                            value={row.companionMaxCR}
                            onChange={(e) =>
                              setSubclassFeatureRows((prev) => prev.map((r, j) => (j === i ? { ...r, companionMaxCR: e.target.value } : r)))
                            }
                          />
                        </label>
                      )}
                    </>
                  )}
                </div>
                <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap", marginTop: "0.4rem", fontSize: "0.85rem" }}>
                  {DND5E_SKILLS.map((s) => (
                    <label key={s.id}>
                      <input
                        type="checkbox"
                        checked={row.skillProficiencies.includes(s.id)}
                        onChange={(e) =>
                          setSubclassFeatureRows((prev) =>
                            prev.map((r, j) =>
                              j === i
                                ? {
                                    ...r,
                                    skillProficiencies: e.target.checked
                                      ? [...r.skillProficiencies, s.id]
                                      : r.skillProficiencies.filter((id) => id !== s.id),
                                  }
                                : r,
                            ),
                          )
                        }
                      />{" "}
                      {s.name}
                    </label>
                  ))}
                </div>
              </div>
            ))}
            <button
              type="button"
              onClick={() => setSubclassFeatureRows((prev) => [...prev, emptySubclassFeatureRow(1)])}
              style={{ marginTop: "0.4rem" }}
            >
              Add feature
            </button>

            <h4 style={{ marginTop: "1.2rem" }}>Spell list</h4>
            <p style={{ margin: "0 0 0.4rem", fontSize: "0.85rem", color: "var(--text-muted)" }}>
              <strong>Added to list</strong> makes the spell selectable for this character (a Warlock expanded spell
              list — options, not handouts). <strong>Granted</strong> puts it straight on the sheet at that level.
            </p>
            <datalist id="srd-spells-list-subclass">
              {spellNameOptions.map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
            {subclassSpellRows.map((row, i) => {
              // A name that matches neither the SRD nor any visible custom spell will silently do
              // nothing on the sheet -- several PHB spells on published expanded lists (Wrathful
              // Smite, Elemental Weapon, Staggering Smite, Banishing Smite...) aren't in SRD 5.1.
              const typed = row.name.trim().toLowerCase();
              const unresolved = typed !== "" && !knownSpellNames.has(typed);
              return (
              <div key={row.id} style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap", marginTop: "0.4rem" }}>
                <label>
                  Lvl{" "}
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={row.level}
                    onChange={(e) => setSubclassSpellRows((prev) => prev.map((r, j) => (j === i ? { ...r, level: e.target.value } : r)))}
                    style={{ width: "3rem" }}
                  />
                </label>
                <input
                  placeholder="Spell name (matches an SRD spell if spelled exactly)"
                  list="srd-spells-list-subclass"
                  value={row.name}
                  onChange={(e) => setSubclassSpellRows((prev) => prev.map((r, j) => (j === i ? { ...r, name: e.target.value } : r)))}
                  style={{ flex: 1, minWidth: "12rem", borderColor: unresolved ? "var(--danger)" : undefined }}
                />
                <select
                  value={row.mode}
                  onChange={(e) =>
                    setSubclassSpellRows((prev) =>
                      prev.map((r, j) => (j === i ? { ...r, mode: e.target.value as SubclassSpellRow["mode"] } : r)),
                    )
                  }
                >
                  <option value="list">Added to list</option>
                  <option value="granted">Granted</option>
                </select>
                <label>
                  <input
                    type="checkbox"
                    checked={row.atWill}
                    onChange={(e) => setSubclassSpellRows((prev) => prev.map((r, j) => (j === i ? { ...r, atWill: e.target.checked } : r)))}
                  />{" "}
                  At will
                </label>
                <button type="button" onClick={() => setSubclassSpellRows((prev) => prev.filter((_, j) => j !== i))}>
                  Remove
                </button>
                {unresolved && (
                  <div style={{ flexBasis: "100%", color: "var(--danger)", fontSize: "0.85rem" }}>
                    No SRD or custom spell named “{row.name.trim()}” — this row won’t do anything. Several PHB spells
                    aren’t in the SRD; create it under Type → Spell first, then it will resolve by name.
                  </div>
                )}
              </div>
              );
            })}
            <button
              type="button"
              onClick={() => setSubclassSpellRows((prev) => [...prev, emptySubclassSpellRow(1)])}
              style={{ marginTop: "0.4rem" }}
            >
              Add spell
            </button>

            <h4 style={{ marginTop: "1.2rem" }}>Limited-use resources</h4>
            <p style={{ margin: "0 0 0.4rem", fontSize: "0.85rem", color: "var(--text-muted)" }}>
              Gets a spend/reset counter on the sheet that clears on the matching rest, alongside Rage and Ki.
            </p>
            {subclassResourceRows.map((row, i) => (
              <div key={row.id} style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap", marginTop: "0.4rem" }}>
                <label>
                  Lvl{" "}
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={row.level}
                    onChange={(e) => setSubclassResourceRows((prev) => prev.map((r, j) => (j === i ? { ...r, level: e.target.value } : r)))}
                    style={{ width: "3rem" }}
                  />
                </label>
                <input
                  placeholder="Resource name (e.g. Hexblade's Curse)"
                  value={row.name}
                  onChange={(e) => setSubclassResourceRows((prev) => prev.map((r, j) => (j === i ? { ...r, name: e.target.value } : r)))}
                  style={{ flex: 1, minWidth: "10rem" }}
                />
                <select
                  value={row.usesFormula}
                  onChange={(e) =>
                    setSubclassResourceRows((prev) =>
                      prev.map((r, j) => (j === i ? { ...r, usesFormula: e.target.value as ResourceRow["usesFormula"] } : r)),
                    )
                  }
                  title="How many uses this resource has per rest"
                >
                  <option value="fixed">Fixed uses</option>
                  <option value="proficiencyBonus">= Proficiency bonus</option>
                  <option value="abilityModifier">= Ability modifier</option>
                </select>
                {row.usesFormula === "fixed" && (
                  <label>
                    Uses{" "}
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={row.uses}
                      onChange={(e) => setSubclassResourceRows((prev) => prev.map((r, j) => (j === i ? { ...r, uses: e.target.value } : r)))}
                      style={{ width: "3rem" }}
                    />
                  </label>
                )}
                {row.usesFormula === "abilityModifier" && (
                  <select
                    value={row.usesAbility}
                    onChange={(e) =>
                      setSubclassResourceRows((prev) => prev.map((r, j) => (j === i ? { ...r, usesAbility: e.target.value as Dnd5eAbility } : r)))
                    }
                  >
                    {DND5E_ABILITIES.map((a) => (
                      <option key={a} value={a}>
                        {DND5E_ABILITY_NAMES[a]} (min 1)
                      </option>
                    ))}
                  </select>
                )}
                <select
                  value={row.recharge}
                  onChange={(e) =>
                    setSubclassResourceRows((prev) =>
                      prev.map((r, j) => (j === i ? { ...r, recharge: e.target.value as ResourceRow["recharge"] } : r)),
                    )
                  }
                >
                  <option value="short">Per short rest</option>
                  <option value="long">Per long rest</option>
                </select>
                <input
                  placeholder="Note (optional)"
                  value={row.note}
                  onChange={(e) => setSubclassResourceRows((prev) => prev.map((r, j) => (j === i ? { ...r, note: e.target.value } : r)))}
                  style={{ flex: 1, minWidth: "8rem" }}
                />
                <input
                  placeholder="Spends from (optional, e.g. Ki Points)"
                  title="Draws from another pool instead of getting its own counter -- e.g. Way of Mercy spending Ki Points. Must match that pool's name exactly."
                  value={row.spendsFrom}
                  onChange={(e) => setSubclassResourceRows((prev) => prev.map((r, j) => (j === i ? { ...r, spendsFrom: e.target.value } : r)))}
                  style={{ flex: 1, minWidth: "9rem" }}
                />
                <input
                  placeholder="Options (comma-separated, optional)"
                  title="Named choices sharing this one counter, e.g. Turn Undead, Radiance of the Dawn"
                  value={row.optionsText}
                  onChange={(e) => setSubclassResourceRows((prev) => prev.map((r, j) => (j === i ? { ...r, optionsText: e.target.value } : r)))}
                  style={{ flex: 1, minWidth: "9rem" }}
                />
                <button type="button" onClick={() => setSubclassResourceRows((prev) => prev.filter((_, j) => j !== i))}>
                  Remove
                </button>
              </div>
            ))}
            <button
              type="button"
              onClick={() => setSubclassResourceRows((prev) => [...prev, emptyResourceRow("subclass")])}
              style={{ marginTop: "0.4rem" }}
            >
              Add resource
            </button>
          </>
        ) : type === "feat" ? (
          <>
            <div style={{ marginTop: "0.5rem" }}>
              <label style={{ display: "block" }}>
                Description (optional)
                <br />
                <input value={featDescription} onChange={(e) => setFeatDescription(e.target.value)} style={{ width: "100%" }} />
              </label>
            </div>
            <h4>Ability score bonuses (feat)</h4>
            <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap" }}>
              {DND5E_ABILITIES.map((a) => (
                <label key={a}>
                  {DND5E_ABILITY_NAMES[a]}{" "}
                  <input
                    type="number"
                    style={{ width: "3rem" }}
                    value={abilityBonuses[a] ?? ""}
                    onChange={(e) => setAbilityBonuses((prev) => ({ ...prev, [a]: e.target.value }))}
                  />
                </label>
              ))}
            </div>
            <h4>Other bonuses</h4>
            <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap" }}>
              <label>
                AC <input type="number" style={{ width: "3rem" }} value={featAc} onChange={(e) => setFeatAc(e.target.value)} />
              </label>
              <label>
                Attack <input type="number" style={{ width: "3rem" }} value={featAtk} onChange={(e) => setFeatAtk(e.target.value)} />
              </label>
              <label>
                Damage <input type="number" style={{ width: "3rem" }} value={featDmg} onChange={(e) => setFeatDmg(e.target.value)} />
              </label>
              <label>
                Spell DC <input type="number" style={{ width: "3rem" }} value={featDC} onChange={(e) => setFeatDC(e.target.value)} />
              </label>
              <label>
                Spell attack <input type="number" style={{ width: "3rem" }} value={featSpellAtk} onChange={(e) => setFeatSpellAtk(e.target.value)} />
              </label>
              <label>
                Save <input type="number" style={{ width: "3rem" }} value={featSaveBonus} onChange={(e) => setFeatSaveBonus(e.target.value)} />
              </label>{" "}
              <label title="Flat bonus to initiative only -- e.g. Alert's +5. Use an ability bonus instead if it should move every Dexterity check.">
                Init <input type="number" style={{ width: "3rem" }} value={featInitiativeBonus} onChange={(e) => setFeatInitiativeBonus(e.target.value)} />
              </label>
              <label title="Extra max HP per character level -- e.g. Tough's +2/level. Multiplied by level automatically.">
                HP/lvl{" "}
                <input type="number" style={{ width: "3rem" }} value={featHpBonusPerLevel} onChange={(e) => setFeatHpBonusPerLevel(e.target.value)} />
              </label>
              <label title="Always-on flat speed bonus -- e.g. Mobile's +10 ft.">
                Speed <input type="number" style={{ width: "3rem" }} value={featSpeedBonus} onChange={(e) => setFeatSpeedBonus(e.target.value)} />
              </label>
              <label title="Darkvision range in feet, if this feat grants it.">
                Darkvision (ft){" "}
                <input type="number" style={{ width: "3.5rem" }} value={featDarkvisionFeet} onChange={(e) => setFeatDarkvisionFeet(e.target.value)} />
              </label>
            </div>
            <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap", marginTop: "0.4rem", fontSize: "0.85rem", alignItems: "center" }}>
              <span>Save proficiencies:</span>
              {DND5E_ABILITIES.map((a) => (
                <label key={a}>
                  <input
                    type="checkbox"
                    checked={featSavingThrowProficiencies.includes(a)}
                    onChange={(e) =>
                      setFeatSavingThrowProficiencies((prev) => (e.target.checked ? [...prev, a] : prev.filter((x) => x !== a)))
                    }
                  />{" "}
                  {a.toUpperCase()}
                </label>
              ))}
            </div>

            <h4>Optional attack tradeoff (Sharpshooter/GWM-style, optional)</h4>
            <p style={{ margin: "0 0 0.4rem", fontSize: "0.85rem", color: "var(--text-muted)" }}>
              A checkbox on each attack the player chooses per-roll, not an always-on bonus. Leave both at 0 for a
              feat with no such tradeoff.
            </p>
            <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap", alignItems: "center" }}>
              <label>
                Attack penalty{" "}
                <input
                  type="number"
                  min={0}
                  max={10}
                  style={{ width: "3rem" }}
                  value={featOptAttackPenalty}
                  onChange={(e) => setFeatOptAttackPenalty(e.target.value)}
                />
              </label>
              <label>
                Damage bonus{" "}
                <input
                  type="number"
                  min={0}
                  max={20}
                  style={{ width: "3rem" }}
                  value={featOptDamageBonus}
                  onChange={(e) => setFeatOptDamageBonus(e.target.value)}
                />
              </label>
              <label>
                Adds ability modifier to damage (Agonizing Blast-style){" "}
                <select value={featDamageAbilityBonus} onChange={(e) => setFeatDamageAbilityBonus(e.target.value as Dnd5eAbility | "")}>
                  <option value="">None</option>
                  {DND5E_ABILITIES.map((a) => (
                    <option key={a} value={a}>
                      {DND5E_ABILITY_NAMES[a]}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <h4>Prerequisites (shown as a hint, not enforced)</h4>
            <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap" }}>
              {DND5E_ABILITIES.map((a) => (
                <label key={a}>
                  {DND5E_ABILITY_NAMES[a]} min{" "}
                  <input
                    type="number"
                    style={{ width: "3rem" }}
                    value={featPrereqAbility[a] ?? ""}
                    onChange={(e) => setFeatPrereqAbility((prev) => ({ ...prev, [a]: e.target.value }))}
                  />
                </label>
              ))}
              <label>
                Level{" "}
                <input
                  type="number"
                  style={{ width: "3rem" }}
                  value={featPrereqLevel}
                  onChange={(e) => setFeatPrereqLevel(e.target.value)}
                />
              </label>
            </div>
            <label style={{ display: "block", marginTop: "0.4rem" }}>
              Other prerequisite text (e.g. "Proficiency with heavy armor")
              <br />
              <input
                value={featPrereqText}
                onChange={(e) => setFeatPrereqText(e.target.value)}
                style={{ width: "100%" }}
              />
            </label>

            <h4>Skill proficiencies granted</h4>
            <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap", fontSize: "0.9rem" }}>
              {DND5E_SKILLS.map((s) => (
                <label key={s.id}>
                  <input
                    type="checkbox"
                    checked={featSkillProficiencies.includes(s.id)}
                    onChange={(e) =>
                      setFeatSkillProficiencies((prev) =>
                        e.target.checked ? [...prev, s.id] : prev.filter((id) => id !== s.id),
                      )
                    }
                  />{" "}
                  {s.name}
                </label>
              ))}
            </div>

            <h4 style={{ marginTop: "1rem" }}>Spells granted</h4>
            <datalist id="srd-spells-list-feat">
              {spellNameOptions.map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
            {featGrantedSpells.map((row, i) => (
              <div key={i} style={{ display: "flex", gap: "0.5rem", alignItems: "center", marginTop: "0.4rem" }}>
                <input
                  placeholder="Spell name (matches an SRD spell if spelled exactly)"
                  list="srd-spells-list-feat"
                  value={row.name}
                  onChange={(e) =>
                    setFeatGrantedSpells((prev) => prev.map((r, j) => (j === i ? { ...r, name: e.target.value } : r)))
                  }
                  style={{ flex: 1 }}
                />
                <label>
                  Level{" "}
                  <input
                    type="number"
                    min={0}
                    max={9}
                    value={row.level}
                    onChange={(e) =>
                      setFeatGrantedSpells((prev) => prev.map((r, j) => (j === i ? { ...r, level: e.target.value } : r)))
                    }
                    style={{ width: "2.8rem" }}
                  />
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={row.atWill}
                    onChange={(e) =>
                      setFeatGrantedSpells((prev) => prev.map((r, j) => (j === i ? { ...r, atWill: e.target.checked } : r)))
                    }
                  />{" "}
                  At will (no slot)
                </label>
                <button type="button" onClick={() => setFeatGrantedSpells((prev) => prev.filter((_, j) => j !== i))}>
                  Remove
                </button>
              </div>
            ))}
            <button
              type="button"
              onClick={() => setFeatGrantedSpells((prev) => [...prev, emptyFeatGrantedSpellRow()])}
              style={{ marginTop: "0.4rem" }}
            >
              Add granted spell
            </button>

            <h4 style={{ marginTop: "1rem" }}>Spell choices (e.g. Magic Initiate)</h4>
            <p style={{ margin: "0 0 0.4rem", fontSize: "0.85rem", color: "var(--text-muted)" }}>
              A row the player resolves when taking the feat -- e.g. "2 cantrips from a class you choose". Add one row
              per distinct pick (a cantrip row and a separate 1st-level-spell row for Magic Initiate).
            </p>
            {featSpellChoices.map((row, i) => (
              <div key={row.id} style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap", marginTop: "0.4rem" }}>
                <label>
                  Count{" "}
                  <input
                    type="number"
                    min={1}
                    max={6}
                    value={row.count}
                    onChange={(e) => setFeatSpellChoices((prev) => prev.map((r, j) => (j === i ? { ...r, count: e.target.value } : r)))}
                    style={{ width: "2.8rem" }}
                  />
                </label>
                <label>
                  From{" "}
                  <select
                    value={row.kind}
                    onChange={(e) =>
                      setFeatSpellChoices((prev) =>
                        prev.map((r, j) => (j === i ? { ...r, kind: e.target.value as FeatSpellChoiceRow["kind"] } : r)),
                      )
                    }
                  >
                    <option value="class">A class's spell list</option>
                    <option value="list">A specific list</option>
                    <option value="any">Any spell</option>
                  </select>
                </label>
                {row.kind === "class" && (
                  <label>
                    Class{" "}
                    <select
                      value={row.classId}
                      onChange={(e) => setFeatSpellChoices((prev) => prev.map((r, j) => (j === i ? { ...r, classId: e.target.value } : r)))}
                      title="Blank = the player picks a class when they take the feat (real Magic Initiate)"
                    >
                      <option value="">— player chooses —</option>
                      {DND5E_CLASSES.map((c) => (
                        <option key={c.name} value={c.name.toLowerCase()}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {row.kind === "list" && (
                  <input
                    placeholder="Spell ids, comma-separated (e.g. fire-bolt, mage-hand)"
                    value={row.srdIdsText}
                    onChange={(e) => setFeatSpellChoices((prev) => prev.map((r, j) => (j === i ? { ...r, srdIdsText: e.target.value } : r)))}
                    style={{ flex: 1, minWidth: "12rem" }}
                  />
                )}
                <label>
                  Level{" "}
                  <input
                    type="number"
                    min={0}
                    max={9}
                    value={row.maxLevel}
                    onChange={(e) => setFeatSpellChoices((prev) => prev.map((r, j) => (j === i ? { ...r, maxLevel: e.target.value } : r)))}
                    style={{ width: "2.8rem" }}
                  />
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={row.atWill}
                    onChange={(e) => setFeatSpellChoices((prev) => prev.map((r, j) => (j === i ? { ...r, atWill: e.target.checked } : r)))}
                  />{" "}
                  At will (no slot)
                </label>
                <button type="button" onClick={() => setFeatSpellChoices((prev) => prev.filter((_, j) => j !== i))}>
                  Remove
                </button>
              </div>
            ))}
            <button
              type="button"
              onClick={() => setFeatSpellChoices((prev) => [...prev, emptyFeatSpellChoiceRow()])}
              style={{ marginTop: "0.4rem" }}
            >
              Add spell choice
            </button>
          </>
        ) : type === "spell" ? (
          <>
            <div style={{ marginTop: "0.5rem" }}>
              <label style={{ display: "block" }}>
                Description
                <br />
                <textarea
                  value={spellDescription}
                  onChange={(e) => setSpellDescription(e.target.value)}
                  rows={4}
                  style={{ width: "100%" }}
                  placeholder="What the spell does -- shown wherever this spell appears (picker, cast control), never copied onto a sheet entry."
                />
              </label>
            </div>
            <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap", marginTop: "0.5rem" }}>
              <label>
                Level{" "}
                <select value={spellLevel} onChange={(e) => setSpellLevel(e.target.value)}>
                  <option value="0">Cantrip</option>
                  {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                School <input value={spellSchool} onChange={(e) => setSpellSchool(e.target.value)} placeholder="e.g. Evocation" style={{ width: "8rem" }} />
              </label>
              <label>
                Casting time <input value={spellCastingTime} onChange={(e) => setSpellCastingTime(e.target.value)} style={{ width: "8rem" }} />
              </label>
              <label>
                Range <input value={spellRange} onChange={(e) => setSpellRange(e.target.value)} style={{ width: "8rem" }} />
              </label>
              <label>
                Duration <input value={spellDuration} onChange={(e) => setSpellDuration(e.target.value)} style={{ width: "8rem" }} />
              </label>
            </div>
            <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap", marginTop: "0.5rem", alignItems: "center" }}>
              <label>
                <input type="checkbox" checked={spellRequiresAttackRoll} onChange={(e) => setSpellRequiresAttackRoll(e.target.checked)} />{" "}
                Requires spell attack roll
              </label>
              <label>
                <input type="checkbox" checked={spellRitual} onChange={(e) => setSpellRitual(e.target.checked)} /> Ritual
              </label>{" "}
              <label>
                <input type="checkbox" checked={spellConcentration} onChange={(e) => setSpellConcentration(e.target.checked)} /> Concentration
              </label>
              <label>
                Save ability{" "}
                <select value={spellSaveAbility} onChange={(e) => setSpellSaveAbility(e.target.value as Dnd5eAbility | "")}>
                  <option value="">None</option>
                  {DND5E_ABILITIES.map((a) => (
                    <option key={a} value={a}>
                      {DND5E_ABILITY_NAMES[a]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap", marginTop: "0.5rem" }}>
              <label>
                Damage dice <input value={spellDamageDice} onChange={(e) => setSpellDamageDice(e.target.value)} placeholder="e.g. 8d6" style={{ width: "6rem" }} />
              </label>
              <label>
                Damage type <input value={spellDamageType} onChange={(e) => setSpellDamageType(e.target.value)} placeholder="e.g. Fire" style={{ width: "6rem" }} />
              </label>
            </div>
            <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap", marginTop: "0.5rem", alignItems: "center" }}>
              <label>
                <input type="checkbox" checked={spellVerbal} onChange={(e) => setSpellVerbal(e.target.checked)} /> Verbal
              </label>
              <label>
                <input type="checkbox" checked={spellSomatic} onChange={(e) => setSpellSomatic(e.target.checked)} /> Somatic
              </label>
              <label>
                <input type="checkbox" checked={spellMaterial} onChange={(e) => setSpellMaterial(e.target.checked)} /> Material
              </label>
              {spellMaterial && (
                <>
                  <label>
                    <input type="checkbox" checked={spellMaterialConsumed} onChange={(e) => setSpellMaterialConsumed(e.target.checked)} /> Consumed
                  </label>
                  <label>
                    Material cost{" "}
                    <input
                      value={spellMaterialCost}
                      onChange={(e) => setSpellMaterialCost(e.target.value)}
                      placeholder="e.g. a diamond worth 300+ gp"
                      style={{ width: "14rem" }}
                    />
                  </label>
                </>
              )}
            </div>
            <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap", marginTop: "0.5rem", alignItems: "center" }}>
              <label>
                Healing dice{" "}
                <input
                  value={spellHealingDice}
                  onChange={(e) => setSpellHealingDice(e.target.value)}
                  placeholder="e.g. 1d8"
                  style={{ width: "5rem" }}
                  title="Rolled healing, e.g. Cure Wounds' 1d8. Scales by upcast the same way Damage dice does."
                />
              </label>
              <label>
                Healing bonus{" "}
                <input
                  type="number"
                  value={spellHealingBonus}
                  onChange={(e) => setSpellHealingBonus(e.target.value)}
                  style={{ width: "3.5rem" }}
                  title="Flat healing added on top of the dice, or the whole amount for a fixed-value effect (Revivify's 1 HP) with no dice at all."
                />
              </label>
            </div>
            <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap", marginTop: "0.5rem", alignItems: "center" }}>
              <label>
                On a save{" "}
                <select value={spellSaveEffect} onChange={(e) => setSpellSaveEffect(e.target.value as "none" | "half" | "negates")}>
                  <option value="none">(no effect noted)</option>
                  <option value="half">Half damage</option>
                  <option value="negates">Negates entirely</option>
                </select>
              </label>
              <label>
                Condition imposed{" "}
                <input
                  value={spellConditionImposed}
                  onChange={(e) => setSpellConditionImposed(e.target.value)}
                  placeholder="e.g. restrained"
                  style={{ width: "10rem" }}
                />
              </label>
              <label>
                Area of effect{" "}
                <input
                  value={spellAreaOfEffect}
                  onChange={(e) => setSpellAreaOfEffect(e.target.value)}
                  placeholder="e.g. 15-ft cone"
                  style={{ width: "10rem" }}
                  title="A short note, shown alongside the spell -- not simulated."
                />
              </label>
            </div>
            <div style={{ marginTop: "0.5rem" }}>
              <label style={{ display: "block" }}>
                Classes that can cast this (comma-separated, e.g. "wizard, sorcerer")
                <br />
                <input value={spellClasses} onChange={(e) => setSpellClasses(e.target.value)} style={{ width: "100%" }} />
              </label>
            </div>

            <h4 style={{ marginTop: "1rem" }}>Attack/damage/save buff (optional)</h4>
            <p style={{ margin: "0 0 0.4rem", fontSize: "0.85rem", color: "var(--text-muted)" }}>
              Bonus applied to the caster's own later attack or a target's saving throw when this spell is cast —
              e.g. Wrathful Smite's next-hit 1d6 psychic, or Bless's +1d4 to hit and saves. Separate from "Damage
              dice" above, which is damage the spell itself deals on cast (Magic Missile).
            </p>
            <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap", alignItems: "center" }}>
              <label>
                Attack bonus{" "}
                <input
                  type="number"
                  value={spellBuffAttackBonus}
                  onChange={(e) => setSpellBuffAttackBonus(e.target.value)}
                  style={{ width: "3rem" }}
                />
              </label>
              <label>
                Attack dice{" "}
                <input
                  value={spellBuffAttackDice}
                  onChange={(e) => setSpellBuffAttackDice(e.target.value)}
                  placeholder="e.g. 1d4"
                  style={{ width: "5rem" }}
                />
              </label>
              <label>
                Damage bonus{" "}
                <input
                  type="number"
                  value={spellBuffDamageBonus}
                  onChange={(e) => setSpellBuffDamageBonus(e.target.value)}
                  style={{ width: "3rem" }}
                />
              </label>
              <label>
                Damage dice{" "}
                <input
                  value={spellBuffDamageDice}
                  onChange={(e) => setSpellBuffDamageDice(e.target.value)}
                  placeholder="e.g. 1d6"
                  style={{ width: "5rem" }}
                />
              </label>
              <label>
                Damage type{" "}
                <input
                  value={spellBuffDamageType}
                  onChange={(e) => setSpellBuffDamageType(e.target.value)}
                  placeholder="e.g. psychic"
                  style={{ width: "6rem" }}
                />
              </label>
              <label>
                Save dice{" "}
                <input
                  value={spellBuffSaveDice}
                  onChange={(e) => setSpellBuffSaveDice(e.target.value)}
                  placeholder="e.g. 1d4"
                  style={{ width: "5rem" }}
                />
              </label>
              <label>
                AC bonus{" "}
                <input
                  type="number"
                  value={spellBuffAcBonus}
                  onChange={(e) => setSpellBuffAcBonus(e.target.value)}
                  style={{ width: "3rem" }}
                  title="AC while the buff is up, e.g. the Shield spell's +5"
                />
              </label>
              <label>
                Speed +ft{" "}
                <input
                  type="number"
                  value={spellBuffSpeedBonus}
                  onChange={(e) => setSpellBuffSpeedBonus(e.target.value)}
                  style={{ width: "3.5rem" }}
                  title="Flat speed change in feet, e.g. Longstrider's +10"
                />
              </label>
              <label>
                Speed x{" "}
                <input
                  type="number"
                  step="0.5"
                  value={spellBuffSpeedMultiplier}
                  onChange={(e) => setSpellBuffSpeedMultiplier(e.target.value)}
                  style={{ width: "3.5rem" }}
                  title="Speed multiplier, e.g. 2 for Boots of Speed. Applied after the flat bonus."
                />
              </label>
              <label>
                Damage type options{" "}
                <input
                  value={spellBuffDamageTypeOptionsText}
                  onChange={(e) => setSpellBuffDamageTypeOptionsText(e.target.value)}
                  placeholder="e.g. radiant, necrotic"
                  style={{ width: "10rem" }}
                  title="Comma-separated. When set, the caster picks one of these damage types when casting instead of a single fixed Damage type."
                />
              </label>
              <label>
                Fly speed{" "}
                <input
                  type="number"
                  min={0}
                  max={200}
                  value={spellBuffFlySpeed}
                  onChange={(e) => setSpellBuffFlySpeed(e.target.value)}
                  style={{ width: "3.5rem" }}
                  title="Grants a flying speed of this many feet while active, e.g. the Fly spell. 0 = grants nothing."
                />
              </label>
              <label>
                Applies{" "}
                <select value={spellBuffConsumption} onChange={(e) => setSpellBuffConsumption(e.target.value as "per-hit" | "once")}>
                  <option value="per-hit">Every hit, until it ends</option>
                  <option value="once">Next hit only</option>
                </select>
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={spellBuffAppliesToSpellAttacks}
                  onChange={(e) => setSpellBuffAppliesToSpellAttacks(e.target.checked)}
                />{" "}
                Applies to spell attacks too (not just weapon attacks) — e.g. Hex
              </label>
            </div>

            <h4 style={{ marginTop: "1rem" }}>At higher levels (optional)</h4>
            <p style={{ margin: "0 0 0.4rem", fontSize: "0.85rem", color: "var(--text-muted)" }}>
              How the spell scales when cast with a higher-level slot. <strong>Dice per level</strong> is added to the
              damage roll once per slot level above this spell's own level (Fireball would be <code>1d6</code>) — it
              needs "Damage dice" above to attach to. Use the <strong>note</strong> for upcasts that aren't extra dice
              on one roll: more targets, longer duration, or scaling per <em>two</em> levels.
            </p>
            <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap", alignItems: "center" }}>
              <label>
                Dice per level{" "}
                <input
                  value={spellScalingDicePerLevel}
                  onChange={(e) => setSpellScalingDicePerLevel(e.target.value)}
                  placeholder="e.g. 1d6"
                  style={{ width: "5rem" }}
                />
              </label>
              <label style={{ flex: 1, minWidth: "16rem" }}>
                Note{" "}
                <input
                  value={spellScalingNote}
                  onChange={(e) => setSpellScalingNote(e.target.value)}
                  placeholder="e.g. Targets one additional creature for each slot level above 2nd."
                  style={{ width: "100%" }}
                />
              </label>
            </div>
          </>
        ) : type === "item" ? (
          <>
            <div style={{ marginTop: "0.5rem" }}>
              <label style={{ display: "block" }}>
                Description
                <br />
                <textarea
                  value={itemDescription}
                  onChange={(e) => setItemDescription(e.target.value)}
                  rows={4}
                  style={{ width: "100%" }}
                  placeholder="What the item does -- reference text shown next to it on the sheet, separate from the mechanical Notes field a player edits."
                />
              </label>
            </div>
            <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap", marginTop: "0.5rem" }}>
              <label>
                Kind{" "}
                <select value={itemKind} onChange={(e) => setItemKind(e.target.value as typeof itemKind)}>
                  <option value="weapon">Weapon</option>
                  <option value="armor">Armor</option>
                  <option value="gear">Gear</option>
                  <option value="magic">Magic item</option>
                </select>
              </label>
              <label>
                Weight (lb) <input type="number" style={{ width: "4rem" }} value={itemWeight} onChange={(e) => setItemWeight(e.target.value)} />
              </label>
              <label>
                Value (gp) <input type="number" style={{ width: "4rem" }} value={itemValue} onChange={(e) => setItemValue(e.target.value)} />
              </label>
              <label>
                Category <input value={itemCategory} onChange={(e) => setItemCategory(e.target.value)} placeholder="e.g. Martial" style={{ width: "8rem" }} />
              </label>
            </div>

            {itemKind === "weapon" && (
              <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap", marginTop: "0.5rem" }}>
                <label>
                  Damage dice <input value={itemDamageDice} onChange={(e) => setItemDamageDice(e.target.value)} placeholder="e.g. 1d8" style={{ width: "6rem" }} />
                </label>
                <label>
                  Damage type <input value={itemDamageType} onChange={(e) => setItemDamageType(e.target.value)} placeholder="e.g. Slashing" style={{ width: "6rem" }} />
                </label>
                <label style={{ flex: 1, minWidth: "12rem" }}>
                  Properties (comma-separated)
                  <input value={itemProperties} onChange={(e) => setItemProperties(e.target.value)} style={{ width: "100%" }} />
                </label>
                <label>
                  Magic bonus{" "}
                  <input
                    type="number"
                    min={-5}
                    max={5}
                    style={{ width: "3rem" }}
                    value={itemMagicBonus}
                    onChange={(e) => setItemMagicBonus(e.target.value)}
                    title="A +1/+2/+3 weapon's flat bonus, applied equally to attack and damage rolls"
                  />
                </label>
              </div>
            )}

            {itemKind === "armor" && (
              <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap", marginTop: "0.5rem", alignItems: "center" }}>
                <label>
                  Category{" "}
                  <select
                    value={itemArmorCategory}
                    onChange={(e) => setItemArmorCategory(e.target.value as typeof itemArmorCategory)}
                  >
                    <option value="light">Light armor</option>
                    <option value="medium">Medium armor</option>
                    <option value="heavy">Heavy armor</option>
                    <option value="shield">Shield</option>
                  </select>
                </label>
                <label>
                  Base AC <input type="number" style={{ width: "3rem" }} value={itemBaseAC} onChange={(e) => setItemBaseAC(e.target.value)} />
                </label>
                <label>
                  <input type="checkbox" checked={itemDexBonus} onChange={(e) => setItemDexBonus(e.target.checked)} /> Adds Dex bonus
                </label>
                {itemDexBonus && (
                  <label>
                    Max Dex bonus (blank = unlimited){" "}
                    <input
                      type="number"
                      style={{ width: "3rem" }}
                      value={itemMaxDexBonus}
                      onChange={(e) => setItemMaxDexBonus(e.target.value)}
                    />
                  </label>
                )}
                <label>
                  <input
                    type="checkbox"
                    checked={itemStealthDisadvantage}
                    onChange={(e) => setItemStealthDisadvantage(e.target.checked)}
                  />{" "}
                  Stealth disadvantage
                </label>
              </div>
            )}

            {itemKind === "magic" && (
              <div style={{ marginTop: "0.5rem" }}>
                <label>
                  Rarity <input value={itemRarity} onChange={(e) => setItemRarity(e.target.value)} placeholder="e.g. Rare" style={{ width: "8rem" }} />
                </label>
              </div>
            )}

            <h4 style={{ marginTop: "1rem" }}>Effect bonuses (applied when this item is picked)</h4>
            <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap" }}>
              {DND5E_ABILITIES.map((a) => (
                <label key={a}>
                  {DND5E_ABILITY_NAMES[a]}{" "}
                  <input
                    type="number"
                    style={{ width: "3rem" }}
                    value={abilityBonuses[a] ?? ""}
                    onChange={(e) => setAbilityBonuses((prev) => ({ ...prev, [a]: e.target.value }))}
                  />
                </label>
              ))}
              <label>
                AC <input type="number" style={{ width: "3rem" }} value={itemAcBonus} onChange={(e) => setItemAcBonus(e.target.value)} />
              </label>
              <label>
                Save <input type="number" style={{ width: "3rem" }} value={itemSaveBonus} onChange={(e) => setItemSaveBonus(e.target.value)} />
              </label>
            </div>
            <h4 style={{ marginTop: "0.75rem" }}>Set ability score to (while equipped)</h4>
            <p style={{ margin: "0 0 0.4rem", fontSize: "0.85rem", color: "var(--text-muted)" }}>
              Sets the score outright instead of adding to it -- Amulet of Health's "your
              Constitution is 19 while worn; no effect if already 19+." Blank = doesn't set that
              ability. Applied on top of the flat bonuses above, never lowers a higher score.
            </p>
            <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap" }}>
              {DND5E_ABILITIES.map((a) => (
                <label key={a}>
                  {DND5E_ABILITY_NAMES[a]}{" "}
                  <input
                    type="number"
                    min={1}
                    max={30}
                    placeholder="none"
                    style={{ width: "3.5rem" }}
                    value={itemAbilityScoreSetTo[a] ?? ""}
                    onChange={(e) => setItemAbilityScoreSetTo((prev) => ({ ...prev, [a]: e.target.value }))}
                  />
                </label>
              ))}
              <label>
                <input
                  type="checkbox"
                  checked={itemRequiresAttunement}
                  onChange={(e) => setItemRequiresAttunement(e.target.checked)}
                />{" "}
                Requires attunement
              </label>
            </div>
            <label style={{ display: "block", marginTop: "0.5rem" }}>
              Grants resistances while equipped (comma-separated, e.g. fire)
              <input value={itemGrantedResistancesText} onChange={(e) => setItemGrantedResistancesText(e.target.value)} style={{ width: "100%" }} />
            </label>

            <h4 style={{ marginTop: "1rem" }}>Charges (optional)</h4>
            <p style={{ margin: "0 0 0.4rem", fontSize: "0.85rem", color: "var(--text-muted)" }}>
              Wand of Magic Missiles-style "N total charges, each use costs M, recharges on a
              rest." Max charges 0 = no charge tracking (the default -- most items).
            </p>
            <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap", alignItems: "center" }}>
              <label>
                Max charges{" "}
                <input
                  type="number"
                  min={0}
                  max={50}
                  value={itemMaxCharges}
                  onChange={(e) => setItemMaxCharges(e.target.value)}
                  style={{ width: "3.5rem" }}
                />
              </label>
              <label>
                Cost per use{" "}
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={itemChargeCost}
                  onChange={(e) => setItemChargeCost(e.target.value)}
                  style={{ width: "3.5rem" }}
                />
              </label>
              <label>
                Recharges on{" "}
                <select value={itemChargeRecharge} onChange={(e) => setItemChargeRecharge(e.target.value as "short" | "long" | "none")}>
                  <option value="short">Short rest</option>
                  <option value="long">Long rest</option>
                  <option value="none">Never (consumed permanently)</option>
                </select>
              </label>
            </div>

            <h4 style={{ marginTop: "1rem" }}>Toggleable effect (optional)</h4>
            <p style={{ margin: "0 0 0.4rem", fontSize: "0.85rem", color: "var(--text-muted)" }}>
              Switched on and off from the sheet (e.g. Flame Tongue's activatable +2d6 fire) rather than always
              active like the bonuses above. Leave blank for an item with no toggle.
            </p>
            <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap", alignItems: "center" }}>
              <label>
                Attack bonus{" "}
                <input
                  type="number"
                  value={itemToggleAttackBonus}
                  onChange={(e) => setItemToggleAttackBonus(e.target.value)}
                  style={{ width: "3rem" }}
                />
              </label>
              <label>
                Attack dice{" "}
                <input
                  value={itemToggleAttackDice}
                  onChange={(e) => setItemToggleAttackDice(e.target.value)}
                  placeholder="e.g. 1d4"
                  style={{ width: "5rem" }}
                />
              </label>
              <label>
                Damage bonus{" "}
                <input
                  type="number"
                  value={itemToggleDamageBonus}
                  onChange={(e) => setItemToggleDamageBonus(e.target.value)}
                  style={{ width: "3rem" }}
                />
              </label>
              <label>
                Damage dice{" "}
                <input
                  value={itemToggleDamageDice}
                  onChange={(e) => setItemToggleDamageDice(e.target.value)}
                  placeholder="e.g. 2d6"
                  style={{ width: "5rem" }}
                />
              </label>
              <label>
                Damage type{" "}
                <input
                  value={itemToggleDamageType}
                  onChange={(e) => setItemToggleDamageType(e.target.value)}
                  placeholder="e.g. fire"
                  style={{ width: "6rem" }}
                />
              </label>
              <label>
                Save dice{" "}
                <input
                  value={itemToggleSaveDice}
                  onChange={(e) => setItemToggleSaveDice(e.target.value)}
                  placeholder="e.g. 1d4"
                  style={{ width: "5rem" }}
                />
              </label>
              <label>
                AC bonus{" "}
                <input
                  type="number"
                  value={itemToggleAcBonus}
                  onChange={(e) => setItemToggleAcBonus(e.target.value)}
                  style={{ width: "3rem" }}
                  title="AC while the toggle is active, e.g. a warding item"
                />
              </label>
              <label>
                Speed +ft{" "}
                <input
                  type="number"
                  value={itemToggleSpeedBonus}
                  onChange={(e) => setItemToggleSpeedBonus(e.target.value)}
                  style={{ width: "3.5rem" }}
                  title="Flat speed change in feet, e.g. Longstrider's +10"
                />
              </label>
              <label>
                Speed x{" "}
                <input
                  type="number"
                  step="0.5"
                  value={itemToggleSpeedMultiplier}
                  onChange={(e) => setItemToggleSpeedMultiplier(e.target.value)}
                  style={{ width: "3.5rem" }}
                  title="Speed multiplier, e.g. 2 for Boots of Speed. Applied after the flat bonus."
                />
              </label>
              <label>
                Damage type options{" "}
                <input
                  value={itemToggleDamageTypeOptionsText}
                  onChange={(e) => setItemToggleDamageTypeOptionsText(e.target.value)}
                  placeholder="e.g. radiant, necrotic"
                  style={{ width: "10rem" }}
                  title="Comma-separated. When set, the wearer picks one of these damage types when activating instead of a single fixed Damage type."
                />
              </label>
              <label>
                Fly speed{" "}
                <input
                  type="number"
                  min={0}
                  max={200}
                  value={itemToggleFlySpeed}
                  onChange={(e) => setItemToggleFlySpeed(e.target.value)}
                  style={{ width: "3.5rem" }}
                  title="Grants a flying speed of this many feet while active, e.g. Broom of Flying. 0 = grants nothing."
                />
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={itemToggleAppliesToSpellAttacks}
                  onChange={(e) => setItemToggleAppliesToSpellAttacks(e.target.checked)}
                />{" "}
                Applies to spell attacks too (not just weapon attacks)
              </label>
            </div>
          </>
        ) : type === "deity" ? (
          <>
            <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap", marginTop: "0.5rem" }}>
              <label>
                Pantheon <input value={deityPantheon} onChange={(e) => setDeityPantheon(e.target.value)} placeholder="e.g. Dwarven" style={{ width: "10rem" }} />
              </label>
              <label>
                Category <input value={deityCategory} onChange={(e) => setDeityCategory(e.target.value)} placeholder="e.g. Greater Deity" style={{ width: "10rem" }} />
              </label>
              <label>
                Alignment <input value={deityAlignment} onChange={(e) => setDeityAlignment(e.target.value)} placeholder="e.g. neutral evil" style={{ width: "10rem" }} />
              </label>
            </div>
            <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap", marginTop: "0.5rem" }}>
              <label>
                Title <input value={deityTitle} onChange={(e) => setDeityTitle(e.target.value)} placeholder="e.g. The Blood Queen" style={{ width: "14rem" }} />
              </label>
              <label>
                Province <input value={deityProvince} onChange={(e) => setDeityProvince(e.target.value)} placeholder="e.g. War, Strategy" style={{ width: "14rem" }} />
              </label>
            </div>
            <div style={{ marginTop: "0.5rem" }}>
              <label>
                Domains (comma-separated)
                <br />
                <input value={deityDomainsText} onChange={(e) => setDeityDomainsText(e.target.value)} placeholder="e.g. War, Tempest" style={{ width: "20rem" }} />
              </label>
            </div>
            <div style={{ marginTop: "0.5rem" }}>
              <label>
                Symbol
                <br />
                <input value={deitySymbol} onChange={(e) => setDeitySymbol(e.target.value)} placeholder="e.g. Jeweled dagger, point down" style={{ width: "100%" }} />
              </label>
            </div>
            <div style={{ marginTop: "0.5rem" }}>
              <label style={{ display: "block" }}>
                Description
                <br />
                <textarea value={deityDescription} onChange={(e) => setDeityDescription(e.target.value)} rows={4} style={{ width: "100%" }} />
              </label>
            </div>
          </>
        ) : type === "language" ? (
          <>
            <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap", marginTop: "0.5rem" }}>
              <label>
                Type{" "}
                <select value={languageType} onChange={(e) => setLanguageType(e.target.value)}>
                  <option value="">—</option>
                  <option value="standard">Standard</option>
                  <option value="exotic">Exotic</option>
                  <option value="secret">Secret</option>
                </select>
              </label>
              <label>
                Script <input value={languageScript} onChange={(e) => setLanguageScript(e.target.value)} placeholder="e.g. Common, Draconic" style={{ width: "10rem" }} />
              </label>
            </div>
            <div style={{ marginTop: "0.5rem" }}>
              <label>
                Typical speakers (comma-separated)
                <br />
                <input value={languageSpeakersText} onChange={(e) => setLanguageSpeakersText(e.target.value)} placeholder="e.g. Humans, dwarves" style={{ width: "100%" }} />
              </label>
            </div>
            <div style={{ marginTop: "0.5rem" }}>
              <label style={{ display: "block" }}>
                Description
                <br />
                <textarea value={languageDescription} onChange={(e) => setLanguageDescription(e.target.value)} rows={3} style={{ width: "100%" }} />
              </label>
            </div>
          </>
        ) : (
          <>
            <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap", marginTop: "0.5rem" }}>
              <label>
                Size <input value={monsterSize} onChange={(e) => setMonsterSize(e.target.value)} style={{ width: "6rem" }} />
              </label>
              <label>
                Type <input value={monsterType} onChange={(e) => setMonsterType(e.target.value)} placeholder="e.g. beast" style={{ width: "6rem" }} />
              </label>
              <label>
                Alignment <input value={monsterAlignment} onChange={(e) => setMonsterAlignment(e.target.value)} style={{ width: "8rem" }} />
              </label>
              <label>
                CR <input type="number" step={0.125} style={{ width: "4rem" }} value={monsterCr} onChange={(e) => setMonsterCr(e.target.value)} />
              </label>
              <label>
                XP <input type="number" style={{ width: "5rem" }} value={monsterXp} onChange={(e) => setMonsterXp(e.target.value)} />
              </label>
            </div>
            <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap", marginTop: "0.5rem" }}>
              <label>
                AC <input type="number" style={{ width: "3rem" }} value={monsterAc} onChange={(e) => setMonsterAc(e.target.value)} />
              </label>
              <label>
                HP <input type="number" style={{ width: "4rem" }} value={monsterHp} onChange={(e) => setMonsterHp(e.target.value)} />
              </label>
              <label>
                Hit dice <input value={monsterHitDice} onChange={(e) => setMonsterHitDice(e.target.value)} placeholder="e.g. 2d8" style={{ width: "6rem" }} />
              </label>
              <label>
                Speed <input value={monsterSpeedText} onChange={(e) => setMonsterSpeedText(e.target.value)} placeholder="walk:30, fly:60" style={{ width: "10rem" }} />
              </label>
              <label>
                Passive Perception{" "}
                <input type="number" style={{ width: "3rem" }} value={monsterPassivePerception} onChange={(e) => setMonsterPassivePerception(e.target.value)} />
              </label>
              <label>
                Darkvision (ft){" "}
                <input type="number" style={{ width: "3.5rem" }} value={monsterDarkvision} onChange={(e) => setMonsterDarkvision(e.target.value)} />
              </label>
              <label>
                Blindsight (ft){" "}
                <input type="number" style={{ width: "3.5rem" }} value={monsterBlindsight} onChange={(e) => setMonsterBlindsight(e.target.value)} />
              </label>
              <label>
                Tremorsense (ft){" "}
                <input type="number" style={{ width: "3.5rem" }} value={monsterTremorsense} onChange={(e) => setMonsterTremorsense(e.target.value)} />
              </label>
              <label>
                Truesight (ft){" "}
                <input type="number" style={{ width: "3.5rem" }} value={monsterTruesight} onChange={(e) => setMonsterTruesight(e.target.value)} />
              </label>
            </div>
            <h4 style={{ marginTop: "1rem" }}>Ability scores</h4>
            <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap" }}>
              <label>
                STR <input type="number" style={{ width: "3.5rem" }} value={monsterStr} onChange={(e) => setMonsterStr(e.target.value)} />
              </label>
              <label>
                DEX <input type="number" style={{ width: "3.5rem" }} value={monsterDex} onChange={(e) => setMonsterDex(e.target.value)} />
              </label>
              <label>
                CON <input type="number" style={{ width: "3.5rem" }} value={monsterCon} onChange={(e) => setMonsterCon(e.target.value)} />
              </label>
              <label>
                INT <input type="number" style={{ width: "3.5rem" }} value={monsterInt} onChange={(e) => setMonsterInt(e.target.value)} />
              </label>
              <label>
                WIS <input type="number" style={{ width: "3.5rem" }} value={monsterWis} onChange={(e) => setMonsterWis(e.target.value)} />
              </label>
              <label>
                CHA <input type="number" style={{ width: "3.5rem" }} value={monsterCha} onChange={(e) => setMonsterCha(e.target.value)} />
              </label>
            </div>
            <div style={{ marginTop: "0.5rem" }}>
              <label style={{ display: "block" }}>
                Languages
                <br />
                <input value={monsterLanguages} onChange={(e) => setMonsterLanguages(e.target.value)} style={{ width: "100%" }} />
              </label>
            </div>
            <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap", marginTop: "0.5rem" }}>
              <label style={{ flex: 1, minWidth: "10rem" }}>
                Vulnerabilities (comma-separated)
                <input value={monsterVulnerabilities} onChange={(e) => setMonsterVulnerabilities(e.target.value)} style={{ width: "100%" }} />
              </label>
              <label style={{ flex: 1, minWidth: "10rem" }}>
                Resistances (comma-separated)
                <input value={monsterResistances} onChange={(e) => setMonsterResistances(e.target.value)} style={{ width: "100%" }} />
              </label>
              <label style={{ flex: 1, minWidth: "10rem" }}>
                Damage immunities (comma-separated)
                <input value={monsterImmunities} onChange={(e) => setMonsterImmunities(e.target.value)} style={{ width: "100%" }} />
              </label>
              <label style={{ flex: 1, minWidth: "10rem" }}>
                Condition immunities (comma-separated)
                <input value={monsterConditionImmunities} onChange={(e) => setMonsterConditionImmunities(e.target.value)} style={{ width: "100%" }} />
              </label>
            </div>
            <h4 style={{ marginTop: "1rem" }}>Skills</h4>
            <p>
              <small>One per line: "Name: +bonus" (e.g. "Perception: +11").</small>
            </p>
            <textarea
              value={monsterSkillsText}
              onChange={(e) => setMonsterSkillsText(e.target.value)}
              rows={2}
              style={{ width: "100%" }}
              placeholder="Perception: +11"
            />
            <h4 style={{ marginTop: "1rem" }}>Special abilities</h4>
            <p>
              <small>One per line: "Name: description".</small>
            </p>
            <textarea
              value={monsterSpecialAbilitiesText}
              onChange={(e) => setMonsterSpecialAbilitiesText(e.target.value)}
              rows={3}
              style={{ width: "100%" }}
            />
            <h4 style={{ marginTop: "1rem" }}>Actions</h4>
            <p>
              <small>
                One per line: "Name | attack bonus | damage dice | damage type | description" -- leave the attack
                bonus/damage fields blank for non-attack actions (e.g. Multiattack).
              </small>
            </p>
            <textarea
              value={monsterActionsText}
              onChange={(e) => setMonsterActionsText(e.target.value)}
              rows={4}
              style={{ width: "100%" }}
              placeholder="Bite | 4 | 2d4+2 | Piercing | Melee Weapon Attack..."
            />
            <h4 style={{ marginTop: "1rem" }}>Legendary actions (optional)</h4>
            <p>
              <small>
                One per line: "Name | cost | attack bonus | damage dice | damage type | description" -- leave cost
                blank for the common 1-action cost; leave the attack fields blank for non-attack options.
              </small>
            </p>
            <textarea
              value={monsterLegendaryActionsText}
              onChange={(e) => setMonsterLegendaryActionsText(e.target.value)}
              rows={3}
              style={{ width: "100%" }}
              placeholder="Detect | | | | | The dragon makes a Wisdom (Perception) check.&#10;Wing Attack (Costs 2 Actions) | 2 | | 2d6+6 | Bludgeoning | ..."
            />
            {monsterLegendaryActionsText.trim() && (
              <label style={{ display: "block", marginTop: "0.4rem" }}>
                Legendary actions per round{" "}
                <input
                  type="number"
                  min={1}
                  max={5}
                  style={{ width: "3rem" }}
                  value={monsterLegendaryActionsPerRound}
                  onChange={(e) => setMonsterLegendaryActionsPerRound(e.target.value)}
                />
              </label>
            )}
          </>
        )}

            <div style={{ marginTop: "1rem" }}>
              <button type="button" onClick={handleSubmit} disabled={!name.trim()}>
                {editingId !== null ? "Save changes" : "Create"}
              </button>{" "}
              {editingId !== null && (
                <button type="button" onClick={resetForm}>
                  Cancel
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function PendingImports({
  items,
  canApprove,
  onApprove,
}: {
  items: { id: number; name: string; type: CustomContentType; status: string }[];
  canApprove: boolean;
  onApprove: (id: number) => void;
}) {
  const pending = items.filter((item) => item.status === "pending");
  if (pending.length === 0) return null;
  return (
    <div data-pending-imports style={{ marginBottom: "1rem", paddingBottom: "0.6rem", borderBottom: "1px solid var(--border)" }}>
      <h3>Pending approval ({pending.length})</h3>
      <p style={{ margin: "0 0 0.5rem", fontSize: "0.9rem" }}>
        Imported entries stay marked (pending) until an admin approves them. Until then they are not shared with everyone else.
      </p>
      {pending.map((item) => (
        <div key={item.id} style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem", alignItems: "center", padding: "0.25rem 0" }}>
          <span>
            <strong>{item.name}</strong> ({TYPE_LABELS[item.type]}) <strong>(pending)</strong>
          </span>
          {canApprove && (
            <button type="button" onClick={() => onApprove(item.id)}>
              Approve
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
