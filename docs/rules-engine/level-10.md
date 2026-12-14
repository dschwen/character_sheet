# Level 10

All twelve classes can be created at level 10 or advanced to it. Barbarian, Bard and Fighter have
their own pages. The other nine use features that package data describes; nothing in the engine or
the sheet names a class.

| Class    | Feature (SRD page)        | Data on the feature                                                        |
| -------- | ------------------------- | -------------------------------------------------------------------------- |
| Cleric   | Divine Intervention       | `spellListCasting`: any Cleric spell of level 1–5, one use per Long Rest   |
| Druid    | Nature's Ward             | `conditionImmunities`, `resistanceFromChoiceId` (the chosen land)          |
| Monk     | Heightened Focus          | `actionEnhancements` with instructions and `temporaryHitPointDice`         |
| Monk     | Self-Restoration          | an action with `endsOneConditionOf`                                        |
| Paladin  | Aura of Courage           | `auraConditionImmunities`, and a status for protected allies               |
| Ranger   | Tireless                  | an action with `temporaryHitPointDice`, and `shortRestExhaustionReduction` |
| Rogue    | Ability Score Improvement | the existing feat choice                                                   |
| Sorcerer | Metamagic                 | four options from level 10 (`countByLevel`)                                |
| Warlock  | Fiendish Resilience       | a damage type choice that either rest can change, `resistanceFromChoiceId` |
| Wizard   | Empowered Evocation       | `spellDamageBonuses` for evocation spells cast as a Wizard                 |

`extraction/srd_extract/higher_levels.py` holds these fields. Each needs its phrases in the SRD
text, so generation stops when the source no longer says what the data states.

## Behavior

- **Divine Intervention** has one card under **Cast a spell** with a list of the spells. They need
  no preparation, spell slot or materials. Spells that need a Reaction are left out. The card does
  not add the whole list to the Spells tab.
- **Spell damage bonuses** each apply to one damage roll of a casting. A multiclass character can
  have several, for example Elemental Affinity and Empowered Evocation; each is used up separately.
  The button of the first roll includes them and its label names the source.
- **Temporary Hit Points** from dice never lower a higher current value.
- **Self-Restoration** offers the conditions that the character has. It is unavailable without one.
- **Fiendish Resilience** changes under **Rest & recovery**, before the rest is taken.

## Limits

The player declares turns, targets and ranges. A willing creature that moves with Step of the Wind,
the extra Flurry of Blows strike, and Exhaustion from hunger or thirst stay manual. Nature's Ward
and the auras suppress a condition; it stays recorded.

## Tests

`apps/web/src/lib/level-10.test.ts`, `extraction/tests/test_higher_levels.py` and
`apps/web/e2e/level-ten.spec.ts`.
