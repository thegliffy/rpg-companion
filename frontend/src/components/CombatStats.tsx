import NumberFlow from "@number-flow/react";

const timing = { duration: 320, easing: "cubic-bezier(.2,.8,.25,1)" };

export function CombatNumber({ value }: { value?: number | null }) {
  if (value == null) return <>?</>;
  return (
    <NumberFlow
      value={value}
      format={{ useGrouping: false }}
      style={{ fontVariantNumeric: "tabular-nums" }}
      transformTiming={timing}
      spinTiming={timing}
      opacityTiming={{ duration: 140 }}
      respectMotionPreference
    />
  );
}

export function HealthMeter({ current, max }: { current?: number | null; max?: number | null }) {
  if (current == null || max == null || max <= 0) return null;
  const ratio = Math.min(1, Math.max(0, current / max));
  return (
    <div className="health-meter" aria-hidden="true">
      <span style={{
        transform: `scaleX(${ratio})`,
        backgroundColor: ratio <= 0.25 ? "var(--danger)" : ratio <= 0.5 ? "var(--accent)" : "var(--success)",
      }} />
    </div>
  );
}
