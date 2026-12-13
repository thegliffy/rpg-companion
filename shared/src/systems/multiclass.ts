// D&D 5e multiclassing (PHB). A single class keeps using that class's own tables.
// Two or more classes share the multiclass spellcaster table; Warlock Pact Magic
// stays its own pool. Hit dice are kept per die size. Proficiency bonus uses the
// total character level, which the sheet stores on `level`.
import {
  DND5E_ABILITIES,
  DND5E_CLASSES,
  characterClasses,
  classHitDie,
  effectiveAbilityScore,
  formatClassBreakdown,
  type ClassLevel,
  type Dnd5eAbility,
  type Dnd5eSheetData,
  type HitDicePool,
} from "./dnd5e.js";
import { classLevelEntry, expectedSlots, martialLevelEntry, normalizeClassId, type MartialLevelEntry } from "./class-progression.js";

export type CasterShare = "full" | "half" | "third" | "pact" | "none";

const FULL_CASTERS = new Set(["bard", "cleric", "druid", "sorcerer", "wizard"]);
const HALF_CASTERS = new Set(["paladin", "ranger"]);

function compact(name: string): string {
  return name.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** How this class contributes to the multiclass spell-slot table. Pact Magic is separate. */
export function casterShare(className: string, subclass = ""): CasterShare {
  const id = normalizeClassId(className);
  if (id === "warlock") return "pact";
  if (FULL_CASTERS.has(id)) return "full";
  if (HALF_CASTERS.has(id)) return "half";
  const sub = compact(subclass);
  if (id === "fighter" && sub === "eldritchknight") return "third";
  if (id === "rogue" && sub === "arcanetrickster") return "third";
  return "none";
}

/** Combined caster level for the multiclass spellcaster table.
 * Full casters add their level, paladin and ranger add half (rounded down, per class),
 * Eldritch Knight and Arcane Trickster add one third (rounded down). Warlock adds nothing. */
export function multiclassCasterLevel(classes: ClassLevel[]): number {
  let total = 0;
  for (const entry of classes) {
    const share = casterShare(entry.name, entry.subclass);
    if (share === "full") total += entry.level;
    else if (share === "half") total += Math.floor(entry.level / 2);
    else if (share === "third") total += Math.floor(entry.level / 3);
  }
  return Math.min(20, total);
}

/** Full-caster spell slots at a caster level. This is the multiclass spellcaster table. */
export function fullCasterSlots(casterLevel: number): Record<number, number> {
  if (casterLevel <= 0) return {};
  return expectedSlots("wizard", Math.min(20, casterLevel));
}

export interface PactMagicSlots {
  slotLevel: number;
  total: number;
}

/** Warlock Pact Magic: one slot level, a count of slots, from the warlock table alone. */
export function pactMagicForLevel(warlockLevel: number): PactMagicSlots | null {
  if (warlockLevel <= 0) return null;
  const slots = expectedSlots("warlock", Math.min(20, warlockLevel));
  const levels = Object.entries(slots).filter(([, count]) => count > 0);
  if (levels.length === 0) return null;
  const [level, total] = levels[levels.length - 1];
  return { slotLevel: Number(level), total };
}

export function levelInClass(sheet: Pick<Dnd5eSheetData, "class" | "subclass" | "level" | "classes">, className: string): number {
  const id = normalizeClassId(className);
  return characterClasses(sheet)
    .filter((c) => normalizeClassId(c.name) === id)
    .reduce((sum, c) => sum + c.level, 0);
}

export interface SpellcastingPools {
  /** Multiclass (or single-class non-warlock) spell slots, keyed by slot level. */
  spell: Record<number, number>;
  pact: PactMagicSlots | null;
}

/** Spell slots for these classes. One class uses that class's own table (a paladin 5
 * is not a 2nd-level wizard). Two or more use the multiclass table, plus Pact Magic
 * when a warlock level is present. */
export function spellcastingForClasses(classes: ClassLevel[]): SpellcastingPools {
  const warlockLevel = classes
    .filter((c) => normalizeClassId(c.name) === "warlock")
    .reduce((sum, c) => sum + c.level, 0);
  const pact = pactMagicForLevel(warlockLevel);
  if (classes.length === 0) return { spell: {}, pact: null };
  if (classes.length === 1) {
    const only = classes[0];
    if (normalizeClassId(only.name) === "warlock") return { spell: {}, pact };
    if (casterShare(only.name, only.subclass) === "third") {
      return { spell: fullCasterSlots(Math.floor(only.level / 3)), pact: null };
    }
    return { spell: expectedSlots(only.name, only.level), pact: null };
  }
  return { spell: fullCasterSlots(multiclassCasterLevel(classes)), pact };
}

export type SpellSlotState = Dnd5eSheetData["spellSlots"][number];

function slotPool(slot: SpellSlotState): "spell" | "pact" {
  return slot.pool === "pact" ? "pact" : "spell";
}

function withAvailability(previous: SpellSlotState | undefined, level: number, total: number, pool: "spell" | "pact"): SpellSlotState {
  if (!previous || previous.level !== level) return { level, total, available: total, pool };
  const gained = Math.max(0, total - previous.total);
  return { level, total, available: Math.min(total, previous.available + gained), pool };
}

/** Rebuild slot totals from the class list, keeping unspent slots when the slot level didn't change.
 * A Pact Magic level change replaces the old pact slots (they don't linger at the previous level). */
export function rebuildSpellSlots(existing: SpellSlotState[], classes: ClassLevel[]): SpellSlotState[] {
  const { spell, pact } = spellcastingForClasses(classes);
  const next: SpellSlotState[] = [];
  for (const [levelText, total] of Object.entries(spell)) {
    if (!total) continue;
    const level = Number(levelText);
    const previous = existing.find((slot) => slot.level === level && slotPool(slot) === "spell");
    next.push(withAvailability(previous, level, total, "spell"));
  }
  if (pact) {
    let previous = existing.find((slot) => slotPool(slot) === "pact");
    if (!previous && Object.keys(spell).length === 0) {
      previous = existing.find((slot) => slotPool(slot) === "spell");
    }
    next.push(withAvailability(previous, pact.slotLevel, pact.total, "pact"));
  }
  return next.sort((a, b) => {
    if (slotPool(a) !== slotPool(b)) return slotPool(a) === "spell" ? -1 : 1;
    return a.level - b.level;
  });
}

export function spellSlotLabel(slot: SpellSlotState, mixedPools: boolean): string {
  const ordinalLevel = `${slot.level}${slot.level === 1 ? "st" : slot.level === 2 ? "nd" : slot.level === 3 ? "rd" : "th"}`;
  if (slotPool(slot) === "pact" && mixedPools) return `Pact Magic (${ordinalLevel})`;
  return `${ordinalLevel}-level slots`;
}

/** Hit dice actually tracked. An empty `hitDicePools` is one die: the class's, counted by hitDiceTotal. */
export function effectiveHitDicePools(sheet: Pick<Dnd5eSheetData, "class" | "subclass" | "level" | "classes" | "hitDice" | "hitDiceTotal" | "hitDiceAvailable" | "hitDicePools">): HitDicePool[] {
  if (sheet.hitDicePools.length > 0) return sheet.hitDicePools.map((pool) => ({ ...pool }));
  const sides = classHitDie(characterClasses(sheet)[0]?.name ?? sheet.class) ?? inferHitDieSides(sheet.hitDice) ?? 8;
  return [{ sides, total: sheet.hitDiceTotal, available: sheet.hitDiceAvailable }];
}

function inferHitDieSides(text: string): number | null {
  const match = /d(\d+)/i.exec(text);
  if (!match) return null;
  const sides = Number(match[1]);
  return [4, 6, 8, 10, 12, 20].includes(sides) ? sides : null;
}

/** "5d10 + 2d6", or "5 × d10" when there is a single die and `style` is "times". */
export function formatHitDicePools(pools: Pick<HitDicePool, "sides" | "total">[], style: "times" | "sum" = "sum"): string {
  const present = [...pools].filter((pool) => pool.total > 0).sort((a, b) => b.sides - a.sides);
  if (present.length === 0) return "";
  if (present.length === 1 && style === "times") return `${present[0].total} × d${present[0].sides}`;
  return present.map((pool) => `${pool.total}d${pool.sides}`).join(" + ");
}

/** Add one hit die of `sides`, creating that pool if this class's die is new.
 * A single-class sheet stores a count but not the die. Leveling that same class keeps the count
 * on `sides`. Adding a different class leaves the old count on the old class's die. */
export function grantHitDie(
  sheet: Pick<Dnd5eSheetData, "class" | "subclass" | "level" | "classes" | "hitDice" | "hitDiceTotal" | "hitDiceAvailable" | "hitDicePools">,
  sides: number,
): Pick<Dnd5eSheetData, "hitDicePools" | "hitDice" | "hitDiceTotal" | "hitDiceAvailable"> {
  let pools: HitDicePool[];
  if (sheet.hitDicePools.length > 0) {
    pools = sheet.hitDicePools.map((pool) => ({ ...pool }));
  } else if (characterClasses(sheet).length <= 1) {
    const owned = classHitDie(characterClasses(sheet)[0]?.name ?? sheet.class) ?? inferHitDieSides(sheet.hitDice) ?? sides;
    pools =
      owned === sides
        ? [{ sides, total: sheet.hitDiceTotal, available: sheet.hitDiceAvailable }]
        : [
            { sides: owned, total: sheet.hitDiceTotal, available: sheet.hitDiceAvailable },
            { sides, total: 0, available: 0 },
          ];
  } else {
    pools = effectiveHitDicePools(sheet);
  }
  const pool = pools.find((entry) => entry.sides === sides);
  if (pool) {
    pool.total += 1;
    pool.available += 1;
  } else {
    pools.push({ sides, total: 1, available: 1 });
  }
  pools.sort((a, b) => b.sides - a.sides);
  const total = pools.reduce((sum, entry) => sum + entry.total, 0);
  const available = pools.reduce((sum, entry) => sum + entry.available, 0);
  return {
    hitDicePools: pools,
    hitDice: formatHitDicePools(pools, "sum"),
    hitDiceTotal: total,
    hitDiceAvailable: available,
  };
}

/** Regain `amount` hit dice, largest die first, without exceeding each pool's total. */
export function recoverHitDicePools(pools: HitDicePool[], amount: number): HitDicePool[] {
  const next = pools.map((pool) => ({ ...pool })).sort((a, b) => b.sides - a.sides);
  let left = amount;
  for (const pool of next) {
    if (left <= 0) break;
    const room = Math.max(0, pool.total - pool.available);
    const gain = Math.min(room, left);
    pool.available += gain;
    left -= gain;
  }
  return next.sort((a, b) => b.sides - a.sides);
}

export function spendHitDice(pools: HitDicePool[], sides: number, count: number): HitDicePool[] {
  return pools.map((pool) =>
    pool.sides === sides ? { ...pool, available: Math.max(0, pool.available - count) } : pool,
  );
}

/** Merge martial progression across classes. Extra Attack does not stack: the higher value wins.
 * Rage, Ki, Action Surge, and the rest come from the class that grants them, at that class's level. */
export function aggregateMartial(classes: ClassLevel[]): MartialLevelEntry | null {
  const entries = classes
    .map((entry) => martialLevelEntry(entry.name, entry.level))
    .filter((entry): entry is MartialLevelEntry => entry !== null);
  if (entries.length === 0) return null;
  const merged: MartialLevelEntry = { level: Math.max(...entries.map((entry) => entry.level)) };
  for (const entry of entries) {
    if (entry.extraAttacks) merged.extraAttacks = Math.max(merged.extraAttacks ?? 0, entry.extraAttacks);
    if (entry.actionSurges) merged.actionSurges = Math.max(merged.actionSurges ?? 0, entry.actionSurges);
    if (entry.indomitableUses) merged.indomitableUses = Math.max(merged.indomitableUses ?? 0, entry.indomitableUses);
    if (entry.rageCount) {
      merged.rageCount = entry.rageCount === -1 || merged.rageCount === -1 ? -1 : Math.max(merged.rageCount ?? 0, entry.rageCount);
    }
    if (entry.rageDamageBonus) merged.rageDamageBonus = Math.max(merged.rageDamageBonus ?? 0, entry.rageDamageBonus);
    if (entry.brutalCriticalDice) merged.brutalCriticalDice = Math.max(merged.brutalCriticalDice ?? 0, entry.brutalCriticalDice);
    if (entry.sneakAttack) merged.sneakAttack = entry.sneakAttack;
    if (entry.martialArts) merged.martialArts = entry.martialArts;
    if (entry.kiPoints) merged.kiPoints = Math.max(merged.kiPoints ?? 0, entry.kiPoints);
    if (entry.unarmoredMovement) merged.unarmoredMovement = Math.max(merged.unarmoredMovement ?? 0, entry.unarmoredMovement);
    if (entry.auraRange) merged.auraRange = Math.max(merged.auraRange ?? 0, entry.auraRange);
    if (entry.favoredEnemies) merged.favoredEnemies = Math.max(merged.favoredEnemies ?? 0, entry.favoredEnemies);
    if (entry.favoredTerrain) merged.favoredTerrain = Math.max(merged.favoredTerrain ?? 0, entry.favoredTerrain);
  }
  return merged;
}

/** Class-feature names gained at exactly `level` (not the running total). */
export function featuresAtExactLevel(className: string, level: number): string[] {
  const entry = classLevelEntry(className, level);
  if (!entry || entry.level !== level) return [];
  return entry.features ?? [];
}

export interface LeveledClass {
  name: string;
  subclass: string;
  fromLevel: number;
  toLevel: number;
  isNew: boolean;
}

/** Which class gained a level between two sheets, if one did. */
export function detectLeveledClass(
  before: Pick<Dnd5eSheetData, "class" | "subclass" | "level" | "classes">,
  after: Pick<Dnd5eSheetData, "class" | "subclass" | "level" | "classes">,
): LeveledClass | null {
  const previous = characterClasses(before);
  const next = characterClasses(after);
  for (const entry of next) {
    const old = previous.find((c) => normalizeClassId(c.name) === normalizeClassId(entry.name));
    if (!old) {
      return { name: entry.name, subclass: entry.subclass, fromLevel: 0, toLevel: entry.level, isNew: true };
    }
    if (entry.level !== old.level) {
      return { name: entry.name, subclass: entry.subclass, fromLevel: old.level, toLevel: entry.level, isNew: false };
    }
  }
  return null;
}

interface ProficiencyGrant {
  armor: string[];
  weapons: string[];
  tools: string[];
  skill?: string;
}

// PHB "Proficiencies" column of the multiclass table. Saving throws are never gained.
const MULTICLASS_PROFICIENCIES: Record<string, ProficiencyGrant> = {
  barbarian: { armor: ["Shields"], weapons: ["Simple weapons", "Martial weapons"], tools: [] },
  bard: { armor: ["Light armor"], weapons: [], tools: ["One musical instrument of your choice"], skill: "one skill of your choice" },
  cleric: { armor: ["Light armor", "Medium armor", "Shields"], weapons: [], tools: [] },
  druid: { armor: ["Light armor", "Medium armor", "Shields (nonmetal)"], weapons: [], tools: [] },
  fighter: { armor: ["Light armor", "Medium armor", "Shields"], weapons: ["Simple weapons", "Martial weapons"], tools: [] },
  monk: { armor: [], weapons: ["Simple weapons", "Shortswords"], tools: [] },
  paladin: { armor: ["Light armor", "Medium armor", "Shields"], weapons: ["Simple weapons", "Martial weapons"], tools: [] },
  ranger: {
    armor: ["Light armor", "Medium armor", "Shields"],
    weapons: ["Simple weapons", "Martial weapons"],
    tools: [],
    skill: "one skill from the ranger list",
  },
  rogue: { armor: ["Light armor"], weapons: [], tools: ["Thieves' tools"], skill: "one skill from the rogue list" },
  sorcerer: { armor: [], weapons: [], tools: [] },
  warlock: { armor: ["Light armor"], weapons: ["Simple weapons"], tools: [] },
  wizard: { armor: [], weapons: [], tools: [] },
};

/** Proficiency lines gained by taking a first level in a class you didn't already have. */
export function multiclassProficiencyLines(className: string): string[] {
  const grant = MULTICLASS_PROFICIENCIES[normalizeClassId(className)];
  const display = DND5E_CLASSES.find((c) => c.name.toLowerCase() === className.trim().toLowerCase())?.name ?? className.trim();
  if (!grant) {
    return [`Multiclass ${display} — no added armor, weapon, or tool proficiencies. Saving throw proficiencies are not gained.`];
  }
  const parts: string[] = [];
  if (grant.armor.length > 0) parts.push(`Armor: ${grant.armor.join(", ")}`);
  if (grant.weapons.length > 0) parts.push(`Weapons: ${grant.weapons.join(", ")}`);
  if (grant.tools.length > 0) parts.push(`Tools: ${grant.tools.join(", ")}`);
  if (grant.skill) parts.push(`Skills: ${grant.skill}`);
  const body = parts.length > 0 ? parts.join("; ") : "no added armor, weapon, or tool proficiencies";
  return [`Multiclass ${display} — ${body}. Saving throw proficiencies are not gained.`];
}

export interface MulticlassPrerequisite {
  className: string;
  requirement: string;
  met: boolean;
}

type AbilityScores = Record<Dnd5eAbility, number>;

const MULTICLASS_PREREQUISITES: Record<string, { requirement: string; met: (scores: AbilityScores) => boolean }> = {
  barbarian: { requirement: "Strength 13", met: (s) => s.str >= 13 },
  bard: { requirement: "Charisma 13", met: (s) => s.cha >= 13 },
  cleric: { requirement: "Wisdom 13", met: (s) => s.wis >= 13 },
  druid: { requirement: "Wisdom 13", met: (s) => s.wis >= 13 },
  fighter: { requirement: "Strength 13 or Dexterity 13", met: (s) => s.str >= 13 || s.dex >= 13 },
  monk: { requirement: "Dexterity 13 and Wisdom 13", met: (s) => s.dex >= 13 && s.wis >= 13 },
  paladin: { requirement: "Strength 13 and Charisma 13", met: (s) => s.str >= 13 && s.cha >= 13 },
  ranger: { requirement: "Dexterity 13 and Wisdom 13", met: (s) => s.dex >= 13 && s.wis >= 13 },
  rogue: { requirement: "Dexterity 13", met: (s) => s.dex >= 13 },
  sorcerer: { requirement: "Charisma 13", met: (s) => s.cha >= 13 },
  warlock: { requirement: "Charisma 13", met: (s) => s.cha >= 13 },
  wizard: { requirement: "Intelligence 13", met: (s) => s.int >= 13 },
};

function displayClassName(className: string): string {
  return DND5E_CLASSES.find((c) => c.name.toLowerCase() === className.trim().toLowerCase())?.name ?? className.trim();
}

/** Prerequisites for every class the character would have after adding `newClassName`.
 * Shown as notes: a Dungeon Master can waive them, so they don't block the choice. */
export function multiclassPrerequisites(sheet: Dnd5eSheetData, newClassName: string): MulticlassPrerequisite[] {
  const scores = Object.fromEntries(DND5E_ABILITIES.map((ability) => [ability, effectiveAbilityScore(sheet, ability)])) as AbilityScores;
  const names = [...characterClasses(sheet).map((c) => c.name), newClassName];
  const seen = new Set<string>();
  const notes: MulticlassPrerequisite[] = [];
  for (const name of names) {
    const id = normalizeClassId(name);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const rule = MULTICLASS_PREREQUISITES[id];
    if (!rule) {
      notes.push({ className: displayClassName(name), requirement: "No published ability prerequisite", met: true });
      continue;
    }
    notes.push({ className: displayClassName(name), requirement: rule.requirement, met: rule.met(scores) });
  }
  return notes;
}

function appendProficiencyLines(existing: string, lines: string[]): string {
  const have = new Set(
    existing
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean),
  );
  const added = lines.filter((line) => !have.has(line));
  return [existing.trim(), ...added].filter(Boolean).join("\n");
}

