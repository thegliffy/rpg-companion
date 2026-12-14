import type { CustomContentType } from "shared";

export const NOT_IN_SOURCES = "The pages I checked do not contain that.";

export const ASK_PAGE_CAP = 3;
export const ASK_PAGE_CHARS = 1200;
export const EXTRACT_PAGE_CAP = 3;
export const EXTRACT_PAGE_CHARS = 1600;
export const SEARCH_LIMIT = 8;

export function askSystemPrompt(): string {
  return (
    "You answer tabletop RPG questions using only the numbered pages in the user message. " +
    "Cite each claim with that page's number in brackets, like [1]. " +
    `If the pages do not contain the answer, reply with exactly: ${NOT_IN_SOURCES} ` +
    "Do not use rules you remember. Do not invent page numbers."
  );
}

export function askUserPrompt(
  question: string,
  pages: { n: number; title: string; page: number; text: string; hint?: string }[],
): string {
  const body = pages
    .map((page) => `[${page.n}] ${page.title}, p. ${page.page}${page.hint ? `\n${page.hint}` : ""}\n${page.text}`)
    .join("\n\n");
  return `Question: ${question}\n\nPages:\n${body}`;
}

export function planSystemPrompt(): string {
  return (
    'Reply with JSON only: {"queries":["..."],"book":"","bookType":""}. ' +
    "queries: 1 or 2 short search phrases, 2 to 6 words, with no field prefixes. " +
    "book: a book title only when the question names one, otherwise \"\". " +
    'bookType: "phb" for player rules, spells, classes, combat, and resting; "dmg" for DM rules and magic items; ' +
    '"mm" for monsters; "srd" when they ask for the SRD; "core" when any core rulebook will do; otherwise "".'
  );
}

const SHAPES: Partial<Record<CustomContentType, string>> = {
  spell:
    "data: level (0-9, required), school, castingTime, range, duration, description (under 4000 chars), " +
    "classes (lowercase array such as wizard), components {verbal, somatic, material}, ritual, concentration, " +
    "damageDice, damageType, saveAbility (str|dex|con|int|wis|cha). Omit empty optional fields.",
  monster:
    "data: cr (number; 0.125 for 1/8, 0.25 for 1/4), hp, str, dex, con, int, wis, cha (all required numbers), " +
    "size, type, alignment, ac, hitDice, speed {walk, fly, swim, climb, burrow}, " +
    "actions [{name, desc under 450 chars, attackBonus, damageDice, damageType}], " +
    "specialAbilities [{name, desc}], legendaryActions [{name, desc, cost}]. Omit empty optional fields.",
  item:
    'data: kind ("weapon"|"armor"|"gear"|"magic", required), description (under 4000 chars), ' +
    "rarity, category, damageDice, damageType, baseAC, weight, requiresAttunement. Use kind magic for wondrous items.",
  feat:
    "data: description (the rules text, under 2000 chars), prereqText, prereqLevel, initiativeBonus, acBonus. " +
    "A class feature is a feat: put its rules in description. Omit bonuses that the page does not state.",
};

export function extractSystemPrompt(type: CustomContentType, target?: string): string {
  const shape = SHAPES[type] ?? "data: only fields you can quote from the pages.";
  const name = target?.trim().slice(0, 120);
  const focus = name
    ? `Extract only the entry named "${name}". Ignore every other entry on the same page. `
    : "";
  return (
    `${focus}Extract one D&D 5e ${type} from the pages. Reply with JSON only: {"name":"...","type":"${type}","data":{...}}. ` +
    "If the pages are a different kind of entry, set type to spell, monster, item, or feat to match the page. " +
    "Use only facts printed on the pages. If a required number is not on the page, omit it. Do not invent traits. " +
    shape
  );
}

export function extractUserPrompt(
  pages: { title: string; page: number; text: string; hint?: string }[],
  target?: string,
): string {
  const name = target?.trim().slice(0, 120);
  const head = name ? `Entry to extract: ${name}\n\n` : "";
  return (
    head +
    pages
      .map((page) => `${page.title}, p. ${page.page}${page.hint ? `\n${page.hint}` : ""}\n${page.text}`)
      .join("\n\n")
  );
}
