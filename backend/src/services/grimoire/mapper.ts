import { z } from "zod";
import {
  CLASS_PROGRESSION,
  DND5E_CLASSES,
  DND5E_SKILLS,
  MARTIAL_PROGRESSION,
  casterTypeForClass,
  customContentDataSchemaFor,
  newEntityId,
  normalizeClassId,
  type CasterType,
  type CustomContentType,
} from "shared";
import type { GrimoireEntry } from "./client.js";
import {
  asBool,
  asRecord,
  asString,
  clampInt,
  clip,
  clipList,
  commaList,
  commaListOutsideParens,
  finiteNumber,
  idList,
  warningBag,
  type WarningBag,
} from "./text.js";

export const GRIMOIRE_IMPORTABLE_TYPES = [
  "spell",
  "item",
  "magic_item",
  "monster",
  "race",
  "subrace",
  "subclass",
  "background",
  "feat",
  "class",
] as const;

export type GrimoireImportableType = (typeof GRIMOIRE_IMPORTABLE_TYPES)[number];

const IMPORTABLE = new Set<string>(GRIMOIRE_IMPORTABLE_TYPES);

export function grimoireTypeToCustom(contentType: string): CustomContentType | null {
  if (contentType === "magic_item") return "item";
  if (IMPORTABLE.has(contentType)) return contentType as CustomContentType;
  return null;
}

export interface MappedContent {
  type: CustomContentType;
  name: string;
  data: unknown;
  warnings: string[];
  summary: string;
}

export type MapResult =
  | { ok: true; item: MappedContent }
  | { ok: false; name: string; error: string; skipped: boolean; warnings: string[] };

const ABILITIES = ["str", "dex", "con", "int", "wis", "cha"] as const;
type Ability = (typeof ABILITIES)[number];

const HIT_DICE = [6, 8, 10, 12];

const SAVE_ABILITIES: Record<string, Ability> = {
  strength: "str",
  dexterity: "dex",
  constitution: "con",
  intelligence: "int",
  wisdom: "wis",
  charisma: "cha",
};

const COIN_TO_GP: Record<string, number> = { cp: 0.01, sp: 0.1, ep: 0.5, gp: 1, pp: 10 };

const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
};

export function mapGrimoireEntry(entry: GrimoireEntry, resolved: Map<string, GrimoireEntry>): MapResult {
  const contentType = entry.content_type;
  const customType = grimoireTypeToCustom(contentType);
  const bag = warningBag();
  const data = asRecord(entry.data);
  const name = clip(entry.name || data.name, 60, "name", bag);
  if (!name) {
    return { ok: false, name: "Untitled", error: "Entry has no name.", skipped: false, warnings: bag.warnings };
  }
  if (!customType) {
    return {
      ok: false,
      name,
      error: `"${contentType || "unknown"}" is pulled in through the entries that reference it, not imported on its own.`,
      skipped: true,
      warnings: bag.warnings,
    };
  }

  const draft = draftFor(contentType, name, data, resolved, bag);
  const schema = customContentDataSchemaFor(customType);
  const parsed = schema.safeParse(draft);
  if (!parsed.success) {
    return {
      ok: false,
      name,
      error: schemaMessage(parsed.error),
      skipped: false,
      warnings: bag.warnings,
    };
  }
  return {
    ok: true,
    item: {
      type: customType,
      name,
      data: parsed.data,
      warnings: bag.warnings,
      summary: summarize(contentType, parsed.data),
    },
  };
}

export function referenceIds(entry: GrimoireEntry): string[] {
  const data = asRecord(entry.data);
  return [...idList(data.trait_ids), ...idList(data.feature_ids), ...idList(data.feature_id)];
}

function draftFor(
  contentType: string,
  name: string,
  data: Record<string, unknown>,
  resolved: Map<string, GrimoireEntry>,
  bag: WarningBag,
): unknown {
  switch (contentType) {
    case "spell":
      return mapSpell(data, bag);
    case "item":
      return mapItem(data, bag);
    case "magic_item":
      return mapMagicItem(data, bag);
    case "monster":
      return mapMonster(data, bag);
    case "race":
      return mapRace(data, resolved, bag, false);
    case "subrace":
      return mapRace(data, resolved, bag, true);
    case "subclass":
      return mapSubclass(name, data, resolved, bag);
    case "background":
      return mapBackground(data, resolved, bag);
    case "feat":
      return mapFeat(data, bag);
    case "class":
      return mapClass(name, data, resolved, bag);
    default:
      return {};
  }
}

function schemaMessage(error: z.ZodError): string {
  return error.issues
    .slice(0, 4)
    .map((issue) => `${issue.path.join(".") || "data"}: ${issue.message}`)
    .join("; ");
}

function summarize(contentType: string, data: unknown): string {
  const row = asRecord(data);
  switch (contentType) {
    case "spell":
      return [`Level ${row.level ?? "?"}`, asString(row.school)].filter(Boolean).join(" ");
    case "monster":
      return `CR ${row.cr ?? "?"} · AC ${row.ac ?? "?"} · HP ${row.hp ?? "?"}`;
    case "item":
      return [asString(row.kind), asString(row.category), asString(row.rarity)].filter(Boolean).join(" · ");
    case "magic_item":
      return [asString(row.rarity), asString(row.category)].filter(Boolean).join(" · ");
    case "race":
    case "subrace":
      return [asString(row.size), row.speed ? `${row.speed} ft.` : ""].filter(Boolean).join(" · ");
    case "class":
      return `d${row.hitDie ?? "?"} · ${asString(row.casterType) || "no spellcasting"}`;
    case "subclass":
      return asString(row.parentClass);
    case "background": {
      const skills = asRecord(asRecord(row.skills).fixed ? row.skills : {});
      const fixed = Array.isArray(skills.fixed) ? skills.fixed.map(String).join(", ") : "";
      return fixed;
    }
    case "feat":
      return asString(row.prereqText);
    default:
      return "";
  }
}

