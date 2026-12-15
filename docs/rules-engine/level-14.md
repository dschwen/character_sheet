# Level 14

All twelve classes can be created at level 14 or advanced to it (release 0.15.0). Package data
describes the new features; nothing in the engine or the sheet names a class.

| Class                 | At level 14               | Data                                                                                                        |
| --------------------- | ------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Barbarian (Berserker) | Intimidating Presence     | an action with a Wisdom save against `classFeature.barbarian.saveDifficultyClass`, and a Rage to restore it |
| Bard (Lore)           | Peerless Skill            | the after-roll bonus of Tactical Mind, with the Bardic Inspiration die                                      |
| Cleric                | Improved Blessed Strikes  | `attackDamageRiderDice` for Divine Strike; a Temporary Hit Points action for Potent Spellcasting            |
| Druid (Land)          | Nature's Sanctuary        | an action that spends Wild Shape                                                                            |
| Fighter               | Ability Score Improvement | the class table                                                                                             |
| Monk                  | Disciplined Survivor      | `savingThrowProficiencies` and a failed-save reroll for 1 Focus Point                                       |
| Paladin               | Restoring Touch           | an action that spends the Lay On Hands pool, and a note on Lay On Hands                                     |
| Ranger                | Nature's Veil             | uses equal to the Wisdom modifier and a status that grants Invisible                                        |
| Rogue                 | Devious Strikes           | Daze, Knock Out and Obscure as Cunning Strike options                                                       |
| Sorcerer (Draconic)   | Dragon Wings              | a status with a Fly Speed of 60 feet, restored with 3 Sorcery Points                                        |
| Warlock (Fiend)       | Hurl Through Hell         | a Charisma save and 8d10 Psychic damage, restored with a spell slot                                         |
| Wizard (Evoker)       | Overchannel               | a use counter whose Necrotic damage grows with each use                                                     |

`extraction/srd_extract/higher_levels.py` holds the rules of each feature with the phrases that the
SRD text must contain (`FEATURE_RECORDS`), and the statuses that the actions start
(`FEATURE_STATUSES`). Each class generator writes the authoring records of its own features.

## Rules added

- A feature can grant saving throw proficiencies with `savingThrowProficiencies`, a list of
  abilities.
- `attackDamageRiderDice` raises the dice of another feature's damage rider.
- A failed-save reroll may have no bonus.
- An action can count a use with `countsUseOf`; its rolls can read the count as
  `<resource>.used`.
- The Barbarian has a feature save DC: 8 plus the Strength modifier and Proficiency Bonus.

## Behavior

- **Restore a use**: Intimidating Presence, Dragon Wings and Hurl Through Hell each recharge on a
  Long Rest. A separate action, available only when the use is spent, restores it for a Rage, 3
  Sorcery Points or a spell slot. The slot isn't limited to Pact Magic for a multiclassed Warlock.
- **Peerless Skill** applies to failed ability checks on the sheet and keeps its use when the
  check still fails. For an attack roll the player adds the die.
- **Overchannel**: the first use after a Long Rest is free. After that the action offers the
  Necrotic damage for each spell level, 2d12 per level for the second use and 1d12 more per
  level for each use after it.
- Targets, areas and durations stay with the player: the Frightened, Incapacitated, Unconscious
  and Blinded conditions of targets, Nature's Sanctuary's cube, and ending Nature's Veil and
  Dragon Wings.

## Tests

`apps/web/src/lib/level-14.test.ts`, `extraction/tests/test_higher_levels.py` and
`apps/web/e2e/level-fourteen.spec.ts`.
