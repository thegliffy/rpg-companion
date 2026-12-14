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

export function askUserPrompt(question: string, pages: { n: number; title: string; page: number; text: string }[]): string {
  const body = pages
    .map((page) => `[${page.n}] ${page.title}, p. ${page.page}\n${page.text}`)
    .join("\n\n");
  return `Question: ${question}\n\nPages:\n${body}`;
}

export function planSystemPrompt(): string {
  return (
    'Reply with JSON only: {"queries":["..."]}. Give 1 or 2 short search queries, 2 to 6 words each, ' +
    "that would find the answer in a book's full text. No field prefixes and no punctuation except apostrophes."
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

export function extractSystemPrompt(type: CustomContentType): string {
  const shape = SHAPES[type] ?? "data: only fields you can quote from the pages.";
  return (
    `Extract one D&D 5e ${type} from the pages. Reply with JSON only: {"name":"...","data":{...}}. ` +
    "Use only facts printed on the pages. If a required number is not on the page, omit it. Do not invent traits. " +
    shape
  );
}

export function extractUserPrompt(pages: { title: string; page: number; text: string }[]): string {
  return pages.map((page) => `${page.title}, p. ${page.page}\n${page.text}`).join("\n\n");
}
