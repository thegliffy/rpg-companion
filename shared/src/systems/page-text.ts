/** Shown when a scanned page has almost no text layer. Grimoire does the OCR; this app does not. */
export const OCR_HINT =
  "This page has very little readable text. If it was scanned, re-run OCR in Grimoire. This app does not OCR pages.";

export interface NormalizedPage {
  text: string;
  poor: boolean;
  hint?: string;
}

/** Display title: collapse the alignment spaces OCR leaves in running headers. */
export function tidyTitle(title: string): string {
  return collapseSpaces(title.replace(/\s*\n\s*/g, " "));
}

/**
 * Clean a page before ranking, display, and the model prompt.
 * Rejoins words split with a hyphen at a line break, merges soft wraps, and drops a running
 * header or footer when it is obvious (a lone page number, a gap-aligned header, or a repeat
 * of the book title on the first or last lines).
 */
export function normalizeOcrText(raw: string, bookTitle?: string): NormalizedPage {
  const stripped = stripEdgeLines(raw, bookTitle);
  const rejoined = rejoinLineHyphens(stripped);
  const merged = mergeSoftWraps(rejoined);
  const text = merged
    .split("\n")
    .map((line) => collapseSpaces(line))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  const poor = isPoor(text);
  return poor ? { text, poor: true, hint: OCR_HINT } : { text, poor: false };
}

/**
 * Keep the matched entry, not the whole page. Starts at that entry's heading and stops
 * before the next entry, then caps the length. A short page that holds two spells would
 * otherwise send both, and the model drafts the first one.
 */
export function trimToEntry(text: string, terms: string[], maxChars: number): string {
  const clean = text.trim();
  if (!clean) return "";
  if (terms.length === 0) return clipAroundMatch(clean, terms, maxChars);
  // A heading match starts the entry. A word found mid-sentence (the continuation of a
  // spell that began on the previous page) must not throw away the lines above it.
  const anchor = headingAnchor(clean, terms);
  if (anchor < 0) {
    if (foreignHeading(clean, terms)) return "";
    return clipAroundMatch(sliceBeforeNextEntry(clean), terms, maxChars);
  }
  const from = clean.slice(lineStart(clean, anchor)).trimStart();
  return clipAroundMatch(sliceBeforeNextEntry(from), terms, maxChars);
}

/** Keep the region around the query instead of the first N characters of the page. */
export function clipAroundMatch(text: string, terms: string[], maxChars: number): string {
  const clean = text.trim();
  if (clean.length <= maxChars) return clean;
  const anchor = findAnchor(clean, terms);
  const start = anchor < 0 ? 0 : lineStart(clean, anchor);
  let slice = clean.slice(start, start + maxChars);
  if (start + maxChars < clean.length) {
    const lastSpace = slice.lastIndexOf(" ");
    if (lastSpace > maxChars * 0.6) slice = slice.slice(0, lastSpace);
  }
  const body = slice.trim();
  // A window that starts on the heading line is the entry itself. An ellipsis is only for a
  // match found mid-paragraph, where the words before it were cut.
  const prefix = start > 0 && anchor > start + lineIndent(clean, start) + 1 ? "…" : "";
  const suffix = start + slice.length < clean.length ? "…" : "";
  return `${prefix}${body}${suffix}`;
}

function lineIndent(text: string, start: number): number {
  let n = 0;
  while (text[start + n] === " ") n += 1;
  return n;
}

/**
 * An entry that begins near the bottom of the page, or a stat block that never reaches
 * Duration, is probably continued on the next page.
 */
