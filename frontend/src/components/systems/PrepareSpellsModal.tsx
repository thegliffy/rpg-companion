import { useMemo, useState } from "react";
import type { CustomContent, Dnd5eSheetData, SrdSpell } from "shared";
import { SRD_SPELLS, maxPreparableSpellLevel, maxPreparedSpells, usesSpellbook, normalizeClassId, customSpellToSrdShape, bookSourceForId } from "shared";
import { LookUpInBooks, ViewInBookLink } from "../BookCitations";
import { modalOverlay as overlayStyle, modalDialog } from "../../styles";
import { SpellRulesText } from "./SpellRulesText";
const dialogStyle = { ...modalDialog, width: "min(720px, 94vw)" };

interface Candidate {
  id: string;
  srdId?: string;
  name: string;
  level: number;
}

/** After a long rest: choose which spells a prepared caster has ready for the day. */
export function PrepareSpellsModal({
  sheet,
  onConfirm,
  onClose,
  extraSpellIds = new Set<string>(),
  customSpells = [],
}: {
  sheet: Dnd5eSheetData;
  onConfirm: (spells: Dnd5eSheetData["spells"]) => void;
  onClose: () => void;
  // Subclass expanded spell list (#104) -- on-list for this character despite the spell's own
  // `classes` not naming the class. Ignored for spellbook casters, whose candidates are their
  // own book rather than the class list.
  extraSpellIds?: Set<string>;
  /** Homebrew spells in a wizard's book, so their descriptions resolve the same way SRD spells do. */
  customSpells?: CustomContent[];
}) {
  const cap = maxPreparedSpells(sheet);
  const isSpellbookCaster = usesSpellbook(sheet.class);
  const classId = normalizeClassId(sheet.class);
  const maxLevel = maxPreparableSpellLevel(sheet.class, sheet.level);

  // Spellbook casters (Wizard) are keyed by the spellbook entry's own id (each spell
  // appears once, permanently); divine casters are keyed by the SRD spell id, since
  // their candidate list is the full class list, not a personal set of entries.
  function keyFor(c: Candidate): string {
    return isSpellbookCaster ? c.id : (c.srdId ?? c.id);
  }

  const candidates: Candidate[] = useMemo(() => {
    if (isSpellbookCaster) {
      return sheet.spells.filter((s) => s.level >= 1).map((s) => ({ id: s.id, srdId: s.srdId, name: s.name, level: s.level }));
    }
    return SRD_SPELLS.filter(
      (s) => s.level >= 1 && s.level <= maxLevel && (s.classes.includes(classId) || extraSpellIds.has(s.id)),
    ).map((s) => ({
      id: s.id,
      srdId: s.id,
      name: s.name,
      level: s.level,
    }));
  }, [isSpellbookCaster, sheet.spells, classId, maxLevel, extraSpellIds]);

  const alreadyPrepared = new Set(
    sheet.spells.filter((s) => s.level >= 1 && s.prepared).map((s) => (isSpellbookCaster ? s.id : (s.srdId ?? s.id))),
  );
  const [selected, setSelected] = useState<Set<string>>(alreadyPrepared);

  const rulesById = useMemo(() => {
    const map = new Map<string, SrdSpell>();
    for (const spell of SRD_SPELLS) map.set(spell.id, spell);
    for (const item of customSpells) {
      const shaped = customSpellToSrdShape(item);
      map.set(shaped.id, shaped);
    }
    return map;
  }, [customSpells]);

  function rulesFor(c: Candidate): SrdSpell | undefined {
    return rulesById.get(c.srdId ?? c.id);
  }

  const byLevel = useMemo(() => {
    const groups = new Map<number, Candidate[]>();
    for (const c of candidates) {
      if (!groups.has(c.level)) groups.set(c.level, []);
      groups.get(c.level)!.push(c);
    }
    return [...groups.entries()].sort((a, b) => a[0] - b[0]);
  }, [candidates]);

  function toggle(key: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        if (next.size >= cap) return prev;
        next.add(key);
      }
      return next;
    });
  }

  function confirm() {
    const cantrips = sheet.spells.filter((s) => s.level === 0);
    if (isSpellbookCaster) {
      // Spellbook casters keep every spellbook entry -- only the prepared flag changes.
      const rest = sheet.spells
        .filter((s) => s.level >= 1)
        .map((s) => ({ ...s, prepared: selected.has(s.id) }));
      onConfirm([...cantrips, ...rest]);
    } else {
      // Divine casters re-derive their day's preparation list from the full class list.
      const chosen = candidates.filter((c) => selected.has(keyFor(c)));
      const rest = chosen.map((c, i) => ({
        id: `spell-${crypto.randomUUID()}-${i}`,
        srdId: c.srdId,
        name: c.name,
        level: c.level,
        prepared: true,
        atWill: false,
      }));
      onConfirm([...cantrips, ...rest]);
    }
  }

  return (
    <div style={overlayStyle} onClick={onClose}>
      <div style={dialogStyle} onClick={(e) => e.stopPropagation()}>
        <h3>Prepare spells</h3>
        <p>
          <small>
            {isSpellbookCaster
              ? "Choose which spellbook spells are prepared today."
              : `${sheet.class} prepares from its full spell list.`}
          </small>
        </p>
        <p>
          {selected.size} / {cap} prepared
        </p>
        {byLevel.map(([level, spells]) => (
          <div key={level} style={{ marginBottom: "0.75rem" }}>
            <div style={{ fontWeight: "bold", borderBottom: "1px solid var(--border-subtle)" }}>Level {level}</div>
            {spells.map((c) => {
              const key = keyFor(c);
              const rules = rulesFor(c);
              return (
                <div key={c.id} className="spell-pick">
                  <label className="spell-pick__choice">
                    <input
                      type="checkbox"
                      checked={selected.has(key)}
                      disabled={!selected.has(key) && selected.size >= cap}
                      onChange={() => toggle(key)}
                    />
                    <span className="spell-pick__name">{c.name}</span>
                  </label>
                  <LookUpInBooks query={c.name} />
                  <ViewInBookLink source={bookSourceForId(customSpells, c.srdId)} />
                  {rules && <SpellRulesText spell={rules} mode="picker" />}
                </div>
              );
            })}
          </div>
        ))}
        {byLevel.length === 0 && <p>No eligible spells.</p>}
        <button type="button" onClick={onClose} style={{ marginRight: "0.5rem" }}>
          Cancel
        </button>
        <button type="button" onClick={confirm}>
          Confirm
        </button>
      </div>
    </div>
  );
}
