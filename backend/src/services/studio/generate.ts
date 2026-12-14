import { desc, eq } from "drizzle-orm";
import {
  applySection,
  auditCharacter,
  buildImagePrompt,
  characterConceptSchema,
  characterProposalSchema,
  clampImageSide,
  describeForImage,
  maxPreparableSpellLevel,
  npcDraftSchema,
  proposalJsonShape,
  studioCatalogText,
  withStatBlock,
  buildStudioCatalog,
  type ContentPolicy,
  type StudioCatalog,
  type CharacterAudit,
  type CharacterConcept,
  type CharacterProposal,
  type NpcDraft,
  type StudioSection,
  STUDIO_SECTIONS,
} from "shared";
import { db } from "../../db/client.js";
import { studioGenerations, studioImages } from "../../db/schema.js";
import { completeChat, streamChat, LlmError, type LlmEndpoint } from "../llm/client.js";
import { getAiSecrets } from "../settings.service.js";
import { listVisibleCustomContent } from "../customContent.service.js";
import { extractJson } from "./json.js";

export function llmEndpoint(): LlmEndpoint | null {
  const saved = getAiSecrets();
  if (!saved.llmUrl.trim() || !saved.llmModel.trim()) return null;
  return {
    baseUrl: saved.llmUrl,
    model: saved.llmModel,
    apiKey: saved.llmApiKey,
    basicUser: saved.llmBasicUser,
    basicPassword: saved.llmBasicPassword,
  };
}

export async function completeJson(
  endpoint: LlmEndpoint,
  messages: { role: string; content: string }[],
  signal?: AbortSignal,
): Promise<unknown> {
  const first = await completeChat(endpoint, messages, {
    json: true,
    temperature: 0.7,
    maxTokens: 4000,
    timeoutMs: 180_000,
    signal,
  });
  const text = first.content.trim() ? first.content : first.reasoning;
  try {
    return extractJson(text);
  } catch (err) {
    const reason = err instanceof Error ? err.message : "invalid JSON";
    const repaired = await completeChat(
      endpoint,
      [
        ...messages,
        { role: "assistant", content: text.slice(0, 6000) },
        { role: "user", content: `That was not valid JSON (${reason}). Return only the corrected JSON, with no markdown.` },
      ],
      { json: true, temperature: 0.2, maxTokens: 4000, timeoutMs: 180_000, signal },
    );
    return extractJson(repaired.content.trim() ? repaired.content : repaired.reasoning);
  }
}

export function catalogFor(userId: number, policy: ContentPolicy): StudioCatalog {
  return buildStudioCatalog(
    listVisibleCustomContent(userId).filter((item) => item.system === "dnd5e"),
    policy,
  );
}

function characterMessages(concept: CharacterConcept, catalog: StudioCatalog) {
  const spellLevel = maxPreparableSpellLevel("wizard", concept.level);
  return [
    {
      role: "system",
      content:
        "You build D&D 5e characters. Reply with one JSON object and nothing else. " +
        "Ability scores are BEFORE racial bonuses. Follow the stat method exactly. " +
        "Do not invent spell slots; the server computes them. " +
        "Use listed custom species, backgrounds, subclasses, spells, and items when they fit. " +
        "If you need something that is not listed, put a homebrew entry in homebrew[] with real data fields. Do not invent bonuses outside that data.\n" +
        `Shape: ${proposalJsonShape()}\n` +
        studioCatalogText(Math.max(1, spellLevel), catalog),
    },
    {
      role: "user",
      content: [
        `Concept: ${concept.concept}`,
        `Level: ${concept.level}`,
        `Stat method: ${concept.statMethod}`,
        `Class preference: ${concept.classPreference || "none"}`,
        `Species preference: ${concept.racePreference || "none"}`,
        `Party role: ${concept.partyRole || "none"}`,
      ].join("\n"),
    },
  ];
}

function fewerErrors(a: CharacterAudit, b: CharacterAudit): CharacterAudit {
  const count = (audit: CharacterAudit) => audit.issues.filter((item) => item.severity === "error").length;
  if (a.legal) return a;
  if (b.legal) return b;
  return count(b) < count(a) ? b : a;
}

