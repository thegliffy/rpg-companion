import type { CustomContent, CustomItemData, Dnd5eSheetData } from "shared";
import {
  findSrdWeapon,
  findSrdArmor,
  findSrdGear,
  weaponDamageText,
  armorACFormulaText,
  srdArmorToInventoryArmor,
  customItemArmorPayload,
  customItemNotesText,
} from "shared";

export type InventoryItem = Dnd5eSheetData["items"][number];

/**
 * Fields to copy onto an inventory row when its name matches an SRD or custom item.
 * Shared by the edit sheet and the simplified sheet so both resolve weight, armor, and charges
 * the same way. An unmatched name clears a previous armor payload and keeps the player's other fields.
 */
export function itemPatchForName(newName: string, customItems: CustomContent[]): Partial<InventoryItem> {
  const weapon = findSrdWeapon(newName);
  const armor = findSrdArmor(newName);
  const gear = findSrdGear(newName);
  const customItem = customItems.find((item) => item.name.toLowerCase() === newName.trim().toLowerCase());
  if (weapon) {
    return { name: newName, weight: weapon.weight, notes: weaponDamageText(weapon), armor: undefined };
  }
  if (armor) {
    return {
      name: newName,
      weight: armor.weight,
      notes: armorACFormulaText(armor),
      armor: srdArmorToInventoryArmor(armor),
    };
  }
  if (gear) {
    return { name: newName, weight: gear.weight, armor: undefined };
  }
  if (customItem) {
    const data = customItem.data as CustomItemData;
    return {
      name: newName,
      weight: data.weight,
      value: data.value,
      notes: customItemNotesText(customItem),
      abilityBonuses: data.abilityBonuses,
      abilityScoreSetTo: data.abilityScoreSetTo,
      maxCharges: data.maxCharges,
      chargeCost: data.chargeCost,
      chargeRecharge: data.chargeRecharge,
      acBonus: data.acBonus,
      saveBonus: data.saveBonus,
      requiresAttunement: data.requiresAttunement,
      grantedResistances: data.grantedResistances,
      toggledEffect: data.toggledEffect,
      armor: data.kind === "armor" ? customItemArmorPayload(data) : undefined,
    };
  }
  return { name: newName, armor: undefined };
}

export function blankInventoryItem(): InventoryItem {
  return {
    id: `item-${crypto.randomUUID()}`,
    name: "",
    quantity: 1,
    weight: 0,
    notes: "",
    equipped: false,
    abilityBonuses: {},
    abilityScoreSetTo: {},
    maxCharges: 0,
    chargeCost: 1,
    chargeRecharge: "long",
    acBonus: 0,
    saveBonus: 0,
    requiresAttunement: false,
    attuned: false,
    value: 0,
    grantedResistances: [],
    toggledEffect: {
      attackBonus: 0,
      attackDice: "",
      damageBonus: 0,
      damageDice: "",
      damageType: "",
      saveDice: "",
      consumption: "per-hit",
      appliesToSpellAttacks: false,
      acBonus: 0,
      speedBonus: 0,
      speedMultiplier: 1,
      damageTypeOptions: [],
      flySpeed: 0,
    },
  };
}
