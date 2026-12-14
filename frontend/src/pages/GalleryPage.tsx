import { useEffect, useMemo, useState } from "react";
import * as studioApi from "../api/studio";
import type { LibraryImage, LibraryTargets, LibraryUse } from "../api/studio";

const FEATURE_LABELS: Record<string, string> = {
  character: "Character wizard",
  npc: "NPC generator",
  image: "AI Studio",
  monster: "Custom monster",
};

function featureLabel(feature: string): string {
  return FEATURE_LABELS[feature] ?? "Not recorded";
}

function workflowLabel(workflow: string): string {
  if (workflow === "default") return "Built-in workflow";
  if (workflow === "custom") return "Custom workflow";
  if (workflow) return workflow;
  return "Not recorded";
}

function kindLabel(kind: LibraryUse["entityType"]): string {
  if (kind === "character") return "character";
  if (kind === "npc") return "NPC";
  return "custom monster";
}

function inUseText(images: LibraryImage[]): string {
  const lines = images.flatMap((image) => image.uses.map((use) => `${use.name} (${kindLabel(use.entityType)})`));
  if (lines.length === 0) return "";
  return `\n\nIn use — these will show the default avatar again:\n${lines.join("\n")}`;
}

export function GalleryPage({
  imageId,
  onOpenImage,
  onCloseImage,
  onOpenCharacter,
  onOpenCampaign,
  onOpenContent,
  onUseInStudio,
}: {
  imageId?: number;
  onOpenImage: (id: number) => void;
  onCloseImage: () => void;
  onOpenCharacter: (id: number) => void;
  onOpenCampaign: (id: number) => void;
  onOpenContent: (id: number) => void;
  onUseInStudio: () => void;
}) {
  const [images, setImages] = useState<LibraryImage[]>([]);
  const [unusedCount, setUnusedCount] = useState(0);
  const [targets, setTargets] = useState<LibraryTargets | null>(null);
  const [kind, setKind] = useState("all");
  const [campaignId, setCampaignId] = useState<number | "">("");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<"newest" | "oldest">("newest");
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [selected, setSelected] = useState<number[]>([]);
  const [detail, setDetail] = useState<LibraryImage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const handle = window.setTimeout(() => {
      studioApi
        .listLibrary({ kind, campaignId, q: query, sort, favorite: favoritesOnly })
        .then((data) => {
          setImages(data.images);
          setUnusedCount(data.unusedCount);
          setError(null);
        })
        .catch((err) => setError(err instanceof Error ? err.message : "Could not load the library"));
    }, 150);
    return () => window.clearTimeout(handle);
  }, [kind, campaignId, query, sort, favoritesOnly, revision]);

  useEffect(() => {
    studioApi.libraryTargets().then(setTargets).catch(() => setTargets(null));
  }, [revision]);

  useEffect(() => {
    if (imageId == null) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    studioApi
      .getLibraryImage(imageId)
      .then((data) => {
        if (!cancelled) setDetail(data.image);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Image not found");
      });
    return () => {
      cancelled = true;
    };
  }, [imageId, revision]);

  const campaignName = useMemo(() => {
    const names = new Map((targets?.campaigns ?? []).map((campaign) => [campaign.id, campaign.name]));
    return (id: number | null) => (id == null ? "" : names.get(id) ?? `Campaign ${id}`);
  }, [targets]);

  function toggle(id: number) {
    setSelected((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  }

  async function remove(ids: number[], imagesInUse: LibraryImage[], unusedBulk = false) {
    const count = unusedBulk ? unusedCount : ids.length;
    if (count === 0) return;
    const message = unusedBulk
      ? `Delete all ${count} unused image${count === 1 ? "" : "s"}? Portraits still attached to a character, NPC, or monster are kept.\n\nThis cannot be undone.`
      : `Delete ${count} image${count === 1 ? "" : "s"}?${inUseText(imagesInUse)}\n\nThis cannot be undone.`;
    if (!window.confirm(message)) return;
    setError(null);
    try {
      const result = unusedBulk ? await studioApi.deleteUnusedLibraryImages() : await studioApi.deleteLibraryImages(ids);
      setSelected([]);
      setNotice(`Deleted ${result.deleted.length} image${result.deleted.length === 1 ? "" : "s"}.`);
      if (imageId != null && result.deleted.includes(imageId)) onCloseImage();
      setRevision((value) => value + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed");
    }
  }

  function useInStudio(image: LibraryImage) {
    const draft: studioApi.StudioImageDraft = {
      subject: image.prompt,
      negative: image.negativePrompt,
      styleId: image.style || "painted",
      seed: image.seed == null ? "" : String(image.seed),
    };
    sessionStorage.setItem(studioApi.STUDIO_IMAGE_DRAFT_KEY, JSON.stringify(draft));
    onUseInStudio();
  }

  function openUse(use: LibraryUse) {
    if (use.entityType === "character") onOpenCharacter(use.entityId);
    else if (use.entityType === "npc" && use.campaignId != null) onOpenCampaign(use.campaignId);
    else if (use.entityType === "monster") onOpenContent(use.entityId);
  }

  return (
    <section className="page-shell gallery">
      <header className="gallery__hero">
        <p className="studio__kicker">AI Studio</p>
        <h1>Image library</h1>
        <p>Every portrait the models have painted. Review them, hang them on a character, or throw away the ones nobody is using.</p>
      </header>
      {error && <p className="studio__error">{error}</p>}
      {notice && <p className="studio__hint">{notice}</p>}
      {detail && imageId != null ? (
        <ImageDetail
          image={detail}
          targets={targets}
          campaignName={campaignName(detail.campaignId)}
          onBack={onCloseImage}
          onUse={openUse}
          onUseInStudio={() => useInStudio(detail)}
          onChanged={() => setRevision((value) => value + 1)}
          onDelete={() => remove([detail.id], [detail])}
          onError={setError}
        />
      ) : (
        <>
          <div className="gallery__filters">
            <label>
              Campaign
              <select value={campaignId} onChange={(event) => setCampaignId(event.target.value ? Number(event.target.value) : "")}>
                <option value="">All campaigns</option>
                {(targets?.campaigns ?? []).map((campaign) => (
                  <option key={campaign.id} value={campaign.id}>{campaign.name}</option>
                ))}
              </select>
            </label>
            <label>
              Kind
              <select value={kind} onChange={(event) => setKind(event.target.value)}>
                <option value="all">All images</option>
                <option value="character">Characters</option>
                <option value="npc">NPCs</option>
                <option value="monster">Custom monsters</option>
                <option value="unused">Unused</option>
              </select>
            </label>
            <label>
              Prompt
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search the prompt" />
            </label>
            <label>
              Sort
              <select value={sort} onChange={(event) => setSort(event.target.value === "oldest" ? "oldest" : "newest")}>
                <option value="newest">Newest first</option>
                <option value="oldest">Oldest first</option>
              </select>
            </label>
            <label className="gallery__check">
              <input type="checkbox" checked={favoritesOnly} onChange={(event) => setFavoritesOnly(event.target.checked)} />
              Favorites
            </label>
          </div>
          <div className="gallery__actions">
            <button type="button" className="btn" disabled={selected.length === 0} onClick={() => remove(selected, images.filter((image) => selected.includes(image.id)))}>
              Delete selected{selected.length > 0 ? ` (${selected.length})` : ""}
            </button>
            <button type="button" className="btn" disabled={unusedCount === 0} onClick={() => remove([], [], true)}>
              Delete all unused{unusedCount > 0 ? ` (${unusedCount})` : ""}
            </button>
          </div>
          {images.length === 0 ? (
            <p className="studio__hint">No images match. Portraits from the character wizard and the NPC generator collect here.</p>
          ) : (
            <div className="gallery__grid">
              {images.map((image) => (
                <figure key={image.id} className={selected.includes(image.id) ? "gallery__card gallery__card--selected" : "gallery__card"}>
                  <button type="button" className="gallery__thumb" onClick={() => onOpenImage(image.id)}>
                    <img src={studioApi.studioImageUrl(image.id)} alt={image.prompt || "Generated image"} loading="lazy" decoding="async" />
                  </button>
                  <label className="gallery__check">
                    <input type="checkbox" checked={selected.includes(image.id)} onChange={() => toggle(image.id)} />
                    {image.favorite ? "Favorite" : "Select"}
                  </label>
                </figure>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}

function ImageDetail({
  image,
  targets,
  campaignName,
  onBack,
  onUse,
  onUseInStudio,
  onChanged,
  onDelete,
  onError,
}: {
  image: LibraryImage;
  targets: LibraryTargets | null;
  campaignName: string;
  onBack: () => void;
  onUse: (use: LibraryUse) => void;
  onUseInStudio: () => void;
  onChanged: () => void;
  onDelete: () => void;
  onError: (message: string) => void;
}) {
  const [entityType, setEntityType] = useState<LibraryUse["entityType"]>("character");
  const [entityId, setEntityId] = useState<number | "">("");
  const [tag, setTag] = useState("");
  const [busy, setBusy] = useState(false);

  const options =
    entityType === "character"
      ? (targets?.characters ?? []).map((row) => ({ id: row.id, label: row.name }))
      : entityType === "npc"
        ? (targets?.npcs ?? []).map((row) => ({ id: row.id, label: `${row.name} · ${row.campaignName}` }))
        : (targets?.monsters ?? []).map((row) => ({ id: row.id, label: row.name }));

  async function assign() {
    if (entityId === "") return;
    setBusy(true);
    try {
      await studioApi.assignLibraryImage(image.id, entityType, entityId);
      onChanged();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not assign this portrait");
    } finally {
      setBusy(false);
    }
  }

  async function toggleFavorite() {
    try {
      await studioApi.updateLibraryImage(image.id, { favorite: !image.favorite });
      onChanged();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not update this image");
    }
  }

  async function addTag() {
    const next = tag.trim();
    if (!next) return;
    try {
      await studioApi.updateLibraryImage(image.id, { tags: [...image.tags, next] });
      setTag("");
      onChanged();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not save that tag");
    }
  }

  async function removeTag(value: string) {
    try {
      await studioApi.updateLibraryImage(image.id, { tags: image.tags.filter((item) => item !== value) });
      onChanged();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not remove that tag");
    }
  }

  return (
    <div>
      <p>
        <button type="button" className="btn" onClick={onBack}>Back to library</button>
      </p>
      <div className="gallery__detail">
        <img src={studioApi.studioImageUrl(image.id)} alt={image.prompt || "Generated image"} />
        <div className="gallery__panel">
          <dl className="gallery__meta">
            <dt>Prompt</dt>
            <dd>{image.prompt || "Prompt was not recorded."}</dd>
            <dt>Negative prompt</dt>
            <dd>{image.negativePrompt || "Not recorded"}</dd>
            <dt>Created</dt>
            <dd>{image.createdAt}</dd>
            <dt>Generator</dt>
            <dd>{featureLabel(image.feature)}</dd>
            <dt>Workflow</dt>
            <dd>{workflowLabel(image.workflow)}</dd>
            <dt>Checkpoint</dt>
            <dd>{image.checkpoint || "Not recorded"}</dd>
            <dt>Seed</dt>
            <dd>{image.seed ?? "Not recorded"}</dd>
            <dt>Style</dt>
            <dd>{image.style || "Not recorded"}</dd>
            <dt>Campaign</dt>
            <dd>{campaignName || "None"}</dd>
            <dt>Used by</dt>
            <dd>
              {image.uses.length === 0 ? (
                "Nobody yet"
              ) : (
                <ul>
                  {image.uses.map((use) => (
                    <li key={`${use.entityType}-${use.entityId}`}>
                      <button type="button" className="btn" onClick={() => onUse(use)}>
                        {use.name}
                      </button>{" "}
                      <span className="studio__hint">{kindLabel(use.entityType)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </dd>
          </dl>
          <div className="gallery__actions">
            <button type="button" className="btn" onClick={toggleFavorite}>{image.favorite ? "Unfavorite" : "Favorite"}</button>
            <button type="button" className="btn" onClick={onUseInStudio}>Use in AI Studio</button>
            <a className="btn" href={studioApi.studioImageDownloadUrl(image.id)} download>Download</a>
            <button type="button" className="btn" onClick={onDelete}>Delete</button>
          </div>
          <div className="gallery__tags">
            {image.tags.map((value) => (
              <button key={value} type="button" className="gallery__tag" onClick={() => removeTag(value)}>
                {value} ×
              </button>
            ))}
          </div>
          <form
            className="gallery__actions"
            onSubmit={(event) => {
              event.preventDefault();
              void addTag();
            }}
          >
            <input value={tag} onChange={(event) => setTag(event.target.value)} placeholder="Add a tag" aria-label="Tag" />
            <button type="submit" className="btn">Add tag</button>
          </form>
          <div className="gallery__assign">
            <label>
              Use as portrait of
              <select
                value={entityType}
                onChange={(event) => {
                  setEntityType(event.target.value as LibraryUse["entityType"]);
                  setEntityId("");
                }}
              >
                <option value="character">Character</option>
                <option value="npc">NPC</option>
                <option value="monster">Custom monster</option>
              </select>
            </label>
            <label>
              {kindLabel(entityType)}
              <select value={entityId} onChange={(event) => setEntityId(event.target.value ? Number(event.target.value) : "")}>
                <option value="">Choose…</option>
                {options.map((option) => (
                  <option key={option.id} value={option.id}>{option.label}</option>
                ))}
              </select>
            </label>
            <button type="button" className="btn btn--primary" disabled={busy || entityId === ""} onClick={assign}>
              Set portrait
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
