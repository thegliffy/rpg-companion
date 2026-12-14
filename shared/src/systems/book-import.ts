import { z, type ZodIssue } from "zod";
import type { CustomContentType } from "../types.js";
import { customContentDataSchemaFor } from "./custom-content.js";
import { extractJsonObject, queryTerms } from "./book-source.js";

export type ExtractContentType = Extract<CustomContentType, "spell" | "monster" | "item" | "feat">;

export interface ContentDraft {
  ok: boolean;
  name: string;
  data: Record<string, unknown>;
  issues: string[];
  warnings: string[];
  /** Set when the fields belong to a different content type than the one that was requested. */
  suggestedType?: ExtractContentType;
}

const EXTRACT_TYPES: ExtractContentType[] = ["spell", "monster", "item", "feat"];

const TYPE_LABEL: Record<ExtractContentType, string> = {
  spell: "Spell",
  monster: "Monster",
  item: "Magic item",
  feat: "Feat",
};

const EMPTY: ContentDraft = { ok: false, name: "", data: {}, issues: ["The model did not return a JSON object."], warnings: [] };

/** Turn a model completion into a custom-content draft. Invalid output is returned, never saved. */
export function draftFromModel(type: CustomContentType, rawText: string): ContentDraft {
  const json = extractJsonObject(rawText);
  if (!json) return EMPTY;
  try {
    return coerceDraft(type, JSON.parse(json) as unknown);
  } catch {
    return EMPTY;
  }
}

export function coerceDraft(type: CustomContentType, parsed: unknown): ContentDraft {
  if (!isRecord(parsed)) return EMPTY;
  const warnings: string[] = [];
  let name = typeof parsed.name === "string" ? parsed.name.trim() : "";
  const rawData = parsed.data !== undefined ? parsed.data : omitName(parsed);
  if (!isRecord(rawData)) {
    return { ok: false, name, data: {}, issues: ["The model's data field was not an object."], warnings };
  }
  const mismatch = typeMismatch(type, rawData);
  if (mismatch) return { ok: false, name, data: structuredClone(rawData), ...mismatch, warnings };
  const data = structuredClone(rawData);
  const schema = customContentDataSchemaFor(type);

  for (let attempt = 0; attempt < 8; attempt++) {
    const result = schema.safeParse(data);
    if (result.success) {
      if (name.length > 60) {
        warnings.push("Trimmed the name to 60 characters.");
        name = name.slice(0, 60).trim();
      }
      if (!name) {
        return { ok: false, name: "", data: result.data as Record<string, unknown>, issues: ["The model did not return a name."], warnings };
      }
      return { ok: true, name, data: result.data as Record<string, unknown>, issues: [], warnings };
    }
    if (!applyFixes(data, result.error.issues, warnings)) {
      return {
        ok: false,
        name,
        data,
        issues: result.error.issues.map(issueText),
        warnings,
      };
    }
  }
  return { ok: false, name, data, issues: ["Could not make the model output match this content type."], warnings };
}

/**
 * The full search phrase plus its significant words, longest first, so a heading
 * such as "Flame Blade" wins over a shorter word on the same page.
 */
export function extractTargetTerms(target: string): string[] {
  const phrase = target.trim().toLowerCase().replace(/\s+/g, " ");
  const out: string[] = [];
  if (phrase.length >= 2) out.push(phrase);
  for (const word of queryTerms(target)) {
    if (!out.includes(word)) out.push(word);
  }
  return out.slice(0, 6);
}

export function namesRoughlyMatch(target: string, name: string): boolean {
  const wanted = normalizeName(target);
  const got = normalizeName(name);
  if (!wanted || !got) return true;
  if (wanted === got || got.includes(wanted) || wanted.includes(got)) return true;
  const tokens = wanted.split(" ").filter((token) => token.length > 2);
  return tokens.length > 0 && tokens.every((token) => got.includes(token));
}

export function nameMismatchWarning(target: string, name: string): string | null {
  const wanted = target.trim();
  const got = name.trim();
  if (wanted.length < 2 || !got) return null;
  if (namesRoughlyMatch(wanted, got)) return null;
  return `The draft is named “${got}”, but you asked for “${wanted}”. Check the page before saving.`;
}

