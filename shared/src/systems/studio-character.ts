import { z } from "zod";
import {
  DND5E_ABILITIES,
  DND5E_ALIGNMENTS,
  DND5E_CLASSES,
  DND5E_POINT_BUY_BUDGET,
  DND5E_POINT_BUY_COSTS,
  DND5E_SKILLS,
  DND5E_STANDARD_ARRAY,
  abilityModifier,
  classHitDie,
  computeHpMax,
  dnd5eSheetSchema,
  pointBuyTotal,
  weaponDefaultAbility,
  type ClassLevel,
  type Dnd5eAbility,
  type Dnd5eSheetData,
} from "./dnd5e.js";
import {
  casterTypeForClass,
  classLevelEntry,
  expectedCantripsKnown,
  expectedSpellsKnown,
  normalizeClassId,
  preparedCasterAbility,
  usesSpellbook,
} from "./class-progression.js";
import { casterShare, featuresAtExactLevel, multiclassPrerequisites, rebuildSpellSlots } from "./multiclass.js";
import { classProficiencies } from "./srd-class-proficiencies.js";
import { SRD_BACKGROUNDS } from "./srd-backgrounds.js";
import { findSrdArmor, findSrdGear, findSrdWeapon, srdArmorToInventoryArmor } from "./srd-equipment.js";
import { SRD_RACES, type SrdRace } from "./srd-races.js";
import { SRD_SPELLS, type SrdSpell } from "./srd-spells.js";
import { SRD_SUBCLASSES, type SrdSubclass } from "./srd-subclasses.js";
import { SRD_SUBRACES, type SrdSubrace } from "./srd-subraces.js";
import {
  allowsCustom,
  catalogPrompt,
  draftFor,
  emptyCatalog,
  findEntry,
  validateHomebrewDraft,
  type ContentPolicy,
  type StudioCatalog,
  type StudioHomebrewDraft,
} from "./studio-library.js";
import type { BookSource } from "./book-source.js";
import { customBackgroundDataSchema, customClassDataSchema, customItemDataSchema, customRaceDataSchema, customSpellDataSchema } from "./custom-content.js";

// Turns a model proposal into a 5e sheet. Spell slots, proficiency counts, point-buy,
// and multiclass prerequisites are decided here. The model only suggests names and scores.

export const STAT_METHODS = ["point-buy", "standard-array", "rolled", "manual"] as const;
export type StatMethod = (typeof STAT_METHODS)[number];

export const STUDIO_SECTIONS = ["identity", "abilities", "skills", "spells", "equipment", "personality"] as const;
export type StudioSection = (typeof STUDIO_SECTIONS)[number];

const abilityBlock = z.object({
  str: z.coerce.number().int(),
  dex: z.coerce.number().int(),
  con: z.coerce.number().int(),
  int: z.coerce.number().int(),
  wis: z.coerce.number().int(),
  cha: z.coerce.number().int(),
});

export const characterProposalSchema = z.object({
  name: z.string().trim().min(1).max(100),
  concept: z.string().trim().max(500).default(""),
  level: z.coerce.number().int().min(1).max(20),
  race: z.string().trim().min(1).max(60),
  subrace: z.string().trim().max(60).default(""),
  classes: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(60),
        subclass: z.string().trim().max(60).default(""),
        level: z.coerce.number().int().min(1).max(20),
      }),
    )
    .min(1)
    .max(4),
  background: z.string().trim().min(1).max(60),
  /** Used only when the background is not the SRD Acolyte. Exactly two skill ids. */
  backgroundSkills: z.array(z.string()).max(6).default([]),
  alignment: z.string().trim().max(40).default("True Neutral"),
  statMethod: z.enum(STAT_METHODS),
  baseAbilities: abilityBlock,
  /** Half-elf: two abilities other than Charisma, each +1. */
  flexibleAbilities: z.array(z.string()).max(6).default([]),
  /** Dragonborn ancestry color: black, blue, brass, bronze, copper, gold, green, red, silver, white. */
  draconicAncestry: z.string().trim().max(20).default(""),
  skills: z.array(z.string()).max(30).default([]),
  spells: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(100),
        forClass: z.string().trim().max(60).optional(),
      }),
    )
    .max(80)
    .default([]),
  equipment: z.array(z.string().trim().min(1).max(80)).max(40).default([]),
  personalityTraits: z.string().trim().max(1000).default(""),
  ideals: z.string().trim().max(1000).default(""),
  bonds: z.string().trim().max(1000).default(""),
  flaws: z.string().trim().max(1000).default(""),
  backstory: z.string().trim().max(8000).default(""),
  appearance: z.string().trim().max(2000).default(""),
  partyRole: z.string().trim().max(60).default(""),
  contentPolicy: z.enum(["srd", "srd-and-homebrew", "homebrew", "homebrew-preferred"]).default("srd-and-homebrew"),
  homebrew: z
    .array(
      z.object({
        kind: z.enum(["race", "subrace", "class", "subclass", "background", "feat", "spell", "item", "monster"]),
        name: z.string().trim().min(1).max(60),
        parent: z.string().trim().max(60).default(""),
        summary: z.string().trim().max(500).default(""),
        data: z.record(z.string(), z.unknown()).default({}),
      }),
    )
    .max(12)
    .default([]),
});

export type CharacterProposal = z.infer<typeof characterProposalSchema>;

export interface StudioIssue {
  section: StudioSection | "class" | "race" | "schema";
  severity: "error" | "warning";
  message: string;
}

export interface ContentCitation {
  label: string;
  bookSource: BookSource;
}

export interface CharacterAudit {
  proposal: CharacterProposal | null;
  sheet: Dnd5eSheetData | null;
  hpMax: number | null;
  backstory: string;
  appearance: string;
  issues: StudioIssue[];
  legal: boolean;
  citations: ContentCitation[];
  /** Homebrew drafts that passed their custom-content schema and should be saved with the character. */
  homebrewToSave: StudioHomebrewDraft[];
}

export const characterConceptSchema = z.object({
  concept: z.string().trim().min(1).max(500),
  level: z.coerce.number().int().min(1).max(20).default(1),
  classPreference: z.string().trim().max(60).optional(),
  racePreference: z.string().trim().max(60).optional(),
  statMethod: z.enum(STAT_METHODS).default("point-buy"),
  partyRole: z.string().trim().max(60).optional(),
  contentPolicy: z.enum(["srd", "srd-and-homebrew", "homebrew", "homebrew-preferred"]).optional(),
});
export type CharacterConcept = z.infer<typeof characterConceptSchema>;

const DRAGON_DAMAGE: Record<string, string> = {
  black: "acid",
  blue: "lightning",
  brass: "fire",
  bronze: "lightning",
  copper: "acid",
  gold: "fire",
  green: "poison",
  red: "fire",
  silver: "cold",
  white: "cold",
};

