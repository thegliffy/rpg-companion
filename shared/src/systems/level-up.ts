// What a level-up changed, as a structured before → after report. Pure: the sheet UI
// renders it, and the tests lock the numbers to the same helpers the sheet already uses
// (computeHpMax, proficiency, saves, skills, spell DCs, class tables).
import {
  DND5E_ABILITIES,
  DND5E_ABILITY_NAMES,
  DND5E_SKILLS,
  abilityModifier,
  attackBonus,
  characterClasses,
  classHitDie,
  computeHpMax,
  effectiveAbilityScore,
  effectiveAC,
  effectiveDarkvision,
  effectiveSpeed,
  formatClassBreakdown,
  formatModifier,
  initiativeBonus,
  isSaveProficient,
  isSkillProficient,
  passiveScore,
  proficiencyBonus,
  saveBonus,
  skillBonus,
  spellAttackBonus,
  spellSaveDC,
  type Dnd5eSheetData,
  type EffectEntry,
} from "./dnd5e.js";
import {
  casterTypeForClass,
  classLevelEntry,
  eldritchBlastBeams,
  expectedCantripsKnown,
  expectedInvocationsKnown,
  expectedSpellsKnown,
  martialFeatureLines,
  martialResourcePools,
  maxPreparedSpells,
  normalizeClassId,
  preparedCasterAbility,
  unlockedArcanumTiers,
  usesSpellbook,
} from "./class-progression.js";
import { detectLeveledClass, levelInClass, spellSlotLabel } from "./multiclass.js";
import { cantripScaleMultiplier, scaledCantripDamage } from "./srd-spell-scaling.js";
import { SRD_SPELLS, type SrdSpell } from "./srd-spells.js";
import { classFeatureDescription } from "./srd-class-features.js";
import { INVOCATION_PREFIX } from "./srd-invocations.js";

export interface LevelUpRow {
  label: string;
  before: string;
  after: string;
  note?: string;
}

export type LevelUpFeatureSource = "class" | "subclass" | "feat" | "invocation";

export interface LevelUpFeature {
  name: string;
  description: string;
  kind: "new" | "upgraded";
  source: LevelUpFeatureSource;
}

export interface LevelUpSection {
  id: "level" | "hp" | "abilities" | "derived" | "features" | "spellcasting" | "resources" | "proficiencies";
  title: string;
  rows: LevelUpRow[];
  features?: LevelUpFeature[];
  notes?: string[];
}

export interface LevelUpPending {
  hp?: boolean;
  asi?: boolean;
  wizardSpells?: boolean;
  invocation?: boolean;
  pactBoon?: boolean;
  feat?: boolean;
  /** The celebration is open, but the player hasn't chosen which class gains the level. */
  classChoice?: boolean;
}

export interface LevelUpResourceSnap {
  label: string;
  max: number;
  note?: string;
}

export interface LevelUpSummaryInput {
  before: Dnd5eSheetData;
  after: Dnd5eSheetData;
  /** Hit die sides when the class isn't a known SRD class. */
  hitDie?: number;
  /**
   * Stored HP columns live outside the sheet. Pass them so the headline matches the
   * character row. While the hit die is still unchosen, `pending.hp` keeps the row pending
   * even if `afterMax` was already supplied.
   */
  hp?: {
    beforeMax: number;
    afterMax: number;
    diceGain?: number;
    method?: "roll" | "average";
    breakdown?: string;
  };
  /** Resource pools the sheet is tracking (includes homebrew). Omit to derive SRD martial pools. */
  resources?: { before: LevelUpResourceSnap[]; after: LevelUpResourceSnap[] };
  /** Martial feature lines ("Sneak Attack: 3d6"). Omit to derive them from the SRD tables. */
  martialLines?: { before: string[]; after: string[] };
  /** Extra description text keyed by feature name, used when the sheet entry's own text is blank. */
  featureDescriptions?: Record<string, string>;
  pending?: LevelUpPending;
}

export interface LevelUpSummary {
  fromLevel: number;
  toLevel: number;
  className: string;
  subclassName: string;
  headline: string;
  highlights: string[];
  sections: LevelUpSection[];
  pending: Required<LevelUpPending>;
  complete: boolean;
}

const PACT_BOONS: Record<string, { name: string; description: string }> = {
  chain: {
    name: "Pact of the Chain",
    description:
      "You learn the find familiar spell and can cast it as a ritual. When you cast it, you can choose an imp, pseudodragon, quasit, or sprite as the familiar's form.",
  },
  blade: {
    name: "Pact of the Blade",
    description:
      "You can use your action to create a pact weapon in your empty hand, or bond a magic weapon you are holding so you can summon it from any plane. You are proficient with the weapon while you wield it.",
  },
  tome: {
    name: "Pact of the Tome",
    description:
      "Your patron gives you a Book of Shadows. It holds three cantrips of your choice from any class's spell list, and while the book is on your person you can cast those cantrips at will.",
  },
};

