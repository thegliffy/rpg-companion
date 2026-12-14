import { z } from "zod";
import { effectDurationSchema } from "./effect-duration.js";
import { adjustedMovementSpeed } from "./roll-modifiers.js";
import type { ConditionSource } from "./roll-modifiers.js";

export const DND5E_ABILITIES = ["str", "dex", "con", "int", "wis", "cha"] as const;
export type Dnd5eAbility = (typeof DND5E_ABILITIES)[number];

export const DND5E_ABILITY_NAMES: Record<Dnd5eAbility, string> = {
  str: "Strength",
  dex: "Dexterity",
  con: "Constitution",
  int: "Intelligence",
  wis: "Wisdom",
  cha: "Charisma",
};

// SRD 5.1 standard languages (CC-BY-4.0) -- names only, used by race data and the background
// "N languages of your choice" grant.
export const DND5E_LANGUAGES = [
  "Common",
  "Dwarvish",
  "Elvish",
  "Giant",
  "Gnomish",
  "Goblin",
  "Halfling",
  "Orc",
  "Abyssal",
  "Celestial",
  "Draconic",
  "Deep Speech",
  "Infernal",
  "Primordial",
  "Sylvan",
  "Undercommon",
] as const;

// SRD 5.1 skill list (CC-BY-4.0)
export const DND5E_SKILLS: { id: string; name: string; ability: Dnd5eAbility }[] = [
  { id: "acrobatics", name: "Acrobatics", ability: "dex" },
  { id: "animal-handling", name: "Animal Handling", ability: "wis" },
  { id: "arcana", name: "Arcana", ability: "int" },
  { id: "athletics", name: "Athletics", ability: "str" },
  { id: "deception", name: "Deception", ability: "cha" },
  { id: "history", name: "History", ability: "int" },
  { id: "insight", name: "Insight", ability: "wis" },
  { id: "intimidation", name: "Intimidation", ability: "cha" },
  { id: "investigation", name: "Investigation", ability: "int" },
  { id: "medicine", name: "Medicine", ability: "wis" },
  { id: "nature", name: "Nature", ability: "int" },
  { id: "perception", name: "Perception", ability: "wis" },
  { id: "performance", name: "Performance", ability: "cha" },
  { id: "persuasion", name: "Persuasion", ability: "cha" },
  { id: "religion", name: "Religion", ability: "int" },
  { id: "sleight-of-hand", name: "Sleight of Hand", ability: "dex" },
  { id: "stealth", name: "Stealth", ability: "dex" },
  { id: "survival", name: "Survival", ability: "wis" },
];

// SRD 5.1 classes with hit dice (CC-BY-4.0)
export const DND5E_CLASSES: { name: string; hitDie: number }[] = [
  { name: "Barbarian", hitDie: 12 },
  { name: "Bard", hitDie: 8 },
  { name: "Cleric", hitDie: 8 },
  { name: "Druid", hitDie: 8 },
  { name: "Fighter", hitDie: 10 },
  { name: "Monk", hitDie: 8 },
  { name: "Paladin", hitDie: 10 },
  { name: "Ranger", hitDie: 10 },
  { name: "Rogue", hitDie: 8 },
  { name: "Sorcerer", hitDie: 6 },
  { name: "Warlock", hitDie: 8 },
  { name: "Wizard", hitDie: 6 },
];

export const DND5E_ALIGNMENTS = [
  "Lawful Good",
  "Neutral Good",
  "Chaotic Good",
  "Lawful Neutral",
  "True Neutral",
  "Chaotic Neutral",
  "Lawful Evil",
  "Neutral Evil",
  "Chaotic Evil",
] as const;

// SRD 5.1 standard conditions (CC-BY-4.0), exhaustion handled separately (has levels)
export const DND5E_CONDITIONS = [
  "blinded",
  "charmed",
  "deafened",
  "frightened",
  "grappled",
  "incapacitated",
  "invisible",
  "paralyzed",
  "petrified",
  "poisoned",
  "prone",
  "restrained",
  "stunned",
  "unconscious",
] as const;
export type Dnd5eCondition = (typeof DND5E_CONDITIONS)[number];

const abilityScoreSchema = z.number().int().min(1).max(30);

const attackSchema = z.object({
  id: z.string().min(1),
  name: z.string().max(100),
  ability: z.enum(DND5E_ABILITIES).default("str"),
  // Manual, for +1/+2/+3 weapons -- added to both the attack roll and damage.
  magicBonus: z.number().int().min(-5).max(5).default(0),
  damageDice: z.string().max(30).default(""),
  damageType: z.string().max(30).default(""),
});

const spellSchema = z.object({
  id: z.string().min(1),
  // References an SrdSpell.id when picked from the SRD dropdown; absent for a
  // custom/homebrew spell entered by name.
  srdId: z.string().max(80).optional(),
  name: z.string().max(100),
  level: z.number().int().min(0).max(9),
  prepared: z.boolean().default(false),
  // Overrides sheet.spellcastingAbility for this spell only (multiclass casters,
  // feats keying off a different ability). Falls back to the sheet default when unset.
  abilityOverride: z.enum(DND5E_ABILITIES).optional(),
  // Granted "at will" by a feat/invocation (e.g. Armor of Shadows -> mage armor at will) --
  // always castable without spending a slot, same as a cantrip (see consumesSlot in the sheet).
  atWill: z.boolean().default(false),
});

// The attack/damage side of what a buff spell grants (#110) -- deliberately separate from
// effectEntrySchema below: feats/features/items are flat-int, always-on bonuses, while a spell's
// buff needs dice terms (Bless's +1d4, Wrathful Smite's +1d6 psychic) and a consumption rule
// (per-hit vs the next hit only). Shared between a custom spell's authored buff and the curated
// SRD_SPELL_EFFECTS table (srd-spell-effects.ts) so both resolve through the same shape. Defined
// ahead of inventoryItemSchema (rather than near activeEffectSchema, its other user) because
// #166's item toggles need it there too.
export const buffEffectSchema = z.object({
  attackBonus: z.number().int().min(-10).max(10).default(0),
  attackDice: z.string().trim().max(20).default(""),
  damageBonus: z.number().int().min(-10).max(10).default(0),
  damageDice: z.string().trim().max(20).default(""),
  damageType: z.string().trim().max(30).default(""),
  // Extra dice added to a saving throw roll (#166) -- e.g. Bless's +1d4, alongside its existing
  // attackDice bonus. Previously only the attack-roll half of Bless was modelable at all.
  saveDice: z.string().trim().max(20).default(""),
  // "per-hit" applies every time (Bless, Magic Weapon); "once" is consumed by the next damage
  // roll it contributes to (Wrathful Smite, Divine Favor, Branding Smite) and then removed.
  consumption: z.enum(["per-hit", "once"]).default("per-hit"),
  // Whether this whole buff (attack-roll AND damage-roll contributions together) also applies to
  // a spell attack (a cantrip, Eldritch Blast), not just a weapon attack (#169). Defaults false
  // to match most curated/authored buffs, which really are weapon-scoped by their own text
  // (Divine Favor, Hunter's Mark, Magic Weapon, Branding Smite all say "weapon attack(s)") --
  // Bless/Bane ("any attack roll or saving throw") and a homebrew Hex-alike (not SRD content,
  // see srd-spell-effects.ts's comment -- authored as a custom spell) are the exceptions that set
  // this true. Weapon attacks (AttackRollControl) always read every active effect regardless of
  // this flag; only the spell-attack aggregators (activeEffectSpellAttackDice etc., below) filter
  // on it.
  appliesToSpellAttacks: z.boolean().default(false),
  // AC while the effect is up (#174) -- e.g. the Shield spell's +5, or a Cloak of Displacement
  // style item toggle. Distinct from inventoryItemSchema.acBonus, which is always-on while
  // equipped; this one only counts while the effect sits in sheet.activeEffects.
  acBonus: z.number().int().min(-10).max(10).default(0),
  // Speed while the effect is up. Two knobs because real content does both: Longstrider *adds*
  // 10 ft while Boots of Speed *doubles* the walking speed, and neither expresses the other
  // without knowing the base. Applied as (base + bonus) * multiplier by effectiveSpeed().
  speedBonus: z.number().int().min(-60).max(60).default(0),
  speedMultiplier: z.number().min(0.5).max(3).default(1),
  // A choice of damage type instead of one fixed type (#180) -- e.g. Spirit Guardians' radiant
  // (good) or necrotic (evil), decided by the caster at the point they create the effect. When
  // non-empty the cast control asks which to apply and writes the chosen one into `damageType` on
  // the resulting activeEffect entry -- damage-rolling code only ever reads the single
  // `damageType` field, never this one, so nothing downstream needs to know a choice was
  // involved. Empty (the default) means "use damageType as-is", so every existing buff behaves
  // exactly as before.
  damageTypeOptions: z.array(z.string().trim().max(30)).max(4).default([]),
  // Grants a flying speed while active (#182) -- Broom of Flying, a Fly spell. An absolute grant
  // rather than a bonus/multiplier (real examples always say "you gain a flying speed of X ft",
  // never "your fly speed increases by"), same shape climbSpeed/swimSpeed/burrowSpeed already use
  // on the sheet/race-trait side. 0 means "grants nothing" -- hasBuffEffect() below treats it the
  // same as every other zero-valued field.
  flySpeed: z.number().int().min(0).max(200).default(0),
}).strict();
export type BuffEffect = z.infer<typeof buffEffectSchema>;