function mapSpell(data: Record<string, unknown>, bag: WarningBag) {
  const description = clip(data.description, 4000, "description", bag);
  const components = parseSpellComponents(asString(data.components), bag);
  const classes = clipList(
    commaList(asString(data.classes)).map((name) => name.toLowerCase()),
    12,
    30,
    "classes",
    bag,
  );
  const save = description.match(/\b(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)\s+saving throw/i);
  const damage = description.match(
    /(\d+d\d+(?:\s*[+-]\s*\d+)?)\s+(acid|bludgeoning|cold|fire|force|lightning|necrotic|piercing|poison|psychic|radiant|slashing|thunder)\b/i,
  );
  const draft: Record<string, unknown> = {
    description,
    level: clampInt(data.level, 0, 9, "spell level", bag, 0),
    school: clip(data.school, 30, "school", bag),
    castingTime: clip(data.casting_time, 120, "casting time", bag),
    range: clip(data.range, 60, "range", bag),
    duration: clip(data.duration, 60, "duration", bag),
    ritual: asBool(data.ritual),
    concentration: asBool(data.concentration),
    classes,
    components,
  };
  if (save) draft.saveAbility = SAVE_ABILITIES[save[1].toLowerCase()];
  if (/spell attack/i.test(description)) draft.requiresAttackRoll = true;
  if (damage) {
    draft.damageDice = clip(damage[1].replace(/\s+/g, ""), 30, "damage dice", bag);
    draft.damageType = damage[2].toLowerCase();
  }
  return draft;
}

