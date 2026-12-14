import { useMemo, useState } from "react";
import type { CustomContent, Dnd5eSheetData } from "shared";
import { SRD_SPELLS, DND5E_CLASSES, casterTypeForClass, maxPreparableSpellLevel, customSpellToSrdShape, bookSourceForId } from "shared";
import { LookUpInBooks, ViewInBookLink } from "../BookCitations";
import { modalOverlay as overlayStyle, modalDialog } from "../../styles";
import { SpellRulesText } from "./SpellRulesText";
const dialogStyle = { ...modalDialog, width: "min(720px, 94vw)" };

export function SpellPickerModal({
  characterClass,
  characterLevel,
  currentSpells,
  customSpells,
  onToggle,
  onClose,
  cantripsOnly = false,
  maxPicks,
  extraSpellIds = new Set<string>(),
  classLevels,
}: {
  characterClass: string;
  characterLevel: number;
  currentSpells: Dnd5eSheetData["spells"];
  customSpells: CustomContent[];
  onToggle: (spell: { id: string; name: string; level: number }, adding: boolean) => void;
  onClose: () => void;
  // Pact of the Tome: restrict to cantrips, from any class's spell list (no per-class filter).
  cantripsOnly?: boolean;
  // Pact of the Tome: caps the Book of Shadows at 3 cantrips -- unchecked boxes past the cap
  // are disabled, already-checked ones stay togglable so removal still works.
  maxPicks?: number;
  // Subclass expanded spell list (#104): SRD ids that count as on-list for this character even
  // though the spell's own `classes` doesn't include the chosen class -- e.g. a Hexblade's
  // Shield/Wrathful Smite. Options, not grants; the level cap still applies.
  extraSpellIds?: Set<string>;
  /** When the character has more than one class, spell level caps follow each class's own level. */
  classLevels?: { name: string; level: number }[];
}) {
  const allSpells = useMemo(
    () => [...SRD_SPELLS, ...customSpells.map(customSpellToSrdShape)],
    [customSpells],
  );
  const customSpellIds = new Set(customSpells.map((c) => `custom-${c.id}`));
  const characterClassIsBuiltIn = DND5E_CLASSES.some((c) => c.name.toLowerCase() === characterClass.trim().toLowerCase());
  const defaultClass =
    DND5E_CLASSES.find((c) => c.name.toLowerCase() === characterClass.trim().toLowerCase())?.name ??
    DND5E_CLASSES[0].name;
  const [selectedClass, setSelectedClass] = useState(defaultClass);
  // A custom/homebrew class has no SRD spell-list association, so default to
  // browsing every spell rather than showing an unrelated built-in class's list.
  const [overrideAllClasses, setOverrideAllClasses] = useState(!characterClassIsBuiltIn || cantripsOnly);

  const casterType = casterTypeForClass(selectedClass);
  const classLevel = classLevels && classLevels.length > 1
    ? classLevels.find((entry) => entry.name.toLowerCase() === selectedClass.toLowerCase())?.level ?? 0
    : characterLevel;
  const maxLevel = overrideAllClasses || casterType === "none" ? 9 : maxPreparableSpellLevel(selectedClass, classLevel);

  const eligibleSpells = useMemo(() => {
    const classId = selectedClass.toLowerCase();
    return allSpells.filter((s) => {
      if (cantripsOnly) return s.level === 0;
      const classOk = overrideAllClasses || s.classes.includes(classId) || extraSpellIds.has(s.id);
      const levelOk = s.level === 0 || s.level <= maxLevel;
      return classOk && levelOk;
    });
  }, [allSpells, selectedClass, overrideAllClasses, maxLevel, cantripsOnly, extraSpellIds]);

  const currentIds = new Set(currentSpells.map((s) => s.srdId).filter(Boolean));
  const atCap = maxPicks !== undefined && currentIds.size >= maxPicks;

  const byLevel = useMemo(() => {
    const groups = new Map<number, typeof eligibleSpells>();
    for (const s of eligibleSpells) {
      if (!groups.has(s.level)) groups.set(s.level, []);
      groups.get(s.level)!.push(s);
    }
    return [...groups.entries()].sort((a, b) => a[0] - b[0]);
  }, [eligibleSpells]);

  return (
    <div style={overlayStyle} onClick={onClose}>
      <div style={dialogStyle} onClick={(e) => e.stopPropagation()}>
        <h3>{cantripsOnly ? "Add a cantrip (any class's spell list)" : "Add spells"}</h3>
        {maxPicks !== undefined && (
          <p style={{ margin: "0 0 0.5rem" }}>
            <small>
              {currentIds.size} / {maxPicks} chosen
            </small>
          </p>
        )}
        {!cantripsOnly && (
          <div style={{ display: "flex", gap: "1rem", alignItems: "center", flexWrap: "wrap", marginBottom: "0.75rem" }}>
            <label>
              Class{" "}
              <select value={selectedClass} onChange={(e) => setSelectedClass(e.target.value)}>
                {DND5E_CLASSES.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <input
                type="checkbox"
                checked={overrideAllClasses}
                onChange={(e) => setOverrideAllClasses(e.target.checked)}
              />{" "}
              Show all classes' spells
            </label>
          </div>
        )}

        {!cantripsOnly && casterType === "prepared" && (
          <p>
            <small>
              {DND5E_CLASSES.find((c) => c.name === selectedClass)?.name} prepares from its full spell list —
              check any spell to prepare it.
            </small>
          </p>
        )}
        {casterType === "none" && !overrideAllClasses && (
          <p>
            <small>{selectedClass} has no spellcasting by default. Enable "Show all classes' spells" to browse anyway.</small>
          </p>
        )}

        {byLevel.map(([level, spells]) => (
          <div key={level} style={{ marginBottom: "0.75rem" }}>
            <div style={{ fontWeight: "bold", borderBottom: "1px solid var(--border-subtle)" }}>
              {level === 0 ? "Cantrips" : `Level ${level}`}
            </div>
            {spells.map((s) => (
              <div key={s.id} className="spell-pick">
                <label className="spell-pick__choice">
                  <input
                    type="checkbox"
                    checked={currentIds.has(s.id)}
                    disabled={atCap && !currentIds.has(s.id)}
                    onChange={(e) => onToggle({ id: s.id, name: s.name, level: s.level }, e.target.checked)}
                  />
                  <span className="spell-pick__name">
                    {s.name}
                    {customSpellIds.has(s.id) && <small className="spell-pick__homebrew"> (homebrew)</small>}
                  </span>
                  <small className="spell-pick__school">{s.school}</small>
                </label>
                <LookUpInBooks query={s.name} />
                <ViewInBookLink source={bookSourceForId(customSpells, s.id)} />
                <SpellRulesText spell={s} mode="picker" />
              </div>
            ))}
          </div>
        ))}
        {byLevel.length === 0 && <p>No spells match this class/level.</p>}

        <button type="button" onClick={onClose}>
          Done
        </button>
      </div>
    </div>
  );
}
