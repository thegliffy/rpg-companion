import type { NpcStatBlock } from "./systems/studio-npc.js";

export type GlobalRole = "player" | "dm" | "admin";

// Selectable themes (#153). "default" is the app's original appearance and has no override block --
// it's the :root definition in index.css. Stored on the user (#154); null/absent means default.
export const THEME_IDS = ["default", "ledger", "vellum", "graph", "console", "contrast", "folio"] as const;
export type ThemeId = (typeof THEME_IDS)[number];

export const THEME_LABELS: Record<ThemeId, string> = {
  default: "Grimoire",
  ledger: "Ledger",
  vellum: "Vellum",
  graph: "Graph",
  console: "Console",
  contrast: "High contrast",
  folio: "Folio",
};

export const THEME_DESCRIPTIONS: Record<ThemeId, string> = {
  default: "Candlelit ink, antique gold, and a carved display face.",
  ledger: "Ruled off-white paper, oxblood and ink blue.",
  vellum: "Aged warm parchment, umber and moss.",
  graph: "Blueprint white on a drafting grid.",
  console: "Dark slate and phosphor, monospaced.",
  contrast: "Maximum legibility, heavy borders.",
  folio: "Warm parchment palette with elevated card layout.",
};

// Dice models (#162) -- the dice-set palette the roll modal paints its polygons with. Same shape
// as themes: "default" keeps the app's token-driven look and has no override block; every other
// model is a pure token block in dice.css. Stored on the user via /api/auth/preferences;
// null/absent means default.
export const DICE_MODEL_IDS = ["default", "casino", "bone", "bloodstone", "arcane", "jade", "brass"] as const;
export type DiceModelId = (typeof DICE_MODEL_IDS)[number];

export const DICE_MODEL_LABELS: Record<DiceModelId, string> = {
  default: "Default",
  casino: "Casino",
  bone: "Bone",
  bloodstone: "Bloodstone",
  arcane: "Arcane",
  jade: "Jade",
  brass: "Brass",
};

export const DICE_MODEL_DESCRIPTIONS: Record<DiceModelId, string> = {
  default: "Follow the current theme.",
  casino: "Ivory faces, jet pips.",
  bone: "Bone with oxblood engraving.",
  bloodstone: "Deep crimson, bone pips.",
  arcane: "Midnight violet with glow pips.",
  jade: "Imperial green with pale pips.",
  brass: "Forged metal, hot gold pips.",
};

// Swatch colours for the picker, duplicated deliberately -- the picker must render every model's
// look while a different one is applied, so it cannot read the live --dice-* tokens.
export const DICE_MODEL_SWATCHES: Record<DiceModelId, { face: string; pip: string; edge: string }> = {
  default: { face: "#1a2230", pip: "#e8e2d4", edge: "#8b8375" },
  casino: { face: "#f2efe6", pip: "#1c1a17", edge: "#b8b3a4" },
  bone: { face: "#e8e0cc", pip: "#6d3719", edge: "#c9bfa4" },
  bloodstone: { face: "#7a2430", pip: "#f0e6d2", edge: "#a85462" },
  arcane: { face: "#2e2450", pip: "#c9b6ff", edge: "#5747a0" },
  jade: { face: "#1f4d3a", pip: "#d6f0df", edge: "#3f7a5f" },
  brass: { face: "#6b5320", pip: "#f5e3ae", edge: "#9c7c38" },
};

export interface PublicUser {
  id: number;
  username: string;
  role: GlobalRole;
  createdAt: string;
  // Null for users who've never chosen one -- the picker and ThemeProvider both read that as
  // "default" rather than backfilling every existing row.
  theme: ThemeId | null;
  // Selected dice model (#162), same null-means-default rule.
  diceModel: DiceModelId | null;
}

export type CustomContentType = "race" | "class" | "background" | "subrace" | "subclass" | "feat" | "spell" | "item" | "monster" | "deity" | "language";
export type CustomContentStatus = "pending" | "approved";
export type CustomContentSystem = "generic" | "dnd5e" | "pf2e";

