import { queryTerms, safeSearchQuery } from "./book-source.js";

export type CoreBook = "phb" | "dmg" | "mm" | "srd";

export interface RankPage {
  bookId: string;
  title: string;
  page: number;
  /** Normalized page or snippet text. */
  text: string;
  gameSystem?: string;
  /** Grimoire's order. Lower is earlier in the full-text results. */
  upstreamRank: number;
}

export interface RankQuery {
  terms: string[];
  /** Book title the question names, used as a boost. */
  book?: string;
  /** Core book to prefer. `core` boosts PHB, DMG, MM, and SRD equally. */
  bookType?: string;
}

export interface RankHit {
  bookId: string;
  page: number;
  score: number;
  reasons: string[];
}

const SCHOOLS =
  "abjuration|conjuration|divination|enchantment|evocation|illusion|necromancy|transmutation";

const STAT_BLOCK = new RegExp(
  `\\b(?:\\d+(?:st|nd|rd|th)[- ]level\\s+(?:${SCHOOLS})|level\\s+(?:${SCHOOLS})|casting time\\b|armor class\\b|challenge\\s+\\d)`,
  "i",
);

/**
 * Score pages for a tabletop question. Higher is a better page to read.
 * Pure: the same pages and query always produce the same order and reasons.
 */
export function rankPages(pages: RankPage[], query: RankQuery): RankHit[] {
  const terms = uniqueTerms(query.terms);
  const hits = pages.map((page) => scorePage(page, terms, query));
  hits.sort((a, b) => b.score - a.score || a.upstream - b.upstream || a.page - b.page);
  return hits.map(({ upstream: _upstream, ...hit }) => hit);
}

export function preferredBookType(question: string): "" | CoreBook | "core" {
  const q = question.toLowerCase();
  if (/\bmonster manual\b|\bbestiary\b|\bchallenge rating\b|\bstat block\b/.test(q)) return "mm";
  if (/\bdungeon master\b|\bmagic item\b|\btreasure\b/.test(q)) return "dmg";
  if (/\bsystem reference document\b|\bsrd\b/.test(q)) return "srd";
  if (/\b(spell|cantrip|rest|resting|class|subclass|grappled|grappling|armor class|hit points|saving throw)\b/.test(q)) {
    return "phb";
  }
  if (/\bwhat does\b/.test(q) && /\bdo\b/.test(q)) return "phb";
  return "";
}

