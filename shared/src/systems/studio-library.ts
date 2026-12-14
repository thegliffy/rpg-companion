import type { BookSource } from "./book-source.js";
import {
  customBackgroundDataSchema,
  customClassDataSchema,
  customContentDataSchemaFor,
  customItemDataSchema,
  customMonsterDataSchema,
  customRaceDataSchema,
  customSpellDataSchema,
  customSubclassDataSchema,
  customSubraceDataSchema,
  type CustomBackgroundData,
  type CustomClassData,
  type CustomItemData,
  type CustomMonsterData,
  type CustomRaceData,
  type CustomSpellData,
  type CustomSubclassData,
  type CustomSubraceData,
} from "./custom-content.js";
import { DND5E_CLASSES } from "./dnd5e.js";
import { SRD_BACKGROUNDS } from "./srd-backgrounds.js";
import { SRD_RACES } from "./srd-races.js";
import { SRD_SPELLS } from "./srd-spells.js";
import { SRD_SUBCLASSES } from "./srd-subclasses.js";
import { SRD_SUBRACES } from "./srd-subraces.js";
import { SRD_MONSTERS } from "./srd-monsters.js";
import type { CustomContent, CustomContentType } from "../types.js";

/** How a generation mixes the SRD with everything the app already stores. */
export const CONTENT_POLICIES = ["srd", "srd-and-homebrew", "homebrew", "homebrew-preferred"] as const;
export type ContentPolicy = (typeof CONTENT_POLICIES)[number];

export const HOMEBREW_KINDS = ["race", "subrace", "class", "subclass", "background", "feat", "spell", "item", "monster"] as const;
export type HomebrewKind = (typeof HOMEBREW_KINDS)[number];

export interface StudioHomebrewDraft {
  kind: HomebrewKind;
  name: string;
  parent: string;
  summary: string;
  data: Record<string, unknown>;
}

export interface CatalogEntry<T> {
  origin: "srd" | "custom";
  contentId?: number;
  name: string;
  parent?: string;
  summary: string;
  bookSource?: BookSource | null;
  data: T;
}

export interface StudioCatalog {
  policy: ContentPolicy;
  races: CatalogEntry<CustomRaceData | { abilityBonuses: Record<string, number>; speed: number; languages: string[]; traits: string[] }>[];
  subraces: CatalogEntry<CustomSubraceData | { parentRace: string; abilityBonuses: Record<string, number> }>[];
  classes: CatalogEntry<CustomClassData>[];
  subclasses: CatalogEntry<CustomSubclassData | { parentClass: string }>[];
  backgrounds: CatalogEntry<CustomBackgroundData | { skillProficiencies: string[]; feature: string }>[];
  spells: CatalogEntry<CustomSpellData>[];
  items: CatalogEntry<CustomItemData>[];
  monsters: CatalogEntry<CustomMonsterData>[];
}

export function allowsCustom(policy: ContentPolicy): boolean {
  return policy !== "srd";
}

export function prefersCustom(policy: ContentPolicy): boolean {
  return policy === "homebrew" || policy === "homebrew-preferred";
}

function norm(value: string): string {
  return value.trim().toLowerCase();
}

export function findEntry<T>(entries: CatalogEntry<T>[], name: string): CatalogEntry<T> | undefined {
  const key = norm(name);
  return entries.find((entry) => norm(entry.name) === key);
}

/** Parse a proposed homebrew blob with the same schema the custom-content editor uses. */
export function validateHomebrewDraft(draft: StudioHomebrewDraft): { data: Record<string, unknown> } | { error: string } {
  const schema = customContentDataSchemaFor(draft.kind as CustomContentType);
  const parsed = schema.safeParse(draft.data ?? {});
  if (!parsed.success) {
    const message = parsed.error.issues.map((issue) => `${issue.path.join(".") || draft.kind}: ${issue.message}`).join("; ");
    return { error: message };
  }
  return { data: parsed.data as Record<string, unknown> };
}

