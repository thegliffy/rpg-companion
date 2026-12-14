/** One spell-slot row on a 5e sheet. `pool` is omitted on older rows, which are spell slots. */
export type SpellSlotRow = {
  level: number;
  available: number;
  total?: number;
  pool?: "spell" | "pact" | string;
};

/**
 * The slot a cast should spend. Prefers the chosen level in the spell pool, then a pact slot
 * of that level, then the lowest slot that can actually pay for the spell. Returns the same
 * array reference when nothing can be spent, so callers can skip a no-op save.
 */
export function spendSpellSlot<T extends SpellSlotRow>(slots: T[], spellLevel: number, chosenLevel: number): T[] {
  const candidates = slots
    .filter((slot) => slot.level >= spellLevel && slot.available > 0)
    .slice()
    .sort((a, b) => a.level - b.level);
  if (candidates.length === 0) return slots;
  const spellSlot = candidates.find((slot) => slot.level === chosenLevel && (slot.pool ?? "spell") === "spell");
  const pactSlot = candidates.find((slot) => slot.level === chosenLevel && slot.pool === "pact");
  const target = spellSlot ?? pactSlot ?? candidates[0];
  if (!target) return slots;
  return slots.map((slot) =>
    slot.level === target.level && (slot.pool ?? "spell") === (target.pool ?? "spell")
      ? { ...slot, available: slot.available - 1 }
      : slot,
  );
}