const FEAT_BLURBS: Record<string, string> = {
  grappler:
    "You have advantage on attack rolls against a creature you are grappling. You can use an action to try to pin a creature grappled by you; if you succeed, you and the creature are both restrained until the grapple ends.",
};

function ordinal(n: number): string {
  const teen = n % 100;
  if (teen >= 11 && teen <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

function featureStem(name: string): string {
  return name.replace(/\s*\([^)]*\)\s*$/, "").trim().toLowerCase();
}

function featuresAtLevel(className: string, level: number): string[] {
  const entry = classLevelEntry(className, level);
  if (!entry || entry.level !== level) return [];
  return entry.features ?? [];
}

function classFeaturesBetween(className: string, fromLevel: number, toLevel: number): string[] {
  const names: string[] = [];
  for (let level = fromLevel + 1; level <= toLevel; level++) {
    names.push(...featuresAtLevel(className, level));
  }
  return names;
}

function lookupDescription(name: string, own: string, extras?: Record<string, string>): string {
  const trimmed = own.trim();
  if (trimmed) return trimmed;
  const extra = extras?.[name.trim().toLowerCase()]?.trim() || extras?.[name]?.trim();
  if (extra) return extra;
  return classFeatureDescription(name);
}

function describeBonuses(entry: EffectEntry): string {
  const parts: string[] = [];
  for (const ability of DND5E_ABILITIES) {
    const bonus = entry.abilityBonuses[ability];
    if (bonus) parts.push(`${formatModifier(bonus)} ${DND5E_ABILITY_NAMES[ability]}`);
  }
  if (entry.acBonus) parts.push(`${formatModifier(entry.acBonus)} AC`);
  if (entry.attackBonus) parts.push(`${formatModifier(entry.attackBonus)} to attacks`);
  if (entry.damageBonus) parts.push(`${formatModifier(entry.damageBonus)} damage`);
  if (entry.spellDCBonus) parts.push(`${formatModifier(entry.spellDCBonus)} spell save DC`);
  if (entry.spellAttackBonus) parts.push(`${formatModifier(entry.spellAttackBonus)} spell attacks`);
  if (entry.saveBonus) parts.push(`${formatModifier(entry.saveBonus)} to saving throws`);
  if (entry.initiativeBonus) parts.push(`${formatModifier(entry.initiativeBonus)} initiative`);
  if (entry.hpBonusPerLevel) parts.push(`${formatModifier(entry.hpBonusPerLevel)} HP per level`);
  if (entry.speedBonus) parts.push(`${formatModifier(entry.speedBonus)} ft. speed`);
  if (entry.skillProficiencies.length > 0) {
    const names = entry.skillProficiencies.map((id) => DND5E_SKILLS.find((s) => s.id === id)?.name ?? id);
    parts.push(`proficient in ${names.join(", ")}`);
  }
  if (entry.savingThrowProficiencies.length > 0) {
    const names = entry.savingThrowProficiencies.map((id) => DND5E_ABILITY_NAMES[id]);
    parts.push(`proficient in ${names.join(", ")} saves`);
  }
  if (entry.darkvisionFeet) parts.push(`darkvision ${entry.darkvisionFeet} ft.`);
  if (!parts.length) return "";
  return `Mechanical bonuses: ${parts.join(", ")}.`;
}

function withMechanics(description: string, entry: EffectEntry | undefined): string {
  if (!entry) return description;
  const bits = describeBonuses(entry);
  if (!bits) return description;
  return description ? `${description} ${bits}` : bits;
}

function findSrdSpell(spell: { srdId?: string; name: string }): SrdSpell | undefined {
  if (spell.srdId) {
    const id = spell.srdId.replace(/^custom-/, "");
    const byId = SRD_SPELLS.find((s) => s.id === spell.srdId || s.id === id);
    if (byId) return byId;
  }
  return SRD_SPELLS.find((s) => s.name.toLowerCase() === spell.name.trim().toLowerCase());
}

function slotTotals(sheet: Dnd5eSheetData): Map<string, number> {
  const mixed =
    sheet.spellSlots.some((slot) => slot.pool === "pact") &&
    sheet.spellSlots.some((slot) => (slot.pool ?? "spell") === "spell");
  const totals = new Map<string, number>();
  for (const slot of sheet.spellSlots) {
    const label = spellSlotLabel(slot, mixed);
    totals.set(label, (totals.get(label) ?? 0) + slot.total);
  }
  return totals;
}

function hitDiceText(sheet: Dnd5eSheetData, fallbackDie: number): string {
  if (sheet.hitDicePools.length > 1) {
    return sheet.hitDicePools
      .filter((pool) => pool.total > 0)
      .sort((a, b) => b.sides - a.sides)
      .map((pool) => `${pool.total}d${pool.sides}`)
      .join(" + ");
  }
  if (sheet.hitDicePools.length === 1) {
    const pool = sheet.hitDicePools[0];
    return `${pool.total} × d${pool.sides}`;
  }
  const sides = classHitDie(sheet.class) ?? fallbackDie;
  return `${sheet.hitDiceTotal} × d${sides}`;
}

function lineMap(lines: string[]): Map<string, string> {
  const mapped = new Map<string, string>();
  for (const line of lines) {
    const split = line.indexOf(":");
    if (split === -1) mapped.set(line.trim(), line.trim());
    else mapped.set(line.slice(0, split).trim(), line.slice(split + 1).trim());
  }
  return mapped;
}

function poolText(pool: LevelUpResourceSnap): string {
  const max = pool.max < 0 ? "Unlimited" : String(pool.max);
  return pool.note ? `${max} (${pool.note})` : max;
}

function addedLines(before: string, after: string): string[] {
  const old = new Set(
    before
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean),
  );
  return after
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !old.has(line));
}