export interface ClassAdvanceResult {
  classes: ClassLevel[];
  className: string;
  subclass: string;
  level: number;
  spellSlots: SpellSlotState[];
  hitDicePools: HitDicePool[];
  hitDice: string;
  hitDiceTotal: number;
  hitDiceAvailable: number;
  proficienciesText: string;
  leveled: LeveledClass;
  prerequisites: MulticlassPrerequisite[];
  proficiencyGrants: string[];
}

/** Apply one class level: an existing class grows, or a new class starts at 1.
 * Does not grant feature entries — the sheet adds those with their rules text. */
export function advanceCharacterClass(sheet: Dnd5eSheetData, className: string, hitDie: number): ClassAdvanceResult {
  const current = characterClasses(sheet);
  const id = normalizeClassId(className);
  const existing = current.find((c) => normalizeClassId(c.name) === id);
  const display = displayClassName(className);
  const classes: ClassLevel[] = existing
    ? current.map((c) => (normalizeClassId(c.name) === id ? { ...c, level: c.level + 1 } : { ...c }))
    : [...current, { name: display, subclass: "", level: 1 }];
  const leveled: LeveledClass = existing
    ? { name: display, subclass: existing.subclass, fromLevel: existing.level, toLevel: existing.level + 1, isNew: false }
    : { name: display, subclass: "", fromLevel: 0, toLevel: 1, isNew: true };
  const primary = classes[0];
  const dice = grantHitDie(sheet, hitDie);
  const proficiencyGrants = leveled.isNew ? multiclassProficiencyLines(display) : [];
  return {
    classes,
    className: primary?.name ?? display,
    subclass: primary?.subclass ?? "",
    level: Math.min(20, classes.reduce((sum, c) => sum + c.level, 0)),
    spellSlots: rebuildSpellSlots(sheet.spellSlots, classes),
    ...dice,
    proficienciesText: appendProficiencyLines(sheet.proficienciesText, proficiencyGrants),
    leveled,
    prerequisites: leveled.isNew ? multiclassPrerequisites(sheet, display) : [],
    proficiencyGrants,
  };
}

/** Class breakdown for a sheet, "Fighter 5 / Wizard 2". */
export function classBreakdown(sheet: Pick<Dnd5eSheetData, "class" | "subclass" | "level" | "classes">): string {
  return formatClassBreakdown(characterClasses(sheet));
}