function summaryOf(type: string, name: string, data: unknown, book?: BookSource | null): string {
  const bookBit = book ? ` [book: ${book.bookTitle} p.${book.page}]` : "";
  if (type === "background") {
    const parsed = customBackgroundDataSchema.safeParse(data);
    const skills = parsed.success ? parsed.data.skills.fixed.join(", ") : "";
    return `${name}: background skills ${skills || "see entry"}${bookBit}`;
  }
  if (type === "race") {
    const parsed = customRaceDataSchema.safeParse(data);
    const bonuses = parsed.success ? Object.entries(parsed.data.abilityBonuses).map(([k, v]) => `${k}+${v}`).join(" ") : "";
    return `${name}: species ${bonuses}${bookBit}`;
  }
  if (type === "spell") {
    const parsed = customSpellDataSchema.safeParse(data);
    return parsed.success ? `${name}: spell L${parsed.data.level} ${parsed.data.classes.join("/")}${bookBit}` : `${name}: spell${bookBit}`;
  }
  if (type === "monster") {
    const parsed = customMonsterDataSchema.safeParse(data);
    return parsed.success ? `${name}: CR ${parsed.data.cr} AC ${parsed.data.ac} HP ${parsed.data.hp}${bookBit}` : `${name}: monster${bookBit}`;
  }
  if (type === "subclass") {
    const parsed = customSubclassDataSchema.safeParse(data);
    return `${name}: subclass of ${parsed.success ? parsed.data.parentClass : "?"}${bookBit}`;
  }
  return `${name}: ${type}${bookBit}`;
}

function customEntries<T>(items: CustomContent[], type: CustomContentType, schema: { safeParse: (v: unknown) => { success: true; data: T } | { success: false } }): CatalogEntry<T>[] {
  const out: CatalogEntry<T>[] = [];
  for (const item of items) {
    if (item.type !== type || item.system !== "dnd5e") continue;
    const parsed = schema.safeParse(item.data);
    if (!parsed.success) continue;
    const data = parsed.data;
    const parent =
      type === "subclass" && data && typeof data === "object" && "parentClass" in data
        ? String((data as { parentClass?: string }).parentClass ?? "")
        : type === "subrace" && data && typeof data === "object" && "parentRace" in data
          ? String((data as { parentRace?: string }).parentRace ?? "")
          : undefined;
    out.push({
      origin: "custom",
      contentId: item.id,
      name: item.name,
      parent,
      summary: summaryOf(type, item.name, item.data, item.bookSource),
      bookSource: item.bookSource,
      data,
    });
  }
  return out;
}

export function emptyCatalog(policy: ContentPolicy = "srd"): StudioCatalog {
  return { policy, races: [], subraces: [], classes: [], subclasses: [], backgrounds: [], spells: [], items: [], monsters: [] };
}