const THIRD_CASTER_ROWS = [
  { level: 3, cantrips: 2, known: 3 },
  { level: 4, cantrips: 2, known: 4 },
  { level: 7, cantrips: 2, known: 5 },
  { level: 8, cantrips: 2, known: 6 },
  { level: 10, cantrips: 3, known: 7 },
  { level: 11, cantrips: 3, known: 8 },
  { level: 13, cantrips: 3, known: 9 },
  { level: 14, cantrips: 3, known: 10 },
  { level: 16, cantrips: 3, known: 11 },
  { level: 19, cantrips: 3, known: 12 },
  { level: 20, cantrips: 3, known: 13 },
];

function issue(section: StudioIssue["section"], severity: StudioIssue["severity"], message: string): StudioIssue {
  return { section, severity, message };
}

function skillIdOf(value: string): string | null {
  const key = value.trim().toLowerCase();
  const found = DND5E_SKILLS.find((skill) => skill.id === key || skill.name.toLowerCase() === key);
  return found?.id ?? null;
}

function abilityIdOf(value: string): Dnd5eAbility | null {
  const key = value.trim().toLowerCase().slice(0, 3);
  return (DND5E_ABILITIES as readonly string[]).includes(key) ? (key as Dnd5eAbility) : null;
}

function findRace(name: string): SrdRace | undefined {
  const key = name.trim().toLowerCase();
  return SRD_RACES.find((race) => race.id === key || race.name.toLowerCase() === key);
}

function findSubrace(race: SrdRace, name: string): SrdSubrace | undefined {
  const key = name.trim().toLowerCase();
  if (!key) return undefined;
  return SRD_SUBRACES.find(
    (sub) => sub.parentRace.toLowerCase() === race.name.toLowerCase() && (sub.id === key || sub.name.toLowerCase() === key),
  );
}

function subracesFor(race: SrdRace): SrdSubrace[] {
  return SRD_SUBRACES.filter((sub) => sub.parentRace.toLowerCase() === race.name.toLowerCase());
}

function findSubclass(className: string, name: string): SrdSubclass | undefined {
  const key = name.trim().toLowerCase();
  if (!key) return undefined;
  return SRD_SUBCLASSES.find(
    (sub) => sub.parentClass.toLowerCase() === className.toLowerCase() && (sub.id === key || sub.name.toLowerCase() === key),
  );
}

function subclassUnlock(className: string): number {
  const rows = SRD_SUBCLASSES.filter((sub) => sub.parentClass.toLowerCase() === className.toLowerCase());
  const levels = rows.map((sub) => sub.levels[0]?.level ?? 3);
  return levels.length > 0 ? Math.min(...levels) : 3;
}

function isThirdCasterSubclass(className: string, subclass: string): boolean {
  const id = normalizeClassId(className);
  const sub = subclass.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
  return (id === "fighter" && sub === "eldritchknight") || (id === "rogue" && sub === "arcanetrickster");
}

function canonicalClass(name: string): string | null {
  const found = DND5E_CLASSES.find((entry) => entry.name.toLowerCase() === name.trim().toLowerCase());
  return found?.name ?? null;
}

function thirdCasterCounts(level: number): { cantrips: number; known: number } {
  if (level < 3) return { cantrips: 0, known: 0 };
  let current = THIRD_CASTER_ROWS[0];
  for (const row of THIRD_CASTER_ROWS) {
    if (row.level <= level) current = row;
  }
  return { cantrips: current.cantrips, known: current.known };
}

function customSpellShape(name: string, data: unknown): SrdSpell | undefined {
  const parsed = customSpellDataSchema.safeParse(data);
  if (!parsed.success) return undefined;
  return {
    id: `custom-${name}`,
    name,
    level: parsed.data.level,
    school: parsed.data.school,
    castingTime: parsed.data.castingTime,
    range: parsed.data.range,
    duration: parsed.data.duration,
    classes: parsed.data.classes.length ? parsed.data.classes : ["wizard", "sorcerer", "cleric", "druid", "bard", "warlock", "paladin", "ranger"],
  };
}

function findSpell(name: string): SrdSpell | undefined {
  const key = name.trim().toLowerCase();
  return SRD_SPELLS.find((spell) => spell.id === key || spell.name.toLowerCase() === key);
}

function maxSlotLevel(className: string, subclass: string, level: number): number {
  const pools = rebuildSpellSlots([], [{ name: className, subclass, level }]);
  const levels = pools.filter((slot) => slot.total > 0).map((slot) => slot.level);
  return levels.length > 0 ? Math.max(...levels) : 0;
}

function cantripCap(className: string, subclass: string, level: number): number {
  if (casterShare(className, subclass) === "third") return thirdCasterCounts(level).cantrips;
  return expectedCantripsKnown(className, level) ?? 0;
}

function knownCap(className: string, subclass: string, level: number): number | null {
  if (casterShare(className, subclass) === "third") return thirdCasterCounts(level).known;
  const kind = casterTypeForClass(className);
  if (kind === "known" || kind === "pact") return expectedSpellsKnown(className, level) ?? 0;
  return null;
}

function wizardBookSize(level: number): number {
  return 6 + Math.max(0, level - 1) * 2;
}

function preparedCap(className: string, level: number, scores: Record<Dnd5eAbility, number>, multiclass: boolean): number {
  const ability = preparedCasterAbility(className);
  if (!ability) return 0;
  const levels = multiclass && normalizeClassId(className) === "paladin" ? Math.floor(level / 2) : level;
  if (levels <= 0) return 0;
  return Math.max(1, abilityModifier(scores[ability]) + levels);
}

function castingAbility(className: string, subclass: string): Dnd5eAbility | "" {
  const prepared = preparedCasterAbility(className);
  if (prepared) return prepared;
  const id = normalizeClassId(className);
  if (id === "bard" || id === "sorcerer" || id === "warlock") return "cha";
  if (id === "ranger") return "wis";
  if (casterShare(className, subclass) === "third") return "int";
  return "";
}

function raceFixedSkills(raceId: string): string[] {
  if (raceId === "elf") return ["perception"];
  if (raceId === "half-orc") return ["intimidation"];
  return [];
}

function darkvision(race: SrdRace, subrace: SrdSubrace | undefined): number {
  const traits = [...race.traits, ...(subrace?.traits ?? [])];
  return traits.some((trait) => trait.toLowerCase().includes("darkvision")) ? 60 : 0;
}

function resistances(race: SrdRace, ancestry: string): string[] {
  if (race.id === "dwarf") return ["poison"];
  if (race.id === "tiefling") return ["fire"];
  if (race.id === "dragonborn") {
    const damage = DRAGON_DAMAGE[ancestry.trim().toLowerCase()];
    return damage ? [damage] : [];
  }
  return [];
}

