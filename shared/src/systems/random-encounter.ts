// Random encounter building for the DM tools.
//
// 2014 thresholds and the monster-count multiplier follow the Dungeon Master's Guide
// encounter-building rules (XP threshold per character, then ×1 / ×1.5 / ×2 / ×2.5 / ×3 / ×4
// by how many monsters are on the table, shifted one band when the party has fewer than
// three characters or six or more). 2024 Low / Moderate / High budgets are the SRD 5.2
// "XP Budget per Character" table: add each character's budget and spend monster XP with
// no encounter multiplier. Monster XP by CR is the shared 5e table (unchanged in 2024).
//
// Everything here is pure. The same seed and catalog always rebuild the same fight.

import { z } from "zod";
import { abilityModifier } from "./dnd5e.js";

export const ENCOUNTER_TERRAINS = [
  "forest",
  "dungeon",
  "urban",
  "underdark",
  "coastal",
  "mountain",
  "swamp",
  "desert",
  "arctic",
  "grassland",
] as const;
export type EncounterTerrain = (typeof ENCOUNTER_TERRAINS)[number];

export const ENCOUNTER_SHAPES = ["single", "boss-minions", "horde", "mixed"] as const;
export type EncounterShape = (typeof ENCOUNTER_SHAPES)[number];

export const ENCOUNTER_SOURCES = ["srd", "pack", "custom"] as const;
export type EncounterSource = (typeof ENCOUNTER_SOURCES)[number];

export const DIFFICULTIES_2014 = ["easy", "medium", "hard", "deadly"] as const;
export type Difficulty2014 = (typeof DIFFICULTIES_2014)[number];

export const DIFFICULTIES_2024 = ["low", "moderate", "high"] as const;
export type Difficulty2024 = (typeof DIFFICULTIES_2024)[number];

export type EncounterRuleset = "2014" | "2024";

export interface EncounterSpeed {
  walk?: number;
  fly?: number;
  swim?: number;
  climb?: number;
  burrow?: number;
}

/** A monster the generator is allowed to put in a fight. `xp` is the stat-block value
 * (0 when the creature isn't a combatant). Selection replaces it with the effective XP. */
export interface EncounterCandidate {
  id: string;
  name: string;
  cr: number;
  xp: number;
  hp: number;
  ac: number;
  type: string;
  size: string;
  source: EncounterSource;
  dex: number;
  /** When set, these terrains are used instead of the name/type heuristic. */
  terrains?: EncounterTerrain[];
  speed?: EncounterSpeed;
}

export interface GeneratedSlot {
  index: number;
  monsterId: string;
  name: string;
  cr: number;
  xp: number;
  hp: number;
  ac: number;
  type: string;
  size: string;
  source: EncounterSource;
  dex: number;
  locked: boolean;
}

export interface GeneratedEncounter {
  seed: number;
  ruleset: EncounterRuleset;
  difficulty: Difficulty2014 | Difficulty2024;
  budget: number;
  rawXp: number;
  /** 1 under the 2024 rules. The 2014 monster-count multiplier otherwise. */
  multiplier: number;
  adjustedXp: number;
  /** Highest difficulty band this XP actually reaches, or "trivial" when it misses Easy/Low. */
  achieved: string;
  partyLevels: number[];
  terrain: EncounterTerrain | null;
  types: string[];
  shape: EncounterShape;
  maxMonsters: number | null;
  sources: EncounterSource[];
  slots: GeneratedSlot[];
  warnings: string[];
  skippedMalformed: number;
}

export type GenerateEncounterInput = {
  partyLevels: number[];
  terrain: EncounterTerrain | null;
  /** Empty means every creature type. */
  types: string[];
  shape: EncounterShape;
  /** Null means the shape's own cap. */
  maxMonsters: number | null;
  /** Empty means every source. */
  sources: EncounterSource[];
  seed: number;
  catalog: EncounterCandidate[];
} & (
  | { ruleset: "2014"; difficulty: Difficulty2014 }
  | { ruleset: "2024"; difficulty: Difficulty2024 }
);

// --- XP tables ----------------------------------------------------------------

/** XP by challenge rating. CR 0 combatants are 10; a stat block that lists 0 XP is a
 * noncombatant and is handled separately. */
const XP_BY_CR: ReadonlyArray<readonly [number, number]> = [
  [0, 10],
  [0.125, 25],
  [0.25, 50],
  [0.5, 100],
  [1, 200],
  [2, 450],
  [3, 700],
  [4, 1100],
  [5, 1800],
  [6, 2300],
  [7, 2900],
  [8, 3900],
  [9, 5000],
  [10, 5900],
  [11, 7200],
  [12, 8400],
  [13, 10000],
  [14, 11500],
  [15, 13000],
  [16, 15000],
  [17, 18000],
  [18, 20000],
  [19, 22000],
  [20, 25000],
  [21, 33000],
  [22, 41000],
  [23, 50000],
  [24, 62000],
  [25, 75000],
  [26, 90000],
  [27, 105000],
  [28, 120000],
  [29, 135000],
  [30, 155000],
];