function section(id: LevelUpSection["id"], title: string, rows: LevelUpRow[], extra?: Partial<LevelUpSection>): LevelUpSection | null {
  const features = extra?.features ?? [];
  const notes = (extra?.notes ?? []).filter(Boolean);
  if (rows.length === 0 && features.length === 0 && notes.length === 0) return null;
  return { id, title, rows, ...(features.length ? { features } : {}), ...(notes.length ? { notes } : {}) };
}

function levelSection(input: LevelUpSummaryInput, hitDie: number): LevelUpSection {
  const { before, after } = input;
  const rows: LevelUpRow[] = [
    { label: "Level", before: String(before.level), after: String(after.level) },
  ];
  const leveled = detectLeveledClass(before, after);
  const afterClasses = characterClasses(after);
  if (afterClasses.length > 1 || leveled?.isNew) {
    rows.push({
      label: "Classes",
      before: formatClassBreakdown(characterClasses(before)) || "—",
      after: formatClassBreakdown(afterClasses) || "—",
    });
  }
  rows.push({
    label: "Hit dice",
    before: hitDiceText(before, hitDie),
    after: hitDiceText(after, hitDie),
    note:
      before.hitDiceAvailable !== after.hitDiceAvailable
        ? `${before.hitDiceAvailable} available before, ${after.hitDiceAvailable} available now.`
        : undefined,
  });
  return { id: "level", title: "Level and hit dice", rows };
}

function hpSection(input: LevelUpSummaryInput, hitDie: number, pendingHp: boolean): LevelUpSection {
  const { before, after } = input;
  const conBefore = abilityModifier(effectiveAbilityScore(before, "con"));
  const conAfter = abilityModifier(effectiveAbilityScore(after, "con"));
  const beforeMax = input.hp?.beforeMax ?? computeHpMax(before);
  const storedAfter = input.hp?.afterMax ?? computeHpMax(after);
  const afterMax = pendingHp ? beforeMax : storedAfter;
  const delta = afterMax - beforeMax;
  const average = Math.floor(hitDie / 2) + 1;
  const notes: string[] = [];

  if (pendingHp) {
    notes.push(
      `Your hit die is a d${hitDie}. The average roll is ${average}. Constitution ${formatModifier(conAfter)} is added on top, so taking the average is about ${Math.max(1, average + conAfter)} hit points before extras such as Tough.`,
    );
    notes.push(
      "Max HP is the sum of every level's hit die (the roll or the average, Constitution not included) plus your level times your current Constitution modifier. A Constitution change later rewrites every level you have already gained.",
    );
  } else {
    const dieBit =
      input.hp?.diceGain !== undefined
        ? `This level's hit die ${input.hp.method === "average" ? "average" : "roll"} was ${input.hp.diceGain}${input.hp.breakdown ? ` (${input.hp.breakdown})` : ""}.`
        : `Your hit die is a d${hitDie}.`;
    if (conBefore === conAfter) {
      notes.push(
        `${dieBit} Constitution ${formatModifier(conAfter)} is added for the new level. Max HP stays equal to your hit dice plus your level times your current Constitution modifier, so a later Constitution change updates every level already gained.`,
      );
    } else {
      const levelsGained = Math.max(0, after.level - before.level);
      const fresh = conAfter * levelsGained;
      const retro = (conAfter - conBefore) * before.level;
      const freshClause =
        levelsGained === 0
          ? ""
          : ` The new modifier adds ${formatModifier(fresh)} for the ${levelsGained === 1 ? "level you just gained" : `${levelsGained} levels you just gained`} and ${formatModifier(retro)} retroactively across your previous ${before.level} level${before.level === 1 ? "" : "s"}.`;
      const sameLevelClause =
        levelsGained === 0
          ? ` That changes max HP by ${formatModifier(retro)} across your ${before.level} level${before.level === 1 ? "" : "s"}, because Constitution applies to every level.`
          : "";
      notes.push(
        `${dieBit} Constitution changed from ${formatModifier(conBefore)} to ${formatModifier(conAfter)}.${freshClause}${sameLevelClause}`,
      );
    }
  }

  const rows: LevelUpRow[] = [
    {
      label: "Max HP",
      before: String(beforeMax),
      after: pendingHp ? "Pending" : `${afterMax} (${formatModifier(delta)})`,
    },
  ];
  if (!pendingHp && conBefore !== conAfter) {
    rows.push({
      label: "Constitution modifier",
      before: formatModifier(conBefore),
      after: formatModifier(conAfter),
      note: "Applied to every level, not only the one you just gained.",
    });
  }
  return { id: "hp", title: "Hit points", rows, notes };
}