/** Best-effort reshape so a slightly messy completion still reaches the schema. */
export function loosenProposal(raw: unknown): unknown {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
  const record = { ...(raw as Record<string, unknown>) };
  if (!Array.isArray(record.classes) && typeof record.class === "string") {
    record.classes = [
      {
        name: record.class,
        subclass: typeof record.subclass === "string" ? record.subclass : "",
        level: record.level ?? 1,
      },
    ];
  }
  if (Array.isArray(record.spells)) {
    record.spells = record.spells.map((spell) => (typeof spell === "string" ? { name: spell } : spell));
  }
  if (Array.isArray(record.skills)) {
    record.skills = record.skills.map((skill) => (typeof skill === "string" ? skill : ""));
  }
  return record;
}

interface ResolvedSpecies {
  name: string;
  id: string;
  speed: number;
  abilityBonuses: Partial<Record<Dnd5eAbility, number>>;
  languages: string[];
  traits: string[];
  extraCritDice?: number;
  srd?: SrdRace;
}

function syntheticRace(resolved: ResolvedSpecies): SrdRace {
  return {
    id: resolved.id,
    name: resolved.name,
    speed: resolved.speed,
    size: "Medium",
    abilityBonuses: resolved.abilityBonuses,
    languages: resolved.languages,
    traits: resolved.traits,
    extraCritDice: resolved.extraCritDice,
  };
}

function resolveSpecies(
  proposal: CharacterProposal,
  library: StudioCatalog,
  issues: StudioIssue[],
  citations: ContentCitation[],
  homebrewToSave: StudioHomebrewDraft[],
): ResolvedSpecies | undefined {
  const srd = findRace(proposal.race);
  const listed = findEntry(library.races, proposal.race);
  if (srd && (!listed || listed.origin === "srd" || !allowsCustom(library.policy))) {
    return { name: srd.name, id: srd.id, speed: srd.speed, abilityBonuses: srd.abilityBonuses, languages: [...srd.languages], traits: [...srd.traits], extraCritDice: srd.extraCritDice, srd };
  }
  if (listed && listed.origin === "custom") {
    const parsed = customRaceDataSchema.safeParse(listed.data);
    if (!parsed.success) {
      issues.push(issue("race", "error", `${listed.name} is stored custom content but its data does not match the race schema.`));
      return undefined;
    }
    issues.push(issue("race", "warning", `${listed.name} is homebrew; using its declared bonuses, not SRD rules.`));
    if (listed.bookSource) citations.push({ label: listed.name, bookSource: listed.bookSource });
    const darkvision = parsed.data.traits.some((trait) => (trait.darkvisionFeet ?? 0) > 0);
    return {
      name: listed.name,
      id: `custom-${listed.contentId ?? listed.name}`,
      speed: parsed.data.speed,
      abilityBonuses: parsed.data.abilityBonuses,
      languages: parsed.data.languages,
      traits: [...parsed.data.traits.map((trait) => trait.name), ...(darkvision ? ["Darkvision"] : [])],
      extraCritDice: parsed.data.traits.reduce((max, trait) => Math.max(max, trait.extraCritDice ?? 0), 0) || undefined,
    };
  }
  const drafted = draftFor(proposal.homebrew, "race", proposal.race);
  if (drafted && allowsCustom(library.policy)) {
    const checked = validateHomebrewDraft(drafted);
    if ("error" in checked) {
      issues.push(issue("race", "error", `Homebrew species ${drafted.name} failed its schema: ${checked.error}`));
      return undefined;
    }
    drafted.data = checked.data;
    homebrewToSave.push(drafted);
    const parsed = customRaceDataSchema.parse(checked.data);
    issues.push(issue("race", "warning", `${drafted.name} is homebrew; not SRD-validated.`));
    return {
      name: drafted.name,
      id: `draft-${drafted.name}`,
      speed: parsed.speed,
      abilityBonuses: parsed.abilityBonuses,
      languages: parsed.languages,
      traits: parsed.traits.map((trait) => trait.name),
    };
  }
  if (!allowsCustom(library.policy)) {
    issues.push(issue("race", "error", `"${proposal.race}" is not an SRD species. Use one of: ${SRD_RACES.map((item) => item.name).join(", ")}.`));
    return undefined;
  }
  issues.push(issue("race", "warning", `${proposal.race} is homebrew; not SRD-validated. No ability bonuses were invented.`));
  return { name: proposal.race, id: "unlisted", speed: 30, abilityBonuses: {}, languages: ["Common"], traits: [] };
}

function resolveBackground(
  proposal: CharacterProposal,
  library: StudioCatalog,
  issues: StudioIssue[],
  citations: ContentCitation[],
  homebrewToSave: StudioHomebrewDraft[],
): string[] {
  const srd = SRD_BACKGROUNDS.find(
    (item) => item.id === proposal.background.trim().toLowerCase() || item.name.toLowerCase() === proposal.background.trim().toLowerCase(),
  );
  const listed = findEntry(library.backgrounds, proposal.background);
  if (srd && (!listed || listed.origin === "srd")) {
    proposal.background = srd.name;
    return [...srd.skillProficiencies];
  }
  if (listed && listed.origin === "custom") {
    const parsed = customBackgroundDataSchema.safeParse(listed.data);
    if (!parsed.success) {
      issues.push(issue("skills", "error", `${listed.name} is stored custom content but its background data is invalid.`));
      return [];
    }
    proposal.background = listed.name;
    issues.push(issue("skills", "warning", `${listed.name} is homebrew; using its declared skill and tool proficiencies.`));
    if (listed.bookSource) citations.push({ label: listed.name, bookSource: listed.bookSource });
    return parsed.data.skills.fixed.map(skillIdOf).filter((id): id is string => id !== null);
  }
  const drafted = draftFor(proposal.homebrew, "background", proposal.background);
  if (drafted && allowsCustom(library.policy)) {
    const checked = validateHomebrewDraft(drafted);
    if ("error" in checked) {
      issues.push(issue("skills", "error", `Homebrew background ${drafted.name} failed its schema: ${checked.error}`));
      return [];
    }
    drafted.data = checked.data;
    homebrewToSave.push(drafted);
    const parsed = customBackgroundDataSchema.parse(checked.data);
    issues.push(issue("skills", "warning", `${drafted.name} is homebrew; not SRD-validated.`));
    return parsed.skills.fixed.map(skillIdOf).filter((id): id is string => id !== null);
  }
  const chosen = proposal.backgroundSkills.map(skillIdOf).filter((id): id is string => id !== null);
  if (!allowsCustom(library.policy)) {
    if (chosen.length !== 2) {
      issues.push(issue("skills", "error", `"${proposal.background}" is not in the SRD. A custom background needs exactly two skills in backgroundSkills.`));
    }
    return chosen;
  }
  issues.push(issue("skills", "warning", `${proposal.background} is homebrew; not SRD-validated.`));
  return chosen;
}

function emptyAbilities(): Record<Dnd5eAbility, number> {
  return { str: 8, dex: 8, con: 8, int: 8, wis: 8, cha: 8 };
}