/** True when a buff actually contributes something -- a spell with no buff fields set still
 * parses to an all-default BuffEffect, which should never create a no-op activeEffect entry.
 * Also reused by #166's item toggles, where the same "is this actually a no-op" question
 * decides whether an equipped item's Activate button renders at all. */
export function hasBuffEffect(buff: BuffEffect): boolean {
  return (
    buff.attackBonus !== 0 ||
    buff.attackDice.trim() !== "" ||
    buff.damageBonus !== 0 ||
    buff.damageDice.trim() !== "" ||
    buff.saveDice.trim() !== "" ||
    // #174: without these a pure-AC buff (Shield) or pure-speed toggle (Boots of Speed) would
    // read as a no-op, and an item carrying one would never render its Activate button.
    buff.acBonus !== 0 ||
    buff.speedBonus !== 0 ||
    buff.speedMultiplier !== 1 ||
    // #182: same trap -- a pure-fly-speed toggle (Broom of Flying) with no other field set would
    // otherwise read as a no-op.
    buff.flySpeed !== 0
  );
}

// Structured armor data copied from SRD_ARMOR/CustomItemData onto an inventory item when picked
// from the armor dropdown -- lets effectiveAC() compute real 5e AC (base + capped Dex, one body
// armor + one shield) instead of flat-adding a manually-entered acBonus.
const inventoryArmorSchema = z.object({
  baseAC: z.number().int().min(0).max(30),
  addDex: z.boolean(),
  maxDex: z.number().int().min(0).max(10).optional(),
  category: z.enum(["light", "medium", "heavy", "shield"]),
  stealthDisadvantage: z.boolean(),
});

const inventoryItemSchema = z.object({
  id: z.string().min(1),
  name: z.string().max(100),
  quantity: z.number().int().min(0).max(9999).default(1),
  weight: z.number().min(0).max(9999).default(0),
  notes: z.string().max(200).default(""),
  // References an SrdMagicItem.name when picked from the SRD dropdown; freeform items just
  // leave this unset. Bonuses below are always entered manually -- the SRD data has no
  // structured numeric effects, so there's nothing to auto-apply from the picked name.
  equipped: z.boolean().default(false),
  abilityBonuses: z.record(z.enum(DND5E_ABILITIES), z.number().int().min(-10).max(10)).default({}),
  // Sets an ability score to a fixed value while equipped, rather than adding to it (#182) --
  // Amulet of Health's "your Constitution score is 19 while you wear this amulet; it has no
  // effect on you if your score is already 19 or higher." Applied as max(base+bonuses, setTo),
  // never lowers a score that's already higher, and evaluated after the additive abilityBonuses
  // above, not instead of them (effectiveAbilityScore, below).
  abilityScoreSetTo: z.record(z.enum(DND5E_ABILITIES), z.number().int().min(1).max(30)).default({}),
  acBonus: z.number().int().min(-10).max(10).default(0),
  // Flat bonus to every saving throw while equipped (and attuned-if-required) -- e.g. a Cloak of
  // Protection's +1. Mirrors acBonus's shape; summed by equippedItemBonus() into saveBonus().
  saveBonus: z.number().int().min(-10).max(10).default(0),
  // Present only for armor/shield items (from the SRD or custom armor picker) -- drives
  // effectiveAC()'s real AC formula instead of the flat acBonus above.
  armor: inventoryArmorSchema.optional(),
  // requiresAttunement is a manual flag -- SRD magic item data (SrdMagicItem) is names/category/
  // rarity only, no attunement info, so it can't be auto-derived from the picked name.
  requiresAttunement: z.boolean().default(false),
  attuned: z.boolean().default(false),
  // Sell value in gp, manually entered -- used by the campaign shop's "sell" transaction.
  value: z.number().min(0).max(999999).default(0),
  // Damage types this item grants resistance to while equipped (#166) -- e.g. Dragon Scale
  // Mail's fire resistance. Summed live by effectiveDamageResistances(), the same
  // equipped-items-contribute-while-active pattern equippedItemBonus() uses for acBonus/saveBonus.
  grantedResistances: z.array(z.string().trim().max(30)).max(10).default([]),
  // A toggleable magic effect (#166) -- e.g. Flame Tongue's activatable +2d6 fire. Always a full
  // BuffEffect (defaults to a no-op), same "always present, hasBuffEffect() decides if it's
  // meaningful" convention customSpellDataSchema.buff already uses -- the Activate button on the
  // sheet only renders when hasBuffEffect(item.toggledEffect) is true. Activating pushes a
  // matching entry (id `item-toggle-${item.id}`) onto sheet.activeEffects, reusing that array's
  // existing attack/damage-bonus aggregation wholesale rather than a parallel mechanism.
  toggledEffect: buffEffectSchema.default({}),
  // Charge/usage tracking (#182) -- mirrors customItemDataSchema exactly, seeded when the item is
  // picked. maxCharges: 0 means "no charge tracking" (every item before this field existed).
  // Spent charges live in sheet.martialUsed under key `item-charges-${item.id}`, not a separate
  // counter on the item itself, so Use/Reset reuse the exact machinery class/subclass resource
  // pools already have.
  maxCharges: z.number().int().min(0).max(50).default(0),
  chargeCost: z.number().int().min(1).max(10).default(1),
  // "none" (#182) -- Necklace of Fireballs-style beads that are consumed permanently, never
  // refilled by a rest. longRest() (Dnd5eSheet.tsx) is the only place this is actually enforced --
  // it preserves a "none" item's spent-charge count instead of wiping it like every other pool.
  chargeRecharge: z.enum(["short", "long", "none"]).default("long"),
});

// Exported (#182 soft-gap round) so a background's startingCurrency (custom-content.ts) can
// reuse this exact shape instead of redefining it.
export const currencySchema = z.object({
  cp: z.number().int().min(0).max(999999).default(0),
  sp: z.number().int().min(0).max(999999).default(0),
  ep: z.number().int().min(0).max(999999).default(0),
  gp: z.number().int().min(0).max(999999).default(0),
  pp: z.number().int().min(0).max(999999).default(0),
});

// A feat or feature/trait on the character sheet -- always-active structured bonuses that feed
// the derived ability/AC/attack/spell values (unlike equipped items, no equip toggle). Sourced
// from an SRD/custom feat template, class/subclass level-up, or hand-entered; the bonuses are
// copied onto the sheet entry. Feats and features use the same shape but stay separate arrays
// on the sheet since the physical 5e sheet separates the two sections.
export const effectEntrySchema = z.object({
  id: z.string().min(1),
  name: z.string().max(100),
  // 2000 -- covers both feeds into this field: subclassFeatureSchema's 1000-char cap
  // (custom-content.ts, a subclass feature's full rules text on pick) and customFeatDataSchema's
  // 2000-char cap (a feat's full rules text on pick, #122). Kept at the larger of the two so
  // neither source can produce text this field then truncates or rejects.
  description: z.string().max(2000).default(""),
  abilityBonuses: z.record(z.enum(DND5E_ABILITIES), z.number().int().min(-10).max(10)).default({}),
  acBonus: z.number().int().min(-10).max(10).default(0),
  attackBonus: z.number().int().min(-10).max(10).default(0),
  damageBonus: z.number().int().min(-10).max(10).default(0),
  spellDCBonus: z.number().int().min(-10).max(10).default(0),
  spellAttackBonus: z.number().int().min(-10).max(10).default(0),
  // Flat bonus to every saving throw, always active -- e.g. a homebrew Resilient-alike feat.
  // Mirrors the other flat bonus fields above; summed by featBonusTotal() into saveBonus().
  saveBonus: z.number().int().min(-10).max(10).default(0),
  // Flat bonus to initiative (#175) -- Alert's +5. Separate from a Dex bonus on purpose: this
  // moves only the initiative roll, not every Dex check/save/AC.
  initiativeBonus: z.number().int().min(-10).max(10).default(0),
  // Skill ids this feat/feature/invocation grants proficiency in (e.g. Beguiling Influence ->
  // deception+persuasion) -- aggregated alongside sheet.skillProficiencies rather than merged
  // into it, so removing the entry (e.g. swapping invocations) automatically un-grants it.
  skillProficiencies: z.array(z.string().max(40)).default([]),
  // A Sharpshooter/GWM-style optional tradeoff (#167) -- take a flat penalty to the attack roll
  // for a flat bonus to damage, chosen per-attack rather than always-on. Genuinely optional (no
  // default): almost no feat/feature has one, and making it required would force every
  // feat/feature construction site in the codebase to specify "no tradeoff" explicitly.
  optionalAttackModifier: z.object({ attackPenalty: z.number().int().min(0).max(10), damageBonus: z.number().int().min(0).max(20) }).optional(),
  // Adds this ability's modifier to damage on every hit (#167) -- a generic version of what
  // Agonizing Blast already does specifically for Eldritch Blast (ebDamagePerBeamAbility,
  // srd-invocations.ts), available to a homebrew feat/weapon outside that one hardcoded path.
  damageAbilityBonus: z.enum(DND5E_ABILITIES).optional(),
  // Extra max HP per level (#182) -- Tough's +2/level. Mirrors effectBonusesSchema exactly;
  // multiplied by sheet.level at read time (effectiveHpBonus below).
  hpBonusPerLevel: z.number().int().min(-4).max(4).default(0),
  // Flat bonus to walking speed, always active (#182) -- Mobile's +10 ft.
  speedBonus: z.number().int().min(-30).max(30).default(0),
  // Saving-throw proficiency grants (#182) -- Resilient. Mirrors skillProficiencies' aggregation
  // convention above.
  savingThrowProficiencies: z.array(z.enum(DND5E_ABILITIES)).max(6).default([]),
  // Formula-based AC (#182) -- Natural Armor / Bladesong-style ability-to-AC. Mirrors
  // effectBonusesSchema exactly; consumed by effectiveAC() below.
  naturalArmorBase: z.number().int().min(0).max(30).optional(),
  naturalArmorAbility: z.enum(DND5E_ABILITIES).optional(),
  // Bladesong-style "still works in light armor, blocked only by a shield" (#182). Mirrors
  // effectBonusesSchema exactly; consumed by naturalArmorUsable() below.
  naturalArmorAllowsLightArmor: z.boolean().default(false),
  // Grants a linked companion creature (#182) -- Beast Master, Echo Knight. Mirrors
  // effectBonusesSchema exactly; presence on any granted feat/feature/trait unlocks the sheet's
  // CompanionPanel.
  grantsCompanion: z.boolean().default(false),
  // Mirrors effectBonusesSchema exactly; consumed by companionGrantConfig() below.
  companionKind: z.enum(["monster", "echo"]).default("monster"),
  companionMaxCR: z.number().min(0).max(30).optional(),
  // Darkvision range in feet (#182) -- previously race-trait-only via a flat, one-time-seeded
  // sheet.darkvisionFeet. Mirrors effectBonusesSchema exactly; aggregated by effectiveDarkvision
  // below (max across every source, same "best wins" convention naturalArmorBase already uses),
  // not folded into sheet.darkvisionFeet directly, so a subclass picked after creation still
  // takes effect without re-editing the sheet's own value.
  darkvisionFeet: z.number().int().min(0).max(300).optional(),
});

