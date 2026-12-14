import { useEffect, useMemo, useRef, useState } from "react";
import {
  DIFFICULTIES_2014,
  DIFFICULTIES_2024,
  ENCOUNTER_SHAPES,
  ENCOUNTER_SOURCES,
  ENCOUNTER_TERRAINS,
  MONSTER_TYPES,
  SRD_MONSTERS,
  candidateFromStatBlock,
  characterIsActive,
  customMonsterToSrdShape,
  describeEncounter,
  difficultyLabel,
  encounterCombatantName,
  findMonster,
  formatEncounterXp,
  formatMonsterCR,
  generateRandomEncounter,
  partyXpBudget,
  rerollRandomEncounter,
  type Difficulty2014,
  type Difficulty2024,
  type EncounterCandidate,
  type EncounterRuleset,
  type EncounterShape,
  type EncounterSource,
  type EncounterTerrain,
  type GenerateEncounterInput,
  type GeneratedEncounter,
  type SavedEncounter,
  type SrdMonster,
} from "shared";
import * as charactersApi from "../api/characters";
import * as randomApi from "../api/randomEncounters";
import { useCustomContent } from "../hooks/useCustomContent";
import { modalDialog, modalOverlay } from "../styles";
import { MonsterStatblock } from "./MonsterStatblock";
import { LookUpInBooks, ViewInBookLink } from "./BookCitations";

const SOURCE_LABEL: Record<EncounterSource, string> = {
  srd: "SRD",
  pack: "Imported packs",
  custom: "Custom / Grimoire",
};

const SHAPE_LABEL: Record<EncounterShape, string> = {
  single: "Single boss",
  "boss-minions": "Boss + minions",
  horde: "Horde",
  mixed: "Mixed group",
};

function levelOf(sheetData: unknown): number | null {
  if (!sheetData || typeof sheetData !== "object" || Array.isArray(sheetData)) return null;
  const level = (sheetData as { level?: unknown }).level;
  if (typeof level !== "number" || !Number.isInteger(level) || level < 1 || level > 20) return null;
  return level;
}

function isDifficulty2014(value: string): value is Difficulty2014 {
  return (DIFFICULTIES_2014 as readonly string[]).includes(value);
}

function isDifficulty2024(value: string): value is Difficulty2024 {
  return (DIFFICULTIES_2024 as readonly string[]).includes(value);
}

