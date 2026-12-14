# SRD level 1–5 feature audit

Date: 2026-12-13. Code baseline: `882e77f`, D&D release 0.3.0. This repeats the
[November choice audit](level-1-5-feats-and-choices.md) after F1–F8 were addressed, and extends it to
what each class and subclass feature does on the sheet. It is an engineering audit, not an
independent human review, and it adds no review approvals.

## Verdict

**Not complete.** Characters of all twelve classes can be created at levels 1–5, and the defaults
have no engine errors. But several features did nothing, two rules were wrong, and features without
an action were not visible on the sheet at all. G1–G6 are fixed in D&D release 0.4.0. G7–G13 are open.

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

## Fixed in this slice

| Finding | Was                                                                                                                | Now                                                                                                                                                                                     |
| ------- | ------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| G1      | Rage gave no Advantage on Strength checks and saves. Its rules named D20 tests that the engine does not have.      | Strength checks, Strength skills and Strength saves have Advantage during a Rage. A test requires every Advantage rule to name an existing D20 test.                                    |
| G2      | Danger Sense had no effect.                                                                                        | Dexterity saves have Advantage unless the Barbarian is Incapacitated.                                                                                                                   |
| G3      | Rogues and Monks were not proficient with the Hand Crossbow, a Light Martial weapon.                               | Finesse and Light count for ranged weapons too.                                                                                                                                         |
| G4      | Invocations such as Armor of Shadows and Misty Visions did not give their spell.                                   | The spell is on the sheet with **Cast at will**. It cannot be cast with a slot unless the character also prepares it. Gift of the Depths casts Water Breathing once for each Long Rest. |
| G5      | Only Quickened and Subtle Spell could spend Sorcery Points.                                                        | All ten Metamagic options spend their cost. Applying the effect to the spell is still up to the player.                                                                                 |
| G6      | The sheet listed only actions, feats and options by name. Features such as Frenzy or Sear Undead appeared nowhere. | **Features** lists every class and subclass feature, option, feat and the species, with its rules text. **Combat** states the number of attacks from Extra Attack.                      |

## Open

P1 means that the sheet allows something illegal or offers a control that does not work. P2 means
that the player must track something that the sheet could track.

| Finding | Priority | Gap                                                                                                                                                                                                                                     |
| ------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| G7      | P1       | Prepared spells can be changed at any time and without a limit. Paladins and Rangers may replace one for each Long Rest, Clerics, Druids and Wizards change their list on a Long Rest, and Memorize Spell replaces one on a Short Rest. |
| G8      | P1       | Tactical Mind and Tactical Shift are shown as actions, but the engine rejects their use. Tactical Mind also has to keep the use of Second Wind when the check still fails.                                                              |
| G9      | P2       | Exchanges between resources are missing: Font of Magic (slots and Sorcery Points), Font of Inspiration (slot for a use), Wild Resurgence (both directions) and the slot payment for Wild Companion.                                     |
| G10     | P2       | Uncanny Metabolism cannot be used, so its Focus Points, healing and Long Rest limit are tracked by hand.                                                                                                                                |
| G11     | P2       | These features spend a use or apply on a hit but do not roll or show their dice: Divine Spark, Sear Undead, Preserve Life, Land's Aid, Frenzy, Colossus Slayer, Deflect Attacks and Dark One's Blessing.                                |
| G12     | P2       | Wild Shape does not record the known Beast forms, and does not give its Temporary Hit Points or show a form's statistics.                                                                                                               |
| G13     | P2       | Some passive effects are text only: Pact of the Blade attacks with Charisma, Primal Knowledge checks with Strength, the Swim Speed from Gift of the Depths, Eldritch Mind, Potent Cantrip and Sacred Weapon's attack bonus.             |

Table decisions remain with the player by design: targets, saves of other creatures, positions,
turn boundaries and whether an attack hits.

## Recommended order

1. G7 and G8, because the sheet is wrong rather than incomplete.
2. G9 and G10 as one kind of action that exchanges resources.
3. G11, using the existing healing and extra damage rolls.
4. G12 and G13.
5. Then raise the class level limits.