const THRESHOLD_2014: Record<Difficulty2014, readonly number[]> = {
  // index 0 unused; index = character level
  easy: [0, 25, 50, 75, 125, 250, 300, 350, 450, 550, 600, 800, 1000, 1100, 1250, 1400, 1600, 2000, 2100, 2400, 2800],
  medium: [0, 50, 100, 150, 250, 500, 600, 750, 900, 1100, 1200, 1600, 2000, 2200, 2500, 2800, 3200, 3900, 4200, 4900, 5700],
  hard: [0, 75, 150, 225, 375, 750, 900, 1100, 1400, 1600, 1900, 2400, 3000, 3400, 3800, 4300, 4800, 5900, 6300, 7300, 8500],
  deadly: [0, 100, 200, 400, 500, 1100, 1400, 1700, 2100, 2400, 2800, 3600, 4500, 5100, 5700, 6400, 7200, 8800, 9500, 10900, 12700],
};

const BUDGET_2024: Record<Difficulty2024, readonly number[]> = {
  low: [0, 50, 100, 150, 250, 500, 600, 750, 1000, 1300, 1600, 1900, 2200, 2600, 2900, 3300, 3800, 4500, 5000, 5500, 6400],
  moderate: [0, 75, 150, 225, 375, 750, 1000, 1300, 1700, 2000, 2300, 2900, 3700, 4200, 4900, 5400, 6100, 7200, 8700, 10700, 13200],
  high: [0, 100, 200, 400, 500, 1100, 1400, 1700, 2100, 2600, 3100, 4100, 4700, 5400, 6200, 7800, 9800, 11700, 14200, 17200, 22000],
};

const MULTIPLIER_BANDS = [1, 1.5, 2, 2.5, 3, 4] as const;

export function xpForCr(cr: number): number | null {
  const row = XP_BY_CR.find(([value]) => value === cr);
  return row ? row[1] : null;
}

export function clampPartyLevel(level: number): number | null {
  if (!Number.isFinite(level)) return null;
  const n = Math.floor(level);
  if (n < 1 || n > 20) return null;
  return n;
}

export function characterXpBudget(
  level: number,
  ruleset: EncounterRuleset,
  difficulty: Difficulty2014 | Difficulty2024,
): number {
  const lvl = clampPartyLevel(level);
  if (lvl == null) return 0;
  if (ruleset === "2014") {
    const table = THRESHOLD_2014[difficulty as Difficulty2014];
    return table ? table[lvl] : 0;
  }
  const table = BUDGET_2024[difficulty as Difficulty2024];
  return table ? table[lvl] : 0;
}

/** Sum of each character's threshold. A mixed-level party is not averaged. */
export function partyXpBudget(
  levels: number[],
  ruleset: EncounterRuleset,
  difficulty: Difficulty2014 | Difficulty2024,
): number {
  return levels.reduce((sum, level) => sum + characterXpBudget(level, ruleset, difficulty), 0);
}

function multiplierBandIndex(count: number): number {
  if (count <= 1) return 0;
  if (count === 2) return 1;
  if (count <= 6) return 2;
  if (count <= 10) return 3;
  if (count <= 14) return 4;
  return 5;
}

/** 2014 encounter multiplier for a monster count, before the party-size shift. */
export function monsterCountMultiplier(count: number): number {
  return MULTIPLIER_BANDS[multiplierBandIndex(count)];
}

/** 2014 multiplier including the party-size shift (fewer than 3 characters → next
 * higher band, 6 or more → next lower band). Already at the top or bottom band stays. */
export function encounterMultiplier2014(monsterCount: number, partySize: number): number {
  let band = multiplierBandIndex(Math.max(0, monsterCount));
  if (partySize > 0 && partySize < 3) band = Math.min(MULTIPLIER_BANDS.length - 1, band + 1);
  else if (partySize >= 6) band = Math.max(0, band - 1);
  return MULTIPLIER_BANDS[band];
}

export function encounterMultiplier(
  ruleset: EncounterRuleset,
  monsterCount: number,
  partySize: number,
): number {
  if (ruleset === "2024" || monsterCount <= 0) return 1;
  return encounterMultiplier2014(monsterCount, partySize);
}

export function adjustedEncounterXp(rawXp: number, multiplier: number): number {
  return rawXp * multiplier;
}

/** Highest band `xp` still reaches. Below the lowest band is "trivial". */
export function achievedDifficulty(
  xp: number,
  levels: number[],
  ruleset: EncounterRuleset,
): string {
  const order: readonly (Difficulty2014 | Difficulty2024)[] =
    ruleset === "2014" ? ["deadly", "hard", "medium", "easy"] : ["high", "moderate", "low"];
  for (const difficulty of order) {
    const budget = partyXpBudget(levels, ruleset, difficulty);
    if (budget > 0 && xp >= budget) return difficulty;
  }
  return "trivial";
}