function abilitiesSection(input: LevelUpSummaryInput, pending: Required<LevelUpPending>): LevelUpSection | null {
  const { before, after } = input;
  const rows: LevelUpRow[] = [];
  for (const ability of DND5E_ABILITIES) {
    const scoreBefore = before.abilities[ability];
    const scoreAfter = after.abilities[ability];
    const modBefore = abilityModifier(effectiveAbilityScore(before, ability));
    const modAfter = abilityModifier(effectiveAbilityScore(after, ability));
    if (scoreBefore === scoreAfter && modBefore === modAfter) continue;
    const effectiveBefore = effectiveAbilityScore(before, ability);
    const effectiveAfter = effectiveAbilityScore(after, ability);
    const note =
      effectiveBefore !== scoreBefore || effectiveAfter !== scoreAfter
        ? `Effective score ${effectiveBefore} → ${effectiveAfter}, including items and features.`
        : undefined;
    rows.push({
      label: DND5E_ABILITY_NAMES[ability],
      before: `${scoreBefore} (${formatModifier(modBefore)})`,
      after: `${scoreAfter} (${formatModifier(modAfter)})`,
      note,
    });
  }

  const features: LevelUpFeature[] = [];
  for (const feat of after.feats) {
    if (before.feats.some((existing) => existing.id === feat.id)) continue;
    const blurb = feat.description.trim() || FEAT_BLURBS[feat.name.trim().toLowerCase()] || "";
    features.push({
      name: feat.name || "Feat",
      description: withMechanics(blurb, feat) || "A feat replaces the ability-score increase. Its bonuses, if any, are recorded on the feat.",
      kind: "new",
      source: "feat",
    });
  }

  const notes: string[] = [];
  if (pending.asi) {
    notes.push(
      "Choose +2 to one ability score, or +1 to two ability scores. Neither increase can raise a score above 20. You can take a feat instead, and the feat's bonuses apply immediately.",
    );
  } else if (pending.feat) {
    notes.push("Choose a feat in place of the ability-score increase. Its bonuses, spells, and hit-point effects apply as soon as you confirm it.");
  } else if (rows.length > 0) {
    const con = rows.find((row) => row.label === "Constitution");
    if (con) notes.push("Because Constitution changed, max HP above already includes the retroactive adjustment.");
  }

  return section("abilities", "Ability scores and feats", rows, { features, notes });
}

