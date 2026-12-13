import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  customClassDataSchema,
  customFeatDataSchema,
  customItemDataSchema,
  customMonsterDataSchema,
  customSpellDataSchema,
} from "shared";
import type { GrimoireEntry } from "./client.js";
import { mapGrimoireEntry } from "./mapper.js";

function entry(partial: Partial<GrimoireEntry> & Pick<GrimoireEntry, "content_type" | "name">): GrimoireEntry {
  return {
    entry_id: partial.entry_id ?? partial.name.toLowerCase().replace(/\s+/g, "-"),
    source: partial.source,
    name: partial.name,
    content_type: partial.content_type,
    data: partial.data ?? {},
  };
}

function mapped(row: GrimoireEntry, resolved = new Map<string, GrimoireEntry>()) {
  const result = mapGrimoireEntry(row, resolved);
  assert.equal(result.ok, true, result.ok ? "" : `${result.error} (${result.warnings.join("; ")})`);
  if (!result.ok) throw new Error("unreachable");
  return result.item;
}

describe("Grimoire spell mapper", () => {
  it("maps SRD spell fields, components, classes, and a save", () => {
    const item = mapped(entry({
      content_type: "spell",
      name: "Fireball",
      data: {
        level: 3,
        school: "Evocation",
        casting_time: "1 action",
        range: "150 feet",
        components: "V, S, M (a tiny ball of bat guano and sulfur)",
        duration: "Instantaneous",
        concentration: false,
        ritual: false,
        classes: "Sorcerer, Wizard",
        description: "Each creature in a 20-foot-radius sphere must make a Dexterity saving throw. A target takes 8d6 fire damage on a failed save.",
      },
    }));
    assert.equal(customSpellDataSchema.safeParse(item.data).success, true);
    const data = item.data as {
      level: number;
      school: string;
      classes: string[];
      components: { verbal: boolean; somatic: boolean; material: boolean; materialCost: string };
      saveAbility?: string;
      damageDice?: string;
      damageType?: string;
    };
    assert.equal(data.level, 3);
    assert.equal(data.school, "Evocation");
    assert.deepEqual(data.classes, ["sorcerer", "wizard"]);
    assert.equal(data.components.verbal, true);
    assert.equal(data.components.somatic, true);
    assert.equal(data.components.material, true);
    assert.match(data.components.materialCost, /bat guano/);
    assert.equal(data.saveAbility, "dex");
    assert.equal(data.damageDice, "8d6");
    assert.equal(data.damageType, "fire");
  });

  it("marks consumed material components and truncates an over-long description", () => {
    const item = mapped(entry({
      content_type: "spell",
      name: "Revivify",
      data: {
        level: 3,
        components: "V, S, M (diamonds worth 300 gp, which the spell consumes)",
        description: "B".repeat(5000),
      },
    }));
    const data = item.data as { description: string; components: { materialConsumed: boolean } };
    assert.ok(data.description.length <= 4000);
    assert.equal(data.description.endsWith("…"), true);
    assert.equal(data.components.materialConsumed, true);
    assert.match(item.warnings.join("\n"), /Truncated description/);
  });

  it("truncates an over-long name instead of failing", () => {
    const item = mapped(entry({ content_type: "spell", name: "N".repeat(80), data: { level: 0, description: "A cantrip." } }));
    assert.ok(item.name.length <= 60);
    assert.match(item.warnings.join("\n"), /Truncated name/);
  });
});