export function auditCharacter(input: unknown, library: StudioCatalog = emptyCatalog("srd")): CharacterAudit {
  const parsed = characterProposalSchema.safeParse(loosenProposal(input));
  if (!parsed.success) {
    const message = parsed.error.issues.map((item) => `${item.path.join(".") || "proposal"}: ${item.message}`).join("; ");
    return {
      proposal: null,
      sheet: null,
      hpMax: null,
      backstory: "",
      appearance: "",
      issues: [issue("schema", "error", message)],
      legal: false,
      citations: [],
      homebrewToSave: [],
    };
  }
  const proposal: CharacterProposal = {
    ...parsed.data,
    classes: parsed.data.classes.map((entry) => ({ ...entry })),
    skills: [...parsed.data.skills],
    spells: parsed.data.spells.map((spell) => ({ ...spell })),
    equipment: [...parsed.data.equipment],
    flexibleAbilities: [...parsed.data.flexibleAbilities],
    backgroundSkills: [...parsed.data.backgroundSkills],
    homebrew: parsed.data.homebrew.map((draft) => ({ ...draft, data: { ...draft.data } })),
  };
  const issues: StudioIssue[] = [];
  const citations: ContentCitation[] = [];
  const homebrewToSave: StudioHomebrewDraft[] = [];
  const policy: ContentPolicy = library.policy;

  const totalLevel = proposal.classes.reduce((sum, entry) => sum + entry.level, 0);
  if (totalLevel !== proposal.level) {
    issues.push(issue("class", "error", `Class levels add up to ${totalLevel}, but the character level is ${proposal.level}.`));
  }
  if (totalLevel > 20) issues.push(issue("class", "error", "Class levels add up to more than 20."));

  const resolvedRace = resolveSpecies(proposal, library, issues, citations, homebrewToSave);
  const race = resolvedRace?.srd ?? (resolvedRace ? syntheticRace(resolvedRace) : undefined);
  if (race) proposal.race = race.name;

  let subrace: SrdSubrace | undefined;
  if (race) {
    const options = subracesFor(race);
    if (options.length > 0) {
      subrace = findSubrace(race, proposal.subrace);
      if (!subrace) {
        issues.push(issue("race", "error", `${race.name} needs a subrace: ${options.map((item) => item.name).join(", ")}.`));
      } else {
        proposal.subrace = subrace.name;
      }
    } else if (proposal.subrace) {
      issues.push(issue("race", "warning", `${race.name} has no SRD subrace; "${proposal.subrace}" was cleared.`));
      proposal.subrace = "";
    }
  }

  const classes: ClassLevel[] = [];
  for (const entry of proposal.classes) {
    const customClass = findEntry(library.classes, entry.name);
    const name = canonicalClass(entry.name) ?? (customClass ? customClass.name : null);
    const drafted = draftFor(proposal.homebrew, "class", entry.name);
    if (!name && drafted && allowsCustom(policy)) {
      const checked = validateHomebrewDraft(drafted);
      if ("error" in checked) {
        issues.push(issue("class", "error", `Homebrew class ${drafted.name} failed its schema: ${checked.error}`));
        continue;
      }
      drafted.data = checked.data;
      homebrewToSave.push(drafted);
      issues.push(issue("class", "warning", `${drafted.name} is homebrew; not SRD-validated.`));
      entry.name = drafted.name;
    } else if (!name) {
      issues.push(issue("class", "error", allowsCustom(policy) ? `"${entry.name}" is not a known class. Add it under homebrew with a hit die.` : `"${entry.name}" is not an SRD class.`));
      continue;
    } else {
      entry.name = name;
      if (customClass && customClass.origin === "custom") {
        issues.push(issue("class", "warning", `${customClass.name} is homebrew; using its declared class table.`));
        if (customClass.bookSource) citations.push({ label: customClass.name, bookSource: customClass.bookSource });
      }
    }
    const unlock = subclassUnlock(entry.name);
    if (entry.level >= unlock || (entry.subclass && allowsCustom(policy))) {
      const listed = findEntry(library.subclasses, entry.subclass);
      const srd = findSubclass(entry.name, entry.subclass);
      const subDraft = draftFor(proposal.homebrew, "subclass", entry.subclass);
      if (srd && (!listed || listed.origin === "srd")) entry.subclass = srd.name;
      else if (listed) {
        entry.subclass = listed.name;
        issues.push(issue("class", "warning", `${listed.name} is homebrew; not SRD-validated.`));
        if (listed.bookSource) citations.push({ label: listed.name, bookSource: listed.bookSource });
      } else if (subDraft && allowsCustom(policy)) {
        const checked = validateHomebrewDraft({ ...subDraft, data: { parentClass: entry.name, ...subDraft.data } });
        if ("error" in checked) issues.push(issue("class", "error", `Homebrew subclass ${subDraft.name} failed its schema: ${checked.error}`));
        else {
          subDraft.data = checked.data;
          homebrewToSave.push(subDraft);
          issues.push(issue("class", "warning", `${subDraft.name} is homebrew; not SRD-validated.`));
        }
      } else if (isThirdCasterSubclass(entry.name, entry.subclass)) {
        entry.subclass = normalizeClassId(entry.name) === "fighter" ? "Eldritch Knight" : "Arcane Trickster";
      } else if (entry.level >= unlock && !allowsCustom(policy)) {
        const choices = SRD_SUBCLASSES.filter((sub) => sub.parentClass.toLowerCase() === entry.name.toLowerCase()).map((sub) => sub.name);
        const extra = normalizeClassId(entry.name) === "fighter" ? ", Eldritch Knight" : normalizeClassId(entry.name) === "rogue" ? ", Arcane Trickster" : "";
        issues.push(issue("class", "error", `${entry.name} ${entry.level} needs a subclass (${choices.join(", ")}${extra}).`));
      } else if (entry.subclass && allowsCustom(policy)) {
        issues.push(issue("class", "warning", `${entry.subclass} is homebrew; not SRD-validated. Add mechanics on the review screen.`));
      }
    } else if (entry.subclass && !allowsCustom(policy)) {
      issues.push(issue("class", "warning", `${entry.name} does not choose a subclass until level ${unlock}; "${entry.subclass}" was cleared.`));
      entry.subclass = "";
    }
    classes.push({ name: entry.name, subclass: entry.subclass, level: entry.level });
  }

  const backgroundSkillIds = resolveBackground(proposal, library, issues, citations, homebrewToSave);

  const scores = resolveAbilities(proposal, race, subrace, issues);
  const alignment = (DND5E_ALIGNMENTS as readonly string[]).find((item) => item.toLowerCase() === proposal.alignment.toLowerCase());
  if (!alignment) {
    issues.push(issue("personality", "warning", `"${proposal.alignment}" is not a standard alignment; kept as written.`));
  } else {
    proposal.alignment = alignment;
  }

  const skills = resolveSkills(proposal, race, classes, backgroundSkillIds, issues);
  proposal.skills = skills;

  const spellPick = resolveSpells(proposal, classes, scores, issues, library);
  proposal.spells = spellPick.kept.map((spell) => ({ name: spell.name, forClass: spell.forClass }));
  for (const name of proposal.equipment) {
    const customItem = findEntry(library.items, name);
    const itemDraft = draftFor(proposal.homebrew, "item", name);
    if (findSrdWeapon(name) || findSrdArmor(name) || findSrdGear(name)) continue;
    if (customItem) {
      issues.push(issue("equipment", "warning", `${customItem.name} is homebrew; using its declared item stats.`));
      if (customItem.bookSource) citations.push({ label: customItem.name, bookSource: customItem.bookSource });
      continue;
    }
    if (itemDraft && allowsCustom(policy)) {
      const checked = validateHomebrewDraft(itemDraft);
      if ("error" in checked) issues.push(issue("equipment", "error", `Homebrew item ${itemDraft.name} failed its schema: ${checked.error}`));
      else {
        itemDraft.data = checked.data;
        homebrewToSave.push(itemDraft);
        issues.push(issue("equipment", "warning", `${itemDraft.name} is homebrew; not SRD-validated.`));
      }
      continue;
    }
    issues.push(issue("equipment", "warning", allowsCustom(policy) ? `"${name}" is homebrew; not SRD-validated. It was kept as a note.` : `"${name}" is not SRD equipment; it was kept as a note.`));
  }

  if (race?.id === "dragonborn" && !DRAGON_DAMAGE[proposal.draconicAncestry.trim().toLowerCase()]) {
    issues.push(issue("race", "warning", "Dragonborn ancestry was not a dragon color, so no damage resistance was applied."));
  }

  const structural = issues.some((item) => item.section === "class" && item.severity === "error" && item.message.includes("not an SRD class"));
  if (!race || classes.length === 0 || structural || classes.length !== proposal.classes.length) {
    return finish(proposal, null, issues);
  }

  let sheet: Dnd5eSheetData;
  try {
    sheet = buildSheet(proposal, race, subrace, classes, skills, spellPick, scores, library);
  } catch (err) {
    issues.push(issue("schema", "error", err instanceof Error ? err.message : "The sheet could not be built."));
    return finish(proposal, null, issues);
  }

  if (classes.length > 1) {
    for (const prereq of multiclassPrerequisites(sheet, classes[0].name)) {
      if (!prereq.met) {
        issues.push(issue("abilities", "error", `Multiclass prerequisite not met: ${prereq.className} requires ${prereq.requirement}.`));
      }
    }
  }

  const hpMax = computeHpMax(sheet);
  return finish(proposal, sheet, issues, hpMax, citations, homebrewToSave);
}