export function entryLooksCutOff(text: string, terms: string[]): boolean {
  const clean = text.trim();
  if (!clean) return false;
  const anchor = findAnchor(clean, terms);
  if (anchor < 0) return false;
  const after = clean.slice(anchor);
  const late = anchor > clean.length * 0.55;
  const endsClean = /[.!?]["')\]]*$/.test(clean);
  if (late && !endsClean) return true;
  if (late && after.length < 500) return true;
  if (/casting time/i.test(after) && !/\bduration\b/i.test(after)) return true;
  return false;
}

export function findAnchor(text: string, terms: string[]): number {
  const heading = headingAnchor(text, terms);
  if (heading >= 0) return heading;
  const ordered = [...terms].sort((a, b) => b.length - a.length);
  const lower = text.toLowerCase();
  for (const term of ordered) {
    const at = lower.indexOf(term.toLowerCase());
    if (at >= 0) return at;
  }
  return -1;
}

function headingAnchor(text: string, terms: string[]): number {
  const lines = text.split("\n");
  let offset = 0;
  const ordered = [...terms].sort((a, b) => b.length - a.length);
  for (const line of lines) {
    const trimmed = line.trim();
    for (const term of ordered) {
      if (lineStartsWith(trimmed, term) && !isNameList(trimmed)) return offset + line.indexOf(trimmed);
    }
    offset += line.length + 1;
  }
  return -1;
}

function lineStart(text: string, index: number): number {
  const at = text.lastIndexOf("\n", Math.max(0, index - 1));
  return at < 0 ? 0 : at + 1;
}

function stripEdgeLines(raw: string, bookTitle?: string): string {
  const lines = raw.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  const drop = new Set<number>();
  const edges = new Set<number>();
  for (let i = 0; i < Math.min(2, lines.length); i++) edges.add(i);
  for (let i = Math.max(0, lines.length - 2); i < lines.length; i++) edges.add(i);
  const title = bookTitle ? collapseSpaces(bookTitle).toLowerCase() : "";
  for (const i of edges) {
    const rawLine = lines[i] ?? "";
    const line = rawLine.trim();
    if (!line) continue;
    if (/^\d{1,4}$/.test(line)) drop.add(i);
    else if (/[ \t]{3,}/.test(rawLine) && line.length < 160) drop.add(i);
    else if (title && collapseSpaces(line).toLowerCase() === title) drop.add(i);
  }
  return lines.filter((_, index) => !drop.has(index)).join("\n");
}

/** "evoc-\nation" and "Fire-\nball" are one word. A hyphen before a capital stays (it may be real). */
function rejoinLineHyphens(text: string): string {
  return text.replace(/([A-Za-z])-\n\s*([a-z])/g, "$1$2");
}

function mergeSoftWraps(text: string): string {
  const lines = text.split("\n");
  const out: string[] = [];
  for (const line of lines) {
    const prev = out[out.length - 1];
    if (prev != null && shouldMerge(prev, line)) out[out.length - 1] = `${prev.trimEnd()} ${line.trimStart()}`;
    else out.push(line);
  }
  return out.join("\n");
}

function shouldMerge(prev: string, next: string): boolean {
  const left = prev.trimEnd();
  const right = next.trim();
  if (!left || !right) return false;
  if (/[.!?:;]$/.test(left)) return false;
  return /^[a-z(“"]/.test(right);
}

function collapseSpaces(value: string): string {
  return value.replace(/[ \t\u00a0]+/g, " ").trim();
}

function isPoor(text: string): boolean {
  const letters = text.match(/\p{L}/gu)?.length ?? 0;
  if (letters < 20) return true;
  const compact = text.replace(/\s+/g, "");
  return compact.length > 0 && letters / compact.length < 0.4 && letters < 80;
}

function sliceBeforeNextEntry(text: string): string {
  const lines = text.split("\n");
  const kept: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (i > 0 && isEntryHeading(lines[i] ?? "", nextNonEmptyLine(lines, i))) break;
    kept.push(lines[i] ?? "");
  }
  return kept.join("\n").trim();
}

function foreignHeading(text: string, terms: string[]): boolean {
  const lines = text.split("\n");
  const first = lines.find((line) => line.trim())?.trim() ?? "";
  if (!first || !isEntryHeading(first, nextNonEmptyLine(lines, indexOfLine(lines, first)))) return false;
  return !terms.some((term) => lineStartsWith(first, term));
}

function indexOfLine(lines: string[], trimmed: string): number {
  return lines.findIndex((line) => line.trim() === trimmed);
}

function nextNonEmptyLine(lines: string[], index: number): string {
  for (let i = index + 1; i < lines.length && i < index + 4; i++) {
    const trimmed = lines[i]?.trim() ?? "";
    if (trimmed) return trimmed;
  }
  return "";
}

function isEntryHeading(line: string, next: string): boolean {
  const name = line.trim();
  if (name.length < 2 || name.length > 80) return false;
  if (/[.!?:,]$/.test(name)) return false;
  if (name.split(/\s+/).length > 8) return false;
  if (isStatLabel(name) || isTypeLine(name)) return false;
  return isTypeLine(next) || /^(?:armor class|prerequisite|casting time)\b/i.test(next);
}

function isStatLabel(line: string): boolean {
  return /^(?:casting time|range|components|duration|armor class|hit points|speed|str|dex|con|int|wis|cha|skills|senses|languages|challenge|damage|at higher levels)\b/i.test(
    line.trim(),
  );
}

function isTypeLine(line: string): boolean {
  const text = line.trim();
  if (/^\d+(?:st|nd|rd|th)[- ]level\b/i.test(text)) return true;
  if (/\bcantrip\b/i.test(text) && text.length < 40) return true;
  if (/^(?:tiny|small|medium|large|huge|gargantuan)\s+/i.test(text)) return true;
  return /\b(?:wondrous item|requires attunement|weapon\s*\(|armor\s*\()/i.test(text);
}

function lineStartsWith(line: string, term: string): boolean {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^${escaped}\\b`, "i").test(line);
}

function isNameList(line: string): boolean {
  return line.split(",").length >= 4;
}