function derivedSection(input: LevelUpSummaryInput): LevelUpSection | null {
  const { before, after } = input;
  const rows: LevelUpRow[] = [];
  const pbBefore = proficiencyBonus(before.level);
  const pbAfter = proficiencyBonus(after.level);
  if (pbBefore !== pbAfter) {
    rows.push({
      label: "Proficiency bonus",
      before: formatModifier(pbBefore),
      after: formatModifier(pbAfter),
      note: "Proficiency bonus goes up at 5th, 9th, 13th, and 17th level. It raises attacks, proficient saves, proficient skills, spell save DC, and spell attack bonus.",
    });
  }

  const dcBefore = spellSaveDC(before);
  const dcAfter = spellSaveDC(after);
  if (dcBefore !== dcAfter) {
    rows.push({
      label: "Spell save DC",
      before: dcBefore === null ? "—" : String(dcBefore),
      after: dcAfter === null ? "—" : String(dcAfter),
    });
  }
  const atkBefore = spellAttackBonus(before);
  const atkAfter = spellAttackBonus(after);
  if (atkBefore !== atkAfter) {
    rows.push({
      label: "Spell attack bonus",
      before: atkBefore === null ? "—" : formatModifier(atkBefore),
      after: atkAfter === null ? "—" : formatModifier(atkAfter),
    });
  }

  const initBefore = initiativeBonus(before);
  const initAfter = initiativeBonus(after);
  if (initBefore !== initAfter) {
    rows.push({ label: "Initiative", before: formatModifier(initBefore), after: formatModifier(initAfter) });
  }
  const acBefore = effectiveAC(before);
  const acAfter = effectiveAC(after);
  if (acBefore !== acAfter) {
    rows.push({ label: "Armor Class", before: String(acBefore), after: String(acAfter) });
  }
  const speedBefore = effectiveSpeed(before);
  const speedAfter = effectiveSpeed(after);
  if (speedBefore !== speedAfter) {
    rows.push({ label: "Speed", before: `${speedBefore} ft.`, after: `${speedAfter} ft.` });
  }
  const visionBefore = effectiveDarkvision(before);
  const visionAfter = effectiveDarkvision(after);
  if (visionBefore !== visionAfter) {
    rows.push({
      label: "Darkvision",
      before: visionBefore ? `${visionBefore} ft.` : "—",
      after: visionAfter ? `${visionAfter} ft.` : "—",
    });
  }

  const passiveBefore = passiveScore(before, "perception");
  const passiveAfter = passiveScore(after, "perception");
  if (passiveBefore !== passiveAfter) {
    rows.push({ label: "Passive Perception", before: String(passiveBefore), after: String(passiveAfter) });
  }

  for (const ability of DND5E_ABILITIES) {
    const bonusBefore = saveBonus(before, ability);
    const bonusAfter = saveBonus(after, ability);
    const was = isSaveProficient(before, ability);
    const now = isSaveProficient(after, ability);
    if (bonusBefore === bonusAfter && was === now) continue;
    rows.push({
      label: `${DND5E_ABILITY_NAMES[ability]} save`,
      before: formatModifier(bonusBefore),
      after: formatModifier(bonusAfter),
      note: !was && now ? "Newly proficient." : undefined,
    });
  }

  for (const skill of DND5E_SKILLS) {
    const bonusBefore = skillBonus(before, skill.id);
    const bonusAfter = skillBonus(after, skill.id);
    const was = isSkillProficient(before, skill.id);
    const now = isSkillProficient(after, skill.id);
    if (bonusBefore === bonusAfter && was === now) continue;
    rows.push({
      label: skill.name,
      before: formatModifier(bonusBefore),
      after: formatModifier(bonusAfter),
      note: !was && now ? "Newly proficient." : undefined,
    });
  }

  const attacksBefore = new Map(before.attacks.map((attack) => [attack.id, attack]));
  for (const attack of after.attacks) {
    const previous = attacksBefore.get(attack.id);
    const bonusAfter = attackBonus(after, attack);
    if (!previous) {
      rows.push({ label: `${attack.name || "Attack"} attack`, before: "—", after: formatModifier(bonusAfter), note: "New attack." });
      continue;
    }
    const bonusBefore = attackBonus(before, previous);
    if (bonusBefore !== bonusAfter) {
      rows.push({
        label: `${attack.name || "Attack"} attack`,
        before: formatModifier(bonusBefore),
        after: formatModifier(bonusAfter),
      });
    }
  }

  return section("derived", "Proficiency and derived numbers", rows);
}

function featuresSection(input: LevelUpSummaryInput, pending: Required<LevelUpPending>): LevelUpSection | null {
  const { before, after } = input;
  const beforeByName = new Map(before.features.map((feature) => [feature.name.trim().toLowerCase(), feature]));
  const leveled = detectLeveledClass(before, after);
  const featureClass = leveled?.name ?? after.class;
  const featureFrom = leveled?.fromLevel ?? before.level;
  const featureTo = leveled?.toLevel ?? after.level;
  const classNames = new Set(classFeaturesBetween(featureClass, featureFrom, featureTo).map((name) => name.toLowerCase()));
  const generic = / feature$/i;

  const cards: LevelUpFeature[] = [];
  for (const feature of after.features) {
    const key = feature.name.trim().toLowerCase();
    if (beforeByName.has(key)) continue;
    if (/ability score improvement/i.test(feature.name)) continue;
    const stem = featureStem(feature.name);
    const stacks = stem.startsWith("mystic arcanum");
    const upgraded =
      !stacks &&
      before.features.some((existing) => featureStem(existing.name) === stem && existing.name.trim().toLowerCase() !== key);
    const source: LevelUpFeatureSource = feature.name.startsWith(INVOCATION_PREFIX)
      ? "invocation"
      : classNames.has(key)
        ? "class"
        : "subclass";
    let description = withMechanics(lookupDescription(feature.name, feature.description, input.featureDescriptions), feature);
    if (!description) description = "Granted at this level. Record what it does on Features & traits if it isn't covered above.";
    const subclassName = leveled?.subclass || after.subclass;
    if (source === "class" && subclassName && /^(primal path|bard college|divine domain|druid circle|martial archetype|monastic tradition|sacred oath|ranger archetype|roguish archetype|sorcerous origin|otherworldly patron|arcane tradition)$/i.test(feature.name.trim())) {
      description = `${description} Yours is ${subclassName}.`;
    }
    cards.push({ name: feature.name, description, kind: upgraded ? "upgraded" : "new", source });
  }

  const specific = cards.some((card) => !generic.test(card.name));
  const visible = specific ? cards.filter((card) => !generic.test(card.name)) : cards;

  for (const name of classFeaturesBetween(featureClass, featureFrom, featureTo)) {
    if (/ability score improvement/i.test(name)) continue;
    const key = name.trim().toLowerCase();
    if (!beforeByName.has(key)) continue;
    if (visible.some((card) => card.name.trim().toLowerCase() === key)) continue;
    const base = classFeatureDescription(name);
    visible.push({
      name,
      description: `${base ? `${base} ` : ""}You gain this again at this level.`,
      kind: "upgraded",
      source: "class",
    });
  }

  const notes: string[] = [];
  if (pending.invocation) {
    const known = expectedInvocationsKnown(levelInClass(after, "warlock") || after.level);
    notes.push(
      `You can know ${known} Eldritch Invocation${known === 1 ? "" : "s"} at this level. Choose one below — its rules text is added to your features.`,
    );
  }
  if (pending.pactBoon && !after.pactBoon) {
    notes.push(
      "Pact Boon unlocked. Pact of the Chain improves your familiar, Pact of the Blade gives you a summonable pact weapon, and Pact of the Tome gives you a Book of Shadows with three cantrips from any class.",
    );
  }
  if (after.pactBoon && after.pactBoon !== before.pactBoon && PACT_BOONS[after.pactBoon]) {
    const boon = PACT_BOONS[after.pactBoon];
    visible.push({ name: boon.name, description: boon.description, kind: "new", source: "class" });
  }

  return section("features", "Features", [], { features: visible, notes });
}