function finish(
  proposal: CharacterProposal,
  sheet: Dnd5eSheetData | null,
  issues: StudioIssue[],
  hpMax: number | null = null,
  citations: ContentCitation[] = [],
  homebrewToSave: StudioHomebrewDraft[] = [],
): CharacterAudit {
  return {
    proposal,
    sheet,
    hpMax: sheet ? hpMax : null,
    backstory: proposal.backstory,
    appearance: proposal.appearance,
    issues,
    legal: sheet !== null && issues.every((item) => item.severity !== "error"),
    citations,
    homebrewToSave,
  };
}

function resolveAbilities(
  proposal: CharacterProposal,
  race: SrdRace | undefined,
  subrace: SrdSubrace | undefined,
  issues: StudioIssue[],
): Record<Dnd5eAbility, number> {
  const base = { ...proposal.baseAbilities };
  if (proposal.statMethod === "point-buy") {
    for (const ability of DND5E_ABILITIES) {
      if (DND5E_POINT_BUY_COSTS[base[ability]] === undefined) {
        issues.push(issue("abilities", "error", `${ability.toUpperCase()} ${base[ability]} is outside point buy (8–15).`));
      }
    }
    const cost = pointBuyTotal(base);
    if (Object.values(base).every((score) => DND5E_POINT_BUY_COSTS[score] !== undefined) && cost > DND5E_POINT_BUY_BUDGET) {
      issues.push(issue("abilities", "error", `Point buy costs ${cost}, over the ${DND5E_POINT_BUY_BUDGET}-point budget.`));
    }
  } else if (proposal.statMethod === "standard-array") {
    const got = DND5E_ABILITIES.map((ability) => base[ability]).sort((a, b) => b - a);
    const want = [...DND5E_STANDARD_ARRAY].sort((a, b) => b - a);
    if (got.some((score, index) => score !== want[index])) {
      issues.push(issue("abilities", "error", `Standard array must be ${DND5E_STANDARD_ARRAY.join(", ")} before racial bonuses. Got ${got.join(", ")}.`));
    }
  } else if (proposal.statMethod === "rolled") {
    for (const ability of DND5E_ABILITIES) {
      if (base[ability] < 3 || base[ability] > 18) {
        issues.push(issue("abilities", "error", `${ability.toUpperCase()} ${base[ability]} is outside the 3–18 range of 4d6 drop lowest.`));
      }
    }
  } else {
    for (const ability of DND5E_ABILITIES) {
      if (base[ability] < 1 || base[ability] > 20) {
        issues.push(issue("abilities", "error", `${ability.toUpperCase()} ${base[ability]} is outside 1–20.`));
      }
    }
    issues.push(issue("abilities", "warning", "Manual scores are not checked against point buy or the standard array."));
  }

  const bonuses: Partial<Record<Dnd5eAbility, number>> = { ...(race?.abilityBonuses ?? {}), ...(subrace?.abilityBonuses ?? {}) };
  if (race?.id === "half-elf") {
    const picks = [...new Set(proposal.flexibleAbilities.map(abilityIdOf).filter((id): id is Dnd5eAbility => id !== null && id !== "cha"))];
    if (picks.length !== 2) {
      issues.push(issue("abilities", "error", "Half-elf gets +1 to two abilities other than Charisma."));
    }
    proposal.flexibleAbilities = picks;
    for (const ability of picks) bonuses[ability] = (bonuses[ability] ?? 0) + 1;
  } else if (proposal.flexibleAbilities.length > 0) {
    proposal.flexibleAbilities = [];
  }

  const final = emptyAbilities();
  for (const ability of DND5E_ABILITIES) {
    const score = base[ability] + (bonuses[ability] ?? 0);
    if (score > 20) issues.push(issue("abilities", "warning", `${ability.toUpperCase()} was capped at 20.`));
    final[ability] = Math.min(20, Math.max(1, score));
  }
  return final;
}