export function RandomEncounterPanel({
  campaignId,
  onClose,
  onSent,
  onOpenMonster,
}: {
  campaignId: number | null;
  onClose: () => void;
  onSent: (encounter: Awaited<ReturnType<typeof randomApi.spawnMonsters>>) => void;
  onOpenMonster?: (monsterId: string) => void;
}) {
  const { monsters: customMonsters } = useCustomContent();
  const [packMonsters, setPackMonsters] = useState<EncounterCandidate[]>([]);
  const [packsReady, setPacksReady] = useState(false);
  const [levels, setLevels] = useState<number[]>([1]);
  const [ruleset, setRuleset] = useState<EncounterRuleset>("2014");
  const [difficulty, setDifficulty] = useState<string>("medium");
  const [terrain, setTerrain] = useState<EncounterTerrain | "">("");
  const [types, setTypes] = useState<string[]>([]);
  const [shape, setShape] = useState<EncounterShape>("mixed");
  const [maxMonsters, setMaxMonsters] = useState("");
  const [sources, setSources] = useState<EncounterSource[]>([...ENCOUNTER_SOURCES]);
  const [seed, setSeed] = useState(() => (Date.now() >>> 0) || 1);
  const [result, setResult] = useState<GeneratedEncounter | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"send" | "save" | null>(null);
  const [saveName, setSaveName] = useState("");
  const [saved, setSaved] = useState<SavedEncounter[]>([]);
  const resultRef = useRef<HTMLElement | null>(null);
  const [statblock, setStatblock] = useState<SrdMonster | null>(null);
  const [statblockId, setStatblockId] = useState<string | null>(null);
  const [statError, setStatError] = useState<string | null>(null);

  const catalog = useMemo(() => {
    const srd = SRD_MONSTERS.flatMap((monster) => {
      const candidate = candidateFromStatBlock("srd", monster.id, monster.name, monster);
      return candidate ? [candidate] : [];
    });
    const custom = customMonsters.flatMap((item) => {
      const candidate = candidateFromStatBlock("custom", `custom-${item.id}`, item.name, item.data);
      return candidate ? [candidate] : [];
    });
    return [...srd, ...custom, ...packMonsters];
  }, [customMonsters, packMonsters]);

  const typeOptions = useMemo(() => {
    const extra = catalog.map((monster) => monster.type.split("(")[0].trim().toLowerCase());
    return [...new Set([...MONSTER_TYPES.map((type) => type.toLowerCase()), ...extra])].filter(Boolean).sort();
  }, [catalog]);

  useEffect(() => {
    let cancelled = false;
    randomApi
      .listPackMonsters()
      .then((monsters) => {
        if (!cancelled) setPackMonsters(monsters);
      })
      .catch(() => {
        if (!cancelled) setPackMonsters([]);
      })
      .finally(() => {
        if (!cancelled) setPacksReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      if (statblock || statError) {
        setStatblock(null);
        setStatError(null);
        return;
      }
      onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, statblock, statError]);

  useEffect(() => {
    if (result) resultRef.current?.scrollIntoView({ block: "nearest" });
  }, [result]);

  useEffect(() => {
    if (campaignId == null) return;
    let cancelled = false;
    charactersApi
      .listCampaignCharacters(campaignId)
      .then((characters) => {
        if (cancelled) return;
        const party = characters
          .filter((character) => characterIsActive(character))
          .map((character) => levelOf(character.sheetData))
          .filter((level): level is number => level != null);
        if (party.length > 0) setLevels(party);
      })
      .catch(() => {});
    randomApi
      .listSavedEncounters(campaignId)
      .then((rows) => {
        if (!cancelled) setSaved(rows);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [campaignId]);

  const budget = partyXpBudget(
    levels,
    ruleset,
    ruleset === "2014" ? (isDifficulty2014(difficulty) ? difficulty : "medium") : isDifficulty2024(difficulty) ? difficulty : "moderate",
  );

  function buildInput(nextSeed: number): GenerateEncounterInput | null {
    if (sources.length === 0) return null;
    const partyLevels = levels.map((level) => Math.floor(level)).filter((level) => level >= 1 && level <= 20);
    if (partyLevels.length === 0) return null;
    const cap = maxMonsters.trim() === "" ? null : Math.floor(Number(maxMonsters));
    const common = {
      partyLevels,
      terrain: terrain === "" ? null : terrain,
      types,
      shape,
      maxMonsters: cap != null && cap >= 1 ? cap : null,
      sources,
      seed: nextSeed,
      catalog,
    };
    if (ruleset === "2014") {
      return { ...common, ruleset, difficulty: isDifficulty2014(difficulty) ? difficulty : "medium" };
    }
    return { ...common, ruleset, difficulty: isDifficulty2024(difficulty) ? difficulty : "moderate" };
  }

  function generate() {
    setError(null);
    if (sources.length === 0) {
      setError("Pick at least one monster source.");
      return;
    }
    const input = buildInput(seed);
    if (!input) {
      setError("Add at least one character level between 1 and 20.");
      return;
    }
    const next = generateRandomEncounter(input);
    setResult(next);
    setSaveName(describeEncounter(next.slots));
  }

  function rerollAll() {
    const nextSeed = (seed + 1) >>> 0;
    setSeed(nextSeed);
    const input = buildInput(nextSeed);
    if (!input) return;
    const next = generateRandomEncounter(input);
    setResult(next);
    setSaveName(describeEncounter(next.slots));
  }

  function rerollUnlocked() {
    if (!result) return;
    const nextSeed = (seed + 1) >>> 0;
    setSeed(nextSeed);
    const input = buildInput(nextSeed);
    if (!input) return;
    setResult(rerollRandomEncounter(result, input, { kind: "unlocked" }));
  }

  function rerollSlot(index: number) {
    if (!result) return;
    const nextSeed = (seed + 1) >>> 0;
    setSeed(nextSeed);
    const input = buildInput(nextSeed);
    if (!input) return;
    setResult(rerollRandomEncounter(result, input, { kind: "slot", index }));
  }

  function toggleLock(index: number) {
    setResult((current) =>
      current && {
        ...current,
        slots: current.slots.map((slot) => (slot.index === index ? { ...slot, locked: !slot.locked } : slot)),
      },
    );
  }

  function toggleType(type: string) {
    setTypes((current) => (current.includes(type) ? current.filter((item) => item !== type) : [...current, type]));
  }

  function toggleSource(source: EncounterSource) {
    setSources((current) => (current.includes(source) ? current.filter((item) => item !== source) : [...current, source]));
  }

  function changeRuleset(next: EncounterRuleset) {
    setRuleset(next);
    setDifficulty(next === "2014" ? "medium" : "moderate");
  }

  function loadSaved(row: SavedEncounter) {
    const encounter = row.encounter as GeneratedEncounter;
    setResult(encounter);
    setSeed(encounter.seed >>> 0);
    setLevels(encounter.partyLevels);
    setRuleset(encounter.ruleset);
    setDifficulty(encounter.difficulty);
    setTerrain(encounter.terrain ?? "");
    setShape(encounter.shape);
    setTypes(encounter.types);
    setSources(encounter.sources.length > 0 ? encounter.sources : [...ENCOUNTER_SOURCES]);
    setMaxMonsters(encounter.maxMonsters == null ? "" : String(encounter.maxMonsters));
    setSaveName(row.name);
    setError(null);
  }

  async function openStatblock(slot: GeneratedEncounter["slots"][number]) {
    setStatError(null);
    setStatblockId(slot.monsterId);
    if (slot.source === "srd") {
      const monster = findMonster(slot.monsterId);
      setStatblock(monster ?? null);
      if (!monster) setStatError("That monster isn't in the SRD bestiary.");
      return;
    }
    if (slot.source === "custom") {
      const item = customMonsters.find((monster) => `custom-${monster.id}` === slot.monsterId);
      setStatblock(item ? customMonsterToSrdShape(item) : null);
      if (!item) setStatError("That custom monster is no longer available.");
      return;
    }
    try {
      setStatblock(await randomApi.getPackMonster(slot.monsterId));
    } catch (err) {
      setStatblock(null);
      setStatError(err instanceof Error ? err.message : "Couldn't load that stat block.");
    }
  }

  async function sendToTracker() {
    if (!result || result.slots.length === 0) return;
    setBusy("send");
    setError(null);
    try {
      const encounter = await randomApi.spawnMonsters(campaignId, {
        name: describeEncounter(result.slots) || "Random encounter",
        monsters: result.slots.map((slot, index) => ({
          name: encounterCombatantName(result.slots, index),
          hp: slot.hp,
          dex: slot.dex,
        })),
      });
      onSent(encounter);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't send the encounter.");
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    if (!result || result.slots.length === 0 || campaignId == null) return;
    setBusy("save");
    setError(null);
    try {
      const created = await randomApi.saveEncounter(campaignId, saveName.trim() || describeEncounter(result.slots), result);
      setSaved((current) => [created, ...current.filter((row) => row.id !== created.id)]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save the encounter.");
    } finally {
      setBusy(null);
    }
  }

  async function removeSaved(id: number) {
    if (campaignId == null) return;
    try {
      await randomApi.deleteSavedEncounter(campaignId, id);
      setSaved((current) => current.filter((row) => row.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't delete that encounter.");
    }
  }

  const difficulties = ruleset === "2014" ? DIFFICULTIES_2014 : DIFFICULTIES_2024;
  const anyLocked = result?.slots.some((slot) => slot.locked) ?? false;

  return (
    <div style={modalOverlay} role="presentation" onClick={onClose}>
      <div
        className="encounter-dialog"
        style={{ ...modalDialog, width: "min(760px, 94vw)" }}
        role="dialog"
        aria-labelledby="random-encounter-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div style={{ display: "flex", justifyContent: "space-between", gap: "0.75rem", alignItems: "baseline" }}>
          <h2 id="random-encounter-title" style={{ margin: 0 }}>Random encounter</h2>
          <button type="button" onClick={onClose}>Close</button>
        </div>
        <p className="lede">
          Builds a fight from the party’s XP budget. 2014 applies the monster-count multiplier; 2024 spends the budget directly.
        </p>

        {error && <p style={{ color: "var(--danger)" }}>{error}</p>}

        <div className="encounter-form">
          <fieldset className="encounter-party">
            <legend>Party</legend>
            {levels.map((level, index) => (
              <label key={index}>
                <span className="sr-only">Character {index + 1} level</span>
                <input
                  type="number"
                  min={1}
                  max={20}
                  aria-label={`Character ${index + 1} level`}
                  value={level}
                  onChange={(event) => {
                    const next = Math.floor(Number(event.target.value));
                    setLevels((current) => current.map((value, i) => (i === index ? (Number.isFinite(next) ? next : value) : value)));
                  }}
                />
                {levels.length > 1 && (
                  <button type="button" onClick={() => setLevels((current) => current.filter((_, i) => i !== index))}>
                    Remove
                  </button>
                )}
              </label>
            ))}
            <button type="button" onClick={() => setLevels((current) => [...current, current[current.length - 1] ?? 1])}>
              Add character
            </button>
          </fieldset>

          <label>
            Rules
            <select value={ruleset} onChange={(event) => changeRuleset(event.target.value as EncounterRuleset)}>
              <option value="2014">2014 (Easy–Deadly)</option>
              <option value="2024">2024 (Low–High)</option>
            </select>
          </label>

          <label>
            Difficulty
            <select value={difficulty} onChange={(event) => setDifficulty(event.target.value)}>
              {difficulties.map((option) => (
                <option key={option} value={option}>
                  {difficultyLabel(option)}
                </option>
              ))}
            </select>
          </label>

          <label>
            Terrain
            <select value={terrain} onChange={(event) => setTerrain(event.target.value as EncounterTerrain | "")}>
              <option value="">Any</option>
              {ENCOUNTER_TERRAINS.map((option) => (
                <option key={option} value={option}>
                  {difficultyLabel(option)}
                </option>
              ))}
            </select>
          </label>

          <label>
            Shape
            <select value={shape} onChange={(event) => setShape(event.target.value as EncounterShape)}>
              {ENCOUNTER_SHAPES.map((option) => (
                <option key={option} value={option}>
                  {SHAPE_LABEL[option]}
                </option>
              ))}
            </select>
          </label>

          <label>
            Max monsters
            <input
              type="number"
              min={1}
              max={30}
              placeholder="No cap"
              value={maxMonsters}
              onChange={(event) => setMaxMonsters(event.target.value)}
            />
          </label>
        </div>

        <p style={{ margin: "0.5rem 0" }}>
          XP budget: <strong>{formatEncounterXp(budget)}</strong>
          {!packsReady && " · loading imported packs…"}
        </p>

        <fieldset>
          <legend>Sources</legend>
          <div className="encounter-checks">
            {ENCOUNTER_SOURCES.map((source) => (
              <label key={source}>
                <input
                  type="checkbox"
                  checked={sources.includes(source)}
                  onChange={() => toggleSource(source)}
                />
                {SOURCE_LABEL[source]}
              </label>
            ))}
          </div>
        </fieldset>

        <details>
          <summary>Creature types {types.length === 0 ? "(any)" : `(${types.length})`}</summary>
          <div className="encounter-checks">
            {typeOptions.map((type) => (
              <label key={type}>
                <input type="checkbox" checked={types.includes(type)} onChange={() => toggleType(type)} />
                {type}
              </label>
            ))}
          </div>
          <p className="lede">Leave every type unchecked to allow all of them.</p>
        </details>

        <p>
          <button type="button" onClick={generate} disabled={!packsReady}>
            Generate
          </button>
        </p>

        {result && (
          <section ref={resultRef}>
            <h3 style={{ marginBottom: "0.25rem" }}>
              {difficultyLabel(result.achieved)} fight
            </h3>
            <p>
              Asked for {difficultyLabel(result.difficulty)} ({formatEncounterXp(result.budget)} XP).
              This fight is <strong>{formatEncounterXp(result.adjustedXp)}</strong> adjusted XP
              {result.ruleset === "2014"
                ? ` (${formatEncounterXp(result.rawXp)} raw × ${result.multiplier})`
                : ` (${formatEncounterXp(result.rawXp)} XP, no multiplier)`}
              .
            </p>
            {result.warnings.map((warning) => (
              <p key={warning} className="lede">{warning}</p>
            ))}
            {result.slots.length === 0 ? (
              <p>No creatures matched.</p>
            ) : (
              <ul className="encounter-slots">
                {result.slots.map((slot, index) => (
                  <li key={`${slot.index}-${slot.monsterId}`} className="encounter-slot">
                    <label>
                      <input
                        type="checkbox"
                        checked={slot.locked}
                        onChange={() => toggleLock(slot.index)}
                        aria-label={`Lock ${slot.name}`}
                      />
                      Lock
                    </label>
                    <div>
                      <button type="button" className="linkish" onClick={() => openStatblock(slot)}>
                        {encounterCombatantName(result.slots, index)}
                      </button>
                      <LookUpInBooks query={slot.name} />
                      <ViewInBookLink
                        source={
                          slot.source === "custom"
                            ? customMonsters.find((monster) => `custom-${monster.id}` === slot.monsterId)?.bookSource
                            : null
                        }
                      />
                      <small>
                        {" "}
                        CR {formatMonsterCR(slot.cr)} · HP {slot.hp} · AC {slot.ac} · {slot.xp} XP · {SOURCE_LABEL[slot.source]}
                      </small>
                    </div>
                    <button type="button" onClick={() => rerollSlot(slot.index)} disabled={slot.locked}>
                      Re-roll
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <p className="lede">Send rolls each monster’s initiative and adds it to the active encounter, starting one if none is running.</p>
            <div className="encounter-actions">
              <button type="button" onClick={rerollAll}>Re-roll encounter</button>
              {anyLocked && (
                <button type="button" onClick={rerollUnlocked}>Re-roll unlocked</button>
              )}
              <button type="button" onClick={sendToTracker} disabled={result.slots.length === 0 || busy !== null}>
                {busy === "send" ? "Sending…" : "Send to initiative"}
              </button>
            </div>

            {campaignId != null && result.slots.length > 0 && (
              <form
                className="encounter-actions"
                onSubmit={(event) => {
                  event.preventDefault();
                  void save();
                }}
              >
                <input
                  aria-label="Saved encounter name"
                  value={saveName}
                  onChange={(event) => setSaveName(event.target.value)}
                  maxLength={100}
                />
                <button type="submit" disabled={busy !== null}>
                  {busy === "save" ? "Saving…" : "Save to campaign"}
                </button>
              </form>
            )}
          </section>
        )}

        {campaignId != null && (
          <section>
            <h3>Saved encounters</h3>
            {saved.length === 0 ? (
              <p className="lede">None yet.</p>
            ) : (
              <ul className="encounter-slots">
                {saved.map((row) => (
                  <li key={row.id} className="encounter-slot">
                    <div>
                      <strong>{row.name}</strong>
                      <small>
                        {" "}
                        {difficultyLabel(row.encounter.achieved)} · {row.encounter.slots.length} monsters
                      </small>
                    </div>
                    <button type="button" onClick={() => loadSaved(row)}>Load</button>
                    <button type="button" onClick={() => removeSaved(row.id)}>Delete</button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>

      {(statblock || statError) && (
        <div style={{ ...modalOverlay, zIndex: 1100 }} role="presentation" onClick={() => { setStatblock(null); setStatError(null); }}>
          <div
            style={{ ...modalDialog, width: "min(640px, 94vw)" }}
            role="dialog"
            aria-label="Stat block"
            onClick={(event) => event.stopPropagation()}
          >
            <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem" }}>
              <button type="button" onClick={() => { setStatblock(null); setStatError(null); }}>Close</button>
              {statblock && statblockId && !statblockId.startsWith("pack:") && onOpenMonster && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenMonster(statblock.id);
                    onClose();
                  }}
                >
                  Open in bestiary
                </button>
              )}
            </div>
            {statError && <p style={{ color: "var(--danger)" }}>{statError}</p>}
            {statblock && (
              <MonsterStatblock
                monster={statblock}
                bookSource={customMonsters.find((monster) => `custom-${monster.id}` === statblock.id)?.bookSource}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
