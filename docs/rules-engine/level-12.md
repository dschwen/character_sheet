# Levels 11 and 12

All twelve classes can be created at level 11 or 12 or advanced to them (release 0.13.0). Level 12
is an Ability Score Improvement for every class. Package data describes the level 11 features;
nothing in the engine or the sheet names a class.

| Class                                 | At level 11             | Data                                                                                       |
| ------------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------ |
| Barbarian                             | Relentless Rage         | an action with `recoverySave`, and a `count-uses` rule                                     |
| Fighter                               | Two Extra Attacks       | `set-attack-count`                                                                         |
| Monk                                  | Fleet Step              | `actionEnhancements` with instructions                                                     |
| Paladin                               | Radiant Strikes         | `attackHitDamage`                                                                          |
| Ranger                                | Superior Hunter's Prey  | an action with the dice of Hunter's Mark, available while the character concentrates on it |
| Rogue                                 | Improved Cunning Strike | `actionEnhancements` with `maximumDamageOptions`                                           |
| Warlock                               | Mystic Arcanum          | a spell choice with `castingResourceId`                                                    |
| Bard, Cleric, Druid, Sorcerer, Wizard | a level 6 spell slot    | the class table                                                                            |

`extraction/srd_extract/higher_levels.py` holds these fields with the phrases that the SRD text must
contain. The tables of Metamagic options and Eldritch Invocations now run to level 20.

## Behavior

- **Relentless Rage** appears under **Use a feature**. It is available at 0 Hit Points while the Rage
  is active. The button rolls the Constitution save. A success sets the Hit Points and clears the
  death saves; a failure ends the Rage. Each use raises the DC by 5 until a Short or Long Rest.
- **Radiant Strikes** shows on the card of every melee weapon and the Unarmed Strike. **Roll
  damage** and **Crit** roll it after the weapon dice, and the message lists both amounts. With Savage
  Attacker, a separate button rolls it.
- **Improved Cunning Strike** raises the number of effects that a Sneak Attack can combine. Each one
  still costs its die.
- **Mystic Arcanum** asks for one level 6 Warlock spell. It is cast from the Spells tab without a
  slot, once per Long Rest. It does not count as a prepared spell and cannot use a Pact Magic slot.
  Each new Warlock level can replace it. The data already holds the arcana of levels 13, 15 and 17.
- When several classes set the number of attacks or the critical range, the best one applies. Before
  this release the last one did.

## Limits

The player declares turns, targets, ranges and the moment that damage drops the character to 0 Hit
Points. Fleet Step and Superior Hunter's Prey do not track the Bonus Action or the turn.

## Tests

`apps/web/src/lib/level-12.test.ts`, `extraction/tests/test_higher_levels.py` and
`apps/web/e2e/level-twelve.spec.ts`.