function resolveSkills(
  proposal: CharacterProposal,
  race: SrdRace | undefined,
  classes: ClassLevel[],
  backgroundSkills: string[],
  issues: StudioIssue[],
): string[] {
  const granted = new Set<string>([...backgroundSkills, ...(race ? raceFixedSkills(race.id) : [])]);
  let remaining = [...new Set(proposal.skills.map(skillIdOf).filter((id): id is string => id !== null))].filter((id) => !granted.has(id));
  const unknown = proposal.skills.filter((skill) => skillIdOf(skill) === null);
  for (const skill of unknown) issues.push(issue("skills", "warning", `"${skill}" is not a skill and was dropped.`));

  const chosen: string[] = [];
  const primary = classes[0];
  if (primary) {
    const prof = classProficiencies(primary.name);
    const need = prof?.skillChoiceCount ?? 0;
    const allowed = new Set(prof?.skillChoices ?? []);
    const take = remaining.filter((id) => allowed.has(id)).slice(0, need);
    remaining = remaining.filter((id) => !take.includes(id));
    chosen.push(...take);
    if (take.length < need) {
      issues.push(issue("skills", "error", `${primary.name} needs ${need} skill${need === 1 ? "" : "s"} from its list; ${take.length} selected.`));
    }
  }

  for (const entry of classes.slice(1)) {
    const id = normalizeClassId(entry.name);
    const prof = classProficiencies(entry.name);
    let allowed: Set<string> | null = null;
    if (id === "bard") allowed = new Set(DND5E_SKILLS.map((skill) => skill.id));
    else if (id === "ranger" || id === "rogue") allowed = new Set(prof?.skillChoices ?? []);
    if (!allowed) continue;
    const take = remaining.find((skill) => allowed.has(skill));
    if (!take) {
      issues.push(issue("skills", "error", `Multiclass ${entry.name} grants one skill${id === "bard" ? "" : " from its list"}.`));
    } else {
      chosen.push(take);
      remaining = remaining.filter((skill) => skill !== take);
    }
  }

  if (race?.id === "half-elf") {
    const take = remaining.slice(0, 2);
    remaining = remaining.slice(take.length);
    chosen.push(...take);
    if (take.length < 2) issues.push(issue("skills", "error", "Half-elf Skill Versatility needs two skills you are not already proficient in."));
  }

  for (const extra of remaining) {
    issues.push(issue("skills", "warning", `${extra} is not granted by class, background, or species, so it was dropped.`));
  }
  return [...granted, ...chosen];
}

interface KeptSpell {
  name: string;
  level: number;
  srdId: string;
  forClass: string;
  prepared: boolean;
  racial: boolean;
  ability: Dnd5eAbility | "";
}

function resolveSpells(
  proposal: CharacterProposal,
  classes: ClassLevel[],
  scores: Record<Dnd5eAbility, number>,
  issues: StudioIssue[],
  library: StudioCatalog,
): { kept: KeptSpell[] } {
  const pool: { spell: SrdSpell; hint: string }[] = [];
  const seenSpell = new Set<string>();
  for (const entry of proposal.spells) {
    const custom = findEntry(library.spells, entry.name);
    const drafted = draftFor(proposal.homebrew, "spell", entry.name);
    const spell = findSpell(entry.name) ?? (custom?.origin === "custom" ? customSpellShape(custom.name, custom.data) : undefined) ?? (drafted ? customSpellShape(drafted.name, drafted.data) : undefined);
    if (!spell) {
      issues.push(issue("spells", "warning", allowsCustom(library.policy) ? `"${entry.name}" is homebrew; not SRD-validated, and it was dropped until it has a level and class list.` : `"${entry.name}" is not an SRD spell and was dropped.`));
      continue;
    }
    if (!findSpell(entry.name)) issues.push(issue("spells", "warning", `${spell.name} is homebrew; not SRD-validated.`));
    if (seenSpell.has(spell.id)) continue;
    seenSpell.add(spell.id);
    pool.push({ spell, hint: entry.forClass ? normalizeClassId(entry.forClass) : "" });
  }

  const kept: KeptSpell[] = [];
  const used = new Set<number>();

  if (proposal.race.trim().toLowerCase() === "high elf" || proposal.subrace.trim().toLowerCase() === "high elf") {
    const index = pool.findIndex((entry) => entry.spell.level === 0 && entry.spell.classes.includes("wizard"));
    if (index === -1) issues.push(issue("spells", "error", "High elf needs one wizard cantrip."));
    else {
      const spell = pool[index].spell;
      used.add(index);
      kept.push({ name: spell.name, level: 0, srdId: spell.id, forClass: "wizard", prepared: true, racial: true, ability: "int" });
    }
  }

  const multiclass = classes.length > 1;
  for (const entry of classes) {
    const classId = normalizeClassId(entry.name);
    const capCantrips = cantripCap(entry.name, entry.subclass, entry.level);
    const capKnown = knownCap(entry.name, entry.subclass, entry.level);
    const slotLevel = maxSlotLevel(entry.name, entry.subclass, entry.level);
    const ability = castingAbility(entry.name, entry.subclass);
    const eligible = (index: number, spell: SrdSpell) =>
      !used.has(index) &&
      spell.classes.includes(classId) &&
      (spell.level === 0 ? capCantrips > 0 : spell.level <= slotLevel && spell.level > 0);

    const cantrips = pool
      .map((item, index) => ({ item, index }))
      .filter(({ item, index }) => item.spell.level === 0 && eligible(index, item.spell))
      .sort((a, b) => Number(b.item.hint === classId) - Number(a.item.hint === classId));
    const takeCantrips = cantrips.slice(0, capCantrips);
    if (capCantrips > 0 && takeCantrips.length < capCantrips) {
      issues.push(issue("spells", "error", `${entry.name} knows ${capCantrips} cantrips; ${takeCantrips.length} legal cantrips were listed.`));
    }
    if (cantrips.length > capCantrips) {
      issues.push(issue("spells", "warning", `${entry.name} listed extra cantrips; kept ${capCantrips}.`));
    }
    for (const { item, index } of takeCantrips) {
      used.add(index);
      kept.push({ name: item.spell.name, level: 0, srdId: item.spell.id, forClass: classId, prepared: true, racial: false, ability });
    }

    const leveled = pool
      .map((item, index) => ({ item, index }))
      .filter(({ item, index }) => item.spell.level > 0 && eligible(index, item.spell))
      .sort((a, b) => Number(b.item.hint === classId) - Number(a.item.hint === classId));

    if (capKnown !== null) {
      const take = leveled.slice(0, capKnown);
      if (take.length < capKnown) {
        issues.push(issue("spells", "error", `${entry.name} knows ${capKnown} spells; ${take.length} legal spells were listed.`));
      }
      if (leveled.length > capKnown) issues.push(issue("spells", "warning", `${entry.name} listed extra spells; kept ${capKnown}.`));
      for (const { item, index } of take) {
        used.add(index);
        kept.push({ name: item.spell.name, level: item.spell.level, srdId: item.spell.id, forClass: classId, prepared: true, racial: false, ability });
      }
    } else if (usesSpellbook(entry.name)) {
      const book = wizardBookSize(entry.level);
      const ready = preparedCap(entry.name, entry.level, scores, multiclass);
      const take = leveled.slice(0, book);
      if (take.length < book) issues.push(issue("spells", "error", `A level ${entry.level} wizard spellbook has ${book} spells; ${take.length} were listed.`));
      if (leveled.length > book) issues.push(issue("spells", "warning", `Wizard spellbook capped at ${book} spells.`));
      take.forEach(({ item, index }, ordinal) => {
        used.add(index);
        kept.push({
          name: item.spell.name,
          level: item.spell.level,
          srdId: item.spell.id,
          forClass: classId,
          prepared: ordinal < ready,
          racial: false,
          ability,
        });
      });
    } else if (preparedCasterAbility(entry.name)) {
      const ready = preparedCap(entry.name, entry.level, scores, multiclass);
      const take = leveled.slice(0, ready);
      if (leveled.length > ready) issues.push(issue("spells", "warning", `${entry.name} can prepare ${ready} spells; extra spells were dropped.`));
      if (ready > 0 && take.length === 0) issues.push(issue("spells", "warning", `${entry.name} has no prepared spells yet.`));
      for (const { item, index } of take) {
        used.add(index);
        kept.push({ name: item.spell.name, level: item.spell.level, srdId: item.spell.id, forClass: classId, prepared: true, racial: false, ability });
      }
    }
  }

  for (let index = 0; index < pool.length; index += 1) {
    if (used.has(index)) continue;
    issues.push(issue("spells", "warning", `${pool[index].spell.name} is not on a class list this character can cast, so it was dropped.`));
  }
  return { kept };
}