/** Stat-block markers, spell headers, attunement, and feat prerequisites. Null when the text is ambiguous. */
export function detectExtractType(text: string): ExtractContentType | null {
  const lower = text.slice(0, 6000).toLowerCase();
  const scores: [ExtractContentType, number][] = [
    ["spell", scoreSpell(lower)],
    ["monster", scoreMonster(lower)],
    ["item", scoreItem(lower)],
    ["feat", scoreFeat(lower)],
  ];
  scores.sort((a, b) => b[1] - a[1]);
  const [best, score] = scores[0] ?? ["spell", 0];
  const second = scores[1]?.[1] ?? 0;
  if (score < 3 || score === second) return null;
  return best;
}

export function modelExtractType(parsed: unknown): ExtractContentType | null {
  if (!isRecord(parsed) || typeof parsed.type !== "string") return null;
  const type = parsed.type.trim().toLowerCase();
  return EXTRACT_TYPES.includes(type as ExtractContentType) ? (type as ExtractContentType) : null;
}

function typeMismatch(
  type: CustomContentType,
  data: Record<string, unknown>,
): { issues: string[]; suggestedType?: ExtractContentType } | null {
  if (!EXTRACT_TYPES.includes(type as ExtractContentType)) return null;
  const { known, unknown } = splitKeys(type, data);
  if (unknown.length === 0) return null;
  const suggested = suggestTypeFromData(data);
  const emptied = known.length === 0;
  const wrongType = suggested != null && suggested !== type && unknown.length >= 2 && unknown.length >= known.length;
  if (!emptied && !wrongType) return null;
  return {
    issues: [mismatchMessage(type as ExtractContentType, suggested, unknown)],
    ...(suggested && suggested !== type ? { suggestedType: suggested } : {}),
  };
}

function mismatchMessage(requested: ExtractContentType, suggested: ExtractContentType | null, unknown: string[]): string {
  const fields = unknown.slice(0, 8).join(", ");
  if (suggested && suggested !== requested) {
    return `This draft looks like a ${TYPE_LABEL[suggested].toLowerCase()}, not a ${TYPE_LABEL[requested].toLowerCase()}. Fields such as ${fields} are not part of a ${TYPE_LABEL[requested].toLowerCase()}, so they were kept instead of being dropped. Choose ${TYPE_LABEL[suggested]} to check it against the right schema.`;
  }
  return `These fields are not part of a ${TYPE_LABEL[requested].toLowerCase()} (${fields}). They were kept so the draft is not emptied. Choose the matching content type.`;
}

function splitKeys(type: CustomContentType, data: Record<string, unknown>): { known: string[]; unknown: string[] } {
  const shape = objectShape(customContentDataSchemaFor(type));
  const known: string[] = [];
  const unknown: string[] = [];
  for (const key of Object.keys(data)) {
    if (shape && key in shape) known.push(key);
    else unknown.push(key);
  }
  return { known, unknown };
}

function objectShape(schema: unknown): Record<string, unknown> | null {
  if (schema instanceof z.ZodObject) return schema.shape as Record<string, unknown>;
  return null;
}

const SIGNATURES: Record<ExtractContentType, string[]> = {
  spell: ["level", "castingTime", "school", "duration", "components", "ritual", "concentration"],
  monster: ["cr", "hp", "str", "dex", "con", "hitDice", "legendaryActions"],
  item: ["kind", "rarity", "requiresAttunement", "baseAC"],
  feat: ["prereqText", "prereqLevel", "grantedSpells", "spellChoices"],
};

function suggestTypeFromData(data: Record<string, unknown>): ExtractContentType | null {
  let best: ExtractContentType | null = null;
  let bestScore = 0;
  for (const type of EXTRACT_TYPES) {
    let score = 0;
    for (const key of SIGNATURES[type]) {
      const value = data[key];
      if (value != null && value !== "") score += 1;
    }
    if (type === "spell" && typeof data.level === "number") score += 2;
    if (type === "monster" && typeof data.cr === "number" && typeof data.hp === "number") score += 2;
    if (type === "item" && typeof data.kind === "string") score += 2;
    if (score > bestScore) {
      best = type;
      bestScore = score;
    }
  }
  return bestScore >= 2 ? best : null;
}

function scoreSpell(lower: string): number {
  let score = 0;
  if (/casting time/.test(lower)) score += 4;
  if (/\d+(?:st|nd|rd|th)[- ]level\s+(?:abjuration|conjuration|divination|enchantment|evocation|illusion|necromancy|transmutation)/.test(lower)) {
    score += 4;
  }
  if (/\b(?:abjuration|conjuration|divination|enchantment|evocation|illusion|necromancy|transmutation)\s+cantrip\b/.test(lower)) {
    score += 4;
  }
  if (/at higher levels/.test(lower)) score += 2;
  if (/components:\s*[vsm]/.test(lower)) score += 2;
  return score;
}