/** SRD plus every visible custom row (homebrew, Grimoire, import packs, and book imports). */
export function buildStudioCatalog(items: CustomContent[], policy: ContentPolicy): StudioCatalog {
  const includeSrd = policy !== "homebrew";
  const includeCustom = allowsCustom(policy);
  const customRaces = includeCustom ? customEntries(items, "race", customRaceDataSchema) : [];
  const customBackgrounds = includeCustom ? customEntries(items, "background", customBackgroundDataSchema) : [];
  const srdRaces: StudioCatalog["races"] = includeSrd
    ? SRD_RACES.map((race) => ({
        origin: "srd" as const,
        name: race.name,
        summary: `${race.name}: ${Object.entries(race.abilityBonuses).map(([k, v]) => `${k}+${v}`).join(" ") || "no fixed bonus"}, speed ${race.speed}`,
        data: { abilityBonuses: race.abilityBonuses, speed: race.speed, languages: [...race.languages], traits: [...race.traits] },
      }))
    : [];
  const srdBackgrounds: StudioCatalog["backgrounds"] = includeSrd
    ? SRD_BACKGROUNDS.map((background) => ({
        origin: "srd" as const,
        name: background.name,
        summary: `${background.name}: skills ${background.skillProficiencies.join(", ")}; ${background.feature}`,
        data: { skillProficiencies: [...background.skillProficiencies], feature: background.feature },
      }))
    : [];
  const srdSubclasses: StudioCatalog["subclasses"] = includeSrd
    ? SRD_SUBCLASSES.map((sub) => ({
        origin: "srd" as const,
        name: sub.name,
        parent: sub.parentClass,
        summary: `${sub.name}: ${sub.parentClass} subclass`,
        data: { parentClass: sub.parentClass },
      }))
    : [];
  const srdSpells: StudioCatalog["spells"] = includeSrd
    ? SRD_SPELLS.slice(0, 80).map((spell) => ({
        origin: "srd" as const,
        name: spell.name,
        summary: `${spell.name} L${spell.level} ${spell.classes.join("/")}`,
        data: {
          level: spell.level,
          school: spell.school,
          classes: [...spell.classes],
          description: "",
          castingTime: spell.castingTime,
          range: spell.range,
          duration: spell.duration,
        } as CustomSpellData,
      }))
    : [];

  const merge = <T>(srd: CatalogEntry<T>[], custom: CatalogEntry<T>[]): CatalogEntry<T>[] => {
    if (prefersCustom(policy)) {
      const names = new Set(custom.map((entry) => norm(entry.name)));
      return [...custom, ...srd.filter((entry) => !names.has(norm(entry.name)))];
    }
    const names = new Set(srd.map((entry) => norm(entry.name)));
    return [...srd, ...custom.filter((entry) => !names.has(norm(entry.name)))];
  };

  return {
    policy,
    races: merge(srdRaces, customRaces as StudioCatalog["races"]),
    subraces: includeCustom ? (customEntries(items, "subrace", customSubraceDataSchema) as StudioCatalog["subraces"]) : includeSrd
      ? SRD_SUBRACES.map((sub) => ({
          origin: "srd" as const,
          name: sub.name,
          parent: sub.parentRace,
          summary: `${sub.name}: ${sub.parentRace}`,
          data: { parentRace: sub.parentRace, abilityBonuses: sub.abilityBonuses },
        }))
      : [],
    classes: includeCustom ? customEntries(items, "class", customClassDataSchema) : [],
    subclasses: merge(srdSubclasses, includeCustom ? (customEntries(items, "subclass", customSubclassDataSchema) as StudioCatalog["subclasses"]) : []),
    backgrounds: merge(srdBackgrounds, customBackgrounds as StudioCatalog["backgrounds"]),
    spells: merge(srdSpells, includeCustom ? customEntries(items, "spell", customSpellDataSchema) : []),
    items: includeCustom ? customEntries(items, "item", customItemDataSchema) : [],
    monsters: [
      ...(includeSrd
        ? SRD_MONSTERS.filter((monster) => monster.type === "humanoid").slice(0, 40).map((monster) => ({
            origin: "srd" as const,
            name: monster.name,
            summary: `${monster.name}: CR ${monster.cr} AC ${monster.ac} HP ${monster.hp}`,
            data: {
              size: monster.size,
              type: monster.type,
              alignment: monster.alignment,
              cr: monster.cr,
              ac: monster.ac,
              hp: monster.hp,
              str: monster.str,
              dex: monster.dex,
              con: monster.con,
              int: monster.int,
              wis: monster.wis,
              cha: monster.cha,
            } as CustomMonsterData,
          }))
        : []),
      ...(includeCustom ? customEntries(items, "monster", customMonsterDataSchema) : []),
    ],
  };
}

export function catalogPrompt(catalog: StudioCatalog): string {
  const line = (label: string, entries: { summary: string }[]) =>
    entries.length ? `${label}: ${entries.slice(0, 40).map((entry) => entry.summary).join("; ")}.` : "";
  const classes = DND5E_CLASSES.map((entry) => entry.name).join(", ");
  return [
    `Content policy: ${catalog.policy}. Custom, Grimoire, import-pack, and book entries are real options when they are listed.`,
    prefersCustom(catalog.policy) ? "Prefer a listed custom entry over an SRD entry when both fit the concept." : "",
    `SRD classes you may use: ${classes}.`,
    line("Species", catalog.races),
    line("Subspecies", catalog.subraces),
    line("Custom classes", catalog.classes),
    line("Subclasses", catalog.subclasses),
    line("Backgrounds", catalog.backgrounds),
    line("Spells", catalog.spells),
    line("Items", catalog.items),
    line("Monsters and NPC templates", catalog.monsters),
    "If the concept needs something that is not listed, add it to homebrew[] with kind, name, a short summary, and a data object matching that custom-content type. Do not invent numbers that are not in data.",
  ]
    .filter(Boolean)
    .join("\n");
}

export function draftFor(drafts: StudioHomebrewDraft[], kind: HomebrewKind, name: string): StudioHomebrewDraft | undefined {
  const key = norm(name);
  return drafts.find((draft) => draft.kind === kind && norm(draft.name) === key);
}