function customClassHitDie(library: StudioCatalog, name: string): number | null {
  const entry = findEntry(library.classes, name);
  if (!entry) return null;
  const parsed = customClassDataSchema.safeParse(entry.data);
  return parsed.success ? parsed.data.hitDie : null;
}

function buildSheet(
  proposal: CharacterProposal,
  race: SrdRace,
  subrace: SrdSubrace | undefined,
  classes: ClassLevel[],
  skills: string[],
  spellPick: { kept: KeptSpell[] },
  scores: Record<Dnd5eAbility, number>,
  library: StudioCatalog,
): Dnd5eSheetData {
  const primary = classes[0];
  const prof = classProficiencies(primary.name);
  const features: { id: string; name: string; hpBonusPerLevel?: number; naturalArmorBase?: number; naturalArmorAbility?: Dnd5eAbility }[] = [];
  for (const entry of classes) {
    for (let level = 1; level <= entry.level; level += 1) {
      featuresAtExactLevel(entry.name, level).forEach((name, index) => {
        features.push({ id: `${normalizeClassId(entry.name)}-${level}-${index}`, name });
      });
      const srd = findSubclass(entry.name, entry.subclass);
      srd?.levels
        .filter((row) => row.level === level)
        .flatMap((row) => row.features ?? [])
        .forEach((name, index) => features.push({ id: `${srd.id}-${level}-${index}`, name }));
    }
  }
  if (subrace?.id === "hill-dwarf") features.push({ id: "hill-dwarf-toughness", name: "Dwarven Toughness", hpBonusPerLevel: 1 });
  const id = normalizeClassId(primary.name);
  if ((id === "barbarian" || id === "monk") && !proposal.equipment.some((name) => findSrdArmor(name) && findSrdArmor(name)!.category !== "Shield")) {
    features.push({
      id: "unarmored-defense",
      name: "Unarmored Defense",
      naturalArmorBase: 10,
      naturalArmorAbility: id === "barbarian" ? "con" : "wis",
    });
  }

  const history: number[] = [];
  let firstLevel = true;
  for (const entry of classes) {
    const die = classHitDie(entry.name) ?? customClassHitDie(library, entry.name) ?? 8;
    for (let level = 0; level < entry.level; level += 1) {
      history.push(firstLevel ? die : Math.floor(die / 2) + 1);
      firstLevel = false;
    }
  }

  const pools = new Map<number, number>();
  for (const entry of classes) {
    const die = classHitDie(entry.name) ?? customClassHitDie(library, entry.name) ?? 8;
    pools.set(die, (pools.get(die) ?? 0) + entry.level);
  }
  const hitDicePools = [...pools.entries()].map(([sides, total]) => ({ sides, total, available: total }));
  const single = classes.length === 1;
  const die = classHitDie(primary.name) ?? customClassHitDie(library, primary.name) ?? 8;

  const items = proposal.equipment.flatMap((name, index) => {
    const weapon = findSrdWeapon(name);
    if (weapon) {
      return [
        {
          id: `item-${index}`,
          name: weapon.name,
          quantity: 1,
          weight: weapon.weight,
          equipped: true,
          notes: "",
        },
      ];
    }
    const armor = findSrdArmor(name);
    if (armor) {
      return [
        {
          id: `item-${index}`,
          name: armor.name,
          quantity: 1,
          weight: armor.weight,
          equipped: true,
          armor: srdArmorToInventoryArmor(armor),
          notes: "",
        },
      ];
    }
    const gear = findSrdGear(name);
    if (gear) return [{ id: `item-${index}`, name: gear.name, quantity: 1, weight: gear.weight, equipped: false, notes: "" }];
    const custom = findEntry(library.items, name);
    const drafted = draftFor(proposal.homebrew, "item", name);
    const itemData = custom?.data ?? drafted?.data;
    const parsedItem = customItemDataSchema.safeParse(itemData);
    if (parsedItem.success && (custom || drafted)) {
      const data = parsedItem.data;
      return [
        {
          id: `item-${index}`,
          name: custom?.name ?? drafted!.name,
          quantity: 1,
          weight: data.weight,
          equipped: data.kind === "armor" || data.kind === "weapon",
          notes: data.description.slice(0, 200),
          armor:
            data.kind === "armor"
              ? {
                  baseAC: data.baseAC,
                  addDex: data.dexBonus,
                  maxDex: data.maxDexBonus,
                  category: data.armorCategory,
                  stealthDisadvantage: data.stealthDisadvantage,
                }
              : undefined,
        },
      ];
    }
    return [];
  });
  const unknownGear = proposal.equipment.filter(
    (name) => !findSrdWeapon(name) && !findSrdArmor(name) && !findSrdGear(name) && !findEntry(library.items, name) && !draftFor(proposal.homebrew, "item", name),
  );

  const attacks = items.flatMap((item) => {
    const weapon = findSrdWeapon(item.name);
    if (!weapon) return [];
    return [
      {
        id: `atk-${item.id}`,
        name: weapon.name,
        ability: weaponDefaultAbility(weapon.properties, weapon.range, scores.str, scores.dex),
        damageDice: weapon.damageDice,
        damageType: weapon.damageType,
      },
    ];
  });

  const primaryCasting = classes.map((entry) => castingAbility(entry.name, entry.subclass)).find((ability) => ability !== "") ?? "";
  const spells = spellPick.kept.map((spell, index) => ({
    id: `spell-${index}`,
    srdId: spell.srdId,
    name: spell.name,
    level: spell.level,
    prepared: spell.prepared,
    abilityOverride: spell.ability && spell.ability !== primaryCasting ? spell.ability : undefined,
  }));

  const personality = [
    proposal.personalityTraits && `Traits: ${proposal.personalityTraits}`,
    proposal.ideals && `Ideals: ${proposal.ideals}`,
    proposal.bonds && `Bonds: ${proposal.bonds}`,
    proposal.flaws && `Flaws: ${proposal.flaws}`,
  ]
    .filter(Boolean)
    .join("\n");

  const profLines = [
    prof ? `Saving throws: ${prof.savingThrows.join(", ")}` : "",
    prof && prof.armor.length > 0 ? `Armor: ${prof.armor.join(", ")}` : "",
    prof && prof.weapons.length > 0 ? `Weapons: ${prof.weapons.join(", ")}` : "",
    prof && prof.tools.length > 0 ? `Tools: ${prof.tools.join(", ")}` : "",
    `Languages: ${race.languages.join(", ")}`,
    backgroundFeature(proposal.background),
  ].filter(Boolean);

  const sheet = dnd5eSheetSchema.parse({
    class: primary.name,
    subclass: classes.length === 1 ? primary.subclass : primary.subclass,
    race: race.name,
    subrace: subrace?.name ?? "",
    background: proposal.background,
    alignment: proposal.alignment,
    level: classes.length > 1 ? classes.reduce((sum, entry) => sum + entry.level, 0) : primary.level,
    classes: classes.length > 1 ? classes : [],
    abilities: scores,
    saveProficiencies: prof?.savingThrows ?? [],
    skillProficiencies: skills,
    speed: race.speed,
    darkvisionFeet: darkvision(race, subrace),
    damageResistances: resistances(race, proposal.draconicAncestry),
    extraCritDice: race.extraCritDice ?? 0,
    hitDice: `${single ? primary.level : 1}d${die}`,
    hitDiceTotal: single ? primary.level : history.length,
    hitDiceAvailable: single ? primary.level : history.length,
    hitDicePools: single ? [] : hitDicePools,
    hpDiceHistory: history,
    attacks,
    spellSlots: rebuildSpellSlots([], classes),
    proficienciesText: profLines.join("\n"),
    featuresText: classLevelEntry(primary.name, primary.level)?.features?.join(", ") ?? "",
    equipmentText: unknownGear.join(", "),
    personalityText: personality,
    spellcastingAbility: primaryCasting,
    spells,
    items,
    currency: { gp: proposal.background.toLowerCase() === "acolyte" ? 15 : 0 },
    features,
  });
  return sheet;
}