function spellcastingSection(input: LevelUpSummaryInput, pending: Required<LevelUpPending>): LevelUpSection | null {
  const { before, after } = input;
  const rows: LevelUpRow[] = [];
  const notes: string[] = [];

  const slotsBefore = slotTotals(before);
  const slotsAfter = slotTotals(after);
  const levels = [...new Set([...slotsBefore.keys(), ...slotsAfter.keys()])];
  let gainedHigher = 0;
  for (const level of levels) {
    const from = slotsBefore.get(level) ?? 0;
    const to = slotsAfter.get(level) ?? 0;
    if (from === to) continue;
    const levelMatch = /^(\d+)/.exec(level);
    if (from === 0 && to > 0 && levelMatch && !level.startsWith("Pact")) gainedHigher = Math.max(gainedHigher, Number(levelMatch[1]));
    rows.push({
      label: level,
      before: from === 0 ? "—" : String(from),
      after: to === 0 ? "—" : String(to),
    });
  }
  if (gainedHigher > 0) notes.push(`You can now cast ${ordinal(gainedHigher)}-level spells.`);
  const leveledForSpells = detectLeveledClass(before, after);
  const afterClasses = characterClasses(after);
  if (rows.length > 0 && afterClasses.length > 1 && slotsAfter.size > 0 && [...slotsAfter.keys()].some((label) => !label.startsWith("Pact"))) {
    notes.push(
      "Spell slots follow the multiclass spellcaster table. Full casters add their class level, paladins and rangers add half (rounded down), and an Eldritch Knight or Arcane Trickster adds one third (rounded down). You still learn and prepare spells as each class separately.",
    );
  }
  if (rows.length > 0 && (casterTypeForClass(after.class) === "pact" || (levelInClass(after, "warlock") > 0 && afterClasses.length > 1))) {
    notes.push("Pact Magic slots are all of your highest warlock slot level, and they come back on a short or long rest. They stay separate from your other spell slots. Gaining a new pact slot level replaces the old ones.");
  }

  const knownClass = leveledForSpells?.name ?? after.class;
  const knownFrom = leveledForSpells?.fromLevel ?? before.level;
  const knownTo = leveledForSpells?.toLevel ?? after.level;
  const knownBefore = knownFrom > 0 ? expectedSpellsKnown(knownClass, knownFrom) : null;
  const knownAfter = expectedSpellsKnown(knownClass, knownTo);
  if (knownAfter !== null && knownAfter !== knownBefore) {
    rows.push({
      label: "Spells known",
      before: String(knownBefore ?? 0),
      after: String(knownAfter),
      note: `Open the spell list and add the new ${knownClass} spells. This is that class's table, not a count of what's already on the sheet.`,
    });
  }
  const cantripsBefore = knownFrom > 0 ? expectedCantripsKnown(knownClass, knownFrom) : null;
  const cantripsAfter = expectedCantripsKnown(knownClass, knownTo);
  if (cantripsAfter !== null && cantripsAfter !== cantripsBefore) {
    rows.push({
      label: "Cantrips known",
      before: String(cantripsBefore ?? 0),
      after: String(cantripsAfter),
      note: "Choose the new cantrip from your class list.",
    });
  }
  if (
    preparedCasterAbility(knownClass) ||
    characterClasses(before).some((entry) => preparedCasterAbility(entry.name)) ||
    characterClasses(after).some((entry) => preparedCasterAbility(entry.name))
  ) {
    const preparedBefore = maxPreparedSpells(before);
    const preparedAfter = maxPreparedSpells(after);
    if (preparedBefore !== preparedAfter) {
      rows.push({
        label: "Spells you can prepare",
        before: String(preparedBefore),
        after: String(preparedAfter),
        note: "Prepared casters prepare spells equal to their level plus their spellcasting ability modifier (minimum 1). Change the prepared list whenever you finish a long rest.",
      });
    }
  }

  const warlockBefore = levelInClass(before, "warlock");
  const warlockAfter = levelInClass(after, "warlock");
  if (warlockAfter > 0 && warlockBefore !== warlockAfter) {
    const invocationsBefore = expectedInvocationsKnown(warlockBefore);
    const invocationsAfter = expectedInvocationsKnown(warlockAfter);
    if (invocationsBefore !== invocationsAfter) {
      rows.push({ label: "Invocations known", before: String(invocationsBefore), after: String(invocationsAfter) });
    }
    const tiersBefore = new Set(unlockedArcanumTiers(warlockBefore));
    for (const tier of unlockedArcanumTiers(warlockAfter)) {
      if (tiersBefore.has(tier)) continue;
      const chosen = after.mysticArcanum.find((entry) => entry.spellLevel === tier);
      rows.push({
        label: `Mystic Arcanum (${ordinal(tier)})`,
        before: "—",
        after: chosen?.spellName ? chosen.spellName : "Choose a spell",
        note: `Once per long rest you can cast one ${ordinal(tier)}-level warlock spell without spending a pact slot. Pick it on the Pact Magic panel.`,
      });
    }
  }

  const spellIds = new Set(before.spells.map((spell) => spell.id));
  for (const spell of after.spells) {
    if (spellIds.has(spell.id)) continue;
    const levelLabel = spell.level === 0 ? "Cantrip" : `${ordinal(spell.level)}-level`;
    rows.push({
      label: spell.name,
      before: "—",
      after: spell.atWill ? `${levelLabel}, at will` : levelLabel,
      note: spell.prepared ? "Prepared." : undefined,
    });
  }

  if (cantripScaleMultiplier(before.level) !== cantripScaleMultiplier(after.level)) {
    const seen = new Set<string>();
    let scaled = 0;
    for (const spell of after.spells) {
      if (spell.level !== 0) continue;
      const srd = findSrdSpell(spell);
      if (!srd || seen.has(srd.id)) continue;
      seen.add(srd.id);
      if (srd.id === "eldritch-blast") {
        const beamsBefore = eldritchBlastBeams(before.level);
        const beamsAfter = eldritchBlastBeams(after.level);
        if (beamsBefore !== beamsAfter) {
          rows.push({
            label: "Eldritch Blast",
            before: `${beamsBefore} beam${beamsBefore === 1 ? "" : "s"}`,
            after: `${beamsAfter} beams`,
            note: "Each beam is its own attack roll and deals 1d10 force damage.",
          });
          scaled += 1;
        }
        continue;
      }
      const from = scaledCantripDamage(srd, before.level);
      const to = scaledCantripDamage(srd, after.level);
      if (from && to && from !== to) {
        rows.push({ label: `${spell.name} damage`, before: from, after: to });
        scaled += 1;
      }
    }
    if (scaled === 0) {
      notes.push(
        `Cantrip damage dice now multiply by ${cantripScaleMultiplier(after.level)} (the jumps are at 5th, 11th, and 17th level). Cantrips you add later use the new dice.`,
      );
    }
  }

  if (pending.wizardSpells && usesSpellbook(after.class)) {
    notes.push(
      `Add 2 wizard spells of up to ${ordinal(Math.max(1, highestSlot(after)))} level to your spellbook. They don't have to be prepared.`,
    );
  }

  return section("spellcasting", "Spellcasting", rows, { notes });
}