export function coreBookKind(title: string): CoreBook | null {
  const t = title.toLowerCase().replace(/['’]/g, "");
  if (/\bplayers handbook\b|\bphb\b/.test(t)) return "phb";
  if (/\bdungeon masters guide\b|\bdmg\b/.test(t)) return "dmg";
  if (/\bmonster manual\b|\bmm\b/.test(t)) return "mm";
  if (/\bsystem reference document\b|\bsrd\b/.test(t)) return "srd";
  return null;
}

export function matchBookTitle<T extends { id: string; title: string }>(books: T[], hint: string): T | null {
  const needle = hint.trim().toLowerCase().replace(/['’]/g, "");
  if (needle.length < 2) return null;
  const exact = books.find((book) => book.title.toLowerCase().replace(/['’]/g, "") === needle);
  if (exact) return exact;
  return books.find((book) => book.title.toLowerCase().replace(/['’]/g, "").includes(needle)) ?? null;
}

export function matchCoreBook<T extends { id: string; title: string }>(books: T[], kind: string): T | null {
  if (kind !== "phb" && kind !== "dmg" && kind !== "mm" && kind !== "srd") return null;
  return books.find((book) => coreBookKind(book.title) === kind) ?? null;
}

const SYNONYMS: Record<string, string[]> = {
  resting: ["short rest", "long rest"],
  rest: ["short rest", "long rest"],
  grappled: ["grappling"],
  grappling: ["grappled condition"],
  hp: ["hit points"],
  ac: ["armor class"],
  "hit points": ["hp"],
  "armor class": ["ac"],
};

/**
 * A second search when the first pages are lists, indexes, or missing.
 * Singular/plural, a few rules synonyms, and the core book name when the question is about player rules.
 */
export function reformulateQueries(question: string, tried: string[]): string[] {
  const baseWords = queryTerms(question);
  const base = baseWords.join(" ") || safeSearchQuery(question);
  const triedNorm = new Set(tried.map((query) => query.toLowerCase()));
  const out: string[] = [];
  const push = (query: string) => {
    const safe = safeSearchQuery(query);
    if (safe.length < 2) return;
    const key = safe.toLowerCase();
    if (triedNorm.has(key) || out.some((item) => item.toLowerCase() === key)) return;
    out.push(safe);
  };

  const phrase = baseWords.join(" ");
  const synonyms: string[] = [];
  for (const word of [phrase, ...baseWords]) {
    for (const synonym of SYNONYMS[word] ?? []) {
      if (!synonyms.some((item) => item.toLowerCase() === synonym.toLowerCase())) synonyms.push(synonym);
    }
  }
  if (synonyms[0]) push(synonyms[0]);
  const kind = preferredBookType(question);
  if (kind === "phb") push(`${base} Player's Handbook`);
  else if (kind === "dmg") push(`${base} Dungeon Master's Guide`);
  else if (kind === "mm") push(`${base} Monster Manual`);
  else if (kind === "srd") push(`${base} System Reference Document`);
  for (const synonym of synonyms.slice(1)) push(synonym);
  for (const word of baseWords) {
    if (word.endsWith("s") && word.length > 4 && !word.endsWith("ss")) {
      push(baseWords.map((part) => (part === word ? word.slice(0, -1) : part)).join(" "));
    } else if (!word.endsWith("s")) {
      push(baseWords.map((part) => (part === word ? `${word}s` : part)).join(" "));
    }
  }
  return out.slice(0, 2);
}

function uniqueTerms(terms: string[]): string[] {
  const out: string[] = [];
  for (const term of terms) {
    const clean = term.trim().toLowerCase();
    if (clean.length < 2 || out.includes(clean)) continue;
    out.push(clean);
  }
  return out.slice(0, 6);
}

function scorePage(page: RankPage, terms: string[], query: RankQuery): RankHit & { upstream: number } {
  const reasons: string[] = [];
  let score = 0;
  const text = page.text;
  const lines = text.split("\n").map((line) => line.trim()).filter(Boolean);
  const lower = text.toLowerCase();

  const heading = headingLine(lines, terms);
  if (heading) {
    score += heading.exact ? 80 : 25;
    reasons.push(heading.exact ? `heading: ${heading.line.slice(0, 80)}` : `weak heading: ${heading.line.slice(0, 80)}`);
    const at = lower.indexOf(heading.line.toLowerCase());
    const after = at < 0 ? "" : text.slice(at);
    if (STAT_BLOCK.test(after.slice(0, 360))) {
      score += 45;
      reasons.push("stat block");
    }
  }

  let present = 0;
  for (const term of terms) {
    const count = countTerm(lower, term);
    if (count > 0) present += 1;
    if (count > 0) {
      const bonus = Math.min(count, 4) * 8;
      score += bonus;
      reasons.push(`density: ${term}×${count}`);
    }
  }
  if (terms.length > 1 && present === terms.length) {
    score += 20;
    reasons.push("all terms present");
  }
  if (terms.length > 1 && closestSpan(lower, terms) <= 80) {
    score += 18;
    reasons.push("terms close together");
  }

  const list = listReasons(text, lines);
  if (list.length > 0) {
    score -= list.length * 35 + 20;
    reasons.push(...list);
  }

  const kind = coreBookKind(page.title);
  const wanted = normalizeBookType(query.bookType);
  if (kind && (wanted === "" || wanted === "core" || wanted === kind)) {
    score += wanted === kind ? 55 : 28;
    reasons.push(wanted === kind ? `preferred book: ${kind}` : `core book: ${kind}`);
  } else if (kind && wanted && wanted !== "core") {
    score += 10;
    reasons.push(`core book: ${kind}`);
  }

  const named = query.book?.trim();
  if (named && page.title.toLowerCase().replace(/['’]/g, "").includes(named.toLowerCase().replace(/['’]/g, ""))) {
    score += 40;
    reasons.push(`named book: ${named}`);
  }

  score -= page.upstreamRank * 0.15;
  reasons.push(`fts order ${page.upstreamRank + 1}`);

  return {
    bookId: page.bookId,
    page: page.page,
    score: Math.round(score * 10) / 10,
    reasons,
    upstream: page.upstreamRank,
  };
}

function headingLine(lines: string[], terms: string[]): { line: string; exact: boolean } | null {
  const ordered = [...terms].sort((a, b) => b.length - a.length);
  const candidates = lines.filter((line) => !isNameList(line) && line.length <= 80);
  for (const line of candidates) {
    if (ordered.some((term) => startsWithTerm(line, term))) return { line, exact: true };
  }
  for (const line of candidates) {
    for (const term of ordered) {
      const stem = stemOf(term);
      if (stem !== term && startsWithTerm(line, stem) && line.split(/\s+/).length <= 4) return { line, exact: false };
    }
  }
  return null;
}

function stemOf(term: string): string {
  if (term.length > 5 && term.endsWith("ing")) return term.slice(0, -3);
  if (term.length > 4 && term.endsWith("s")) return term.slice(0, -1);
  return term;
}

function startsWithTerm(line: string, term: string): boolean {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^${escaped}\\b`, "i").test(line);
}

function countTerm(lower: string, term: string): number {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const matches = lower.match(new RegExp(`\\b${escaped}\\b`, "gi"));
  return matches?.length ?? 0;
}

function closestSpan(lower: string, terms: string[]): number {
  const positions: number[][] = terms.map((term) => {
    const found: number[] = [];
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`\\b${escaped}\\b`, "gi");
    let match: RegExpExecArray | null;
    while ((match = re.exec(lower)) && found.length < 6) found.push(match.index);
    return found;
  });
  if (positions.some((list) => list.length === 0)) return Number.POSITIVE_INFINITY;
  let best = Number.POSITIVE_INFINITY;
  const walk = (index: number, min: number, max: number) => {
    if (index === positions.length) {
      best = Math.min(best, max - min);
      return;
    }
    for (const at of positions[index]) {
      const nextMin = index === 0 ? at : Math.min(min, at);
      const nextMax = index === 0 ? at : Math.max(max, at);
      walk(index + 1, nextMin, nextMax);
    }
  };
  walk(0, 0, 0);
  return best;
}

function listReasons(text: string, lines: string[]): string[] {
  const reasons: string[] = [];
  if (lines.some((line) => isNameList(line))) reasons.push("list: comma-heavy names");
  const indexLines = lines.filter((line) => /\.{2,}\s*\d+\s*$/.test(line) || /,\s*\d+\s*$/.test(line)).length;
  if (indexLines >= 3 || /^(index|table of contents|contents)$/im.test(text)) reasons.push("list: index or contents");
  if (/spell lists?|class spell/i.test(text)) reasons.push("list: spell list");
  const short = lines.filter((line) => line.length < 42).length;
  const commas = (text.match(/,/g) ?? []).length;
  if (lines.length >= 6 && short / lines.length > 0.55 && commas >= 8 && !reasons.includes("list: comma-heavy names")) {
    reasons.push("list: many short lines");
  }
  return reasons;
}

function isNameList(line: string): boolean {
  const parts = line.split(",");
  return parts.length >= 4 && parts.every((part) => part.trim().length > 0 && part.trim().length < 48);
}

function normalizeBookType(value: string | undefined): "" | CoreBook | "core" {
  const kind = value?.trim().toLowerCase() ?? "";
  if (kind === "phb" || kind === "dmg" || kind === "mm" || kind === "srd" || kind === "core") return kind;
  return "";
}