describe("Grimoire item mappers", () => {
  it("maps a weapon, armor, and gear", () => {
    const sword = mapped(entry({
      content_type: "item",
      name: "Longsword",
      data: {
        category: "Weapon",
        cost: "15 GP",
        weight: 3,
        weapon_type: "Martial melee",
        damage: "1d8 slashing",
        properties: "Versatile (1d10)",
        description: "A straight blade.",
      },
    }));
    assert.equal(customItemDataSchema.safeParse(sword.data).success, true);
    const swordData = sword.data as { kind: string; value: number; damageDice: string; damageType: string; properties: string[]; weight: number };
    assert.equal(swordData.kind, "weapon");
    assert.equal(swordData.value, 15);
    assert.equal(swordData.weight, 3);
    assert.equal(swordData.damageDice, "1d8");
    assert.equal(swordData.damageType, "slashing");
    assert.ok(swordData.properties.some((prop) => prop.startsWith("Versatile")));
    assert.ok(swordData.properties.includes("Martial melee"));

    const mail = mapped(entry({
      content_type: "item",
      name: "Chain Mail",
      data: {
        category: "Heavy armor",
        cost: "75 GP",
        weight: 55,
        armor_class: "16",
        strength: 13,
        stealth: "Disadvantage",
        description: "Made of interlocking rings.",
      },
    }));
    const mailData = mail.data as { kind: string; baseAC: number; dexBonus: boolean; armorCategory: string; stealthDisadvantage: boolean; description: string };
    assert.equal(mailData.kind, "armor");
    assert.equal(mailData.baseAC, 16);
    assert.equal(mailData.dexBonus, false);
    assert.equal(mailData.armorCategory, "heavy");
    assert.equal(mailData.stealthDisadvantage, true);
    assert.match(mailData.description, /Strength requirement: 13/);
    assert.match(mail.warnings.join("\n"), /Strength requirement/);

    const rations = mapped(entry({
      content_type: "item",
      name: "Rations",
      data: { category: "Adventuring Gear", cost: "5 SP", weight: 2, description: "A day's food." },
    }));
    const rationData = rations.data as { kind: string; value: number };
    assert.equal(rationData.kind, "gear");
    assert.equal(rationData.value, 0.5);
  });

  it("maps a magic item", () => {
    const item = mapped(entry({
      content_type: "magic_item",
      name: "Wand of Magic Missiles",
      data: { item_type: "Wand", rarity: "Uncommon", attunement: false, description: "This wand has 7 charges." },
    }));
    const data = item.data as { kind: string; category: string; rarity: string; requiresAttunement: boolean };
    assert.equal(item.type, "item");
    assert.equal(data.kind, "magic");
    assert.equal(data.category, "Wand");
    assert.equal(data.rarity, "Uncommon");
    assert.equal(data.requiresAttunement, false);

    const attuned = mapped(entry({
      content_type: "magic_item",
      name: "Cloak of Protection",
      data: { item_type: "Wondrous item", rarity: "Uncommon", attunement: true, description: "You gain a +1 bonus." },
    }));
    assert.equal((attuned.data as { requiresAttunement: boolean }).requiresAttunement, true);
  });
});

describe("Grimoire monster mapper", () => {
  const description = [
    "***Amphibious.*** The monster can breathe air and water.",
    "",
    "### Actions",
    "***Bite.*** Melee Weapon Attack: +7 to hit, reach 5 ft., one target. Hit: 10 (2d6 + 3) piercing damage.",
    "",
    "### Reactions",
    "***Parry.*** The monster adds 2 to its AC against one melee attack.",
    "",
    "### Legendary Actions",
    "The monster can take 3 legendary actions, choosing from the options below.",
    "",
    "***Tail Swipe (Costs 2 Actions).*** The monster makes one tail attack.",
  ].join("\n");

  it("parses speed, senses, skills, traits, actions, and legendary actions", () => {
    const item = mapped(entry({
      content_type: "monster",
      name: "Aboleth",
      data: {
        size: "Large",
        type: "aberration",
        subtype: "",
        alignment: "lawful evil",
        armor_class: 17,
        hit_points: 135,
        hit_dice: "18d10 + 36",
        speed: "10 ft., swim 40 ft.",
        strength: 21,
        dexterity: 9,
        constitution: 15,
        intelligence: 18,
        wisdom: 15,
        charisma: 18,
        senses: "darkvision 120 ft., passive Perception 20",
        languages: "Deep Speech, telepathy 120 ft.",
        damage_vulnerabilities: "",
        damage_resistances: "",
        damage_immunities: "",
        condition_immunities: "",
        skills: "History +8, Perception +10",
        challenge: "10",
        cr: 10,
        xp: 5900,
        description,
      },
    }));
    assert.equal(customMonsterDataSchema.safeParse(item.data).success, true);
    const data = item.data as {
      cr: number;
      xp: number;
      ac: number;
      hp: number;
      str: number;
      speed: { walk?: number; swim?: number };
      darkvision?: number;
      passivePerception: number;
      skills: { name: string; bonus: number }[];
      specialAbilities: { name: string; desc: string }[];
      actions: { name: string; attackBonus?: number; damageDice?: string; damageType?: string }[];
      legendaryActions: { name: string; cost: number }[];
      legendaryActionsPerRound: number;
    };
    assert.equal(data.cr, 10);
    assert.equal(data.xp, 5900);
    assert.equal(data.ac, 17);
    assert.equal(data.hp, 135);
    assert.equal(data.str, 21);
    assert.equal(data.speed.walk, 10);
    assert.equal(data.speed.swim, 40);
    assert.equal(data.darkvision, 120);
    assert.equal(data.passivePerception, 20);
    assert.deepEqual(data.skills.find((skill) => skill.name === "Perception"), { name: "Perception", bonus: 10 });
    assert.ok(data.specialAbilities.some((trait) => trait.name === "Amphibious"));
    assert.ok(data.specialAbilities.some((trait) => trait.name === "Reaction: Parry"));
    assert.match(item.warnings.join("\n"), /Reactions were stored as traits/);
    const bite = data.actions.find((action) => action.name === "Bite");
    assert.ok(bite);
    assert.equal(bite?.attackBonus, 7);
    assert.equal(bite?.damageDice, "2d6+3");
    assert.equal(bite?.damageType, "piercing");
    assert.equal(data.legendaryActions[0]?.name, "Tail Swipe");
    assert.equal(data.legendaryActions[0]?.cost, 2);
    assert.equal(data.legendaryActionsPerRound, 3);
  });

  it("parses fractional CR and truncates a long action", () => {
    const item = mapped(entry({
      content_type: "monster",
      name: "Goblin",
      data: {
        size: "Small",
        type: "humanoid",
        subtype: "goblinoid",
        armor_class: 15,
        hit_points: 7,
        speed: "30 ft.",
        strength: 8,
        dexterity: 14,
        constitution: 10,
        intelligence: 10,
        wisdom: 8,
        charisma: 8,
        challenge: "1/4 (50 XP)",
        description: `***Nimble Escape.*** ${"The goblin can take the Disengage or Hide action as a bonus action. ".repeat(20)}`,
      },
    }));
    const data = item.data as { cr: number; type: string; specialAbilities: { desc: string }[] };
    assert.equal(data.cr, 0.25);
    assert.equal(data.type, "humanoid (goblinoid)");
    assert.ok(data.specialAbilities[0]!.desc.length <= 500);
    assert.match(item.warnings.join("\n"), /Truncated/);
  });
});

