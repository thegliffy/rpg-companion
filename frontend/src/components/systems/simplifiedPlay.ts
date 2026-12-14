import type { Dispatch, SetStateAction } from "react";
import type {
  Character,
  ClassLevel,
  CustomContent,
  D20Context,
  Dnd5eAbility,
  Dnd5eCondition,
  Dnd5eSheetData,
  HitDicePool,
  LevelUpSummary,
  MartialResourceKey,
  MartialResourcePool,
  PactMagicSlots,
  RollMode,
  SrdInvocation,
} from "shared";

export type SheetAutosaveStatus = "idle" | "pending" | "saving" | "saved" | "error";

/**
 * Everything the simplified sheet renders with. The values and callbacks are the edit sheet's
 * own state — this layout does not keep a second copy of HP, spells, or the save pipeline.
 */
export interface Dnd5eSimplifiedPlay {
  character: Character;
  onSaved: (character: Character) => void;
  sheet: Dnd5eSheetData;
  setSheet: Dispatch<SetStateAction<Dnd5eSheetData>>;
  set: <K extends keyof Dnd5eSheetData>(key: K, value: Dnd5eSheetData[K]) => void;
  readOnly: boolean;
  isOwner: boolean;
  name: string;
  setName: (value: string) => void;

  hpCurrent: string;
  setHpCurrent: (value: string) => void;
  hpMax: string;
  setHpMax: (value: string) => void;
  hpAmount: string;
  setHpAmount: (value: string) => void;
  hpWasCrit: boolean;
  setHpWasCrit: (value: boolean) => void;
  hpMessage: string | null;
  setHpMessage: (value: string | null) => void;
  hpNumbers: () => { current: number; max: number };
  storedHpMax: number;
  takeDamage: () => void;
  heal: () => void;
  applyHealAmount: (amount: number) => string;

  rollMode: RollMode;
  setRollMode: (mode: RollMode) => void;
  spendInspiration: boolean;
  setSpendInspiration: (value: boolean) => void;
  rollResults: Record<string, string>;
  rollCheck: (key: string, bonus: number, label: string, context: D20Context, extraDice?: string[]) => void;
  setInspirationGranted: (value: boolean) => void;
  spendInspirationToken: () => void;
  setAbility: (ability: Dnd5eAbility, raw: string) => void;
  toggleSaveProf: (ability: Dnd5eAbility) => void;
  toggleSkillProf: (skillId: string) => void;
  toggleCondition: (condition: Dnd5eCondition) => void;

  deathSaveBusy: boolean;
  deathSaveMessage: string | null;
  rollDeathSave: () => void;
  setStatus: (status: Dnd5eSheetData["status"]) => void;
  reactivate: () => void;
  statusBusy: boolean;

  concentrationDamage: string;
  setConcentrationDamage: (value: string) => void;
  concentrationMessage: string | null;
  concentrationBusy: boolean;
  durationNotice: string | null;
  setDurationNotice: (value: string | null) => void;
  breakConcentration: (reason: string) => void;
  rollConcentrationSave: () => void;

  restDiceCount: number;
  setRestDiceCount: (value: number) => void;
  restDieSides: number | null;
  setRestDieSides: (value: number | null) => void;
  restBusy: boolean;
  restMessage: string | null;
  shortRest: () => void;
  longRest: () => void;
  hitDiceGroups: HitDicePool[];
  hitDiceLabel: string;

  martialPools: MartialResourcePool[];
  martialLines: string[];
  useMartialResource: (pool: MartialResourcePool, amount?: number) => void;
  resetMartialResource: (key: MartialResourceKey) => void;
  chargeSpendAmounts: Record<string, string>;
  setChargeSpend: (itemId: string, value: string) => void;

  totalExtraCritDice: number;
  suggestedCritThreshold: number;
  resistancesText: string;
  setResistancesText: (value: string) => void;

  classList: ClassLevel[];
  casterType: "prepared" | "known" | "pact" | "none";
  slotsExpected: Record<number, number>;
  pactExpected: PactMagicSlots | null;
  knownExpected: number | null;
  cantripsExpected: number | null;
  customSpells: CustomContent[];
  customItems: CustomContent[];
  customFeats: CustomContent[];
  customClasses: CustomContent[];
  customRaces: CustomContent[];
  customSubraces: CustomContent[];
  customSubclasses: CustomContent[];
  subclassExtraSpellIds: Set<string>;
  isWizardCaster: boolean;
  isDruid: boolean;
  isWarlock: boolean;
  warlockLevel: number;
  showFamiliar: boolean;
  showCompanion: boolean;
  isChainPact: boolean;
  hasChainMasterVoice: boolean;
  hasThirstingBlade: boolean;
  hasLifedrinker: boolean;
  hasBookOfAncientSecrets: boolean;
  knownInvocationNames: Set<string>;
  chooseSubclass: (className: string, name: string) => void;
  changePactBoon: (boon: Dnd5eSheetData["pactBoon"]) => void;
  createPactWeapon: () => void;
  addArcanumTier: (spellLevel: 6 | 7 | 8 | 9) => void;
  updateArcanum: (index: number, patch: Partial<Dnd5eSheetData["mysticArcanum"][number]>) => void;
  addInvocation: (invocation: SrdInvocation) => void;
  removeFeat: (feat: Dnd5eSheetData["feats"][number]) => void;

  openSpellPicker: () => void;
  openFeatPicker: () => void;
  openInvocationPicker: () => void;

  levelUp: () => void;
  levelUpBefore: Dnd5eSheetData | null;
  levelUpOpen: boolean;
  setLevelUpOpen: (open: boolean) => void;
  levelUpChoosing: boolean;
  levelUpSummary: LevelUpSummary | null;
  levelUpSteps: { id: string; label: string; status: "done" | "current" | "upcoming" }[];
  levelUpFanfare: boolean;
  levelUpError: string | null;
  levelUpBusy: boolean;
  levelUpHitDie: number;
  levelUpAverageGain: number | null;
  levelUpClassPending: boolean;
  levelUpPending: boolean;
  dismissLevelUp: () => void;
  finishLevelUp: () => void;
  commitClassLevel: (className: string) => void;
  resolveLevelUpHp: (method: "roll" | "average") => void;
  newClassName: string;
  setNewClassName: (name: string) => void;
  asiPending: boolean;
  asiMode: "single" | "double" | "feat";
  setAsiMode: (mode: "single" | "double" | "feat") => void;
  asiChoiceA: Dnd5eAbility;
  setAsiChoiceA: (ability: Dnd5eAbility) => void;
  asiChoiceB: Dnd5eAbility;
  setAsiChoiceB: (ability: Dnd5eAbility) => void;
  applyAsi: () => void;
  wizardSpellbookPending: boolean;
  wizardLevel: number;
  openWizardSpellbook: () => void;
  invocationLevelUpPending: boolean;
  openLevelUpInvocation: () => void;
  pactBoonLevelUpPending: boolean;
  featPickerContext: "standalone" | "asi" | null;
  accent: string | null;

  autosaveStatus: SheetAutosaveStatus;
  autosaveError: string | null;
  saveBlocked: boolean;
  retrySave: () => void;
  error: string | null;

  shareToken: string | null;
  shareBusy: boolean;
  shareCopied: boolean;
  createShareLink: () => void;
  revokeShareLink: () => void;
  copyShareLink: (token: string) => void;
  shareUrl: (token: string) => string;
}
