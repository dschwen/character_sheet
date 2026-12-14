# Feature rolls

A feature action can state the dice that it rolls, an amount that the player divides, or Temporary
Hit Points. The authoring data holds the formulas, the evaluation works them out with a trace, and
the action card on Play shows and rolls them.

| Feature             | Class, level         | Result                                                                       |
| ------------------- | -------------------- | ---------------------------------------------------------------------------- |
| Divine Spark        | Cleric 2             | Healing, Necrotic or Radiant damage, chosen before the use is spent          |
| Turn Undead         | Cleric 2             | Saving throw DC, and the Sear Undead damage from level 5                     |
| Preserve Life       | Life Domain 3        | Hit Points to divide: five times the Cleric level                            |
| Land's Aid          | Circle of the Land 3 | Damage with a saving throw, and healing                                      |
| Deflect Attacks     | Monk 3               | Damage reduction without a cost, and the redirected damage for a Focus Point |
| Dark One's Blessing | Fiend Patron 3       | Temporary Hit Points, kept only when they are higher                         |
| Frenzy              | Berserker 3          | Rage Damage bonus in d6s on a Strength-based hit, weapon or unarmed          |
| Colossus Slayer     | Hunter 3             | 1d8 on a weapon hit                                                          |

## Data

- `rolls` lists dice with `diceCount`, `diceSize` and `bonus` as formulas, an optional `savingThrow`
  and an optional `when`. All of them are rolled, or only the selected one when `chooseRoll` is true.
- `amount` has a label and a formula. The sheet shows it and does not change a character.
- `temporaryHitPoints` is a formula. The transition keeps the higher value.
- `extraDamage.weaponEligibility` can limit the damage to `abilities` and can allow `unarmedStrike`.

An action without a resource is valid when it has `rolls` or `temporaryHitPoints`. The extraction
helper is `extraction/srd_extract/action_rolls.py`.

## Table decisions

Results for other creatures are not written to their sheets. The player confirms hits, targets,
saving throws and once-per-turn limits. Players subtract the Deflect Attacks result from the damage
before they enter it.
