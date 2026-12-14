import { useEffect, useMemo, useState } from "react";
import * as grimoireApi from "../api/grimoire";

const IMPORTABLE = ["spell", "item", "magic_item", "monster", "race", "subrace", "class", "subclass", "background", "feat"];

const TYPE_LABELS: Record<string, string> = {
  spell: "Spell",
  item: "Item",
  magic_item: "Magic item",
  monster: "Monster",
  race: "Race",
  subrace: "Subrace",
  class: "Class",
  subclass: "Subclass",
  background: "Background",
  feat: "Feat",
};

export function GrimoireImportPanel({ isAdmin, onImported }: { isAdmin: boolean; onImported: () => void }) {
  const [config, setConfig] = useState<grimoireApi.GrimoirePublicConfig | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [schemaId, setSchemaId] = useState("");
  const [catalog, setCatalog] = useState<"idle" | "loading" | "empty" | "ready">("idle");
  const [packs, setPacks] = useState<grimoireApi.GrimoirePack[]>([]);
  const [types, setTypes] = useState<grimoireApi.GrimoireContentType[]>([]);
  const [rulesets, setRulesets] = useState<grimoireApi.GrimoireRuleset[]>([]);
  const [contentType, setContentType] = useState("spell");
  const [source, setSource] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [browse, setBrowse] = useState<grimoireApi.GrimoireBrowsePage | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<grimoireApi.GrimoirePreviewRow[] | null>(null);
  const [results, setResults] = useState<grimoireApi.GrimoireImportRow[] | null>(null);
  const [autoApprove, setAutoApprove] = useState(false);

  useEffect(() => {
    grimoireApi
      .getGrimoireConfig()
      .then((next) => {
        setConfig(next);
        setAutoApprove(next.autoApprove);
      })
      .catch((err) => setLoadError(err instanceof Error ? err.message : "Could not check Grimoire"));
  }, []);

  useEffect(() => {
    if (!config?.configured) return;
    let cancelled = false;
    setCatalog("loading");
    Promise.allSettled([grimoireApi.listGrimoirePacks(), grimoireApi.listGrimoireRulesets()]).then(([packResult, rulesetResult]) => {
      if (cancelled) return;
      const nextPacks = packResult.status === "fulfilled" ? packResult.value : [];
      const nextRulesets = rulesetResult.status === "fulfilled" ? rulesetResult.value : [];
      setPacks(nextPacks);
      setRulesets(nextRulesets);
      if (packResult.status === "rejected" && rulesetResult.status === "rejected") {
        setError(packResult.reason instanceof Error ? packResult.reason.message : "Could not list Grimoire content packs.");
        setCatalog("ready");
        return;
      }
      const schemaIds = [...new Set(nextPacks.map((pack) => pack.schemaId).filter(Boolean))];
      const preferred = schemaIds.includes("dnd-5e-2014") ? "dnd-5e-2014" : (schemaIds[0] ?? "");
      setSchemaId(preferred);
      setCatalog(nextPacks.length === 0 && nextRulesets.length === 0 ? "empty" : "ready");
    });
    return () => {
      cancelled = true;
    };
  }, [config?.configured]);

  useEffect(() => {
    if (!config?.configured || !schemaId) {
      setTypes([]);
      return;
    }
    let cancelled = false;
    grimoireApi
      .listGrimoireTypes(schemaId)
      .then((next) => {
        if (!cancelled) setTypes(next);
      })
      .catch(() => {
        if (!cancelled) setTypes([]);
      });
    return () => {
      cancelled = true;
    };
  }, [config?.configured, schemaId]);

  const typeOptions = useMemo(() => {
    const fromServer = types.filter((type) => IMPORTABLE.includes(type.name));
    if (fromServer.length > 0) return fromServer.map((type) => ({ name: type.name, label: type.label || TYPE_LABELS[type.name] || type.name }));
    return IMPORTABLE.map((name) => ({ name, label: TYPE_LABELS[name] }));
  }, [types]);

  const schemas = useMemo(() => {
    const ids = new Set<string>();
    for (const pack of packs) if (pack.schemaId) ids.add(pack.schemaId);
    return [...ids];
  }, [packs]);

  const rulesetId = source.startsWith("ruleset:") ? source.slice("ruleset:".length) : "";
  const packSource = rulesetId ? "" : source;

  async function runBrowse(nextPage: number) {
    if (!schemaId && !rulesetId) return;
    setBusy("browse");
    setError(null);
    setPreview(null);
    try {
      const result = await grimoireApi.browseGrimoire({
        schemaId,
        contentType,
        search,
        page: nextPage,
        pageSize: 50,
        source: packSource || undefined,
        rulesetId: rulesetId || undefined,
      });
      setBrowse(result);
      setPage(result.page);
      setSelected(new Set());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Browse failed");
    } finally {
      setBusy(null);
    }
  }

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const pageIds = browse?.entries.map((entry) => entry.entryId) ?? [];
  const allSelected = pageIds.length > 0 && pageIds.every((id) => selected.has(id));

  async function runPreview() {
    const ids = [...selected];
    if (ids.length === 0 || !schemaId) return;
    setBusy("preview");
    setError(null);
    try {
      setPreview(await grimoireApi.previewGrimoire(schemaId, ids));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Preview failed");
    } finally {
      setBusy(null);
    }
  }

  async function runImport() {
    const ids = [...selected];
    if (ids.length === 0 || !schemaId) return;
    setBusy("import");
    setError(null);
    try {
      const imported = await grimoireApi.importGrimoire(schemaId, ids, isAdmin ? autoApprove : undefined);
      setResults(imported);
      setSelected(new Set());
      onImported();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Import failed");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="panel import-panel" data-grimoire-import style={{ marginTop: "1rem" }}>
      <h3 className="panel__title">Import from Grimoire</h3>
      {loadError && <p style={{ color: "var(--danger)" }}>{loadError}</p>}
      {config && !config.configured && (
        <p style={{ margin: 0, fontSize: "0.9rem", color: "var(--text-muted)" }}>
          Grimoire is not connected.{" "}
          {isAdmin
            ? "Open Admin → Settings and add the server URL and API key. The key stays on the server."
            : "Ask an admin to connect a Grimoire server under Admin → Settings."}{" "}
          <a href="https://github.com/hunter-read/grimoire" target="_blank" rel="noreferrer">
            What is Grimoire?
          </a>
        </p>
      )}
      {config?.configured && catalog === "loading" && <p className="lede">Checking Grimoire content packs…</p>}
      {config?.configured && catalog === "empty" && (
        <div data-grimoire-empty>
          <p style={{ margin: 0, fontSize: "0.9rem" }}>
            No content packs are installed in Grimoire. An admin adds them in Grimoire under <strong>Content packs</strong>,
            then <strong>Browse</strong>, or drops a pack in <code>character-content</code> and reloads.
          </p>
          <p style={{ margin: "0.6rem 0 0", fontSize: "0.9rem", color: "var(--text-muted)" }}>
            To take a spell, monster, or item from a book instead, use <strong>Import from your books</strong> below. That
            reads the pages with your model and does not need a content pack.
          </p>
        </div>
      )}
      {config?.configured && catalog === "ready" && (
        <>
          <p style={{ margin: "0 0 0.75rem", fontSize: "0.9rem", color: "var(--text-muted)" }}>
            Browse <strong>{config.baseUrl}</strong> and import entries into D&amp;D 5e custom content. Traits and class
            features come along with the race, subclass, or background that references them. Re-importing the same name
            updates your existing row.
          </p>
          <div style={{ display: "grid", gap: "0.5rem", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))" }}>
            {schemas.length > 0 && (
            <label style={{ fontSize: "0.8rem", color: "var(--text-dim)" }}>
              Schema
              <select value={schemaId} onChange={(e) => setSchemaId(e.target.value)} style={{ width: "100%" }}>
                {schemas.map((id) => (
                  <option key={id} value={id}>
                    {id}
                  </option>
                ))}
              </select>
            </label>
            )}
            <label style={{ fontSize: "0.8rem", color: "var(--text-dim)" }}>
              Content type
              <select value={contentType} onChange={(e) => setContentType(e.target.value)} style={{ width: "100%" }}>
                {typeOptions.map((type) => (
                  <option key={type.name} value={type.name}>
                    {type.label}
                  </option>
                ))}
              </select>
            </label>
            <label style={{ fontSize: "0.8rem", color: "var(--text-dim)" }}>
              Source or ruleset
              <select value={source} onChange={(e) => setSource(e.target.value)} style={{ width: "100%" }}>
                <option value="">All sources on this page</option>
                {packs.map((pack) => (
                  <option key={pack.packId} value={pack.name}>
                    Pack: {pack.name}
                  </option>
                ))}
                {rulesets.map((ruleset) => (
                  <option key={ruleset.id} value={`ruleset:${ruleset.id}`}>
                    Ruleset: {ruleset.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.6rem" }}>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search names"
              style={{ flex: 1 }}
              onKeyDown={(e) => {
                if (e.key === "Enter") runBrowse(1);
              }}
            />
            <button type="button" className="btn btn--primary" disabled={busy !== null || (!schemaId && !rulesetId)} onClick={() => runBrowse(1)}>
              {busy === "browse" ? "Loading…" : "Browse"}
            </button>
          </div>
          {error && <p style={{ color: "var(--danger)" }}>{error}</p>}
          {browse && (
            <>
              <p style={{ fontSize: "0.85rem", color: "var(--text-muted)" }}>
                {browse.total} matching {browse.total === 1 ? "entry" : "entries"}
                {browse.sourceFiltered ? " (source filter applies to this page)" : ""}. Page {browse.page}.
              </p>
              {browse.entries.length === 0 && <p>Nothing on this page.</p>}
              {browse.entries.length > 0 && (
                <label style={{ display: "flex", gap: "0.4rem", alignItems: "center", fontSize: "0.85rem" }}>
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={() => setSelected(allSelected ? new Set() : new Set(pageIds))}
                  />
                  Select this page
                </label>
              )}
              {browse.entries.map((entry) => (
                <label key={entry.entryId} style={{ display: "flex", gap: "0.5rem", alignItems: "baseline", padding: "0.25rem 0", borderBottom: "1px solid var(--border-faint)" }}>
                  <input type="checkbox" checked={selected.has(entry.entryId)} onChange={() => toggle(entry.entryId)} />
                  <span>
                    <strong>{entry.name}</strong>
                    {entry.summary ? ` — ${entry.summary}` : ""}
                    <span style={{ color: "var(--text-muted)" }}>
                      {" "}
                      · {entry.source || "no source"}
                      {entry.rulesetName ? ` · ${entry.rulesetName}` : ""}
                    </span>
                  </span>
                </label>
              ))}
              <p style={{ marginTop: "0.6rem" }}>
                <button type="button" disabled={page <= 1 || busy !== null} onClick={() => runBrowse(page - 1)}>
                  Previous
                </button>{" "}
                <button type="button" disabled={busy !== null || browse.entries.length === 0 || page * browse.pageSize >= browse.total} onClick={() => runBrowse(page + 1)}>
                  Next
                </button>
              </p>
              <p>
                <button type="button" disabled={selected.size === 0 || busy !== null} onClick={runPreview}>
                  {busy === "preview" ? "Previewing…" : `Preview ${selected.size || ""}`.trim()}
                </button>{" "}
                <button type="button" className="btn btn--primary" disabled={selected.size === 0 || busy !== null} onClick={runImport}>
                  {busy === "import" ? "Importing…" : `Import ${selected.size || ""}`.trim()}
                </button>
              </p>
              {isAdmin && (
                <label style={{ display: "flex", gap: "0.4rem", alignItems: "center", fontSize: "0.9rem" }}>
                  <input type="checkbox" checked={autoApprove} onChange={(e) => setAutoApprove(e.target.checked)} />
                  Approve imported entries now
                </label>
              )}
            </>
          )}
          {preview && preview.length > 0 && (
            <div style={{ marginTop: "0.75rem" }}>
              <h4 style={{ marginBottom: "0.35rem" }}>Mapped preview</h4>
              {preview.map((row) => (
                <details key={row.entryId} open={preview.length === 1} style={{ marginBottom: "0.4rem" }}>
                  <summary>
                    <strong>{row.name}</strong>
                    {row.type ? ` (${row.type})` : ""}
                    {row.summary ? ` — ${row.summary}` : ""}
                    {row.error ? ` — ${row.error}` : ""}
                  </summary>
                  {row.warnings.length > 0 && (
                    <ul style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>
                      {row.warnings.map((warning) => (
                        <li key={warning}>{warning}</li>
                      ))}
                    </ul>
                  )}
                  {row.data != null && (
                    <pre style={{ whiteSpace: "pre-wrap", fontSize: "0.75rem", maxHeight: 240, overflow: "auto" }}>
                      {JSON.stringify(row.data, null, 2)}
                    </pre>
                  )}
                </details>
              ))}
            </div>
          )}
          {results && (
            <div className="import-results">
              <div className="stat-pills">
                <span className="stat-pill">{results.filter((row) => row.status === "created").length} imported</span>
                <span className="stat-pill">{results.filter((row) => row.status === "updated").length} updated</span>
                <span className="stat-pill">{results.filter((row) => row.status === "skipped").length} skipped</span>
                <span className="stat-pill">{results.filter((row) => row.status === "error").length} failed</span>
              </div>
              {results.map((row) => (
                <div key={`${row.index}-${row.entryId}`} style={{ fontSize: "0.85rem", padding: "0.15rem 0" }}>
                  <span style={{ color: row.status === "error" || row.status === "skipped" ? "var(--danger)" : "var(--success)" }}>
                    {row.name}: {row.status}
                    {row.error ? ` — ${row.error}` : ""}
                  </span>
                  {row.warnings.length > 0 && (
                    <div style={{ color: "var(--text-muted)" }}>{row.warnings.join(" ")}</div>
                  )}
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
