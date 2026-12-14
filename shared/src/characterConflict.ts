// Three-way merge for a character save that lost the optimistic-concurrency race.
// `base` is the revision both sides started from, `local` is the unsaved editor, and `server`
// is the row currently stored. Fields only one side changed are combined; fields both sides
// changed differently stay unresolved until the user picks one.

export interface CharacterDraft {
  name: string;
  hpCurrent: number | null;
  hpMax: number | null;
  notes: string | null;
  backstory: string | null;
  sheetData: unknown;
}

export type ConflictChoice = "local" | "server";

export interface FieldConflict {
  id: string;
  label: string;
  /** Short display of the editor's value. */
  localText: string;
  /** Short display of the stored value. */
  serverText: string;
}

export interface AdoptedChange {
  label: string;
  from: "local" | "server";
}

export interface CharacterConflictAnalysis {
  /** Fields both sides changed to different values. Empty when every edit can be combined. */
  conflicts: FieldConflict[];
  /** Fields taken automatically because only one side changed them. */
  adopted: AdoptedChange[];
  /**
   * Apply a choice for every conflict. Throws if any conflict is missing a choice, so a merged
   * save cannot silently keep the base value for a field both sides edited.
   */
  resolve(choices: Record<string, ConflictChoice>): CharacterDraft;
}

const FIELD_LABELS: Record<string, string> = {
  name: "Name",
  hpCurrent: "Current HP",
  hpMax: "Max HP",
  notes: "Notes",
  backstory: "Backstory",
  class: "Class",
  subclass: "Subclass",
  classes: "Classes",
  race: "Species",
  subrace: "Lineage",
  background: "Background",
  alignment: "Alignment",
  level: "Level",
  abilities: "Ability scores",
  str: "Strength",
  dex: "Dexterity",
  con: "Constitution",
  int: "Intelligence",
  wis: "Wisdom",
  cha: "Charisma",
  ac: "Armor Class",
  speed: "Speed",
  climbSpeed: "Climb speed",
  swimSpeed: "Swim speed",
  flySpeed: "Fly speed",
  burrowSpeed: "Burrow speed",
  darkvisionFeet: "Darkvision",
  damageResistances: "Damage resistances",
  critThreshold: "Crit threshold",
  extraCritDice: "Extra crit dice",
  hitDice: "Hit dice",
  hitDiceTotal: "Hit dice total",
  hitDiceAvailable: "Hit dice available",
  hitDicePools: "Hit dice pools",
  hpDiceHistory: "HP by level",
  tempHp: "Temporary HP",
  deathSaveSuccesses: "Death save successes",
  deathSaveFailures: "Death save failures",
  attacks: "Attacks",
  spellSlots: "Spell slots",
  proficienciesText: "Proficiencies",
  featuresText: "Feature notes",
  equipmentText: "Equipment",
  personalityText: "Personality",
  privateNotes: "Personal notes",
  spellcastingAbility: "Spellcasting ability",
  spells: "Spells",
  items: "Inventory",
  currency: "Currency",
  cp: "Copper",
  sp: "Silver",
  ep: "Electrum",
  gp: "Gold",
  pp: "Platinum",
  conditions: "Conditions",
  exhaustionLevel: "Exhaustion",
  status: "Status",
  feats: "Feats",
  features: "Features",
  wildShape: "Wild Shape",
  familiar: "Familiar",
  companion: "Companion",
  heroicInspiration: "Inspiration",
  inspiration: "Inspiration",
  ancestry: "Ancestry",
  heroPoints: "Hero points",
  perceptionRank: "Perception",
  saves: "Saves",
  skillRanks: "Skills",
  featsText: "Feats",
  spellsText: "Spells",
  notesText: "Sheet notes",
  skillProficiencies: "Skill proficiencies",
  saveProficiencies: "Saving throw proficiencies",
  prepared: "Prepared",
  quantity: "Quantity",
  equipped: "Equipped",
  bonus: "Attack bonus",
  damage: "Damage",
  description: "Description",
  label: "Label",
  value: "Value",
  type: "Type",
};

export function characterToDraft(character: {
  name: string;
  hpCurrent: number | null;
  hpMax: number | null;
  notes: string | null;
  backstory: string | null;
  sheetData: unknown;
}): CharacterDraft {
  return {
    name: character.name,
    hpCurrent: character.hpCurrent,
    hpMax: character.hpMax,
    notes: emptyToNull(character.notes),
    backstory: emptyToNull(character.backstory),
    sheetData: character.sheetData ?? null,
  };
}

