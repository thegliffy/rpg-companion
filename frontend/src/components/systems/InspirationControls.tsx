/** DM-granted Inspiration (PHB): one token. The diamond records whether the character has it.
 * "Use Inspiration" spends it on the next d20 for advantage, then the sheet clears the token. */

export function InspirationToggle({
  value,
  onChange,
  disabled,
  variant,
}: {
  value: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  variant: "stat" | "vital" | "paper";
}) {
  const title = value
    ? "Inspiration is granted. Spend it on an attack roll, ability check, or saving throw for advantage."
    : "No inspiration. Turn this on when the DM grants it. A character can hold only one.";
  const mark = value ? "◆" : "◇";
  const className =
    variant === "vital"
      ? `vital inspiration-toggle${value ? " is-on" : ""}`
      : variant === "paper"
        ? `ts-prof-badge ts-inspiration${value ? " is-on" : ""}`
        : `stat-cell inspiration-toggle${value ? " is-on" : ""}`;
  const valueClass = variant === "paper" ? "ts-value" : variant === "vital" ? "vital__value" : "stat-cell__value";
  const labelClass = variant === "paper" ? "ts-label" : variant === "vital" ? "vital__label" : "stat-cell__label";

  return (
    <button
      type="button"
      className={className}
      aria-pressed={value}
      aria-label={value ? "Inspiration granted" : "Inspiration off"}
      title={title}
      disabled={disabled}
      onClick={() => onChange(!value)}
    >
      <span className={valueClass} aria-hidden="true">
        {mark}
      </span>
      <span className={labelClass}>Inspiration</span>
    </button>
  );
}

export function UseInspirationCheckbox({
  checked,
  onChange,
  hint,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  /** Overrides the default spend explanation, e.g. Eldritch Blast's first beam. */
  hint?: string;
}) {
  return (
    <label
      className="use-inspiration"
      title={
        hint ??
        "Spend Inspiration on this roll. It is made with advantage, then the token clears. Advantage still cancels disadvantage."
      }
    >
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      Use Inspiration
    </label>
  );
}
