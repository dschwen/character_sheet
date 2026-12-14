# Casting result

Casting a spell opens its **Casting result** on the Play and Spells tabs. It holds every roll of that
casting. `packages/content-srd-5.2.1/sheet/casting.json` describes the box; no code knows the spells.

## Rolls

- Each button works once. Casting the spell again, or **Done**, starts over. Undoing the cast closes the box.
- Damage that needs a hit stays disabled until the attack is rolled.
- A natural 20 doubles the damage dice, not the modifiers. A natural 1 misses and keeps the damage disabled.
  Acid Arrow still offers its initial damage on a miss, because the target takes half of it.
- Other totals do not decide a hit. The player compares them with the target's Armor Class.
- Each beam, ray and dart has its own attack and damage. A higher slot adds rays and darts.
- Damage with a saving throw needs no attack. The box shows the DC, and half the total when it applies.
- Smites ask whether the weapon hit was a Critical Hit.
- A bonus for one damage roll, such as Elemental Affinity, is added to the first one only.

The attack and damage buttons on the spell itself stay, for spells such as Spiritual Weapon that attack
again on later turns. They use the base dice of the spell.

## Data

`extraction/srd_extract/spell_damage.py` reads the damage from the description of 76 reviewed spells and
stops when the text no longer matches. `spellDamageSchema` validates the entries:

| Field                     | Meaning                                                               |
| ------------------------- | --------------------------------------------------------------------- |
| `trigger`                 | `hit`, `save`, `automatic`, `weapon-hit`, or `later` for no cast roll |
| `dicePerSlotLevel`        | Dice for each slot level above the level of the spell                 |
| `addSpellcastingModifier` | Adds the modifier of the casting source                               |
| `flatBonus`               | A fixed addition                                                      |
| `types`                   | The damage types that the caster chooses from                         |
| `savingThrow`             | The ability, and whether a success halves or prevents the damage      |
| `onMiss`, `timing`        | Damage on a miss, and damage that comes later                         |

`rollsPerCast` on the spell gives the number of rays or darts.

## Table decisions

Damage of spells outside the reviewed list, a Chromatic Orb that leaps, the added dice of Sorcerous Burst, and applying
damage to targets.
