import { z } from "zod";
import { bookSourceSchema } from "./book-source.js";
import { DND5E_ABILITIES, abilityModifier, type Dnd5eAbility } from "./dnd5e.js";
import { SRD_MONSTERS, type SrdMonster } from "./srd-monsters.js";

// NPC drafts. Prose comes from the model. Numbers on a custom stat block come from the
// DMG typical-statistics table for the requested CR, and an SRD block is copied from the
// monster entry. The model cannot invent AC, HP, or attack bonuses.

export const NPC_STAT_SOURCES = ["srd", "custom"] as const;

const abilityScores = z.object({
  str: z.number().int().min(1).max(30),
  dex: z.number().int().min(1).max(30),
  con: z.number().int().min(1).max(30),
  int: z.number().int().min(1).max(30),
  wis: z.number().int().min(1).max(30),
  cha: z.number().int().min(1).max(30),
});

export const npcStatBlockSchema = z.object({
  source: z.enum(NPC_STAT_SOURCES),
  monsterId: z.string().max(80).optional(),
  monsterName: z.string().max(100).optional(),
  cr: z.number().min(0).max(30),
  ac: z.number().int().min(1).max(40),
  hp: z.number().int().min(1).max(9999),
  speed: z.string().max(80),
  abilities: abilityScores,
  actions: z.string().max(2000),
  origin: z.enum(["srd", "custom", "homebrew"]).optional(),
  bookSource: bookSourceSchema.nullable().optional(),
});

export type NpcStatBlock = z.infer<typeof npcStatBlockSchema>;

export const npcDraftSchema = z.object({
  name: z.string().trim().min(1).max(100),
  role: z.string().trim().max(200).default(""),
  appearance: z.string().trim().max(2000).default(""),
  personality: z.string().trim().max(2000).default(""),
  voice: z.string().trim().max(2000).default(""),
  motivation: z.string().trim().max(2000).default(""),
  secret: z.string().trim().max(2000).default(""),
  hooks: z.string().trim().max(2000).default(""),
  notes: z.string().trim().max(4000).default(""),
  statBlock: npcStatBlockSchema.nullable().default(null),
});

export type NpcDraft = z.infer<typeof npcDraftSchema>;

export interface NpcDraftIssue {
  message: string;
}

/** DMG p.274 typical statistics, midpoint of each hit-point band. Used only for custom CR blocks. */
const CR_TABLE: { cr: number; ac: number; hp: number; attack: number; damage: string; prof: number }[] = [
  { cr: 0, ac: 13, hp: 4, attack: 3, damage: "1d4", prof: 2 },
  { cr: 0.125, ac: 13, hp: 21, attack: 3, damage: "1d6", prof: 2 },
  { cr: 0.25, ac: 13, hp: 42, attack: 3, damage: "1d6+1", prof: 2 },
  { cr: 0.5, ac: 13, hp: 60, attack: 3, damage: "1d8+1", prof: 2 },
  { cr: 1, ac: 13, hp: 78, attack: 3, damage: "2d6+2", prof: 2 },
  { cr: 2, ac: 13, hp: 93, attack: 3, damage: "2d8+3", prof: 2 },
  { cr: 3, ac: 13, hp: 108, attack: 4, damage: "2d8+4", prof: 2 },
  { cr: 4, ac: 14, hp: 123, attack: 5, damage: "2d10+3", prof: 2 },
  { cr: 5, ac: 15, hp: 138, attack: 6, damage: "3d8+4", prof: 3 },
  { cr: 6, ac: 15, hp: 153, attack: 6, damage: "3d8+4", prof: 3 },
  { cr: 7, ac: 15, hp: 168, attack: 6, damage: "3d10+4", prof: 3 },
  { cr: 8, ac: 16, hp: 183, attack: 7, damage: "3d10+5", prof: 3 },
  { cr: 9, ac: 16, hp: 198, attack: 7, damage: "4d8+5", prof: 4 },
  { cr: 10, ac: 17, hp: 213, attack: 7, damage: "4d10+5", prof: 4 },
  { cr: 11, ac: 17, hp: 228, attack: 8, damage: "4d10+6", prof: 4 },
  { cr: 12, ac: 17, hp: 243, attack: 8, damage: "4d12+6", prof: 4 },
  { cr: 13, ac: 18, hp: 258, attack: 8, damage: "5d10+6", prof: 5 },
  { cr: 14, ac: 18, hp: 273, attack: 8, damage: "5d10+7", prof: 5 },
  { cr: 15, ac: 18, hp: 288, attack: 8, damage: "5d12+7", prof: 5 },
  { cr: 16, ac: 18, hp: 303, attack: 9, damage: "6d10+7", prof: 5 },
  { cr: 17, ac: 19, hp: 318, attack: 10, damage: "6d10+8", prof: 6 },
  { cr: 18, ac: 19, hp: 333, attack: 10, damage: "6d12+8", prof: 6 },
  { cr: 19, ac: 19, hp: 348, attack: 10, damage: "6d12+9", prof: 6 },
  { cr: 20, ac: 19, hp: 363, attack: 10, damage: "6d12+10", prof: 6 },
];

const CR_ALIASES: Record<string, number> = {
  "1/8": 0.125,
  "1/4": 0.25,
  "1/2": 0.5,
};