export type EffectEntry = z.infer<typeof effectEntrySchema>;

// A buff spell's effect once cast, sitting on the sheet until consumed or its concentration ends
// (#111). Only the mechanical bonus is tracked -- like activeEffects' sibling arrays (feats,
// features), the spell's other effects (conditions imposed, save DCs on others, etc.) aren't
// modelled, so removing this is the whole "break/consume" story.
export const activeEffectSchema = buffEffectSchema.extend({
  id: z.string().min(1),
  name: z.string().max(100),
  sourceSpellId: z.string().max(100).optional(),
  // True for effects from a concentration spell -- cleared alongside concentratingOn by
  // breakConcentration() and a failed concentration save, so the two can't drift apart.
  endsWithConcentration: z.boolean().default(false),
  // Absent on sheets saved before durations: the effect lasts until removed by hand.
  duration: effectDurationSchema.optional(),
});
export type ActiveEffect = z.infer<typeof activeEffectSchema>;

export const classLevelSchema = z.object({
  name: z.string().max(60),
  subclass: z.string().max(60).default(""),
  level: z.number().int().min(1).max(20),
});
export type ClassLevel = z.infer<typeof classLevelSchema>;

export const hitDicePoolSchema = z.object({
  sides: z.number().int().min(4).max(20),
  total: z.number().int().min(0).max(20),
  available: z.number().int().min(0).max(20),
});
export type HitDicePool = z.infer<typeof hitDicePoolSchema>;

const dnd5eSheetObject = z.object({
  class: z.string().max(60).default(""),
  subclass: z.string().max(60).default(""),
  race: z.string().max(60).default(""),
  subrace: z.string().max(60).default(""),
  background: z.string().max(60).default(""),
  alignment: z.string().max(40).default("True Neutral"),
  level: z.number().int().min(1).max(20).default(1),
  // One row per class. Absent on sheets saved before multiclassing; normalizeDnd5eSheet
  // fills a single row from class / subclass / level. Two or more rows are authoritative
  // and `level` becomes their sum (the character's total level).
  classes: z.array(classLevelSchema).max(20).default([]),
  abilities: z.object({
    str: abilityScoreSchema.default(10),
    dex: abilityScoreSchema.default(10),
    con: abilityScoreSchema.default(10),
    int: abilityScoreSchema.default(10),
    wis: abilityScoreSchema.default(10),
    cha: abilityScoreSchema.default(10),
  }),
  saveProficiencies: z.array(z.enum(DND5E_ABILITIES)).default([]),
  skillProficiencies: z.array(z.string().max(40)).max(30).default([]),
  ac: z.number().int().min(0).max(40).default(10),
  speed: z.number().int().min(0).max(200).default(30),
  // Movement types beyond walking (#182) -- undefined means "no such speed", not zero, so a
  // character with no fly speed doesn't show a "Fly 0 ft" row. Seeded once from race traits at
  // creation (raceGrants(), same as darkvisionFeet), then plain player-editable fields.
  climbSpeed: z.number().int().min(0).max(200).optional(),
  swimSpeed: z.number().int().min(0).max(200).optional(),
  flySpeed: z.number().int().min(0).max(200).optional(),
  burrowSpeed: z.number().int().min(0).max(200).optional(),
  // Racial senses/resistances (#124) -- plain editable fields, same precedent as `speed`: seeded
  // once from the chosen race/subrace's trait objects at character creation (max darkvision across
  // traits, deduped resistances), then a normal player-editable value afterward, not re-derived
  // live from race on every render.
  // 300, matching custom-content.ts's raceTraitSchema.darkvisionFeet cap -- a homebrew race with
  // published-lineage-level darkvision (e.g. 300 ft) must be able to seed this field without
  // clamping, or granting it silently fails validation at character creation.
  darkvisionFeet: z.number().int().min(0).max(300).default(0),
  damageResistances: z.array(z.string().trim().max(30)).max(20).default([]),
  // Natural d20 needed to crit (#143) -- 20 is the RAW baseline. Plain editable field, same
  // precedent as darkvisionFeet/speed above: the sheet suggests a value derived from subclass
  // features (Champion's Improved/Superior Critical) but never forces it, so a house rule or an
  // unmodelled feature can just set it directly.
  critThreshold: z.number().int().min(2).max(20).default(20),
  // Extra weapon dice added (not doubled) on a crit, from race traits only (#144) -- e.g. a
  // Half-Orc's Savage Attacks. Seeded once at creation from the chosen race/subrace, same
  // precedent as darkvisionFeet -- unlike Brutal Critical (a class feature that scales with level,
  // computed live at the point of rolling instead of cached here), a race trait is fixed once
  // chosen, so caching it is safe.
  extraCritDice: z.number().int().min(0).max(5).default(0),
  hitDice: z.string().max(40).default(""),
  hitDiceTotal: z.number().int().min(0).max(20).default(1),
  hitDiceAvailable: z.number().int().min(0).max(20).default(1),
  // Hit dice split by die size (5d10 and 2d6). Empty on a single-class sheet: the one
  // pool is inferred from the class hit die plus hitDiceTotal / hitDiceAvailable.
  hitDicePools: z.array(hitDicePoolSchema).max(8).default([]),
  // Per-level hit die amount (rolled or averaged), CON excluded -- index 0 is level 1's
  // max die value. Combined with the current CON modifier in computeHpMax() so a later
  // CON change (ASI, item, feature) retroactively corrects every level already gained.
  hpDiceHistory: z.array(z.number().int().min(0).max(30)).max(20).default([]),
  // Temporary hit points (#173) -- a separate pool that damage depletes before real HP and that
  // never exceeds a maximum of its own (PHB 198: temp HP aren't healing, don't stack, and are
  // lost on a long rest). Lives on the sheet rather than alongside hpCurrent/hpMax (which are
  // columns on the character row) because it's a D&D-specific pool, not a system-agnostic one.
  tempHp: z.number().int().min(0).max(999).default(0),
  deathSaveSuccesses: z.number().int().min(0).max(3).default(0),
  deathSaveFailures: z.number().int().min(0).max(3).default(0),
  attacks: z.array(attackSchema).max(20).default([]),
  spellSlots: z
    .array(
      z.object({
        level: z.number().int().min(1).max(9),
        total: z.number().int().min(0).max(20),
        // Slots currently unspent (not "used") — restored to `total` on a rest.
        available: z.number().int().min(0).max(20),
        // "pact" slots are Warlock Pact Magic (their own level and count, regained on a
        // short rest). Omitted on older sheets; normalize tags a warlock-only caster's
        // slots as pact and everything else as spell. A multiclass caster can hold both
        // a pact slot and a spell slot of the same level, so the array is not unique by level.
        pool: z.enum(["spell", "pact"]).optional(),
      }),
    )
    .max(12)
    .default([]),
  proficienciesText: z.string().max(4000).default(""),
  // Freeform history predating the structured `features` list below (item #45) -- kept as an
  // "other notes" scratch area rather than replaced, so nothing written before the migration
  // is lost.
  featuresText: z.string().max(8000).default(""),
  equipmentText: z.string().max(4000).default(""),
  personalityText: z.string().max(4000).default(""),
  // Owner-only scratch space — redacted server-side for a DM viewing/editing
  // someone else's character; never sent to or writable by a non-owner.
  privateNotes: z.string().max(4000).default(""),
  spellcastingAbility: z.enum([...DND5E_ABILITIES, ""]).default(""),
  spells: z.array(spellSchema).max(200).default([]),
  items: z.array(inventoryItemSchema).max(200).default([]),
  currency: currencySchema.default({}),
  conditions: z.array(z.enum(DND5E_CONDITIONS)).default([]),
  exhaustionLevel: z.number().int().min(0).max(6).default(0),
  // DM-granted Inspiration (PHB): one token at a time. Spend it on an attack roll, ability
  // check, or saving throw for advantage, then it clears. Sheets saved before this field
  // existed omit it; the default keeps those characters without a token.
  inspiration: z.boolean().default(false),
  status: z.enum(["active", "dead", "retired"]).default("active"),
  statusChangedAt: z.string().nullable().default(null),
  feats: z.array(effectEntrySchema).max(50).default([]),
  // Structured features & traits (racial, class, subclass) -- same shape as `feats`, populated
  // automatically on level-up (blank bonuses, editable) and manually addable. Kept as a
  // separate array purely to mirror the physical sheet's distinct "Feats" vs "Features & Traits"
  // sections; the bonus aggregation below treats both arrays identically.
  features: z.array(effectEntrySchema).max(100).default([]),
  // Druid Wild Shape: which beast is currently assumed (empty = not transformed) plus the
  // beast form's separate HP pool, and remaining uses (2 per short/long rest).
  wildShape: z
    .object({
      beastId: z.string().max(80).default(""),
      hpCurrent: z.number().int().min(0).max(999).default(0),
      hpMax: z.number().int().min(0).max(999).default(0),
      usesAvailable: z.number().int().min(0).max(10).default(2),
    })
    .default({}),
  // Find familiar (any class that learns the spell) / Pact of the Chain: the summoned familiar's
  // form (a monster id, empty = none summoned) and its separate HP pool. `dismissed` temporarily
  // banishes it without losing the chosen form -- resummonable rather than consuming a use, since
  // a familiar returns after being dismissed. Pact of the Chain widens the selectable forms.
  familiar: z
    .object({
      monsterId: z.string().max(80).default(""),
      hpCurrent: z.number().int().min(0).max(999).default(0),
      hpMax: z.number().int().min(0).max(999).default(0),
      dismissed: z.boolean().default(false),
    })
    .default({}),
  // Any "this subclass/class feature grants a linked creature" mechanic (#182) -- a Ranger's
  // Beast Master companion, an Echo Knight's Echo, etc. Deliberately named generically (not
  // beastCompanion) and shaped exactly like wildShape/familiar above -- reference a monster by
  // id, track a separate HP pool -- since that pattern already covers "player picks a creature,
  // it has its own HP, its attacks roll through the shared AttackRollControl" regardless of which
  // specific feature granted it. `name` is an optional player-given nickname (Beast Master
  // companions are usually named); blank falls back to the monster's own name in the UI.
  companion: z
    .object({
      monsterId: z.string().max(80).default(""),
      name: z.string().max(60).default(""),
      hpCurrent: z.number().int().min(0).max(999).default(0),
      hpMax: z.number().int().min(0).max(999).default(0),
      dismissed: z.boolean().default(false),
      // Set at summon/manifest time from the granting content's own companionKind (#182) --
      // "echo" means CompanionPanel renders the monster-free Echo Knight flow instead of the
      // monster picker/stat-block display; monsterId/hpCurrent/hpMax are unused for that kind
      // (an Echo has a fixed 1 HP and no separate stat block to pick).
      kind: z.enum(["monster", "echo"]).default("monster"),
    })
    .default({}),
  // Warlock: one spell per unlocked tier (6th/7th/8th/9th at levels 11/13/15/17), castable once
  // per long rest without a Pact Magic slot. Entries are added on demand as tiers unlock (see
  // unlockedArcanumTiers in class-progression.ts); `used` resets to false on a long rest.
  mysticArcanum: z
    .array(
      z.object({
        spellLevel: z.union([z.literal(6), z.literal(7), z.literal(8), z.literal(9)]),
        spellName: z.string().max(100).default(""),
        used: z.boolean().default(false),
      }),
    )
    .max(4)
    .default([]),
  // Warlock: chosen at level 3 ("Pact Boon" feature). Purely a labeled choice in v1 -- no
  // mechanical hooks (e.g. a Pact of the Blade weapon or Pact of the Chain familiar).
  pactBoon: z.enum(["", "chain", "blade", "tome"]).default(""),
  // Limited-use martial resources (Rage, Action Surge, Indomitable, Ki Points) -- uses *spent*,
  // not remaining, keyed by MartialResourceKey. Storing spent (not available) means a fresh or
  // just-leveled character is automatically at full: available = derivedMax(level) - used, so a
  // level-up's max increasing needs no migration of this field. A rest just zeroes the relevant
  // keys (see martialRestKeys in class-progression.ts for which keys clear on which rest).
  martialUsed: z.record(z.string(), z.number().int().min(0).max(99)).default({}),
  // The one spell currently being concentrated on, if any -- 5e allows exactly one, so casting
  // another concentration spell replaces this rather than stacking. Null when not concentrating.
  // The spell's actual effects aren't modelled beyond this marker and any linked activeEffects
  // below (endsWithConcentration), both of which breakConcentration() clears together.
  concentratingOn: z
    .object({
      spellId: z.string().trim().max(100),
      spellName: z.string().trim().max(100),
      // Absent on older sheets: concentration lasts until broken by hand, damage, or another spell.
      duration: effectDurationSchema.optional(),
    })
    .nullable()
    .default(null),
  // Buff spells currently in effect (#111) -- Bless's +1d4, Wrathful Smite's +1d6 psychic, etc.
  // Created when SpellCastControl casts a spell with a resolved BuffEffect (custom-authored or
  // from the curated SRD_SPELL_EFFECTS table), consumed by AttackRollControl's onHit for
  // consumption: "once" effects, and cleared by breakConcentration()/a long rest for
  // endsWithConcentration ones.
  activeEffects: z.array(activeEffectSchema).max(10).default([]),
  // Pinned sheet layout archetype (#ui) -- "auto" follows the class via sheetUiForClass(); any
  // other value overrides it. Persisted inside sheet_data (no column) so the existing debounced
  // sheet autosave carries it with zero backend changes.
  uiVariant: z.enum(["auto", "martial", "arcane", "divine", "hybrid", "roll20"]).default("auto"),
});

