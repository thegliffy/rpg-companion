import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { normalizeCreatureType, packRowsFromDocument, type EncounterCandidate, type SrdMonster } from "shared";

interface PackIndex {
  candidates: EncounterCandidate[];
  statBlocks: Map<string, SrdMonster>;
}

let cached: PackIndex | null = null;

function packsDir(): string | null {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(process.cwd(), "import-packs"),
    path.resolve(process.cwd(), "../import-packs"),
    // backend/src/services and backend/dist/services both sit two levels under backend/
    path.resolve(here, "../../../import-packs"),
  ];
  return candidates.find((dir) => fs.existsSync(dir)) ?? null;
}

function num(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function optionalNum(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

function actionsOf(value: unknown): SrdMonster["actions"] {
  if (!Array.isArray(value)) return [];
  const actions: SrdMonster["actions"] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== "object") continue;
    const row = entry as Record<string, unknown>;
    if (typeof row.name !== "string" || row.name.trim() === "") continue;
    const action: SrdMonster["actions"][number] = {
      name: row.name,
      desc: typeof row.desc === "string" ? row.desc : "",
    };
    if (typeof row.attackBonus === "number") action.attackBonus = row.attackBonus;
    if (typeof row.damageDice === "string") action.damageDice = row.damageDice;
    if (typeof row.damageType === "string") action.damageType = row.damageType;
    actions.push(action);
  }
  return actions;
}

function abilitiesOf(value: unknown): SrdMonster["specialAbilities"] {
  if (!Array.isArray(value)) return [];
  const abilities: SrdMonster["specialAbilities"] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== "object") continue;
    const row = entry as Record<string, unknown>;
    if (typeof row.name !== "string" || row.name.trim() === "") continue;
    abilities.push({ name: row.name, desc: typeof row.desc === "string" ? row.desc : "" });
  }
  return abilities;
}

function legendaryOf(value: unknown): SrdMonster["legendaryActions"] {
  const actions = actionsOf(value);
  if (actions.length === 0) return undefined;
  return actions.map((action, index) => {
    const source = Array.isArray(value) ? (value[index] as Record<string, unknown> | undefined) : undefined;
    const cost = source && typeof source.cost === "number" ? source.cost : undefined;
    return cost != null ? { ...action, cost } : action;
  });
}

function skillsOf(value: unknown): SrdMonster["skills"] {
  if (!Array.isArray(value)) return undefined;
  const skills: NonNullable<SrdMonster["skills"]> = [];
  for (const entry of value) {
    if (!entry || typeof entry !== "object") continue;
    const row = entry as Record<string, unknown>;
    if (typeof row.name !== "string" || typeof row.bonus !== "number") continue;
    skills.push({ name: row.name, bonus: row.bonus });
  }
  return skills.length > 0 ? skills : undefined;
}

function speedOf(value: unknown): SrdMonster["speed"] {
  if (!value || typeof value !== "object") return {};
  const row = value as Record<string, unknown>;
  const speed: SrdMonster["speed"] = {};
  for (const key of ["walk", "fly", "swim", "climb", "burrow"] as const) {
    const n = optionalNum(row[key]);
    if (n != null) speed[key] = n;
  }
  return speed;
}

function statBlockFrom(id: string, name: string, data: unknown): SrdMonster | null {
  if (!data || typeof data !== "object") return null;
  const row = data as Record<string, unknown>;
  const legendary = legendaryOf(row.legendaryActions);
  return {
    id,
    name,
    size: typeof row.size === "string" && row.size.trim() ? row.size : "Medium",
    type: normalizeCreatureType(row.type),
    alignment: typeof row.alignment === "string" ? row.alignment : "unaligned",
    cr: num(row.cr, 0),
    xp: num(row.xp, 0),
    ac: num(row.ac, 10),
    hp: num(row.hp, 1),
    hitDice: typeof row.hitDice === "string" ? row.hitDice : "",
    speed: speedOf(row.speed),
    str: num(row.str, 10),
    dex: num(row.dex, 10),
    con: num(row.con, 10),
    int: num(row.int, 10),
    wis: num(row.wis, 10),
    cha: num(row.cha, 10),
    senses: {
      passivePerception: num(row.passivePerception, 10),
      darkvision: optionalNum(row.darkvision),
      blindsight: optionalNum(row.blindsight),
      tremorsense: optionalNum(row.tremorsense),
      truesight: optionalNum(row.truesight),
    },
    languages: typeof row.languages === "string" ? row.languages : "",
    damageVulnerabilities: stringList(row.damageVulnerabilities),
    damageResistances: stringList(row.damageResistances),
    damageImmunities: stringList(row.damageImmunities),
    conditionImmunities: stringList(row.conditionImmunities),
    skills: skillsOf(row.skills),
    specialAbilities: abilitiesOf(row.specialAbilities),
    actions: actionsOf(row.actions),
    legendaryActions: legendary,
    legendaryActionsPerRound: legendary ? num(row.legendaryActionsPerRound, 3) : undefined,
  };
}

function loadIndex(): PackIndex {
  if (cached) return cached;
  const dir = packsDir();
  const candidates: EncounterCandidate[] = [];
  const statBlocks = new Map<string, SrdMonster>();
  if (!dir) {
    cached = { candidates, statBlocks };
    return cached;
  }

  const files = fs.readdirSync(dir).filter((name) => /^monster.*\.json$/i.test(name)).sort();
  for (const file of files) {
    const fileKey = path.basename(file, ".json");
    let doc: unknown;
    try {
      doc = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8"));
    } catch {
      continue;
    }
    for (const row of packRowsFromDocument(doc, fileKey)) {
      candidates.push(row.candidate);
      const block = statBlockFrom(row.candidate.id, row.candidate.name, row.data);
      if (block) statBlocks.set(row.candidate.id, block);
    }
  }

  cached = { candidates, statBlocks };
  return cached;
}

/** Slim, fight-ready monsters from import-packs/monster*.json. Malformed rows are omitted. */
export function listPackCandidates(): EncounterCandidate[] {
  return loadIndex().candidates;
}

export function getPackStatBlock(id: string): SrdMonster | null {
  return loadIndex().statBlocks.get(id) ?? null;
}
