import type { EffectDuration, EffectDurationUnit } from "shared";
import { durationAmount, makeEffectDuration } from "shared";

/**
 * Pick how long an effect or concentration lasts. "Until removed" clears the duration
 * so older behavior (it stays up until the button) still applies.
 */
export function DurationEditor({
  duration,
  onChange,
  label,
}: {
  duration: EffectDuration | undefined;
  onChange: (next: EffectDuration | undefined) => void;
  label: string;
}) {
  const unit = duration?.unit ?? "";
  const timed = unit === "rounds" || unit === "minutes" || unit === "hours";
  const amount = duration && timed ? durationAmount(duration) : 1;
  const max = unit === "hours" ? 1666 : 9999;

  function choose(next: string) {
    if (next === "") onChange(undefined);
    else if (next === "short-rest" || next === "long-rest") onChange(makeEffectDuration(next));
    else {
      const chosen = next as EffectDurationUnit;
      const keep = duration && duration.unit === chosen ? durationAmount(duration) : 1;
      onChange(makeEffectDuration(chosen, keep));
    }
  }

  return (
    <span style={{ display: "inline-flex", gap: "0.25rem", alignItems: "center" }}>
      <select aria-label={label} value={unit} onChange={(e) => choose(e.target.value)} title="Minutes are 10 rounds. Hours are 600 rounds.">
        <option value="">Until removed</option>
        <option value="rounds">Rounds</option>
        <option value="minutes">Minutes</option>
        <option value="hours">Hours</option>
        <option value="short-rest">Until short rest</option>
        <option value="long-rest">Until long rest</option>
      </select>
      {timed && (
        <input
          aria-label={`${label} amount`}
          type="number"
          min={1}
          max={max}
          value={amount}
          onChange={(e) => {
            if (unit !== "rounds" && unit !== "minutes" && unit !== "hours") return;
            const n = Math.floor(Number(e.target.value));
            if (!Number.isFinite(n) || n < 1) return;
            onChange(makeEffectDuration(unit, Math.min(n, max)));
          }}
          style={{ width: "3.5rem" }}
        />
      )}
    </span>
  );
}
