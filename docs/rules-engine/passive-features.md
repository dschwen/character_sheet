# Passive features

Some features change a roll, a Speed or a weapon without an action of their own. Content data describes
them, and the rules in `packages/content-srd-5.2.1/rules/` read that data without naming a class or a
feature. `extraction/srd_extract/passive_features.py` writes the data and stops if the source text changes.

| Feature                         | On the sheet                                                                                                                                                                                  |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pact of the Blade               | **Bond a pact weapon** chooses a Simple or Martial Melee weapon in the inventory. Its attack is proficient, uses Charisma if that is higher, and offers Necrotic, Psychic and Radiant damage. |
| Thirsting Blade, Eldritch Smite | A reminder on the attack of the pact weapon. The slot of Eldritch Smite and its damage are up to the player.                                                                                  |
| Sacred Weapon                   | The action chooses a held Melee weapon. Its attack gains the Charisma modifier (at least +1) and offers Radiant damage.                                                                       |
| Primal Knowledge                | During a Rage, five skills have a second entry that uses Strength and has the Advantage of Rage.                                                                                              |
| Eldritch Mind                   | The **Concentration** save has Advantage. Other Constitution saves do not.                                                                                                                    |
| Gift of the Depths              | A Swim Speed equal to the Speed.                                                                                                                                                              |
| Potent Cantrip                  | Damaging cantrips deal half damage on a miss or a successful save.                                                                                                                            |

## Data

- `weaponEnhancement` on a status describes its effect on one weapon. The selection of the status is the
  ID of the inventory item. An action that activates such a status offers the weapons that fit.
- `enhancedWeaponNotes` on a feature adds text to the weapon with a given status.
- `skillAbilityOptions` on a feature adds skill checks with another ability while a fact is true. Effects
  on the skill still apply. Effects on checks with the usual ability do not.
- `avoidedCantripDamage` on a feature changes the damage of cantrips that have an attack or a save.
- Eldritch Mind and Gift of the Depths use the existing `grant-advantage` and
  `add-candidate-calculation` rules.

## Concentration saves

The save `savingThrow.constitution.concentration` exists while the character concentrates, on the
Overview tab. Damage states its Difficulty Class: 10 or half the damage, up to 30. The player rolls it and
ends Concentration if it fails.

## Table decisions

- A conjured pact weapon must be added to the inventory before the bond.
- Distance from the pact weapon, the 10 minutes of Sacred Weapon and dropping the weapon. A Short or Long
  Rest ends Sacred Weapon but not the bond.
- A higher Charisma is used automatically. This matters to a Warlock who is also a Barbarian: Rage Damage
  and Reckless Attack need Strength.
- True Strike and Shillelagh attack with a weapon, so Potent Cantrip does not change their damage.