export function draftsEqual(a: CharacterDraft, b: CharacterDraft): boolean {
  return stableStringify(a) === stableStringify(b);
}

export function isCharacterDraft(value: unknown): value is CharacterDraft {
  if (!isPlainObject(value)) return false;
  return (
    typeof value.name === "string" &&
    (value.hpCurrent === null || typeof value.hpCurrent === "number") &&
    (value.hpMax === null || typeof value.hpMax === "number") &&
    (value.notes === null || typeof value.notes === "string") &&
    (value.backstory === null || typeof value.backstory === "string") &&
    "sheetData" in value
  );
}

/** True when every conflict has a local-or-server choice. */
export function conflictChoicesReady(
  conflicts: FieldConflict[],
  choices: Record<string, ConflictChoice | undefined>,
): boolean {
  return conflicts.every((conflict) => choices[conflict.id] === "local" || choices[conflict.id] === "server");
}

export function analyzeCharacterConflict(
  base: CharacterDraft,
  local: CharacterDraft,
  server: CharacterDraft,
): CharacterConflictAnalysis {
  const roots = { base, local, server };
  const found = walk(base, local, server, [], { roots, choices: undefined, record: true });
  return {
    conflicts: found.conflicts,
    adopted: dedupeAdopted(found.adopted),
    resolve(choices: Record<string, ConflictChoice>): CharacterDraft {
      const missing = found.conflicts.filter((conflict) => choices[conflict.id] !== "local" && choices[conflict.id] !== "server");
      if (missing.length > 0) {
        throw new Error(`Choose a version for: ${missing.map((conflict) => conflict.label).join(", ")}`);
      }
      const merged = walk(base, local, server, [], { roots, choices, record: false });
      return cloneDraft(asDraft(merged.value));
    },
  };
}

/** Compact, single-line preview for the conflict dialog. */
export function previewConflictValue(value: unknown): string {
  if (value === null || value === undefined) return "Empty";
  if (typeof value === "string") {
    const trimmed = value.replace(/\s+/g, " ").trim();
    if (!trimmed) return "Empty";
    return trimmed.length > 80 ? `${trimmed.slice(0, 77)}…` : trimmed;
  }
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) {
    if (value.length === 0) return "Empty list";
    const names = value.map(itemTitle).filter((name) => name !== "Entry").slice(0, 3);
    const extra = value.length > names.length ? `, +${value.length - names.length} more` : "";
    return names.length > 0 ? `${value.length} items (${names.join(", ")}${extra})` : `${value.length} items`;
  }
  if (isPlainObject(value)) {
    const title = itemTitle(value);
    const json = JSON.stringify(value);
    if (title !== "Entry" && json.length > 80) return title;
    return json.length > 80 ? `${json.slice(0, 77)}…` : json;
  }
  return String(value);
}

interface WalkRoots {
  base: unknown;
  local: unknown;
  server: unknown;
}

interface WalkOptions {
  roots: WalkRoots;
  choices: Record<string, ConflictChoice> | undefined;
  record: boolean;
}

interface WalkResult {
  value: unknown;
  conflicts: FieldConflict[];
  adopted: AdoptedChange[];
}

function walk(base: unknown, local: unknown, server: unknown, path: string[], options: WalkOptions): WalkResult {
  if (same(local, server)) return { value: local, conflicts: [], adopted: [] };
  // Descend before the one-sided shortcut so a sheet the other person edited in two places
  // is described field by field ("Armor Class", "Dexterity") instead of as one opaque blob.
  if (canDescendObject(base, local, server)) {
    return walkObject(asRecord(base), asRecord(local), asRecord(server), path, options);
  }
  if (canDescendArray(base, local, server)) {
    return walkIdArray(asIdArray(base), asIdArray(local), asIdArray(server), path, options);
  }
  if (same(base, local)) {
    const adopted = options.record && !same(base, server) ? [{ label: labelFor(path, options.roots), from: "server" as const }] : [];
    return { value: server, conflicts: [], adopted };
  }
  if (same(base, server)) {
    const adopted = options.record && !same(base, local) ? [{ label: labelFor(path, options.roots), from: "local" as const }] : [];
    return { value: local, conflicts: [], adopted };
  }
  return conflictLeaf(base, local, server, path, options);
}

