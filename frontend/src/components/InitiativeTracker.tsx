import { motion, useReducedMotion } from "motion/react";
import { CombatNumber, HealthMeter } from "./CombatStats";
import { useEffect, useState, type FormEvent } from "react";
import type { EncounterSnapshot, CampaignRole } from "shared";
import * as encountersApi from "../api/encounters";
import { useAuth } from "../context/AuthContext";
import { useCampaignRoom, useSocketEvent } from "../socket/useSocketEvent";
import { cardRaised } from "../styles";
import { RandomEncounterPanel } from "./RandomEncounterPanel";
import { useCustomContent } from "../hooks/useCustomContent";
import { bookSourceByName } from "shared";
import { LookUpInBooks, ViewInBookLink } from "./BookCitations";

export function InitiativeTracker({
  campaignId,
  role,
  onOpenMonster,
}: {
  campaignId: number | null;
  role: CampaignRole | null;
  onOpenMonster?: (monsterId: string) => void;
}) {
  const reducedMotion = useReducedMotion();
  const { user } = useAuth();
  const { items: customItems } = useCustomContent();
  const [encounter, setEncounter] = useState<EncounterSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [generatorOpen, setGeneratorOpen] = useState(false);
  const isDM = campaignId === null || role === "dm";
  const showGenerator = campaignId === null ? user?.role === "dm" || user?.role === "admin" : role === "dm";

  const [name, setName] = useState("");
  const [initiative, setInitiative] = useState("");
  const [hp, setHp] = useState("");

  useEffect(() => {
    encountersApi
      .getEncounter(campaignId)
      .then(setEncounter)
      .catch((err) => setError(err.message));
  }, [campaignId]);

  useCampaignRoom(campaignId);
  useSocketEvent<EncounterSnapshot>("initiative:updated", setEncounter, campaignId !== null);

  async function guard(action: () => Promise<EncounterSnapshot>) {
    try {
      const result = await action();
      setEncounter(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed");
    }
  }

  async function handleAddCombatant(e: FormEvent) {
    e.preventDefault();
    await guard(() =>
      encountersApi.addCombatant(campaignId, {
        name,
        initiative: Number(initiative),
        hpCurrent: hp === "" ? null : Number(hp),
        hpMax: hp === "" ? null : Number(hp),
      }),
    );
    setName("");
    setInitiative("");
    setHp("");
  }

  return (
    <div style={cardRaised}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: "0.75rem", alignItems: "center" }}>
        <h2 style={{ marginTop: 0 }}>Initiative Tracker</h2>
        {showGenerator && (
          <button type="button" onClick={() => setGeneratorOpen(true)}>
            Random encounter
          </button>
        )}
      </div>
      {generatorOpen && (
        <RandomEncounterPanel
          campaignId={campaignId}
          onClose={() => setGeneratorOpen(false)}
          onSent={setEncounter}
          onOpenMonster={onOpenMonster}
        />
      )}
      {error && <p style={{ color: "var(--danger)" }}>{error}</p>}

      {!encounter || !encounter.isActive ? (
        isDM ? (
          <button onClick={() => guard(() => encountersApi.startEncounter(campaignId))}>Start encounter</button>
        ) : (
          <p>No active encounter.</p>
        )
      ) : (
        <div>
          <p>
            {encounter.name} &mdash; Round <CombatNumber value={encounter.round} />
          </p>
          <ol className="turn-order">
            {encounter.combatants.map((c, index) => (
              <motion.li
                layout={reducedMotion ? false : "position"}
                transition={{ layout: { type: "spring", stiffness: 440, damping: 39 } }}
                aria-current={index === encounter.currentTurnIndex ? "step" : undefined}
                key={c.id}
                style={{
                  fontWeight: index === encounter.currentTurnIndex ? "bold" : "normal",
                }}
              >
                {c.name} <LookUpInBooks query={c.name} /> <ViewInBookLink source={bookSourceByName(customItems, c.name)} /> (init{" "}
                {isDM ? (
                  <button
                    style={{ padding: "0 2px", background: "none", border: "none", cursor: "pointer", font: "inherit", color: "var(--accent)" }}
                    title="Roll initiative (d20 + this character's initiative modifier)"
                    onClick={() => guard(() => encountersApi.rollInitiative(c.id))}
                  >
                    {c.initiative}
                  </button>
                ) : (
                  c.initiative
                )}
                ) &mdash; HP <CombatNumber value={c.hpCurrent} />/{c.hpMax ?? "?"}
                {c.conditions.length > 0 && (
                  <em>
                    {" ["}
                    {c.conditions.map((condition) => (
                      <span key={condition}>
                        {condition} <LookUpInBooks query={condition} />{" "}
                      </span>
                    ))}
                    ]
                  </em>
                )}
                {isDM && (
                  <>
                    {" "}
                    <button
                      onClick={() =>
                        guard(() => encountersApi.updateCombatant(c.id, { hpCurrent: (c.hpCurrent ?? 0) - 1 }))
                      }
                    >
                      -1 HP
                    </button>
                    <button onClick={() => guard(() => encountersApi.removeCombatant(c.id))}>Remove</button>
                  </>
                )}
                <HealthMeter current={c.hpCurrent} max={c.hpMax} />
              </motion.li>
            ))}
          </ol>

          {isDM && (
            <>
              <button onClick={() => guard(() => encountersApi.advanceTurn(campaignId))}>Next turn</button>
              <button onClick={() => guard(() => encountersApi.endEncounter(campaignId))}>End encounter</button>

              <form onSubmit={handleAddCombatant}>
                <input placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} required />
                <input
                  placeholder="Initiative"
                  type="number"
                  value={initiative}
                  onChange={(e) => setInitiative(e.target.value)}
                  required
                />
                <input placeholder="HP" type="number" value={hp} onChange={(e) => setHp(e.target.value)} />
                <button type="submit">Add combatant</button>
              </form>
            </>
          )}
        </div>
      )}
    </div>
  );
}