export function difficultyLabel(id: string): string {
  if (!id) return id;
  return id.charAt(0).toUpperCase() + id.slice(1);
}

export function formatEncounterXp(xp: number): string {
  const rounded = Math.round(xp * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/** d20 + Dexterity modifier, the roll the tracker makes for a monster with no sheet. */
export function monsterInitiativeFormula(dex: number): string {
  const score = Number.isFinite(dex) ? Math.max(1, Math.min(30, Math.round(dex))) : 10;
  const mod = abilityModifier(score);
  if (mod === 0) return "1d20";
  return mod > 0 ? `1d20+${mod}` : `1d20${mod}`;
}

export function encounterCombatantName(slots: GeneratedSlot[], index: number): string {
  const slot = slots[index];
  if (!slot) return "";
  const same = slots.filter((s) => s.monsterId === slot.monsterId);
  if (same.length < 2) return slot.name;
  const n = same.findIndex((s) => s.index === slot.index) + 1;
  return `${slot.name} ${n}`;
}

export function describeEncounter(slots: GeneratedSlot[]): string {
  const counts = new Map<string, number>();
  for (const slot of slots) counts.set(slot.name, (counts.get(slot.name) ?? 0) + 1);
  const parts = [...counts.entries()].map(([name, n]) => (n > 1 ? `${n} × ${name}` : name));
  const text = parts.join(", ");
  return text.length > 100 ? `${text.slice(0, 97)}...` : text;
}

// --- malformed data -----------------------------------------------------------

/** True when a stat block is unsafe to drop into a fight: no usable CR, or 1 HP
 * (or less) on anything above CR 0. CR 0 creatures with 1 HP (bat, rat) are real
 * stat blocks. Nothing in the SRD above CR 0 has a single hit point. */
export function isMalformedEncounterMonster(m: {
  name?: unknown;
  cr?: unknown;
  hp?: unknown;
  ac?: unknown;
}): boolean {
  if (typeof m.name !== "string" || m.name.trim() === "") return true;
  if (typeof m.cr !== "number" || !Number.isFinite(m.cr) || m.cr < 0 || m.cr > 30) return true;
  if (typeof m.hp !== "number" || !Number.isFinite(m.hp) || m.hp < 1) return true;
  if (m.hp <= 1 && m.cr > 0) return true;
  if (typeof m.ac !== "number" || !Number.isFinite(m.ac) || m.ac < 1) return true;
  return false;
}

/** XP the budget math should use. A positive stat-block XP wins for SRD and custom
 * monsters. Import packs often store a CR with the XP of a different CR (a CR 1/2
 * deep gnome listed at 50 XP); those are priced from the CR table so the budget
 * stays the 5e one. CR 0 with 0 XP stays 0 (frog, sea horse) and is left out. */
export function effectiveMonsterXp(m: { cr: number; xp?: number | null; source?: EncounterSource }): number | null {
  const table = xpForCr(m.cr);
  if (typeof m.xp === "number" && Number.isFinite(m.xp) && m.xp > 0) {
    if (m.source === "pack" && table != null) return table;
    return Math.round(m.xp);
  }
  if (m.cr === 0) return 0;
  return table;
}

/** Import packs sometimes store `type` as a Python dict dumped into a string
 * (`{'type': 'fiend', 'tags': ...}`). Pull the creature type back out. */
export function normalizeCreatureType(value: unknown): string {
  if (typeof value === "string") {
    const trimmed = value.trim();
    const embedded = trimmed.match(/['"]type['"]\s*:\s*['"]([^'"]+)['"]/i);
    if (embedded) return embedded[1].trim().toLowerCase();
    return trimmed;
  }
  if (value && typeof value === "object" && typeof (value as { type?: unknown }).type === "string") {
    return (value as { type: string }).type.trim();
  }
  return "unknown";
}

// --- terrain ------------------------------------------------------------------

const TERRAIN_KEYWORDS: Record<EncounterTerrain, readonly string[]> = {
  coastal: ["shark", "merfolk", "sahuagin", "kuo-toa", "octopus", "crab", "plesiosaur", "whale", "sea horse", "merrow", "koalinth"],
  arctic: ["yeti", "winter wolf", "mammoth", "polar bear", "remorhaz", "white dragon"],
  desert: ["camel", "scorpion", "mummy", "jackal", "thri-kreen", "lamia", "blue dragon", "brass dragon"],
  swamp: ["crocodile", "lizardfolk", "bullywug", "shambling", "will-o-wisp", "black dragon", "hydra", "green hag"],
  forest: ["owlbear", "dryad", "satyr", "pixie", "blink dog", "wolf", "elk", "boar", "treant", "unicorn", "green dragon", "dire wolf", "brown bear"],
  mountain: ["griffon", "hippogriff", "peryton", "aarakocra", "red dragon", "copper dragon", "silver dragon", "hill giant", "stone giant"],
  grassland: ["riding horse", "warhorse", "aurochs", "ankheg", "bulette", "gold dragon", "centaur", "pegasus"],
  urban: ["bandit", "cultist", "noble", "commoner", "thug", "assassin", "doppelganger", "wererat", "veteran", "knight", "spy"],
  dungeon: ["skeleton", "zombie", "ghoul", "ghost", "wraith", "wight", "mimic", "gelatinous", "rust monster", "otyugh", "specter", "minotaur", "gargoyle", "shadow", "black pudding", "ochre jelly", "gray ooze"],
  underdark: ["drow", "duergar", "mind flayer", "beholder", "darkmantle", "hook horror", "grimlock", "troglodyte", "flumph", "myconid", "umber hulk", "cloaker", "drider", "quaggoth", "illithid"],
};

const TYPE_DEFAULTS: Record<string, readonly EncounterTerrain[]> = {
  beast: ["forest", "grassland"],
  undead: ["dungeon"],
  humanoid: ["urban", "grassland"],
  fiend: ["dungeon", "underdark"],
  celestial: ["urban", "mountain"],
  fey: ["forest"],
  plant: ["forest", "swamp"],
  dragon: ["mountain"],
  giant: ["mountain", "grassland"],
  aberration: ["underdark", "dungeon"],
  monstrosity: ["forest", "mountain", "grassland"],
  ooze: ["dungeon", "underdark"],
  construct: ["dungeon", "urban"],
  elemental: ["desert", "mountain", "coastal"],
  swarm: ["dungeon", "forest", "urban"],
};

export function inferMonsterTerrains(m: {
  name: string;
  type: string;
  speed?: EncounterSpeed;
}): EncounterTerrain[] {
  const name = m.name.toLowerCase();
  const found = new Set<EncounterTerrain>();
  for (const terrain of ENCOUNTER_TERRAINS) {
    if (TERRAIN_KEYWORDS[terrain].some((keyword) => name.includes(keyword))) found.add(terrain);
  }
  const swim = m.speed?.swim ?? 0;
  const walk = m.speed?.walk ?? 0;
  if (swim > 0 && walk <= 10) found.add("coastal");
  if (found.size > 0) return [...found];
  const base = m.type.toLowerCase().split("(")[0].trim();
  const defaults = TYPE_DEFAULTS[base];
  if (defaults) return [...defaults];
  return ["dungeon", "forest", "grassland"];
}

export function monsterTerrains(m: EncounterCandidate): EncounterTerrain[] {
  if (m.terrains && m.terrains.length > 0) return m.terrains;
  return inferMonsterTerrains(m);
}

function typeMatches(monsterType: string, filters: string[]): boolean {
  if (filters.length === 0) return true;
  const raw = monsterType.toLowerCase();
  const base = raw.split("(")[0].trim();
  return filters.some((filter) => {
    const wanted = filter.toLowerCase().trim();
    return wanted !== "" && (base === wanted || raw.includes(wanted));
  });
}

export interface PreparedPool {
  pool: EncounterCandidate[];
  skippedMalformed: number;
}

/** Drops broken stat blocks, noncombatants, and anything outside the active filters.
 * Effective XP is written onto the copies the generator draws from. */
export function prepareEncounterPool(
  catalog: EncounterCandidate[],
  filters: {
    terrain: EncounterTerrain | null;
    types: string[];
    sources: EncounterSource[];
  },
): PreparedPool {
  let skippedMalformed = 0;
  const pool: EncounterCandidate[] = [];
  for (const raw of catalog) {
    if (isMalformedEncounterMonster(raw)) {
      skippedMalformed += 1;
      continue;
    }
    const xp = effectiveMonsterXp(raw);
    if (xp == null || xp <= 0) continue;
    if (filters.sources.length > 0 && !filters.sources.includes(raw.source)) continue;
    if (!typeMatches(raw.type, filters.types)) continue;
    const terrains = monsterTerrains(raw);
    if (filters.terrain && !terrains.includes(filters.terrain)) continue;
    pool.push({ ...raw, xp, terrains });
  }
  pool.sort((a, b) => a.id.localeCompare(b.id));
  return { pool, skippedMalformed };
}

// --- seeded rng ---------------------------------------------------------------

/** mulberry32. A zero seed is remapped so it still produces a stream. */
export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  if (state === 0) state = 0x6d2b79f5;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function rngInt(rng: () => number, min: number, max: number): number {
  if (max <= min) return min;
  return min + Math.floor(rng() * (max - min + 1));
}

function childRng(seed: number, salt: number): () => number {
  const mixed = (Math.imul(seed ^ salt, 0x9e3779b1) ^ (salt * 0x85ebca6b)) >>> 0;
  return createSeededRng(mixed === 0 ? salt || 1 : mixed);
}

// --- selection ----------------------------------------------------------------

interface PricedMonster extends EncounterCandidate {
  xp: number;
}

function pickNear(
  pool: readonly PricedMonster[],
  target: number,
  rng: () => number,
  opts: { maxXp?: number; excludeIds?: ReadonlySet<string> },
): PricedMonster | null {
  let choices = pool.filter((m) => opts.maxXp == null || m.xp <= opts.maxXp);
  if (opts.excludeIds && choices.some((m) => !opts.excludeIds!.has(m.id))) {
    const fresh = choices.filter((m) => !opts.excludeIds!.has(m.id));
    if (fresh.length > 0) choices = fresh;
  }
  if (choices.length === 0) return null;
  const scored = choices
    .map((m) => ({ m, dist: Math.abs(m.xp - target) }))
    .sort((a, b) => a.dist - b.dist || a.m.id.localeCompare(b.m.id));
  const best = scored[0].dist;
  const window = Math.max(best, Math.abs(target) * 0.15);
  const band = scored.filter((s) => s.dist <= window).slice(0, 8);
  return band[rngInt(rng, 0, band.length - 1)].m;
}

function countBounds(shape: EncounterShape, maxMonsters: number | null): { min: number; max: number; capped: boolean } {
  let min = 1;
  let max = 1;
  if (shape === "mixed" || shape === "boss-minions") {
    min = 3;
    max = 6;
  } else if (shape === "horde") {
    min = 7;
    max = 12;
  }
  const naturalMin = min;
  if (maxMonsters != null && Number.isFinite(maxMonsters) && maxMonsters >= 1) {
    const cap = Math.min(30, Math.floor(maxMonsters));
    max = Math.min(max, cap);
    min = Math.min(min, max);
  }
  return { min, max, capped: max < naturalMin };
}

function scoreAgainst(adjusted: number, budget: number, ruleset: EncounterRuleset): number {
  if (budget <= 0) return adjusted === 0 ? 0 : adjusted;
  const ratio = adjusted / budget;
  const distance = Math.abs(1 - ratio);
  // 2024 says to spend the budget without going over. 2014's difficulty band is
  // the threshold itself, so a small overshoot that still reaches it beats a
  // near-miss that drops the fight a whole band (625 vs a 650 Medium budget).
  if (ruleset === "2024") return ratio > 1 ? distance + 0.5 : distance;
  return ratio < 1 ? distance + 0.2 : distance;
}

function rawTargetFor(budget: number, ruleset: EncounterRuleset, count: number, partySize: number): number {
  const mult = encounterMultiplier(ruleset, count, partySize);
  return budget / mult;
}

function hordePlan(count: number, rawTarget: number, pool: readonly PricedMonster[], rng: () => number): PricedMonster[] {
  if (pool.length === 0) return [];
  const ranked = [...pool].sort((a, b) => {
    const overA = a.xp * count > rawTarget * 1.02 ? 1 : 0;
    const overB = b.xp * count > rawTarget * 1.02 ? 1 : 0;
    const distA = Math.abs(a.xp * count - rawTarget);
    const distB = Math.abs(b.xp * count - rawTarget);
    return overA - overB || distA - distB || a.id.localeCompare(b.id);
  });
  const best = ranked[0];
  const bestOver = best.xp * count > rawTarget * 1.02;
  const bestDist = Math.abs(best.xp * count - rawTarget);
  const band = ranked
    .filter((m) => {
      const over = m.xp * count > rawTarget * 1.02;
      if (over !== bestOver) return false;
      return Math.abs(m.xp * count - rawTarget) <= bestDist + rawTarget * 0.08;
    })
    .slice(0, 6);
  const pick = band[rngInt(rng, 0, band.length - 1)];
  return Array.from({ length: count }, () => pick);
}

function fillSlots(
  count: number,
  targets: number[],
  rawTarget: number,
  pool: readonly PricedMonster[],
  rng: () => number,
  opts: { distinct?: boolean; cheaperThan?: number },
): PricedMonster[] | null {
  const slots: PricedMonster[] = [];
  let remaining = rawTarget;
  const used = new Set<string>();
  for (let i = 0; i < count; i++) {
    const source =
      opts.cheaperThan != null ? pool.filter((m) => m.xp < opts.cheaperThan!) : pool;
    const usable = source.length > 0 ? source : pool;
    const left = count - i;
    const softMax = i === count - 1 ? remaining + rawTarget * 0.12 : remaining;
    let pick = pickNear(usable, targets[i] ?? remaining / left, rng, {
      maxXp: Math.max(1, softMax),
      excludeIds: opts.distinct ? used : undefined,
    });
    if (!pick) {
      pick = pickNear(usable, targets[i] ?? remaining / left, rng, {
        excludeIds: opts.distinct ? used : undefined,
      });
    }
    if (!pick) return null;
    slots.push(pick);
    used.add(pick.id);
    remaining -= pick.xp;
  }
  return slots;
}

function planForCount(
  shape: EncounterShape,
  count: number,
  rawTarget: number,
  pool: readonly PricedMonster[],
  rng: () => number,
): PricedMonster[] | null {
  if (count <= 0 || pool.length === 0) return null;
  if (shape === "horde") return hordePlan(count, rawTarget, pool, rng);
  if (shape === "single" || count === 1) {
    const under = pool.filter((m) => m.xp <= rawTarget * 1.02);
    const pick = pickNear(under.length > 0 ? under : pool, rawTarget, rng, {});
    return pick ? [pick] : null;
  }
  if (shape === "boss-minions") {
    const bossTarget = rawTarget * 0.55;
    const bossPool = pool.filter((m) => m.xp <= rawTarget * 0.8);
    const boss = pickNear(bossPool.length > 0 ? bossPool : pool, bossTarget, rng, {
      maxXp: rawTarget * 0.8,
    });
    if (!boss) return null;
    const minionCount = count - 1;
    const minionBudget = Math.max(boss.xp * 0.25, rawTarget - boss.xp);
    const share = minionBudget / minionCount;
    const minions = fillSlots(
      minionCount,
      Array.from({ length: minionCount }, () => share),
      minionBudget,
      pool.filter((m) => m.id !== boss.id && m.xp < boss.xp),
      rng,
      {},
    );
    if (!minions || minions.length !== minionCount) return null;
    return [boss, ...minions];
  }
  const share = rawTarget / count;
  return fillSlots(
    count,
    Array.from({ length: count }, () => share),
    rawTarget,
    pool,
    rng,
    { distinct: true },
  );
}

function toSlot(monster: PricedMonster, index: number, locked: boolean): GeneratedSlot {
  return {
    index,
    monsterId: monster.id,
    name: monster.name,
    cr: monster.cr,
    xp: monster.xp,
    hp: monster.hp,
    ac: monster.ac,
    type: monster.type,
    size: monster.size,
    source: monster.source,
    dex: monster.dex,
    locked,
  };
}

function sumXp(slots: { xp: number }[]): number {
  return slots.reduce((sum, slot) => sum + slot.xp, 0);
}

function finalize(
  input: GenerateEncounterInput,
  levels: number[],
  slots: GeneratedSlot[],
  warnings: string[],
  skippedMalformed: number,
): GeneratedEncounter {
  const rawXp = sumXp(slots);
  const multiplier = encounterMultiplier(input.ruleset, slots.length, levels.length);
  const adjustedXp = adjustedEncounterXp(rawXp, multiplier);
  const budget = partyXpBudget(levels, input.ruleset, input.difficulty);
  const achieved =
    slots.length === 0 || budget <= 0
      ? "trivial"
      : achievedDifficulty(adjustedXp, levels, input.ruleset);
  const nextWarnings = [...warnings];
  if (slots.length > 0 && budget > 0 && adjustedXp > budget * 1.02) {
    nextWarnings.push("This fight runs over the XP budget. The closest legal monsters still cost more.");
  } else if (slots.length > 0 && budget > 0 && adjustedXp < budget * 0.6) {
    nextWarnings.push("Couldn't spend most of the XP budget with these filters.");
  }
  if (skippedMalformed > 0) {
    nextWarnings.push(
      `Skipped ${skippedMalformed} monster${skippedMalformed === 1 ? "" : "s"} with broken stat blocks (missing CR, or 1 HP above CR 0).`,
    );
  }
  return {
    seed: input.seed >>> 0,
    ruleset: input.ruleset,
    difficulty: input.difficulty,
    budget,
    rawXp,
    multiplier,
    adjustedXp,
    achieved,
    partyLevels: levels,
    terrain: input.terrain,
    types: input.types,
    shape: input.shape,
    maxMonsters: input.maxMonsters,
    sources: input.sources,
    slots,
    warnings: nextWarnings,
    skippedMalformed,
  };
}

function usableLevels(levels: number[]): number[] {
  return levels.map(clampPartyLevel).filter((level): level is number => level != null);
}

export function generateRandomEncounter(input: GenerateEncounterInput): GeneratedEncounter {
  const levels = usableLevels(input.partyLevels);
  const { pool, skippedMalformed } = prepareEncounterPool(input.catalog, input);
  if (levels.length === 0) {
    return finalize(input, [], [], ["Add at least one character level between 1 and 20."], skippedMalformed);
  }
  const budget = partyXpBudget(levels, input.ruleset, input.difficulty);
  if (pool.length === 0) {
    return finalize(
      input,
      levels,
      [],
      ["No monsters matched these filters."],
      skippedMalformed,
    );
  }

  const bounds = countBounds(input.shape, input.maxMonsters);
  const warnings: string[] = [];
  if (bounds.capped) {
    warnings.push("The monster cap is smaller than this encounter shape usually uses.");
  }

  type CandidatePlan = { slots: PricedMonster[]; score: number };
  const plans: CandidatePlan[] = [];
  for (let count = bounds.min; count <= bounds.max; count++) {
    const rawTarget = rawTargetFor(budget, input.ruleset, count, levels.length);
    const built = planForCount(input.shape, count, rawTarget, pool, childRng(input.seed, count * 17 + bounds.min));
    if (!built || built.length !== count) continue;
    const mult = encounterMultiplier(input.ruleset, built.length, levels.length);
    const adjusted = adjustedEncounterXp(sumXp(built), mult);
    plans.push({ slots: built, score: scoreAgainst(adjusted, budget, input.ruleset) });
  }

  if (plans.length === 0) {
    return finalize(input, levels, [], ["No monsters matched these filters.", ...warnings], skippedMalformed);
  }

  plans.sort((a, b) => a.score - b.score);
  const best = plans[0].score;
  const close = plans.filter((plan) => plan.score <= best + 0.08);
  const chosen = close[rngInt(createSeededRng(input.seed), 0, close.length - 1)];
  const slots = chosen.slots.map((monster, index) => toSlot(monster, index, false));
  return finalize(input, levels, slots, warnings, skippedMalformed);
}

export type RerollMode = { kind: "unlocked" } | { kind: "slot"; index: number };

/** Rebuilds every unlocked slot. Locked slots stay put, in the same order.
 * A single-slot reroll prefers a different creature of similar XP. */
export function rerollRandomEncounter(
  previous: GeneratedEncounter,
  input: GenerateEncounterInput,
  mode: RerollMode,
): GeneratedEncounter {
  const levels = usableLevels(input.partyLevels);
  const { pool, skippedMalformed } = prepareEncounterPool(input.catalog, input);
  if (previous.slots.length === 0) return generateRandomEncounter(input);
  if (mode.kind === "slot") {
    const target = previous.slots[mode.index];
    if (!target) return previous;
    if (target.locked) {
      return { ...previous, warnings: [...previous.warnings, "That monster is locked."] };
    }
  }

  const lockedIndexes = new Set<number>();
  if (mode.kind === "unlocked") {
    previous.slots.forEach((slot, index) => {
      if (slot.locked) lockedIndexes.add(index);
    });
  } else {
    previous.slots.forEach((_, index) => {
      if (index !== mode.index) lockedIndexes.add(index);
    });
  }

  if (pool.length === 0) {
    return finalize(input, levels, previous.slots, ["No monsters matched these filters."], skippedMalformed);
  }

  const count = previous.slots.length;
  const budget = partyXpBudget(levels, input.ruleset, input.difficulty);
  const rawTarget = rawTargetFor(budget, input.ruleset, count, Math.max(1, levels.length));
  const next: GeneratedSlot[] = previous.slots.map((slot) => ({ ...slot }));
  const open = next.map((_, index) => index).filter((index) => !lockedIndexes.has(index));
  const rng = childRng(input.seed, mode.kind === "slot" ? 1000 + mode.index : 500);

  let lockedXp = 0;
  for (const index of lockedIndexes) lockedXp += next[index].xp;
  let remaining = rawTarget - lockedXp;

  for (let n = 0; n < open.length; n++) {
    const index = open[n];
    const left = open.length - n;
    const ideal = remaining / left;
    const current = next[index];
    const exclude = new Set<string>([current.monsterId]);
    const source = mode.kind === "slot" ? pool.filter((m) => m.id !== current.monsterId) : pool;
    const usable = source.length > 0 ? source : pool;
    let pick = pickNear(usable, ideal > 0 ? ideal : current.xp, rng, {
      maxXp: remaining > 0 ? Math.max(current.xp, remaining + rawTarget * 0.1) : undefined,
      excludeIds: mode.kind === "slot" ? undefined : exclude,
    });
    if (!pick) pick = pickNear(usable, current.xp, rng, {});
    if (!pick) continue;
    next[index] = toSlot(pick, index, false);
    remaining -= pick.xp;
  }

  const reindexed = next.map((slot, index) => ({ ...slot, index }));
  const warnings: string[] = [];
  if (lockedXp >= rawTarget && open.length > 0) {
    warnings.push("Locked monsters already meet the XP budget, so the other slots stayed small.");
  }
  return finalize(input, levels, reindexed, warnings, skippedMalformed);
}

// --- catalog adapters ---------------------------------------------------------

function readSpeed(value: unknown): EncounterSpeed | undefined {
  if (!value || typeof value !== "object") return undefined;
  const speed = value as Record<string, unknown>;
  const out: EncounterSpeed = {};
  for (const key of ["walk", "fly", "swim", "climb", "burrow"] as const) {
    const n = speed[key];
    if (typeof n === "number" && Number.isFinite(n)) out[key] = n;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** Builds a candidate from a loose stat-block object (SRD row, custom content
 * `data`, or an import-pack item). Returns null when the block is malformed or
 * not a combatant (CR 0 with 0 XP). */
export function candidateFromStatBlock(
  source: EncounterSource,
  id: string,
  name: unknown,
  data: unknown,
): EncounterCandidate | null {
  if (typeof name !== "string" || typeof data !== "object" || data === null) return null;
  const row = data as Record<string, unknown>;
  const cr = typeof row.cr === "number" ? row.cr : Number.NaN;
  const hp = typeof row.hp === "number" ? row.hp : Number.NaN;
  const ac = typeof row.ac === "number" ? row.ac : Number.NaN;
  const xp = typeof row.xp === "number" && Number.isFinite(row.xp) ? row.xp : 0;
  const dex = typeof row.dex === "number" && row.dex >= 1 && row.dex <= 30 ? Math.round(row.dex) : 10;
  const type = normalizeCreatureType(row.type);
  const size = typeof row.size === "string" && row.size.trim() ? row.size.trim() : "Medium";
  const draft: EncounterCandidate = {
    id,
    name: name.trim(),
    cr,
    xp,
    hp,
    ac,
    type,
    size,
    source,
    dex,
    speed: readSpeed(row.speed),
  };
  if (isMalformedEncounterMonster(draft)) return null;
  const effective = effectiveMonsterXp(draft);
  if (effective == null || effective <= 0) return null;
  return { ...draft, xp: effective };
}

export function slugifyMonsterName(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "monster";
}

/** One import-pack document (`{ items: [{ type, name, data }] }`). Broken rows are omitted.
 * `data` is the original stat block so a caller can render it without reparsing the file. */
export function packRowsFromDocument(
  doc: unknown,
  fileKey: string,
): { candidate: EncounterCandidate; data: unknown }[] {
  if (!doc || typeof doc !== "object") return [];
  const items = (doc as { items?: unknown }).items;
  if (!Array.isArray(items)) return [];
  const out: { candidate: EncounterCandidate; data: unknown }[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const row = item as { type?: unknown; name?: unknown; data?: unknown };
    if (row.type !== "monster" || typeof row.name !== "string") continue;
    const slug = slugifyMonsterName(row.name);
    let id = `pack:${fileKey}:${slug}`;
    let n = 2;
    while (seen.has(id)) id = `pack:${fileKey}:${slug}-${n++}`;
    seen.add(id);
    const candidate = candidateFromStatBlock("pack", id, row.name, row.data);
    if (candidate) out.push({ candidate, data: row.data });
  }
  return out;
}

export function candidatesFromPackDocument(doc: unknown, fileKey: string): EncounterCandidate[] {
  return packRowsFromDocument(doc, fileKey).map((row) => row.candidate);
}

const generatedSlotSchema = z.object({
  index: z.number().int().min(0).max(29),
  monsterId: z.string().trim().min(1).max(160),
  name: z.string().trim().min(1).max(100),
  cr: z.number().min(0).max(30),
  xp: z.number().int().min(1).max(999999),
  hp: z.number().int().min(1).max(9999),
  ac: z.number().int().min(1).max(40),
  type: z.string().trim().min(1).max(40),
  size: z.string().trim().max(20),
  source: z.enum(ENCOUNTER_SOURCES),
  dex: z.number().int().min(1).max(30),
  locked: z.boolean(),
});

export const generatedEncounterSchema = z.object({
  seed: z.number().int(),
  ruleset: z.enum(["2014", "2024"]),
  difficulty: z.string().trim().min(1).max(20),
  budget: z.number().min(0),
  rawXp: z.number().min(0),
  multiplier: z.number().positive(),
  adjustedXp: z.number().min(0),
  achieved: z.string().trim().min(1).max(20),
  partyLevels: z.array(z.number().int().min(1).max(20)).min(1).max(12),
  terrain: z.enum(ENCOUNTER_TERRAINS).nullable(),
  types: z.array(z.string().trim().min(1).max(40)).max(30),
  shape: z.enum(ENCOUNTER_SHAPES),
  maxMonsters: z.number().int().min(1).max(30).nullable(),
  sources: z.array(z.enum(ENCOUNTER_SOURCES)).max(3),
  slots: z.array(generatedSlotSchema).min(1).max(30),
  warnings: z.array(z.string().max(300)).max(12),
  skippedMalformed: z.number().int().min(0),
});
export type StoredEncounter = z.infer<typeof generatedEncounterSchema>;

export const saveEncounterSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  encounter: generatedEncounterSchema,
});
export type SaveEncounterInput = z.infer<typeof saveEncounterSchema>;

export const spawnMonstersSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  monsters: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(100),
        hp: z.number().int().min(1).max(9999),
        dex: z.number().int().min(1).max(30),
      }),
    )
    .min(1)
    .max(30),
});
export type SpawnMonstersInput = z.infer<typeof spawnMonstersSchema>;

export interface SavedEncounter {
  id: number;
  campaignId: number;
  name: string;
  encounter: StoredEncounter;
  createdAt: string;
}
