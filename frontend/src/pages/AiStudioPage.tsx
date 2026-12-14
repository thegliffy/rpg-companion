import { useEffect, useRef, useState } from "react";
import { IMAGE_STYLES, type CharacterAudit, type CharacterProposal, type NpcDraft } from "shared";
import * as studioApi from "../api/studio";
import { downloadCircularToken } from "../studio/tokenCrop";
import { ViewInBookLink } from "../components/BookCitations";

type Tab = "characters" | "npcs" | "images" | "history";

export function AiStudioPage({
  tab,
  onTab,
  onOpenCharacter,
  onOpenGallery,
}: {
  tab: Tab;
  onTab: (tab: Tab) => void;
  onOpenCharacter: (id: number) => void;
  onOpenGallery: () => void;
}) {
  const [status, setStatus] = useState<studioApi.StudioStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    studioApi.getStudioStatus().then(setStatus).catch((err) => setError(err.message));
  }, []);

  return (
    <section className="page-shell studio">
      <header className="studio__hero">
        <p className="studio__kicker">Local models</p>
        <h1>AI Studio</h1>
        <p>Draft a rules-checked 5e character, a table of NPCs, or a portrait. Nothing is saved until you say so.</p>
      </header>
      {status && (
        <p className="studio__status">
          {status.llm ? "Language model ready." : "Language model is not configured — set it in Admin."}{" "}
          {status.comfy ? "ComfyUI ready." : "ComfyUI is not configured — portraits stay off until it is."}
        </p>
      )}
      {error && <p className="studio__error">{error}</p>}
      <div className="studio__tabs" role="tablist">
        {(
          [
            ["characters", "Characters"],
            ["npcs", "NPCs"],
            ["images", "Images"],
            ["history", "History"],
          ] as const
        ).map(([name, label]) => (
          <button key={name} type="button" role="tab" aria-selected={tab === name} className={tab === name ? "btn btn--active" : "btn"} onClick={() => onTab(name)}>
            {label}
          </button>
        ))}
        <button type="button" className="btn" onClick={onOpenGallery}>Library</button>
      </div>
      {tab === "characters" && <CharacterTab llm={status?.llm ?? false} comfy={status?.comfy ?? false} onOpen={onOpenCharacter} />}
      {tab === "npcs" && <NpcTab enabled={status?.npcs ?? false} llm={status?.llm ?? false} comfy={status?.comfy ?? false} campaigns={status?.campaigns ?? []} />}
      {tab === "images" && <ImageTab comfy={status?.comfy ?? false} onOpenGallery={onOpenGallery} />}
      {tab === "history" && <HistoryTab />}
    </section>
  );
}