async function repairAudit(endpoint: LlmEndpoint, concept: CharacterConcept, audit: CharacterAudit, catalog: StudioCatalog, signal?: AbortSignal) {
  if (audit.legal || !audit.proposal) return audit;
  const errors = audit.issues.filter((item) => item.severity === "error").map((item) => item.message);
  if (errors.length === 0) return audit;
  try {
    const raw = await completeJson(
      endpoint,
      [
        ...characterMessages(concept, catalog),
        { role: "assistant", content: JSON.stringify(audit.proposal) },
        { role: "user", content: `These rules checks failed:\n- ${errors.join("\n- ")}\nReturn the full corrected JSON object.` },
      ],
      signal,
    );
    return fewerErrors(
      audit,
      auditCharacter(
        { ...(raw as object), statMethod: concept.statMethod, level: concept.level, concept: concept.concept, partyRole: concept.partyRole ?? "", contentPolicy: catalog.policy },
        catalog,
      ),
    );
  } catch {
    return audit;
  }
}

export async function proposeCharacter(
  input: unknown,
  opts: { signal?: AbortSignal; onToken?: (token: string) => void; userId?: number } = {},
): Promise<CharacterAudit> {
  const concept = characterConceptSchema.parse(input);
  const endpoint = llmEndpoint();
  if (!endpoint) throw new LlmError("The language model is not configured.", 503);
  const catalog = catalogFor(opts.userId ?? 0, concept.contentPolicy ?? "srd-and-homebrew");
  const messages = characterMessages(concept, catalog);
  let text = "";
  for await (const token of streamChat(endpoint, messages, { temperature: 0.7, maxTokens: 4000, timeoutMs: 180_000, signal: opts.signal })) {
    text += token;
    opts.onToken?.(token);
  }
  let raw: unknown;
  try {
    raw = extractJson(text);
  } catch {
    raw = await completeJson(
      endpoint,
      [...messages, { role: "assistant", content: text.slice(0, 6000) }, { role: "user", content: "Return only the JSON object." }],
      opts.signal,
    );
  }
  const stamped =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? { ...raw, statMethod: concept.statMethod, level: concept.level, concept: concept.concept, partyRole: concept.partyRole ?? "", contentPolicy: catalog.policy }
      : raw;
  const audit = await repairAudit(endpoint, concept, auditCharacter(stamped, catalog), catalog, opts.signal);
  remember(opts.userId, "character", concept.concept, { legal: audit.legal, name: audit.proposal?.name ?? "", issues: audit.issues });
  return audit;
}

function remember(userId: number | undefined, kind: "character" | "npc" | "image", prompt: string, result: unknown) {
  if (!userId) return;
  db.insert(studioGenerations)
    .values({ userId, kind, prompt: prompt.slice(0, 2000), resultJson: JSON.stringify(result).slice(0, 20000), status: "complete" })
    .run();
}

export async function reviewCharacter(input: unknown, userId = 0): Promise<CharacterAudit> {
  const parsed = characterProposalSchema.safeParse(input);
  const policy = parsed.success ? parsed.data.contentPolicy : "srd-and-homebrew";
  const catalog = catalogFor(userId, policy);
  if (!parsed.success) return auditCharacter(input, catalog);
  return auditCharacter(parsed.data, catalog);
}

export async function rerollSection(
  input: { proposal: unknown; section: StudioSection; concept?: string; userId?: number },
  signal?: AbortSignal,
): Promise<CharacterAudit> {
  const endpoint = llmEndpoint();
  if (!endpoint) throw new LlmError("The language model is not configured.", 503);
  if (!STUDIO_SECTIONS.includes(input.section)) throw new LlmError("Unknown section.", 400);
  const current = characterProposalSchema.parse(input.proposal);
  const catalog = catalogFor(input.userId ?? 0, current.contentPolicy);
  const raw = await completeJson(
    endpoint,
    [
      {
        role: "system",
        content: `Rewrite only the ${input.section} section of this D&D 5e character. Return one JSON object with the fields for that section. ${studioCatalogText(maxPreparableSpellLevel("wizard", current.level), catalog)}`,
      },
      { role: "user", content: `Concept: ${input.concept || current.concept}\nCurrent:\n${JSON.stringify(current)}` },
    ],
    signal,
  );
  return auditCharacter(applySection(current, input.section, raw), catalog);
}