function walkObject(
  base: Record<string, unknown>,
  local: Record<string, unknown>,
  server: Record<string, unknown>,
  path: string[],
  options: WalkOptions,
): WalkResult {
  const keys = [...new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(server)])].sort();
  const out: Record<string, unknown> = {};
  const conflicts: FieldConflict[] = [];
  const adopted: AdoptedChange[] = [];
  for (const key of keys) {
    const child = walk(base[key], local[key], server[key], [...path, key], options);
    conflicts.push(...child.conflicts);
    adopted.push(...child.adopted);
    if (child.value !== undefined) out[key] = child.value;
  }
  return { value: out, conflicts, adopted };
}

function walkIdArray(base: IdItem[], local: IdItem[], server: IdItem[], path: string[], options: WalkOptions): WalkResult {
  const baseMap = new Map(base.map((item) => [item.id, item]));
  const localMap = new Map(local.map((item) => [item.id, item]));
  const serverMap = new Map(server.map((item) => [item.id, item]));
  const ids = [...new Set([...baseMap.keys(), ...localMap.keys(), ...serverMap.keys()])];
  const resolved = new Map<string, IdItem | undefined>();
  const conflicts: FieldConflict[] = [];
  const adopted: AdoptedChange[] = [];

  for (const id of ids) {
    const itemPath = [...path, `id:${id}`];
    const itemBase = baseMap.get(id);
    const itemLocal = localMap.get(id);
    const itemServer = serverMap.get(id);
    const merged = walkArrayItem(id, itemBase, itemLocal, itemServer, itemPath, options);
    conflicts.push(...merged.conflicts);
    adopted.push(...merged.adopted);
    resolved.set(id, merged.value);
  }

  const present = new Set([...resolved.entries()].filter((entry): entry is [string, IdItem] => entry[1] !== undefined).map(([id]) => id));
  const ordered = orderItems(base, local, server, present, path, options);
  conflicts.push(...ordered.conflicts);
  adopted.push(...ordered.adopted);
  return {
    value: ordered.ids.map((id) => resolved.get(id)).filter((item): item is IdItem => item !== undefined),
    conflicts,
    adopted,
  };
}

function walkArrayItem(
  id: string,
  base: IdItem | undefined,
  local: IdItem | undefined,
  server: IdItem | undefined,
  path: string[],
  options: WalkOptions,
): { value: IdItem | undefined; conflicts: FieldConflict[]; adopted: AdoptedChange[] } {
  if (base === undefined && local === undefined && server !== undefined) {
    return { value: server, conflicts: [], adopted: options.record ? [{ label: itemTitle(server), from: "server" }] : [] };
  }
  if (base === undefined && server === undefined && local !== undefined) {
    return { value: local, conflicts: [], adopted: options.record ? [{ label: itemTitle(local), from: "local" }] : [] };
  }
  if (base === undefined && local !== undefined && server !== undefined) {
    if (same(local, server)) return { value: local, conflicts: [], adopted: [] };
    return conflictItem(base, local, server, path, options, itemTitle(local));
  }
  if (local === undefined && server === undefined) {
    return { value: undefined, conflicts: [], adopted: [] };
  }
  if (local === undefined && server !== undefined) {
    if (same(base, server)) {
      const label = `${itemTitle(base ?? server)} removed`;
      return { value: undefined, conflicts: [], adopted: options.record ? [{ label, from: "local" }] : [] };
    }
    return conflictItem(base, undefined, server, path, options, itemTitle(base ?? server));
  }
  if (server === undefined && local !== undefined) {
    if (same(base, local)) {
      const label = `${itemTitle(base ?? local)} removed`;
      return { value: undefined, conflicts: [], adopted: options.record ? [{ label, from: "server" }] : [] };
    }
    return conflictItem(base, local, undefined, path, options, itemTitle(base ?? local));
  }
  const nested = walk(base, local, server, path, options);
  return { value: nested.value as IdItem, conflicts: nested.conflicts, adopted: nested.adopted };
}

