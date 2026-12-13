import { adjustHpMax, movementAdjustment, situationalConditionNotes, type ConditionSource } from "shared";

function rollTagClass(tag: string): string {
  if (tag.startsWith("Adv:")) return "roll-tag roll-tag--adv";
  if (tag.startsWith("Cancels")) return "roll-tag roll-tag--cancel";
  if (tag.startsWith("Auto-fail")) return "roll-tag roll-tag--fail";
  return "roll-tag";
}

/** Reason chips for a roll or a derived stat, e.g. "Disadv: Poisoned". */
export function RollTags({ tags, className }: { tags: readonly string[]; className?: string }) {
  if (tags.length === 0) return null;
  return (
    <span className={className ? `roll-tags ${className}` : "roll-tags"}>
      {tags.map((tag) => (
        <span key={tag} className={rollTagClass(tag)} data-roll-tag={tag}>
          {tag}
        </span>
      ))}
    </span>
  );
}

/** Speed and hit-point consequences, plus condition effects the sheet cannot apply on its own. */
export function ConditionEffectNotes({ source, baseHpMax }: { source: ConditionSource; baseHpMax: number }) {
  const hp = adjustHpMax(baseHpMax, source.exhaustionLevel);
  const tags = [...movementAdjustment(source).tags, ...(hp.tag ? [hp.tag] : [])];
  const notes = situationalConditionNotes(source.conditions, source.exhaustionLevel);
  if (tags.length === 0 && notes.length === 0) return null;
  return (
    <div className="condition-effects">
      <RollTags tags={tags} />
      {notes.map((note) => (
        <p key={note} className="condition-note">
          {note}
        </p>
      ))}
    </div>
  );
}