export async function proposeNpcs(
  input: { prompt: string; count?: number; statMode?: "none" | "srd" | "custom"; cr?: unknown; monster?: string; userId?: number; contentPolicy?: ContentPolicy },
  signal?: AbortSignal,
): Promise<{ drafts: NpcDraft[]; issues: string[] }> {
  const endpoint = llmEndpoint();
  if (!endpoint) throw new LlmError("The language model is not configured.", 503);
  const count = Math.min(8, Math.max(1, input.count ?? 1));
  const catalog = catalogFor(input.userId ?? 0, input.contentPolicy ?? "srd-and-homebrew");
  const monsterMenu = catalog.monsters.slice(0, 30).map((entry) => entry.summary).join("; ");
  const raw = await completeJson(
    endpoint,
    [
      {
        role: "system",
        content:
          "You write tabletop NPCs. Return JSON {\"npcs\":[...]} with this many entries: " +
          `${count}. Each entry has string fields name, role, appearance, personality, voice, motivation, secret, hooks, monsterHint. ` +
          "voice includes mannerisms. hooks are how the party meets them. monsterHint should be a listed monster or species when one fits, including homebrew. Do not invent armor class or hit points.\n" +
          (monsterMenu ? `Available monsters and templates: ${monsterMenu}` : ""),
      },
      { role: "user", content: input.prompt },
    ],
    signal,
  );
  const rows = Array.isArray(raw) ? raw : raw && typeof raw === "object" && Array.isArray((raw as { npcs?: unknown }).npcs) ? (raw as { npcs: unknown[] }).npcs : [];
  const drafts: NpcDraft[] = [];
  const issues: string[] = [];
  for (const row of rows.slice(0, count)) {
    const parsed = npcDraftSchema.safeParse(row);
    if (!parsed.success) {
      issues.push("One NPC was dropped because its fields were not usable.");
      continue;
    }
    const hint = row && typeof row === "object" && typeof (row as { monsterHint?: unknown }).monsterHint === "string" ? (row as { monsterHint: string }).monsterHint : "";
    const named = catalog.monsters.find((entry) => entry.name.toLowerCase() === (input.monster || hint).trim().toLowerCase());
    const attached = named?.origin === "custom"
      ? {
          draft: {
            ...parsed.data,
            statBlock: {
              source: "srd" as const,
              monsterId: `custom-${named.contentId ?? named.name}`,
              monsterName: named.name,
              cr: named.data.cr,
              ac: named.data.ac,
              hp: named.data.hp,
              speed: "30 ft.",
              abilities: { str: named.data.str, dex: named.data.dex, con: named.data.con, int: named.data.int, wis: named.data.wis, cha: named.data.cha },
              actions: named.summary,
              origin: "custom" as const,
              bookSource: named.bookSource ?? null,
            },
          },
          issues: [] as { message: string }[],
        }
      : withStatBlock(parsed.data, { mode: input.statMode ?? "none", cr: input.cr, monster: input.monster }, hint);
    drafts.push(attached.draft);
    issues.push(...attached.issues.map((item) => `${attached.draft.name}: ${item.message}`));
  }
  return { drafts, issues };
}

export function imageRequestFromDescription(input: { subject: string; styleId?: string; extra?: string; negative?: string; width?: number; height?: number }) {
  const prompt = buildImagePrompt({ subject: input.subject, styleId: input.styleId, extra: input.extra, negative: input.negative });
  return {
    ...prompt,
    width: clampImageSide(input.width ?? (prompt.styleId === "token" ? 768 : 896), 896),
    height: clampImageSide(input.height ?? (prompt.styleId === "token" ? 768 : 1152), 1152),
  };
}

export function subjectFromProposal(proposal: CharacterProposal): string {
  const homebrew = proposal.homebrew.map((draft) => draft.summary || draft.name).filter(Boolean).join(", ");
  return [describeForImage({
    name: proposal.name,
    race: [proposal.race, proposal.subrace].filter(Boolean).join(" "),
    className: proposal.classes.map((entry) => entry.name).join(" "),
    appearance: proposal.appearance,
    personality: proposal.personalityTraits,
    role: proposal.partyRole,
  }), homebrew].filter(Boolean).join(", ");
}

export function listHistory(userId: number) {
  return db.select().from(studioGenerations).where(eq(studioGenerations.userId, userId)).orderBy(desc(studioGenerations.id)).limit(40).all();
}

export function listImages(userId: number) {
  return db.select().from(studioImages).where(eq(studioImages.userId, userId)).orderBy(desc(studioImages.id)).limit(40).all();
}

export { LlmError };