function orderItems(
  base: IdItem[],
  local: IdItem[],
  server: IdItem[],
  present: Set<string>,
  path: string[],
  options: WalkOptions,
): { ids: string[]; conflicts: FieldConflict[]; adopted: AdoptedChange[] } {
  const baseIds = base.map((item) => item.id);
  const localIds = local.map((item) => item.id);
  const serverIds = server.map((item) => item.id);
  const localReordered = relativeOrderChanged(baseIds, localIds);
  const serverReordered = relativeOrderChanged(baseIds, serverIds);
  const localOrder = prefer(localIds, serverIds, present);
  const serverOrder = prefer(serverIds, localIds, present);
  const label = `${collectionLabel(path)} order`;

  if (localReordered && serverReordered && !same(localOrder, serverOrder)) {
    const id = conflictId([...path, "#order"]);
    if (!options.record) {
      const choice = options.choices?.[id];
      if (choice !== "local" && choice !== "server") throw new Error(`Choose a version for: ${label}`);
      return { ids: choice === "local" ? localOrder : serverOrder, conflicts: [], adopted: [] };
    }
    return {
      ids: prefer(baseIds, localIds, present),
      conflicts: [
        {
          id,
          label,
          localText: namesInOrder(local, localOrder),
          serverText: namesInOrder(server, serverOrder),
        },
      ],
      adopted: [],
    };
  }

  if (serverReordered && !localReordered) {
    return {
      ids: serverOrder,
      conflicts: [],
      adopted: options.record && !same(prefer(baseIds, serverIds, present), serverOrder) ? [{ label, from: "server" }] : [],
    };
  }
  return {
    ids: localOrder,
    conflicts: [],
    adopted: options.record && localReordered ? [{ label, from: "local" }] : [],
  };
}

function conflictLeaf(base: unknown, local: unknown, server: unknown, path: string[], options: WalkOptions): WalkResult {
  const label = labelFor(path, options.roots);
  const id = conflictId(path);
  if (!options.record) {
    const choice = options.choices?.[id];
    if (choice !== "local" && choice !== "server") throw new Error(`Choose a version for: ${label}`);
    return { value: choice === "local" ? local : server, conflicts: [], adopted: [] };
  }
  return {
    value: base,
    conflicts: [{ id, label, localText: previewConflictValue(local), serverText: previewConflictValue(server) }],
    adopted: [],
  };
}

function conflictItem(
  base: IdItem | undefined,
  local: IdItem | undefined,
  server: IdItem | undefined,
  path: string[],
  options: WalkOptions,
  label: string,
): { value: IdItem | undefined; conflicts: FieldConflict[]; adopted: AdoptedChange[] } {
  const id = conflictId(path);
  const localText = local === undefined ? "Removed" : previewConflictValue(local);
  const serverText = server === undefined ? "Removed" : previewConflictValue(server);
  if (!options.record) {
    const choice = options.choices?.[id];
    if (choice !== "local" && choice !== "server") throw new Error(`Choose a version for: ${label}`);
    return { value: choice === "local" ? local : server, conflicts: [], adopted: [] };
  }
  return {
    value: base,
    conflicts: [{ id, label, localText, serverText }],
    adopted: [],
  };
}

type IdItem = Record<string, unknown> & { id: string };

function canDescendObject(base: unknown, local: unknown, server: unknown): boolean {
  const present = [base, local, server].filter((value) => value !== undefined && value !== null);
  return present.length > 0 && present.every(isPlainObject);
}

function canDescendArray(base: unknown, local: unknown, server: unknown): boolean {
  const present = [base, local, server].filter((value) => value !== undefined && value !== null);
  return present.length > 0 && present.every(isIdList);
}

function asRecord(value: unknown): Record<string, unknown> {
  return isPlainObject(value) ? value : {};
}

function asIdArray(value: unknown): IdItem[] {
  return isIdList(value) ? value : [];
}

function isIdList(value: unknown): value is IdItem[] {
  if (!Array.isArray(value)) return false;
  const ids = value.map(idOf);
  if (ids.some((id) => id === null)) return false;
  return new Set(ids).size === ids.length;
}

function idOf(value: unknown): string | null {
  if (!isPlainObject(value)) return null;
  const id = value.id;
  return typeof id === "string" && id.length > 0 ? id : null;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function same(a: unknown, b: unknown): boolean {
  return stableStringify(a) === stableStringify(b);
}

function stableStringify(value: unknown): string {
  return JSON.stringify(canonicalize(value));
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      if (value[key] !== undefined) out[key] = canonicalize(value[key]);
    }
    return out;
  }
  return value ?? null;
}