function CharacterTab({ llm, comfy, onOpen }: { llm: boolean; comfy: boolean; onOpen: (id: number) => void }) {
  const [concept, setConcept] = useState("grizzled dwarf ex-soldier turned cleric");
  const [level, setLevel] = useState(1);
  const [statMethod, setStatMethod] = useState("point-buy");
  const [classPreference, setClassPreference] = useState("");
  const [racePreference, setRacePreference] = useState("");
  const [partyRole, setPartyRole] = useState("");
  const [contentPolicy, setContentPolicy] = useState("srd-and-homebrew");
  const [stream, setStream] = useState("");
  const [audit, setAudit] = useState<CharacterAudit | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [prompt, setPrompt] = useState("");
  const [imageId, setImageId] = useState<number | null>(null);
  const abort = useRef<AbortController | null>(null);

  async function generate() {
    const ctrl = new AbortController();
    abort.current = ctrl;
    setBusy(true);
    setError(null);
    setStream("");
    setAudit(null);
    try {
      const next = await studioApi.streamCharacter(
        { concept, level, statMethod, classPreference, racePreference, partyRole, contentPolicy },
        { signal: ctrl.signal, onToken: (token) => setStream((prev) => prev + token) },
      );
      setAudit(next);
      if (next.proposal && comfy) {
        const built = await studioApi.buildPrompt({ proposal: next.proposal, styleId: "painted" });
        setPrompt(built.positive);
      }
    } catch (err) {
      if ((err as Error).name !== "AbortError") setError(err instanceof Error ? err.message : "Generation failed");
    } finally {
      setBusy(false);
      abort.current = null;
    }
  }

  return (
    <div className="studio__panel">
      {!llm && <p className="studio__hint">Add an OpenAI-compatible model in Admin before generating characters. ComfyUI is optional.</p>}
      <label>Concept</label>
      <textarea value={concept} onChange={(e) => setConcept(e.target.value)} rows={3} />
      <div className="studio__row">
        <label>Level<input type="number" min={1} max={20} value={level} onChange={(e) => setLevel(Number(e.target.value))} /></label>
        <label>Scores
          <select value={statMethod} onChange={(e) => setStatMethod(e.target.value)}>
            <option value="point-buy">Point buy</option>
            <option value="standard-array">Standard array</option>
            <option value="rolled">4d6 drop lowest</option>
            <option value="manual">Manual</option>
          </select>
        </label>
        <label>Class<input value={classPreference} onChange={(e) => setClassPreference(e.target.value)} placeholder="optional" /></label>
        <label>Species<input value={racePreference} onChange={(e) => setRacePreference(e.target.value)} placeholder="optional" /></label>
        <label>Role<input value={partyRole} onChange={(e) => setPartyRole(e.target.value)} placeholder="optional" /></label>
        <label>Sources
          <select value={contentPolicy} onChange={(e) => setContentPolicy(e.target.value)}>
            <option value="srd-and-homebrew">SRD + my homebrew</option>
            <option value="homebrew-preferred">Homebrew preferred</option>
            <option value="homebrew">Homebrew only</option>
            <option value="srd">SRD only</option>
          </select>
        </label>
      </div>
      <p>
        <button type="button" className="btn btn--primary" disabled={!llm || busy || concept.trim().length < 3} onClick={generate}>
          {busy ? "Writing…" : "Propose character"}
        </button>{" "}
        {busy && (
          <button type="button" onClick={() => abort.current?.abort()}>Cancel</button>
        )}
      </p>
      {error && <p className="studio__error">{error}</p>}
      {stream && !audit && <pre className="studio__stream">{stream}</pre>}
      {audit && (
        <Review
          audit={audit}
          onChange={setAudit}
          onOpen={onOpen}
          prompt={prompt}
          setPrompt={setPrompt}
          comfy={comfy}
          imageId={imageId}
          setImageId={setImageId}
          concept={concept}
        />
      )}
    </div>
  );
}