export interface CustomContent {
  id: number;
  type: CustomContentType;
  system: CustomContentSystem;
  createdByUserId: number;
  createdByUsername: string;
  name: string;
  data: unknown;
  /** Generated art filename (same storage dir as character portraits); null/absent when none. */
  imageFilename?: string | null;
  /** Book page this entry was imported from, when it came out of the owner's library. */
  bookSource?: import("./systems/book-source.js").BookSource | null;
  status: CustomContentStatus;
  approvedByUserId: number | null;
  approvedAt: string | null;
  createdAt: string;
}

export type CampaignRole = "dm" | "player";

export interface CampaignSummary {
  id: number;
  name: string;
  description: string | null;
  role: CampaignRole;
  /** When true, campaign dice rolls get an AI-generated one-line narration. */
  flavorRolls: boolean;
  createdAt: string;
}

export interface CampaignMember {
  userId: number;
  username: string;
  role: CampaignRole;
  joinedAt: string;
}

// DM's NPC roster. Prose fields are LLM-fillable but hand-editable; `imageFilename` is the
// generated portrait (same storage as character portraits).
export interface Npc {
  id: number;
  campaignId: number;
  name: string;
  role: string;
  appearance: string;
  personality: string;
  motivation: string;
  secret: string;
  voice: string;
  hooks: string;
  notes: string;
  statBlock: NpcStatBlock | null;
  imageFilename: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CampaignDetail extends CampaignSummary {
  inviteCode: string | null;
  members: CampaignMember[];
  ownerUserId: number;
}

export interface ShopItem {
  id: number;
  shopId: number;
  name: string;
  basePrice: number;
  quantity: number;
  createdAt: string;
}

export interface Shop {
  id: number;
  campaignId: number;
  isOpen: boolean;
  buyRatePercent: number;
  sellRatePercent: number;
  items: ShopItem[];
  createdAt: string;
  updatedAt: string;
}

export type SheetFieldType = "text" | "number" | "textarea";

export interface SheetField {
  id: string;
  label: string;
  type: SheetFieldType;
  value: string;
}

export interface Character {
  id: number;
  campaignId: number | null;
  campaignName: string | null;
  ownerUserId: number;
  ownerUsername: string;
  name: string;
  system: "generic" | "dnd5e" | "pf2e";
  hpCurrent: number | null;
  hpMax: number | null;
  notes: string | null;
  /** AI-generated or hand-written backstory prose; null when never set. */
  backstory: string | null;
  /** Per-system sheet payload; shape depends on `system` (SheetField[] for generic). */
  sheetData: unknown;
  createdAt: string;
  updatedAt: string;
}

// Admin-only listing shapes (#128) -- deliberately lean: CustomContent.data and Character.sheetData
// are whole content/sheet payloads (sheetData also carries the owner-only privateNotes field), so
// a site-wide admin list must not ship either. Single-item fetches (GET /:id) still return the
// full shape for editing; these are list-view summaries only.
export interface AdminContentSummary {
  id: number;
  type: CustomContentType;
  system: CustomContentSystem;
  createdByUserId: number;
  createdByUsername: string;
  name: string;
  status: CustomContentStatus;
  approvedByUserId: number | null;
  approvedAt: string | null;
  createdAt: string;
  bookSource?: import("./systems/book-source.js").BookSource | null;
}

// A candidate near-duplicate pair (dedup admin tool) -- flagged by name similarity and/or
// mechanically-identical data (contentDedupe.service.ts), both within the same type+system.
// Reuses AdminContentSummary per side rather than a new item shape.
export interface DuplicateContentPair {
  a: AdminContentSummary;
  b: AdminContentSummary;
  reason: string;
  nameSimilarity: number;
  mechanicallyIdentical: boolean;
}

export interface AdminCharacterSummary {
  id: number;
  name: string;
  ownerUserId: number;
  ownerUsername: string;
  campaignId: number | null;
  campaignName: string | null;
  system: "generic" | "dnd5e" | "pf2e";
  // Extracted server-side from sheetData without shipping the rest of it -- null when the system
  // doesn't model the concept (pf2e/generic have no status; a malformed/legacy sheet has neither).
  level: number | null;
  status: "active" | "dead" | "retired" | null;
  updatedAt: string;
}

// Dependant counts blocking a user delete (#135) -- returned on the 409 so the admin knows what
// to reassign or delete first, rather than guessing from an opaque FK constraint error.
export interface AdminUserDependants {
  characters: number;
  campaignsOwned: number;
  campaignMemberships: number;
  customContent: number;
  diceRolls: number;
  notes: number;
  // api_tokens.user_id is NOT NULL too (#146), so live tokens block a user delete exactly like the
  // six above -- counted here so the 409 breakdown stays complete rather than the delete failing
  // with an opaque FK constraint error.
  apiTokens: number;
}

// An API token as it can safely be listed (#146) -- deliberately no way to get the token itself
// back. Only the SHA-256 hash is stored, so `prefix` is all there is to identify one by after
// creation; the plaintext exists exactly once, in the POST /api/tokens response.
export interface ApiTokenSummary {
  id: number;
  name: string;
  prefix: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
}

/** The one and only time the plaintext token is ever returned. */
export interface CreatedApiToken {
  token: string;
  tokenInfo: ApiTokenSummary;
}

export interface Note {
  id: number;
  campaignId: number | null;
  authorUserId: number;
  authorUsername: string;
  title: string;
  contentMd: string;
  createdAt: string;
  updatedAt: string;
}

export interface NotesChangedPayload {
  noteId: number;
  action: "created" | "updated" | "deleted";
}

export interface Combatant {
  id: number;
  characterId: number | null;
  name: string;
  initiative: number;
  hpCurrent: number | null;
  hpMax: number | null;
  conditions: string[];
  sortOrder: number;
}

export interface EncounterSnapshot {
  id: number;
  campaignId: number | null;
  ownerUserId: number | null;
  name: string;
  isActive: boolean;
  round: number;
  currentTurnIndex: number;
  combatants: Combatant[];
}

// Structured per-die roll data (#136) -- built server-side by zipping the parsed notation's die
// sizes (Parser.parse, which the rolled-result JSON doesn't carry) with the rolled values
// (DiceRoll#toJSON, which the parsed notation doesn't carry). Additive alongside `breakdown`
// below, not a replacement -- the text stays the source of truth for the dice log, the socket
// payload, and any future non-visual surface.
export interface RollDetailDie {
  value: number;
  // false for a die a modifier discarded (e.g. the dropped die in 4d6kh3) -- rendered
  // struck-through rather than hidden, since seeing what got dropped is the point.
  kept: boolean;
}

export interface RollDetailDiceTerm {
  kind: "dice";
  sides: number;
  dice: RollDetailDie[];
  subtotal: number;
}

export interface RollDetailConstantTerm {
  kind: "constant";
  value: number;
}

export interface RollDetailOperatorTerm {
  kind: "operator";
  op: "+" | "-";
}

export type RollDetailTerm = RollDetailDiceTerm | RollDetailConstantTerm | RollDetailOperatorTerm;

export interface RollDetail {
  terms: RollDetailTerm[];
  total: number;
}

export interface DiceRoll {
  id: number;
  campaignId: number | null;
  userId: number;
  username: string;
  formula: string;
  label: string | null;
  total: number;
  breakdown: string;
  // Null for rolls made before #136 (or anything the zip couldn't confidently structure) -- the
  // renderer falls back to `breakdown` text in that case rather than faking an empty roll.
  detail: RollDetail | null;
  /** Optional one-line AI narration (campaigns with flavor rolls on); null when none. */
  flavor: string | null;
  createdAt: string;
}
