/** String/number fitting for Grimoire → custom-content mapping.
 * Over-long text is cut on a word boundary with an ellipsis and recorded once, so one long
 * description can't fail the rest of an import. */

export interface WarningBag {
  warnings: string[];
  note(message: string): void;
}

export function warningBag(): WarningBag {
  const warnings: string[] = [];
  return {
    warnings,
    note(message: string) {
      if (!warnings.includes(message)) warnings.push(message);
    },
  };
}

export function ellipsize(value: string, max: number): string {
  if (value.length <= max) return value;
  if (max <= 1) return value.slice(0, max);
  const budget = max - 1;
  let cut = value.slice(0, budget);
  const space = cut.lastIndexOf(" ");
  if (space >= Math.floor(budget * 0.6)) cut = cut.slice(0, space);
  const text = `${cut.trimEnd()}…`;
  return text.length <= max ? text : value.slice(0, max);
}

export function clip(value: unknown, max: number, field: string, bag: WarningBag): string {
  const raw = typeof value === "string" ? value.trim() : value == null ? "" : String(value).trim();
  if (raw.length <= max) return raw;
  const text = ellipsize(raw, max);
  bag.note(`Truncated ${field} from ${raw.length} to ${text.length} characters.`);
  return text;
}

export function clipList(items: string[], maxItems: number, maxLen: number, field: string, bag: WarningBag): string[] {
  const trimmed = items.map((item) => item.trim()).filter(Boolean);
  const kept = trimmed.slice(0, maxItems);
  if (trimmed.length > maxItems) {
    bag.note(`Dropped ${trimmed.length - maxItems} extra ${field} past the limit of ${maxItems}.`);
  }
  return kept.map((item, index) => clip(item, maxLen, `${field} ${index + 1}`, bag));
}

export function asString(value: unknown): string {
  return typeof value === "string" ? value : value == null ? "" : String(value);
}

export function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export function asBool(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  if (typeof value === "string") {
    const text = value.trim().toLowerCase();
    if (text === "true" || text === "yes" || text === "1") return true;
    if (text.startsWith("requires attunement")) return true;
  }
  return false;
}

export function finiteNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
  return undefined;
}

export function clampInt(
  value: unknown,
  min: number,
  max: number,
  field: string,
  bag: WarningBag,
  fallback: number,
): number {
  const n = finiteNumber(value);
  if (n === undefined) {
    if (value != null && value !== "") bag.note(`${field} was not a number; used ${fallback}.`);
    return fallback;
  }
  const rounded = Math.round(n);
  if (rounded < min || rounded > max) {
    const clamped = Math.min(max, Math.max(min, rounded));
    bag.note(`${field} ${rounded} was outside ${min}–${max} and was clamped to ${clamped}.`);
    return clamped;
  }
  return rounded;
}

export function idList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((item) => String(item).trim()).filter(Boolean);
  if (typeof value === "string") return value.split(",").map((item) => item.trim()).filter(Boolean);
  return [];
}

export function commaList(raw: string): string[] {
  return raw
    .split(",")
    .map((part) => part.trim().replace(/^and\s+/i, ""))
    .filter(Boolean);
}

/** Splits on commas that are not inside parentheses ("Light, Thrown (range 20/60)"). */
export function commaListOutsideParens(raw: string): string[] {
  const out: string[] = [];
  let buf = "";
  let depth = 0;
  for (const ch of raw) {
    if (ch === "(") depth += 1;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    if (ch === "," && depth === 0) {
      if (buf.trim()) out.push(buf.trim());
      buf = "";
    } else {
      buf += ch;
    }
  }
  if (buf.trim()) out.push(buf.trim());
  return out;
}