function Review({
  audit,
  onChange,
  onOpen,
  prompt,
  setPrompt,
  comfy,
  imageId,
  setImageId,
  concept,
}: {
  audit: CharacterAudit;
  onChange: (audit: CharacterAudit) => void;
  onOpen: (id: number) => void;
  prompt: string;
  setPrompt: (value: string) => void;
  comfy: boolean;
  imageId: number | null;
  setImageId: (id: number | null) => void;
  concept: string;
}) {
  const proposal = audit.proposal;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function reroll(section: string) {
    if (!proposal) return;
    setBusy(true);
    setError(null);
    try {
      onChange((await studioApi.rerollSection(proposal, section, concept)).audit);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Reroll failed");
    } finally {
      setBusy(false);
    }
  }

  async function check(next: CharacterProposal) {
    try {
      onChange((await studioApi.reviewCharacter(next)).audit);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not recheck the rules");
    }
  }

  async function create() {
    if (!proposal) return;
    setBusy(true);
    setError(null);
    try {
      const saved = await studioApi.commitCharacter({ proposal, portraitImageId: imageId ?? undefined });
      onOpen(saved.character.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the character");
    } finally {
      setBusy(false);
    }
  }

  if (!proposal) return <p className="studio__error">The model did not return a character the rules could read.</p>;

  return (
    <div className="studio__review">
      <h2>{proposal.name || "Unnamed"}</h2>
      <ul>
        {audit.issues.map((item, index) => (
          <li key={index} className={item.severity === "error" ? "studio__error" : "studio__hint"}>{item.message}</li>
        ))}
      </ul>
      {audit.citations.map((cite) => (
        <p key={cite.label}><ViewInBookLink source={cite.bookSource} /> ({cite.label})</p>
      ))}
      {proposal.homebrew.length > 0 && (
        <div>
          <h3>Homebrew to save with the character</h3>
          {proposal.homebrew.map((draft, index) => (
            <label key={`${draft.kind}-${draft.name}`}>
              {draft.kind}: {draft.name}
              <textarea
                rows={4}
                value={JSON.stringify(draft.data, null, 2)}
                onChange={(event) => {
                  try {
                    const data = JSON.parse(event.target.value) as Record<string, unknown>;
                    const homebrew = proposal.homebrew.map((item, itemIndex) => (itemIndex === index ? { ...item, data } : item));
                    void check({ ...proposal, homebrew });
                  } catch {
                    setError("That homebrew JSON is not valid yet.");
                  }
                }}
              />
            </label>
          ))}
        </div>
      )}
      <div className="studio__row">
        <label>Name<input value={proposal.name} onChange={(e) => check({ ...proposal, name: e.target.value })} /></label>
        <label>Species<input value={proposal.race} onChange={(e) => check({ ...proposal, race: e.target.value })} /></label>
        <label>Subrace<input value={proposal.subrace} onChange={(e) => check({ ...proposal, subrace: e.target.value })} /></label>
      </div>
      <p>
        {proposal.classes.map((entry) => `${entry.name} ${entry.level}${entry.subclass ? ` (${entry.subclass})` : ""}`).join(" / ")}
        {" · "}HP {audit.hpMax ?? "—"}
        <button type="button" disabled={busy} onClick={() => reroll("identity")}>Reroll identity</button>
      </p>
      <div className="studio__row">
        {(["str", "dex", "con", "int", "wis", "cha"] as const).map((ability) => (
          <label key={ability}>{ability.toUpperCase()}
            <input
              type="number"
              value={proposal.baseAbilities[ability]}
              onChange={(e) => check({ ...proposal, baseAbilities: { ...proposal.baseAbilities, [ability]: Number(e.target.value) } })}
            />
          </label>
        ))}
        <button type="button" disabled={busy} onClick={() => reroll("abilities")}>Reroll scores</button>
      </div>
      <p>Skills: {proposal.skills.join(", ")} <button type="button" disabled={busy} onClick={() => reroll("skills")}>Reroll skills</button></p>
      <p>Spells: {proposal.spells.map((spell) => spell.name).join(", ") || "none"} <button type="button" disabled={busy} onClick={() => reroll("spells")}>Reroll spells</button></p>
      <p>Gear: {proposal.equipment.join(", ")} <button type="button" disabled={busy} onClick={() => reroll("equipment")}>Reroll gear</button></p>
      <label>Backstory</label>
      <textarea rows={5} value={proposal.backstory} onChange={(e) => check({ ...proposal, backstory: e.target.value })} />
      <label>Appearance</label>
      <textarea rows={2} value={proposal.appearance} onChange={(e) => check({ ...proposal, appearance: e.target.value })} />
      <button type="button" disabled={busy} onClick={() => reroll("personality")}>Reroll personality</button>
      {comfy && (
        <div>
          <label>Portrait prompt</label>
          <textarea rows={2} value={prompt} onChange={(e) => setPrompt(e.target.value)} />
          <ImageStrip subject={prompt} onPick={setImageId} picked={imageId} />
        </div>
      )}
      {error && <p className="studio__error">{error}</p>}
      <p>
        <button type="button" className="btn btn--primary" disabled={!audit.legal || busy} onClick={create}>
          {audit.legal ? "Create character" : "Fix the rules errors before creating"}
        </button>
      </p>
    </div>
  );
}

function ImageStrip({ subject, onPick, picked }: { subject: string; onPick: (id: number) => void; picked: number | null }) {
  const [ids, setIds] = useState<number[]>([]);
  const [progress, setProgress] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setError(null);
    setIds([]);
    try {
      await studioApi.streamImages(
        { subject, styleId: "portrait", count: 2, feature: "character" },
        {
          onProgress: (event) => setProgress(`${event.value}/${event.max || "?"}`),
          onImage: (event) => setIds((prev) => [...prev, event.id]),
        },
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Image failed");
    } finally {
      setBusy(false);
      setProgress("");
    }
  }

  return (
    <div>
      <button type="button" disabled={busy || !subject.trim()} onClick={run}>{busy ? `Painting ${progress}` : "Generate portraits"}</button>
      {error && <p className="studio__error">{error}</p>}
      <div className="studio__gallery">
        {ids.map((id) => (
          <button key={id} type="button" className={picked === id ? "studio__shot studio__shot--picked" : "studio__shot"} onClick={() => onPick(id)}>
            <img src={studioApi.studioImageUrl(id)} alt="" />
          </button>
        ))}
      </div>
    </div>
  );
}

function NpcTab({
  enabled,
  llm,
  comfy,
  campaigns,
}: {
  enabled: boolean;
  llm: boolean;
  comfy: boolean;
  campaigns: { id: number; name: string; contentPolicy: string }[];
}) {
  const [prompt, setPrompt] = useState("5 tavern patrons");
  const [count, setCount] = useState(5);
  const [statMode, setStatMode] = useState<"none" | "srd" | "custom">("srd");
  const [monster, setMonster] = useState("commoner");
  const [cr, setCr] = useState("1/8");
  const [drafts, setDrafts] = useState<NpcDraft[]>([]);
  const [issues, setIssues] = useState<string[]>([]);
  const [campaignId, setCampaignId] = useState<number | "">("");
  const [contentPolicy, setContentPolicy] = useState("srd-and-homebrew");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [portraitIds, setPortraitIds] = useState<Record<number, number>>({});
  const [painting, setPainting] = useState<number | null>(null);

  async function generate() {
    setBusy(true);
    setError(null);
    setSaved(null);
    setPortraitIds({});
    try {
      const result = await studioApi.proposeNpcs({ prompt, count, statMode, cr, monster, contentPolicy });
      setDrafts(result.drafts);
      setIssues(result.issues);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Generation failed");
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (campaignId === "") return;
    setBusy(true);
    setError(null);
    try {
      const result = await studioApi.saveNpcs(
        campaignId,
        drafts,
        drafts.map((_, index) => portraitIds[index] ?? null),
      );
      setSaved(`Saved ${result.npcs.length} to the campaign. Open the campaign to send a stat block to initiative.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setBusy(false);
    }
  }

  if (!enabled) return <p className="studio__hint">NPC generation is for dungeon masters.</p>;
  return (
    <div className="studio__panel">
      {!llm && <p className="studio__hint">Configure a language model before generating NPCs.</p>}
      <label>Prompt</label>
      <textarea rows={2} value={prompt} onChange={(e) => setPrompt(e.target.value)} />
      <div className="studio__row">
        <label>Count<input type="number" min={1} max={8} value={count} onChange={(e) => setCount(Number(e.target.value))} /></label>
        <label>Stat block
          <select value={statMode} onChange={(e) => setStatMode(e.target.value as "none" | "srd" | "custom")}>
            <option value="none">None</option>
            <option value="srd">SRD monster</option>
            <option value="custom">Custom CR</option>
          </select>
        </label>
        {statMode === "srd" && <label>Monster<input value={monster} onChange={(e) => setMonster(e.target.value)} /></label>}
        {statMode === "custom" && <label>CR<input value={cr} onChange={(e) => setCr(e.target.value)} /></label>}
        <label>Sources
          <select
            value={contentPolicy}
            onChange={(e) => {
              setContentPolicy(e.target.value);
              if (campaignId !== "") {
                void fetch(`/api/studio/campaigns/${campaignId}/content`, {
                  method: "PUT",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ contentPolicy: e.target.value }),
                });
              }
            }}
          >
            <option value="srd-and-homebrew">SRD + my homebrew</option>
            <option value="homebrew-preferred">Homebrew preferred</option>
            <option value="homebrew">Homebrew only</option>
            <option value="srd">SRD only</option>
          </select>
        </label>
      </div>
      <button type="button" className="btn btn--primary" disabled={!llm || busy} onClick={generate}>{busy ? "Writing…" : "Generate"}</button>
      {error && <p className="studio__error">{error}</p>}
      {issues.map((issue) => <p key={issue} className="studio__hint">{issue}</p>)}
      <div className="studio__cards">
        {drafts.map((draft, index) => (
          <article key={draft.name + draft.role} className="studio__card">
            <h3>{draft.name}</h3>
            {comfy && (
              <p>
                <button
                  type="button"
                  disabled={painting === index}
                  onClick={() => {
                    setPainting(index);
                    void studioApi
                      .streamImages(
                        {
                          subject: draft.appearance || draft.name,
                          styleId: "portrait",
                          count: 1,
                          feature: "npc",
                          campaignId: campaignId === "" ? undefined : campaignId,
                        },
                        { onProgress: () => undefined, onImage: (event) => setPortraitIds((prev) => ({ ...prev, [index]: event.id })) },
                      )
                      .catch((err) => setError(err instanceof Error ? err.message : "Portrait failed"))
                      .finally(() => setPainting(null));
                  }}
                >
                  {painting === index ? "Painting…" : "Generate portrait"}
                </button>
                {portraitIds[index] != null && <img src={studioApi.studioImageUrl(portraitIds[index])} alt="" width={96} height={96} />}
              </p>
            )}
            <p>{draft.role}</p>
            <p>{draft.appearance}</p>
            <p>{draft.personality}</p>
            <p><strong>Voice.</strong> {draft.voice}</p>
            <p><strong>Wants.</strong> {draft.motivation}</p>
            <p><strong>Secret.</strong> {draft.secret}</p>
            <p><strong>Hook.</strong> {draft.hooks}</p>
            {draft.statBlock && (
              <p>
                CR {draft.statBlock.cr} · AC {draft.statBlock.ac} · HP {draft.statBlock.hp} · {draft.statBlock.monsterName || draft.statBlock.source}
                {draft.statBlock.origin === "custom" ? " · homebrew" : ""}
                {draft.statBlock.bookSource && (
                  <> · <ViewInBookLink source={draft.statBlock.bookSource} /></>
                )}
                <button
                  type="button"
                  onClick={() => {
                    void fetch("/api/studio/npcs/save-monster", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ name: draft.statBlock?.monsterName || draft.name, statBlock: draft.statBlock }),
                    });
                  }}
                >
                  Save stat block
                </button>
              </p>
            )}
          </article>
        ))}
      </div>
      {drafts.length > 0 && (
        <p>
          <select
            value={campaignId}
            onChange={(e) => {
              const next = e.target.value ? Number(e.target.value) : "";
              setCampaignId(next);
              const chosen = campaigns.find((campaign) => campaign.id === next);
              if (chosen?.contentPolicy) setContentPolicy(chosen.contentPolicy);
            }}
          >
            <option value="">Save to campaign…</option>
            {campaigns.map((campaign) => <option key={campaign.id} value={campaign.id}>{campaign.name}</option>)}
          </select>{" "}
          <button type="button" disabled={campaignId === "" || busy} onClick={save}>Save NPCs</button>
        </p>
      )}
      {saved && <p>{saved}</p>}
    </div>
  );
}

function ImageTab({ comfy, onOpenGallery }: { comfy: boolean; onOpenGallery: () => void }) {
  const [draft] = useState(readStudioDraft);
  const [subject, setSubject] = useState(draft?.subject || "weathered half-orc blacksmith, soot and gold rings");
  const [negative, setNegative] = useState(draft?.negative ?? "");
  const [styleId, setStyleId] = useState(draft?.styleId || "painted");
  const [seed, setSeed] = useState(draft?.seed ?? "");
  const [ids, setIds] = useState<number[]>([]);
  const [progress, setProgress] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setError(null);
    setIds([]);
    try {
      await studioApi.streamImages(
        { subject, negative: negative.trim() || undefined, styleId, count: 2, seed: seed === "" ? undefined : Number(seed), feature: "image" },
        {
          onProgress: (event) => setProgress(event.max ? `${event.value} / ${event.max}` : "queued"),
          onImage: (event) => setIds((prev) => [...prev, event.id]),
        },
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Image failed");
    } finally {
      setBusy(false);
    }
  }

  if (!comfy) {
    return (
      <div className="studio__panel">
        <p className="studio__hint">Set a ComfyUI URL in Admin to generate images. Character and NPC text still work without it.</p>
        <button type="button" className="btn" onClick={onOpenGallery}>Open image library</button>
      </div>
    );
  }
  return (
    <div className="studio__panel">
      {draft && <p className="studio__hint">Prompt and settings copied from the library. Generate to paint a variation.</p>}
      <p><button type="button" className="btn" onClick={onOpenGallery}>Open image library</button></p>
      <label>Prompt</label>
      <textarea rows={3} value={subject} onChange={(e) => setSubject(e.target.value)} />
      <label>Negative prompt</label>
      <textarea rows={2} value={negative} onChange={(e) => setNegative(e.target.value)} placeholder="Leave blank for the usual negative prompt" />
      <div className="studio__row">
        <label>Style
          <select value={styleId} onChange={(e) => setStyleId(e.target.value)}>
            {IMAGE_STYLES.map((style) => <option key={style.id} value={style.id}>{style.label}</option>)}
          </select>
        </label>
        <label>Seed<input value={seed} onChange={(e) => setSeed(e.target.value)} placeholder="random" /></label>
      </div>
      <button type="button" className="btn btn--primary" disabled={busy || !subject.trim()} onClick={run}>{busy ? `Painting ${progress}` : "Generate"}</button>
      {error && <p className="studio__error">{error}</p>}
      <div className="studio__gallery">
        {ids.map((id) => (
          <figure key={id} className="studio__shot">
            <img src={studioApi.studioImageUrl(id)} alt="" />
            <button type="button" onClick={() => downloadCircularToken(studioApi.studioImageUrl(id), `token-${id}.png`)}>Circular token</button>
          </figure>
        ))}
      </div>
    </div>
  );
}

function readStudioDraft(): studioApi.StudioImageDraft | null {
  try {
    const raw = sessionStorage.getItem(studioApi.STUDIO_IMAGE_DRAFT_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(studioApi.STUDIO_IMAGE_DRAFT_KEY);
    const parsed = JSON.parse(raw) as studioApi.StudioImageDraft;
    if (!parsed || typeof parsed.subject !== "string") return null;
    return parsed;
  } catch {
    return null;
  }
}

function HistoryTab() {
  const [rows, setRows] = useState<{ id: number; kind: string; prompt: string; createdAt: string }[]>([]);
  useEffect(() => {
    studioApi.getHistory().then((data) => setRows(data.generations)).catch(() => setRows([]));
  }, []);
  if (rows.length === 0) return <p className="studio__hint">No generations yet.</p>;
  return (
    <ul className="studio__history">
      {rows.map((row) => (
        <li key={row.id}><strong>{row.kind}</strong> — {row.prompt.slice(0, 180)}</li>
      ))}
    </ul>
  );
}
