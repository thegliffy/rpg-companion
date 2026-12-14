import type { ZodIssue } from "zod";
import type { CustomContentType } from "../types.js";
import { customContentDataSchemaFor } from "./custom-content.js";
import { extractJsonObject } from "./book-source.js";

export interface ContentDraft {
  ok: boolean;
  name: string;
  data: Record<string, unknown>;
  issues: string[];
  warnings: string[];
}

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