function prefer(primary: string[], secondary: string[], present: Set<string>): string[] {
  const out: string[] = [];
  for (const id of [...primary, ...secondary]) {
    if (present.has(id) && !out.includes(id)) out.push(id);
  }
  for (const id of present) {
    if (!out.includes(id)) out.push(id);
  }
  return out;
}

function relativeOrderChanged(base: string[], next: string[]): boolean {
  const nextSet = new Set(next);
  const baseShared = base.filter((id) => nextSet.has(id));
  const baseSet = new Set(base);
  const nextShared = next.filter((id) => baseSet.has(id));
  return baseShared.some((id, index) => id !== nextShared[index]);
}

function conflictId(path: string[]): string {
  return path.map((segment) => encodeURIComponent(segment)).join("/");
}

function labelFor(path: string[], roots: WalkRoots): string {
  const itemAt = path.findIndex((segment) => segment.startsWith("id:"));
  const labels: string[] = [];
  for (let index = 0; index < path.length; index++) {
    const segment = path[index];
    if (segment === "sheetData" || segment === "#order") continue;
    // The entry name replaces the list it belongs to ("Longsword · Quantity", not "Attacks · …").
    if (itemAt >= 0 && index < itemAt) continue;
    if (segment.startsWith("id:")) {
      const id = segment.slice(3);
      const item =
        findItem(roots.local, path.slice(0, index), id) ??
        findItem(roots.server, path.slice(0, index), id) ??
        findItem(roots.base, path.slice(0, index), id);
      labels.push(item ? itemTitle(item) : "Entry");
      continue;
    }
    labels.push(FIELD_LABELS[segment] ?? humanize(segment));
  }
  return labels.join(" · ") || "Sheet";
}

function collectionLabel(path: string[]): string {
  const segment = [...path].reverse().find((part) => part !== "sheetData" && !part.startsWith("id:"));
  if (!segment) return "List";
  return FIELD_LABELS[segment] ?? humanize(segment);
}

function findItem(root: unknown, path: string[], id: string): unknown {
  let current = root;
  for (const segment of path) {
    if (!isPlainObject(current)) return undefined;
    current = current[segment];
  }
  if (!Array.isArray(current)) return undefined;
  return current.find((item) => idOf(item) === id);
}

function itemTitle(value: unknown): string {
  if (!isPlainObject(value)) return "Entry";
  for (const key of ["name", "label", "spellName"]) {
    const field = value[key];
    if (typeof field === "string" && field.trim()) return field.trim();
  }
  if (typeof value.level === "number") return `Level ${value.level}`;
  return "Entry";
}

function namesInOrder(items: IdItem[], ids: string[]): string {
  const byId = new Map(items.map((item) => [item.id, item]));
  if (ids.length === 0) return "Empty list";
  return ids.map((id) => itemTitle(byId.get(id) ?? { id })).join(", ");
}

function humanize(key: string): string {
  const spaced = key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim();
  if (!spaced) return "Field";
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function emptyToNull(value: string | null): string | null {
  if (value === null) return null;
  return value.trim().length > 0 ? value : null;
}

function dedupeAdopted(adopted: AdoptedChange[]): AdoptedChange[] {
  const seen = new Set<string>();
  const out: AdoptedChange[] = [];
  for (const change of adopted) {
    const key = `${change.from}:${change.label}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(change);
  }
  return out;
}

function asDraft(value: unknown): CharacterDraft {
  const record = isPlainObject(value) ? value : {};
  return {
    name: typeof record.name === "string" ? record.name : "",
    hpCurrent: typeof record.hpCurrent === "number" ? record.hpCurrent : null,
    hpMax: typeof record.hpMax === "number" ? record.hpMax : null,
    notes: typeof record.notes === "string" ? emptyToNull(record.notes) : null,
    backstory: typeof record.backstory === "string" ? emptyToNull(record.backstory) : null,
    sheetData: record.sheetData ?? null,
  };
}

function cloneDraft(draft: CharacterDraft): CharacterDraft {
  return JSON.parse(JSON.stringify(draft)) as CharacterDraft;
}
