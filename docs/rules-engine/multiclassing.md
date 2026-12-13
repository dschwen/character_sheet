# Multiclassing

Characters start in one class. The level-up form then offers the current class and every other class whose requirements are met. The rules follow SRD 5.2.1, pages 24–26.

[`multiclassing.json`](../../packages/content-srd-5.2.1/multiclassing.json) holds what the generated class data lacks: the ability requirements, the proficiencies that a later class grants, each class’s share of the combined caster level, and the Multiclass Spellcaster table.

## Rules

| Topic                                | Behavior                                                                                                                                             |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Requirements                         | A new class needs 13 in its primary abilities and in those of every current class. A save that breaks this reports `MULTICLASS_ABILITY_REQUIREMENT`. |
| Hit Points and Hit Dice              | Only character level 1 grants the maximum Hit Die. Each class keeps its own Hit Dice.                                                                |
| Proficiency Bonus and cantrip damage | Use the character level.                                                                                                                             |
| Class features, subclasses and feats | Use the level in that class.                                                                                                                         |
| Proficiencies                        | A later class grants its reduced list. Saving throws come from the starting class only.                                                              |
| Weapon Mastery                       | The counts of all classes add up. Each choice must fit a class that grants it.                                                                       |
| Armor Class                          | Formulas do not combine. The best one applies.                                                                                                       |
| Spells                               | Each class learns and prepares its own spells and casts them with its own ability.                                                                   |
| Spell slots                          | With one Spellcasting class, its own table applies. With several, their levels combine. Paladins and Rangers count half, rounded up.                 |
| Pact Magic                           | Slots stay apart and return on a Short Rest. They can cast the spells of any class.                                                                  |

When a Pact Magic slot and another slot have the same level, casting spends the Pact Magic slot first. Arcane Recovery and Natural Recovery restore other slots only.

## Saved characters

- `build.subclassIds` lists at most one subclass for each class.
- `build.learnedSpells` and `loadout.preparedSpells` hold a list of spells for each class ID.
- `state.expendedSpellSlots` is keyed by spell level, with `pact` for Pact Magic.

Characters saved in the earlier format do not load.

## Limits

- The creation form builds a single class. Further classes need one level-up at a time.
- Each class stops at its own [reviewed level](../coverage/README.md).
- The sheet lists Extra Attack as a feature and does not count attacks, so the rule against stacking it is left to the players.
- Spell slots of the same level have no separate choice of which one to spend.
- The trace of a combined slot cites the classes, not the table on page 26.

## Rolled Hit Points

Every level after the first can use the fixed Hit Point value or a recorded roll of the class's Hit
Die (SRD page 23). Creation lists the levels under **Abilities → Hit Points by level**, and level up
asks for the new level only. Earlier rolls never change. A roll above the die is an error.