function highestSlot(sheet: Dnd5eSheetData): number {
  return sheet.spellSlots.reduce((max, slot) => Math.max(max, slot.total > 0 ? slot.level : 0), 0);
}

function resourcesSection(input: LevelUpSummaryInput): LevelUpSection | null {
  const { before, after } = input;
  const rows: LevelUpRow[] = [];
  const beforeEntry = classLevelEntry(before.class, before.level);
  const afterEntry = classLevelEntry(after.class, after.level);
  const poolsBefore = input.resources?.before ?? martialResourcePools(beforeEntry?.martial).map((pool) => ({ label: pool.label, max: pool.max, note: pool.note }));
  const poolsAfter = input.resources?.after ?? martialResourcePools(afterEntry?.martial).map((pool) => ({ label: pool.label, max: pool.max, note: pool.note }));
  const beforePools = new Map(poolsBefore.map((pool) => [pool.label.trim().toLowerCase(), pool]));
  const afterPools = new Map(poolsAfter.map((pool) => [pool.label.trim().toLowerCase(), pool]));
  const labels = [...new Set([...beforePools.keys(), ...afterPools.keys()])];
  for (const label of labels) {
    const from = beforePools.get(label);
    const to = afterPools.get(label);
    if (from && to && from.max === to.max && (from.note ?? "") === (to.note ?? "")) continue;
    rows.push({
      label: to?.label ?? from?.label ?? label,
      before: from ? poolText(from) : "—",
      after: to ? poolText(to) : "—",
    });
  }

  const linesBefore = lineMap(input.martialLines?.before ?? martialFeatureLines(beforeEntry?.martial));
  const linesAfter = lineMap(input.martialLines?.after ?? martialFeatureLines(afterEntry?.martial));
  for (const label of new Set([...linesBefore.keys(), ...linesAfter.keys()])) {
    const from = linesBefore.get(label);
    const to = linesAfter.get(label);
    if (from === to) continue;
    rows.push({ label, before: from ?? "—", after: to ?? "—" });
  }

  return section("resources", "Resources and class scaling", rows);
}