export function parseChallengeRating(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 30) return value;
  if (typeof value !== "string") return null;
  const text = value.trim().toLowerCase();
  if (CR_ALIASES[text] !== undefined) return CR_ALIASES[text];
  const n = Number(text);
  if (!Number.isFinite(n) || n < 0 || n > 30) return null;
  return n;
}

function nearestCr(cr: number) {
  return CR_TABLE.reduce((best, row) => (Math.abs(row.cr - cr) < Math.abs(best.cr - cr) ? row : best));
}

function scoreForAttack(attack: number, prof: number): number {
  const mod = attack - prof;
  return Math.min(30, Math.max(1, 10 + mod * 2));
}

export function buildCustomStatBlock(crInput: unknown): { block: NpcStatBlock | null; issues: NpcDraftIssue[] } {
  const cr = parseChallengeRating(crInput);
  if (cr === null) return { block: null, issues: [{ message: "Custom stat blocks need a challenge rating from 0 to 30." }] };
  const row = nearestCr(cr);
  const attackScore = scoreForAttack(row.attack, row.prof);
  const abilities = {
    str: attackScore,
    dex: attackScore,
    con: 10,
    int: 10,
    wis: 10,
    cha: 10,
  };
  return {
    block: {
      source: "custom",
      cr: row.cr,
      ac: row.ac,
      hp: row.hp,
      speed: "30 ft.",
      abilities,
      actions: `Attack: +${row.attack} to hit. Hit: ${row.damage} damage. (DMG typical statistics for CR ${row.cr}.)`,
    origin: "homebrew",
    },
    issues:
      row.cr === cr
        ? []
        : [{ message: `CR ${cr} is not on the typical-statistics table; used CR ${row.cr} instead.` }],
  };
}

export function findSrdMonster(idOrName: string): SrdMonster | undefined {
  const key = idOrName.trim().toLowerCase();
  if (!key) return undefined;
  return SRD_MONSTERS.find((monster) => monster.id === key || monster.name.toLowerCase() === key);
}

export function monstersNearCr(cr: number, limit = 8): SrdMonster[] {
  return [...SRD_MONSTERS]
    .filter((monster) => monster.type === "humanoid" || Math.abs(monster.cr - cr) < 0.01)
    .sort((a, b) => Math.abs(a.cr - cr) - Math.abs(b.cr - cr) || a.name.localeCompare(b.name))
    .slice(0, limit);
}

function speedText(monster: SrdMonster): string {
  const parts = Object.entries(monster.speed)
    .filter((entry): entry is [string, number] => typeof entry[1] === "number")
    .map(([kind, feet]) => (kind === "walk" ? `${feet} ft.` : `${kind} ${feet} ft.`));
  return parts.join(", ") || "30 ft.";
}

export function statBlockFromMonster(monster: SrdMonster): NpcStatBlock {
  const abilities = Object.fromEntries(DND5E_ABILITIES.map((ability) => [ability, monster[ability]])) as Record<
    Dnd5eAbility,
    number
  >;
  const actions =
    monster.actions
      .slice(0, 4)
      .map((action) => {
        const hit = action.attackBonus !== undefined ? `+${action.attackBonus} to hit. ` : "";
        const dmg = action.damageDice ? `${action.damageDice} ${action.damageType ?? ""}`.trim() : "";
        return `${action.name}: ${hit}${dmg || action.desc}`.trim();
      })
      .join(" ")
      .slice(0, 2000) || "No listed actions.";
  return {
    source: "srd",
    monsterId: monster.id,
    monsterName: monster.name,
    cr: monster.cr,
    ac: monster.ac,
    hp: monster.hp,
    speed: speedText(monster),
    abilities,
    actions,
  };
}

export interface NpcStatRequest {
  mode: "none" | "srd" | "custom";
  /** SRD monster id or name. When omitted in srd mode, `monsterHint` from the model is tried. */
  monster?: string;
  cr?: unknown;
}

/** Attach a rules-backed stat block. Prose fields are passed through unchanged. */
export function withStatBlock(
  draft: NpcDraft,
  request: NpcStatRequest,
  monsterHint?: string,
): { draft: NpcDraft; issues: NpcDraftIssue[] } {
  if (request.mode === "none") return { draft: { ...draft, statBlock: null }, issues: [] };
  if (request.mode === "custom") {
    const built = buildCustomStatBlock(request.cr);
    return { draft: { ...draft, statBlock: built.block }, issues: built.issues };
  }
  const monster = findSrdMonster(request.monster || monsterHint || "");
  if (!monster) {
    return {
      draft: { ...draft, statBlock: null },
      issues: [{ message: "No SRD monster matched that name. Pick one from the bestiary or use a custom CR block." }],
    };
  }
  return { draft: { ...draft, statBlock: statBlockFromMonster(monster) }, issues: [] };
}

export function initiativeDex(block: NpcStatBlock | null): number {
  return block?.abilities.dex ?? 10;
}

export function formatCr(cr: number): string {
  if (Math.abs(cr - 0.125) < 0.001) return "1/8";
  if (Math.abs(cr - 0.25) < 0.001) return "1/4";
  if (Math.abs(cr - 0.5) < 0.001) return "1/2";
  return String(cr);
}

/** Dexterity modifier printed next to a block, for the initiative handoff. */
export function dexModifier(block: NpcStatBlock | null): number {
  return abilityModifier(initiativeDex(block));
}
