import { useCallback, useEffect, useRef } from "react";
import type { EncounterSnapshot } from "shared";
import { combatRoundsAdvanced, type RoundAnchor } from "shared";
import * as encountersApi from "../api/encounters";
import { useCampaignRoom, useSocketEvent } from "../socket/useSocketEvent";

/**
 * Calls `onAdvance` with how many combat rounds just elapsed.
 *
 * The initiative tracker advances a round when the turn wraps (`advanceTurn`),
 * then broadcasts `initiative:updated`. Campaign encounters go to the campaign
 * room; personal encounters go to the owner's user room. This watches the open
 * sheet, baselines the current round, and only ticks a later round of the same
 * encounter — HP edits and stale saves do not expire a spell.
 */
export function useEncounterRoundAdvance(
  campaignId: number | null,
  onAdvance: (rounds: number) => void,
  enabled = true,
) {
  const onAdvanceRef = useRef(onAdvance);
  onAdvanceRef.current = onAdvance;
  const anchorRef = useRef<RoundAnchor | null>(null);
  const seededRef = useRef(false);
  const pendingRef = useRef<EncounterSnapshot | null>(null);

  useCampaignRoom(enabled ? campaignId : null);

  const apply = useCallback((snapshot: EncounterSnapshot) => {
    if (snapshot.campaignId !== campaignId) return;
    const tick = combatRoundsAdvanced(anchorRef.current, snapshot);
    anchorRef.current = tick.anchor;
    if (tick.advanced > 0) onAdvanceRef.current(tick.advanced);
  }, [campaignId]);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    seededRef.current = false;
    pendingRef.current = null;
    anchorRef.current = null;
    encountersApi
      .getEncounter(campaignId)
      .then((enc) => {
        if (cancelled) return;
        anchorRef.current = enc?.isActive ? { encounterId: enc.id, round: enc.round } : null;
        seededRef.current = true;
        const pending = pendingRef.current;
        pendingRef.current = null;
        if (pending) apply(pending);
      })
      .catch(() => {
        if (cancelled) return;
        seededRef.current = true;
        const pending = pendingRef.current;
        pendingRef.current = null;
        if (pending) apply(pending);
      });
    return () => {
      cancelled = true;
    };
  }, [campaignId, enabled, apply]);

  const onEvent = useCallback(
    (snapshot: EncounterSnapshot) => {
      if (!enabled) return;
      if (!seededRef.current) {
        pendingRef.current = snapshot;
        return;
      }
      apply(snapshot);
    },
    [enabled, apply],
  );

  useSocketEvent<EncounterSnapshot>("initiative:updated", onEvent, enabled);
}