function parseSpellComponents(raw: string, bag: WarningBag) {
  const text = raw.trim();
  const verbal = /(^|[^A-Za-z])V([^A-Za-z]|$)/.test(text);
  const somatic = /(^|[^A-Za-z])S([^A-Za-z]|$)/.test(text);
  const material = /(^|[^A-Za-z])M([^A-Za-z]|$)/.test(text);
  const paren = text.match(/\bM\b[^(]*\(([\s\S]*)\)\s*$/i);
  const inner = paren?.[1]?.trim() ?? "";
  return {
    verbal,
    somatic,
    material,
    materialConsumed: /consum/i.test(inner),
    materialCost: clip(inner, 120, "material component", bag),
  };
}

function mapItem(data: Record<string, unknown>, bag: WarningBag) {
  const kind = itemKind(data);
  const descriptionParts = [asString(data.description).trim()];
  const strength = finiteNumber(data.strength);
  if (strength != null && strength > 0 && !/strength/i.test(descriptionParts[0] ?? "")) {
    descriptionParts.push(`Strength requirement: ${Math.round(strength)}.`);
    bag.note("Strength requirement was added to the description.");
  }
  const weaponType = asString(data.weapon_type).trim();
  const properties = commaListOutsideParens(asString(data.properties));
  if (weaponType && !properties.some((prop) => prop.toLowerCase() === weaponType.toLowerCase())) {
    properties.unshift(weaponType);
  }
  const damage = parseWeaponDamage(asString(data.damage));
  const armor = parseArmor(asString(data.armor_class), asString(data.category), asString(data.stealth));
  return {
    description: clip(descriptionParts.filter(Boolean).join("\n\n"), 4000, "description", bag),
    kind,
    weight: clampNumber(data.weight, 0, 9999, "weight", bag, 0),
    value: clampNumber(parsePriceToGp(asString(data.cost)), 0, 999999, "cost", bag, 0),
    damageDice: kind === "weapon" ? clip(damage.dice, 30, "damage dice", bag) : "",
    damageType: kind === "weapon" ? clip(damage.type, 30, "damage type", bag) : "",
    properties: kind === "weapon" ? clipList(properties, 10, 40, "properties", bag) : [],
    baseAC: kind === "armor" ? armor.baseAC : 0,
    dexBonus: kind === "armor" ? armor.dexBonus : false,
    ...(kind === "armor" && armor.maxDexBonus !== undefined ? { maxDexBonus: armor.maxDexBonus } : {}),
    stealthDisadvantage: kind === "armor" ? armor.stealthDisadvantage : false,
    armorCategory: kind === "armor" ? armor.armorCategory : "medium",
    category: clip(data.category, 60, "category", bag),
  };
}

function mapMagicItem(data: Record<string, unknown>, bag: WarningBag) {
  return {
    description: clip(data.description, 4000, "description", bag),
    kind: "magic" as const,
    category: clip(data.item_type, 60, "item type", bag),
    rarity: clip(data.rarity, 30, "rarity", bag),
    requiresAttunement: asBool(data.attunement),
  };
}

function itemKind(data: Record<string, unknown>): "weapon" | "armor" | "gear" {
  const category = asString(data.category).toLowerCase();
  const weaponType = asString(data.weapon_type).trim();
  const damage = asString(data.damage).trim();
  const armor = asString(data.armor_class).trim();
  if (weaponType || /^\d+d\d+/.test(damage) || category.includes("weapon")) return "weapon";
  if (armor || category.includes("armor") || category.includes("shield")) return "armor";
  return "gear";
}

function parseWeaponDamage(raw: string): { dice: string; type: string } {
  const match = raw.trim().match(/^(\d+d\d+(?:\s*[+-]\s*\d+)?)(?:\s+([a-z][a-z ]*))?$/i);
  if (!match) return { dice: "", type: "" };
  return { dice: match[1].replace(/\s+/g, ""), type: (match[2] ?? "").trim().toLowerCase() };
}

function parseArmor(acText: string, category: string, stealth: string) {
  const base = Number(acText.match(/(\d+)/)?.[1] ?? 10);
  const dexBonus = /dex/i.test(acText);
  const maxMatch = acText.match(/max(?:imum)?\s*(?:of\s*)?\+?\s*(\d+)/i);
  const cat = category.toLowerCase();
  let armorCategory: "light" | "medium" | "heavy" | "shield" = "medium";
  if (cat.includes("shield")) armorCategory = "shield";
  else if (cat.includes("light")) armorCategory = "light";
  else if (cat.includes("heavy")) armorCategory = "heavy";
  else if (cat.includes("medium")) armorCategory = "medium";
  else if (!dexBonus) armorCategory = "heavy";
  else if (maxMatch) armorCategory = "medium";
  else armorCategory = "light";
  return {
    baseAC: Math.min(30, Math.max(0, Math.round(base))),
    dexBonus,
    maxDexBonus: maxMatch ? Math.min(10, Math.max(0, Number(maxMatch[1]))) : undefined,
    stealthDisadvantage: /disadvantage|yes|true/i.test(stealth),
    armorCategory,
  };
}

function parsePriceToGp(raw: string): number {
  const match = raw.trim().match(/([\d,.]+)\s*(cp|sp|ep|gp|pp)\b/i);
  if (!match) {
    const n = Number(raw.replace(/,/g, ""));
    return Number.isFinite(n) ? n : 0;
  }
  const amount = Number(match[1].replace(/,/g, ""));
  if (!Number.isFinite(amount)) return 0;
  return Math.round(amount * (COIN_TO_GP[match[2].toLowerCase()] ?? 1) * 100) / 100;
}

function clampNumber(value: unknown, min: number, max: number, field: string, bag: WarningBag, fallback: number): number {
  const n = typeof value === "number" ? value : finiteNumber(value);
  if (n === undefined || !Number.isFinite(n)) return fallback;
  if (n < min || n > max) {
    const clamped = Math.min(max, Math.max(min, n));
    bag.note(`${field} ${n} was outside ${min}–${max} and was clamped to ${clamped}.`);
    return clamped;
  }
  return n;
}

function mapMonster(data: Record<string, unknown>, bag: WarningBag) {
  const speed = parseSpeed(asString(data.speed), bag);
  const senses = parseSenses(asString(data.senses), bag);
  const body = parseMonsterBody(asString(data.description), bag);
  const subtype = asString(data.subtype).trim();
  let type = asString(data.type).trim() || "beast";
  if (subtype && !type.toLowerCase().includes(subtype.toLowerCase())) type = `${type} (${subtype})`;
  const cr = parseCr(data.cr, data.challenge);
  return {
    size: clip(data.size || "Medium", 20, "size", bag) || "Medium",
    type: clip(type, 30, "type", bag) || "beast",
    alignment: clip(data.alignment || "unaligned", 40, "alignment", bag) || "unaligned",
    cr: clampNumber(cr, 0, 30, "challenge rating", bag, 0),
    xp: clampInt(data.xp ?? xpFromChallenge(data.challenge), 0, 999999, "xp", bag, 0),
    ac: clampInt(data.armor_class, 0, 30, "armor class", bag, 10),
    hp: clampInt(data.hit_points, 1, 9999, "hit points", bag, 1),
    hitDice: clip(data.hit_dice, 20, "hit dice", bag),
    speed,
    str: clampInt(data.strength ?? data.str, 1, 30, "Strength", bag, 10),
    dex: clampInt(data.dexterity ?? data.dex, 1, 30, "Dexterity", bag, 10),
    con: clampInt(data.constitution ?? data.con, 1, 30, "Constitution", bag, 10),
    int: clampInt(data.intelligence ?? data.int, 1, 30, "Intelligence", bag, 10),
    wis: clampInt(data.wisdom ?? data.wis, 1, 30, "Wisdom", bag, 10),
    cha: clampInt(data.charisma ?? data.cha, 1, 30, "Charisma", bag, 10),
    passivePerception: senses.passivePerception,
    ...(senses.darkvision ? { darkvision: senses.darkvision } : {}),
    ...(senses.blindsight ? { blindsight: senses.blindsight } : {}),
    ...(senses.tremorsense ? { tremorsense: senses.tremorsense } : {}),
    ...(senses.truesight ? { truesight: senses.truesight } : {}),
    languages: clip(data.languages, 200, "languages", bag),
    damageVulnerabilities: clipList(commaList(firstText(data, "damage_vulnerabilities", "damage_vulnerability")), 10, 30, "damage vulnerabilities", bag),
    damageResistances: clipList(commaList(firstText(data, "damage_resistances", "damage_resistance")), 10, 30, "damage resistances", bag),
    damageImmunities: clipList(commaList(firstText(data, "damage_immunities", "damage_immunity")), 10, 30, "damage immunities", bag),
    conditionImmunities: clipList(commaList(firstText(data, "condition_immunities", "condition_immunity")), 15, 30, "condition immunities", bag),
    skills: parseSkills(asString(data.skills), bag),
    specialAbilities: body.specialAbilities,
    actions: body.actions,
    legendaryActions: body.legendaryActions,
    ...(body.legendaryActions.length > 0 ? { legendaryActionsPerRound: body.legendaryActionsPerRound } : {}),
  };
}

function firstText(data: Record<string, unknown>, ...keys: string[]): string {
  for (const key of keys) {
    const value = data[key];
    if (typeof value === "string" && value.trim()) return value;
  }
  return "";
}

function parseCr(cr: unknown, challenge: unknown): number {
  const direct = finiteNumber(cr);
  if (direct !== undefined) return direct;
  const raw = asString(challenge || cr).trim().toLowerCase();
  const frac = raw.match(/^(\d+)\s*\/\s*(\d+)/);
  if (frac && Number(frac[2]) !== 0) return Number(frac[1]) / Number(frac[2]);
  const n = Number(raw.match(/[\d.]+/)?.[0]);
  return Number.isFinite(n) ? n : 0;
}

function xpFromChallenge(challenge: unknown): number {
  const match = asString(challenge).replace(/,/g, "").match(/(\d+)\s*xp/i);
  return match ? Number(match[1]) : 0;
}

function parseSpeed(raw: string, bag: WarningBag) {
  const speed: Record<string, number> = {};
  if (/hover/i.test(raw)) bag.note("Fly speed includes hover; hover is not stored separately.");
  for (const part of raw.split(",")) {
    const match = part.match(/(\d+)/);
    if (!match) continue;
    const n = Math.min(200, Math.max(0, Number(match[1])));
    const text = part.toLowerCase();
    const key = text.includes("fly") ? "fly" : text.includes("swim") ? "swim" : text.includes("climb") ? "climb" : text.includes("burrow") ? "burrow" : "walk";
    if (speed[key] === undefined) speed[key] = n;
  }
  return speed;
}

function parseSenses(raw: string, bag: WarningBag) {
  const grab = (label: string) => {
    const match = raw.match(new RegExp(`${label}\\s+(\\d+)`, "i"));
    if (!match) return undefined;
    return clampInt(Number(match[1]), 0, 240, label, bag, 0);
  };
  const passive = raw.match(/passive\s+perception\s+(\d+)/i);
  return {
    passivePerception: passive ? clampInt(Number(passive[1]), 0, 30, "passive Perception", bag, 10) : 10,
    darkvision: grab("darkvision"),
    blindsight: grab("blindsight"),
    tremorsense: grab("tremorsense"),
    truesight: grab("truesight"),
  };
}

function parseSkills(raw: string, bag: WarningBag) {
  const skills: { name: string; bonus: number }[] = [];
  for (const part of commaList(raw)) {
    const match = part.match(/^([A-Za-z][A-Za-z ']*)\s*([+-]\d+)\s*$/);
    if (!match) continue;
    skills.push({
      name: clip(match[1], 30, "skill name", bag),
      bonus: clampInt(Number(match[2]), -5, 20, `${match[1].trim()} bonus`, bag, 0),
    });
    if (skills.length === 10) break;
  }
  if (commaList(raw).length > 10) bag.note("Dropped extra skills past the limit of 10.");
  return skills;
}

interface ParsedAction {
  name: string;
  desc: string;
  cost?: number;
  attackBonus?: number;
  damageDice?: string;
  damageType?: string;
}

function parseMonsterBody(raw: string, bag: WarningBag) {
  const normalized = raw
    .replace(/\r\n/g, "\n")
    .replace(/\*{2,3}([^*\n]+)\*{2,3}/g, "$1")
    .replace(/(^|\s)_([^_\n]+)_(?=\s|[.,:]|$)/g, "$1$2")
    .replace(/(^|\s)\*([^*\n]+)\*(?=\s|[.,:]|$)/g, "$1$2");

  type Section = "traits" | "actions" | "legendary" | "reactions";
  const sections: Record<Section, string[]> = { traits: [], actions: [], legendary: [], reactions: [] };
  let section: Section = "traits";
  for (const line of normalized.split("\n")) {
    const header = line.trim().match(/^(?:#{1,6}\s*)?(traits|special traits|actions|reactions|legendary actions)\s*:?\s*$/i);
    if (header) {
      const label = header[1].toLowerCase();
      section = label.startsWith("legendary") ? "legendary" : label.startsWith("reaction") ? "reactions" : label.startsWith("action") ? "actions" : "traits";
      continue;
    }
    sections[section].push(line);
  }

  const traits = parseSectionEntries(sections.traits.join("\n"));
  const actions = parseSectionEntries(sections.actions.join("\n"));
  const legendary = parseSectionEntries(sections.legendary.join("\n"));
  const reactions = parseSectionEntries(sections.reactions.join("\n"));

  const specialAbilities = [
    ...traits.entries.map((entry) => clipAbility(entry, bag)),
    ...reactions.entries.map((entry) => clipAbility({ ...entry, name: `Reaction: ${entry.name}` }, bag)),
  ];
  if (reactions.entries.length > 0) bag.note("Reactions were stored as traits.");

  if (specialAbilities.length === 0 && actions.entries.length === 0 && legendary.entries.length === 0 && normalized.trim()) {
    specialAbilities.push(clipAbility({ name: "Description", desc: normalized.trim() }, bag));
    bag.note("Could not split the stat block into traits and actions; stored it as one trait.");
  }

  const legendaryCount = legendary.preamble.match(/take\s+(\d+)\s+legendary/i);
  const perRound = legendaryCount ? clampInt(Number(legendaryCount[1]), 1, 5, "legendary actions per round", bag, 3) : 3;

  return {
    specialAbilities: capList(specialAbilities, 10, "traits", bag),
    actions: capList(actions.entries.map((entry) => clipAttack(entry, bag, false)), 10, "actions", bag),
    legendaryActions: capList(legendary.entries.map((entry) => clipAttack(entry, bag, true)), 10, "legendary actions", bag),
    legendaryActionsPerRound: perRound,
  };
}

function capList<T>(items: T[], max: number, field: string, bag: WarningBag): T[] {
  if (items.length > max) bag.note(`Dropped ${items.length - max} extra ${field} past the limit of ${max}.`);
  return items.slice(0, max);
}

function parseSectionEntries(text: string): { preamble: string; entries: { name: string; desc: string }[] } {
  const entries: { name: string; desc: string }[] = [];
  const preamble: string[] = [];
  let current: { name: string; desc: string[] } | null = null;
  const flush = () => {
    if (!current) return;
    entries.push({ name: current.name, desc: current.desc.join(" ").replace(/\s+/g, " ").trim() });
    current = null;
  };
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const match = trimmed.match(/^([A-Z][^.]{0,80})\.\s*(.*)$/);
    const name = match?.[1]?.trim() ?? "";
    const words = name.split(/\s+/).filter(Boolean);
    const usable =
      !!match &&
      words.length >= 1 &&
      words.length <= 8 &&
      name.length <= 60 &&
      !name.includes(",") &&
      !/^(the|a|an|only|this|it|when|if)\b/i.test(name);
    if (usable && match) {
      flush();
      current = { name, desc: match[2] ? [match[2]] : [] };
    } else if (current) {
      current.desc.push(trimmed);
    } else {
      preamble.push(trimmed);
    }
  }
  flush();
  return { preamble: preamble.join(" "), entries };
}

function clipAbility(entry: { name: string; desc: string }, bag: WarningBag) {
  return {
    name: clip(entry.name, 60, "trait name", bag) || "Trait",
    desc: clip(entry.desc, 500, `${entry.name} description`, bag),
  };
}

function clipAttack(entry: { name: string; desc: string }, bag: WarningBag, legendary: boolean): ParsedAction {
  const costMatch = entry.name.match(/\s*\(costs\s+(\d+)\s+actions?\)\s*/i);
  const name = costMatch ? entry.name.replace(costMatch[0], "").trim() : entry.name;
  const attack = parseAttack(entry.desc);
  const action: ParsedAction = {
    name: clip(name, 60, "action name", bag) || "Action",
    desc: clip(entry.desc, 500, `${name} description`, bag),
    ...attack,
  };
  if (legendary) action.cost = costMatch ? clampInt(Number(costMatch[1]), 1, 3, "legendary action cost", bag, 1) : 1;
  return action;
}

function parseAttack(desc: string): { attackBonus?: number; damageDice?: string; damageType?: string } {
  const toHit = desc.match(/([+-]\d+)\s+to hit/i);
  const damage =
    desc.match(/hit:\s*(?:\d+\s*)?\(([^)]+)\)\s*([a-z]+)/i) ??
    desc.match(/hit:\s*(\d+d\d+(?:\s*[+-]\s*\d+)?)\s*([a-z]+)/i);
  const out: { attackBonus?: number; damageDice?: string; damageType?: string } = {};
  if (toHit) {
    const bonus = Number(toHit[1]);
    out.attackBonus = Math.min(20, Math.max(-5, bonus));
  }
  if (damage) {
    const dice = damage[1].replace(/\s+/g, "");
    if (dice.length <= 30) out.damageDice = dice;
    out.damageType = damage[2].toLowerCase().slice(0, 30);
  }
  return out;
}

function mapRace(data: Record<string, unknown>, resolved: Map<string, GrimoireEntry>, bag: WarningBag, subrace: boolean) {
  const bonuses: Partial<Record<Ability, number>> = {};
  for (const ability of ABILITIES) {
    const long = ability === "str" ? data.strength_increase : ability === "dex" ? data.dexterity_increase : ability === "con" ? data.constitution_increase : ability === "int" ? data.intelligence_increase : ability === "wis" ? data.wisdom_increase : data.charisma_increase;
    const value = finiteNumber(data[`${ability}_increase`] ?? long);
    if (value === undefined || value === 0) continue;
    bonuses[ability] = clampInt(value, -4, 4, `${ability} increase`, bag, 0);
  }

  const traits = raceTraits(data, resolved, bag);
  const skills = skillIds(stringList(data.skill_proficiencies), bag);
  if (skills.length > 0) {
    traits.push({
      id: newEntityId("trait"),
      name: "Skill Proficiencies",
      description: clip(skills.join(", "), 1000, "skill proficiencies", bag),
      skillProficiencies: skills.slice(0, 18),
    });
  }
  const hpPerLevel = finiteNumber(data.hp_per_level);
  if (hpPerLevel != null && hpPerLevel !== 0) {
    traits.push({
      id: newEntityId("trait"),
      name: "Extra Hit Points",
      description: clip(`Gain ${hpPerLevel} hit points per level.`, 1000, "hit points per level", bag),
      hpBonusPerLevel: clampInt(hpPerLevel, -4, 4, "hit points per level", bag, 0),
    });
  }
  const description = asString(data.description).trim();
  if (description) {
    traits.push({
      id: newEntityId("trait"),
      name: "Description",
      description: clip(description, 1000, "description", bag),
    });
  }

  const languages = clipList(commaList(asString(data.languages)), 20, 40, "languages", bag);
  const kept = traits.slice(0, 20);
  if (traits.length > 20) bag.note(`Dropped ${traits.length - 20} extra traits past the limit of 20.`);

  if (subrace) {
    const speed = finiteNumber(data.speed);
    return {
      parentRace: clip(data.race, 60, "parent race", bag),
      abilityBonuses: bonuses,
      speed: speed === undefined ? 0 : clampInt(speed, 0, 200, "speed", bag, 0),
      traits: kept,
    };
  }
  return {
    abilityBonuses: bonuses,
    speed: clampInt(data.speed, 0, 200, "speed", bag, 30),
    size: clip(data.size || "Medium", 20, "size", bag) || "Medium",
    languages,
    traits: kept,
  };
}

function raceTraits(data: Record<string, unknown>, resolved: Map<string, GrimoireEntry>, bag: WarningBag) {
  const traits: Record<string, unknown>[] = [];
  const seen = new Set<string>();
  for (const id of idList(data.trait_ids)) {
    const entry = resolved.get(id);
    if (!entry || entry.missing) {
      bag.note(`Trait "${id}" could not be resolved.`);
      continue;
    }
    const traitData = asRecord(entry.data);
    const name = clip(entry.name || traitData.name, 60, "trait name", bag) || "Trait";
    const description = clip(traitData.description, 1000, `${name} description`, bag);
    const darkvision = darkvisionFeet(`${name}. ${description}`, bag);
    traits.push({
      id: safeId(entry.entry_id || id, "trait"),
      name,
      description,
      ...(darkvision ? { darkvisionFeet: darkvision } : {}),
    });
    seen.add(name.toLowerCase());
  }
  for (const name of commaList(asString(data.traits))) {
    if (seen.has(name.toLowerCase())) continue;
    traits.push({ id: newEntityId("trait"), name: clip(name, 60, "trait name", bag) || "Trait", description: "" });
    seen.add(name.toLowerCase());
  }
  return traits;
}

function darkvisionFeet(text: string, bag: WarningBag): number | undefined {
  if (!/darkvision|dim light within/i.test(text)) return undefined;
  const match =
    text.match(/darkvision[^\d]{0,40}(\d+)\s*(?:feet|ft)/i) ??
    text.match(/dim light within (\d+)\s*(?:feet|ft)/i) ??
    text.match(/(\d+)\s*(?:feet|ft)[^\n.]{0,24}darkvision/i);
  if (!match) return undefined;
  return clampInt(Number(match[1]), 0, 300, "darkvision", bag, 0);
}

function safeId(raw: string, prefix: string): string {
  const cleaned = raw.replace(/[^A-Za-z0-9_.:-]/g, "").slice(0, 80);
  return cleaned || newEntityId(prefix);
}

function mapSubclass(name: string, data: Record<string, unknown>, resolved: Map<string, GrimoireEntry>, bag: WarningBag) {
  const fallbackLevel = clampInt(data.level, 1, 20, "subclass level", bag, 3);
  const features: Record<string, unknown>[] = [];
  const seen = new Set<string>();
  for (const id of idList(data.feature_ids)) {
    const entry = resolved.get(id);
    if (!entry || entry.missing) {
      bag.note(`Feature "${id}" could not be resolved.`);
      continue;
    }
    const feature = featureDraft(entry, fallbackLevel, bag);
    features.push(feature);
    seen.add(asString(feature.name).toLowerCase());
  }
  for (const featureName of stringList(data.feature_names).flatMap((item) => commaList(item))) {
    if (seen.has(featureName.toLowerCase())) continue;
    features.push({
      id: newEntityId("subclass-feature"),
      level: fallbackLevel,
      name: clip(featureName, 60, "feature name", bag) || "Feature",
      description: "",
    });
  }
  const description = asString(data.description).trim();
  if (description && !features.some((feature) => asString(feature.description) === description)) {
    features.unshift({
      id: newEntityId("subclass-feature"),
      level: fallbackLevel,
      name: clip(name, 60, "subclass name", bag) || "Subclass",
      description: clip(description, 1000, "description", bag),
    });
  }
  const hp = finiteNumber(data.hp_per_level);
  if (hp != null && hp !== 0) {
    features.push({
      id: newEntityId("subclass-feature"),
      level: fallbackLevel,
      name: "Extra Hit Points",
      description: `Gain ${hp} hit points per level.`,
      hpBonusPerLevel: clampInt(hp, -4, 4, "hit points per level", bag, 0),
    });
  }
  const kept = features.slice(0, 30);
  if (features.length > 30) bag.note(`Dropped ${features.length - 30} extra features past the limit of 30.`);
  return {
    parentClass: clip(data.class, 60, "parent class", bag),
    features: kept,
  };
}

function featureDraft(entry: GrimoireEntry, fallbackLevel: number, bag: WarningBag) {
  const data = asRecord(entry.data);
  const name = clip(entry.name || data.name, 60, "feature name", bag) || "Feature";
  return {
    id: safeId(entry.entry_id, "subclass-feature"),
    level: clampInt(data.level, 1, 20, `${name} level`, bag, fallbackLevel),
    name,
    description: clip(data.description, 1000, `${name} description`, bag),
  };
}

function mapBackground(data: Record<string, unknown>, resolved: Map<string, GrimoireEntry>, bag: WarningBag) {
  const skills = clipList(skillIds(stringList(data.skill_proficiencies), bag), 18, 40, "skills", bag);
  const tools = clipList(commaList(asString(data.tool_proficiencies)), 20, 40, "tools", bag);
  if (/of your choice/i.test(asString(data.tool_proficiencies))) {
    bag.note("Tool choices were stored as text, not as a picker.");
  }
  const languages = parseLanguages(asString(data.languages), bag);
  const equipment = parseEquipment(asString(data.equipment), bag);
  const featureId = asString(data.feature_id).trim();
  const resolvedFeature = featureId ? resolved.get(featureId) : undefined;
  if (featureId && (!resolvedFeature || resolvedFeature.missing)) bag.note(`Feature "${featureId}" could not be resolved.`);
  const featureNameRaw = asString(data.feature).trim();
  const resolvedName = resolvedFeature && !resolvedFeature.missing ? asString(resolvedFeature.name) : "";
  const resolvedDesc = resolvedFeature && !resolvedFeature.missing ? asString(asRecord(resolvedFeature.data).description) : "";
  let featureName = resolvedName || featureNameRaw;
  let featureDesc = resolvedDesc || asString(data.description);
  if (!resolvedName && featureNameRaw.length > 60 && !asString(data.description).trim()) {
    featureName = "Feature";
    featureDesc = featureNameRaw;
  } else if (resolvedDesc && asString(data.description).trim() && asString(data.description).trim() !== resolvedDesc.trim()) {
    featureDesc = `${resolvedDesc}\n\n${asString(data.description).trim()}`;
  }
  const features = featureName.trim() || featureDesc.trim()
    ? [{
        id: safeId(featureId || newEntityId("bg-feature"), "bg-feature"),
        name: clip(featureName || "Feature", 60, "feature name", bag) || "Feature",
        description: clip(featureDesc, 500, "feature description", bag),
      }]
    : [];
  return {
    skills: { fixed: skills, choices: [] },
    tools: { fixed: tools, choices: [] },
    languages: { fixed: languages.fixed, anyCount: languages.anyCount },
    equipment: { items: equipment.items, gold: equipment.gp, startingCurrency: equipment.currency },
    features,
  };
}

function skillIds(names: string[], bag: WarningBag): string[] {
  const out: string[] = [];
  for (const name of names) {
    const trimmed = name.trim();
    if (!trimmed) continue;
    const lower = trimmed.toLowerCase();
    const found = DND5E_SKILLS.find((skill) => skill.id === lower || skill.name.toLowerCase() === lower);
    if (found) {
      out.push(found.id);
      continue;
    }
    const slug = lower.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
    if (!slug) continue;
    bag.note(`Skill "${trimmed}" is not a standard skill; stored as "${slug}".`);
    out.push(slug);
  }
  return out;
}

function stringList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((item) => asString(item).trim()).filter(Boolean);
  if (typeof value === "string" && value.trim()) return [value.trim()];
  return [];
}

function parseLanguages(raw: string, bag: WarningBag): { fixed: string[]; anyCount: number } {
  const text = raw.trim();
  if (!text) return { fixed: [], anyCount: 0 };
  const choice = text.match(/\b(one|two|three|four|five|six|seven|eight|nine|ten|\d+)\b(?:\s+\w+){0,3}\s+of your choice/i);
  let anyCount = 0;
  let rest = text;
  if (choice && choice.index !== undefined) {
    const token = choice[1].toLowerCase();
    anyCount = NUMBER_WORDS[token] ?? Number(token);
    if (!Number.isFinite(anyCount)) anyCount = 0;
    anyCount = clampInt(anyCount, 0, 10, "language choices", bag, 0);
    rest = `${text.slice(0, choice.index)} ${text.slice(choice.index + choice[0].length)}`;
  }
  const fixed = clipList(
    commaList(rest.replace(/\band\b/gi, ",")).filter((part) => !/^languages?$/i.test(part)),
    10,
    40,
    "languages",
    bag,
  );
  return { fixed, anyCount };
}

function parseEquipment(raw: string, bag: WarningBag) {
  const currency = { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };
  const withoutCoins = raw.replace(/(\d+)\s*(cp|sp|ep|gp|pp)\b/gi, (_all, amount: string, unit: string) => {
    const key = unit.toLowerCase() as keyof typeof currency;
    currency[key] += Number(amount);
    return "";
  });
  const items = commaList(withoutCoins.replace(/\band\b/gi, ","))
    .map((item) => item.replace(/\b(a pouch containing|containing)\b/gi, "").replace(/\s+/g, " ").trim())
    .filter((item) => item && !/^a pouch$/i.test(item) && !/^pouch$/i.test(item));
  for (const key of Object.keys(currency) as (keyof typeof currency)[]) {
    currency[key] = clampInt(currency[key], 0, 999999, key, bag, 0);
  }
  return {
    items: clipList(items, 20, 200, "equipment", bag),
    gp: currency.gp,
    currency,
  };
}

function mapFeat(data: Record<string, unknown>, bag: WarningBag) {
  const category = asString(data.category).trim();
  let description = asString(data.description).trim();
  if (category && !description.toLowerCase().includes(category.toLowerCase())) {
    description = `(${category}) ${description}`.trim();
  }
  return {
    description: clip(description, 2000, "description", bag),
    prereqText: clip(data.prerequisite, 120, "prerequisite", bag),
  };
}

function mapClass(name: string, data: Record<string, unknown>, resolved: Map<string, GrimoireEntry>, bag: WarningBag) {
  const hitDie = snapHitDie(finiteNumber(data.hit_die), name, bag);
  const casterType = mapCasterType(name, data);
  const srdLevels = srdClassLevels(name, bag);
  let levels = srdLevels;
  if (srdLevels) {
    bag.note("Used the built-in SRD class table for level-by-level progression.");
  } else {
    levels = levelsFromFeatures(data, resolved, bag);
    bag.note("No built-in class table for this class; feature names were placed on their levels.");
  }
  const dropped = [data.description, data.primary_ability, data.saving_throws, data.armor_training, data.weapon_proficiencies, data.tool_proficiencies, data.skill_choices, data.skill_options]
    .some((value) => (Array.isArray(value) ? value.length > 0 : asString(value).trim() !== ""));
  if (dropped) bag.note("Class description and proficiencies are not stored on custom classes.");
  return { hitDie, casterType, levels };
}

function snapHitDie(value: number | undefined, className: string, bag: WarningBag): number {
  if (value != null && HIT_DICE.includes(value)) return value;
  const srd = DND5E_CLASSES.find((row) => row.name.toLowerCase() === className.trim().toLowerCase());
  if (value == null) return srd?.hitDie ?? 8;
  const snapped = HIT_DICE.reduce((best, die) => (Math.abs(die - value) < Math.abs(best - value) ? die : best));
  bag.note(`Hit die ${value} is not supported; used d${snapped}.`);
  return snapped;
}

function mapCasterType(className: string, data: Record<string, unknown>): CasterType {
  const raw = asString(data.caster_type).trim().toLowerCase();
  if (raw === "prepared" || raw === "known" || raw === "pact" || raw === "none") return raw;
  if (data.prepares === true) return "prepared";
  if (raw === "full" || raw === "half" || raw === "third") return data.prepares === false ? "known" : "prepared";
  return casterTypeForClass(className);
}

function srdClassLevels(className: string, bag: WarningBag) {
  const id = normalizeClassId(className);
  const rows = CLASS_PROGRESSION[id];
  if (!rows) return null;
  const martialByLevel = new Map((MARTIAL_PROGRESSION[id] ?? []).map((row) => [row.level, row]));
  const merged = new Map<number, Record<string, unknown>>();
  for (const row of rows) {
    const existing = merged.get(row.level) ?? { level: row.level, features: [] as string[] };
    if (row.cantripsKnown !== undefined) existing.cantripsKnown = row.cantripsKnown;
    if (row.spellsKnown !== undefined) existing.spellsKnown = row.spellsKnown;
    if (row.slots) {
      existing.slots = Object.fromEntries(Object.entries(row.slots).map(([key, value]) => [String(key), value]));
    }
    if (row.features?.length) existing.features = [...(existing.features as string[]), ...row.features];
    merged.set(row.level, existing);
  }
  return [...merged.values()]
    .sort((a, b) => Number(a.level) - Number(b.level))
    .map((row) => {
      const features = clipList((row.features as string[]) ?? [], 10, 60, `level ${row.level} features`, bag);
      const martial = martialByLevel.get(Number(row.level));
      const { features: _features, ...rest } = row;
      return {
        ...rest,
        ...(features.length > 0 ? { features } : {}),
        ...(martial ? { martial: { ...martial } } : {}),
      };
    });
}

function levelsFromFeatures(data: Record<string, unknown>, resolved: Map<string, GrimoireEntry>, bag: WarningBag) {
  const byLevel = new Map<number, string[]>();
  let described = false;
  const add = (featureName: string, level: number, description: string) => {
    if (description.trim()) described = true;
    const clipped = clip(featureName, 60, "feature name", bag);
    if (!clipped) return;
    const list = byLevel.get(level) ?? [];
    if (list.length >= 10) {
      bag.note(`Dropped feature "${clipped}" at level ${level} (10 feature limit).`);
      return;
    }
    list.push(clipped);
    byLevel.set(level, list);
  };
  for (const id of idList(data.feature_ids)) {
    const entry = resolved.get(id);
    if (!entry || entry.missing) {
      bag.note(`Feature "${id}" could not be resolved.`);
      continue;
    }
    const feature = asRecord(entry.data);
    add(entry.name || asString(feature.name), clampInt(feature.level, 1, 20, "feature level", bag, 1), asString(feature.description));
  }
  if (byLevel.size === 0) {
    for (const featureName of stringList(data.feature_names).flatMap((item) => commaList(item))) {
      add(featureName, 1, "");
    }
  }
  if (described) bag.note("Class feature descriptions are not stored on custom classes.");
  if (byLevel.size === 0) return [];
    return [...byLevel.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([level, features]) => ({ level, features }));
}
