import type { ReactNode } from "react";
import type { SrdSpell } from "shared";
import { withSpellRules } from "shared/spell-rules";

/** First readable sentence of a spell's rules text, for the collapsed summary. */
function descriptionPreview(text: string): string {
  const first = text
    .split("\n\n")[0]
    ?.replace(/^#+\s*/, "")
    .replace(/\*/g, "")
    .replace(/\|/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!first) return "";
  if (first.length <= 160) return first;
  const cut = first.slice(0, 157);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > 80 ? cut.slice(0, lastSpace) : cut).trim()}...`;
}

function componentLine(spell: SrdSpell): string | undefined {
  const c = spell.components;
  if (!c || (!c.verbal && !c.somatic && !c.material)) return undefined;
  const parts: string[] = [];
  if (c.verbal) parts.push("V");
  if (c.somatic) parts.push("S");
  if (c.material) parts.push("M");
  const letters = parts.join(", ");
  if (!c.material || !c.materialCost) {
    return c.materialConsumed ? `Components: ${letters} (consumed)` : `Components: ${letters}`;
  }
  const consumed = c.materialConsumed ? "; consumed" : "";
  return `Components: ${letters} (${c.materialCost}${consumed})`;
}

function tagLine(spell: SrdSpell): string {
  const save =
    spell.saveAbility === undefined
      ? ""
      : `${spell.saveAbility.toUpperCase()} save${
          spell.saveEffect === "half"
            ? " (half on success)"
            : spell.saveEffect === "negates"
              ? " (negates on success)"
              : ""
        }`;
  return [
    spell.ritual ? "Ritual" : "",
    spell.concentration ? "Concentration" : "",
    save,
    spell.areaOfEffect ?? "",
    spell.conditionImposed ? `imposes ${spell.conditionImposed}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

function RichText({ text }: { text: string }) {
  const nodes: ReactNode[] = [];
  const re = /\*\*\*(.+?)\*\*\*|\*\*(.+?)\*\*/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let key = 0;
  while ((match = re.exec(text))) {
    if (match.index > last) nodes.push(text.slice(last, match.index));
    const bold = match[1] ?? match[2] ?? "";
    nodes.push(<strong key={key}>{bold}</strong>);
    key += 1;
    last = match.index + match[0].length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return <>{nodes}</>;
}

function SpellTable({ rows }: { rows: string[][] }) {
  const [header, ...body] = rows;
  if (!header || header.length === 0) return null;
  return (
    <table>
      <thead>
        <tr>
          {header.map((cell, i) => (
            <th key={i}>
              <RichText text={cell} />
            </th>
          ))}
        </tr>
      </thead>
      {body.length > 0 && (
        <tbody>
          {body.map((row, r) => (
            <tr key={r}>
              {row.map((cell, c) => (
                <td key={c}>
                  <RichText text={cell} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      )}
    </table>
  );
}

function SpellProse({ text }: { text: string }) {
  const blocks = text.split("\n\n").map((block) => block.trim()).filter(Boolean);
  return (
    <div className="spell-rules__prose">
      {blocks.map((block, i) => {
        const lines = block.split("\n").map((line) => line.trim()).filter(Boolean);
        if (lines.length > 0 && lines.every((line) => line.startsWith("|"))) {
          const rows = lines
            .filter((line) => !/^[\s|:-]+$/.test(line))
            .map((line) =>
              line
                .replace(/^\|/, "")
                .replace(/\|$/, "")
                .split("|")
                .map((cell) => cell.trim()),
            );
          return <SpellTable key={i} rows={rows} />;
        }
        if (lines.length > 0 && lines.every((line) => line.startsWith("- "))) {
          return (
            <ul key={i}>
              {lines.map((line, j) => (
                <li key={j}>
                  <RichText text={line.slice(2)} />
                </li>
              ))}
            </ul>
          );
        }
        if (lines.length === 1 && lines[0].startsWith("#")) {
          return (
            <p key={i} className="spell-rules__heading">
              <strong>{lines[0].replace(/^#+\s*/, "")}</strong>
            </p>
          );
        }
        return (
          <p key={i}>
            <RichText text={lines.join(" ")} />
          </p>
        );
      })}
    </div>
  );
}

/** Expandable SRD (or custom) rules text. Collapsed summaries show the opening sentence so a
 * list of spells can be scanned without opening every entry. */
export function SpellRulesText({ spell, mode }: { spell: SrdSpell; mode: "sheet" | "picker" }) {
  const full = withSpellRules(spell);
  const components = componentLine(full);
  const tags = tagLine(full);
  if (!full.description && !full.higherLevel && !components && !tags) return null;
  const preview = full.description ? descriptionPreview(full.description) : "";
  const stats = [full.school, full.castingTime, full.range, full.duration].filter(Boolean).join(" · ");

  return (
    <details className={`spell-rules spell-rules--${mode}`}>
      <summary>
        Description
        {preview && <span className="spell-rules__preview">{preview}</span>}
      </summary>
      <div className="spell-rules__body">
        {stats && <p className="spell-rules__meta">{stats}</p>}
        {tags && <p className="spell-rules__meta">{tags}</p>}
        {components && <p className="spell-rules__meta">{components}</p>}
        {full.description && <SpellProse text={full.description} />}
        {full.higherLevel && (
          <p className="spell-rules__higher">
            <strong>At higher levels. </strong>
            <RichText text={full.higherLevel} />
          </p>
        )}
      </div>
    </details>
  );
}