describe("Grimoire ancestry, class, background, and feat mappers", () => {
  const darkvision = entry({
    entry_id: "trait-darkvision",
    content_type: "trait",
    name: "Darkvision",
    data: { description: "You can see in dim light within 60 feet of you." },
  });
  const keen = entry({
    entry_id: "trait-keen",
    content_type: "trait",
    name: "Keen Senses",
    data: { description: "You have proficiency in the Perception skill." },
  });

  it("maps a race and resolves trait ids", () => {
    const resolved = new Map([[darkvision.entry_id, darkvision], [keen.entry_id, keen]]);
    const item = mapped(entry({
      content_type: "race",
      name: "Elf",
      data: {
        dex_increase: 2,
        speed: 30,
        size: "Medium",
        languages: "Common, Elvish",
        skill_proficiencies: ["Perception"],
        traits: "Darkvision, Keen Senses",
        trait_ids: "trait-darkvision,trait-keen",
        description: "Elves are a magical people.",
      },
    }), resolved);
    const data = item.data as {
      abilityBonuses: { dex?: number };
      speed: number;
      languages: string[];
      traits: { name: string; description: string; darkvisionFeet?: number; skillProficiencies?: string[] }[];
    };
    assert.equal(data.abilityBonuses.dex, 2);
    assert.equal(data.speed, 30);
    assert.deepEqual(data.languages, ["Common", "Elvish"]);
    const vision = data.traits.find((trait) => trait.name === "Darkvision");
    assert.equal(vision?.darkvisionFeet, 60);
    assert.match(vision?.description ?? "", /60 feet/);
    assert.ok(data.traits.some((trait) => trait.name === "Keen Senses"));
    assert.ok(data.traits.some((trait) => trait.skillProficiencies?.includes("perception")));
  });

  it("maps a subrace onto its parent", () => {
    const item = mapped(entry({
      content_type: "subrace",
      name: "High Elf",
      data: { race: "Elf", int_increase: 1, speed: 30, trait_ids: "missing-trait", hp_per_level: 1 },
    }));
    const data = item.data as { parentRace: string; abilityBonuses: { int?: number }; traits: { name: string; hpBonusPerLevel?: number }[] };
    assert.equal(data.parentRace, "Elf");
    assert.equal(data.abilityBonuses.int, 1);
    assert.ok(data.traits.some((trait) => trait.hpBonusPerLevel === 1));
    assert.match(item.warnings.join("\n"), /could not be resolved/);
  });

  it("maps a subclass from resolved features", () => {
    const feature = entry({
      entry_id: "feature-sculpt",
      content_type: "feature",
      name: "Sculpt Spells",
      data: { level: 2, class: "Wizard", description: "You can create pockets of relative safety within your evocation spells." },
    });
    const item = mapped(entry({
      content_type: "subclass",
      name: "Evocation",
      data: { class: "Wizard", level: 2, description: "You focus on magic that creates powerful elemental effects.", feature_ids: "feature-sculpt", feature_names: "Sculpt Spells" },
    }), new Map([[feature.entry_id, feature]]));
    const data = item.data as { parentClass: string; features: { name: string; level: number; description: string }[] };
    assert.equal(data.parentClass, "Wizard");
    const sculpt = data.features.find((row) => row.name === "Sculpt Spells");
    assert.equal(sculpt?.level, 2);
    assert.match(sculpt?.description ?? "", /pockets of relative safety/);
  });

  it("maps a background, including language choices and starting gold", () => {
    const feature = entry({
      entry_id: "feature-shelter",
      content_type: "feature",
      name: "Shelter of the Faithful",
      data: { description: "As an acolyte, you command the respect of those who share your faith." },
    });
    const item = mapped(entry({
      content_type: "background",
      name: "Acolyte",
      data: {
        skill_proficiencies: ["Insight", "Religion"],
        tool_proficiencies: "",
        languages: "two of your choice",
        equipment: "a holy symbol, a prayer book, 5 sticks of incense, vestments, a set of common clothes, and a pouch containing 15 gp",
        feature: "Shelter of the Faithful",
        feature_id: "feature-shelter",
        description: "You have spent your life in the service of a temple.",
      },
    }), new Map([[feature.entry_id, feature]]));
    const data = item.data as {
      skills: { fixed: string[] };
      languages: { anyCount: number };
      equipment: { items: string[]; startingCurrency: { gp: number } };
      features: { name: string; description: string }[];
    };
    assert.deepEqual(data.skills.fixed, ["insight", "religion"]);
    assert.equal(data.languages.anyCount, 2);
    assert.equal(data.equipment.startingCurrency.gp, 15);
    assert.ok(data.equipment.items.some((row) => /holy symbol/i.test(row)));
    assert.equal(data.features[0]?.name, "Shelter of the Faithful");
    assert.match(data.features[0]?.description ?? "", /respect of those who share your faith/);
  });

  it("maps a feat and truncates rules text to the feat cap", () => {
    const item = mapped(entry({
      content_type: "feat",
      name: "Magic Initiate",
      data: { category: "Magic", prerequisite: "None", description: "C".repeat(2500) },
    }));
    assert.equal(customFeatDataSchema.safeParse(item.data).success, true);
    const data = item.data as { description: string; prereqText: string };
    assert.ok(data.description.length <= 2000);
    assert.match(data.description, /^\(Magic\)/);
    assert.equal(data.prereqText, "None");
    assert.match(item.warnings.join("\n"), /Truncated description/);
  });

  it("fills a known class from the built-in SRD table", () => {
    const item = mapped(entry({
      content_type: "class",
      name: "Fighter",
      data: {
        hit_die: 10,
        caster_type: "none",
        primary_ability: "Strength",
        saving_throws: "Strength, Constitution",
        armor_training: ["All armor", "Shields"],
        weapon_proficiencies: "Simple weapons, martial weapons",
        description: "A master of martial combat.",
      },
    }));
    assert.equal(customClassDataSchema.safeParse(item.data).success, true);
    const data = item.data as {
      hitDie: number;
      casterType: string;
      levels: { level: number; features?: string[]; martial?: { extraAttacks?: number; actionSurges?: number } }[];
    };
    assert.equal(data.hitDie, 10);
    assert.equal(data.casterType, "none");
    assert.equal(data.levels.length, 20);
    const fifth = data.levels.find((row) => row.level === 5);
    assert.ok(fifth?.features?.includes("Extra Attack"));
    assert.equal(fifth?.martial?.extraAttacks, 1);
    const second = data.levels.find((row) => row.level === 2);
    assert.equal(second?.martial?.actionSurges, 1);
    assert.match(item.warnings.join("\n"), /built-in SRD class table/);
    assert.match(item.warnings.join("\n"), /proficiencies are not stored/);
  });

  it("uses resolved feature names when the class has no built-in table", () => {
    const hex = entry({
      entry_id: "w-hex",
      content_type: "feature",
      name: "Hex",
      data: { level: 1, description: "Curse a foe." },
    });
    const cackle = entry({
      entry_id: "w-cackle",
      content_type: "feature",
      name: "Cackle",
      data: { level: 1, description: "A burst of mocking laughter." },
    });
    const item = mapped(entry({
      content_type: "class",
      name: "Witch",
      data: { hit_die: 6, caster_type: "known", feature_ids: "w-hex,w-cackle" },
    }), new Map([[hex.entry_id, hex], [cackle.entry_id, cackle]]));
    const data = item.data as { hitDie: number; casterType: string; levels: { level: number; features?: string[] }[] };
    assert.equal(data.hitDie, 6);
    assert.equal(data.casterType, "known");
    assert.deepEqual(data.levels[0]?.features, ["Hex", "Cackle"]);
    assert.match(item.warnings.join("\n"), /No built-in class table/);
    assert.match(item.warnings.join("\n"), /feature descriptions are not stored/);
  });

  it("skips a feature imported on its own", () => {
    const result = mapGrimoireEntry(entry({ content_type: "feature", name: "Rage", data: { description: "In battle, you fight with primal ferocity." } }), new Map());
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.skipped, true);
      assert.match(result.error, /not imported on its own/);
    }
  });
});
