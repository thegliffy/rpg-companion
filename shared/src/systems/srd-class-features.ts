// Short mechanical summaries of SRD 5.1 class and subclass features for the level-up
// celebration. Paraphrased from the SRD (CC-BY-4.0), same source as class-progression.ts —
// long enough to explain what changed, short enough to scan in the popup. Keys are the
// feature's display name, compared case-insensitively.

const FEATURE_TEXT: Record<string, string> = {
  "ability score improvement":
    "Increase one ability score by 2, or two ability scores by 1, to a maximum of 20. You can take a feat instead of the increase.",
  "action surge (1 use)":
    "On your turn you can take one additional action on top of your regular action and a possible bonus action. You regain this use when you finish a short or long rest.",
  "action surge (2 uses)":
    "You can use Action Surge twice before a rest. Each use still grants one additional action on your turn, and both uses return on a short or long rest.",
  "additional fighting style":
    "You learn a second Fighting Style option, and it has to be a different option from the one you already have. The choices are Archery (+2 to ranged weapon attacks), Defense (+1 AC while wearing armor), Dueling (+2 damage with a single one-handed melee weapon), Great Weapon Fighting (reroll a 1 or 2 on damage with a two-handed or versatile melee weapon in two hands), Protection (use a reaction and a shield to impose disadvantage on an attack against an ally next to you), and Two-Weapon Fighting (add your ability modifier to the second attack's damage).",
  "additional magical secrets":
    "You learn two spells of your choice from any class. A spell you learn this way counts as a bard spell, doesn't count against your spells known, and is of a level you can cast.",
  "arcane recovery":
    "Once per day, when you finish a short rest, you recover spell slots whose combined level is no more than half your wizard level (rounded up), and none of them can be 6th level or higher.",
  "arcane tradition":
    "You choose an arcane tradition, which grants features at 2nd level and again later. Picking one on the sheet adds the features you have already earned.",
  "arcane tradition feature":
    "Your arcane tradition grants another feature at this level. The specific feature is listed with it when a tradition is selected.",
  archdruid:
    "Your Wild Shape uses are unlimited. You can also ignore the verbal and somatic components of your druid spells, and ignore material components that have no cost and aren't consumed.",
  "aura improvements":
    "Your Aura of Protection and Aura of Courage now reach 30 feet, instead of 10 feet.",
  "aura of courage":
    "You and friendly creatures within 10 feet can't be frightened while you are conscious. The range grows to 30 feet at 18th level.",
  "aura of devotion":
    "You and friendly creatures within 10 feet can't be charmed while you are conscious. At 18th level the range grows to 30 feet.",
  "aura of protection":
    "You and friendly creatures within 10 feet add your Charisma modifier (minimum +1) to saving throws while you are conscious. The range grows to 30 feet at 18th level.",
  "bard college":
    "You choose a bard college, which grants features at 3rd level and again at higher levels. Picking one on the sheet adds the features you have already earned.",
  "bard college feature":
    "Your bard college grants another feature at this level. The specific feature is listed with it when a college is selected.",
  "bardic inspiration (d10)":
    "Your Bardic Inspiration die becomes a d10. A creature that has your die can add it to one ability check, attack roll, or saving throw within the next 10 minutes.",
  "bardic inspiration (d12)":
    "Your Bardic Inspiration die becomes a d12. A creature that has your die can add it to one ability check, attack roll, or saving throw within the next 10 minutes.",
  "bardic inspiration (d6)":
    "As a bonus action, give a creature within 60 feet your Bardic Inspiration die (a d6). Once, within the next 10 minutes, it can roll that die and add it to an ability check, attack roll, or saving throw.",
  "bardic inspiration (d8)":
    "Your Bardic Inspiration die becomes a d8. A creature that has your die can add it to one ability check, attack roll, or saving throw within the next 10 minutes.",
  "beast spells":
    "You can cast many of your druid spells in any shape you take with Wild Shape. You can perform the somatic and verbal components of a druid spell while in a beast shape, and you can use material components as well.",
  "blessed healer":
    "When you cast a spell of 1st level or higher that restores hit points to a creature other than you, you regain hit points equal to 2 + the spell's level.",
  blindsense:
    "If you can hear, you know the location of any hidden or invisible creature within 10 feet of you.",
  "bonus cantrip":
    "You learn one additional druid cantrip of your choice. This cantrip doesn't count against the number of cantrips you know.",
  "bonus proficiencies":
    "You gain proficiency with three skills of your choice.",
  "bonus proficiency":
    "You gain proficiency with heavy armor, in addition to the armor your class already grants.",
  "brutal critical (1 die)":
    "When you score a critical hit with a melee weapon attack, you roll one additional weapon damage die as part of the critical.",
  "brutal critical (2 dice)":
    "When you score a critical hit with a melee weapon attack, you roll two additional weapon damage dice as part of the critical.",
  "brutal critical (3 dice)":
    "When you score a critical hit with a melee weapon attack, you roll three additional weapon damage dice as part of the critical.",
  "channel divinity":
    "You gain the ability to channel divine energy. Each option is a Channel Divinity, and you choose which one to use when you take the action.",
  "channel divinity (1/rest)":
    "You can use Channel Divinity once. You regain the expended use when you finish a short or long rest.",
  "channel divinity (2/rest)":
    "You can use Channel Divinity twice before a rest. You regain both uses when you finish a short or long rest.",
  "channel divinity (3/rest)":
    "You can use Channel Divinity three times before a rest. You regain all expended uses when you finish a short or long rest.",
  "channel divinity: preserve life":
    "As an action, restore hit points to creatures within 30 feet, divided as you choose. The pool equals five times your cleric level. This feature can't raise a creature above half its hit point maximum, and it has no effect on undead or constructs.",
  "channel divinity: sacred weapon":
    "As an action, imbue one weapon you are holding with positive energy for 1 minute. You add your Charisma modifier to attack rolls with it, it sheds bright light, and it counts as magical.",
  "channel divinity: turn the unholy":
    "As an action, you present your holy symbol and speak a prayer. Each fiend or undead that can see or hear you within 30 feet must succeed on a Wisdom saving throw or be turned for 1 minute.",
  "channel divinity: turn undead":
    "As an action, you present your holy symbol. Each undead that can see or hear you within 30 feet must succeed on a Wisdom saving throw or be turned for 1 minute.",
  "cleansing touch":
    "You can use your action to end one spell on yourself or on one willing creature you touch. You can use this feature a number of times equal to your Charisma modifier (minimum once), and you regain all uses when you finish a long rest.",
  countercharm:
    "As an action, you start a performance that lasts until the end of your next turn. During that time, you and friendly creatures within 30 feet have advantage on saving throws against being frightened or charmed.",
  "cunning action":
    "You can take a bonus action on each of your turns in combat to Dash, Disengage, or Hide.",
  "cutting words":
    "When a creature you can see within 60 feet makes an attack roll, ability check, or damage roll, you can use your reaction to expend a Bardic Inspiration die and subtract the roll from the creature's roll.",
  "danger sense":
    "You have advantage on Dexterity saving throws against effects that you can see, such as traps and spells. You don't gain this benefit if you are blinded, deafened, or incapacitated.",
  "dark one's blessing":
    "When you reduce a hostile creature to 0 hit points, you gain temporary hit points equal to your Charisma modifier + your warlock level (minimum of 1).",
  "dark one's own luck":
    "When you make an ability check or saving throw, you can add a d10 to the roll. You can do so after seeing the initial roll but before any of its effects occur. You can use this once, and you regain it when you finish a short or long rest.",
  "defensive tactics":
    "You adopt a defensive technique, such as escaping a creature's reach without provoking opportunity attacks, defending against being frightened or charmed, or gaining extra protection against a huge or larger attacker's opportunity attacks.",
  "deflect missiles":
    "You can use your reaction to deflect or catch a missile when you are hit by a ranged weapon attack. The damage you take is reduced by 1d10 + your Dexterity modifier + your monk level. If you reduce the damage to 0, you can spend 1 ki point to make a ranged attack with the missile.",
  "destroy undead (cr 1 or below)":
    "When an undead fails its saving throw against your Turn Undead, it is destroyed if its challenge rating is 1 or lower.",
  "destroy undead (cr 1/2 or below)":
    "When an undead fails its saving throw against your Turn Undead, it is instantly destroyed if its challenge rating is 1/2 or lower.",
  "destroy undead (cr 2 or below)":
    "When an undead fails its saving throw against your Turn Undead, it is destroyed if its challenge rating is 2 or lower.",
  "destroy undead (cr 3 or below)":
    "When an undead fails its saving throw against your Turn Undead, it is destroyed if its challenge rating is 3 or lower.",
  "destroy undead (cr 4 or below)":
    "When an undead fails its saving throw against your Turn Undead, it is destroyed if its challenge rating is 4 or lower.",
  "diamond soul":
    "You gain proficiency in all saving throws. Whenever you make a saving throw and fail, you can spend 1 ki point to reroll it and take the second result.",
  "disciple of life":
    "Your healing spells are more effective. Whenever you use a spell of 1st level or higher to restore hit points, the creature regains additional hit points equal to 2 + the spell's level.",
  "divine domain":
    "You choose a divine domain, shaped by your deity. It grants domain spells and features, including at 1st level. Picking one on the sheet adds what you have already earned.",
  "divine domain feature":
    "Your divine domain grants another feature at this level. The specific feature is listed with it when a domain is selected.",
  "divine health":
    "The divine magic flowing through you makes you immune to disease.",
  "divine intervention":
    "You can call on your deity when you need help. Describe the assistance you seek, and roll percentile dice. If you roll a number equal to or lower than your cleric level, your deity intervenes. Otherwise you can't use this feature again for the next 7 days.",
  "divine intervention improvement":
    "Your call for Divine Intervention succeeds automatically — no percentile roll is required.",
  "divine sense":
    "As an action, you know the location of any celestial, fiend, or undead within 60 feet that is not behind total cover, and you know the type. You can use this a number of times equal to 1 + your Charisma modifier, and you regain all uses when you finish a long rest.",
  "divine smite":
    "When you hit a creature with a melee weapon attack, you can expend a spell slot to deal extra radiant damage: 2d8 for a 1st-level slot, plus 1d8 for each slot level above 1st, to a maximum of 5d8. The damage increases by 1d8 if the target is an undead or a fiend.",
  "divine strike":
    "Once on each of your turns when you hit a creature with a weapon attack, you deal an extra 1d8 radiant damage. This becomes 2d8 at 14th level.",
  "domain spells":
    "Each domain has a list of spells that you gain at the listed cleric levels. Domain spells are always prepared and don't count against the number of spells you can prepare.",
  "draconic presence":
    "You can spend 5 sorcery points as an action to draw on your dragon's presence and exude an aura of awe or fear to a distance of 60 feet. Each hostile creature that starts its turn there must succeed on a Wisdom saving throw or be charmed (awe) or frightened (fear) until the aura ends.",
  "draconic resilience":
    "Your hit point maximum increases by 1, and it increases by 1 again whenever you gain a level in this class. Parts of your skin are covered by a thin sheen of dragon-like scales, and when you aren't wearing armor your AC equals 13 + your Dexterity modifier.",
  "dragon ancestor":
    "You choose one type of dragon as your ancestor. You can speak, read, and write Draconic, and whenever you make a Charisma check when interacting with dragons, your proficiency bonus is doubled if it applies to the check.",
  "dragon wings":
    "You gain the ability to sprout a pair of dragon wings as a bonus action. While the wings are spread, you have a flying speed equal to your current speed. You can't manifest the wings while wearing armor unless the armor is made to accommodate them.",
  "druid circle":
    "You choose a druid circle, which grants features at 2nd level and again later. Picking one on the sheet adds the features you have already earned.",
  "druid circle feature":
    "Your druid circle grants another feature at this level. The specific feature is listed with it when a circle is selected.",
  druidic:
    "You know Druidic, the secret language of druids. You can speak it and use it to leave hidden messages. You and others who know Druidic automatically spot such a message. Others spot the message's presence with a successful DC 15 Wisdom (Perception) check but can't decipher it without magic.",
  "eldritch invocations":
    "You learn Eldritch Invocations, fragments of forbidden knowledge that grant magical abilities. You gain more of them as you gain levels, and you can replace one invocation you know with another whenever you gain a level in this class.",
  "eldritch master":
    "You can spend 1 minute entreating your patron to regain all your expended Pact Magic spell slots. Once you use this feature, you must finish a long rest before you can use it again.",
  "elemental affinity":
    "When you cast a spell that deals damage of the type associated with your draconic ancestry, you add your Charisma modifier to that damage. You can also spend 1 sorcery point to gain resistance to that damage type for 1 hour.",
  elusive:
    "No attack roll has advantage against you while you aren't incapacitated.",
  "empowered evocation":
    "You can add your Intelligence modifier to one damage roll of any wizard evocation spell you cast.",
  "empty body":
    "You can spend 4 ki points to become invisible for 1 minute, during which you also have resistance to all damage but force. You can spend 8 ki points to cast the astral projection spell, without needing material components, targeting only yourself.",
  evasion:
    "When you are subjected to an effect that lets you make a Dexterity saving throw to take only half damage, you instead take no damage if you succeed, and only half damage if you fail.",
  "evocation savant":
    "The gold and time you must spend to copy an evocation spell into your spellbook is halved.",
  expertise:
    "Choose two of your skill proficiencies, or one skill and thieves' tools. Your proficiency bonus is doubled for any ability check you make that uses either chosen proficiency. Rogues and bards gain this again at a later level and choose two more.",
  "extra attack":
    "When you take the Attack action on your turn, you can attack twice instead of once.",
  "extra attack (2)":
    "When you take the Attack action on your turn, you can attack three times instead of once.",
  "extra attack (3)":
    "When you take the Attack action on your turn, you can attack four times instead of once.",
  "fast hands":
    "You can use the bonus action granted by Cunning Action to make a Dexterity (Sleight of Hand) check, use your thieves' tools to disarm a trap or open a lock, or take the Use an Object action.",
  "fast movement":
    "Your speed increases by 10 feet while you aren't wearing heavy armor.",
  "favored enemy (1 type)":
    "You choose a type of favored enemy, such as beasts or undead, or two humanoid races. You have advantage on Wisdom (Survival) checks to track them and on Intelligence checks to recall information about them, and you learn one of their languages.",
  "favored enemy (2 types)":
    "You can choose one additional favored enemy, and the associated language. You also gain the benefits of Favored Enemy against that choice.",
  "favored enemy (3 enemies)":
    "You can choose one additional favored enemy, and the associated language. You now have three favored enemies.",
  "feral instinct":
    "You have advantage on initiative rolls. If you are surprised at the start of combat and aren't incapacitated, you can act normally on your first turn if you enter your rage before doing anything else.",
  "feral senses":
    "When you attack a creature you can't see, your inability to see it doesn't impose disadvantage on your attack rolls against it. You are also aware of the location of any invisible creature within 30 feet of you, provided you aren't blinded or deafened.",
  "fiendish resilience":
    "You can choose one damage type when you finish a short or long rest. You gain resistance to that damage type until you choose a different one. Damage from magical weapons or silver weapons ignores this resistance.",
  "fighting style":
    "You adopt a fighting style. Archery gives +2 to ranged weapon attack rolls. Defense gives +1 AC while you are wearing armor. Dueling gives +2 damage when you wield a single one-handed melee weapon. Great Weapon Fighting lets you reroll a 1 or 2 on a melee weapon damage die when you are wielding a two-handed or versatile weapon in two hands. Protection lets you use a reaction and a shield to impose disadvantage on an attack against a creature next to you. Two-Weapon Fighting lets you add your ability modifier to the damage of the second attack. Record the style you pick on the feature.",
  "flexible casting: converting spell slot":
    "As a bonus action, you can expend one spell slot and gain sorcery points equal to the slot's level.",
  "flexible casting: creating spell slots":
    "You can transform unexpended sorcery points into a spell slot as a bonus action. Creating a slot costs a number of points equal to the slot's level for 1st through 5th, and you can't create a slot of 6th level or higher this way.",
  "flurry of blows":
    "Immediately after you take the Attack action on your turn, you can spend 1 ki point to make two unarmed strikes as a bonus action.",
  "foe slayer":
    "Once on each of your turns, you can add your Wisdom modifier to the attack roll or the damage roll of an attack you make against one of your favored enemies. You can choose to use this feature before or after the roll, but before any effects of the roll are applied.",
  "font of inspiration":
    "You regain all of your expended uses of Bardic Inspiration when you finish a short or long rest.",
  "font of magic":
    "You have a pool of sorcery points equal to your sorcerer level. You can spend them on Metamagic and Flexible Casting, and you regain all spent points when you finish a long rest.",
  "frenzy":
    "You can go into a frenzy when you rage. If you do so, for the duration of your rage you can make a single melee weapon attack as a bonus action on each of your turns after this one. When your rage ends, you suffer one level of exhaustion.",
  "hide in plain sight":
    "You can spend 1 minute creating camouflage for yourself. Once you are camouflaged, you can try to hide by pressing yourself against a solid surface, and you gain a +10 bonus to Dexterity (Stealth) checks as long as you remain there without moving or taking actions.",
  "holy nimbus":
    "As an action, you emanate an aura of sunlight for 1 minute, or until you dismiss it. You shed bright light in a 30-foot radius, an enemy that starts its turn there takes 10 radiant damage, and you have advantage on saving throws against spells cast by fiends or undead. Once you use this feature, you can't use it again until you finish a long rest.",
  "hunter's prey":
    "You choose a prey technique, such as dealing extra damage once per turn to a wounded creature, striking two creatures within 5 feet of each other with one attack, or forcing a Large or larger creature's attack to miss and then striking back.",
  "hurl through hell":
    "When you hit a creature with an attack, you can use this feature to instantly send the creature through the lower planes. The creature disappears and returns at the end of your next turn, taking 10d10 psychic damage if it isn't a fiend. Once you use this feature, you can't use it again until you finish a long rest.",
  "improved critical":
    "Your weapon attacks score a critical hit on a roll of 19 or 20.",
  "improved divine smite":
    "Whenever you hit a creature with a melee weapon, the creature takes an extra 1d8 radiant damage. If you also use Divine Smite, you add this damage to the extra damage of your Divine Smite.",
  "indomitable (1 use)":
    "You can reroll a saving throw that you fail. If you do so, you must use the new roll. You can use this once, and you regain it when you finish a long rest.",
  "indomitable (2 uses)":
    "You can use Indomitable twice between long rests. Each use rerolls one failed saving throw, and you must take the new roll.",
  "indomitable (3 uses)":
    "You can use Indomitable three times between long rests. Each use rerolls one failed saving throw, and you must take the new roll.",
  "indomitable might":
    "If your total for a Strength check is less than your Strength score, you can use that score in place of the total.",
  "intimidating presence":
    "You can use your action to frighten someone with your menacing presence. Choose one creature within 30 feet that can see or hear you. It must succeed on a Wisdom saving throw or be frightened of you until the end of your next turn.",
  "jack of all trades":
    "You can add half your proficiency bonus, rounded down, to any ability check you make that doesn't already include your proficiency bonus.",
  ki: "You have a pool of ki points, equal to your monk level, that you spend to fuel ki features. You regain all spent ki points when you finish a short or long rest.",
  "ki empowered strikes":
    "Your unarmed strikes count as magical for the purpose of overcoming resistance and immunity to nonmagical attacks and damage.",
  "land's stride":
    "Moving through nonmagical difficult terrain costs you no extra movement. You can also pass through nonmagical plants without being slowed by them and without taking damage from them if they have thorns, spines, or a similar hazard. You have advantage on saving throws against plants that are magically created or manipulated to impede movement.",
  "lay on hands":
    "You have a pool of healing power that replenishes when you take a long rest. With that pool you can restore a total number of hit points equal to your paladin level × 5. As an action, you can touch a creature and draw power from the pool to restore hit points, or spend 5 hit points from the pool to cure one disease or neutralize one poison.",
  "magical secrets":
    "You learn two spells of your choice from any class. A spell you learn this way counts as a bard spell for you, and it doesn't count against the number of bard spells you know.",
  "martial archetype":
    "You choose a martial archetype, which grants features at 3rd level and again later. Picking one on the sheet adds the features you have already earned.",
  "martial archetype feature":
    "Your martial archetype grants another feature at this level. The specific feature is listed with it when an archetype is selected.",
  "martial arts":
    "While you are unarmed or wielding only monk weapons and you aren't wearing armor or wielding a shield, you can use Dexterity instead of Strength for the attack and damage rolls of your unarmed strikes and monk weapons, you can roll a d4 in place of the normal damage, and you can make one unarmed strike as a bonus action after you attack. The die grows as you gain levels: d6 at 5th, d8 at 11th, and d10 at 17th.",
  metamagic:
    "You gain the ability to twist spells to suit your needs. You learn two Metamagic options at 3rd level, and you learn another at 10th and 17th level. You can use only one Metamagic option on a spell when you cast it, unless otherwise noted.",
  "mindless rage":
    "You can't be charmed or frightened while raging. If you are charmed or frightened when you enter your rage, the effect is suspended for the duration of the rage.",
  "monastic tradition":
    "You choose a monastic tradition, which grants features at 3rd level and again later. Picking one on the sheet adds the features you have already earned.",
  "monastic tradition feature":
    "Your monastic tradition grants another feature at this level. The specific feature is listed with it when a tradition is selected.",
  multiattack:
    "You gain a multiattack option, such as making an extra attack against a different creature, volleying arrows at creatures in an area, or evading an attack and then striking back.",
  "mystic arcanum (6th level)":
    "Choose one 6th-level spell from the warlock spell list as an arcanum. You can cast that spell once without expending a spell slot, and you regain the ability to do so when you finish a long rest.",
  "mystic arcanum (7th level)":
    "Choose one 7th-level spell from the warlock spell list as an arcanum. You can cast that spell once without expending a spell slot, and you regain the ability to do so when you finish a long rest.",
  "mystic arcanum (8th level)":
    "Choose one 8th-level spell from the warlock spell list as an arcanum. You can cast that spell once without expending a spell slot, and you regain the ability to do so when you finish a long rest.",
  "mystic arcanum (9th level)":
    "Choose one 9th-level spell from the warlock spell list as an arcanum. You can cast that spell once without expending a spell slot, and you regain the ability to do so when you finish a long rest.",
  "natural explorer (1 terrain type)":
    "You are particularly familiar with one type of natural environment. While traveling for an hour or more in your favored terrain, difficult terrain doesn't slow your group's travel, your group can't become lost except by magical means, you remain alert, you can forage and track more easily, and you move stealthily at a normal pace when you are alone.",
  "natural explorer (2 terrain types)":
    "You choose one additional favored terrain. You gain the Natural Explorer benefits in that terrain as well.",
  "natural explorer (3 terrain types)":
    "You choose a third favored terrain. You gain the Natural Explorer benefits in that terrain as well.",
  "natural recovery":
    "During a short rest, you can recover expended spell slots whose combined level is equal to or less than half your druid level (rounded up), and none of the slots can be 6th level or higher. You can't use this feature again until you finish a long rest.",
  "nature's sanctuary":
    "When a beast or plant creature attacks you, that creature must make a Wisdom saving throw against your druid spell save DC. On a failed save, the creature must choose a different target, or the attack automatically misses. On a successful save, the creature is immune to this effect for 24 hours.",
  "nature's ward":
    "You can't be charmed or frightened by elementals or fey, and you are immune to poison and disease.",
  "oath spells":
    "Each oath has a list of associated spells. You gain access to these spells at the listed levels. Oath spells are always prepared and don't count against the number of spells you can prepare each day.",
  "open hand technique":
    "Whenever you hit a creature with one of the attacks granted by Flurry of Blows, you can impose one effect: it must succeed on a Dexterity save or be knocked prone, it must succeed on a Strength save or be pushed 15 feet, or it can't take reactions until the end of your next turn.",
  "otherworldly patron":
    "You choose an otherworldly patron, which grants features at 1st level and again later. Picking one on the sheet adds the features you have already earned.",
  "otherworldly patron feature":
    "Your otherworldly patron grants another feature at this level. The specific feature is listed with it when a patron is selected.",
  overchannel:
    "When you cast a wizard spell of 1st through 5th level that deals damage, you can deal maximum damage with that spell. The first time you do so, you suffer no adverse effect. If you use this feature again before you finish a long rest, you take necrotic damage that grows each additional time you use it.",
  "pact boon":
    "Your patron bestows a gift. Pact of the Chain lets you cast find familiar as a ritual and choose an imp, pseudodragon, quasit, or sprite. Pact of the Blade lets you create a pact weapon in your empty hand or bond an existing magic weapon. Pact of the Tome gives you a Book of Shadows holding three cantrips from any class's spell list.",
  "pact magic":
    "Your patron teaches you a small number of spell slots, all of the same level, which return when you finish a short or long rest. Spells of 1st level and higher are always cast at the highest slot level you have.",
  "path feature":
    "Your primal path grants another feature at this level. The specific feature is listed with it when a path is selected.",
  "patient defense":
    "You can spend 1 ki point to take the Dodge action as a bonus action on your turn.",
  "peerless skill":
    "When you make an ability check, you can expend one use of Bardic Inspiration. Roll the die and add the number rolled to your ability check. You can choose to do so after rolling the die for the ability check, but before you know whether you succeed or fail.",
  "perfect self":
    "When you roll for initiative and have no ki points remaining, you regain 4 ki points.",
  "persistent rage":
    "Your rage ends early only if you fall unconscious or you choose to end it.",
  "potent cantrip":
    "When a creature succeeds on a saving throw against your cantrip, the creature takes half the cantrip's damage (if any) but suffers no additional effect from the cantrip.",
  "primal champion":
    "Your Strength and Constitution scores increase by 4. Your maximum for those scores is now 24.",
  "primal path":
    "You choose a path that shapes the nature of your rage, which grants features at 3rd level and again later. Picking one on the sheet adds the features you have already earned.",
  "primeval awareness":
    "You can use your action and expend one ranger spell slot to focus on the region around you. For 1 minute per level of the spell slot you expend, you can sense whether the listed kinds of creatures are present within 1 mile (or 6 miles in favored terrain).",
  "purity of body":
    "Your mastery of ki makes you immune to disease and poison.",
  "purity of spirit":
    "You are always under the effects of a protection from evil and good spell.",
  "quivering palm":
    "When you hit a creature with an unarmed strike, you can spend 3 ki points to set up lethal vibrations. You can later use an action to force the creature to make a Constitution saving throw; it is reduced to 0 hit points on a failure, or it takes 10d10 necrotic damage on a success.",
  rage: "As a bonus action, you enter a rage. While raging you have advantage on Strength checks and Strength saving throws, you gain a bonus to melee Strength damage, and you have resistance to bludgeoning, piercing, and slashing damage. Rage lasts 1 minute, and it ends early if you are knocked unconscious or if your turn ends and you haven't attacked a hostile creature or taken damage since your last turn. The damage bonus and the number of rages you can use between long rests both grow with your level.",
  "ranger archetype":
    "You choose a ranger archetype, which grants features at 3rd level and again later. Picking one on the sheet adds the features you have already earned.",
  "ranger archetype feature":
    "Your ranger archetype grants another feature at this level. The specific feature is listed with it when an archetype is selected.",
  "reckless attack":
    "When you make your first attack on your turn, you can decide to attack recklessly. Doing so gives you advantage on melee weapon attack rolls using Strength during this turn, but attack rolls against you have advantage until your next turn.",
  "relentless rage":
    "If you drop to 0 hit points while raging and don't die outright, you can make a DC 10 Constitution saving throw. If you succeed, you drop to 1 hit point instead. Each time you use this after the first, the DC increases by 5. The DC resets to 10 when you finish a short or long rest.",
  "reliable talent":
    "Whenever you make an ability check that lets you add your proficiency bonus, you can treat a d20 roll of 9 or lower as a 10.",
  "remarkable athlete":
    "You can add half your proficiency bonus (round up) to any Strength, Dexterity, or Constitution check you make that doesn't already use your proficiency bonus. In addition, when you make a running long jump, the distance you can cover increases by a number of feet equal to your Strength modifier.",
  retaliation:
    "When you take damage from a creature that is within 5 feet of you, you can use your reaction to make a melee weapon attack against that creature.",
  "roguish archetype":
    "You choose a roguish archetype, which grants features at 3rd level and again later. Picking one on the sheet adds the features you have already earned.",
  "roguish archetype feature":
    "Your roguish archetype grants another feature at this level. The specific feature is listed with it when an archetype is selected.",
  "sacred oath":
    "You swear a sacred oath, which grants features and oath spells at 3rd level and again later. Picking one on the sheet adds what you have already earned.",
  "sacred oath feature":
    "Your sacred oath grants another feature at this level. The specific feature is listed with it when an oath is selected.",
  "sculpt spells":
    "You can create pockets of relative safety within the effects of your evocation spells. When you cast an evocation spell that affects other creatures, you can choose a number of them equal to 1 + the spell's level. The chosen creatures automatically succeed on their saving throws, and they take no damage if they would normally take half damage on a success.",
  "second wind":
    "You have a limited well of stamina. On your turn, you can use a bonus action to regain hit points equal to 1d10 + your fighter level. Once you use this feature, you must finish a short or long rest before you can use it again.",
  "second-story work":
    "Climbing no longer costs you extra movement. In addition, when you make a running jump, the distance you cover increases by a number of feet equal to your Dexterity modifier.",
  "signature spell":
    "You gain mastery over two powerful spells and can cast them with little effort. Choose two 3rd-level wizard spells in your spellbook as your signature spells. You can cast each of them at 3rd level without expending a spell slot while you have them prepared, and you can do so again after a short or long rest.",
  "slippery mind":
    "You gain proficiency in Wisdom saving throws.",
  "slow fall":
    "You can use your reaction when you fall to reduce any falling damage you take by an amount equal to five times your monk level.",
  "sneak attack":
    "Once per turn, you can deal extra damage to one creature you hit with an attack if you have advantage on the attack roll, or if another enemy of the target is within 5 feet of it and you don't have disadvantage. The attack must use a finesse or a ranged weapon. The extra damage starts at 1d6 and grows by 1d6 at every odd level after 1st.",
  "song of rest (d10)":
    "Your Song of Rest die becomes a d10. Friendly creatures who spend hit dice during a short rest while they can hear your performance regain extra hit points equal to the roll.",
  "song of rest (d12)":
    "Your Song of Rest die becomes a d12. Friendly creatures who spend hit dice during a short rest while they can hear your performance regain extra hit points equal to the roll.",
  "song of rest (d6)":
    "If you or any friendly creatures who can hear your performance regain hit points at the end of a short rest by spending hit dice, each of those creatures regains an extra 1d6 hit points.",
  "song of rest (d8)":
    "Your Song of Rest die becomes a d8. Friendly creatures who spend hit dice during a short rest while they can hear your performance regain extra hit points equal to the roll.",
  "sorcerous origin":
    "You choose a sorcerous origin, which grants features at 1st level and again later. Picking one on the sheet adds the features you have already earned.",
  "sorcerous origin feature":
    "Your sorcerous origin grants another feature at this level. The specific feature is listed with it when an origin is selected.",
  "sorcerous restoration":
    "You regain 4 expended sorcery points whenever you finish a short rest.",
  "spell mastery":
    "Choose a 1st-level wizard spell and a 2nd-level wizard spell that are in your spellbook. You can cast those spells at their lowest level without expending a spell slot while you have them prepared. You can change the chosen spells when you gain a level in this class.",
  "spellcasting: bard":
    "You can cast bard spells using Charisma. You know a number of cantrips and spells that grows with your level, and you regain expended spell slots when you finish a long rest. Bards are known casters: the spells you know are the ones you can cast.",
  "spellcasting: cleric":
    "You can cast cleric spells using Wisdom. You prepare a number of spells equal to your Wisdom modifier + your cleric level, and you can change your prepared spells when you finish a long rest. You regain expended spell slots when you finish a long rest.",
  "spellcasting: druid":
    "You can cast druid spells using Wisdom. You prepare a number of spells equal to your Wisdom modifier + your druid level, and you can change your prepared spells when you finish a long rest. You regain expended spell slots when you finish a long rest.",
  "spellcasting: paladin":
    "You can cast paladin spells using Charisma, starting at 2nd level. You prepare a number of spells equal to your Charisma modifier + half your paladin level (minimum of one spell), and you regain expended spell slots when you finish a long rest.",
  "spellcasting: ranger":
    "You can cast ranger spells using Wisdom, starting at 2nd level. You know a small number of ranger spells, which grows with your level, and you regain expended spell slots when you finish a long rest.",
  "spellcasting: sorcerer":
    "You can cast sorcerer spells using Charisma. You know a number of cantrips and spells that grows with your level, and you regain expended spell slots when you finish a long rest. Sorcerers are known casters.",
  "spellcasting: wizard":
    "You can cast wizard spells using Intelligence. Your spellbook holds the spells you know; each level you add two wizard spells of a level you can cast. You prepare a number of spells equal to your Intelligence modifier + your wizard level, and you regain expended spell slots when you finish a long rest.",
  "step of the wind":
    "You can spend 1 ki point to take the Disengage or Dash action as a bonus action on your turn, and your jump distance is doubled for the turn.",
  "stillness of mind":
    "You can use your action to end one effect on yourself that is causing you to be charmed or frightened.",
  "stroke of luck":
    "If your attack misses a target within range, you can turn the miss into a hit. Alternatively, if you fail an ability check, you can treat the d20 roll as a 20. Once you use this feature, you can't use it again until you finish a short or long rest.",
  "stunning strike":
    "When you hit another creature with a melee weapon attack, you can spend 1 ki point to attempt a stunning strike. The target must succeed on a Constitution saving throw or be stunned until the end of your next turn.",
  "superior critical":
    "Your weapon attacks score a critical hit on a roll of 18, 19, or 20.",
  "superior hunter's defense":
    "You gain a superior defense, such as uncanny dodge against a wide range of attacks, evasion against area effects, or standing firm against being pushed or knocked prone.",
  "superior inspiration":
    "When you roll initiative and have no uses of Bardic Inspiration left, you regain one use.",
  "supreme healing":
    "When you would roll one or more dice to restore hit points with a spell, you instead use the highest number possible for each die.",
  "supreme sneak":
    "You have advantage on a Dexterity (Stealth) check if you move no more than half your speed on the same turn.",
  survivor:
    "You attain the pinnacle of resilience in battle. At the start of each of your turns, you regain hit points equal to 5 + your Constitution modifier if you have no more than half of your hit points left. You don't gain this benefit if you have 0 hit points.",
  "thief's reflexes":
    "You can take two turns during the first round of any combat. You take your first turn at your normal initiative and your second turn at your initiative minus 10.",
  "thieves' cant":
    "You learned a secret mix of dialect, jargon, and code that lets you hide messages in seemingly normal conversation. Only another creature that knows thieves' cant understands such messages. It takes four times longer to convey such a message than it does to speak the same idea plainly.",
  "timeless body":
    "For a druid, the primal magic slows your aging: for every 10 years that pass, your body ages only 1 year. For a monk, this is a different gift: you suffer none of the frailty of old age, and you can't be aged magically. You can still die of old age, but you no longer need food or water.",
  "tongue of the sun and moon":
    "You learn to touch the ki of other minds so that you understand all spoken languages. Moreover, any creature that can understand a language can understand what you say.",
  tranquility:
    "At the end of a long rest, you gain the effect of a sanctuary spell that lasts until the start of your next long rest (the spell can end early as normal). The saving throw DC equals 8 + your Wisdom modifier + your proficiency bonus.",
  "unarmored defense":
    "While you are not wearing any armor, your Armor Class equals 10 + your Dexterity modifier + your Constitution modifier if you are a barbarian, or 10 + your Dexterity modifier + your Wisdom modifier if you are a monk. You can use a shield and still gain this benefit.",
  "unarmored movement":
    "Your speed increases while you are not wearing armor or wielding a shield. The bonus starts at 10 feet at 2nd level and grows as you gain monk levels. At 9th level you also gain the ability to move along vertical surfaces and across liquids on your turn without falling during the move.",
  "uncanny dodge":
    "When an attacker that you can see hits you with an attack, you can use your reaction to halve the attack's damage against you.",
  "use magic device":
    "You ignore all class, race, and level requirements on the use of magic items.",
  vanish:
    "You can use the Hide action as a bonus action on your turn. Also, you can't be tracked by nonmagical means, unless you choose to leave a trail.",
  "wholeness of body":
    "You gain the ability to heal yourself. As an action, you can regain hit points equal to three times your monk level. You must finish a long rest before you can use this feature again.",
  "wild shape (cr 1 or below)":
    "You can use Wild Shape to transform into a beast of challenge rating 1 or lower. You can use this feature twice, and you regain expended uses when you finish a short or long rest.",
  "wild shape (cr 1/2 or below, no flying speed)":
    "You can use Wild Shape to transform into a beast of challenge rating 1/2 or lower that doesn't have a flying speed. You can use this feature twice, and you regain expended uses when you finish a short or long rest.",
  "wild shape (cr 1/4 or below, no flying or swim speed)":
    "As an action, you can magically assume the shape of a beast you have seen. At this level the beast's challenge rating can be no higher than 1/4, and it can't have a flying or swimming speed. You can use this feature twice, and you regain expended uses when you finish a short or long rest.",
};

/** Rules text for an SRD class or subclass feature, or "" when the name isn't in the catalog. */
export function classFeatureDescription(name: string): string {
  return FEATURE_TEXT[name.trim().toLowerCase()] ?? "";
}