type Dnd5eSheetInput = z.infer<typeof dnd5eSheetObject>;

const FULL_OR_HALF_CASTERS = new Set(["bard", "cleric", "druid", "sorcerer", "wizard", "paladin", "ranger"]);

function compactSubclass(subclass: string): string {
  return subclass.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

function isThirdCasterName(name: string, subclass: string): boolean {
  const id = name.trim().toLowerCase();
  const sub = compactSubclass(subclass);
  return (id === "fighter" && sub === "eldritchknight") || (id === "rogue" && sub === "arcanetrickster");
}

/** A warlock whose other classes don't contribute to the multiclass spell-slot table.
 * Their saved slots are Pact Magic even when the pool tag was never stored. */
function isPactOnlyCaster(classes: ClassLevel[]): boolean {
  if (!classes.some((c) => c.name.trim().toLowerCase() === "warlock")) return false;
  return !classes.some(
    (c) => FULL_OR_HALF_CASTERS.has(c.name.trim().toLowerCase()) || isThirdCasterName(c.name, c.subclass),
  );
}

function mergeDuplicateClasses(classes: ClassLevel[]): ClassLevel[] {
  const merged: ClassLevel[] = [];
  for (const entry of classes) {
    const key = entry.name.trim().toLowerCase();
    const existing = merged.find((c) => c.name.trim().toLowerCase() === key);
    if (!existing) {
      merged.push({ ...entry });
      continue;
    }
    existing.level = Math.min(20, existing.level + entry.level);
    if (!existing.subclass && entry.subclass) existing.subclass = entry.subclass;
  }
  return merged;
}

function clampClassLevels(classes: ClassLevel[]): ClassLevel[] {
  let remaining = 20;
  const clamped: ClassLevel[] = [];
  for (const entry of classes) {
    if (remaining <= 0) break;
    const level = Math.min(entry.level, remaining);
    clamped.push({ ...entry, level });
    remaining -= level;
  }
  return clamped;
}

/** Backfill `classes` from the legacy single class/level, and keep `class`, `subclass`,
 * and `level` aligned with that list. A single class keeps the legacy fields as the
 * source of truth so an older sheet, a direct level edit, or the owner class-lock
 * (which rewrites `class` and not `classes`) still round-trips. */
export function normalizeDnd5eSheet(sheet: Dnd5eSheetInput): Dnd5eSheetInput {
  const stored = sheet.classes.filter((c) => c.name.trim() && c.level >= 1);
  let classes: ClassLevel[];
  if (stored.length === 0) {
    classes = sheet.class.trim()
      ? [{ name: sheet.class, subclass: sheet.subclass, level: sheet.level }]
      : [];
  } else if (stored.length === 1) {
    classes = [
      {
        name: sheet.class.trim() || stored[0].name,
        subclass: sheet.subclass,
        level: sheet.level,
      },
    ];
  } else {
    classes = clampClassLevels(mergeDuplicateClasses(stored));
  }
  const primary = classes[0];
  const pactOnly = isPactOnlyCaster(classes);
  return {
    ...sheet,
    classes,
    class: primary?.name ?? sheet.class,
    subclass: classes.length > 1 ? (primary?.subclass ?? "") : sheet.subclass,
    level: classes.length > 1 ? Math.min(20, classes.reduce((sum, c) => sum + c.level, 0)) : sheet.level,
    spellSlots: sheet.spellSlots.map((slot) => ({
      ...slot,
      pool: slot.pool ?? (pactOnly ? "pact" : "spell"),
    })),
  };
}

export const dnd5eSheetSchema = dnd5eSheetObject.transform(normalizeDnd5eSheet);

export type Dnd5eSheetData = z.infer<typeof dnd5eSheetSchema>;

/** Classes on the sheet. One class follows `class` / `subclass` / `level` (they win over a
 * stale single row). Two or more follow the `classes` list. */
export function characterClasses(sheet: Pick<Dnd5eSheetData, "class" | "subclass" | "level" | "classes">): ClassLevel[] {
  if (sheet.classes.length > 1) return sheet.classes;
  if (!sheet.class.trim() && sheet.classes.length === 0) return [];
  if (sheet.classes.length === 1 || sheet.class.trim()) {
    return [
      {
        name: sheet.class.trim() || sheet.classes[0]?.name || "",
        subclass: sheet.subclass,
        level: sheet.level,
      },
    ];
  }
  return [];
}

/** "Fighter 5 / Wizard 2". Empty when the character has no class yet. */
export function formatClassBreakdown(classes: Pick<ClassLevel, "name" | "level">[]): string {
  return classes
    .filter((c) => c.name.trim())
    .map((c) => `${c.name} ${c.level}`)
    .join(" / ");
}

/** Total character level. Multiclass sums class levels; a single class uses `level`. */
export function totalCharacterLevel(sheet: Pick<Dnd5eSheetData, "class" | "subclass" | "level" | "classes">): number {
  const classes = characterClasses(sheet);
  if (classes.length > 1) return Math.min(20, classes.reduce((sum, c) => sum + c.level, 0));
  return sheet.level;
}

export function abilityModifier(score: number): number {
  return Math.floor((score - 10) / 2);
}

export function proficiencyBonus(level: number): number {
  return 2 + Math.floor((level - 1) / 4);
}

/** RAW default attack ability for a weapon: ranged weapons use DEX; finesse weapons use whichever
 * of STR/DEX is currently higher; everything else defaults to STR. Takes raw ability SCORES (not
 * a whole sheet) so it stays pure and reusable outside a sheet's own component -- e.g. character
 * creation (#161), which has finalAbilities but no sheet yet. Shared by the sheet's "Add to
 * Attacks" button and the creation wizard's auto-attack generation so the two can never drift. */
export function weaponDefaultAbility(properties: string[], range: string, strScore: number, dexScore: number): Dnd5eAbility {
  if (range === "Ranged") return "dex";
  const isFinesse = properties.some((p) => p.toLowerCase() === "finesse");
  if (isFinesse) {
    return abilityModifier(dexScore) > abilityModifier(strScore) ? "dex" : "str";
  }
  return "str";
}

/** An item's equip/ability/AC bonuses apply only when equipped, and (if it requires attunement)
 * only once attuned -- so an unattuned magic item sits in inventory inert, same as unequipped. */
export function itemBonusesActive(item: Dnd5eSheetData["items"][number]): boolean {
  return item.equipped && (!item.requiresAttunement || item.attuned);
}

/** Sum of abilityBonuses from every active (equipped + attuned-if-required) item, for the given ability. */
export function equippedAbilityBonus(sheet: Dnd5eSheetData, ability: Dnd5eAbility): number {
  return sheet.items.reduce((sum, item) => (itemBonusesActive(item) ? sum + (item.abilityBonuses[ability] ?? 0) : sum), 0);
}

/** Sum of a numeric bonus field across every active (equipped + attuned-if-required) item, e.g.
 * acBonus/saveBonus. Mirrors equipped AbilityBonus/featBonusTotal's shape for the item side. */
export function equippedItemBonus(sheet: Dnd5eSheetData, key: "acBonus" | "saveBonus"): number {
  return sheet.items.reduce((sum, item) => (itemBonusesActive(item) ? sum + item[key] : sum), 0);
}

/** sheet.damageResistances (the manual/base list -- race traits seed it once at creation, then
 * it's a normal player-editable value) plus every active equipped item's grantedResistances
 * (#166) -- e.g. Dragon Scale Mail's fire resistance, live: gained on equip, lost on unequip,
 * same as acBonus/saveBonus. Deduped since a race trait and an item could name the same type. */
export function effectiveDamageResistances(sheet: Dnd5eSheetData): string[] {
  const fromItems = sheet.items.filter(itemBonusesActive).flatMap((item) => item.grantedResistances);
  return [...new Set([...sheet.damageResistances, ...fromItems])];
}

/** Every feat and feature/trait entry, combined -- both arrays feed the same bonus totals. */
function allEffectEntries(sheet: Dnd5eSheetData): EffectEntry[] {
  return [...sheet.feats, ...sheet.features];
}

/** Sum of abilityBonuses from every feat/feature (always active), for the given ability. */
export function featAbilityBonus(sheet: Dnd5eSheetData, ability: Dnd5eAbility): number {
  return allEffectEntries(sheet).reduce((sum, entry) => sum + (entry.abilityBonuses[ability] ?? 0), 0);
}

/** Sum of a numeric bonus field across every feat/feature, e.g. acBonus/attackBonus/spellDCBonus. */
export function featBonusTotal(
  sheet: Dnd5eSheetData,
  key:
    | "acBonus"
    | "attackBonus"
    | "damageBonus"
    | "spellDCBonus"
    | "spellAttackBonus"
    | "saveBonus"
    | "initiativeBonus"
    | "hpBonusPerLevel"
    | "speedBonus",
): number {
  return allEffectEntries(sheet).reduce((sum, entry) => sum + entry[key], 0);
}

/** Extra max HP from every feat/feature's hpBonusPerLevel (#182) -- Tough's +2/level, multiplied
 * by the character's current level so it stays correct through every future level-up without
 * re-editing the granted entry. Display-only, like effectiveSpeed/activeEffectAcBonus -- hpMax
 * itself stays player-edited, since it's already manually tracked through level-up HP rolls. */
export function effectiveHpBonus(sheet: Dnd5eSheetData): number {
  return featBonusTotal(sheet, "hpBonusPerLevel") * sheet.level;
}

/** Best darkvision range across the sheet's own value and every granted feat/feature (#182) --
 * a subclass feature like Twilight Domain's Eyes of Night now has somewhere to grant it, and
 * (unlike sheet.darkvisionFeet, which is only ever seeded once at character creation from race
 * traits) this recomputes live, so a subclass picked after creation still takes effect without
 * re-editing the sheet's own field. Max, not summed, same "best wins" convention naturalArmorBase
 * and the movement-speed fields already use. */
export function effectiveDarkvision(sheet: Dnd5eSheetData): number {
  return Math.max(sheet.darkvisionFeet, ...allEffectEntries(sheet).map((e) => e.darkvisionFeet ?? 0));
}

/** Sum of every feat/feature's damageAbilityBonus modifier (#167) -- e.g. a homebrew
 * Agonizing-Blast-alike adding Charisma to damage. Summed rather than "first match wins" since a
 * character could in principle have more than one such source; each contributes independently,
 * same as flat damageBonus already does. */
export function featDamageAbilityBonus(sheet: Dnd5eSheetData): number {
  return allEffectEntries(sheet).reduce(
    (sum, entry) => sum + (entry.damageAbilityBonus ? abilityModifier(effectiveAbilityScore(sheet, entry.damageAbilityBonus)) : 0),
    0,
  );
}

/** Every feat/feature's optional Sharpshooter/GWM-style attack tradeoff (#167), as a flat list --
 * the caller (AttackRollControl) renders one checkbox per entry and sums whichever are checked
 * into that specific roll, rather than something always-on like the other feat bonuses. */
export function featOptionalAttackModifiers(sheet: Dnd5eSheetData): { id: string; label: string; attackPenalty: number; damageBonus: number }[] {
  return allEffectEntries(sheet)
    .filter((entry) => entry.optionalAttackModifier)
    .map((entry) => ({ id: entry.id, label: entry.name, ...entry.optionalAttackModifier! }));
}

/** Skill ids granted by any feat/feature (e.g. an invocation like Beguiling Influence) --
 * deduped, kept separate from sheet.skillProficiencies so removing the granting entry
 * automatically un-grants the skill instead of leaving an orphaned proficiency. */
export function effectSkillProficiencies(sheet: Dnd5eSheetData): string[] {
  return [...new Set(allEffectEntries(sheet).flatMap((entry) => entry.skillProficiencies))];
}

/** True when a skill is proficient either directly (sheet.skillProficiencies) or via a granting
 * feat/feature/invocation (effectSkillProficiencies) -- the two sources are additive. */
export function isSkillProficient(sheet: Dnd5eSheetData, skillId: string): boolean {
  return sheet.skillProficiencies.includes(skillId) || effectSkillProficiencies(sheet).includes(skillId);
}

/** Saving-throw proficiencies granted by any feat/feature (#182) -- Resilient. Mirrors
 * effectSkillProficiencies() exactly, including the "removing the grant un-grants it" property. */
export function effectSaveProficiencies(sheet: Dnd5eSheetData): Dnd5eAbility[] {
  return [...new Set(allEffectEntries(sheet).flatMap((entry) => entry.savingThrowProficiencies))];
}

/** True when any feat/feature carries grantsCompanion (#182) -- unlocks the sheet's Companion
 * panel, the same "presence of the flag anywhere in the granted set turns the feature on" pattern
 * showFamiliar (Dnd5eSheet.tsx) already uses for find familiar. */
export function hasCompanionGrant(sheet: Dnd5eSheetData): boolean {
  return allEffectEntries(sheet).some((entry) => entry.grantsCompanion);
}

/** The granting entry's own companionKind/companionMaxCR (#182), for CompanionPanel to read once
 * hasCompanionGrant() is true. First match wins rather than "best of several" (unlike
 * naturalArmorBase) -- a character with more than one companion-granting source is a genuine edge
 * case with no real RAW answer for which one governs the picker, so whichever was granted first
 * (array order) determines it. Undefined when nothing grants a companion at all. */
export function companionGrantConfig(sheet: Dnd5eSheetData): { kind: "monster" | "echo"; maxCR?: number } | undefined {
  const entry = allEffectEntries(sheet).find((e) => e.grantsCompanion);
  return entry ? { kind: entry.companionKind, maxCR: entry.companionMaxCR } : undefined;
}

/** Base ability score plus bonuses from every equipped item and every feat. */
/** The highest abilityScoreSetTo across every active (equipped + attuned-if-required) item for
 * the given ability, or null when nothing sets it (#182). Highest wins rather than "first item"
 * or summing -- setting a score is not additive by RAW, so two set-to sources on the same
 * ability should behave like one, not stack. */
function equippedAbilityScoreSetTo(sheet: Dnd5eSheetData, ability: Dnd5eAbility): number | null {
  const values = sheet.items
    .filter((item) => itemBonusesActive(item))
    .map((item) => item.abilityScoreSetTo[ability])
    .filter((v): v is number => v !== undefined);
  return values.length > 0 ? Math.max(...values) : null;
}

export function effectiveAbilityScore(sheet: Dnd5eSheetData, ability: Dnd5eAbility): number {
  const additive = sheet.abilities[ability] + equippedAbilityBonus(sheet, ability) + featAbilityBonus(sheet, ability);
  const setTo = equippedAbilityScoreSetTo(sheet, ability);
  return setTo !== null ? Math.max(additive, setTo) : additive;
}

/** The equipped (and attuned-if-required) body armor and shield, if any -- only one of each
 * counts toward AC, so armorPieces() picks the first found and the UI warns about the rest. */
function armorPieces(sheet: Dnd5eSheetData) {
  const active = sheet.items.filter((item) => itemBonusesActive(item) && item.armor);
  return {
    body: active.find((item) => item.armor!.category !== "shield"),
    shield: active.find((item) => item.armor!.category === "shield"),
    bodyCount: active.filter((item) => item.armor!.category !== "shield").length,
    shieldCount: active.filter((item) => item.armor!.category === "shield").length,
  };
}

/**
 * AC = equipped body armor's base + capped Dex (or 10 + Dex if no body armor equipped) + an
 * equipped shield's bonus + every active item's flat acBonus + feat acBonus. When no structured
 * armor is equipped, falls back to the manual `sheet.ac` field (unarmored defense, mage armor,
 * natural armor, etc. have no physical item to equip) plus the same item/feat bonuses -- so
 * existing characters and characters without a modeled armor item behave exactly as before.
 */
/** The best formula-based-AC source across every feat/feature/trait (#182, Natural Armor /
 * Bladesong-style ability-to-AC) -- highest naturalArmorBase wins if more than one is somehow
 * granted, the same "only the best one counts" rule multiple body armor pieces already get
 * warned about (armorWarningText). Null when nothing grants one. */
function naturalArmorSource(
  sheet: Dnd5eSheetData,
): { base: number; ability?: Dnd5eAbility; allowsLightArmor: boolean } | null {
  const sources = allEffectEntries(sheet).filter((e) => e.naturalArmorBase !== undefined);
  if (sources.length === 0) return null;
  const best = sources.reduce((a, b) => (b.naturalArmorBase! > a.naturalArmorBase! ? b : a));
  return { base: best.naturalArmorBase!, ability: best.naturalArmorAbility, allowsLightArmor: best.naturalArmorAllowsLightArmor };
}

/** Whether a natural-armor source actually applies given what's currently equipped (#182).
 * Plain Natural Armor (Lizardfolk/Tortle, allowsLightArmor: false) is blocked by ANY body armor
 * but doesn't care about a shield -- the shield's bonus still adds on top in effectiveAC() either
 * way. Bladesong-style (allowsLightArmor: true) is blocked only by medium/heavy armor, and -- per
 * its own RAW ("aren't wielding a shield") -- also blocked by a shield, unlike plain Natural
 * Armor. Two different real gating rules sharing one field, discriminated by the flag. */
function naturalArmorUsable(
  natural: { allowsLightArmor: boolean } | null,
  body: ReturnType<typeof armorPieces>["body"],
  shield: ReturnType<typeof armorPieces>["shield"],
): boolean {
  if (!natural) return false;
  if (body && !(natural.allowsLightArmor && body.armor!.category === "light")) return false;
  if (shield && natural.allowsLightArmor) return false;
  return true;
}

export function effectiveAC(sheet: Dnd5eSheetData): number {
  const { body, shield } = armorPieces(sheet);
  const dexMod = abilityModifier(effectiveAbilityScore(sheet, "dex"));
  const itemAcBonus = equippedItemBonus(sheet, "acBonus");
  const naturalArmor = naturalArmorSource(sheet);
  const base = naturalArmorUsable(naturalArmor, body, shield)
    ? naturalArmor!.base + dexMod + (naturalArmor!.ability ? abilityModifier(effectiveAbilityScore(sheet, naturalArmor!.ability)) : 0)
    : body
      ? body.armor!.baseAC + (body.armor!.addDex ? Math.min(dexMod, body.armor!.maxDex ?? Infinity) : 0)
      : shield
        ? 10 + dexMod
        : sheet.ac;
  const shieldBonus = shield ? shield.armor!.baseAC : 0;
  return base + shieldBonus + itemAcBonus + featBonusTotal(sheet, "acBonus") + activeEffectAcBonus(sheet);
}

/** How a d20 roll is made (#176). 5e resolves advantage/disadvantage by rolling two d20s and
 * keeping the higher/lower -- which the dice notation already expresses as `2d20kh1`/`2d20kl1`,
 * and which `naturalD20()` (crit.ts) already reads correctly because it picks the *kept* die. So
 * this needed no dice-engine change at all. */
export type RollMode = "normal" | "advantage" | "disadvantage";

/** Builds a d20 roll formula: the mode's base dice, then any extra dice terms (Bless's +1d4,
 * Bane's -1d4), then the flat bonus. Every d20 call site in the app funnels through this, so the
 * sign handling that was previously copy-pasted into each one lives in exactly one place. */
export function d20Formula(mode: RollMode, bonus: number, extraDice: string[] = []): string {
  const base = mode === "advantage" ? "2d20kh1" : mode === "disadvantage" ? "2d20kl1" : "1d20";
  const terms = extraDice.filter((d) => d.trim() !== "").map((d) => (d.trim().startsWith("-") ? d.trim() : `+${d.trim()}`));
  if (bonus !== 0) terms.push(bonus > 0 ? `+${bonus}` : `${bonus}`);
  return `${base}${terms.join("")}`;
}

/** Initiative modifier (#175): a Dexterity check, plus any flat feat/feature initiative bonus
 * (Alert's +5). Kept as its own function rather than inlined at the display so the Arena/tracker
 * can reuse it, and so the "initiative is Dex, but not *only* Dex" rule lives in one place. */
export function initiativeBonus(sheet: Dnd5eSheetData): number {
  return abilityModifier(effectiveAbilityScore(sheet, "dex")) + featBonusTotal(sheet, "initiativeBonus");
}

/** Sum of active buff effects' AC bonus (#174) -- the Shield spell's +5, a toggled item's ward.
 * Folded into effectiveAC() alongside the always-on equipped-item and feat bonuses. */
export function activeEffectAcBonus(sheet: Dnd5eSheetData): number {
  return sheet.activeEffects.reduce((sum, e) => sum + e.acBonus, 0);
}

/** Walking speed after active effects (#174): every effect's flat bonus is added first, then
 * every multiplier applied, so Longstrider's +10 and Boots of Speed's doubling compose the way
 * the rules read (you double your *current* speed). Exhaustion and speed-zero conditions are
 * applied last, so they change the derived number without writing `sheet.speed`. Floored at 0. */
export function effectiveSpeed(sheet: Dnd5eSheetData): number {
  // Always-on feat/feature speed (#182, Mobile's +10) is added alongside the base speed, same
  // "flat bonus before any multiplier" treatment a temporary buff's speedBonus already gets --
  // Mobile stacking with a later Boots of Speed toggle should read (30+10)*2, not 30*2+10.
  let speed = sheet.speed + featBonusTotal(sheet, "speedBonus");
  for (const e of sheet.activeEffects) speed += e.speedBonus;
  for (const e of sheet.activeEffects) speed *= e.speedMultiplier;
  return adjustedMovementSpeed(Math.max(0, speed), conditionSourceFromSheet(sheet));
}

/** The slice of a sheet that roll and movement modifiers read. Armor stealth is resolved here
 * so callers don't re-implement "equipped body armor, not a shield". */
export function conditionSourceFromSheet(sheet: Dnd5eSheetData): ConditionSource {
  return {
    conditions: sheet.conditions,
    exhaustionLevel: sheet.exhaustionLevel,
    armorStealthDisadvantage: hasArmorStealthDisadvantage(sheet),
  };
}

/** A human-readable AC breakdown ("Chain Shirt 13 + Dex +2 + Shield +2"), or null when no
 * structured armor is equipped (AC is just the plain manual/override number in that case).
 * Also null when a Bladesong-style natural-armor grant overrides equipped light armor (#182) --
 * effectiveAC() already picks the formula over the armor in that case, so describing the armor
 * here would show a breakdown that doesn't match the bold number next to it; falls through to
 * the same editable-base-plus-arrow display the fully-unarmored natural-armor case already uses. */
export function acBreakdownText(sheet: Dnd5eSheetData): string | null {
  const { body, shield } = armorPieces(sheet);
  if (!body && !shield) return null;
  if (naturalArmorUsable(naturalArmorSource(sheet), body, shield)) return null;
  const dexMod = abilityModifier(effectiveAbilityScore(sheet, "dex"));
  const parts: string[] = [];
  if (body) {
    parts.push(`${body.name || "Armor"} ${body.armor!.baseAC}`);
    if (body.armor!.addDex) parts.push(`Dex ${formatModifier(Math.min(dexMod, body.armor!.maxDex ?? Infinity))}`);
  } else {
    parts.push(`${10 + dexMod}`);
  }
  if (shield) parts.push(`${shield.name || "Shield"} +${shield.armor!.baseAC}`);
  return parts.join(" + ");
}

/** True when equipped, active body armor imposes Stealth disadvantage. */
export function hasArmorStealthDisadvantage(sheet: Dnd5eSheetData): boolean {
  return sheet.items.some(
    (item) => itemBonusesActive(item) && item.armor && item.armor.category !== "shield" && item.armor.stealthDisadvantage,
  );
}

/** Warns when more than one body armor or more than one shield is equipped -- only the first of
 * each counts toward AC (armorPieces()), so the rest are silently doing nothing. */
export function armorOverlapWarning(sheet: Dnd5eSheetData): string | null {
  const { bodyCount, shieldCount } = armorPieces(sheet);
  const parts: string[] = [];
  if (bodyCount > 1) parts.push(`${bodyCount} body armor pieces`);
  if (shieldCount > 1) parts.push(`${shieldCount} shields`);
  return parts.length > 0 ? `${parts.join(" and ")} equipped -- only one of each counts toward AC.` : null;
}

/** True when a saving throw is proficient either directly (sheet.saveProficiencies, set at
 * character creation) or via a granting feat/feature/trait (effectSaveProficiencies, #182's
 * Resilient) -- the two sources are additive, mirroring isSkillProficient() exactly. */
export function isSaveProficient(sheet: Dnd5eSheetData, ability: Dnd5eAbility): boolean {
  return sheet.saveProficiencies.includes(ability) || effectSaveProficiencies(sheet).includes(ability);
}

export function saveBonus(sheet: Dnd5eSheetData, ability: Dnd5eAbility): number {
  const mod = abilityModifier(effectiveAbilityScore(sheet, ability));
  const base = isSaveProficient(sheet, ability) ? mod + proficiencyBonus(sheet.level) : mod;
  return base + featBonusTotal(sheet, "saveBonus") + equippedItemBonus(sheet, "saveBonus");
}

export function skillBonus(sheet: Dnd5eSheetData, skillId: string): number {
  const skill = DND5E_SKILLS.find((s) => s.id === skillId);
  if (!skill) return 0;
  const mod = abilityModifier(effectiveAbilityScore(sheet, skill.ability));
  return isSkillProficient(sheet, skillId) ? mod + proficiencyBonus(sheet.level) : mod;
}

export function formatModifier(value: number): string {
  return value >= 0 ? `+${value}` : `${value}`;
}

/** Same idea as formatModifier, for a dice-notation string that may already carry its own sign
 * (e.g. Bane's "-1d4") -- every formula-building call site (AttackRollControl.roll(),
 * Dnd5eSheet's rollCheck()) already special-cases a leading "-" this same way; this is the
 * matching helper for *displaying* a signed dice term rather than building a roll formula. */
export function formatDiceTerm(dice: string): string {
  return dice.startsWith("-") ? dice : `+${dice}`;
}

/** Sum of active buff effects' flat attackBonus (e.g. a +1 weapon buff) -- folded into
 * attackBonus() below alongside feat bonuses. */
export function activeEffectAttackBonus(sheet: Dnd5eSheetData): number {
  return sheet.activeEffects.reduce((sum, e) => sum + e.attackBonus, 0);
}

/** Extra dice terms active effects add to an attack ROLL (Bless's +1d4) -- combined into the same
 * 1d20 formula as the flat bonus above rather than rolled separately, since a single formula can
 * carry multiple dice terms and an attack roll (unlike damage) has only one number to report. */
export function activeEffectAttackDice(sheet: Dnd5eSheetData): string[] {
  return sheet.activeEffects.filter((e) => e.attackDice.trim() !== "").map((e) => e.attackDice.trim());
}

/** Same as activeEffectAttackDice, for saving throws (#166) -- e.g. Bless's +1d4. Kept as its own
 * function rather than a shared "any d20 roll" helper since attack and save rolls are built by
 * different call sites (AttackRollControl vs. the sheet's own save-roll button) with no common
 * formula-building code today. */
export function activeEffectSaveDice(sheet: Dnd5eSheetData): string[] {
  return sheet.activeEffects.filter((e) => e.saveDice.trim() !== "").map((e) => e.saveDice.trim());
}

/** Sum of active buff effects' flat damageBonus. */
export function activeEffectDamageBonus(sheet: Dnd5eSheetData): number {
  return sheet.activeEffects.reduce((sum, e) => sum + e.damageBonus, 0);
}

/** Active effects that add extra damage dice on a hit (Wrathful Smite's 1d6 psychic). Rolled and
 * reported separately from a weapon's own damage, since each can carry its own damage type;
 * "once" ones are meant to be removed by the caller (AttackRollControl's onHit) after they land. */
export function activeEffectDamageDice(sheet: Dnd5eSheetData): ActiveEffect[] {
  return sheet.activeEffects.filter((e) => e.damageDice.trim() !== "");
}

/** Same as activeEffectAttackDice, but filtered to effects marked appliesToSpellAttacks (#169) --
 * for a spell's own attack roll (SpellCastControl/EldritchBlastControl), which should only pick
 * up broadly-scoped effects like Bless, not weapon-specific ones like Magic Weapon. The unfiltered
 * activeEffectAttackDice above keeps feeding AttackRollControl unchanged -- a weapon attack always
 * gets both weapon-scoped and any-scoped effects. */
export function activeEffectSpellAttackDice(sheet: Dnd5eSheetData): string[] {
  return sheet.activeEffects.filter((e) => e.appliesToSpellAttacks && e.attackDice.trim() !== "").map((e) => e.attackDice.trim());
}

/** Same idea as activeEffectSpellAttackDice, for the flat attackBonus half -- folded into
 * spellAttackBonusForAbility() below. */
export function activeEffectSpellAttackBonus(sheet: Dnd5eSheetData): number {
  return sheet.activeEffects.filter((e) => e.appliesToSpellAttacks).reduce((sum, e) => sum + e.attackBonus, 0);
}

/** Same idea as activeEffectSpellAttackDice, for bonus damage dice (a Hex-alike custom spell
 * buff) -- rolled as extra lines on a spell's own attack, same shape activeEffectDamageDice
 * already returns for AttackRollControl. */
export function activeEffectSpellDamageDice(sheet: Dnd5eSheetData): ActiveEffect[] {
  return sheet.activeEffects.filter((e) => e.appliesToSpellAttacks && e.damageDice.trim() !== "");
}

/** Attack bonus = ability modifier + proficiency bonus (always proficient) + magic bonus + feat
 * attack bonuses + active buff effects' flat attack bonuses. */
export function attackBonus(sheet: Dnd5eSheetData, attack: { ability: Dnd5eAbility; magicBonus: number }): number {
  return (
    abilityModifier(effectiveAbilityScore(sheet, attack.ability)) +
    proficiencyBonus(sheet.level) +
    attack.magicBonus +
    featBonusTotal(sheet, "attackBonus") +
    activeEffectAttackBonus(sheet)
  );
}

/** Everything added to a weapon attack's damage roll besides the dice themselves (#182) --
 * ability modifier + the attack's own magic bonus + feat flat damage bonus + active-effect flat
 * damage bonus + any damageAbilityBonus feat (Agonizing-Blast-style). Extracted out of the
 * Attacks section's inline computation (Dnd5eSheet.tsx) so the Companion panel's Echo attacks
 * (which mirror the character's own weapon attacks exactly, per Unleash Incarnation's RAW) can
 * reuse the identical math instead of duplicating it. */
export function attackDamageBonus(sheet: Dnd5eSheetData, attack: { ability: Dnd5eAbility; magicBonus: number }): number {
  return (
    abilityModifier(effectiveAbilityScore(sheet, attack.ability)) +
    attack.magicBonus +
    featBonusTotal(sheet, "damageBonus") +
    activeEffectDamageBonus(sheet) +
    featDamageAbilityBonus(sheet)
  );
}

export function passiveScore(sheet: Dnd5eSheetData, skillId: string): number {
  return 10 + skillBonus(sheet, skillId);
}

export function spellSaveDCForAbility(sheet: Dnd5eSheetData, ability: Dnd5eAbility | ""): number | null {
  if (!ability) return null;
  return (
    8 + proficiencyBonus(sheet.level) + abilityModifier(effectiveAbilityScore(sheet, ability)) + featBonusTotal(sheet, "spellDCBonus")
  );
}

export function spellAttackBonusForAbility(sheet: Dnd5eSheetData, ability: Dnd5eAbility | ""): number | null {
  if (!ability) return null;
  return (
    proficiencyBonus(sheet.level) +
    abilityModifier(effectiveAbilityScore(sheet, ability)) +
    featBonusTotal(sheet, "spellAttackBonus") +
    activeEffectSpellAttackBonus(sheet)
  );
}

export function spellSaveDC(sheet: Dnd5eSheetData): number | null {
  return spellSaveDCForAbility(sheet, sheet.spellcastingAbility);
}

export function spellAttackBonus(sheet: Dnd5eSheetData): number | null {
  return spellAttackBonusForAbility(sheet, sheet.spellcastingAbility);
}

/** Concentration save DC after taking `damage`: DC 10, or half the damage taken, whichever is
 * higher (PHB 203). The save itself is a plain Constitution save. */
export function concentrationSaveDC(damage: number): number {
  return Math.max(10, Math.floor(Math.max(0, damage) / 2));
}

/**
 * Max HP per RAW: sum of hit die rolls/averages (CON excluded) plus level × current CON
 * modifier, plus any feat/feature hpBonusPerLevel (#182, Tough's +2/level) -- recalculated fresh
 * from the current CON mod and level, so it's always correct even after CON changes
 * retroactively (ASI, equipped item, feature), unlike a running total that bakes in whatever CON
 * mod happened to apply at each individual level-up.
 */
export function computeHpMax(sheet: Dnd5eSheetData): number {
  const diceSum = sheet.hpDiceHistory.reduce((sum, v) => sum + v, 0);
  return diceSum + sheet.level * abilityModifier(effectiveAbilityScore(sheet, "con")) + effectiveHpBonus(sheet);
}

/** What applying damage or healing works out to (#173). Pure -- the caller decides what to write
 * back, so the same math can drive the sheet's own panel and (later) anything else that damages a
 * character. Every field is the *resulting* state or a thing that happened, never a delta to apply
 * on top of something else. */
export interface HpChange {
  /** HP after the change, floored at 0 -- 5e has no negative hit points. */
  hpCurrent: number;
  /** Temp HP after the change. */
  tempHp: number;
  /** How much of the damage the temp HP pool soaked (0 for healing). */
  tempAbsorbed: number;
  /** Real HP actually lost or gained -- what a concentration save is computed from, and what the
   * "you took N" message should report. Excludes anything temp HP absorbed. */
  hpDelta: number;
  /** Death-save failures this damage *adds* (PHB 197: taking damage at 0 HP is one failure, or
   * two from a critical hit). Never set by healing, and never set alongside `died`. */
  deathSaveFailures: number;
  /** True when the character dropped to exactly 0 from above it -- unconscious, and (since
   * unconscious is incapacitated) concentration ends outright rather than getting a save. */
  droppedToZero: boolean;
  /** Massive damage: the leftover after hitting 0 met or exceeded max HP, or damage landed on an
   * already-0 character and met or exceeded max HP (PHB 197). Instant death, no save. */
  died: boolean;
  /** True when healing brought a character up from 0 -- death saves reset (PHB 197). */
  revived: boolean;
}

/** Applies `damage` to a character, spending temporary hit points first (PHB 198) and applying
 * 5e's instant-death and damage-at-0 rules (PHB 197). `isCrit` only matters at 0 HP, where a
 * critical hit costs two death-save failures instead of one. */
export function applyDamage(opts: {
  hpCurrent: number;
  hpMax: number;
  tempHp: number;
  damage: number;
  isCrit?: boolean;
}): HpChange {
  const damage = Math.max(0, Math.floor(opts.damage));
  const tempAbsorbed = Math.min(Math.max(0, opts.tempHp), damage);
  const tempHp = Math.max(0, opts.tempHp) - tempAbsorbed;
  // Damage left after temp HP soaks its share -- everything below keys off this, not the raw
  // damage, so a fully-absorbed hit is genuinely a no-op (no save, no death-save failure).
  const afterTemp = damage - tempAbsorbed;
  const base: HpChange = {
    hpCurrent: Math.max(0, opts.hpCurrent),
    tempHp,
    tempAbsorbed,
    hpDelta: 0,
    deathSaveFailures: 0,
    droppedToZero: false,
    died: false,
    revived: false,
  };
  if (afterTemp === 0) return base;

  if (opts.hpCurrent <= 0) {
    // Already down: no HP left to lose, so this is purely a death-save (or instant-death) event.
    if (afterTemp >= opts.hpMax) return { ...base, died: true };
    return { ...base, deathSaveFailures: opts.isCrit ? 2 : 1 };
  }

  const remaining = opts.hpCurrent - afterTemp;
  if (remaining > 0) return { ...base, hpCurrent: remaining, hpDelta: -afterTemp };

  // Reduced to 0. `-remaining` is the damage that carried past 0 -- instant death when it alone
  // meets or exceeds max HP, otherwise just unconscious.
  return { ...base, hpCurrent: 0, hpDelta: -opts.hpCurrent, droppedToZero: true, died: -remaining >= opts.hpMax };
}

/** Applies healing, capped at max HP. Healing never touches temporary hit points (PHB 198: they
 * aren't hit points and can't be restored by healing), and any healing from 0 restores
 * consciousness, which resets death saves (PHB 197). */
export function applyHealing(opts: { hpCurrent: number; hpMax: number; tempHp: number; healing: number }): HpChange {
  const healing = Math.max(0, Math.floor(opts.healing));
  const from = Math.max(0, opts.hpCurrent);
  const hpCurrent = Math.min(opts.hpMax, from + healing);
  return {
    hpCurrent,
    tempHp: Math.max(0, opts.tempHp),
    tempAbsorbed: 0,
    hpDelta: hpCurrent - from,
    deathSaveFailures: 0,
    droppedToZero: false,
    died: false,
    revived: from === 0 && hpCurrent > 0,
  };
}

export function totalInventoryWeight(sheet: Dnd5eSheetData): number {
  return sheet.items.reduce((sum, item) => sum + item.quantity * item.weight, 0);
}

export type Currency = z.infer<typeof currencySchema>;

/** Total wealth in copper pieces (1cp=1, 1sp=10, 1ep=50, 1gp=100, 1pp=1000). */
export function currencyToCopper(currency: Currency): number {
  return currency.pp * 1000 + currency.gp * 100 + currency.ep * 50 + currency.sp * 10 + currency.cp;
}

/** Re-normalizes a copper total into denominations, greedy largest-first (like making change). */
export function copperToCurrency(totalCopper: number): Currency {
  let remaining = Math.max(0, Math.round(totalCopper));
  const pp = Math.floor(remaining / 1000);
  remaining -= pp * 1000;
  const gp = Math.floor(remaining / 100);
  remaining -= gp * 100;
  const ep = Math.floor(remaining / 50);
  remaining -= ep * 50;
  const sp = Math.floor(remaining / 10);
  remaining -= sp * 10;
  return { pp, gp, ep, sp, cp: remaining };
}

/** True for non-5e systems (no status concept) and 5e characters with status "active". */
export function characterIsActive(character: { system: string; sheetData: unknown }): boolean {
  if (character.system !== "dnd5e") return true;
  const status = (character.sheetData as Partial<Dnd5eSheetData> | null)?.status;
  return status === undefined || status === "active";
}

export const DND5E_CONDITION_LABELS: Record<Dnd5eCondition, string> = {
  blinded: "Blinded",
  charmed: "Charmed",
  deafened: "Deafened",
  frightened: "Frightened",
  grappled: "Grappled",
  incapacitated: "Incapacitated",
  invisible: "Invisible",
  paralyzed: "Paralyzed",
  petrified: "Petrified",
  poisoned: "Poisoned",
  prone: "Prone",
  restrained: "Restrained",
  stunned: "Stunned",
  unconscious: "Unconscious",
};

/** Condition tags as shown on the initiative tracker combatant row. */
export function conditionTags(sheet: Dnd5eSheetData): string[] {
  const tags = sheet.conditions.map((c) => DND5E_CONDITION_LABELS[c]);
  if (sheet.exhaustionLevel > 0) tags.push(`Exhaustion ${sheet.exhaustionLevel}`);
  return tags;
}

export const DND5E_STANDARD_ARRAY = [15, 14, 13, 12, 10, 8];

// PHB point-buy cost per score (27-point budget, scores 8-15)
export const DND5E_POINT_BUY_COSTS: Record<number, number> = {
  8: 0,
  9: 1,
  10: 2,
  11: 3,
  12: 4,
  13: 5,
  14: 7,
  15: 9,
};
export const DND5E_POINT_BUY_BUDGET = 27;

export function pointBuyTotal(abilities: Record<Dnd5eAbility, number>): number {
  return DND5E_ABILITIES.reduce((sum, a) => sum + (DND5E_POINT_BUY_COSTS[abilities[a]] ?? 0), 0);
}

export function classHitDie(className: string): number | null {
  const cls = DND5E_CLASSES.find((c) => c.name.toLowerCase() === className.trim().toLowerCase());
  return cls?.hitDie ?? null;
}

export function emptyDnd5eSheet(): Dnd5eSheetData {
  return dnd5eSheetSchema.parse({ abilities: {} });
}

export const dnd5eSystem = {
  id: "dnd5e" as const,
  name: "D&D 5e",
  schema: dnd5eSheetSchema,
  emptySheet: emptyDnd5eSheet,
};