function scoreMonster(lower: string): number {
  let score = 0;
  const armor = /armor class/.test(lower);
  const hp = /hit points/.test(lower);
  const challenge = /challenge\s+(?:\d|1\/)/.test(lower) || /challenge rating/.test(lower);
  if (armor) score += 3;
  if (hp) score += 2;
  if (challenge) score += 3;
  if (/\bstr\b[\s\S]{0,80}\bdex\b[\s\S]{0,80}\bcon\b/.test(lower)) score += 3;
  if (armor && hp && challenge) score += 6;
  return score;
}

function scoreItem(lower: string): number {
  let score = 0;
  if (/requires attunement/.test(lower)) score += 4;
  if (/wondrous item/.test(lower)) score += 3;
  if (/\b(?:weapon|armor|rod|staff|wand|ring|potion|scroll)\b/.test(lower) && /\b(?:common|uncommon|rare|very rare|legendary|artifact)\b/.test(lower)) {
    score += 3;
  }
  return score;
}

function scoreFeat(lower: string): number {
  let score = 0;
  if (/prerequisite/.test(lower)) score += 3;
  if (/you gain the following benefits/.test(lower)) score += 4;
  return score;
}

function normalizeName(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function applyFixes(data: Record<string, unknown>, issues: ZodIssue[], warnings: string[]): boolean {
  let changed = false;
  for (const issue of issues) {
    if (issue.code === "unrecognized_keys") {
      const obj = getAt(data, issue.path);
      if (!isRecord(obj)) continue;
      for (const key of issue.keys) {
        if (key in obj) {
          delete obj[key];
          changed = true;
          warnings.push(`Dropped unknown field ${pathLabel([...issue.path, key])}.`);
        }
      }
      continue;
    }
    if (issue.code === "invalid_type" && issue.expected === "number" && issue.received === "string") {
      const value = getAt(data, issue.path);
      const number = typeof value === "string" ? numeric(value) : null;
      if (number != null) {
        setAt(data, issue.path, number);
        changed = true;
      }
      continue;
    }
    if (issue.code === "too_big" && issue.type === "string" && typeof issue.maximum === "number") {
      const value = getAt(data, issue.path);
      if (typeof value === "string" && value.length > issue.maximum) {
        setAt(data, issue.path, value.slice(0, issue.maximum));
        changed = true;
        warnings.push(`Trimmed ${pathLabel(issue.path)} to ${issue.maximum} characters.`);
      }
      continue;
    }
    if (issue.code === "invalid_type" && issue.expected === "array" && issue.received === "string") {
      const value = getAt(data, issue.path);
      if (typeof value === "string") {
        setAt(data, issue.path, value.split(",").map((part) => part.trim()).filter(Boolean));
        changed = true;
      }
    }
  }
  return changed;
}

function numeric(value: string): number | null {
  const trimmed = value.trim();
  const fraction = trimmed.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (fraction) {
    const denominator = Number(fraction[2]);
    if (denominator !== 0) return Number(fraction[1]) / denominator;
  }
  if (!/^-?\d+(\.\d+)?$/.test(trimmed)) return null;
  const number = Number(trimmed);
  return Number.isFinite(number) ? number : null;
}

function issueText(issue: ZodIssue): string {
  const path = pathLabel(issue.path);
  return path ? `${path}: ${issue.message}` : issue.message;
}

function pathLabel(path: (string | number)[]): string {
  return path.map(String).join(".");
}

function omitName(value: Record<string, unknown>): Record<string, unknown> {
  const copy = { ...value };
  delete copy.name;
  return copy;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function getAt(root: unknown, path: (string | number)[]): unknown {
  let current = root;
  for (const key of path) {
    if (current == null || typeof current !== "object") return undefined;
    current = (current as Record<string | number, unknown>)[key];
  }
  return current;
}

function setAt(root: unknown, path: (string | number)[], value: unknown) {
  if (path.length === 0) return;
  let current = root;
  for (let i = 0; i < path.length - 1; i++) {
    if (current == null || typeof current !== "object") return;
    current = (current as Record<string | number, unknown>)[path[i]];
  }
  if (current != null && typeof current === "object") {
    (current as Record<string | number, unknown>)[path[path.length - 1]] = value;
  }
}