function backgroundFeature(name: string): string {
  const found = SRD_BACKGROUNDS.find((item) => item.name.toLowerCase() === name.toLowerCase());
  return found ? `Background feature: ${found.feature}` : "";
}

const SECTION_FIELDS: Record<StudioSection, (keyof CharacterProposal)[]> = {
  identity: ["name", "race", "subrace", "classes", "background", "backgroundSkills", "alignment", "draconicAncestry", "level"],
  abilities: ["baseAbilities", "flexibleAbilities", "statMethod"],
  skills: ["skills", "backgroundSkills"],
  spells: ["spells"],
  equipment: ["equipment"],
  personality: ["personalityTraits", "ideals", "bonds", "flaws", "backstory", "appearance", "partyRole"],
};

/** Replace one section of a proposal, then the caller re-audits. */
export function applySection(base: CharacterProposal, section: StudioSection, patch: unknown): CharacterProposal {
  const loosened = loosenProposal(patch);
  const record = loosened && typeof loosened === "object" ? (loosened as Record<string, unknown>) : {};
  const next: Record<string, unknown> = { ...base, classes: base.classes.map((entry) => ({ ...entry })) };
  for (const field of SECTION_FIELDS[section]) {
    if (record[field] !== undefined) next[field] = record[field];
  }
  const parsed = characterProposalSchema.safeParse(next);
  if (!parsed.success) return base;
  return parsed.data;
}

export function studioCatalogText(maxSpellLevel: number, library?: StudioCatalog): string {
  const races = SRD_RACES.map((race) => {
    const subs = subracesFor(race).map((sub) => sub.name);
    return subs.length > 0 ? `${race.name} (${subs.join(", ")})` : race.name;
  }).join("; ");
  const classes = DND5E_CLASSES.map((entry) => {
    const subs = SRD_SUBCLASSES.filter((sub) => sub.parentClass === entry.name).map((sub) => `${sub.name} at ${sub.levels[0]?.level ?? 3}`);
    const extra = entry.name === "Fighter" ? ", Eldritch Knight at 3" : entry.name === "Rogue" ? ", Arcane Trickster at 3" : "";
    return `${entry.name} [${subs.join(", ")}${extra}]`;
  }).join("; ");
  const spells = SRD_SPELLS.filter((spell) => spell.level <= maxSpellLevel)
    .map((spell) => `${spell.name} L${spell.level} ${spell.classes.join("/")}`)
    .join("; ");
  return [
    `Species: ${races}.`,
    `Classes and subclasses: ${classes}.`,
    library && allowsCustom(library.policy)
      ? "Backgrounds, species, subclasses, spells, and items may be SRD or listed custom content. Unlisted ideas go in homebrew[]."
      : `SRD background: Acolyte (Insight, Religion). Any other background needs exactly two skill ids.`,
    `Skills: ${DND5E_SKILLS.map((skill) => skill.id).join(", ")}.`,
    `Point buy: scores 8–15, budget ${DND5E_POINT_BUY_BUDGET}, costs ${Object.entries(DND5E_POINT_BUY_COSTS)
      .map(([score, cost]) => `${score}=${cost}`)
      .join(" ")}. These are scores BEFORE racial bonuses.`,
    `Standard array before racial bonuses: ${DND5E_STANDARD_ARRAY.join(", ")}.`,
    `Spells you may name (SRD, up to level ${maxSpellLevel}): ${spells}.`,
    library ? catalogPrompt(library) : "",
  ]
    .filter(Boolean)
    .join("\n");
}

export function proposalJsonShape(): string {
  return JSON.stringify({
    name: "string",
    race: "Hill Dwarf",
    subrace: "Hill Dwarf",
    classes: [{ name: "Cleric", subclass: "Life", level: 1 }],
    level: 1,
    background: "Acolyte",
    backgroundSkills: [],
    alignment: "Lawful Good",
    statMethod: "point-buy",
    baseAbilities: { str: 8, dex: 10, con: 14, int: 10, wis: 15, cha: 12 },
    flexibleAbilities: [],
    draconicAncestry: "",
    skills: ["insight", "religion", "history", "medicine"],
    spells: [{ name: "Sacred Flame", forClass: "Cleric" }],
    equipment: ["Mace", "Scale Mail", "Shield"],
    homebrew: [{ kind: "background", name: "Street Oracle", parent: "", summary: "Reads omens in alley chalk", data: { skills: { fixed: ["insight", "perception"] } } }],
    personalityTraits: "string",
    ideals: "string",
    bonds: "string",
    flaws: "string",
    backstory: "string",
    appearance: "string",
    partyRole: "string",
  });
}