function proficienciesSection(input: LevelUpSummaryInput): LevelUpSection | null {
  const rows: LevelUpRow[] = addedLines(input.before.proficienciesText, input.after.proficienciesText).map((line) => ({
    label: "Proficiencies",
    before: "—",
    after: line,
  }));
  return section("proficiencies", "Proficiencies and training", rows);
}

function buildHighlights(summarySections: LevelUpSection[]): string[] {
  const highlights: string[] = [];
  const hp = summarySections.find((item) => item.id === "hp")?.rows.find((row) => row.label === "Max HP");
  if (hp && hp.after !== "Pending") {
    const match = /\(([-+]\d+)\)/.exec(hp.after);
    if (match && match[1] !== "+0" && match[1] !== "-0") highlights.push(`${match[1]} max HP`);
  }
  const pb = summarySections.find((item) => item.id === "derived")?.rows.find((row) => row.label === "Proficiency bonus");
  if (pb) highlights.push(`Proficiency ${pb.after}`);
  const abilities = summarySections.find((item) => item.id === "abilities");
  for (const row of abilities?.rows ?? []) {
    if (highlights.length >= 4) break;
    highlights.push(`${row.label} ${row.after.replace(/^\d+\s*/, "").trim() || row.after}`);
  }
  for (const feature of abilities?.features ?? []) {
    if (highlights.length >= 6) break;
    highlights.push(feature.name);
  }
  const featureSection = summarySections.find((item) => item.id === "features");
  for (const feature of featureSection?.features ?? []) {
    if (highlights.length >= 6) break;
    if (!highlights.includes(feature.name)) highlights.push(feature.name);
  }
  const slots = summarySections.find((item) => item.id === "spellcasting")?.rows.filter((row) => row.label.endsWith("slots") && row.before === "—") ?? [];
  if (slots.length > 0 && highlights.length < 6) {
    highlights.push(`New ${slots[slots.length - 1].label.replace(" slots", " spells")}`);
  }
  return highlights.slice(0, 6);
}

/** Compare two sheets and describe everything a level-up changed. */
export function buildLevelUpSummary(input: LevelUpSummaryInput): LevelUpSummary {
  const hitDie = input.hitDie ?? classHitDie(input.after.class) ?? classHitDie(input.before.class) ?? 8;
  const pending: Required<LevelUpPending> = {
    hp: Boolean(input.pending?.hp),
    asi: Boolean(input.pending?.asi),
    wizardSpells: Boolean(input.pending?.wizardSpells),
    invocation: Boolean(input.pending?.invocation),
    pactBoon: Boolean(input.pending?.pactBoon),
    feat: Boolean(input.pending?.feat),
    classChoice: Boolean(input.pending?.classChoice),
  };
  const afterClasses = characterClasses(input.after);
  const className = afterClasses.length > 1 ? formatClassBreakdown(afterClasses) : input.after.class;
  const subclassName = afterClasses.length > 1 ? "" : input.after.subclass;
  if (pending.classChoice && input.before.level === input.after.level) {
    return {
      fromLevel: input.before.level,
      toLevel: input.before.level + 1,
      className,
      subclassName,
      headline: `Level ${input.before.level} → Level ${input.before.level + 1}`,
      highlights: [],
      sections: [
        {
          id: "level",
          title: "Level and hit dice",
          rows: [
            {
              label: "Level",
              before: String(input.before.level),
              after: String(input.before.level + 1),
              note: "Your total level. The class you choose decides the hit die, features, and spell slots.",
            },
          ],
          notes: [
            "Add a level to a class you already have, or take the first level of a new class. A new class lists its ability prerequisites and the proficiencies you actually gain. Saving throws are not among them. A Dungeon Master can waive a prerequisite.",
          ],
        },
      ],
      pending,
      complete: false,
    };
  }
  const sections = [
    levelSection(input, hitDie),
    hpSection(input, hitDie, pending.hp),
    abilitiesSection(input, pending),
    derivedSection(input),
    featuresSection(input, pending),
    spellcastingSection(input, pending),
    resourcesSection(input),
    proficienciesSection(input),
  ].filter((item): item is LevelUpSection => item !== null);

  const complete =
    !pending.hp && !pending.asi && !pending.wizardSpells && !pending.invocation && !pending.pactBoon && !pending.feat && !pending.classChoice;
  return {
    fromLevel: input.before.level,
    toLevel: input.after.level,
    className,
    subclassName,
    headline: `Level ${input.before.level} → Level ${input.after.level}`,
    highlights: buildHighlights(sections),
    sections,
    pending,
    complete,
  };
}
