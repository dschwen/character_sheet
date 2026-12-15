# Level 13

All twelve classes can be created at level 13 or advanced to it (release 0.14.0). Package data
describes the new features; nothing in the engine or the sheet names a class.

| Class                                 | At level 13                    | Data                                                        |
| ------------------------------------- | ------------------------------ | ----------------------------------------------------------- |
| Barbarian                             | Improved Brutal Strike         | `attackRollOptionEffects` adds two effects to Brutal Strike |
| Fighter                               | Indomitable (two uses)         | the existing resource formula                               |
| Fighter                               | Studied Attacks                | `attackNotes`, shown on every weapon and the Unarmed Strike |
| Monk                                  | Deflect Energy                 | `actionEnhancements` with instructions for Deflect Attacks  |
| Ranger                                | Relentless Hunter              | `concentrationKeptOnDamage` with Hunter's Mark              |
| Rogue (Thief)                         | Use Magic Device               | `attunementLimit`: 4                                        |
| Warlock                               | Mystic Arcanum (level 7 spell) | the arcanum choices added for level 11                      |
| Bard, Cleric, Druid, Sorcerer, Wizard | a level 7 spell slot           | the class table                                             |

`extraction/srd_extract/higher_levels.py` holds these fields with the phrases that the SRD text must
contain. It reads feature text given as one string or as paragraphs.

## Behavior

- **Improved Brutal Strike** offers Staggering Blow and Sundering Blow beside Forceful Blow and
  Hamstring Blow.
- **Studied Attacks** is a reminder on each attack. The player tracks the miss and the Advantage.
- **Relentless Hunter**: while the Ranger concentrates on Hunter's Mark, damage says that it doesn't
  break Concentration instead of asking for a Concentration save.
- **Use Magic Device**: the attunement limit is a fact, `inventory.attunementLimit`, that features can
  raise. The inventory shows it and attuning checks it. Saving charges with a d6 and using Spell
  Scrolls stay with the player.

## Tests

`apps/web/src/lib/level-13.test.ts`, `extraction/tests/test_higher_levels.py` and
`apps/web/e2e/level-thirteen.spec.ts`.
