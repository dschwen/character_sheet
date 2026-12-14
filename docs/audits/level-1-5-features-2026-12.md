# SRD level 1–5 feature audit

Date: 2026-12-13. Code baseline: `882e77f`, D&D release 0.3.0. This repeats the
[November choice audit](level-1-5-feats-and-choices.md) after F1–F8 were addressed, and extends it to
what each class and subclass feature does on the sheet. It is an engineering audit, not an
independent human review, and it adds no review approvals.

## Verdict

**Not complete.** Characters of all twelve classes can be created at levels 1–5, and the defaults
have no engine errors. But several features did nothing, two rules were wrong, and features without
an action were not visible on the sheet at all. G1–G6 are fixed in D&D release 0.4.0, G7–G8 in 0.5.0
G9–G10 in 0.6.0 G11 in 0.7.0 and G12 in 0.8.0. G13 is open.

## Method

- Read the generated source text of every class and subclass feature up to level 5 and of the
  invocations and Metamagic options available by then.
- Built the default character of each class at levels 1–5 (60 builds). The only issue was a warning
  that a chosen Weapon Mastery weapon is not owned.
- Compared the evaluated actions, resources, rests, speeds, spells, attacks, damage riders and
  D20 tests of those builds with the source text.
- Ran single checks for weapon proficiency, Rage, rituals, spell preparation and the use of actions.

Not covered: every legal combination of choices, species and background traits, the outcomes of
spells, levels 6 and higher, and a visual comparison with the PDF. The November feat matrix and
F1–F8 were not re-read against the source; their regression tests pass.

## Fixed

| Finding | Was                                                                                                                                                     | Now                                                                                                                                                                                                                    |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| G1      | Rage gave no Advantage on Strength checks and saves. Its rules named D20 tests that the engine does not have.                                           | Strength checks, Strength skills and Strength saves have Advantage during a Rage. A test requires every Advantage rule to name an existing D20 test.                                                                   |
| G2      | Danger Sense had no effect.                                                                                                                             | Dexterity saves have Advantage unless the Barbarian is Incapacitated.                                                                                                                                                  |
| G3      | Rogues and Monks were not proficient with the Hand Crossbow, a Light Martial weapon.                                                                    | Finesse and Light count for ranged weapons too.                                                                                                                                                                        |
| G4      | Invocations such as Armor of Shadows and Misty Visions did not give their spell.                                                                        | The spell is on the sheet with **Cast at will**. It cannot be cast with a slot unless the character also prepares it. Gift of the Depths casts Water Breathing once for each Long Rest.                                |
| G5      | Only Quickened and Subtle Spell could spend Sorcery Points.                                                                                             | All ten Metamagic options spend their cost. Applying the effect to the spell is still up to the player.                                                                                                                |
| G6      | The sheet listed only actions, feats and options by name. Features such as Frenzy or Sear Undead appeared nowhere.                                      | **Features** lists every class and subclass feature, option, feat and the species, with its rules text. **Combat** states the number of attacks from Extra Attack.                                                     |
| G7      | Prepared spells could be changed at any time and without a limit.                                                                                       | They change as part of a rest: any number on a Long Rest for Clerics, Druids and Wizards, one for Paladins and Rangers, and one on a Short Rest with Memorize Spell. Level up adds spells but keeps the prepared ones. |
| G8      | Tactical Mind and Tactical Shift were shown as actions, but the engine rejected them.                                                                   | Tactical Mind adds 1d10 to the last ability check. **Check still failed: keep the use** returns the use of Second Wind. Tactical Shift is now part of Second Wind, which states the movement.                          |
| G9      | Font of Magic, Font of Inspiration and Wild Resurgence could not exchange slots and uses, and Wild Companion could not be paid with a slot.             | Each [exchange](../rules-engine/resource-exchanges.md) is an action with a choice of slot. Wild Companion casts Find Familiar for a use of Wild Shape or a slot.                                                       |
| G10     | Uncanny Metabolism could not be used.                                                                                                                   | It restores all Focus Points, rolls its healing and is limited to one use for each Long Rest.                                                                                                                          |
| G11     | Divine Spark, Sear Undead, Preserve Life, Land's Aid, Frenzy, Colossus Slayer, Deflect Attacks and Dark One's Blessing did not roll or show their dice. | [Feature rolls](../rules-engine/feature-rolls.md) are part of the action. Frenzy and Colossus Slayer use the same on-hit card as Sneak Attack.                                                                         |
| G12     | Wild Shape did not record the known Beast forms, and did not give its Temporary Hit Points or show a form's statistics.                                 | The Druid chooses [known forms](../rules-engine/wild-shape.md) and replaces one on a Long Rest. The action gives the Temporary Hit Points and applies the form's statistics and attacks.                               |

## Open

P1 means that the sheet allows something illegal or offers a control that does not work. P2 means
that the player must track something that the sheet could track.

| Finding | Priority | Gap                                                                                                                                                                                                                         |
| ------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| G13     | P2       | Some passive effects are text only: Pact of the Blade attacks with Charisma, Primal Knowledge checks with Strength, the Swim Speed from Gift of the Depths, Eldritch Mind, Potent Cantrip and Sacred Weapon's attack bonus. |

Table decisions remain with the player by design: targets, saves of other creatures, positions,
turn boundaries and whether an attack hits.

## Recommended order

1. Done: G7 and G8, because the sheet was wrong rather than incomplete.
2. Done: G9 and G10 as one kind of action that exchanges resources.
3. Done: G11, using the existing healing and extra damage rolls.
4. Done: G12, with stat blocks from the Animals section.
5. G13.
6. Then raise the class level limits.
