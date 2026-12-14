import { useEffect, useMemo, useState } from "react";
import { SRD_MONSTERS, formatMonsterCR, customMonsterToSrdShape } from "shared";
import { MonsterStatblock } from "../components/MonsterStatblock";
import { useCustomContent } from "../hooks/useCustomContent";
import { cardRaised } from "../styles";

export function BestiaryPage({
  onBack,
  initialMonsterId,
}: {
  onBack: () => void;
  /** Opens the list on this stat block (`goblin`, `custom-12`, …). */
  initialMonsterId?: string;
}) {
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [crFilter, setCrFilter] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(initialMonsterId ?? null);

  useEffect(() => {
    if (initialMonsterId) setSelectedId(initialMonsterId);
  }, [initialMonsterId]);

  const { monsters: customMonsters } = useCustomContent();
  const allMonsters = useMemo(
    () => [...SRD_MONSTERS, ...customMonsters.map(customMonsterToSrdShape)],
    [customMonsters],
  );
  const customMonsterIds = new Set(customMonsters.map((c) => `custom-${c.id}`));
  const monsterTypes = useMemo(() => [...new Set(allMonsters.map((m) => m.type))].sort(), [allMonsters]);
  const crOptions = useMemo(() => [...new Set(allMonsters.map((m) => m.cr))].sort((a, b) => a - b), [allMonsters]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allMonsters.filter((m) => {
      if (q && !m.name.toLowerCase().includes(q)) return false;
      if (typeFilter && m.type !== typeFilter) return false;
      if (crFilter && String(m.cr) !== crFilter) return false;
      return true;
    });
  }, [allMonsters, search, typeFilter, crFilter]);

  const selected = selectedId ? allMonsters.find((m) => m.id === selectedId) : undefined;

  return (
    <div className="page">
      <button type="button" className="btn" onClick={onBack}>&larr; Back</button>
      <header className="page-intro">
        <p className="eyebrow">Reference</p>
        <h1>Bestiary</h1>
        <p className="lede">
          {SRD_MONSTERS.length} SRD monsters{customMonsters.length > 0 ? ` + ${customMonsters.length} homebrew` : ""}.
          Source: 5e SRD 5.1 (CC-BY-4.0, via the open 5e-bits/5e-database project).
        </p>
      </header>

      <div className="filter-bar">
        <input
          placeholder="Search by name…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label="Search monsters"
        />
        <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
          <option value="">All types</option>
          {monsterTypes.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
        <select value={crFilter} onChange={(e) => setCrFilter(e.target.value)}>
          <option value="">All CRs</option>
          {crOptions.map((cr) => (
            <option key={cr} value={cr}>
              CR {formatMonsterCR(cr)}
            </option>
          ))}
        </select>
      </div>

      <div className="split-pane">
        <div className="split-pane__list" style={{ ...cardRaised, padding: 0 }}>
          {filtered.length === 0 && <p style={{ padding: "0.5rem" }}>No monsters match.</p>}
          {filtered.map((m) => (
            <button
              key={m.id}
              type="button"
              className={`monster-list-btn${m.id === selectedId ? " is-selected" : ""}`}
              onClick={() => setSelectedId(m.id)}
            >
              {m.name} <small style={{ color: "var(--text-dim)" }}>(CR {formatMonsterCR(m.cr)})</small>
              {customMonsterIds.has(m.id) && <small style={{ color: "var(--warning)" }}> (homebrew)</small>}
            </button>
          ))}
        </div>

        {selected ? (
          <MonsterStatblock
            monster={selected}
            bookSource={customMonsters.find((monster) => `custom-${monster.id}` === selected.id)?.bookSource}
          />
        ) : (
          <div style={cardRaised}>
            <p className="lede">Select a monster to view its stat block.</p>
          </div>
        )}
      </div>
    </div>
  );
}
